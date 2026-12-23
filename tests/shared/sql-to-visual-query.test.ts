import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { formatResultSetCsv } from '../../src/shared/export-formatters';
import { parseCsvImportText } from '../../src/shared/data-import';
import { canOpenAsVisualQuery, parseSqlToVisualQuery } from '../../src/shared/sql-to-visual-query';
import { buildVisualQuerySql } from '../../src/shared/visual-query-builder';
import type { DatabaseSchemaBundle, DbDialect } from '../../src/shared/types';

const TABLES: Record<string, string[]> = {
  users: ['id', 'name', 'city', 'parent_id'],
  orders: ['id', 'user_id', 'total', 'note'],
  items: ['id', 'order_id', 'qty'],
};

const bundle = (schema: string): DatabaseSchemaBundle => ({
  database: 'shop',
  defaultSchema: schema,
  objects: Object.entries(TABLES).map(([name, cols]) => ({
    schema,
    name,
    kind: 'table' as const,
    columns: cols.map((c) => ({ name: c, dataType: 'text', nullable: true })),
  })) as DatabaseSchemaBundle['objects'],
});

const SCHEMAS: Partial<Record<DbDialect, string>> = { mssql: 'dbo', postgres: 'public', sqlite: 'main', mysql: 'shop', oracle: 'SHOP' };
const rebuild = (sql: string, dialect: DbDialect = 'sqlite'): string => {
  const parsed = parseSqlToVisualQuery(sql, dialect, bundle(SCHEMAS[dialect] ?? 'main'));
  if (!parsed.ok) throw new Error(parsed.reason.en);
  return buildVisualQuerySql(parsed.spec);
};

