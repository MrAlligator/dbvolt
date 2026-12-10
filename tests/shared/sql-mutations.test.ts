import { describe, expect, it } from 'vitest';
import {
  buildDataMutationStatements,
  buildObjectCountQuery,
  buildObjectDataQuery,
  buildRoutineSaveStatements,
  buildStructureMutationStatements,
  composeColumnDataType,
  normalizeRoutineDefinitionForEdit,
  parseColumnDataType,
  typeSupportsLength,
  type StructureColumnDraft,
} from '../../src/shared/sql-mutations';
import type { ColumnMeta } from '../../src/shared/types';

describe('sql-mutations: object data SELECT & COUNT queries', () => {
  it('builds MSSQL TOP query on page 1 without ORDER BY, and OFFSET/FETCH with fallback ORDER BY on page > 1', () => {
    const page1 = buildObjectDataQuery({
      dialect: 'mssql',
      schema: 'dbo',
      table: 'tbvSalesDetail',
      page: 1,
      pageSize: 100,
      whereClause: "Code LIKE 'PDN%'",
      orderByClause: '',
    });
    expect(page1).toBe("SELECT TOP (100) * FROM [dbo].[tbvSalesDetail] WHERE Code LIKE 'PDN%';");

    const page2 = buildObjectDataQuery({
      dialect: 'mssql',
      schema: 'dbo',
      table: 'tbvSalesDetail',
      page: 2,
      pageSize: 100,
      whereClause: '',
      orderByClause: '',
    });
    expect(page2).toBe(
      'SELECT * FROM [dbo].[tbvSalesDetail] ORDER BY (SELECT NULL) OFFSET 100 ROWS FETCH NEXT 100 ROWS ONLY;'
    );
  });

  it('builds LIMIT/OFFSET data query and COUNT(*) query for Postgres, MySQL, and SQLite', () => {
    const pgSql = buildObjectDataQuery({
      dialect: 'postgres',
      schema: 'public',
      table: 'orders',
      page: 3,
      pageSize: 200,
      whereClause: 'total > 50',
      orderByClause: '"created_at" DESC',
    });
    expect(pgSql).toBe(
      'SELECT * FROM "public"."orders" WHERE total > 50 ORDER BY "created_at" DESC LIMIT 200 OFFSET 400;'
    );

    const cntSql = buildObjectCountQuery({
      dialect: 'mysql',
      schema: 'sales_db',
      table: 'orders',
      whereClause: 'status = 1',
    });
    expect(cntSql).toBe('SELECT COUNT(*) AS total_rows FROM `sales_db`.`orders` WHERE status = 1;');
  });
});

