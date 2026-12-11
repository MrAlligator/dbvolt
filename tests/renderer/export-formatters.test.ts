import { describe, expect, it } from 'vitest';
import {
  formatResultSetCsv,
  formatResultSetExcelXml,
  formatResultSetJson,
  formatResultSetMarkdown,
  formatResultSetSqlInsert,
  formatResultSetSqlUpdate,
  sliceResultSetByRowRange,
} from '../../src/shared/export-formatters';
import { isMutatingSqlStatement } from '../../src/renderer/src/components/MultiDbRunPopover';
import { buildFormattedExportPayload } from '../../src/renderer/src/components/ResultExportMenu';
import type { BatchResultSet } from '../../src/shared/types';

const sampleResult: BatchResultSet = {
  index: 0,
  columns: [
    { name: 'id', dataType: 'int' },
    { name: 'id', dataType: 'int' },
    { name: 'note', dataType: 'text' },
    { name: 'snowflake', dataType: 'bigint' },
  ],
  rows: [
    [1, 100, 'Hello, "World"\nLine 2', '9007199254740993'],
    [2, null, 'Plain', '42'],
  ],
  truncated: false,
  elapsedMs: 5,
};

describe('export-formatters', () => {
  it('formats RFC-4180 CSV with duplicate headers intact, quoted multiline/comma cells, empty NULLs, and exact BIGINT strings', () => {
    const csv = formatResultSetCsv(sampleResult);
    expect(csv).toBe(
      [
        'id,id,note,snowflake',
        '1,100,"Hello, ""World""\nLine 2",9007199254740993',
        '2,,Plain,42',
      ].join('\n')
    );
  });

  it('formats JSON with disambiguated duplicate column keys (id, id_2) without losing values', () => {
    const parsed = JSON.parse(formatResultSetJson(sampleResult)) as Array<Record<string, unknown>>;
    expect(parsed).toEqual([
      {
        id: 1,
        id_2: 100,
        note: 'Hello, "World"\nLine 2',
        snowflake: '9007199254740993',
      },
      {
        id: 2,
        id_2: null,
        note: 'Plain',
        snowflake: '42',
      },
    ]);
  });

  it('formats Excel SpreadsheetML (.xls), SQL INSERT INTO statements, and Markdown tables cleanly', () => {
    const simpleSet: BatchResultSet = {
      index: 0,
      columns: [
        { name: 'id', dataType: 'int' },
        { name: 'name', dataType: 'nvarchar' },
        { name: 'active', dataType: 'bit' },
      ],
      rows: [
        [1, "O'Reilly", true],
        [2, null, false],
      ],
      truncated: false,
      elapsedMs: 3,
    };

    const excelXml = formatResultSetExcelXml(simpleSet, 'UsersSheet');
    expect(excelXml).toContain('<Worksheet ss:Name="UsersSheet">');
    expect(excelXml).toContain('<Data ss:Type="Number">1</Data>');
    expect(excelXml).toContain('<Data ss:Type="String">O&apos;Reilly</Data>');

    const sqlMssql = formatResultSetSqlInsert(simpleSet, {
      dialect: 'mssql',
      tableName: 'dbo.users',
    });
    expect(sqlMssql).toContain('INSERT INTO [dbo].[users] ([id], [name], [active]) VALUES');
    expect(sqlMssql).toContain("(1, 'O''Reilly', 1)");
    expect(sqlMssql).toContain('(2, NULL, 0);');

    const md = formatResultSetMarkdown(simpleSet);
    expect(md).toContain('| id | name | active |');
    expect(md).toContain("| 1 | O'Reilly | true |");
    expect(md).toContain('| 2 | NULL | false |');
  });

  it('builds 5-format export payloads and detects mutating SQL statements ignoring comments/literals', () => {
    const csvDownload = buildFormattedExportPayload(sampleResult, 'csv', {
      baseFilename: 'users report',
    });
    expect(csvDownload.filename).toBe('users_report.csv');
    expect(csvDownload.content.startsWith('\uFEFF')).toBe(true);

    const csvClipboard = buildFormattedExportPayload(sampleResult, 'csv', {
      baseFilename: 'users report',
      forClipboard: true,
    });
    expect(csvClipboard.content.startsWith('\uFEFF')).toBe(false);

    expect(isMutatingSqlStatement('SELECT * FROM users -- DELETE FROM users')).toBe(false);
    expect(isMutatingSqlStatement("SELECT 'DROP TABLE users' AS note")).toBe(false);
    expect(isMutatingSqlStatement('UPDATE users SET active = 1 WHERE id = 5')).toBe(true);
    expect(isMutatingSqlStatement('ALTER TABLE users ADD phone VARCHAR(20)')).toBe(true);
  });

  it('slices a result set to the selected row bounds for partial export', () => {
    const sliced = sliceResultSetByRowRange(sampleResult, 1, 1);
    expect(sliced.rows).toEqual([[2, null, 'Plain', '42']]);
    expect(sliced.columns).toEqual(sampleResult.columns);

    const reversed = sliceResultSetByRowRange(sampleResult, 1, 0);
    expect(reversed.rows).toHaveLength(2);
  });

  it('formats SQL UPDATE statements defaulting WHERE to primary key columns', () => {
    const pkSet: BatchResultSet = {
      index: 0,
      columns: [
        { name: 'tenant_id', dataType: 'int', isPrimaryKey: true },
        { name: 'user_id', dataType: 'int', isPrimaryKey: true },
        { name: 'name', dataType: 'nvarchar' },
        { name: 'active', dataType: 'bit' },
      ],
      rows: [
        [10, 1, "O'Reilly", true],
        [10, 2, null, false],
      ],
      truncated: false,
      elapsedMs: 2,
    };

    const sql = formatResultSetSqlUpdate(pkSet, {
      dialect: 'mssql',
      tableName: 'dbo.users',
    });
    expect(sql).toBe(
      [
        "UPDATE [dbo].[users] SET [name] = 'O''Reilly', [active] = 1 WHERE [tenant_id] = 10 AND [user_id] = 1;",
        'UPDATE [dbo].[users] SET [name] = NULL, [active] = 0 WHERE [tenant_id] = 10 AND [user_id] = 2;',
      ].join('\n')
    );
  });
});
