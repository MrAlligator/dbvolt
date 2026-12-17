import { describe, expect, it } from 'vitest';
import { DuckDbDriver } from '../../src/main/db/duckdb-driver';
import type { ConnectionProfile } from '../../src/shared/types';

function makeDuckProfile(): ConnectionProfile {
  return {
    id: 'duck-test',
    name: 'DuckDB Memory',
    dialect: 'duckdb',
    database: ':memory:',
    sqlitePath: ':memory:',
    readOnly: false,
    ssl: false,
    hasPassword: false,
    updatedAt: new Date().toISOString(),
  };
}

describe('DuckDbDriver (:memory:)', () => {
  it('connects, executes queries, and introspects tables/columns', async () => {
    const driver = new DuckDbDriver(makeDuckProfile());
    try {
      const conn = await driver.testConnection();
      expect(conn.ok).toBe(true);
      expect(conn.serverVersion).toContain('DuckDB');

      const session = await driver.createTabSession();
      await session.executeBatch('CREATE TABLE items (id INTEGER, name VARCHAR);', {
        rowLimit: 100,
        startLine: 1,
      });
      await session.executeBatch("INSERT INTO items VALUES (1, 'alpha'), (2, 'beta');", {
        rowLimit: 100,
        startLine: 1,
      });

      const res = await session.executeBatch('SELECT id, name FROM items ORDER BY id;', {
        rowLimit: 100,
        startLine: 1,
      });
      expect(res.resultSets).toHaveLength(1);
      expect(res.resultSets[0].rows).toEqual([
        [1, 'alpha'],
        [2, 'beta'],
      ]);

      const peek = await driver.peekRowByColumn('memory', 'main', 'items', 'id', 2);
      expect(peek.rows).toEqual([[2, 'beta']]);
    } finally {
      await driver.closePool();
    }
  });
});

import { MongoDbDriver } from '../../src/main/db/mongodb-driver';
import { ClickHouseDriver } from '../../src/main/db/clickhouse-driver';
import { OdbcDriver } from '../../src/main/db/odbc-driver';

describe('New engine drivers instantiation & dialect', () => {
  it('initializes MongoDbDriver, ClickHouseDriver, and OdbcDriver with correct dialects', async () => {
    const base = {
      id: 'drv-test',
      name: 'Test',
      database: 'testdb',
      readOnly: false,
      ssl: false,
      hasPassword: false,
      updatedAt: new Date().toISOString(),
    };

    const mongo = new MongoDbDriver({ ...base, dialect: 'mongodb', host: '127.0.0.1', port: 27017 });
    const clickhouse = new ClickHouseDriver({ ...base, dialect: 'clickhouse', host: '127.0.0.1', port: 8123 });
    const odbc = new OdbcDriver({ ...base, dialect: 'odbc', host: 'TestDSN' });

    expect(mongo.dialect).toBe('mongodb');
    expect(clickhouse.dialect).toBe('clickhouse');
    expect(odbc.dialect).toBe('odbc');

    expect(await odbc.listDatabases()).toEqual(['testdb']);
    expect(await odbc.listSchemas('testdb')).toEqual(['default']);

    await Promise.all([mongo.closePool(), clickhouse.closePool(), odbc.closePool()]);
  });
});
