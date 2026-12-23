import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClickHouseDriver, parseClickHouseRowMutation } from '../../src/main/db/clickhouse-driver';
import type { DatabaseDriver } from '../../src/main/db/driver';
import { MongoDbDriver } from '../../src/main/db/mongodb-driver';
import { OdbcDriver } from '../../src/main/db/odbc-driver';
import { SessionManager } from '../../src/main/db/session-manager';
import { ConfigStore } from '../../src/main/store/config-store';
import { buildNativeBackupPlan, supportsNativeBackup } from '../../src/shared/db-backup';
import {
  buildDataMutationStatements,
  buildObjectDataQuery,
  buildSelectRowsQuery,
} from '../../src/shared/sql-mutations';
import type { ConnectionProfile, DbDialect } from '../../src/shared/types';

const profile = (dialect: DbDialect, extra: Partial<ConnectionProfile> = {}): ConnectionProfile => ({
  id: 'c1',
  name: 'Test',
  dialect,
  database: 'shop',
  readOnly: false,
  ssl: false,
  hasPassword: false,
  updatedAt: '2026-01-01T00:00:00Z',
  ...extra,
});

describe('opening tables', () => {
  it('pages Oracle tables without LIMIT', () => {
    const base = { dialect: 'oracle' as const, schema: 'HR', table: 'EMP', pageSize: 100 };
    expect(buildObjectDataQuery({ ...base, page: 1 })).toBe(
      'SELECT * FROM "HR"."EMP" OFFSET 0 ROWS FETCH NEXT 100 ROWS ONLY;'
    );
    expect(buildObjectDataQuery({ ...base, page: 3, orderByClause: '"ID" DESC' })).toBe(
      'SELECT * FROM "HR"."EMP" ORDER BY "ID" DESC OFFSET 200 ROWS FETCH NEXT 100 ROWS ONLY;'
    );
  });

  it('writes the row query in each engine syntax', () => {
    expect(buildSelectRowsQuery('oracle', 'HR', 'EMP', 5)).toContain('FETCH FIRST 5 ROWS ONLY');
    expect(buildSelectRowsQuery('mssql', 'dbo', 'emp', 5)).toBe('SELECT TOP (5) * FROM [dbo].[emp];');
    expect(buildSelectRowsQuery('postgres', 'public', 'emp', 5)).toContain('LIMIT 5;');
    expect(buildSelectRowsQuery('mongodb', 'default', 'emp', 5)).toBe('db.emp.find({})');
  });

  it('reads MongoDB collections with filter, sort and paging', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ObjectId } = require('mongodb') as { ObjectId: new (hex: string) => unknown };
    const hex = '65ab00000000000000000001';
    const calls: Record<string, unknown> = {};
    const cursor = {
      sort: (s: unknown) => ((calls.sort = s), cursor),
      skip: (n: number) => ((calls.skip = n), cursor),
      limit: (n: number) => ((calls.limit = n), cursor),
      toArray: async () => [{ _id: new ObjectId(hex), n: 1 }],
    };
    const driver = new MongoDbDriver(profile('mongodb'));
    (driver as unknown as { client: unknown }).client = {
      db: () => ({ collection: () => ({ find: (f: unknown) => ((calls.filter = f), cursor) }) }),
      close: async () => undefined,
    };
    const args = { database: 'shop', schema: 'default', table: 'orders', page: 2, pageSize: 10 };
    const out = await driver.fetchObjectData({
      ...args,
      whereClause: `{"_id": {"$oid": "${hex}"}}`,
      orderByClause: '"n" DESC, day',
    });
    expect(out.rows).toEqual([[hex, 1]]);
    expect(String((calls.filter as { _id: unknown })._id)).toBe(hex);
    expect((calls.filter as { _id: object })._id).toBeInstanceOf(ObjectId);
    expect(calls).toMatchObject({ sort: { n: -1, day: 1 }, skip: 10, limit: 11 });
    await expect(driver.fetchObjectData({ ...args, whereClause: `"n" = 1` })).rejects.toThrow(/JSON/);
  });
});

