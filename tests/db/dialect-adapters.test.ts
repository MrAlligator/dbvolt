import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { MssqlDriver, type MssqlRequestLike } from '../../src/main/db/mssql-driver';
import { MysqlDriver } from '../../src/main/db/mysql-driver';
import { PostgresDriver, type PgClientLike } from '../../src/main/db/postgres-driver';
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
          const emitter = new EventEmitter() as MssqlRequestLike;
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
      host: '.\\SQLEXPRESS',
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
    expect(String(capturedWinConfig?.connectionString)).toContain('Server=localhost\\SQLEXPRESS');
    expect((capturedWinConfig?.options as Record<string, unknown>)?.useNumericString).toBe(true);
  });

  it('marks TabSession requests with _isBatch = true (execSqlBatch) so #temp tables and USE <db> persist', async () => {
    let sawIsBatchFlag = false;
    let normalizedServer: unknown;

    const driver = new MssqlDriver(
      { ...baseMssqlProfile, host: '.\\SQLEXPRESS' },
      'Secret123!',
      {
        createSqlPool: async (cfg) => {
          normalizedServer = cfg.server;
          const poolEmitter = new EventEmitter() as EventEmitter & {
            close: () => Promise<void>;
            request: () => MssqlRequestLike & { _isBatch?: boolean };
          };
          poolEmitter.close = async () => {
            throw new Error('socket already closed');
          };
          poolEmitter.request = () => {
            const req = new EventEmitter() as MssqlRequestLike & { _isBatch?: boolean };
            req.arrayRowMode = false;
            req.input = vi.fn().mockReturnThis();
            req.cancel = vi.fn();
            req.query = async (sql: string) => {
              if (!sql.includes('@@TRANCOUNT') && !sql.includes('ROLLBACK')) {
                sawIsBatchFlag = Boolean(req._isBatch);
              }
              return { recordsets: [], columns: [], rowsAffected: [1] };
            };
            return req;
          };
          return poolEmitter;
        },
      }
    );

    const session = await driver.createTabSession('AdventureWorks');
    await session.executeBatch('CREATE TABLE #t (id INT);', { rowLimit: 5000, startLine: 1 });
    expect(sawIsBatchFlag).toBe(true);
    expect(normalizedServer).toBe('localhost');
    await expect(session.rollbackAndClose()).resolves.toBeUndefined();
  });

  it('formats full SQL Server column types (nvarchar length/max, decimal precision/scale, datetime2 scale) and extracts default constraint metadata', async () => {
    const driver = new MssqlDriver(baseMssqlProfile, 'Secret123!', {
      createSqlPool: async () => ({
        close: vi.fn(async () => undefined),
        request() {
          const req = new EventEmitter() as MssqlRequestLike;
          req.arrayRowMode = true;
          req.input = vi.fn().mockReturnThis();
          req.cancel = vi.fn();
          req.query = async () => ({
            recordsets: [
              [
                // col_name, type_name, max_length, precision, scale, is_nullable, is_pk, is_identity, is_computed, dc_name, dc_def, fk_name, ref_schema, ref_table, ref_col
                ['id', 'int', 4, 10, 0, false, true, true, false, null, null, null, null, null, null],
                ['code', 'nvarchar', 40, 0, 0, false, false, false, false, 'DF_sales_code', "('N/A')", null, null, null, null],
                ['notes', 'nvarchar', -1, 0, 0, true, false, false, false, null, null, null, null, null, null],
                ['amount', 'decimal', 9, 18, 2, false, false, false, false, 'DF_sales_amt', '((0.00))', null, null, null, null],
                ['created_at', 'datetime2', 8, 27, 3, false, false, false, false, null, null, null, null, null, null],
              ],
            ],
          });
          return req;
        },
      }),
    });

    const cols = await driver.listColumns('AdventureWorks', 'dbo', 'Sales');
    expect(cols).toEqual([
      {
        name: 'id',
        dataType: 'int',
        nullable: false,
        isPrimaryKey: true,
        isAutoIncrement: true,
        isComputed: false,
        defaultValue: null,
        defaultConstraintName: undefined,
        foreignKey: undefined,
      },
      {
        name: 'code',
        dataType: 'nvarchar(20)',
        nullable: false,
        isPrimaryKey: false,
        isAutoIncrement: false,
        isComputed: false,
        defaultValue: "('N/A')",
        defaultConstraintName: 'DF_sales_code',
        foreignKey: undefined,
      },
      {
        name: 'notes',
        dataType: 'nvarchar(max)',
        nullable: true,
        isPrimaryKey: false,
        isAutoIncrement: false,
        isComputed: false,
        defaultValue: null,
        defaultConstraintName: undefined,
        foreignKey: undefined,
      },
      {
        name: 'amount',
        dataType: 'decimal(18, 2)',
        nullable: false,
        isPrimaryKey: false,
        isAutoIncrement: false,
        isComputed: false,
        defaultValue: '((0.00))',
        defaultConstraintName: 'DF_sales_amt',
        foreignKey: undefined,
      },
      {
        name: 'created_at',
        dataType: 'datetime2(3)',
        nullable: false,
        isPrimaryKey: false,
        isAutoIncrement: false,
        isComputed: false,
        defaultValue: null,
        defaultConstraintName: undefined,
        foreignKey: undefined,
      },
    ]);
  });

  it('streams rows and cancels early at rowLimit + 1 on single SELECT without surfacing ECANCEL', async () => {
    const cancelSpy = vi.fn();
    const driver = new MssqlDriver(baseMssqlProfile, 'Secret123!', {
      createSqlPool: async () => ({
        close: vi.fn(async () => undefined),
        request() {
          const req = new EventEmitter() as MssqlRequestLike;
          req.arrayRowMode = true;
          req.input = vi.fn().mockReturnThis();
          req.cancel = cancelSpy;
          req.query = async (sql: string) => {
            if (/@@TRANCOUNT|SET ARITHABORT/i.test(sql)) {
              return { recordsets: [[[0, 'AdventureWorks']]] };
            }
            req.emit('recordset', [{ name: 'id', type: { name: 'Int' } }]);
            for (let i = 1; i <= 150; i++) {
              req.emit('row', [i]);
            }
            // Simulate tedious emitting ECANCEL after req.cancel()
            req.emit('error', Object.assign(new Error('Cancelled.'), { code: 'ECANCEL' }));
            return { recordsets: [], rowsAffected: [0] };
          };
          return req;
        },
      }),
    });

    const session = await driver.createTabSession('AdventureWorks');
    const out = await session.executeBatch('SELECT * FROM dbo.tbtItemH;', {
      rowLimit: 100,
      startLine: 1,
    });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(out.messages.filter((m) => m.level === 'error')).toHaveLength(0);
    expect(out.resultSets).toHaveLength(1);
    expect(out.resultSets[0].rows).toHaveLength(100);
    expect(out.resultSets[0].truncated).toBe(true);
    await session.rollbackAndClose();
  });
});

