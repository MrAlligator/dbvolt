import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseDriver } from '../../src/main/db/driver';
import { SessionManager } from '../../src/main/db/session-manager';
import { SqliteDriver } from '../../src/main/db/sqlite-driver';
import type { CredentialVault } from '../../src/main/security/credential-vault';
import { ConfigStore } from '../../src/main/store/config-store';
import type { ConnectionProfile } from '../../src/shared/types';

const plainTestVault: CredentialVault = {
  encrypt: (s) => Buffer.from(s, 'utf8').toString('base64'),
  decrypt: (b) => Buffer.from(b, 'base64').toString('utf8'),
};

describe('SessionManager', () => {
  let tempDir: string;
  let store: ConfigStore;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'dbvolt-sessmgr-'));
    store = new ConfigStore(join(tempDir, 'config.sqlite'), plainTestVault);
  });

  afterEach(() => {
    store.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('persists #temp tables across separate F5 runs on the same tab while isolating metadata lookups and rolling back open transactions on tab close', async () => {
    const dbPath = join(tempDir, 'app.sqlite');
    const profile = store.saveConnection({
      name: 'App SQLite',
      dialect: 'sqlite',
      database: 'main',
      sqlitePath: dbPath,
    });

    const mgr = new SessionManager(store);

    // Run 1: Create a temp table and start an uncommitted transaction on tab-A
    const run1 = await mgr.executeTabQuery({
      tabId: 'tab-A',
      connectionId: profile.id,
      sql: 'CREATE TEMP TABLE temp_items (val INT); BEGIN TRANSACTION; INSERT INTO temp_items VALUES (77);',
      rowLimit: 5000,
    });
    expect(run1.hasOpenTransaction).toBe(true);
    expect(mgr.getTabTransactionState('tab-A')).toBe(true);
    expect(mgr.getOpenTransactionTabIds()).toEqual(['tab-A']);

    // Shared metadata pool works concurrently without touching tab-A's pinned session
    const metaDriver = await mgr.getMetadataDriver(profile.id);
    expect(await metaDriver.listDatabases()).toEqual(['main']);

    // Run 2 on tab-A sees temp_items created in Run 1
    const run2 = await mgr.executeTabQuery({
      tabId: 'tab-A',
      connectionId: profile.id,
      sql: 'SELECT val FROM temp_items;',
      rowLimit: 5000,
    });
    expect(run2.resultSets).toHaveLength(1);
    expect(run2.resultSets[0].rows).toEqual([[77]]);
    expect(run2.hasOpenTransaction).toBe(true);

    // Closing tab-A rolls back and clears open transaction state
    await mgr.closeTabSession('tab-A');
    expect(mgr.getTabTransactionState('tab-A')).toBe(false);
    expect(mgr.getOpenTransactionTabIds()).toEqual([]);

    await mgr.disposeAll();
  });

  it('executes MSSQL GO N batches sequentially and tears down old session when a tab switches connectionId', async () => {
    const connA = store.saveConnection({
      name: 'SQL A',
      dialect: 'mssql',
      host: 'localhost',
      database: 'dbA',
    });
    const connB = store.saveConnection({
      name: 'SQL B',
      dialect: 'sqlite',
      database: 'main',
      sqlitePath: join(tempDir, 'b.sqlite'),
    });

    const rollbackSpy = vi.fn(async () => undefined);
    let mssqlExecCount = 0;

    const customFactory = (p: ConnectionProfile): DatabaseDriver => {
      if (p.dialect === 'sqlite') {
        return new SqliteDriver(p);
      }
      return {
        dialect: 'mssql',
        testConnection: async () => ({ ok: true, serverVersion: '16.0' }),
        listDatabases: async () => ['dbA'],
        listSchemas: async () => ['dbo'],
        listObjects: async () => [],
        listColumns: async () => [],
        getObjectDefinition: async () => '',
        peekRowByColumn: async () => ({
          index: 0,
          columns: [],
          rows: [],
          truncated: false,
          elapsedMs: 1,
        }),
        closePool: async () => undefined,
        createTabSession: async () => ({
          executeBatch: async (sql) => {
            mssqlExecCount++;
            return {
              resultSets: [
                {
                  index: 0,
                  columns: [{ name: 'run', dataType: 'int' }],
                  rows: [[mssqlExecCount]],
                  truncated: false,
                  elapsedMs: 2,
                },
              ],
              messages: [],
              affectedRows: sql ? 0 : 0,
              hasOpenTransaction: true,
              activeDatabase: 'dbA',
            };
          },
          cancelCurrent: async () => undefined,
          hasOpenTransaction: () => true,
          rollbackAndClose: rollbackSpy,
        }),
      };
    };

    const mgr = new SessionManager(store, customFactory);
    const goRes = await mgr.executeTabQuery({
      tabId: 'tab-switch',
      connectionId: connA.id,
      sql: 'SELECT 1;\nGO 3',
      rowLimit: 5000,
    });

    expect(mssqlExecCount).toBe(3);
    expect(goRes.resultSets.map((r) => r.index)).toEqual([0, 1, 2]);
    expect(goRes.resultSets.map((r) => r.rows[0][0])).toEqual([1, 2, 3]);

    // Switching tab-switch from connA to connB rolls back and closes connA's pinned session
    await mgr.executeTabQuery({
      tabId: 'tab-switch',
      connectionId: connB.id,
      sql: 'SELECT 42 AS answer;',
      rowLimit: 5000,
    });
    expect(rollbackSpy).toHaveBeenCalledTimes(1);

    await mgr.disposeAll();
  });

  it('does not substitute "main" when a MySQL connection has a blank default database', async () => {
    const mysqlConn = store.saveConnection({
      name: 'Blank DB MySQL',
      dialect: 'mysql',
      host: '127.0.0.1',
      port: 3306,
      database: '',
      username: 'root',
    });

    let passedDbToSession: string | undefined = 'UNSET';
    const mgr = new SessionManager(store, () => ({
      dialect: 'mysql',
      testConnection: async () => ({ ok: true, serverVersion: '8.0' }),
      listDatabases: async () => ['shop'],
      listSchemas: async () => ['shop'],
      listObjects: async () => [],
      listColumns: async () => [],
      getObjectDefinition: async () => '',
      peekRowByColumn: async () => ({
        index: 0,
        columns: [],
        rows: [],
        truncated: false,
        elapsedMs: 1,
      }),
      closePool: async () => undefined,
      createTabSession: async (db) => {
        passedDbToSession = db;
        return {
          executeBatch: async () => ({
            resultSets: [],
            messages: [],
            affectedRows: 0,
            hasOpenTransaction: false,
            activeDatabase: '',
          }),
          cancelCurrent: async () => undefined,
          hasOpenTransaction: () => false,
          rollbackAndClose: async () => undefined,
        };
      },
    }));

    await mgr.executeTabQuery({
      tabId: 'tab-mysql-blank',
      connectionId: mysqlConn.id,
      sql: 'SHOW DATABASES;',
      rowLimit: 5000,
    });

    expect(passedDbToSession).toBeUndefined();
    await mgr.disposeAll();
  });

  it('blocks write/DDL queries on connections marked readOnly while allowing SELECT', async () => {
    const roConn = store.saveConnection({
      name: 'ReadOnly Prod',
      dialect: 'postgres',
      host: '127.0.0.1',
      port: 5432,
      database: 'prod',
      username: 'reader',
      readOnly: true,
    });

    let executedCount = 0;
    const mgr = new SessionManager(store, () => ({
      dialect: 'postgres',
      testConnection: async () => ({ ok: true, serverVersion: '16' }),
      listDatabases: async () => ['prod'],
      listSchemas: async () => ['public'],
      listObjects: async () => [],
      listColumns: async () => [],
      getObjectDefinition: async () => '',
      peekRowByColumn: async () => ({
        index: 0,
        columns: [],
        rows: [],
        truncated: false,
        elapsedMs: 1,
      }),
      closePool: async () => undefined,
      createTabSession: async () => ({
        executeBatch: async () => {
          executedCount++;
          return {
            resultSets: [],
            messages: [],
            affectedRows: 0,
            hasOpenTransaction: false,
          };
        },
        cancelCurrent: async () => undefined,
        hasOpenTransaction: () => false,
        rollbackAndClose: async () => undefined,
      }),
    }));

    await mgr.executeTabQuery({
      tabId: 'tab-ro',
      connectionId: roConn.id,
      sql: 'SELECT 1;',
      rowLimit: 100,
    });
    expect(executedCount).toBe(1);

    await expect(
      mgr.executeTabQuery({
        tabId: 'tab-ro',
        connectionId: roConn.id,
        sql: 'DELETE FROM users WHERE id = 1;',
        rowLimit: 100,
      })
    ).rejects.toThrow(/read-only/i);
    expect(executedCount).toBe(1);

    await mgr.disposeAll();
  });

  it('cancels a slow query when queryTimeoutMs expires and records a timeout error message', async () => {
    const conn = store.saveConnection({
      name: 'Slow Conn',
      dialect: 'postgres',
      host: '127.0.0.1',
      port: 5432,
      database: 'appdb',
      username: 'postgres',
    });

    const cancelSpy = vi.fn(async () => undefined);
    const mgr = new SessionManager(store, () => ({
      dialect: 'postgres',
      testConnection: async () => ({ ok: true, serverVersion: '16.0' }),
      listDatabases: async () => ['appdb'],
      listSchemas: async () => ['public'],
      listObjects: async () => [],
      listColumns: async () => [],
      getObjectDefinition: async () => '',
      peekRowByColumn: async () => ({
        index: 0,
        columns: [],
        rows: [],
        truncated: false,
        elapsedMs: 1,
      }),
      closePool: async () => undefined,
      createTabSession: async () => ({
        executeBatch: async () => {
          await new Promise((r) => setTimeout(r, 80));
          return {
            resultSets: [],
            messages: [],
            affectedRows: 0,
            hasOpenTransaction: false,
          };
        },
        cancelCurrent: cancelSpy,
        hasOpenTransaction: () => false,
        rollbackAndClose: async () => undefined,
      }),
    }));

    const res = await mgr.executeTabQuery({
      tabId: 'tab-timeout',
      connectionId: conn.id,
      sql: 'SELECT pg_sleep(5);',
      rowLimit: 100,
      queryTimeoutMs: 25,
    });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(res.cancelled).toBe(true);
    expect(res.messages.some((m) => m.level === 'error' && /timed out/i.test(m.text))).toBe(true);

    await mgr.disposeAll();
  });
});
