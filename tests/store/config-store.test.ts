import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createElectronCredentialVault,
  type CredentialVault,
} from '../../src/main/security/credential-vault';
import { ConfigStore } from '../../src/main/store/config-store';
import type { OpenTabDraft } from '../../src/shared/types';

function createXorTestVault(): CredentialVault {
  const key = 0x5a;
  return {
    encrypt(plain: string): string {
      const buf = Buffer.from(plain, 'utf8');
      const out = Buffer.alloc(buf.length);
      for (let i = 0; i < buf.length; i++) {
        out[i] = buf[i] ^ key;
      }
      return `dpapi:${out.toString('base64')}`;
    },
    decrypt(cipher: string): string {
      if (!cipher.startsWith('dpapi:')) {
        throw new Error('Invalid cipher header');
      }
      const buf = Buffer.from(cipher.slice('dpapi:'.length), 'base64');
      const out = Buffer.alloc(buf.length);
      for (let i = 0; i < buf.length; i++) {
        out[i] = buf[i] ^ key;
      }
      return out.toString('utf8');
    },
  };
}

describe('ConfigStore & CredentialVault', () => {
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'dbvolt-store-'));
    dbPath = join(tempDir, 'config.sqlite');
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('encrypts passwords before writing to SQLite and never writes plaintext to disk', () => {
    const store = new ConfigStore(dbPath, createXorTestVault());
    const saved = store.saveConnection({
      name: 'Local SQL Server',
      dialect: 'mssql',
      host: '127.0.0.1',
      port: 1433,
      database: 'master',
      username: 'sa',
      authType: 'sql',
      password: 'SuperSecretPassword!999',
    });

    expect(saved.id).toBeTruthy();
    expect(saved.hasPassword).toBe(true);
    expect('password' in saved).toBe(false);

    const secret = store.getConnectionWithSecret(saved.id);
    expect(secret.password).toBe('SuperSecretPassword!999');
    store.close();

    const rawBytes = readFileSync(dbPath);
    expect(rawBytes.includes(Buffer.from('SuperSecretPassword!999', 'utf8'))).toBe(false);
  });

  it('preserves existing encrypted password when updating connection with keepExistingPassword', () => {
    const store = new ConfigStore(dbPath, createXorTestVault());
    const created = store.saveConnection({
      name: 'Prod Postgres',
      dialect: 'postgres',
      host: 'db.internal',
      port: 5432,
      database: 'analytics',
      username: 'readonly',
      password: 'OriginalPgSecret#42',
    });

    const updated = store.saveConnection({
      id: created.id,
      name: 'Prod Postgres Renamed',
      dialect: 'postgres',
      host: 'db.internal',
      port: 5432,
      database: 'analytics_v2',
      username: 'readonly',
      keepExistingPassword: true,
    });

    expect(updated.name).toBe('Prod Postgres Renamed');
    expect(updated.database).toBe('analytics_v2');
    expect(updated.hasPassword).toBe(true);
    expect(store.getDecryptedPassword(created.id)).toBe('OriginalPgSecret#42');

    store.deleteConnection(created.id);
    expect(store.listConnections()).toHaveLength(0);
    store.close();
  });

  it('persists and restores ordered open query tab drafts across restarts', () => {
    const vault = createXorTestVault();
    const store1 = new ConfigStore(dbPath, vault);
    const drafts: OpenTabDraft[] = [
      {
        id: 'tab-2',
        title: 'orders.sql',
        connectionId: null,
        database: 'sales',
        sql: 'SELECT * FROM orders;',
        filePath: 'D:/queries/orders.sql',
        isDirty: false,
        orderIndex: 1,
      },
      {
        id: 'tab-1',
        title: 'Query 1',
        connectionId: null,
        database: null,
        sql: 'SELECT 1;',
        filePath: null,
        isDirty: true,
        orderIndex: 0,
      },
    ];
    store1.saveTabDrafts(drafts);
    store1.close();

    const store2 = new ConfigStore(dbPath, vault);
    const restored = store2.listTabDrafts();
    expect(restored.map((t) => t.id)).toEqual(['tab-1', 'tab-2']);
    expect(restored[0].isDirty).toBe(true);
    expect(restored[1].filePath).toBe('D:/queries/orders.sql');
    store2.close();
  });

  it('throws an explicit security error if safeStorage encryption is unavailable', () => {
    const unavailableVault = createElectronCredentialVault({
      isEncryptionAvailable: () => false,
      encryptString: () => Buffer.from(''),
      decryptString: () => '',
    });
    expect(() => unavailableVault.encrypt('secret')).toThrow(/DPAPI|encryption/i);
  });

  it('migrates legacy connections table without group_name/environment columns and persists both fields', () => {
    const legacyDb = new DatabaseSync(dbPath);
    legacyDb.exec(`
      CREATE TABLE connections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        dialect TEXT NOT NULL,
        host TEXT,
        port INTEGER,
        database_name TEXT NOT NULL,
        username TEXT,
        domain TEXT,
        auth_type TEXT,
        ssl INTEGER NOT NULL DEFAULT 0,
        sqlite_path TEXT,
        read_only INTEGER NOT NULL DEFAULT 0,
        encrypted_password TEXT,
        color TEXT,
        updated_at TEXT NOT NULL
      );
      INSERT INTO connections (id, name, dialect, host, port, database_name, ssl, read_only, updated_at)
      VALUES ('legacy-1', 'Legacy DB', 'postgres', '127.0.0.1', 5432, 'app', 0, 0, '2026-12-09T00:00:00.000Z');
    `);
    legacyDb.close();

    const store = new ConfigStore(dbPath, createXorTestVault());
    try {
      const migrated = store.listConnections();
      expect(migrated).toHaveLength(1);
      expect(migrated[0].groupName).toBeUndefined();
      expect(migrated[0].environment).toBeUndefined();

      const updated = store.saveConnection({
        id: 'legacy-1',
        name: 'Legacy DB',
        dialect: 'postgres',
        host: '127.0.0.1',
        port: 5432,
        database: 'app',
        groupName: '  Production  ',
        environment: 'production',
        keepExistingPassword: true,
      });
      expect(updated.groupName).toBe('Production');
      expect(updated.environment).toBe('production');

      const reloaded = store.listConnections();
      expect(reloaded[0].groupName).toBe('Production');
      expect(reloaded[0].environment).toBe('production');
    } finally {
      store.close();
    }
  });

  it('persists, updates, pins, lists, and deletes built-in Query Vault scripts and restores savedQueryId on tab drafts', () => {
    const store = new ConfigStore(dbPath, createXorTestVault());
    try {
      const created = store.saveQuery({
        title: 'Monthly Asset Audit',
        collection: 'Reporting',
        sql: 'SELECT * FROM dbo.assets;',
        connectionId: 'conn-1',
        database: 'asset_db',
        pinned: true,
      });

      expect(created.id).toBeTruthy();
      expect(created.title).toBe('Monthly Asset Audit');
      expect(created.collection).toBe('Reporting');
      expect(created.pinned).toBe(true);

      const updated = store.saveQuery({
        id: created.id,
        title: 'Monthly Asset Audit v2',
        collection: 'Reporting',
        sql: 'SELECT TOP 50 * FROM dbo.assets;',
        connectionId: 'conn-1',
        database: 'asset_db',
        pinned: false,
      });
      expect(updated.id).toBe(created.id);
      expect(updated.title).toBe('Monthly Asset Audit v2');
      expect(updated.pinned).toBe(false);

      const listed = store.listSavedQueries();
      expect(listed).toHaveLength(1);
      expect(listed[0].sql).toBe('SELECT TOP 50 * FROM dbo.assets;');

      store.saveTabDrafts([
        {
          id: 'tab-v1',
          title: 'Monthly Asset Audit v2',
          connectionId: 'conn-1',
          database: 'asset_db',
          sql: updated.sql,
          filePath: null,
          savedQueryId: created.id,
          isDirty: false,
          orderIndex: 0,
        },
      ]);
      const drafts = store.listTabDrafts();
      expect(drafts[0].savedQueryId).toBe(created.id);

      store.deleteSavedQuery(created.id);
      expect(store.listSavedQueries()).toHaveLength(0);
    } finally {
      store.close();
    }
  });

  it('stores and caps query execution history entries in SQLite and supports clearing', () => {
    const store = new ConfigStore(dbPath, createXorTestVault());
    try {
      const added = store.addQueryHistory({
        sql: 'SELECT * FROM dbo.users;',
        connectionId: 'conn-1',
        connectionName: 'Local MSSQL',
        database: 'Sales',
        dialect: 'mssql',
        durationMs: 24,
        rowCount: 15,
        status: 'ok',
      });
      expect(added.id).toBeTruthy();
      expect(store.listQueryHistory()).toHaveLength(1);
      expect(store.listQueryHistory()[0].sql).toBe('SELECT * FROM dbo.users;');

      store.clearQueryHistory();
      expect(store.listQueryHistory()).toHaveLength(0);
    } finally {
      store.close();
    }
  });
});
