import { describe, expect, it } from 'vitest';
import {
  buildImportInsertStatements,
  parseCsvImportText,
  parseJsonImportText,
} from '../../src/shared/data-import';

describe('data-import', () => {
  it('parses CSV with BOM, quoted commas, escaped quotes, and semicolon delimiters', () => {
    const csv = '\uFEFFid;name;active\r\n1;"O""Brien, Jr.";1\r\n2;"Admin";0\r\n';
    const parsed = parseCsvImportText(csv);
    expect(parsed.headers).toEqual(['id', 'name', 'active']);
    expect(parsed.rows).toEqual([
      ['1', 'O"Brien, Jr.', '1'],
      ['2', 'Admin', '0'],
    ]);
  });

  it('parses JSON array of objects and builds typed batched INSERT statements', () => {
    const json = JSON.stringify([
      { id: 10, username: 'alice', is_active: true },
      { id: 11, username: 'bob', is_active: false, extra: { role: 'staff' } },
    ]);
    const parsed = parseJsonImportText(json);
    expect(parsed.headers).toEqual(['id', 'username', 'is_active', 'extra']);

    const stmts = buildImportInsertStatements({
      dialect: 'mssql',
      schema: 'dbo',
      table: 'users',
      targetColumns: [
        { name: 'id', dataType: 'int', nullable: false },
        { name: 'username', dataType: 'nvarchar(100)', nullable: false },
        { name: 'is_active', dataType: 'bit', nullable: false },
      ],
      mappings: [
        { sourceCol: 'id', targetCol: 'id', enabled: true },
        { sourceCol: 'username', targetCol: 'username', enabled: true },
        { sourceCol: 'is_active', targetCol: 'is_active', enabled: true },
      ],
      sourceHeaders: parsed.headers,
      sourceRows: parsed.rows,
    });

    expect(stmts).toHaveLength(1);
    expect(stmts[0]).toContain(
      'INSERT INTO [dbo].[users] ([id], [username], [is_active]) VALUES'
    );
    expect(stmts[0]).toContain("(10, 'alice', 1)");
    expect(stmts[0]).toContain("(11, 'bob', 0)");
  });
});
