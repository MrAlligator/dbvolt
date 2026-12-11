import { describe, expect, it } from 'vitest';
import {
  allocateTableAlias,
  buildVisualQuerySql,
  suggestAutoJoins,
} from '../../src/shared/visual-query-builder';
import type { DatabaseSchemaBundle } from '../../src/shared/types';

describe('visual-query-builder', () => {
  it('generates MSSQL SELECT TOP + JOIN + WHERE + GROUP BY + ORDER BY cleanly', () => {
    const sql = buildVisualQuerySql({
      dialect: 'mssql',
      tables: [
        { id: 't1', schema: 'dbo', name: 'users', alias: 'u' },
        { id: 't2', schema: 'dbo', name: 'orders', alias: 'o' },
      ],
      joins: [
        {
          id: 'j1',
          joinType: 'LEFT',
          leftTableId: 't1',
          leftCol: 'id',
          rightTableId: 't2',
          rightCol: 'user_id',
        },
      ],
      selectedColumns: [
        { tableId: 't1', column: 'username' },
        { tableId: 't2', column: 'id', agg: 'COUNT', alias: 'total_orders' },
      ],
      wheres: [
        {
          id: 'w1',
          tableId: 't1',
          column: 'is_active',
          op: '=',
          value: '1',
          logic: 'AND',
        },
      ],
      orders: [{ id: 'o1', tableId: 't1', column: 'username', dir: 'ASC' }],
      limit: 100,
    });

    expect(sql).toContain('SELECT TOP 100');
    expect(sql).toContain('[u].[username]');
    expect(sql).toContain('COUNT([o].[id]) AS [total_orders]');
    expect(sql).toContain('LEFT JOIN [dbo].[orders] [o]');
    expect(sql).toContain('ON [u].[id] = [o].[user_id]');
    expect(sql).toContain('WHERE [u].[is_active] = 1');
    expect(sql).toContain('GROUP BY [u].[username]');
    expect(sql).toContain('ORDER BY [u].[username] ASC;');
  });

  it('auto-suggests FK joins and allocates unique table aliases', () => {
    const used = new Set(['u']);
    expect(allocateTableAlias('users', used)).toBe('u2');
    expect(allocateTableAlias('user_roles', new Set())).toBe('ur');

    const bundle: DatabaseSchemaBundle = {
      database: 'app',
      defaultSchema: 'public',
      objects: [
        {
          schema: 'public',
          name: 'roles',
          kind: 'table',
          columns: [{ name: 'id', dataType: 'int', isPrimaryKey: true }],
        },
        {
          schema: 'public',
          name: 'users',
          kind: 'table',
          columns: [
            { name: 'id', dataType: 'int', isPrimaryKey: true },
            {
              name: 'role_id',
              dataType: 'int',
              foreignKey: {
                constraintName: 'fk_role',
                referencedSchema: 'public',
                referencedTable: 'roles',
                referencedColumn: 'id',
              },
            },
          ],
        },
      ],
    };

    const joins = suggestAutoJoins(
      { id: 't2', schema: 'public', name: 'users', alias: 'u' },
      [{ id: 't1', schema: 'public', name: 'roles', alias: 'r' }],
      bundle
    );
    expect(joins).toHaveLength(1);
    expect(joins[0]).toMatchObject({
      joinType: 'INNER',
      leftTableId: 't1',
      leftCol: 'id',
      rightTableId: 't2',
      rightCol: 'role_id',
    });
  });
});
