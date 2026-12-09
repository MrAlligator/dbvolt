import { describe, expect, it } from 'vitest';
import {
  buildCloneTableStatement,
  buildDdlActionStatement,
  buildMarkdownDataDictionary,
  buildRenameTableStatement,
  buildTableCrudScript,
  formatDragSqlIdentifier,
  formatRowsAsSqlInserts,
  generateCodeModel,
} from '../../src/renderer/src/utils/explorer-actions';
import type { ColumnMeta } from '../../src/shared/types';

const sampleColumns: ColumnMeta[] = [
  { name: 'id', dataType: 'bigint', isPrimaryKey: true, nullable: false, isAutoIncrement: true },
  { name: 'asset_code', dataType: 'nvarchar(50)', nullable: false, comment: 'Unique tag' },
  { name: 'price', dataType: 'decimal(18, 2)', nullable: true, defaultValue: '0' },
  { name: 'is_active', dataType: 'bit', nullable: false },
  { name: 'created_at', dataType: 'datetime2(3)', nullable: false },
];

describe('explorer-actions: DBX-style context menu generators', () => {
  it('generates TypeScript, C#, PHP, and Go data models from table ColumnMeta', () => {
    const tsModel = generateCodeModel('asset_items', sampleColumns, 'typescript');
    expect(tsModel).toContain('export interface AssetItems {');
    expect(tsModel).toContain('id: number;');
    expect(tsModel).toContain('asset_code: string;');
    expect(tsModel).toContain('price: number | null;');
    expect(tsModel).toContain('is_active: boolean;');

    const csModel = generateCodeModel('asset_items', sampleColumns, 'csharp');
    expect(csModel).toContain('public class AssetItems');
    expect(csModel).toContain('public long Id { get; set; }');

    const goModel = generateCodeModel('asset_items', sampleColumns, 'go');
    expect(goModel).toContain('type AssetItems struct');
    expect(goModel).toContain('json:"asset_code"');
  });

  it('builds UPDATE, DELETE, and SQL INSERT export scripts with dialect quoting', () => {
    const upd = buildTableCrudScript('mssql', 'dbo', 'asset_items', sampleColumns, 'UPDATE');
    expect(upd).toContain('UPDATE [dbo].[asset_items]');
    expect(upd).toContain('WHERE [id] = ');

    const del = buildTableCrudScript('postgres', 'public', 'asset_items', sampleColumns, 'DELETE');
    expect(del).toContain('DELETE FROM "public"."asset_items"');
    expect(del).toContain('WHERE "id" = ');

    const inserts = formatRowsAsSqlInserts(
      'mssql',
      'dbo',
      'asset_items',
      sampleColumns.slice(0, 3),
      [
        [1, 'AST-01', 150.5],
        [2, 'AST-02', null],
      ]
    );
    expect(inserts).toContain(
      "INSERT INTO [dbo].[asset_items] ([id], [asset_code], [price]) VALUES (1, N'AST-01', 150.5);"
    );
    expect(inserts).toContain(
      "INSERT INTO [dbo].[asset_items] ([id], [asset_code], [price]) VALUES (2, N'AST-02', NULL);"
    );
  });

  it('builds dialect-accurate Rename Table, Clone Table (structure vs data), Create Schema, and Truncate/Drop DDL', () => {
    expect(buildRenameTableStatement('mssql', 'dbo', 'old_tbl', 'new_tbl')).toBe(
      "EXEC sp_rename N'[dbo].[old_tbl]', N'new_tbl';"
    );
    expect(buildRenameTableStatement('postgres', 'public', 'old_tbl', 'new_tbl')).toBe(
      'ALTER TABLE "public"."old_tbl" RENAME TO "new_tbl";'
    );
    expect(buildRenameTableStatement('mysql', 'shop', 'old_tbl', 'new_tbl')).toBe(
      'RENAME TABLE `shop`.`old_tbl` TO `shop`.`new_tbl`;'
    );

    expect(buildCloneTableStatement('mssql', 'dbo', 'assets', 'assets_copy', false)).toBe(
      'SELECT TOP (0) * INTO [dbo].[assets_copy] FROM [dbo].[assets];'
    );
    expect(buildCloneTableStatement('mssql', 'dbo', 'assets', 'assets_backup', true)).toBe(
      'SELECT * INTO [dbo].[assets_backup] FROM [dbo].[assets];'
    );
    expect(buildCloneTableStatement('mysql', 'shop', 'assets', 'assets_copy', false)).toBe(
      'CREATE TABLE `shop`.`assets_copy` LIKE `shop`.`assets`;'
    );
    expect(buildCloneTableStatement('postgres', 'public', 'assets', 'assets_copy', false)).toBe(
      'CREATE TABLE "public"."assets_copy" AS SELECT * FROM "public"."assets" WHERE 1 = 0;'
    );

    expect(
      buildDdlActionStatement('sqlite', 'TRUNCATE_TABLE', {
        schema: 'main',
        name: 'logs',
      })
    ).toBe('DELETE FROM "logs";');
    expect(
      buildDdlActionStatement('mssql', 'TRUNCATE_TABLE', {
        schema: 'dbo',
        name: 'logs',
      })
    ).toBe('TRUNCATE TABLE [dbo].[logs];');
    expect(
      buildDdlActionStatement('mssql', 'CREATE_SCHEMA', {
        schema: 'audit',
        name: 'audit',
      })
    ).toBe('CREATE SCHEMA [audit];');
  });

  it('formats Markdown Data Dictionary documentation for tables and columns', () => {
    const md = buildMarkdownDataDictionary('asset_db', [
      { schema: 'dbo', name: 'asset_items', columns: sampleColumns },
    ]);
    expect(md).toContain('# Data Dictionary: asset_db');
    expect(md).toContain('## dbo.asset_items');
    expect(md).toContain('| asset_code | `nvarchar(50)` | NO |');
    expect(md).toContain('Unique tag');
  });

  it('builds dialect-accurate DROP TRIGGER statements (including PostgreSQL ON schema.table) and drag-and-drop SQL identifiers', () => {
    expect(
      buildDdlActionStatement('postgres', 'DROP_TRIGGER', {
        schema: 'public',
        tableName: 'orders',
        name: 'trg_orders_audit',
      })
    ).toBe('DROP TRIGGER "trg_orders_audit" ON "public"."orders";');

    expect(() =>
      buildDdlActionStatement('postgres', 'DROP_TRIGGER', {
        schema: 'public',
        name: 'trg_orders_audit',
      })
    ).toThrow(/table/i);

    expect(
      buildDdlActionStatement('mssql', 'DROP_TRIGGER', {
        schema: 'dbo',
        tableName: 'orders',
        name: 'trg_orders_audit',
      })
    ).toBe('DROP TRIGGER [dbo].[trg_orders_audit];');

    expect(
      buildDdlActionStatement('sqlite', 'DROP_TRIGGER', {
        schema: 'main',
        tableName: 'orders',
        name: 'trg_orders_audit',
      })
    ).toBe('DROP TRIGGER "trg_orders_audit";');

    expect(
      formatDragSqlIdentifier({
        dialect: 'mssql',
        kind: 'object',
        schema: 'dbo',
        objectName: 'asset_items',
      })
    ).toBe('[dbo].[asset_items]');

    expect(
      formatDragSqlIdentifier({
        dialect: 'postgres',
        kind: 'column',
        schema: 'public',
        objectName: 'orders',
        columnName: 'total_amount',
      })
    ).toBe('"orders"."total_amount"');

    expect(
      formatDragSqlIdentifier({
        dialect: 'mysql',
        kind: 'database',
        database: 'shop_prod',
      })
    ).toBe('`shop_prod`');
  });
});
