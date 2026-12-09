import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionManager } from '../../src/main/db/session-manager';
import { registerIpcHandlers } from '../../src/main/ipc';
import type { CredentialVault } from '../../src/main/security/credential-vault';
import { ConfigStore } from '../../src/main/store/config-store';
import { IPC_CHANNELS } from '../../src/shared/ipc-channels';

const testVault: CredentialVault = {
  encrypt: (s) => `enc:${Buffer.from(s, 'utf8').toString('base64')}`,
  decrypt: (b) => Buffer.from(b.replace(/^enc:/, ''), 'base64').toString('utf8'),
};

describe('registerIpcHandlers', () => {
  let tempDir: string;
  let store: ConfigStore;
  let sessions: SessionManager;
  let handlers: Map<string, (...args: unknown[]) => Promise<unknown>>;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'dbvolt-ipc-'));
    store = new ConfigStore(join(tempDir, 'config.sqlite'), testVault);
    sessions = new SessionManager(store);
    handlers = new Map();

    const fakeIpcMain = {
      handle(channel: string, fn: (_evt: unknown, ...args: unknown[]) => unknown) {
        handlers.set(channel, async (...args: unknown[]) => fn({}, ...args));
      },
    };

    registerIpcHandlers(fakeIpcMain, {
      store,
      sessions,
      pickSqliteFile: vi.fn(async () => 'D:/sample.sqlite'),
      openSqlFile: vi.fn(async () => ({ filePath: 'D:/q.sql', content: 'SELECT 1;' })),
      saveSqlFile: vi.fn(async () => 'D:/saved.sql'),
    });
  });

  afterEach(async () => {
    await sessions.disposeAll();
    store.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('handles connection CRUD without leaking encrypted password fields over IPC', async () => {
    const saveFn = handlers.get(IPC_CHANNELS.CONNECTIONS_SAVE)!;
    const listFn = handlers.get(IPC_CHANNELS.CONNECTIONS_LIST)!;

    const created = (await saveFn({
      name: 'My PG',
      dialect: 'postgres',
      host: 'localhost',
      port: 5432,
      database: 'mydb',
      username: 'postgres',
      password: 'TopSecretPassword',
    })) as Record<string, unknown>;

    expect(created.hasPassword).toBe(true);
    expect('password' in created).toBe(false);
    expect('encrypted_password' in created).toBe(false);

    const listed = (await listFn()) as Array<Record<string, unknown>>;
    expect(listed).toHaveLength(1);
    expect('password' in listed[0]).toBe(false);
  });

  it('scripts tables via buildTableScript and views via driver.getObjectDefinition, and delegates SQL file dialogs', async () => {
    const sqliteFile = join(tempDir, 'demo.sqlite');
    const db = new DatabaseSync(sqliteFile);
    db.exec(`
      CREATE TABLE items (id INTEGER PRIMARY KEY, title TEXT NOT NULL);
      CREATE VIEW v_items AS SELECT id, title FROM items;
    `);
    db.close();

    const saveFn = handlers.get(IPC_CHANNELS.CONNECTIONS_SAVE)!;
    const scriptFn = handlers.get(IPC_CHANNELS.EXPLORER_SCRIPT_OBJECT)!;

    const conn = (await saveFn({
      name: 'Demo SQLite',
      dialect: 'sqlite',
      database: 'main',
      sqlitePath: sqliteFile,
    })) as { id: string };

    const top1000 = await scriptFn({
      connectionId: conn.id,
      database: 'main',
      schema: 'main',
      name: 'items',
      kind: 'table',
      scriptKind: 'SELECT_TOP_1000',
    });
    expect(String(top1000)).toContain('SELECT "id", "title"');
    expect(String(top1000)).toContain('LIMIT 1000;');

    const viewCreate = await scriptFn({
      connectionId: conn.id,
      database: 'main',
      schema: 'main',
      name: 'v_items',
      kind: 'view',
      scriptKind: 'CREATE',
    });
    expect(String(viewCreate)).toContain('CREATE VIEW v_items');

    const opened = await handlers.get(IPC_CHANNELS.FILES_OPEN_SQL)!();
    expect(opened).toEqual({ filePath: 'D:/q.sql', content: 'SELECT 1;' });

    const savedPath = await handlers.get(IPC_CHANNELS.FILES_SAVE_SQL)!({
      filePath: null,
      content: 'SELECT 2;',
    });
    expect(savedPath).toBe('D:/saved.sql');

    // Subsequent save to dialog-approved path succeeds
    await expect(
      handlers.get(IPC_CHANNELS.FILES_SAVE_SQL)!({
        filePath: 'D:/saved.sql',
        content: 'SELECT 3;',
      })
    ).resolves.toBe('D:/saved.sql');

    // Arbitrary unapproved path supplied over IPC is rejected
    await expect(
      handlers.get(IPC_CHANNELS.FILES_SAVE_SQL)!({
        filePath: 'C:/Windows/System32/evil.sql',
        content: 'DROP TABLE x;',
      })
    ).rejects.toThrow(/Unauthorized|approved/i);
  });

  it('handles frameless window minimize, toggleMaximize, isMaximized, and close IPC channels', async () => {
    let maximized = false;
    const minimizeSpy = vi.fn();
    const closeSpy = vi.fn();

    registerIpcHandlers(
      {
        handle(channel: string, fn: (_evt: unknown, ...args: unknown[]) => unknown) {
          handlers.set(channel, async (...args: unknown[]) => fn({}, ...args));
        },
      },
      {
        store,
        sessions,
        pickSqliteFile: vi.fn(async () => null),
        openSqlFile: vi.fn(async () => null),
        saveSqlFile: vi.fn(async () => null),
        windowControls: {
          minimize: minimizeSpy,
          toggleMaximize: () => {
            maximized = !maximized;
            return maximized;
          },
          isMaximized: () => maximized,
          close: closeSpy,
        },
      }
    );

    await handlers.get(IPC_CHANNELS.WINDOW_MINIMIZE)!();
    expect(minimizeSpy).toHaveBeenCalledTimes(1);

    expect(await handlers.get(IPC_CHANNELS.WINDOW_IS_MAXIMIZED)!()).toBe(false);
    expect(await handlers.get(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE)!()).toBe(true);
    expect(await handlers.get(IPC_CHANNELS.WINDOW_IS_MAXIMIZED)!()).toBe(true);

    await handlers.get(IPC_CHANNELS.WINDOW_CLOSE)!();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('fetches paginated/filtered object data, counts rows on demand, and applies mutations transactionally with rollback on error', async () => {
    const sqliteFile = join(tempDir, 'object-detail.sqlite');
    const db = new DatabaseSync(sqliteFile);
    db.exec(`
      CREATE TABLE products (
        id INTEGER PRIMARY KEY,
        code TEXT NOT NULL DEFAULT 'P-000',
        price NUMERIC NOT NULL DEFAULT 10
      );
      INSERT INTO products (code, price) VALUES ('A-100', 25), ('B-200', 50), ('C-300', 75);
    `);
    db.close();

    const saveFn = handlers.get(IPC_CHANNELS.CONNECTIONS_SAVE)!;
    const conn = (await saveFn({
      name: 'Products SQLite',
      dialect: 'sqlite',
      database: 'main',
      sqlitePath: sqliteFile,
    })) as { id: string };

    const fetchFn = handlers.get(IPC_CHANNELS.EXPLORER_FETCH_OBJECT_DATA)!;
    const countFn = handlers.get(IPC_CHANNELS.EXPLORER_COUNT_OBJECT_ROWS)!;
    const applyFn = handlers.get(IPC_CHANNELS.EXPLORER_APPLY_MUTATIONS)!;

    const fetched = (await fetchFn({
      connectionId: conn.id,
      database: 'main',
      schema: 'main',
      table: 'products',
      page: 1,
      pageSize: 2,
      whereClause: 'price >= 25',
      orderByClause: '"price" DESC',
    })) as {
      sql: string;
      columns: Array<{ name: string; isPrimaryKey?: boolean; defaultValue?: string | null }>;
      rows: unknown[][];
    };

    expect(fetched.sql).toBe(
      'SELECT * FROM "products" WHERE price >= 25 ORDER BY "price" DESC LIMIT 2;'
    );
    expect(fetched.columns.find((c) => c.name === 'id')?.isPrimaryKey).toBe(true);
    expect(fetched.columns.find((c) => c.name === 'code')?.defaultValue).toBe("'P-000'");
    expect(fetched.rows).toEqual([
      [3, 'C-300', 75],
      [2, 'B-200', 50],
    ]);

    const totalCount = await countFn({
      connectionId: conn.id,
      database: 'main',
      schema: 'main',
      table: 'products',
      whereClause: 'price >= 50',
    });
    expect(totalCount).toBe(2);

    // Failed second statement in transactional batch must rollback the first statement!
    await expect(
      applyFn({
        connectionId: conn.id,
        database: 'main',
        statements: [
          "UPDATE \"products\" SET \"price\" = 999 WHERE \"id\" = 1;",
          'INSERT INTO "non_existent_table" VALUES (1);',
        ],
        transactional: true,
      })
    ).rejects.toThrow(/non_existent_table/i);

    const afterRollback = (await fetchFn({
      connectionId: conn.id,
      database: 'main',
      schema: 'main',
      table: 'products',
      page: 1,
      pageSize: 10,
      whereClause: 'id = 1',
      orderByClause: '',
    })) as { rows: unknown[][] };
    expect(afterRollback.rows[0][2]).toBe(25);

    // Valid transactional mutation commits cleanly
    await applyFn({
      connectionId: conn.id,
      database: 'main',
      statements: [
        'UPDATE "products" SET "price" = 120 WHERE "id" = 1;',
        'ALTER TABLE "products" ADD COLUMN "stock" INTEGER NULL DEFAULT 5;',
      ],
      transactional: true,
    });

    const afterCommit = (await fetchFn({
      connectionId: conn.id,
      database: 'main',
      schema: 'main',
      table: 'products',
      page: 1,
      pageSize: 10,
      whereClause: 'id = 1',
      orderByClause: '',
    })) as { columns: Array<{ name: string }>; rows: unknown[][] };
    expect(afterCommit.columns.map((c) => c.name)).toContain('stock');
    expect(afterCommit.rows[0]).toEqual([1, 'A-100', 120, 5]);
  });

  it('disconnects an active connection over IPC by invalidating its SessionManager pools and tab sessions', async () => {
    const spy = vi.spyOn(sessions, 'invalidateConnection');
    const disconnectChannel = (IPC_CHANNELS as Record<string, string>).CONNECTIONS_DISCONNECT;
    expect(disconnectChannel).toBe('connections:disconnect');

    const disconnectFn = handlers.get(disconnectChannel);
    expect(disconnectFn).toBeTypeOf('function');

    await disconnectFn!('conn-abc');
    expect(spy).toHaveBeenCalledWith('conn-abc');
  });

  it('skips SessionManager.invalidateConnection when CONNECTIONS_SAVE only updates UI metadata (groupName, environment, color, name) and invalidates when transport fields change', async () => {
    const saveFn = handlers.get(IPC_CHANNELS.CONNECTIONS_SAVE)!;
    const created = (await saveFn({
      name: 'App PG',
      dialect: 'postgres',
      host: '127.0.0.1',
      port: 5432,
      database: 'appdb',
      username: 'postgres',
      password: 'Secret!',
    })) as { id: string };

    const spy = vi.spyOn(sessions, 'invalidateConnection');

    // UI-only metadata update (Move to Group / Environment Tag) must NOT kill open transactions!
    await saveFn({
      id: created.id,
      name: 'App PG Renamed',
      dialect: 'postgres',
      host: '127.0.0.1',
      port: 5432,
      database: 'appdb',
      username: 'postgres',
      groupName: 'Production',
      environment: 'production',
      color: '#ef4444',
      keepExistingPassword: true,
    });
    expect(spy).not.toHaveBeenCalled();

    // Changing database or host MUST invalidate active sessions
    await saveFn({
      id: created.id,
      name: 'App PG Renamed',
      dialect: 'postgres',
      host: '10.0.0.9',
      port: 5432,
      database: 'appdb',
      username: 'postgres',
      groupName: 'Production',
      environment: 'production',
      color: '#ef4444',
      keepExistingPassword: true,
    });
    expect(spy).toHaveBeenCalledWith(created.id);
  });

  it('handles built-in Query Vault list, save, and delete IPC channels', async () => {
    const saveCh = (IPC_CHANNELS as Record<string, string>).SAVED_QUERIES_SAVE;
    const listCh = (IPC_CHANNELS as Record<string, string>).SAVED_QUERIES_LIST;
    const delCh = (IPC_CHANNELS as Record<string, string>).SAVED_QUERIES_DELETE;

    expect(saveCh).toBe('savedQueries:save');
    expect(listCh).toBe('savedQueries:list');
    expect(delCh).toBe('savedQueries:delete');

    const saved = (await handlers.get(saveCh)!({
      title: 'Active Locks Check',
      collection: 'DBA',
      sql: 'SELECT * FROM sys.dm_tran_locks;',
      connectionId: null,
      database: 'master',
      pinned: true,
    })) as { id: string; title: string };

    expect(saved.id).toBeTruthy();
    const list = (await handlers.get(listCh)!()) as Array<{ id: string }>;
    expect(list.map((q) => q.id)).toEqual([saved.id]);

    await handlers.get(delCh)!(saved.id);
    expect(await handlers.get(listCh)!()).toEqual([]);
  });
});
