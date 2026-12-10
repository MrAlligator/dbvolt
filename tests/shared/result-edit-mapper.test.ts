import { describe, expect, it } from 'vitest';
import {
  analyzeEditableQueryTargets,
  compileResultGridMutations,
  computeRowPkSignature,
} from '../../src/shared/result-edit-mapper';

describe('result-edit-mapper (JOIN-aware lineage & deduplicated SQL compilation)', () => {
  const usersCols = [
    { name: 'id', dataType: 'int', isPrimaryKey: true, isAutoIncrement: true },
    { name: 'username', dataType: 'varchar(50)' },
    { name: 'role_id', dataType: 'int' },
  ];
  const rolesCols = [
    { name: 'id', dataType: 'int', isPrimaryKey: true },
    { name: 'role_name', dataType: 'varchar(50)' },
  ];

  it('maps duplicate projected names, aliased projections (u.username AS login_name), expressions, and cross-DB tables across JOINs', () => {
    const sql = `
      SELECT u.id, u.username AS login_name, ur.id, ur.role_name, UPPER(u.username) AS upper_name
      FROM TrialDb.dbo.users u
      LEFT JOIN dbo.user_role ur ON u.role_id = ur.id
      WHERE u.id > 0;
    `;
    const resultColumns = [
      { name: 'id', dataType: 'int' },
      { name: 'login_name', dataType: 'varchar' },
      { name: 'id', dataType: 'int' },
      { name: 'role_name', dataType: 'varchar' },
      { name: 'upper_name', dataType: 'varchar' },
    ];
    const analysis = analyzeEditableQueryTargets({
      sql,
      dialect: 'mssql',
      activeDatabase: 'MainDb',
      resultColumns,
      catalogColumnsByTargetId: {
        'TrialDb.dbo.users::u': usersCols,
        'MainDb.dbo.user_role::ur': rolesCols,
      },
    });

    expect(analysis.canEdit).toBe(true);
    expect(analysis.targets.map((t) => [t.database, t.schema, t.table, t.alias])).toEqual([
      ['TrialDb', 'dbo', 'users', 'u'],
      ['MainDb', 'dbo', 'user_role', 'ur'],
    ]);
    expect(analysis.columns[0]).toMatchObject({
      targetId: analysis.targets[0].id,
      dbColumnName: 'id',
    });
    expect(analysis.columns[1]).toMatchObject({
      targetId: analysis.targets[0].id,
      dbColumnName: 'username',
    });
    expect(analysis.columns[2]).toMatchObject({
      targetId: analysis.targets[1].id,
      dbColumnName: 'id',
    });
    expect(analysis.columns[4]).toMatchObject({
      targetId: null,
      readOnlyReason: 'expression',
    });
  });

  it('locks unmatched LEFT JOIN rows with NULL PKs and compiles 1 deduplicated UPDATE using real dbColumnName', () => {
    const sql =
      'SELECT u.id, u.username AS login_name, ur.id, ur.role_name FROM dbo.users u LEFT JOIN dbo.user_role ur ON u.role_id = ur.id';
    const analysis = analyzeEditableQueryTargets({
      sql,
      dialect: 'mssql',
      activeDatabase: 'AppDb',
      resultColumns: [
        { name: 'id', dataType: 'int' },
        { name: 'login_name', dataType: 'varchar' },
        { name: 'id', dataType: 'int' },
        { name: 'role_name', dataType: 'varchar' },
      ],
    });
    const usersTarget = analysis.targets[0];
    const rolesTarget = analysis.targets[1];

    const unmatchedRoleSig = computeRowPkSignature({
      row: [5, 'budi', null, null],
      targetId: rolesTarget.id,
      keyDbColumns: ['id'],
      formalPkMode: true,
      columnsLineage: analysis.columns,
    });
    expect(unmatchedRoleSig).toBeNull();

    const row1Sig = computeRowPkSignature({
      row: [5, 'budi', 1, 'Admin'],
      targetId: usersTarget.id,
      keyDbColumns: ['id'],
      formalPkMode: true,
      columnsLineage: analysis.columns,
    })!;
    const row2Sig = computeRowPkSignature({
      row: [5, 'budi', 2, 'Auditor'],
      targetId: usersTarget.id,
      keyDbColumns: ['id'],
      formalPkMode: true,
      columnsLineage: analysis.columns,
    })!;
    expect(row1Sig.signature).toBe(row2Sig.signature);

    const stmts = compileResultGridMutations({
      dialect: 'mssql',
      activeDatabase: 'AppDb',
      target: usersTarget,
      targetCatalogColumns: usersCols,
      keyDbColumns: ['id'],
      formalPkMode: true,
      stagedUpdatesBySignature: {
        [row1Sig.signature]: {
          keyValues: row1Sig.keyValues,
          changesByDbCol: { username: 'budi.updated' },
        },
      },
      stagedDeleteSignatures: {},
      stagedInserts: [],
    });
    expect(stmts).toEqual([
      "UPDATE [dbo].[users] SET [username] = 'budi.updated' WHERE [id] = 5;",
    ]);
  });

  it('expands wildcard projections (SELECT * and SELECT u.*, ur.role_name) using catalog columns and marks GROUP BY / DISTINCT / Views read-only', () => {
    const wildcardAnalysis = analyzeEditableQueryTargets({
      sql: 'SELECT u.*, ur.role_name FROM dbo.users u LEFT JOIN dbo.user_role ur ON u.role_id = ur.id',
      dialect: 'mssql',
      activeDatabase: 'AppDb',
      resultColumns: [
        { name: 'id', dataType: 'int' },
        { name: 'username', dataType: 'varchar' },
        { name: 'role_id', dataType: 'int' },
        { name: 'role_name', dataType: 'varchar' },
      ],
      catalogColumnsByTargetId: {
        'AppDb.dbo.users::u': usersCols,
        'AppDb.dbo.user_role::ur': rolesCols,
      },
    });
    expect(wildcardAnalysis.columns[1]).toMatchObject({
      targetId: 'AppDb.dbo.users::u',
      dbColumnName: 'username',
    });
    expect(wildcardAnalysis.columns[3]).toMatchObject({
      targetId: 'AppDb.dbo.user_role::ur',
      dbColumnName: 'role_name',
    });

    expect(
      analyzeEditableQueryTargets({
        sql: 'SELECT DISTINCT role_id FROM users',
        dialect: 'postgres',
        activeDatabase: 'app',
        resultColumns: [{ name: 'role_id', dataType: 'int4' }],
      })
    ).toMatchObject({ canEdit: false, queryReadOnlyReason: 'distinct' });

    expect(
      analyzeEditableQueryTargets({
        sql: 'SELECT role_id, COUNT(*) FROM users GROUP BY role_id',
        dialect: 'postgres',
        activeDatabase: 'app',
        resultColumns: [
          { name: 'role_id', dataType: 'int4' },
          { name: 'count', dataType: 'int8' },
        ],
      })
    ).toMatchObject({ canEdit: false, queryReadOnlyReason: 'group_by' });
  });

  it('guards unloaded u.* wildcards, CTEs, comma-joins, niladic keywords, unknown catalog columns, and bracketed space/hyphen columns', () => {
    // 1. Unloaded u.* in JOIN must lock ambiguous instead of shifting ur.id onto col 0!
    const unloadedStar = analyzeEditableQueryTargets({
      sql: 'SELECT u.*, ur.id, ur.role_name FROM dbo.users u LEFT JOIN dbo.user_role ur ON u.role_id = ur.id',
      dialect: 'mssql',
      activeDatabase: 'AppDb',
      resultColumns: [
        { name: 'id', dataType: 'int' },
        { name: 'username', dataType: 'varchar' },
        { name: 'role_id', dataType: 'int' },
        { name: 'id', dataType: 'int' },
        { name: 'role_name', dataType: 'varchar' },
      ],
      catalogColumnsByTargetId: {},
    });
    expect(unloadedStar.columns.every((c) => c.targetId === null)).toBe(true);

    // 2. CTE query must be read-only (derived_table) even if CTE name shadows a physical table
    const cteAnalysis = analyzeEditableQueryTargets({
      sql: 'WITH users AS (SELECT id, COUNT(*) AS c FROM raw_users GROUP BY id) SELECT id, c FROM users',
      dialect: 'mssql',
      activeDatabase: 'AppDb',
      resultColumns: [
        { name: 'id', dataType: 'int' },
        { name: 'c', dataType: 'int' },
      ],
    });
    expect(cteAnalysis.canEdit).toBe(false);
    expect(cteAnalysis.queryReadOnlyReason).toBe('derived_table');

    // 3. Comma-join FROM users u, user_role ur parses both targets instead of single-table alias ','
    const commaJoin = analyzeEditableQueryTargets({
      sql: 'SELECT u.id, ur.role_name FROM dbo.users u , dbo.user_role ur WHERE u.role_id = ur.id',
      dialect: 'mssql',
      activeDatabase: 'AppDb',
      resultColumns: [
        { name: 'id', dataType: 'int' },
        { name: 'role_name', dataType: 'varchar' },
      ],
    });
    expect(commaJoin.targets).toHaveLength(2);
    expect(commaJoin.targets[0].alias).toBe('u');
    expect(commaJoin.targets[1].alias).toBe('ur');

    // 4. Niladic literals (NULL, CURRENT_TIMESTAMP), unknown catalog cols, and bracketed space/hyphen cols
    const specialCols = analyzeEditableQueryTargets({
      sql: 'SELECT u.[user-id], u.[First Name] AS full_name, NULL AS deleted_at, CURRENT_TIMESTAMP AS ts, u.ghost_col FROM dbo.users u',
      dialect: 'mssql',
      activeDatabase: 'AppDb',
      resultColumns: [
        { name: 'user-id', dataType: 'int' },
        { name: 'full_name', dataType: 'varchar' },
        { name: 'deleted_at', dataType: 'datetime' },
        { name: 'ts', dataType: 'datetime' },
        { name: 'ghost_col', dataType: 'varchar' },
      ],
      catalogColumnsByTargetId: {
        'AppDb.dbo.users::u': [
          { name: 'user-id', dataType: 'int', isPrimaryKey: true },
          { name: 'First Name', dataType: 'varchar(80)' },
        ],
      },
    });
    expect(specialCols.columns[0]).toMatchObject({
      targetId: 'AppDb.dbo.users::u',
      dbColumnName: 'user-id',
    });
    expect(specialCols.columns[1]).toMatchObject({
      targetId: 'AppDb.dbo.users::u',
      dbColumnName: 'First Name',
    });
    expect(specialCols.columns[2]).toMatchObject({ targetId: null, readOnlyReason: 'expression' });
    expect(specialCols.columns[3]).toMatchObject({ targetId: null, readOnlyReason: 'expression' });
    expect(specialCols.columns[4]).toMatchObject({ targetId: null, readOnlyReason: 'expression' });
  });
});
