import { describe, expect, it } from 'vitest';
import {
  buildDataDictionaryHtml,
  buildDataDictionaryMarkdown,
} from '../../src/shared/data-dictionary';
import type { DatabaseSchemaBundle } from '../../src/shared/types';

const sampleBundle: DatabaseSchemaBundle = {
  database: 'orion2602',
  defaultSchema: 'dbo',
  objects: [
    {
      schema: 'dbo',
      name: 'users',
      kind: 'table',
      columns: [
        { name: 'id', dataType: 'int', nullable: false, isPrimaryKey: true },
        {
          name: 'role_id',
          dataType: 'int',
          nullable: false,
          foreignKey: {
            constraintName: 'FK_users_role',
            referencedSchema: 'dbo',
            referencedTable: 'roles',
            referencedColumn: 'id',
          },
        },
      ],
    },
    {
      schema: 'dbo',
      name: 'v_active_users',
      kind: 'view',
      columns: [{ name: 'id', dataType: 'int', nullable: false }],
    },
  ],
};

describe('data-dictionary', () => {
  it('generates Markdown documentation with summary, PK, and FK references', () => {
    const md = buildDataDictionaryMarkdown(sampleBundle, {
      dialect: 'mssql',
      generatedAt: '2026-12-11 14:15:00',
    });
    expect(md).toContain('# Data Dictionary — orion2602');
    expect(md).toContain('1 Tables, 1 Views, 3 Columns, 1 Foreign Keys');
    expect(md).toContain('## dbo.users (TABLE)');
    expect(md).toContain('| 1 | `id` | `int` | NOT NULL | PK |  |');
    expect(md).toContain('`dbo.roles.id`');
    expect(md).toContain('## dbo.v_active_users (VIEW)');
  });

  it('generates self-contained HTML documentation and respects includeViews=false', () => {
    const html = buildDataDictionaryHtml(sampleBundle, {
      dialect: 'mssql',
      includeViews: false,
    });
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('dbo.users');
    expect(html).not.toContain('v_active_users');
    expect(html).toContain('FK → dbo.roles.id');
  });
});
