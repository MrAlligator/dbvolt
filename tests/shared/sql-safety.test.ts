import { describe, expect, it } from 'vitest';
import {
  detectDangerousSqlStatements,
  isWriteSqlStatement,
} from '../../src/shared/sql-safety';

describe('detectDangerousSqlStatements', () => {
  it('flags DELETE and UPDATE without WHERE, TRUNCATE, and DROP while ignoring comments and strings', () => {
    const safeSql = `
      -- DELETE FROM dbo.users;
      SELECT 'DROP TABLE dbo.fake' AS note;
      DELETE FROM dbo.users WHERE id = 5;
      UPDATE dbo.users SET active = 0 WHERE id = 5;
    `;
    expect(detectDangerousSqlStatements(safeSql, 'mssql')).toEqual([]);

    const riskySql = `
      DELETE FROM dbo.audit_logs;
      UPDATE dbo.users SET role = 'guest';
      TRUNCATE TABLE dbo.temp_import;
      DROP TABLE dbo.old_orders;
    `;
    const findings = detectDangerousSqlStatements(riskySql, 'mssql');
    expect(findings.map((f) => f.kind)).toEqual([
      'delete_no_where',
      'update_no_where',
      'truncate_table',
      'drop_object',
    ]);
  });

  it('recognizes Postgres/MySQL DELETE FROM ... USING / JOIN ... WHERE as having a WHERE clause', () => {
    const pgDelete = `DELETE FROM orders o USING customers c WHERE o.customer_id = c.id;`;
    expect(detectDangerousSqlStatements(pgDelete, 'postgres')).toEqual([]);
  });

  it('detects write/DDL SQL statements for read-only connection enforcement', () => {
    expect(isWriteSqlStatement('SELECT * FROM dbo.users;', 'mssql')).toBe(false);
    expect(isWriteSqlStatement('WITH cte AS (SELECT 1 AS a) SELECT * FROM cte;', 'postgres')).toBe(false);
    expect(isWriteSqlStatement('INSERT INTO dbo.users (name) VALUES (\'a\');', 'mssql')).toBe(true);
    expect(isWriteSqlStatement('UPDATE dbo.users SET active = 1 WHERE id = 1;', 'mssql')).toBe(true);
    expect(isWriteSqlStatement('ALTER TABLE dbo.users ADD col INT;', 'mssql')).toBe(true);
  });
});
