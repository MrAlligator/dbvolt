import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { MssqlDriver } from '../../src/main/db/mssql-driver';
import { MysqlDriver } from '../../src/main/db/mysql-driver';
import { PostgresDriver } from '../../src/main/db/postgres-driver';
import type { ConnectionProfile } from '../../src/shared/types';

const baseMssqlProfile: ConnectionProfile = {
  id: 'mssql-1',
  name: 'Local SQL Server',
  dialect: 'mssql',
  host: 'localhost',
  port: 1433,
  database: 'AdventureWorks',
  username: 'sa',
  authType: 'sql',
  hasPassword: true,
  updatedAt: '2026-12-09T00:00:00.000Z',
};

describe('MssqlDriver', () => {
  it('enables ARITHABORT, captures PRINT info messages, preserves duplicate columns across multi-recordsets, and cancels active requests', async () => {
    let capturedConfig: Record<string, unknown> | undefined;
    let cancelSpy = vi.fn();

    const fakePoolFactory = async (config: Record<string, unknown>) => {
      capturedConfig = config;
      return {
        close: vi.fn(async () => undefined),
        request() {
          const emitter = new EventEmitter() as EventEmitter & {
            arrayRowMode: boolean;
            input: ReturnType<typeof vi.fn>;
            cancel: ReturnType<typeof vi.fn>;
            query: (sql: string) => Promise<unknown>;
          };
          emitter.arrayRowMode = false;
          emitter.input = vi.fn().mockReturnThis();
          emitter.cancel = cancelSpy;
          emitter.query = async (sql: string) => {
            if (sql.includes('@@TRANCOUNT')) {
              return {
                recordsets: [[[1, 'SalesDB']]],
                columns: [[{ name: 'trancount', type: { name: 'Int' } }, { name: 'dbname', type: { name: 'NVarChar' } }]],
                rowsAffected: [],
              };
            }
            if (sql.includes('IF @@TRANCOUNT > 0 ROLLBACK')) {
              return { recordsets: [], columns: [], rowsAffected: [] };
            }
            if (sql.includes('WAITFOR DELAY')) {
              await new Promise((r) => setTimeout(r, 40));
              return { recordsets: [], columns: [], rowsAffected: [] };
            }
            emitter.emit('info', { message: 'Starting report batch', number: 0, lineNumber: 1 });
            return {
              recordsets: [
                [[1, 10, 9007199254740993n]],
                [['Summary OK']],
              ],
              columns: [
                [
                  { name: 'id', type: { name: 'Int' } },
                  { name: 'id', type: { name: 'Int' } },
                  { name: 'snowflake', type: { name: 'BigInt' } },
                ],
                [{ name: 'status', type: { name: 'NVarChar' } }],
              ],
              rowsAffected: [1, 1],
            };
          };
          return emitter;
        },
      };
    };

    const driver = new MssqlDriver(baseMssqlProfile, 'Secret123!', {
      createSqlPool: fakePoolFactory,
    });

    const session = await driver.createTabSession('AdventureWorks');
    const out = await session.executeBatch('SELECT a.id, b.id, a.snowflake FROM a JOIN b ON 1=1; SELECT \'Summary OK\';', {
      rowLimit: 5000,
      startLine: 10,
    });

    expect((capturedConfig?.options as Record<string, unknown>)?.enableArithAbort).toBe(true);
    expect(out.resultSets).toHaveLength(2);
    expect(out.resultSets[0].columns.map((c) => c.name)).toEqual(['id', 'id', 'snowflake']);
    expect(out.resultSets[0].rows[0]).toEqual([1, 10, '9007199254740993']);
    expect(out.resultSets[1].rows[0]).toEqual(['Summary OK']);
    expect(out.messages.some((m) => m.text.includes('Starting report batch'))).toBe(true);
    expect(out.hasOpenTransaction).toBe(true);
    expect(out.activeDatabase).toBe('SalesDB');

    const inFlight = session.executeBatch("WAITFOR DELAY '00:00:10';", {
      rowLimit: 5000,
      startLine: 1,
    });
    await session.cancelCurrent();
    await inFlight;
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    await session.rollbackAndClose();
    expect(session.hasOpenTransaction()).toBe(false);
  });

  it('builds Windows Authentication ODBC connection string and reports actionable guidance if ODBC driver is missing', async () => {
    let capturedWinConfig: Record<string, unknown> | undefined;
    const winProfile: ConnectionProfile = {
      ...baseMssqlProfile,
      authType: 'windows',
      username: undefined,
      hasPassword: false,
    };

    const failingWinFactory = async (config: Record<string, unknown>) => {
      capturedWinConfig = config;
      throw new Error('[Microsoft][ODBC Driver Manager] Data source name not found and no default driver specified');
    };

    const driver = new MssqlDriver(winProfile, undefined, {
      createWindowsAuthPool: failingWinFactory,
    });

    await expect(driver.testConnection()).rejects.toThrow(/ODBC Driver 18|ODBC Driver 17/i);
    expect(String(capturedWinConfig?.connectionString)).toContain('Trusted_Connection=Yes');
  });
});