describe('sql-mutations: data grid INSERT / UPDATE / DELETE compiler', () => {
  const cols: ColumnMeta[] = [
    { name: 'id', dataType: 'int', isPrimaryKey: true, isAutoIncrement: true, nullable: false },
    { name: 'customer_name', dataType: 'nvarchar(100)', nullable: false },
    { name: 'is_active', dataType: 'bit', nullable: false },
    { name: 'notes', dataType: 'varchar(255)', nullable: true },
  ];

  it('emits DELETE -> UPDATE -> INSERT with dialect-accurate literals (MSSQL N-strings, booleans, NULLs)', () => {
    const caseMismatchedStmts = buildDataMutationStatements({
      dialect: 'mssql',
      schema: 'dbo',
      table: 'customers',
      columns: cols,
      deletes: [],
      updates: [{ keyValues: { ID: 7 }, changesByCol: { CUSTOMER_NAME: 'CaseOk' } }],
      inserts: [{ valuesByCol: { CUSTOMER_NAME: 'InsertedOk', IS_ACTIVE: true } }],
    });
    expect(caseMismatchedStmts[0]).toBe(
      "UPDATE [dbo].[customers] SET [customer_name] = N'CaseOk' WHERE [id] = 7;"
    );
    expect(caseMismatchedStmts[1]).toBe(
      "INSERT INTO [dbo].[customers] ([customer_name], [is_active]) VALUES (N'InsertedOk', 1);"
    );

    const stmts = buildDataMutationStatements({
      dialect: 'mssql',
      schema: 'dbo',
      table: 'customers',
      columns: cols,
      deletes: [{ keyValues: { id: 9 } }],
      updates: [
        {
          keyValues: { id: 4 },
          changesByCol: { customer_name: "PT Avia's Grup", is_active: false, notes: null },
        },
      ],
      inserts: [
        {
          valuesByCol: { customer_name: 'Mulyono Group', is_active: true },
        },
      ],
    });

    expect(stmts).toEqual([
      'DELETE FROM [dbo].[customers] WHERE [id] = 9;',
      "UPDATE [dbo].[customers] SET [customer_name] = N'PT Avia''s Grup', [is_active] = 0, [notes] = NULL WHERE [id] = 4;",
      "INSERT INTO [dbo].[customers] ([customer_name], [is_active]) VALUES (N'Mulyono Group', 1);",
    ]);
  });

  it('rejects UPDATE/DELETE on PK-less tables unless Virtual Key columns are supplied, and uses IS NULL for null key values', () => {
    const keylessCols: ColumnMeta[] = [
      { name: 'Code', dataType: 'varchar(20)' },
      { name: 'BatchTag', dataType: 'varchar(20)' },
      { name: 'Qty', dataType: 'int' },
    ];

    expect(() =>
      buildDataMutationStatements({
        dialect: 'mysql',
        schema: 'erp',
        table: 'tbvSalesDetail',
        columns: keylessCols,
        updates: [{ keyValues: {}, changesByCol: { Qty: 10 } }],
        inserts: [],
        deletes: [],
      })
    ).toThrow(/Primary Key|Virtual Key/i);

    const withVirtualKey = buildDataMutationStatements({
      dialect: 'mysql',
      schema: 'erp',
      table: 'tbvSalesDetail',
      columns: keylessCols,
      virtualKeyColumns: ['Code', 'BatchTag'],
      updates: [
        {
          keyValues: { Code: 'A\\01', BatchTag: null },
          changesByCol: { Qty: 25 },
        },
      ],
      inserts: [],
      deletes: [],
    });

    expect(withVirtualKey).toEqual([
      "UPDATE `erp`.`tbvSalesDetail` SET `Qty` = 25 WHERE `Code` = 'A\\\\01' AND `BatchTag` IS NULL;",
    ]);
  });
});

