import { describe, expect, it } from 'vitest';
import {
  autoMapColumns,
  buildSyncDiffStatements,
  buildTransferInsertStatements,
} from '../../src/shared/data-transfer';

describe('data-transfer', () => {
  it('auto-maps matching columns case-insensitively and builds batched INSERT statements', () => {
    const mappings = autoMapColumns(
      [
        { name: 'ID', dataType: 'int' },
        { name: 'Email', dataType: 'varchar' },
        { name: 'ExtraCol', dataType: 'varchar' },
      ],
      [
        { name: 'id', dataType: 'int' },
        { name: 'email', dataType: 'varchar' },
      ]
    );
    expect(mappings).toEqual([
      { sourceCol: 'ID', targetCol: 'id', enabled: true },
      { sourceCol: 'Email', targetCol: 'email', enabled: true },
      { sourceCol: 'ExtraCol', targetCol: '', enabled: false },
    ]);

    const inserts = buildTransferInsertStatements({
      targetDialect: 'mssql',
      targetSchema: 'dbo',
      targetTable: 'users',
      targetColumns: ['id', 'email'],
      rows: [
        [1, 'a@b.com'],
        [2, 'c@d.com'],
      ],
    });
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toContain('INSERT INTO [dbo].[users] ([id], [email]) VALUES');
    expect(inserts[0]).toContain("(1, 'a@b.com')");
  });

  it('computes INSERT, UPDATE, and unchanged counts for PK-based Data Sync', () => {
    const { statements, summary } = buildSyncDiffStatements({
      targetDialect: 'postgres',
      targetSchema: 'public',
      targetTable: 'users',
      pkColumns: ['id'],
      mappedColumns: ['id', 'name', 'active'],
      sourceRows: [
        [1, 'Alice Updated', true],
        [2, 'Bob', false],
        [3, 'Charlie', true],
      ],
      targetRows: [
        [1, 'Alice', true],
        [2, 'Bob', false],
      ],
    });

    expect(summary).toEqual({ toInsert: 1, toUpdate: 1, unchanged: 1 });
    expect(statements.join('\n')).toContain('INSERT INTO "public"."users"');
    expect(statements.join('\n')).toContain("(3, 'Charlie', TRUE)");
    expect(statements.join('\n')).toContain(
      'UPDATE "public"."users" SET "name" = \'Alice Updated\' WHERE "id" = 1;'
    );
  });
});
