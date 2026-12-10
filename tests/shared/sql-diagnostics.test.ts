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

  it('flags UNKNOWN_TABLE even when switching connection to an empty database (0 user objects, e.g. MSSQL master or fresh Postgres/SQLite)', () => {
    const emptyMasterBundle: DatabaseSchemaBundle = {
      database: 'master',
      defaultSchema: 'dbo',
      objects: [],
    };

    const diags = analyzeSqlDiagnostics('SELECT * FROM dbo.tbvSalesDetail;', {
      dialect: 'mssql',
      activeBundle: emptyMasterBundle,
    });

    expect(diags).toHaveLength(1);
    expect(diags[0].code).toBe('UNKNOWN_TABLE');
    expect(diags[0].message).toContain('tbvSalesDetail');
    expect(diags[0].message).toContain('master');
  });

  it('flags UNKNOWN_DATABASE on USE <db>, 3-part <db>.<schema>.<table>, and MySQL <db>.<table> when switching to a connection without that database', () => {
    // 1. Script starting with USE orion2602 switched to Local SQL Server (which only has master & emeeting_db)
    const scriptWithUse = [
      'USE orion2602;',
      'SELECT * FROM dbo.tbvSalesDetail;',
    ].join('\n');

    const useDiags = analyzeSqlDiagnostics(scriptWithUse, {
      dialect: 'mssql',
      activeBundle: sampleBundle,
      availableDatabases: ['master', 'emeeting_db'],
    });

    expect(useDiags.map((d) => d.code)).toContain('UNKNOWN_DATABASE');
    expect(useDiags.map((d) => d.code)).toContain('UNKNOWN_TABLE');

    // 2. 3-part cross-DB reference switched to a SQL Server connection without orion2602
    const threePartDiags = analyzeSqlDiagnostics(
      'SELECT * FROM orion2602.dbo.tbvSalesDetail;',
      {
        dialect: 'mssql',
        activeBundle: sampleBundle,
        availableDatabases: ['master', 'emeeting_db'],
      }
    );
    expect(threePartDiags).toHaveLength(1);
    expect(threePartDiags[0].code).toBe('UNKNOWN_DATABASE');
    expect(threePartDiags[0].message).toContain('orion2602');

    // 3. MSSQL 2-part dbo.users switched to a MySQL connection (where dbo is treated as a database name)
    const mysqlBundle: DatabaseSchemaBundle = {
      database: 'shop_db',
      defaultSchema: 'shop_db',
      objects: [
        {
          schema: 'shop_db',
          name: 'users',
          kind: 'table',
          columns: [{ name: 'id', dataType: 'int' }],
        },
      ],
    };
    const dboOnMysqlDiags = analyzeSqlDiagnostics('SELECT * FROM dbo.users;', {
      dialect: 'mysql',
      activeBundle: mysqlBundle,
      availableDatabases: ['information_schema', 'shop_db'],
    });
    expect(dboOnMysqlDiags).toHaveLength(1);
    expect(dboOnMysqlDiags[0].code).toBe('UNKNOWN_DATABASE');
    expect(dboOnMysqlDiags[0].message).toContain('dbo');
  });

  it('flags dialect-incompatible syntax immediately when switching connections across MSSQL, PostgreSQL, MySQL, and SQLite without false-positiving on Postgres arrays', () => {
    const pgBundle: DatabaseSchemaBundle = {
      database: 'app_db',
      defaultSchema: 'public',
      objects: [
        {
          schema: 'public',
          name: 'users',
          kind: 'table',
          columns: [
            { name: 'id', dataType: 'int4' },
            { name: 'tags', dataType: 'text[]' },
          ],
        },
      ],
    };

    // T-SQL SELECT TOP + [bracket] identifiers switched to PostgreSQL -> flags DIALECT_SYNTAX
    const tsqlOnPg = analyzeSqlDiagnostics('SELECT TOP 50 [id] FROM [public].[users];', {
      dialect: 'postgres',
      activeBundle: pgBundle,
      activeDatabase: 'app_db',
    });
    expect(tsqlOnPg.some((d) => d.code === 'DIALECT_SYNTAX')).toBe(true);

    // Valid PostgreSQL array subscript & ARRAY[...] literal -> 0 errors!
    const validPgArray = analyzeSqlDiagnostics(
      'SELECT u.tags[1], ARRAY[1, 2] FROM public.users u;',
      {
        dialect: 'postgres',
        activeBundle: pgBundle,
        activeDatabase: 'app_db',
      }
    );
    expect(validPgArray).toEqual([]);

    // PostgreSQL cross-database 3-part query or USE statement -> flags DIALECT_SYNTAX
    const pgCrossDb = analyzeSqlDiagnostics('SELECT * FROM other_db.public.users;', {
      dialect: 'postgres',
      activeBundle: pgBundle,
      activeDatabase: 'app_db',
    });
    expect(pgCrossDb).toHaveLength(1);
    expect(pgCrossDb[0].code).toBe('DIALECT_SYNTAX');

    // MySQL backticks + LIMIT switched to MSSQL -> flags DIALECT_SYNTAX
    const mysqlOnMssql = analyzeSqlDiagnostics('SELECT * FROM `users` LIMIT 10;', {
      dialect: 'mssql',
      activeBundle: sampleBundle,
    });
    expect(mysqlOnMssql.filter((d) => d.code === 'DIALECT_SYNTAX').length).toBeGreaterThanOrEqual(2);
  });
});