describe('sql-mutations: table structure ALTER TABLE compiler', () => {
  const originalCols: ColumnMeta[] = [
    { name: 'id', dataType: 'int', nullable: false, isPrimaryKey: true, isAutoIncrement: true },
    {
      name: 'username',
      dataType: 'nvarchar(50)',
      nullable: true,
      defaultValue: "('guest')",
      defaultConstraintName: 'DF_users_username',
    },
    {
      name: 'obsolete_flag',
      dataType: 'bit',
      nullable: false,
      defaultValue: '((0))',
      defaultConstraintName: 'DF_users_obsolete',
    },
  ];

  it('compiles MSSQL column drop (with default constraint drop), sp_rename, ALTER COLUMN with full length, default replacement, and ADD', () => {
    const drafts: StructureColumnDraft[] = [
      {
        id: '1',
        isNew: false,
        originalName: 'id',
        name: 'id',
        dataType: 'int',
        nullable: false,
        defaultValue: '',
        isPrimaryKey: true,
        isAutoIncrement: true,
      },
      {
        id: '2',
        isNew: false,
        originalName: 'username',
        name: 'login_name',
        dataType: 'nvarchar(120)',
        nullable: false,
        defaultValue: "'member'",
        isPrimaryKey: false,
        defaultConstraintName: 'DF_users_username',
      },
      {
        id: '3',
        isNew: false,
        markedForDrop: true,
        originalName: 'obsolete_flag',
        name: 'obsolete_flag',
        dataType: 'bit',
        nullable: false,
        defaultValue: '((0))',
        isPrimaryKey: false,
        defaultConstraintName: 'DF_users_obsolete',
      },
      {
        id: '4',
        isNew: true,
        name: 'dept_id',
        dataType: 'int',
        nullable: true,
        defaultValue: '1',
        isPrimaryKey: false,
      },
    ];

    const stmts = buildStructureMutationStatements({
      dialect: 'mssql',
      schema: 'dbo',
      table: 'users',
      originalColumns: originalCols,
      draftColumns: drafts,
    });

    expect(stmts).toEqual([
      'ALTER TABLE [dbo].[users] DROP CONSTRAINT [DF_users_obsolete];',
      'ALTER TABLE [dbo].[users] DROP COLUMN [obsolete_flag];',
      "EXEC sp_rename N'[dbo].[users].[username]', N'login_name', N'COLUMN';",
      'ALTER TABLE [dbo].[users] ALTER COLUMN [login_name] nvarchar(120) NOT NULL;',
      'ALTER TABLE [dbo].[users] DROP CONSTRAINT [DF_users_username];',
      "ALTER TABLE [dbo].[users] ADD DEFAULT ('member') FOR [login_name];",
      'ALTER TABLE [dbo].[users] ADD [dept_id] int NULL DEFAULT (1);',
    ]);
  });

  it('combines multi-column MySQL edits into a single atomic ALTER TABLE statement', () => {
    const mysqlOrig: ColumnMeta[] = [
      { name: 'id', dataType: 'int', nullable: false, isPrimaryKey: true, isAutoIncrement: true },
      { name: 'title', dataType: 'varchar(80)', nullable: true },
      { name: 'legacy', dataType: 'int', nullable: true },
    ];
    const mysqlDrafts: StructureColumnDraft[] = [
      {
        id: '1',
        isNew: false,
        originalName: 'id',
        name: 'id',
        dataType: 'int',
        nullable: false,
        defaultValue: '',
        isPrimaryKey: true,
        isAutoIncrement: true,
      },
      {
        id: '2',
        isNew: false,
        originalName: 'title',
        name: 'full_title',
        dataType: 'varchar(200)',
        nullable: false,
        defaultValue: '',
        isPrimaryKey: false,
      },
      {
        id: '3',
        isNew: false,
        markedForDrop: true,
        originalName: 'legacy',
        name: 'legacy',
        dataType: 'int',
        nullable: true,
        defaultValue: '',
        isPrimaryKey: false,
      },
      {
        id: '4',
        isNew: true,
        name: 'price',
        dataType: 'decimal(12,2)',
        nullable: false,
        defaultValue: '0.00',
        isPrimaryKey: false,
      },
    ];

    const stmts = buildStructureMutationStatements({
      dialect: 'mysql',
      schema: 'shop',
      table: 'products',
      originalColumns: mysqlOrig,
      draftColumns: mysqlDrafts,
    });

    expect(stmts).toEqual([
      'ALTER TABLE `shop`.`products`\n  DROP COLUMN `legacy`,\n  CHANGE COLUMN `title` `full_title` varchar(200) NOT NULL,\n  ADD COLUMN `price` decimal(12,2) NOT NULL DEFAULT 0.00;',
    ]);
  });

  it('compiles PostgreSQL and SQLite structure changes accurately', () => {
    const pgStmts = buildStructureMutationStatements({
      dialect: 'postgres',
      schema: 'public',
      table: 'items',
      originalColumns: [{ name: 'name', dataType: 'varchar(40)', nullable: true }],
      draftColumns: [
        {
          id: '1',
          isNew: false,
          originalName: 'name',
          name: 'item_name',
          dataType: 'varchar(120)',
          nullable: false,
          defaultValue: "'untitled'",
          isPrimaryKey: false,
        },
      ],
    });
    expect(pgStmts).toEqual([
      'ALTER TABLE "public"."items" RENAME COLUMN "name" TO "item_name";',
      'ALTER TABLE "public"."items" ALTER COLUMN "item_name" TYPE varchar(120);',
      'ALTER TABLE "public"."items" ALTER COLUMN "item_name" SET NOT NULL;',
      'ALTER TABLE "public"."items" ALTER COLUMN "item_name" SET DEFAULT \'untitled\';',
    ]);

    const sqliteStmts = buildStructureMutationStatements({
      dialect: 'sqlite',
      schema: 'main',
      table: 'notes',
      originalColumns: [
        { name: 'old_col', dataType: 'TEXT', nullable: true },
        { name: 'drop_me', dataType: 'INTEGER', nullable: true },
      ],
      draftColumns: [
        {
          id: '1',
          isNew: false,
          originalName: 'old_col',
          name: 'body',
          dataType: 'TEXT',
          nullable: true,
          defaultValue: '',
          isPrimaryKey: false,
        },
        {
          id: '2',
          isNew: false,
          markedForDrop: true,
          originalName: 'drop_me',
          name: 'drop_me',
          dataType: 'INTEGER',
          nullable: true,
          defaultValue: '',
          isPrimaryKey: false,
        },
        {
          id: '3',
          isNew: true,
          name: 'tag',
          dataType: 'TEXT',
          nullable: true,
          defaultValue: "'general'",
          isPrimaryKey: false,
        },
      ],
    });
    expect(sqliteStmts).toEqual([
      'ALTER TABLE "notes" DROP COLUMN "drop_me";',
      'ALTER TABLE "notes" RENAME COLUMN "old_col" TO "body";',
      'ALTER TABLE "notes" ADD COLUMN "tag" TEXT NULL DEFAULT \'general\';',
    ]);
  });
});