describe('PostgresDriver', () => {
  it('uses array rowMode to preserve duplicate columns, captures RAISE NOTICE events, and cancels via pg_cancel_backend', async () => {
    const cancelQueries: Array<{ text: string; values?: unknown[] }> = [];

    const fakeClient = new EventEmitter() as PgClientLike & {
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

  it('isolates pinned tab sessions on dedicated pg.Clients (never starving metadata pool) and preserves read-only transaction state', async () => {
    let poolConnectCalls = 0;
    let dedicatedClientsCreated = 0;

    const driver = new PostgresDriver(
      {
        id: 'pg-2',
        name: 'PG Isolated',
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
        createPool: () => {
          const p = new EventEmitter() as EventEmitter & {
            connect: () => Promise<PgClientLike>;
            query: () => Promise<{ rows: unknown[] }>;
            end: () => Promise<void>;
          };
          p.connect = async () => {
            poolConnectCalls++;
            throw new Error('TabSession must not borrow from metadata pool');
          };
          p.query = async () => ({ rows: [] });
          p.end = async () => undefined;
          return p;
        },
        createDedicatedClient: async () => {
          dedicatedClientsCreated++;
          let inTx = false;
          const c = new EventEmitter() as PgClientLike & { end: () => Promise<void> };
          c.processID = 9000 + dedicatedClientsCreated;
          c.release = vi.fn();
          c.end = vi.fn(async () => undefined);
          c.query = async (cfg) => {
            const text = typeof cfg === 'string' ? cfg : cfg.text;
            if (/START TRANSACTION/i.test(text)) inTx = true;
            if (/^ROLLBACK/i.test(text)) inTx = false;
            if (text.includes('pg_stat_activity')) {
              return { rows: [{ in_tx: inTx, db: 'appdb' }] };
            }
            return { command: 'SELECT', fields: [{ name: 'ok', dataTypeID: 23 }], rows: [[1]], rowCount: 1 };
          };
          return c;
        },
      }
    );

    const sessions = await Promise.all(
      Array.from({ length: 8 }, () => driver.createTabSession('appdb'))
    );
    expect(dedicatedClientsCreated).toBe(8);
    expect(poolConnectCalls).toBe(0);

    await sessions[0].executeBatch('-- leading comment\nSTART TRANSACTION;', {
      rowLimit: 5000,
      startLine: 1,
    });
    const afterReadOnlySelect = await sessions[0].executeBatch('SELECT 1;', {
      rowLimit: 5000,
      startLine: 1,
    });
    expect(afterReadOnlySelect.hasOpenTransaction).toBe(true);

    for (const s of sessions) {
      await s.rollbackAndClose();
    }
  });

  it('includes procedures, functions, and column nullability in Postgres getDatabaseSchemaBundle', async () => {
    const driver = new PostgresDriver(
      {
        id: 'pg-bundle',
        name: 'PG Bundle',
        dialect: 'postgres',
        host: '127.0.0.1',
        port: 5432,
        database: 'appdb',
        username: 'postgres',
        hasPassword: false,
        updatedAt: '2026-12-09T00:00:00.000Z',
      },
      undefined,
      {
        createPool: () => {
          const p = new EventEmitter() as EventEmitter & {
            connect: () => Promise<PgClientLike>;
            query: (sql: string) => Promise<{ rows: unknown[] }>;
            end: () => Promise<void>;
          };
          p.connect = async () => {
            throw new Error('unexpected connect');
          };
          p.query = async (sql: string) => {
            if (sql.includes('pg_catalog.pg_class')) {
              return {
                rows: [
                  {
                    schema_name: 'public',
                    obj_name: 'orders',
                    obj_kind: 'r',
                    col_name: 'order_id',
                    data_type: 'bigint',
                    is_nullable: false,
                  },
                ],
              };
            }
            if (sql.includes('pg_catalog.pg_proc')) {
              return {
                rows: [
                  { schema_name: 'public', obj_name: 'sp_close_month', pro_kind: 'p' },
                  { schema_name: 'public', obj_name: 'fn_tax_rate', pro_kind: 'f' },
                ],
              };
            }
            return { rows: [] };
          };
          p.end = async () => undefined;
          return p;
        },
      }
    );

    const bundle = await driver.getDatabaseSchemaBundle('appdb');
    expect(bundle.objects.map((o) => `${o.kind}:${o.name}`)).toEqual([
      'table:orders',
      'procedure:sp_close_month',
      'function:fn_tax_rate',
    ]);
    expect(bundle.objects[0].columns[0]).toMatchObject({
      name: 'order_id',
      dataType: 'bigint',
      nullable: false,
    });
    await driver.closePool();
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

  it('maps MySQL "at line N" syntax error offsets relative to selection startLine', async () => {
    const driver = new MysqlDriver(
      {
        id: 'mysql-err',
        name: 'MySQL Err',
        dialect: 'mysql',
        host: '127.0.0.1',
        port: 3306,
        database: '',
        username: 'root',
        hasPassword: false,
        updatedAt: '2026-12-09T00:00:00.000Z',
      },
      undefined,
      {
        createConnection: async () => {
          const c = new EventEmitter() as EventEmitter & {
            threadId: number;
            query: (q: unknown) => Promise<[unknown, unknown]>;
            end: () => Promise<void>;
          };
          c.threadId = 505;
          c.query = async (q) => {
            const sql = typeof q === 'string' ? q : (q as { sql: string }).sql;
            if (sql.includes('@@in_transaction')) return [[{ in_tx: 0, db: '' }], []];
            throw new Error(
              "You have an error in your SQL syntax; check the manual near 'FRO users' at line 3"
            );
          };
          c.end = async () => undefined;
          return c;
        },
      }
    );

    const session = await driver.createTabSession(undefined);
    const out = await session.executeBatch('SELECT 1\n,\nFRO users', {
      rowLimit: 5000,
      startLine: 42,
    });
    expect(out.messages[0].line).toBe(44);
    await session.rollbackAndClose();
  });

  it('includes procedures, functions, and full COLUMN_TYPE in MySQL getDatabaseSchemaBundle', async () => {
    const driver = new MysqlDriver(
      {
        id: 'mysql-bundle',
        name: 'MySQL Bundle',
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
        createConnection: async () => ({
          threadId: 909,
          query: async (q: unknown) => {
            const sql = typeof q === 'string' ? q : (q as { sql: string }).sql;
            if (sql.includes('INFORMATION_SCHEMA.TABLES')) {
              return [
                [
                  {
                    obj_name: 'products',
                    obj_type: 'BASE TABLE',
                    col_name: 'sku',
                    data_type: 'varchar(64)',
                    is_nullable: 'NO',
                    col_key: 'PRI',
                  },
                ],
                [],
              ];
            }
            if (sql.includes('INFORMATION_SCHEMA.ROUTINES')) {
              return [
                [
                  { obj_name: 'sp_restock', routine_type: 'PROCEDURE' },
                  { obj_name: 'fn_margin', routine_type: 'FUNCTION' },
                ],
                [],
              ];
            }
            return [[], []];
          },
          end: async () => undefined,
        }),
      }
    );

    const bundle = await driver.getDatabaseSchemaBundle('shop');
    expect(bundle.objects.map((o) => `${o.kind}:${o.name}`)).toEqual([
      'table:products',
      'procedure:sp_restock',
      'function:fn_margin',
    ]);
    expect(bundle.objects[0].columns[0]).toMatchObject({
      name: 'sku',
      dataType: 'varchar(64)',
      nullable: false,
      isPrimaryKey: true,
    });
    await driver.closePool();
  });

  it('stops MySQL streaming early at rowLimit and marks truncated', async () => {
    const killedThreads: string[] = [];
    const driver = new MysqlDriver(
      {
        id: 'mysql-stream',
        name: 'MySQL Stream',
        dialect: 'mysql',
        host: 'localhost',
        port: 3306,
        database: 'shop',
        username: 'root',
        hasPassword: true,
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
      'secret',
      {
        createConnection: async () => ({
          threadId: 4242,
          connection: {
            query: () => {
              const emitter = new EventEmitter();
              queueMicrotask(() => {
                emitter.emit('fields', [{ name: 'id', columnType: 3 }]);
                emitter.emit('result', [1]);
                emitter.emit('result', [2]);
                emitter.emit('result', [3]);
                emitter.emit('error', Object.assign(new Error('Query execution was interrupted'), { code: 'ER_QUERY_INTERRUPTED', errno: 1317 }));
              });
              return emitter;
            },
          },
          query: async (q: unknown) => {
            const sql = typeof q === 'string' ? q : (q as { sql: string }).sql;
            if (sql.startsWith('KILL QUERY')) {
              killedThreads.push(sql);
              return [[], []];
            }
            return [[{ in_tx: 0, db: 'shop' }], []];
          },
          end: async () => undefined,
        }),
      }
    );

    const session = await driver.createTabSession('shop');
    const out = await session.executeBatch('SELECT id FROM big_table;', {
      rowLimit: 2,
      startLine: 1,
    });

    expect(out.resultSets).toHaveLength(1);
    expect(out.resultSets[0].rows).toEqual([[1], [2]]);
    expect(out.resultSets[0].truncated).toBe(true);
    expect(killedThreads).toEqual(['KILL QUERY 4242']);
    await session.rollbackAndClose();
  });

  it('stops Postgres streaming early at rowLimit and marks truncated', async () => {
    const cancelledPids: number[] = [];
    const driver = new PostgresDriver(
      {
        id: 'pg-stream',
        name: 'PG Stream',
        dialect: 'postgres',
        host: 'localhost',
        port: 5432,
        database: 'app',
        username: 'postgres',
        hasPassword: true,
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
      'secret',
      {
        createQuery: () => new EventEmitter(),
        createPool: () => ({
          connect: async () => {
            const client = new EventEmitter() as PgClientLike;
            client.processID = 777;
            client.query = ((arg: unknown) => {
              if (arg instanceof EventEmitter) {
                queueMicrotask(() => {
                  const resMeta = { fields: [{ name: 'id', dataTypeID: 23 }] };
                  arg.emit('row', [10], resMeta);
                  arg.emit('row', [20], resMeta);
                  arg.emit('row', [30], resMeta);
                  arg.emit('error', Object.assign(new Error('canceling statement due to user request'), { code: '57014' }));
                });
                return arg;
              }
              return Promise.resolve({ rows: [{ in_tx: false, db: 'app' }], rowCount: 1 });
            }) as unknown as PgClientLike['query'];
            client.release = () => undefined;
            return client;
          },
          query: async (sql: string, values?: unknown[]) => {
            if (sql.includes('pg_cancel_backend') && Array.isArray(values)) {
              cancelledPids.push(Number(values[0]));
            }
            return { rows: [], rowCount: 0 };
          },
          end: async () => undefined,
        }),
      }
    );

    const session = await driver.createTabSession('app');
    const out = await session.executeBatch('SELECT id FROM big_table;', {
      rowLimit: 2,
      startLine: 1,
    });

    expect(out.resultSets).toHaveLength(1);
    expect(out.resultSets[0].rows).toEqual([[10], [20]]);
    expect(out.resultSets[0].truncated).toBe(true);
    expect(cancelledPids).toEqual([777]);
    await session.rollbackAndClose();
    await driver.closePool();
  });
});
