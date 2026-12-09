import { describe, expect, it } from 'vitest';
import { computeSqlCompletions } from '../../src/renderer/src/sql/sql-completion';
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
