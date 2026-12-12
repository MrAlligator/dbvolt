import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { serializeCellValue } from '../../src/main/db/driver';
import { resolveSqliteWorkerPath, SqliteDriver } from '../../src/main/db/sqlite-driver';

describe('SqliteDriver (worker-backed)', () => {
  let tempDir: string;
  let sqlitePath: string;
  let driver: SqliteDriver;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'dbvolt-sqlite-drv-'));
    sqlitePath = join(tempDir, 'sample.sqlite');

    const seed = new DatabaseSync(sqlitePath);
    seed.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE customers (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        external_snowflake BIGINT NOT NULL,
        avatar BLOB
      );
      CREATE TABLE orders (
        id INTEGER PRIMARY KEY,
        customer_id INTEGER NOT NULL,
        total_cents INTEGER NOT NULL,
        FOREIGN KEY (customer_id) REFERENCES customers(id)
      );
      CREATE VIEW v_high_orders AS
        SELECT id, customer_id, total_cents FROM orders WHERE total_cents >= 5000;

      INSERT INTO customers (id, name, external_snowflake, avatar)
      VALUES (1, 'Budi Santoso', 9007199254740993, X'CAFEBABE');
      INSERT INTO orders (id, customer_id, total_cents) VALUES (101, 1, 7500);
    `);
    seed.close();

    driver = new SqliteDriver({
      id: 'conn-sqlite-1',
      name: 'Sample SQLite',
      dialect: 'sqlite',
      database: 'main',
      sqlitePath,
      hasPassword: false,
      updatedAt: new Date().toISOString(),
    });
  });

  afterEach(async () => {
    await driver.closePool();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('connects and introspects objects, columns, primary keys, foreign keys, and view DDL', async () => {
    const ping = await driver.testConnection();
    expect(ping.ok).toBe(true);
    expect(ping.serverVersion).toMatch(/^3\./);

    const objects = await driver.listObjects('main', 'main');
    expect(objects).toEqual(
      expect.arrayContaining([
        { schema: 'main', name: 'customers', kind: 'table' },
        { schema: 'main', name: 'orders', kind: 'table' },
        { schema: 'main', name: 'v_high_orders', kind: 'view' },
      ])
    );

    const orderCols = await driver.listColumns('main', 'main', 'orders');
    const idCol = orderCols.find((c) => c.name === 'id');
    const fkCol = orderCols.find((c) => c.name === 'customer_id');
    expect(idCol?.isPrimaryKey).toBe(true);
    expect(fkCol?.foreignKey).toEqual({
      constraintName: expect.stringContaining('fk_orders_customer_id'),
      referencedSchema: 'main',
      referencedTable: 'customers',
      referencedColumn: 'id',
    });

    const viewDdl = await driver.getObjectDefinition('main', 'main', 'v_high_orders', 'view');
    expect(viewDdl).toContain('CREATE VIEW v_high_orders');

    const bundle = await driver.getDatabaseSchemaBundle('main');
    expect(bundle.defaultSchema).toBe('main');
    const ordersObj = bundle.objects.find((o) => o.name === 'orders');
    expect(ordersObj?.columns.map((c) => c.name)).toEqual(['id', 'customer_id', 'total_cents']);
  });

  it('preserves duplicate JOIN column names, 64-bit BIGINT precision, and BLOB hex previews', async () => {
    const session = await driver.createTabSession('main');
    const res = await session.executeBatch(
      'SELECT c.id, o.id, c.external_snowflake, c.avatar FROM customers c JOIN orders o ON o.customer_id = c.id;',
      { rowLimit: 5000, startLine: 1 }
    );

    expect(res.resultSets).toHaveLength(1);
    const grid = res.resultSets[0];
    expect(grid.columns.map((c) => c.name)).toEqual(['id', 'id', 'external_snowflake', 'avatar']);
    expect(grid.rows[0][0]).toBe(1);
    expect(grid.rows[0][1]).toBe(101);
    expect(grid.rows[0][2]).toBe('9007199254740993');
    expect(String(grid.rows[0][3])).toContain('0xcafebabe');
    expect(String(grid.rows[0][3])).toContain('4 bytes');

    await session.rollbackAndClose();
  });

  it('enforces rowLimit truncation and tracks open transactions across pinned session runs', async () => {
    const session = await driver.createTabSession('main');

    await session.executeBatch('BEGIN TRANSACTION;', { rowLimit: 5000, startLine: 1 });
    expect(session.hasOpenTransaction()).toBe(true);

    await session.executeBatch(
      'CREATE TEMP TABLE nums AS WITH RECURSIVE seq(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM seq WHERE x < 1200) SELECT x FROM seq;',
      { rowLimit: 5000, startLine: 1 }
    );

    const capped = await session.executeBatch('SELECT x FROM nums;', {
      rowLimit: 1000,
      startLine: 1,
    });
    expect(capped.resultSets[0].rows).toHaveLength(1000);
    expect(capped.resultSets[0].truncated).toBe(true);
    expect(capped.hasOpenTransaction).toBe(true);

    await session.rollbackAndClose();
    expect(session.hasOpenTransaction()).toBe(false);
  });

  it('peeks referenced parent row by Foreign Key column value', async () => {
    const peek = await driver.peekRowByColumn('main', 'main', 'customers', 'id', 1);
    expect(peek.rows).toHaveLength(1);
    const nameIdx = peek.columns.findIndex((c) => c.name === 'name');
    expect(peek.rows[0][nameIdx]).toBe('Budi Santoso');
  });

  it('serializes special cell values deterministically', () => {
    expect(serializeCellValue(null)).toBeNull();
    expect(serializeCellValue(undefined)).toBeNull();
    expect(serializeCellValue(9007199254740999n)).toBe('9007199254740999');
    expect(serializeCellValue(42n)).toBe(42);
    expect(serializeCellValue(Buffer.from([0xde, 0xad]))).toBe('[0xdead (2 bytes)]');
  });

  it('rewrites packaged app.asar path to app.asar.unpacked when resolving sqlite-worker.js', () => {
    const asarDir = join('/opt', 'DBVolt', 'resources', 'app.asar', 'out', 'main');
    const resolved = resolveSqliteWorkerPath(asarDir, (p) => p.includes('app.asar'));
    expect(resolved).toBe(
      join('/opt', 'DBVolt', 'resources', 'app.asar.unpacked', 'out', 'main', 'sqlite-worker.js')
    );
  });
});