describe('sql-mutations: View, Procedure, and Function definition normalization & save', () => {
  it('converts MSSQL CREATE VIEW/PROCEDURE/FUNCTION to CREATE OR ALTER on load', () => {
    const raw = 'CREATE   PROCEDURE [dbo].[sp_Sync]\nAS\nBEGIN\n  SELECT 1;\nEND';
    const normalized = normalizeRoutineDefinitionForEdit('mssql', 'procedure', raw);
    expect(normalized).toContain('CREATE OR ALTER PROCEDURE [dbo].[sp_Sync]');

    const save = buildRoutineSaveStatements({
      dialect: 'mssql',
      database: 'erp',
      schema: 'dbo',
      name: 'sp_Sync',
      kind: 'procedure',
      sql: normalized,
    });
    expect(save.statements).toEqual([normalized]);
    expect(save.nonTransactionalWarning).toBe(false);
  });

  it('strips DEFINER on MySQL views/procedures, converts MySQL views to CREATE OR REPLACE, and wraps MySQL routines in DROP + CREATE with warning flag', () => {
    const rawView =
      'CREATE ALGORITHM=UNDEFINED DEFINER=`root`@`localhost` SQL SECURITY DEFINER VIEW `v_sales` AS select 1;';
    const normView = normalizeRoutineDefinitionForEdit('mysql', 'view', rawView);
    expect(normView).not.toContain('DEFINER=');
    expect(normView).toMatch(/^CREATE OR REPLACE /i);

    const rawProc = 'CREATE DEFINER=`admin`@`%` PROCEDURE `sp_calc`()\nBEGIN\n  SELECT 1;\nEND;';
    const normProc = normalizeRoutineDefinitionForEdit('mysql', 'procedure', rawProc);
    expect(normProc).not.toContain('DEFINER=');

    const procSave = buildRoutineSaveStatements({
      dialect: 'mysql',
      database: 'shop',
      schema: 'shop',
      name: 'sp_calc',
      kind: 'procedure',
      sql: normProc,
    });
    expect(procSave.statements).toEqual([
      'DROP PROCEDURE IF EXISTS `shop`.`sp_calc`;',
      normProc,
    ]);
    expect(procSave.nonTransactionalWarning).toBe(true);
  });
});

