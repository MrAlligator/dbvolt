import { EditorState } from '@codemirror/state';
import { CompletionContext } from '@codemirror/autocomplete';
import { describe, expect, it, vi } from 'vitest';
import {
  applySqlCompletionWithSoftSpace,
  computeSqlCompletions,
  createSmartSqlCompletionSource,
  generateTableAlias,
  handleSoftSpaceBeforeInput,
  sqlCompletionSoftSpaceField,
} from '../../src/renderer/src/sql/sql-completion';
import type { DatabaseSchemaBundle } from '../../src/shared/types';

const emeetingBundle: DatabaseSchemaBundle = {
  database: 'emeeting_db',
  defaultSchema: 'dbo',
  objects: [
    {
      schema: 'dbo',
      name: 'assetuser',
      kind: 'table',
      columns: [
        { name: 'id', dataType: 'int', isPrimaryKey: true },
        { name: 'username', dataType: 'nvarchar' },
        { name: 'dept_code', dataType: 'varchar' },
      ],
    },
    {
      schema: 'dbo',
      name: 'meeting_rooms',
      kind: 'table',
      columns: [
        { name: 'room_id', dataType: 'int', isPrimaryKey: true },
        { name: 'room_name', dataType: 'nvarchar' },
      ],
    },
    {
      schema: 'hr',
      name: 'vw_active_users',
      kind: 'view',
      columns: [
        { name: 'emp_id', dataType: 'int' },
        { name: 'display_name', dataType: 'nvarchar' },
      ],
    },
    {
      schema: 'dbo',
      name: 'sp_sync_user_quota',
      kind: 'procedure',
      columns: [],
    },
  ],
};

describe('computeSqlCompletions (auto-schema & substring LIKE matching)', () => {
  it('matches tables containing typed letters anywhere in the name (LIKE %user%) after FROM', () => {
    const sql = 'SELECT * FROM user';
    const items = computeSqlCompletions(sql, sql.length, emeetingBundle);

    const labels = items.map((i) => i.label);
    expect(labels).toContain('assetuser');
    expect(labels).toContain('hr.vw_active_users');
    expect(labels).not.toContain('meeting_rooms');

    // assetuser should carry high boost so it ranks above generic SQL functions like SUSER_SID
    const assetUser = items.find((i) => i.label === 'assetuser')!;
    expect(assetUser.boost).toBeGreaterThan(50);
    expect(assetUser.detail).toContain('dbo');
  });

  it('resolves table aliases (SELECT a. FROM assetuser a) and suggests that table columns', () => {
    const prefix = 'SELECT a.';
    const fullSql = `${prefix} FROM assetuser a WHERE a.id = 1`;
    const items = computeSqlCompletions(fullSql, prefix.length, emeetingBundle);

    expect(items.map((i) => i.label)).toEqual(['id', 'username', 'dept_code']);
    expect(items[1].detail).toContain('nvarchar');
  });

  it('suggests schema-scoped objects when typing schema prefix (hr.)', () => {
    const sql = 'SELECT * FROM hr.user';
    const items = computeSqlCompletions(sql, sql.length, emeetingBundle);

    expect(items.map((i) => i.label)).toEqual(['vw_active_users']);
  });

  it('prioritizes columns from referenced FROM/JOIN tables when typing in SELECT or WHERE', () => {
    const prefix = 'SELECT * FROM assetuser WHERE dept';
    const items = computeSqlCompletions(prefix, prefix.length, emeetingBundle);

    expect(items[0].label).toBe('dept_code');
    expect(items[0].detail).toContain('assetuser');
  });
});

const assetDbBundle: DatabaseSchemaBundle = {
  database: 'asset_db',
  defaultSchema: 'dbo',
  objects: [
    {
      schema: 'dbo',
      name: 'assets',
      kind: 'table',
      columns: [
        { name: 'asset_id', dataType: 'int', isPrimaryKey: true },
        { name: 'asset_tag', dataType: 'varchar' },
        { name: 'assigned_user_id', dataType: 'int' },
      ],
    },
    {
      schema: 'dbo',
      name: 'asset_categories',
      kind: 'table',
      columns: [
        { name: 'category_id', dataType: 'int', isPrimaryKey: true },
        { name: 'category_name', dataType: 'nvarchar' },
      ],
    },
    {
      schema: 'audit',
      name: 'asset_logs',
      kind: 'view',
      columns: [
        { name: 'log_id', dataType: 'bigint' },
        { name: 'action_name', dataType: 'varchar' },
      ],
    },
  ],
};

