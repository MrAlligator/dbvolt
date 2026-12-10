import { describe, expect, it } from 'vitest';
import { analyzeSqlDiagnostics } from '../../src/shared/sql-diagnostics';
import type { DatabaseSchemaBundle } from '../../src/shared/types';

const sampleBundle: DatabaseSchemaBundle = {
  database: 'emeeting_db',
  defaultSchema: 'dbo',
  objects: [
    {
      schema: 'dbo',
      name: 'users',
      kind: 'table',
      columns: [
        { name: 'id', dataType: 'int', isPrimaryKey: true },
        { name: 'username', dataType: 'nvarchar' },
        { name: 'role', dataType: 'int' },
      ],
    },
    {
      schema: 'dbo',
      name: 'user_role',
      kind: 'table',
      columns: [
        { name: 'id', dataType: 'int', isPrimaryKey: true },
        { name: 'role', dataType: 'nvarchar' },
      ],
    },
  ],
};

describe('analyzeSqlDiagnostics early SQL error detection', () => {
  it('immediately flags unbound alias ur.role and orphaned LEFT JOIN when premature semicolon splits a query', () => {
    const brokenSql = [
      'SELECT',
      '  u.*,',
      '  ur.role',
      'FROM users u;',
      'LEFT JOIN user_role ur',
      '  ON u.role = ur.id;',
    ].join('\n');

    const diags = analyzeSqlDiagnostics(brokenSql, { dialect: 'mssql' });
    const codes = diags.map((d) => d.code);

    expect(codes).toContain('UNKNOWN_ALIAS');
    expect(codes).toContain('ORPHAN_CLAUSE');

    const urDiag = diags.find(
      (d) => d.code === 'UNKNOWN_ALIAS' && brokenSql.slice(d.from, d.to) === 'ur.role'
    );
    expect(urDiag).toBeDefined();
    expect(urDiag?.line).toBe(3);

    const joinDiag = diags.find((d) => d.code === 'ORPHAN_CLAUSE');
    expect(joinDiag).toBeDefined();
    expect(brokenSql.slice(joinDiag!.from, joinDiag!.to)).toBe('LEFT JOIN');
    expect(joinDiag?.line).toBe(5);

    // Removing the premature ';' after FROM users u makes the entire query valid (0 diagnostics!)
    const fixedSql = [
      'SELECT',
      '  u.*,',
      '  ur.role',
      'FROM users u',
      'LEFT JOIN user_role ur',
      '  ON u.role = ur.id;',
    ].join('\n');
    expect(analyzeSqlDiagnostics(fixedSql, { dialect: 'mssql', activeBundle: sampleBundle })).toEqual(
      []
    );
  });

  it('produces zero false positives on CTEs, derived subqueries, correlated subqueries, and schema-qualified functions', () => {
    const complexValidSql = [
      'WITH active_users AS (',
      '  SELECT id, username, role FROM dbo.users',
      ')',
      'SELECT',
      '  au.id,',
      '  sub.total_cnt,',
      '  dbo.ufn_FormatName(au.username) AS formatted_name,',
      '  (SELECT COUNT(*) FROM dbo.user_role r WHERE r.id = au.role) AS role_matches',
      'FROM active_users au',
      'INNER JOIN (',
      '  SELECT role, COUNT(*) AS total_cnt FROM dbo.users GROUP BY role',
      ') sub ON sub.role = au.role;',
    ].join('\n');

    expect(
      analyzeSqlDiagnostics(complexValidSql, {
        dialect: 'mssql',
        activeBundle: sampleBundle,
      })
    ).toEqual([]);
  });

  it('flags unknown column names on indexed schema tables, trailing commas before FROM, unclosed strings, and unmatched parentheses', () => {
    const badColSql = 'SELECT u.non_existent_col FROM users u;';
    const colDiags = analyzeSqlDiagnostics(badColSql, {
      dialect: 'mssql',
      activeBundle: sampleBundle,
    });
    expect(colDiags).toHaveLength(1);
    expect(colDiags[0].code).toBe('UNKNOWN_COLUMN');
    expect(badColSql.slice(colDiags[0].from, colDiags[0].to)).toBe('u.non_existent_col');

    const trailingCommaSql = 'SELECT u.id, FROM users u;';
    const commaDiags = analyzeSqlDiagnostics(trailingCommaSql, { dialect: 'mssql' });
    expect(commaDiags.some((d) => d.code === 'TRAILING_COMMA')).toBe(true);

    const unclosedStrSql = "SELECT * FROM users WHERE username = 'budi;";
    const strDiags = analyzeSqlDiagnostics(unclosedStrSql, { dialect: 'mssql' });
    expect(strDiags.some((d) => d.code === 'UNCLOSED_STRING')).toBe(true);

    const unmatchedParenSql = 'SELECT * FROM users WHERE (id = 1));';
    const parenDiags = analyzeSqlDiagnostics(unmatchedParenSql, { dialect: 'mssql' });
    expect(parenDiags.some((d) => d.code === 'UNMATCHED_PAREN')).toBe(true);
  });

  it('flags tables/views missing from the currently selected database dropdown and clears/updates when switching databases', () => {
    const orionBundle: DatabaseSchemaBundle = {
      database: 'orion2602',
      defaultSchema: 'dbo',
      objects: [
        {
          schema: 'dbo',
          name: 'tbvSalesDetail',
          kind: 'view',
          columns: [
            { name: 'Code', dataType: 'nvarchar' },
            { name: 'SalesName', dataType: 'nvarchar' },
          ],
        },
      ],
    };

    const orionQuery = 'SELECT s.Code, s.SalesName FROM dbo.tbvSalesDetail s;';

    // While dropdown is still on emeeting_db (sampleBundle), dbo.tbvSalesDetail does NOT exist -> red UNKNOWN_TABLE!
    const wrongDbDiags = analyzeSqlDiagnostics(orionQuery, {
      dialect: 'mssql',
      language: 'id',
      activeBundle: sampleBundle,
    });
    expect(wrongDbDiags).toHaveLength(1);
    expect(wrongDbDiags[0].code).toBe('UNKNOWN_TABLE');
    expect(orionQuery.slice(wrongDbDiags[0].from, wrongDbDiags[0].to)).toBe('dbo.tbvSalesDetail');
    expect(wrongDbDiags[0].message).toContain('emeeting_db');

    // Switching dropdown to orion2602 -> 0 errors!
    expect(
      analyzeSqlDiagnostics(orionQuery, {
        dialect: 'mssql',
        activeBundle: orionBundle,
      })
    ).toEqual([]);

    // Does NOT false-positive on system views (sys.servers, INFORMATION_SCHEMA.TABLES), #temp tables, SELECT INTO new_table, or 4-part Linked Servers
    const safeSystemAndTempSql = [
      'SELECT * INTO #temp_users FROM sys.servers;',
      'SELECT * INTO dbo.new_snapshot_tbl FROM [MMMTRIAL].[orion2602].[dbo].[tbvSalesDetail];',
      'SELECT * FROM #temp_users;',
      'SELECT * FROM INFORMATION_SCHEMA.TABLES;',
    ].join('\n');

    expect(
      analyzeSqlDiagnostics(safeSystemAndTempSql, {
        dialect: 'mssql',
        activeBundle: sampleBundle,
      })
    ).toEqual([]);
  });
});
