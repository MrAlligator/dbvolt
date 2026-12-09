import { describe, expect, it } from 'vitest';
import { buildTableScript } from '../../src/main/sql/ddl-scripter';
import type { ColumnMeta } from '../../src/shared/types';

describe('buildTableScript', () => {
  const cols: ColumnMeta[] = [
    { name: 'id', dataType: 'int', nullable: false, isPrimaryKey: true },
    { name: 'display_name', dataType: 'nvarchar(100)', nullable: false },
    { name: 'bio', dataType: 'text', nullable: true },
  ];

  it('generates dialect-specific SELECT TOP 1000 vs LIMIT 1000 scripts', () => {
    expect(buildTableScript('mssql', 'dbo', 'Users', cols, 'SELECT_TOP_1000')).toBe(
      'SELECT TOP 1000 [id], [display_name], [bio]\nFROM [dbo].[Users];'
    );
    expect(buildTableScript('postgres', 'public', 'users', cols, 'SELECT_TOP_1000')).toBe(
      'SELECT "id", "display_name", "bio"\nFROM "public"."users"\nLIMIT 1000;'
    );
    expect(buildTableScript('mysql', 'app', 'users', cols, 'SELECT_TOP_1000')).toBe(
      'SELECT `id`, `display_name`, `bio`\nFROM `app`.`users`\nLIMIT 1000;'
    );
    expect(buildTableScript('sqlite', 'main', 'users', cols, 'SELECT_TOP_1000')).toBe(
      'SELECT "id", "display_name", "bio"\nFROM "users"\nLIMIT 1000;'
    );
  });

  it('generates CREATE TABLE and INSERT templates with quoted identifiers', () => {
    const createSql = buildTableScript('mssql', 'dbo', 'Users', cols, 'CREATE');
    expect(createSql).toContain('CREATE TABLE [dbo].[Users]');
    expect(createSql).toContain('[id] int NOT NULL');
    expect(createSql).toContain('PRIMARY KEY ([id])');

    const insertSql = buildTableScript('postgres', 'public', 'users', cols, 'INSERT');
    expect(insertSql).toContain('INSERT INTO "public"."users" ("id", "display_name", "bio")');
    expect(insertSql).toContain('VALUES (');
  });
});