describe('cross-database SQL autocomplete (e.g. SELECT * FROM asset_db.)', () => {
  const crossDbContext = {
    dialect: 'mssql' as const,
    availableDatabases: ['master', 'emeeting_db', 'asset_db'],
    bundlesByDb: {
      emeeting_db: emeetingBundle,
      asset_db: assetDbBundle,
    },
  };

  it('suggests matching database names alongside active-DB tables after FROM', () => {
    const sql = 'SELECT * FROM asset';
    const items = computeSqlCompletions(sql, sql.length, emeetingBundle, crossDbContext);

    const dbItem = items.find((i) => i.label === 'asset_db' && i.type === 'database');
    expect(dbItem).toBeDefined();
    expect(items.some((i) => i.label === 'assetuser')).toBe(true);
  });

  it('suggests schema-qualified objects and schemas when typing another database prefix (asset_db.) in MSSQL', () => {
    const sql = 'SELECT * FROM asset_db.';
    const items = computeSqlCompletions(sql, sql.length, emeetingBundle, crossDbContext);

    const labels = items.map((i) => i.label);
    expect(labels).toContain('dbo.assets');
    expect(labels).toContain('dbo.asset_categories');
    expect(labels).toContain('audit.asset_logs');
    expect(labels).toContain('dbo');
    expect(labels).toContain('audit');
  });

  it('filters cross-database objects with LIKE matching right after asset_db.<partial>', () => {
    const sql = 'SELECT * FROM asset_db.categ';
    const items = computeSqlCompletions(sql, sql.length, emeetingBundle, crossDbContext);

    expect(items.map((i) => i.label)).toContain('dbo.asset_categories');
    expect(items.map((i) => i.label)).not.toContain('dbo.assets');
  });

  it('suggests bare table names directly after other_db. when dialect is MySQL', () => {
    const mysqlAssetBundle: DatabaseSchemaBundle = {
      database: 'asset_db',
      defaultSchema: 'asset_db',
      objects: assetDbBundle.objects.map((o) => ({ ...o, schema: 'asset_db' })),
    };
    const sql = 'SELECT * FROM asset_db.';
    const items = computeSqlCompletions(sql, sql.length, emeetingBundle, {
      dialect: 'mysql',
      availableDatabases: ['emeeting_db', 'asset_db'],
      bundlesByDb: {
        emeeting_db: emeetingBundle,
        asset_db: mysqlAssetBundle,
      },
    });

    const labels = items.map((i) => i.label);
    expect(labels).toContain('assets');
    expect(labels).toContain('asset_categories');
  });

  it('suggests objects inside a specific schema on 2-dot cross-database reference (asset_db.dbo. & asset_db.audit.)', () => {
    const sqlDbo = 'SELECT * FROM asset_db.dbo.';
    const dboItems = computeSqlCompletions(sqlDbo, sqlDbo.length, emeetingBundle, crossDbContext);
    expect(dboItems.map((i) => i.label)).toEqual(['assets', 'asset_categories']);

    const sqlAudit = 'SELECT * FROM asset_db.audit.log';
    const auditItems = computeSqlCompletions(
      sqlAudit,
      sqlAudit.length,
      emeetingBundle,
      crossDbContext
    );
    expect(auditItems.map((i) => i.label)).toEqual(['asset_logs']);
  });

  it('supports SQL Server double-dot default-schema shorthand (asset_db.. and asset_db..tag)', () => {
    const sql = 'SELECT * FROM asset_db..';
    const items = computeSqlCompletions(sql, sql.length, emeetingBundle, crossDbContext);
    expect(items.map((i) => i.label)).toEqual(['assets', 'asset_categories']);
  });

  it('resolves aliases and columns for 3-part and double-dot cross-database table references', () => {
    const prefix = 'SELECT a.';
    const fullSql3Part = `${prefix} FROM asset_db.dbo.assets a JOIN emeeting_db.dbo.assetuser u ON u.id = a.assigned_user_id`;
    const items3Part = computeSqlCompletions(
      fullSql3Part,
      prefix.length,
      emeetingBundle,
      crossDbContext
    );
    expect(items3Part.map((i) => i.label)).toEqual([
      'asset_id',
      'asset_tag',
      'assigned_user_id',
    ]);

    const fullSqlDoubleDot = `${prefix} FROM asset_db..asset_categories a`;
    const itemsDoubleDot = computeSqlCompletions(
      fullSqlDoubleDot,
      prefix.length,
      emeetingBundle,
      crossDbContext
    );
    expect(itemsDoubleDot.map((i) => i.label)).toEqual(['category_id', 'category_name']);
  });

  it('loads target cross-database schema bundle on demand in async CompletionSource when typing asset_db.', async () => {
    const bundles: Record<string, DatabaseSchemaBundle> = {
      emeeting_db: emeetingBundle,
    };
    const ensureBundle = vi.fn(async (dbName: string) => {
      if (dbName.toLowerCase() === 'asset_db') {
        bundles.asset_db = assetDbBundle;
        return assetDbBundle;
      }
      return null;
    });

    const source = createSmartSqlCompletionSource(() => ({
      activeBundle: emeetingBundle,
      dialect: 'mssql',
      availableDatabases: ['emeeting_db', 'asset_db'],
      bundlesByDb: bundles,
      ensureDatabaseBundle: ensureBundle,
    }));

    const doc = 'SELECT * FROM asset_db.';
    const state = EditorState.create({ doc });
    const ctx = new CompletionContext(state, doc.length, false);
    const result = await source(ctx);

    expect(ensureBundle).toHaveBeenCalledWith('asset_db');
    expect(result).not.toBeNull();
    expect(result!.options.map((o) => o.label)).toContain('dbo.assets');
  });

  it('generates smart non-colliding table aliases (users -> u, meeting_rooms -> mr) and applies them in FROM/JOIN completions', async () => {
    expect(generateTableAlias('users')).toBe('u');
    expect(generateTableAlias('meeting_rooms')).toBe('mr');
    expect(generateTableAlias('tbvSalesDetail')).toBe('sd');
    // Avoids SQL reserved keywords like ON
    expect(generateTableAlias('order_notes')).not.toBe('on');
    // Avoids collision with an already-used alias in the same query
    expect(generateTableAlias('units', new Set(['u']))).toBe('un');

    const sqlFrom = 'SELECT * FROM meet';
    const items = computeSqlCompletions(sqlFrom, sqlFrom.length, emeetingBundle);
    const mrItem = items.find((i) => i.label === 'meeting_rooms')!;
    expect(mrItem.apply).toBe('meeting_rooms mr');

    // Join with an existing alias "a" on assetuser disambiguates second "a..." table automatically
    const sqlJoin = 'SELECT * FROM assetuser a JOIN asset_db.dbo.asset';
    const joinItems = computeSqlCompletions(sqlJoin, sqlJoin.length, emeetingBundle, crossDbContext);
    const assetsItem = joinItems.find((i) => i.label === 'assets')!;
    expect(assetsItem.apply).toBe('assets as2');

    // Can be disabled via autoAlias: false
    const disabledItems = computeSqlCompletions(sqlFrom, sqlFrom.length, emeetingBundle, {
      autoAlias: false,
    });
    expect(disabledItems.find((i) => i.label === 'meeting_rooms')?.apply).toBeUndefined();
  });

  it('appends 1 soft trailing space when accepting SQL keyword/table completions and replaces it cleanly if the user presses Space or semicolon', () => {
    let state = EditorState.create({
      doc: 'sel',
      selection: { anchor: 3 },
      extensions: [sqlCompletionSoftSpaceField],
    });

    // 1. Accept "SELECT" on "sel" -> produces "SELECT " with soft space tracked at pos 7
    const acceptTr = applySqlCompletionWithSoftSpace(state, 'SELECT', 0, 3, true);
    state = state.update(acceptTr).state;
    expect(state.doc.toString()).toBe('SELECT ');
    expect(state.selection.main.head).toBe(7);
    expect(state.field(sqlCompletionSoftSpaceField)).toBe(7);

    // 2. User presses Space right after -> initial soft space is replaced by user's space (still 1 space "SELECT ", NOT "SELECT  ")!
    const spaceSpec = handleSoftSpaceBeforeInput(state, 7, 7, ' ');
    expect(spaceSpec).not.toBeNull();
    state = state.update(spaceSpec!).state;
    expect(state.doc.toString()).toBe('SELECT ');
    expect(state.selection.main.head).toBe(7);
    expect(state.field(sqlCompletionSoftSpaceField)).toBeNull();

    // 3. Pressing Space a second time intentionally now behaves normally -> "SELECT  "
    expect(handleSoftSpaceBeforeInput(state, 7, 7, ' ')).toBeNull();

    // 4. Accepting table completion "assetuser a" then typing ";" replaces soft space cleanly -> "SELECT * FROM assetuser a;"
    let tblState = EditorState.create({
      doc: 'SELECT * FROM assetu',
      selection: { anchor: 20 },
      extensions: [sqlCompletionSoftSpaceField],
    });
    tblState = tblState.update(
      applySqlCompletionWithSoftSpace(tblState, 'assetuser a', 14, 20, true)
    ).state;
    expect(tblState.doc.toString()).toBe('SELECT * FROM assetuser a ');
    const semiPos = tblState.selection.main.head;
    const semiSpec = handleSoftSpaceBeforeInput(tblState, semiPos, semiPos, ';');
    expect(semiSpec).not.toBeNull();
    tblState = tblState.update(semiSpec!).state;
    expect(tblState.doc.toString()).toBe('SELECT * FROM assetuser a;');

    // 5. Does NOT append duplicate trailing space if a space already exists at `to`
    let midState = EditorState.create({
      doc: 'sel * FROM users',
      selection: { anchor: 3 },
      extensions: [sqlCompletionSoftSpaceField],
    });
    midState = midState.update(
      applySqlCompletionWithSoftSpace(midState, 'SELECT', 0, 3, true)
    ).state;
    expect(midState.doc.toString()).toBe('SELECT * FROM users');
  });

  it('suggests Linked Servers, catalogs, schemas, and 4-part linked tables in SQL completion', () => {
    const linkedEnv = {
      dialect: 'mssql' as const,
      linkedServers: [
        {
          name: 'MMMTRIAL',
          product: 'SQL Server',
          provider: 'MSOLEDBSQL',
          dataSource: '10.0.0.2',
          defaultCatalog: 'orion',
        },
      ],
      linkedCatalogsByServer: {
        MMMTRIAL: ['orion', 'master'],
      },
      linkedObjectsByCatalog: {
        'MMMTRIAL::orion': [
          { catalog: 'orion', schema: 'dbo', name: 'tbvRefInjectionMachine', kind: 'view' as const },
          { catalog: 'orion', schema: 'dbo', name: 'users', kind: 'table' as const },
        ],
      },
    };

    // 1. Unqualified server name after FROM
    const s1 = 'SELECT * FROM MMM';
    const r1 = computeSqlCompletions(s1, s1.length, emeetingBundle, linkedEnv);
    expect(r1.some((i) => i.label === 'MMMTRIAL' && i.detail === 'Linked Server')).toBe(true);

    // 2. 1-dot: [MMMTRIAL]. -> catalogs
    const s2 = 'SELECT * FROM [MMMTRIAL].';
    const r2 = computeSqlCompletions(s2, s2.length, emeetingBundle, linkedEnv);
    expect(r2.map((i) => i.label)).toEqual(['orion', 'master']);

    // 3. 2-dot: [MMMTRIAL].[orion]. -> schemas & 1-step schema.table
    const s3 = 'SELECT * FROM [MMMTRIAL].[orion].';
    const r3 = computeSqlCompletions(s3, s3.length, emeetingBundle, linkedEnv);
    expect(r3.some((i) => i.label === 'dbo' && i.type === 'schema')).toBe(true);
    expect(r3.some((i) => i.label === 'dbo.tbvRefInjectionMachine')).toBe(true);

    // 4. 3-dot (4-part): [MMMTRIAL].[orion].[dbo].tbv -> table with auto-alias
    const s4 = 'SELECT * FROM [MMMTRIAL].[orion].[dbo].tbv';
    const r4 = computeSqlCompletions(s4, s4.length, emeetingBundle, linkedEnv);
    expect(r4[0]?.label).toBe('tbvRefInjectionMachine');
    expect(r4[0]?.apply).toBe('tbvRefInjectionMachine rim');
  });
});