function database(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE users(id INTEGER, name TEXT, city TEXT, parent_id INTEGER);
    CREATE TABLE orders(id INTEGER, user_id INTEGER, total REAL, note TEXT);
    CREATE TABLE items(id INTEGER, order_id INTEGER, qty INTEGER);
    INSERT INTO users VALUES (1,'Ani','Solo',NULL),(2,'O''Neil','Jogja',1),(3,'007','Solo',1),(4,NULL,NULL,2);
    INSERT INTO orders VALUES (10,1,50,'a,b'),(11,1,150.5,NULL),(12,2,70,'x'),(13,9,5,'');
    INSERT INTO items VALUES (1,10,2),(2,11,1),(3,12,4);`);
  return db;
}

describe('SQL to visual query', () => {
  it.each([
    'SELECT * FROM users',
    'select id, NAME from Users where City = \'Solo\' order by name desc limit 2;',
    'SELECT u.*, o.total FROM users u JOIN orders AS o ON o.user_id = u.id ORDER BY o.id',
    'SELECT u.id, o.id FROM users u LEFT OUTER JOIN orders o ON (u.id = o.user_id) LEFT JOIN items i ON i.order_id = o.id ORDER BY u.id, o.id',
    'SELECT c.name, p.name AS parent FROM users c INNER JOIN users p ON c.parent_id = p.id ORDER BY parent, c.id',
    "SELECT id FROM users WHERE name = '007' OR city IS NULL AND id > 1 ORDER BY id",
    "SELECT id FROM users WHERE name LIKE 'O''%' OR (id IN (1, 3)) ORDER BY id",
    'SELECT id FROM orders WHERE total BETWEEN 60 AND 200 OR id <> 10 AND note IS NOT NULL ORDER BY id',
    "SELECT id FROM orders WHERE note = 'a,b' OR note = '' OR total >= -5 ORDER BY id",
    'SELECT city, COUNT(*) AS n, MAX(id) FROM users GROUP BY city ORDER BY city',
    'SELECT COUNT(1) FROM users, items',
    'SELECT u.name, s.jumlah FROM users u JOIN (SELECT user_id, COUNT(*) AS jumlah FROM orders GROUP BY user_id) s ON s.user_id = u.id ORDER BY u.id',
    'SELECT * FROM (SELECT DISTINCT o.user_id, total t FROM orders o -- all\n) AS x WHERE x.t > 60 ORDER BY t',
    'SELECT o.id FROM orders o JOIN items i ON i.order_id = o.id AND i.id = o.user_id ORDER BY o.id',
    '-- list\nSELECT users.id /* key */ FROM users ORDER BY users.id',
    'SELECT "id" AS "User Id" FROM "main"."users" LIMIT 1',
  ])('returns the same rows after a round trip: %s', (sql) => {
    const db = database();
    const again = rebuild(sql);
    const rows = (q: string): unknown[] => db.prepare(q).all().map((r) => Object.values(r));
    expect(rows(again)).toEqual(rows(sql));
    expect(rebuild(again)).toBe(again);
  });

  it.each([
    "UPDATE users SET city = 'Bali', name = NULL WHERE id = 2",
    "UPDATE orders SET total = ROUND(total * 1.1, 2), note = '' WHERE user_id = 1 AND total > 60",
    "UPDATE users AS u SET name = city, city = '010'",
    'UPDATE users SET city = o.note FROM orders o WHERE o.user_id = users.id AND o.total < 100',
    'UPDATE orders AS t SET total = s.n, note = u.name FROM (SELECT ord.id AS oid, COALESCE(SUM(i.qty), 0) AS n FROM orders ord LEFT JOIN items i ON i.order_id = ord.id GROUP BY ord.id) AS s, users u WHERE u.id = t.user_id AND t.id = s.oid AND (u.id = 1 OR t.id = 12)',
    "UPDATE users SET name = (SELECT note FROM orders WHERE id = 12), city = 'NULL' WHERE id = 1",
  ])('changes the same rows after a round trip: %s', (sql) => {
    const run = (q: string): unknown[] => {
      const db = database();
      db.exec(q);
      return [...db.prepare('SELECT * FROM users').all(), ...db.prepare('SELECT * FROM orders').all()];
    };
    expect(run(rebuild(sql))).toEqual(run(sql));
  });

  it('reads each engine in its own syntax', () => {
    expect(
      rebuild("SELECT TOP (10) [u].[id] FROM [dbo].[users] u WHERE u.name = N'Ani'", 'mssql')
    ).toBe("SELECT TOP 10\n  [u].[id]\nFROM [dbo].[users] [u]\nWHERE [u].[name] = 'Ani';");
    expect(
      rebuild(
        'UPDATE o SET note = u.name, total = o.total * 2 FROM shop.dbo.orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = 1',
        'mssql'
      )
    ).toContain('LEFT JOIN [dbo].[users] [u]\n  ON [u].[id] = [o].[user_id]\nWHERE [o].[id] = 1;');
    expect(
      rebuild('UPDATE orders o JOIN users u ON u.id = o.user_id SET o.note = "x" WHERE u.id = 1', 'mysql')
    ).toContain("SET\n  `o`.`note` = 'x'");
    expect(rebuild('SELECT id AS UserId FROM users FETCH FIRST 5 ROWS ONLY', 'oracle')).toContain('AS "USERID"');
    expect(rebuild('SELECT id AS UserId FROM users LIMIT 5', 'postgres')).toContain('AS "userid"');
  });

  it.each([
    ['SELECT DISTINCT city FROM users'],
    ['SELECT id FROM users WHERE (id = 1 OR id = 2) AND city = \'Solo\''],
    ['SELECT id FROM users WHERE id NOT IN (1)'],
    ['SELECT id FROM users WHERE id = parent_id'],
    ['SELECT id FROM users WHERE id IN (SELECT user_id FROM orders)'],
    ["SELECT id FROM orders WHERE note IN ('a,b')"],
    ['SELECT UPPER(name) FROM users'],
    ['SELECT id + 1 FROM users'],
    ['SELECT id - 1 AS x FROM users'],
    ['SELECT city, COUNT(*) FROM users GROUP BY city HAVING COUNT(*) > 1'],
    ['SELECT city FROM users GROUP BY city'],
    ['SELECT COUNT(DISTINCT city) FROM users'],
    ['SELECT SUM(id) OVER (PARTITION BY city) FROM users'],
    ['SELECT id FROM users ORDER BY 1'],
    ['SELECT id FROM users ORDER BY id NULLS LAST'],
    ['SELECT id FROM users LIMIT 5 OFFSET 5'],
    ['SELECT id FROM users LIMIT 5, 10'],
    ['SELECT id FROM users UNION SELECT id FROM orders'],
    ['SELECT id FROM users; DELETE FROM users'],
    ['SELECT x.id FROM (SELECT * FROM users) x'],
    ['SELECT x.*, u.id FROM (SELECT id, id + 1 FROM users) x, users u'],
    ['SELECT x.id FROM (WITH a AS (SELECT 1 AS id) SELECT id FROM a) x'],
    ['SELECT u.id FROM users u JOIN orders o ON o.user_id = u.id AND o.total > 5'],
    ['SELECT u.id FROM users u FULL JOIN orders o ON o.user_id = u.id'],
    ['SELECT u.id FROM users u, items i JOIN orders o ON o.id = i.order_id'],
    ['SELECT id FROM users u JOIN orders o ON o.user_id = u.id'],
    ['SELECT missing FROM users'],
    ['SELECT id FROM nowhere'],
    ['UPDATE users SET city = 1 WHERE id = 1 RETURNING id'],
    ['UPDATE users SET city = o.note FROM orders o WHERE o.user_id = users.id OR o.id = 1'],
    ['UPDATE users SET city = o.note FROM orders o LEFT JOIN items i ON i.order_id = o.id WHERE o.user_id = users.id'],
    ['UPDATE users SET (city, name) = (1, 2)'],
    ['DELETE FROM users'],
    ["SELECT id FROM users WHERE name = 'open"],
    [''],
  ])('refuses instead of dropping a part: %s', (sql) => {
    const parsed = parseSqlToVisualQuery(sql, 'sqlite', bundle('main'));
    expect(parsed.ok).toBe(false);
  });

  it('refuses hints and lossy text per engine', () => {
    for (const [dialect, sql] of [
      ['mssql', 'SELECT id FROM users WITH (NOLOCK)'],
      ['mssql', 'SELECT id FROM users (NOLOCK)'],
      ['mssql', 'SELECT TOP 5 PERCENT id FROM users'],
      ['mssql', "SELECT id FROM users WHERE name = N'é'"],
      ['mssql', 'UPDATE u SET city = 1 FROM orders o JOIN users u ON u.id = o.user_id'],
      ['mssql', 'SELECT id FROM users OPTION (RECOMPILE)'],
      ['mysql', "SELECT id FROM users WHERE name = 'it\\'s'"],
      ['mysql', 'UPDATE users SET city = 1 LIMIT 1'],
      ['oracle', 'SELECT /*+ FULL(u) */ id FROM users u'],
      ['postgres', "SELECT id FROM users WHERE id = '1'::int"],
      ['postgres', 'SELECT id FROM users FOR UPDATE'],
    ] as Array<[DbDialect, string]>) {
      expect([sql, parseSqlToVisualQuery(sql, dialect, bundle(SCHEMAS[dialect]!)).ok]).toEqual([sql, false]);
    }
  });

  it('names subquery columns the way the server does', () => {
    const parsed = parseSqlToVisualQuery(
      'SELECT s.PoId FROM (SELECT u.ID AS PoId, "name" AS "Nama", UPPER(city), id + 1 plus, CASE WHEN id = 1 THEN 2 END FROM users u) AS S',
      'postgres',
      bundle('public')
    );
    expect(parsed.ok && parsed.spec.tables[0].subquery?.columns).toEqual(['poid', 'Nama', 'plus']);
  });

  it('is offered only for SELECT and UPDATE', () => {
    expect(canOpenAsVisualQuery('-- x\n/* y */ select 1', 'mssql')).toBe(true);
    expect(canOpenAsVisualQuery('DELETE FROM t', 'mssql')).toBe(false);
    expect(canOpenAsVisualQuery('select 1', 'mongodb')).toBe(false);
  });
});

describe('CSV export', () => {
  it('stops spreadsheets from running cell text, and imports it back unchanged', () => {
    const values = ['=1+1', '@SUM(A1)', '+cmd|x', '-2+3', '+62 812-3456', '-5.20', -5, "'quoted"];
    const csv = formatResultSetCsv({
      columns: [{ name: 'v', dataType: 'text' }],
      rows: values.map((v) => [v]),
    } as Parameters<typeof formatResultSetCsv>[0]);
    expect(csv.split('\n').slice(1)).toEqual([
      "'=1+1", "'@SUM(A1)", "'+cmd|x", "'-2+3", '+62 812-3456', '-5.20', '-5', "'quoted",
    ]);
    expect(parseCsvImportText(csv).rows.map((r) => r[0])).toEqual(values.map(String));
  });
});
