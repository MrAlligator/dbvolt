import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ConnectionEnvironment,
  ConnectionInput,
  ConnectionProfile,
  DbDialect,
  MssqlAuthType,
  OpenTabDraft,
} from '../../shared/types';
import type { CredentialVault } from '../security/credential-vault';

interface ConnectionRow {
  id: string;
  name: string;
  dialect: DbDialect;
  host: string | null;
  port: number | null;
  database_name: string;
  username: string | null;
  domain: string | null;
  auth_type: MssqlAuthType | null;
  ssl: number;
  sqlite_path: string | null;
  read_only: number;
  encrypted_password: string | null;
  color: string | null;
  group_name?: string | null;
  environment?: string | null;
  updated_at: string;
}

const VALID_ENVIRONMENTS = new Set<ConnectionEnvironment>([
  'local',
  'dev',
  'staging',
  'production',
]);

interface TabDraftRow {
  id: string;
  title: string;
  connection_id: string | null;
  database_name: string | null;
  sql_text: string;
  file_path: string | null;
  is_dirty: number;
  order_index: number;
}

export class ConfigStore {
  private readonly db: DatabaseSync;
  private readonly vault: CredentialVault;

  constructor(dbFilePath: string, vault: CredentialVault) {
    if (dbFilePath !== ':memory:') {
      mkdirSync(dirname(dbFilePath), { recursive: true });
    }
    this.db = new DatabaseSync(dbFilePath);
    this.vault = vault;
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS connections (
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
        group_name TEXT,
        environment TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tab_drafts (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        connection_id TEXT,
        database_name TEXT,
        sql_text TEXT NOT NULL,
        file_path TEXT,
        is_dirty INTEGER NOT NULL DEFAULT 0,
        order_index INTEGER NOT NULL
      );
    `);

    const cols = this.db
      .prepare('PRAGMA table_info(connections)')
      .all() as Array<{ name: string }>;
    const existingColNames = new Set(cols.map((c) => c.name));
    if (!existingColNames.has('group_name')) {
      this.db.exec('ALTER TABLE connections ADD COLUMN group_name TEXT;');
    }
    if (!existingColNames.has('environment')) {
      this.db.exec('ALTER TABLE connections ADD COLUMN environment TEXT;');
    }
  }

  private mapConnectionRow(row: ConnectionRow): ConnectionProfile {
    const cleanGroup = row.group_name?.trim() || undefined;
    const rawEnv = row.environment?.trim() as ConnectionEnvironment | undefined;
    const validEnv = rawEnv && VALID_ENVIRONMENTS.has(rawEnv) ? rawEnv : undefined;
    return {
      id: row.id,
      name: row.name,
      dialect: row.dialect,
      host: row.host ?? undefined,
      port: row.port ?? undefined,
      database: row.database_name,
      username: row.username ?? undefined,
      domain: row.domain ?? undefined,
      authType: row.auth_type ?? undefined,
      ssl: row.ssl === 1,
      sqlitePath: row.sqlite_path ?? undefined,
      readOnly: row.read_only === 1,
      hasPassword: Boolean(row.encrypted_password),
      color: row.color ?? undefined,
      groupName: cleanGroup,
      environment: validEnv,
      updatedAt: row.updated_at,
    };
  }

  listConnections(): ConnectionProfile[] {
    const stmt = this.db.prepare('SELECT * FROM connections ORDER BY name COLLATE NOCASE ASC');
    const rows = stmt.all() as unknown as ConnectionRow[];
    return rows.map((row) => this.mapConnectionRow(row));
  }

  saveConnection(input: ConnectionInput): ConnectionProfile {
    const id = input.id ?? randomUUID();
    const now = new Date().toISOString();

    let encryptedPassword: string | null = null;
    if (input.password && input.password.length > 0) {
      encryptedPassword = this.vault.encrypt(input.password);
    } else if (input.id && input.keepExistingPassword) {
      const existing = this.db
        .prepare('SELECT encrypted_password FROM connections WHERE id = ?')
        .get(input.id) as { encrypted_password: string | null } | undefined;
      encryptedPassword = existing?.encrypted_password ?? null;
    } else if (input.copyPasswordFromId) {
      const source = this.db
        .prepare('SELECT encrypted_password FROM connections WHERE id = ?')
        .get(input.copyPasswordFromId) as { encrypted_password: string | null } | undefined;
      encryptedPassword = source?.encrypted_password ?? null;
    }

    const cleanGroup = input.groupName?.trim() || null;
    const cleanEnv =
      input.environment && VALID_ENVIRONMENTS.has(input.environment)
        ? input.environment
        : null;

    this.db
      .prepare(
        `
        INSERT INTO connections (
          id, name, dialect, host, port, database_name, username, domain,
          auth_type, ssl, sqlite_path, read_only, encrypted_password, color,
          group_name, environment, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          dialect = excluded.dialect,
          host = excluded.host,
          port = excluded.port,
          database_name = excluded.database_name,
          username = excluded.username,
          domain = excluded.domain,
          auth_type = excluded.auth_type,
          ssl = excluded.ssl,
          sqlite_path = excluded.sqlite_path,
          read_only = excluded.read_only,
          encrypted_password = excluded.encrypted_password,
          color = excluded.color,
          group_name = excluded.group_name,
          environment = excluded.environment,
          updated_at = excluded.updated_at
      `
      )
      .run(
        id,
        input.name,
        input.dialect,
        input.host ?? null,
        input.port ?? null,
        input.database,
        input.username ?? null,
        input.domain ?? null,
        input.authType ?? null,
        input.ssl ? 1 : 0,
        input.sqlitePath ?? null,
        input.readOnly ? 1 : 0,
        encryptedPassword,
        input.color ?? null,
        cleanGroup,
        cleanEnv,
        now
      );

    const savedRow = this.db
      .prepare('SELECT * FROM connections WHERE id = ?')
      .get(id) as unknown as ConnectionRow;
    return this.mapConnectionRow(savedRow);
  }

  deleteConnection(id: string): void {
    this.db.prepare('DELETE FROM connections WHERE id = ?').run(id);
  }

  getDecryptedPassword(id: string): string | undefined {
    const row = this.db
      .prepare('SELECT encrypted_password FROM connections WHERE id = ?')
      .get(id) as { encrypted_password: string | null } | undefined;
    if (!row?.encrypted_password) {
      return undefined;
    }
    return this.vault.decrypt(row.encrypted_password);
  }

  getConnectionWithSecret(id: string): { profile: ConnectionProfile; password?: string } {
    const row = this.db
      .prepare('SELECT * FROM connections WHERE id = ?')
      .get(id) as unknown as ConnectionRow | undefined;
    if (!row) {
      throw new Error(`Connection profile not found: ${id}`);
    }
    return {
      profile: this.mapConnectionRow(row),
      password: row.encrypted_password ? this.vault.decrypt(row.encrypted_password) : undefined,
    };
  }

  listTabDrafts(): OpenTabDraft[] {
    const rows = this.db
      .prepare('SELECT * FROM tab_drafts ORDER BY order_index ASC')
      .all() as unknown as TabDraftRow[];
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      connectionId: r.connection_id,
      database: r.database_name,
      sql: r.sql_text,
      filePath: r.file_path,
      isDirty: r.is_dirty === 1,
      orderIndex: r.order_index,
    }));
  }

  saveTabDrafts(tabs: OpenTabDraft[]): void {
    this.db.exec('BEGIN TRANSACTION;');
    try {
      this.db.exec('DELETE FROM tab_drafts;');
      const insert = this.db.prepare(`
        INSERT INTO tab_drafts (
          id, title, connection_id, database_name, sql_text, file_path, is_dirty, order_index
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const tab of tabs) {
        insert.run(
          tab.id,
          tab.title,
          tab.connectionId ?? null,
          tab.database ?? null,
          tab.sql,
          tab.filePath ?? null,
          tab.isDirty ? 1 : 0,
          tab.orderIndex
        );
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  close(): void {
    this.db.close();
  }
}