describe('PostgresDriver', () => {
  it('uses array rowMode to preserve duplicate columns, captures RAISE NOTICE events, and cancels via pg_cancel_backend', async () => {
    const cancelQueries: Array<{ text: string; values?: unknown[] }> = [];

    const fakeClient = new EventEmitter() as EventEmitter & {
      processID: number;
      query: (cfg: string | { text: string; rowMode?: string; values?: unknown[] }) => Promise<unknown>;
      release: ReturnType<typeof vi.fn>;
    };
    fakeClient.processID = 7788;
    fakeClient.release = vi.fn();
    fakeClient.query = async (cfg) => {
      const text = typeof cfg === 'string' ? cfg : cfg.text;
      if (text.includes('pg_current_xact_id_if_assigned')) {
        return { rows: [{ in_tx: true, db: 'appdb' }] };
      }
      if (text === 'ROLLBACK') {
        return { rows: [] };
      }
      fakeClient.emit('notice', { message: 'reindexing partition 2' });
      return [
        {
          command: 'SELECT',
          fields: [
            { name: 'id', dataTypeID: 23 },
            { name: 'id', dataTypeID: 23 },
          ],
          rows: [[5, 99]],
          rowCount: 1,
        },
        {
          command: 'UPDATE',
          fields: [],
          rows: [],
          rowCount: 3,
        },
      ];
    };

    const driver = new PostgresDriver(
      {
        id: 'pg-1',
        name: 'Local PG',
        dialect: 'postgres',
        host: '127.0.0.1',
        port: 5432,
        database: 'appdb',
        username: 'postgres',
        hasPassword: true,
        updatedAt: '2026-12-09T00:00:00.000Z',
      },
      'pgpass',
      {
        createPool: () => ({
          connect: async () => fakeClient,
          query: async (text: string, values?: unknown[]) => {
            cancelQueries.push({ text, values });
            return { rows: [{ pg_cancel_backend: true }] };
          },
          end: async () => undefined,
        }),
      }
    );

    const session = await driver.createTabSession('appdb');
    const out = await session.executeBatch('SELECT u.id, o.id FROM u JOIN o ON true; UPDATE u SET seen = true;', {
      rowLimit: 5000,
      startLine: 1,
    });

    expect(out.resultSets).toHaveLength(1);
    expect(out.resultSets[0].columns.map((c) => c.name)).toEqual(['id', 'id']);
    expect(out.resultSets[0].rows[0]).toEqual([5, 99]);
    expect(out.affectedRows).toBe(3);
    expect(out.messages.some((m) => m.level === 'notice' && m.text.includes('reindexing partition 2'))).toBe(true);
    expect(out.hasOpenTransaction).toBe(true);

    await session.cancelCurrent();
    expect(cancelQueries[0]).toEqual({
      text: 'SELECT pg_cancel_backend($1)',
      values: [7788],
    });

    await session.rollbackAndClose();
    expect(fakeClient.release).toHaveBeenCalled();
  });
});

describe('MysqlDriver', () => {
  it('enables multipleStatements + bigNumberStrings, stacks multi-SELECT results with duplicate columns, and cancels via KILL QUERY', async () => {
    let capturedConnOpts: Record<string, unknown> | undefined;
    const killedQueries: string[] = [];

    const driver = new MysqlDriver(
      {
        id: 'mysql-1',
        name: 'Laragon MySQL',
        dialect: 'mysql',
        host: '127.0.0.1',
        port: 3306,
        database: 'shop',
        username: 'root',
        hasPassword: false,
        updatedAt: '2026-12-09T00:00:00.000Z',
      },
      undefined,
      {
        createConnection: async (opts) => {
          capturedConnOpts = opts;
          return {
            threadId: 404,
            query: async (q: string | { sql: string; rowsAsArray?: boolean }) => {
              const sql = typeof q === 'string' ? q : q.sql;
              if (sql.startsWith('KILL QUERY')) {
                killedQueries.push(sql);
                return [{ affectedRows: 0 }, undefined];
              }
              if (sql.includes('@@in_transaction')) {
                return [[{ in_tx: 0, db: 'shop' }], []];
              }
              return [
                [
                  [[1, 200, '9007199254740993']],
                  [['paid']],
                ],
                [
                  [
                    { name: 'id', columnType: 3 },
                    { name: 'id', columnType: 3 },
                    { name: 'external_id', columnType: 8 },
                  ],
                  [{ name: 'state', columnType: 253 }],
                ],
              ];
            },
            end: async () => undefined,
          };
        },
      }
    );

    const session = await driver.createTabSession('shop');
    const out = await session.executeBatch('SELECT a.id, b.id, a.external_id FROM a JOIN b; SELECT state FROM b;', {
      rowLimit: 5000,
      startLine: 1,
    });

    expect(capturedConnOpts?.multipleStatements).toBe(true);
    expect(capturedConnOpts?.supportBigNumbers).toBe(true);
    expect(capturedConnOpts?.bigNumberStrings).toBe(true);
    expect(out.resultSets).toHaveLength(2);
    expect(out.resultSets[0].columns.map((c) => c.name)).toEqual(['id', 'id', 'external_id']);
    expect(out.resultSets[0].rows[0]).toEqual([1, 200, '9007199254740993']);
    expect(out.resultSets[1].rows[0]).toEqual(['paid']);

    await session.cancelCurrent();
    expect(killedQueries).toContain('KILL QUERY 404');
    await session.rollbackAndClose();
  });
});
