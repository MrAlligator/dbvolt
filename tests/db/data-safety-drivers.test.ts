import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import { serializeCellValue } from '../../src/main/db/driver';
import { DuckDbDriver } from '../../src/main/db/duckdb-driver';
import { OdbcDriver } from '../../src/main/db/odbc-driver';
import { serializeOracleValue } from '../../src/main/db/oracle-driver';
import { pgTypeOverrides, PostgresDriver, type PgClientLike } from '../../src/main/db/postgres-driver';
import { SqliteDriver } from '../../src/main/db/sqlite-driver';
import { buildTransferInsertStatements } from '../../src/shared/data-transfer';
import type { ConnectionProfile, DbDialect } from '../../src/shared/types';

const profile = (dialect: DbDialect, over: Partial<ConnectionProfile> = {}): ConnectionProfile => ({
  id: 'p',
  name: 'p',
  dialect,
  database: 'app',
  hasPassword: false,
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});
const opts = { rowLimit: null, startLine: 1 };

describe('DuckDB sessions', () => {
  it('rolls back, keeps temp tables, and reports errors without losing the transaction', async () => {
    const driver = new DuckDbDriver(profile('duckdb', { database: ':memory:' }));
    const session = await driver.createTabSession();
    await session.executeBatch('CREATE TABLE t(n INTEGER); INSERT INTO t VALUES (1);', opts);

    const begin = await session.executeBatch('BEGIN; UPDATE t SET n = 99;', opts);
    expect(begin.hasOpenTransaction).toBe(true);
    expect(begin.affectedRows).toBe(1);
    expect((await session.executeBatch('ROLLBACK;', opts)).messages[0].level).toBe('info');
    expect((await session.executeBatch('SELECT n FROM t', opts)).resultSets[0].rows).toEqual([[1]]);

    await session.executeBatch('CREATE TEMP TABLE z AS SELECT 5 AS a', opts);
    expect((await session.executeBatch('SELECT a FROM z', opts)).resultSets[0].rows).toEqual([[5]]);
    expect((await session.executeBatch('SELECT * FROM nope', opts)).messages[0].level).toBe('error');

    // Closing the tab discards uncommitted work
    await session.executeBatch('BEGIN; DELETE FROM t;', opts);
    await session.rollbackAndClose();
    const next = await driver.createTabSession();
    expect((await next.executeBatch('SELECT count(*) FROM t', opts)).resultSets[0].rows).toEqual([[1]]);
    await next.rollbackAndClose();
    await driver.closePool();
  });

  it('returns readable dates and round-trips binary data', async () => {
    const driver = new DuckDbDriver(profile('duckdb', { database: ':memory:' }));
    const session = await driver.createTabSession();
    await session.executeBatch("CREATE TABLE b AS SELECT DATE '2024-01-15' d, unhex('00FF10') x", opts);
    const src = (await session.executeBatch('SELECT * FROM b', { ...opts, binaryMode: 'hex' })).resultSets[0];
    expect(src.rows[0][0]).toBe('2024-01-15');
    const [insert] = buildTransferInsertStatements({
      targetDialect: 'duckdb', targetSchema: 'main', targetTable: 'b', targetColumns: ['d', 'x'], rows: src.rows,
    });
    expect((await session.executeBatch(insert, opts)).messages[0].level).toBe('info');
    const check = await session.executeBatch('SELECT count(DISTINCT x), count(*) FROM b', opts);
    expect(check.resultSets[0].rows).toEqual([[1, 2]]);
    await session.rollbackAndClose();
    await driver.closePool();
  });

  it('opens read-only files without write access', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dbvolt-duck-'));
    const path = join(dir, 'a.duckdb');
    try {
      const rw = new DuckDbDriver(profile('duckdb', { sqlitePath: path }));
      const s1 = await rw.createTabSession();
      await s1.executeBatch('CREATE TABLE t(n INTEGER)', opts);
      await s1.rollbackAndClose();
      await rw.closePool();

      const ro = new DuckDbDriver(profile('duckdb', { sqlitePath: path, readOnly: true }));
      const s2 = await ro.createTabSession();
      const out = await s2.executeBatch('INSERT INTO t VALUES (1)', opts);
      expect(out.messages[0].level).toBe('error');
      await s2.rollbackAndClose();
      await ro.closePool();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('ODBC sessions', () => {
  it('runs a whole transaction on one connection through the ODBC API', async () => {
    const conn = {
      query: vi.fn(async () => Object.assign([], { count: 3, columns: [] })),
      beginTransaction: vi.fn(async () => undefined),
      commit: vi.fn(async () => undefined),
      rollback: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
    };
    const connect = vi.fn(async () => conn);
    const driver = new OdbcDriver(profile('odbc', { host: 'dsn' }));
    (driver as unknown as { poolPromise: unknown }).poolPromise = Promise.resolve({ connect });

    const session = await driver.createTabSession();
    expect((await session.executeBatch('BEGIN;', opts)).hasOpenTransaction).toBe(true);
    expect((await session.executeBatch('UPDATE t SET a = 1', opts)).affectedRows).toBe(3);
    expect((await session.executeBatch('COMMIT;', opts)).hasOpenTransaction).toBe(false);
    await session.executeBatch('BEGIN;', opts);
    await session.rollbackAndClose();

    expect(connect).toHaveBeenCalledTimes(1);
    expect(conn.query).toHaveBeenCalledTimes(1);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.close).toHaveBeenCalledTimes(1);
  });
});

describe('PostgreSQL', () => {
  it('keeps dates exactly as the server sent them', () => {
    for (const [oid, text] of [[1082, '2024-01-15'], [1114, '2024-01-15 03:00:00'], [1184, '2024-01-15 03:00:00.123456+07']] as const) {
      expect(serializeCellValue(pgTypeOverrides.getTypeParser(oid)(text))).toBe(text);
    }
    expect(pgTypeOverrides.getTypeParser(23)('5')).toBe(5);
  });

  it.each([
    ['inside a transaction', 'BEGIN;', 'SELECT id FROM big'],
    ['for writes that return rows', null, 'UPDATE big SET a = 1 RETURNING id'],
  ])('does not cancel at the row limit %s', async (_label, before, sql) => {
    const cancels: string[] = [];
    const statements: string[] = [];
    const driver = new PostgresDriver(profile('postgres', { readOnly: true }), undefined, {
      createQuery: (cfg) => Object.assign(new EventEmitter(), { text: cfg.text }),
      createPool: () => ({
        connect: async () => {
          const client = new EventEmitter() as PgClientLike;
          client.processID = 1;
          client.release = () => undefined;
          client.query = ((arg: unknown) => {
            if (arg instanceof EventEmitter) {
              queueMicrotask(() => {
                const meta = { fields: [{ name: 'id', dataTypeID: 23 }] };
                if (!/^BEGIN/.test((arg as unknown as { text: string }).text)) {
                  for (const n of [1, 2, 3]) arg.emit('row', [n], meta);
                }
                arg.emit('end', meta);
              });
              return arg;
            }
            statements.push(String(arg));
            return Promise.resolve({ rows: [{ in_tx: before !== null }] });
          }) as unknown as PgClientLike['query'];
          return client;
        },
        query: async (text: string) => {
          cancels.push(text);
          return { rows: [] };
        },
        end: async () => undefined,
      }),
    });
    const session = await driver.createTabSession('app');
    expect(statements[0]).toBe('SET default_transaction_read_only = on');
    if (before) await session.executeBatch(before, { rowLimit: 2, startLine: 1 });
    const out = await session.executeBatch(sql, { rowLimit: 2, startLine: 1 });
    expect(out.resultSets[0].rows).toEqual([[1], [2]]);
    expect(out.resultSets[0].truncated).toBe(true);
    expect(cancels).toEqual([]);
    await session.rollbackAndClose();
  });
});

describe('Oracle and SQLite values', () => {
  it('keeps the Oracle wall-clock time', () => {
    expect(serializeOracleValue(new Date(2024, 0, 15, 3, 0, 0))).toBe('2024-01-15 03:00:00');
  });

  it('round-trips a SQLite blob through a generated INSERT', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dbvolt-blob-'));
    const path = join(dir, 'a.sqlite');
    const bytes = Buffer.from(Array.from({ length: 40 }, (_, i) => i * 6));
    const db = new DatabaseSync(path);
    try {
      db.exec('CREATE TABLE a(x BLOB); CREATE TABLE b(x BLOB);');
      db.prepare('INSERT INTO a VALUES (?)').run(bytes);
      const driver = new SqliteDriver(profile('sqlite', { sqlitePath: path }));
      const session = await driver.createTabSession();
      const out = await session.executeBatch('SELECT x FROM a', { ...opts, binaryMode: 'hex' });
      const [insert] = buildTransferInsertStatements({
        targetDialect: 'sqlite', targetSchema: 'main', targetTable: 'b', targetColumns: ['x'], rows: out.resultSets[0].rows,
      });
      await session.executeBatch(insert, opts);
      await session.rollbackAndClose();
      await driver.closePool();
      const row = db.prepare('SELECT x FROM b').get() as { x: Uint8Array };
      expect(Buffer.from(row.x).equals(bytes)).toBe(true);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