describe('sql-mutations: split Type + Length helpers, column comments, and Auto Increment DDL', () => {
  it('parses and recomposes base data types and lengths without corrupting non-length types', () => {
    expect(parseColumnDataType('nvarchar(100)')).toEqual({
      baseType: 'nvarchar',
      length: '100',
    });
    expect(parseColumnDataType('decimal(18, 2)')).toEqual({
      baseType: 'decimal',
      length: '18, 2',
    });
    expect(parseColumnDataType('datetime')).toEqual({
      baseType: 'datetime',
      length: '',
    });

    expect(typeSupportsLength('mssql', 'nvarchar')).toBe(true);
    expect(typeSupportsLength('mssql', 'datetime')).toBe(false);
    expect(typeSupportsLength('mssql', 'bigint')).toBe(false);
    expect(typeSupportsLength('mssql', 'decimal')).toBe(true);

    expect(composeColumnDataType('mssql', 'nvarchar', '50')).toBe('nvarchar(50)');
    // Switching from nvarchar(50) to datetime ignores leftover length!
    expect(composeColumnDataType('mssql', 'datetime', '50')).toBe('datetime');
  });

  it('emits Auto Increment (IDENTITY / GENERATED AS IDENTITY / AUTO_INCREMENT) and Column Comment SQL across MSSQL, Postgres, and MySQL', () => {
    const mssqlStmts = buildStructureMutationStatements({
      dialect: 'mssql',
      schema: 'dbo',
      table: 'assets',
      originalColumns: [
        { name: 'code', dataType: 'nvarchar(20)', nullable: false, comment: '' },
      ],
      draftColumns: [
        {
          id: '1',
          isNew: false,
          originalName: 'code',
          name: 'code',
          dataType: 'nvarchar(20)',
          nullable: false,
          defaultValue: '',
          comment: 'Unique asset code',
          isPrimaryKey: false,
        },
        {
          id: '2',
          isNew: true,
          name: 'seq_no',
          dataType: 'bigint',
          nullable: false,
          defaultValue: '',
          comment: 'Auto sequence',
          isPrimaryKey: false,
          isAutoIncrement: true,
        },
      ],
    });

    expect(mssqlStmts[0]).toContain('MS_Description');
    expect(mssqlStmts[0]).toContain("N'Unique asset code'");
    expect(mssqlStmts[1]).toBe(
      'ALTER TABLE [dbo].[assets] ADD [seq_no] bigint NOT NULL IDENTITY(1, 1);'
    );
    expect(mssqlStmts[2]).toContain("N'Auto sequence'");

    const pgStmts = buildStructureMutationStatements({
      dialect: 'postgres',
      schema: 'public',
      table: 'assets',
      originalColumns: [],
      draftColumns: [
        {
          id: '1',
          isNew: true,
          name: 'id',
          dataType: 'bigint',
          nullable: false,
          defaultValue: '',
          comment: 'Primary identifier',
          isPrimaryKey: true,
          isAutoIncrement: true,
        },
      ],
    });
    expect(pgStmts).toEqual([
      'ALTER TABLE "public"."assets" ADD COLUMN "id" bigint NOT NULL GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY;',
      'COMMENT ON COLUMN "public"."assets"."id" IS \'Primary identifier\';',
    ]);

    const mysqlStmts = buildStructureMutationStatements({
      dialect: 'mysql',
      schema: 'erp',
      table: 'assets',
      originalColumns: [
        { name: 'code', dataType: 'varchar(20)', nullable: false, comment: 'Old' },
      ],
      draftColumns: [
        {
          id: '1',
          isNew: false,
          originalName: 'code',
          name: 'code',
          dataType: 'varchar(20)',
          nullable: false,
          defaultValue: '',
          comment: 'Updated code comment',
          isPrimaryKey: false,
        },
      ],
    });
    expect(mysqlStmts).toEqual([
      "ALTER TABLE `erp`.`assets`\n  MODIFY COLUMN `code` varchar(20) NOT NULL COMMENT 'Updated code comment';",
    ]);
  });
});
