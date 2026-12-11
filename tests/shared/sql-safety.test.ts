import { describe, expect, it } from 'vitest';
import { detectDangerousSqlStatements } from '../../src/shared/sql-safety';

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
});
