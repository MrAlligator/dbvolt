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