describe('native backup', () => {
  it('is refused for engines without a native tool', () => {
    for (const dialect of ['oracle', 'mongodb', 'clickhouse', 'duckdb', 'odbc'] as const) {
      expect(supportsNativeBackup(dialect)).toBe(false);
      expect(() =>
        buildNativeBackupPlan({ profile: profile(dialect), database: 'shop', outputPath: 'x' })
      ).toThrow(/not available/);
    }
  });
});

describe('cancelling', () => {
  it('stops a running MongoDB query', async () => {
    const driver = new MongoDbDriver(profile('mongodb'));
    (driver as unknown as { client: unknown }).client = {
      db: () => ({
        collection: () => ({
          find: (_f: unknown, o: { signal: AbortSignal }) => ({
            limit: () => ({
              toArray: () =>
                new Promise((_res, rej) =>
                  o.signal.addEventListener('abort', () => rej(o.signal.reason as Error))
                ),
            }),
          }),
        }),
      }),
      close: async () => undefined,
    };
    const session = await driver.createTabSession();
    const pending = session.executeBatch('db.orders.find({})', { rowLimit: 10, startLine: 1 });
    await session.cancelCurrent();
    expect((await pending).messages[0]).toMatchObject({ level: 'error', text: 'Query cancelled.' });
  });

  it('passes the cancel to the ODBC connection', async () => {
    let fail: (e: Error) => void = () => undefined;
    const cancel = vi.fn(async () => fail(new Error('Operation canceled')));
    const conn = {
      query: () => new Promise((_r, rej) => (fail = rej)),
      cancel,
      close: async () => undefined,
    };
    const driver = new OdbcDriver(profile('odbc', { host: 'dsn' }));
    (driver as unknown as { poolPromise: unknown }).poolPromise = Promise.resolve({
      connect: async () => conn,
      close: async () => undefined,
    });
    const session = await driver.createTabSession();
    await session.cancelCurrent();
    const pending = session.executeBatch('SELECT 1', { rowLimit: 10, startLine: 1 });
    await new Promise((r) => setTimeout(r, 5));
    await session.cancelCurrent();
    expect(cancel).toHaveBeenCalledOnce();
    expect((await pending).messages[0].level).toBe('error');
  });
});

describe('ClickHouse over HTTP', () => {
  let server: Server;
  let driver: ClickHouseDriver;
  let seen: Array<{ sql: string; params: URLSearchParams }>;
  let counts: number[];
  let failOn: string | null;

  beforeEach(async () => {
    seen = [];
    counts = [];
    failOn = null;
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const params = new URL(req.url ?? '/', 'http://x').searchParams;
        const sql = Buffer.concat(chunks).toString() || (params.get('query') ?? '');
        seen.push({ sql, params });
        if (sql.includes('sleep')) return; // Never answers, like a long query
        if (failOn && sql.includes(failOn)) {
          res.writeHead(500);
          res.end('Code: 1. DB::Exception: boom. (TEST)');
          return;
        }
        res.end(
          sql.includes('count()')
            ? JSON.stringify({ meta: [{ name: 'c', type: 'UInt64' }], data: [[String(counts.shift())]] })
            : ''
        );
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as AddressInfo;
    driver = new ClickHouseDriver(profile('clickhouse', { host: '127.0.0.1', port }));
  });
  afterEach(async () => {
    await driver.closePool();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });

  const statements = buildDataMutationStatements({
    dialect: 'clickhouse',
    schema: 'shop',
    table: 'orders',
    columns: [
      { name: 'id', dataType: 'UInt32', isPrimaryKey: true },
      { name: 'note', dataType: 'String' },
    ],
    inserts: [],
    updates: [{ keyValues: { id: 7 }, changesByCol: { note: "it's WHERE \\ here" } }],
    deletes: [{ keyValues: { id: 8 } }],
  });

  it('generates ALTER statements whose WHERE is found past quoted text', () => {
    expect(statements).toEqual([
      'ALTER TABLE "shop"."orders" DELETE WHERE "id" = 8;',
      `ALTER TABLE "shop"."orders" UPDATE "note" = 'it''s WHERE \\\\ here' WHERE "id" = 7;`,
    ]);
    expect(parseClickHouseRowMutation(statements[1])).toEqual({
      table: '"shop"."orders"',
      where: '"id" = 7',
    });
    expect(parseClickHouseRowMutation('ALTER TABLE "a" ADD COLUMN "b" String')).toBeNull();
  });

  it('saves edits and waits for them', async () => {
    counts = [1, 1];
    await expect(driver.applyTableMutations({ database: 'shop', statements })).resolves.toEqual({
      affectedRows: 2,
    });
    const alters = seen.filter((s) => s.sql.startsWith('ALTER'));
    expect(alters).toHaveLength(2);
    expect(alters[0].params.get('mutations_sync')).toBe('1');
    expect(alters[0].params.get('database')).toBe('shop');
  });

  it('changes nothing when an edit would hit several rows or none', async () => {
    counts = [1, 3];
    await expect(driver.applyTableMutations({ database: 'shop', statements })).rejects.toThrow(/3 rows/);
    counts = [0];
    await expect(driver.applyTableMutations({ database: 'shop', statements })).rejects.toThrow(/no longer/);
    expect(seen.some((s) => s.sql.startsWith('ALTER'))).toBe(false);
  });

  it('says how much was saved when a later change fails', async () => {
    counts = [1, 1];
    failOn = 'UPDATE';
    await expect(driver.applyTableMutations({ database: 'shop', statements })).rejects.toThrow(/^1 of 2/);
  });

  it('cancels the request and kills the query on the server', async () => {
    const session = await driver.createTabSession('other');
    const pending = session.executeBatch('SELECT sleep(3)', { rowLimit: 10, startLine: 1 });
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    await session.cancelCurrent();
    expect((await pending).messages[0].level).toBe('error');
    expect(seen[0].params.get('database')).toBe('other');
    expect(seen[1].sql).toContain(`KILL QUERY WHERE query_id = '${seen[0].params.get('query_id')}'`);
  });
});

