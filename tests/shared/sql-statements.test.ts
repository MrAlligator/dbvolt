import { describe, expect, it } from 'vitest';
import {
  extractSqlStatementsWithRanges,
  findStatementAtOffset,
} from '../../src/shared/sql-statements';

describe('extractSqlStatementsWithRanges & findStatementAtOffset', () => {
  it('splits semicolon-delimited statements while ignoring semicolons inside strings, brackets, and comments', () => {
    const doc = [
      "-- header; comment",
      "SELECT 'a;b' AS [col;1] FROM users;",
      "/* block; comment */",
      "SELECT * FROM roles WHERE name = 'admin';",
    ].join('\n');

    const stmts = extractSqlStatementsWithRanges(doc, 'mssql');
    expect(stmts).toHaveLength(2);
    expect(stmts[0].sql).toBe("SELECT 'a;b' AS [col;1] FROM users;");
    expect(stmts[0].startLine).toBe(2);
    expect(stmts[1].sql).toBe("SELECT * FROM roles WHERE name = 'admin';");
    expect(stmts[1].startLine).toBe(4);
  });

  it('splits semicolon-less SQL Server queries separated by blank lines while keeping multi-line clauses and CTEs together', () => {
    const doc = [
      'SELECT id, username',
      '',
      'FROM dbo.users',
      'WHERE is_active = 1',
      '',
      'SELECT * FROM dbo.user_role',
      '',
      'WITH active_cte AS (',
      '  SELECT id FROM dbo.users',
      ')',
      '',
      'SELECT * FROM active_cte',
    ].join('\n');

    const stmts = extractSqlStatementsWithRanges(doc, 'mssql');
    expect(stmts).toHaveLength(3);
    expect(stmts[0].sql).toBe('SELECT id, username\n\nFROM dbo.users\nWHERE is_active = 1');
    expect(stmts[0].startLine).toBe(1);
    expect(stmts[1].sql).toBe('SELECT * FROM dbo.user_role');
    expect(stmts[1].startLine).toBe(6);
    expect(stmts[2].sql).toContain('WITH active_cte AS');
    expect(stmts[2].sql).toContain('SELECT * FROM active_cte');
    expect(stmts[2].startLine).toBe(8);
  });

  it('splits MSSQL standalone GO batches and locates the exact statement under the cursor', () => {
    const doc = ['USE emeeting_db', 'GO', 'SELECT * FROM dbo.users', 'GO', 'SELECT * FROM dbo.roles'].join(
      '\n'
    );

    const stmts = extractSqlStatementsWithRanges(doc, 'mssql');
    expect(stmts).toHaveLength(3);
    expect(stmts[0].sql).toBe('USE emeeting_db');
    expect(stmts[1].sql).toBe('SELECT * FROM dbo.users');
    expect(stmts[2].sql).toBe('SELECT * FROM dbo.roles');

    const cursorInSecond = doc.indexOf('dbo.users');
    const hit = findStatementAtOffset(stmts, cursorInSecond, doc);
    expect(hit?.sql).toBe('SELECT * FROM dbo.users');
    expect(hit?.startLine).toBe(3);
  });

  it('keeps lines 1-3 as a single connected block until a semicolon is placed on line 2', () => {
    const connected = ['SELECT *', 'FROM dbo.users u', 'WHERE u.is_active = 1'].join('\n');
    const beforeSplit = extractSqlStatementsWithRanges(connected, 'mssql');
    expect(beforeSplit).toHaveLength(1);
    expect(beforeSplit[0].startLine).toBe(1);
    expect(beforeSplit[0].endLine).toBe(3);

    const splitAtLine2 = ['SELECT *', 'FROM dbo.users u;', 'SELECT * FROM dbo.roles r'].join('\n');
    const afterSplit = extractSqlStatementsWithRanges(splitAtLine2, 'mssql');
    expect(afterSplit).toHaveLength(2);
    expect(afterSplit[0].startLine).toBe(1);
    expect(afterSplit[0].endLine).toBe(2);
    expect(afterSplit[1].startLine).toBe(3);
    expect(afterSplit[1].endLine).toBe(3);
  });
});