describe('SSH tunnel reconnect', () => {
  it('reopens a dead tunnel once and reports a lost transaction', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dbvolt-ssh-'));
    const store = new ConfigStore(join(dir, 'config.sqlite'), {
      encrypt: (s: string) => s,
      decrypt: (s: string) => s,
    } as never);
    try {
      const conn = store.saveConnection({
        name: 'PG',
        dialect: 'postgres',
        host: 'db',
        database: 'shop',
        sshEnabled: true,
        sshHost: 'bastion',
      });
      const tunnels: Array<{ alive: boolean }> = [];
      const ports: Array<number | undefined> = [];
      const ran: string[] = [];
      const mgr = new SessionManager(
        store,
        (p) => {
          ports.push(p.port);
          return {
            dialect: 'postgres',
            listColumns: async () => [],
            closePool: async () => undefined,
            createTabSession: async () => {
              let tx = false;
              return {
              executeBatch: async (sql: string) => {
                ran.push(sql);
                if (/BEGIN/.test(sql)) tx = true;
                return { resultSets: [], messages: [], affectedRows: 0, hasOpenTransaction: tx };
              },
              cancelCurrent: async () => undefined,
              hasOpenTransaction: () => tx,
              rollbackAndClose: () => new Promise<void>(() => undefined), // dead link: never answers
              };
            },
          } as unknown as DatabaseDriver;
        },
        async () => {
          const t = { alive: true };
          tunnels.push(t);
          return { localPort: 5000 + tunnels.length, isAlive: () => t.alive, close: async () => undefined };
        }
      );
      const run = (tabId: string, sql: string) =>
        mgr.executeTabQuery({ tabId, connectionId: conn.id, sql, rowLimit: 10 });

      await run('t1', 'BEGIN');
      await run('t2', 'SELECT 1');
      tunnels[0].alive = false;

      const [a, b] = await Promise.allSettled([run('t1', 'DELETE FROM x'), run('t2', 'SELECT 2')]);
      expect(a.status).toBe('rejected');
      expect(b.status).toBe('fulfilled');
      expect(ran.join()).not.toContain('DELETE');
      expect(tunnels).toHaveLength(2);
      expect(ports).toEqual([5001, 5002]);
      await expect(run('t1', 'SELECT 3')).resolves.toMatchObject({ hasOpenTransaction: false });
    } finally {
      store.close?.();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 10000);
});
