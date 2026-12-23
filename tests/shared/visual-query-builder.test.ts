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

import { buildVisualUpdatePreviewSql, type VisualUpdateAssignment } from '../../src/shared/visual-query-builder';

describe('Visual UPDATE Builder', () => {
  it('generates MSSQL UPDATE ... FROM ... JOIN ... WHERE IN and a safe SELECT preview', () => {
    const spec = {
      dialect: 'mssql' as const,
      mode: 'update' as const,
      tables: [
        { id: 't1', schema: 'dbo', name: 'TPPICJO_Detail', alias: 'jod' },
        { id: 't2', schema: 'dbo', name: 'TPPICJo_Header', alias: 'joh' },
        { id: 't3', schema: 'dbo', name: 'TPPICItemFormula_Header', alias: 'tfh' },
      ],
      joins: [
        {
          id: 'j1',
          joinType: 'INNER' as const,
          leftTableId: 't2',
          leftCol: 'Jo_Code',
          rightTableId: 't1',
          rightCol: 'Jo_Code',
        },
        {
          id: 'j2',
          joinType: 'INNER' as const,
          leftTableId: 't3',
          leftCol: 'Formula_number',
          rightTableId: 't1',
          rightCol: 'Formula_Number',
        },
      ],
      selectedColumns: [],
      updateTargetTableId: 't1',
      updateAssignments: [
        {
          id: 's1',
          targetColumn: 'Qty_FGStock',
          mode: 'expression' as const,
          value: 'ROUND(tfh.StdQty * joh.tot_aduk, 3)',
        },
        {
          id: 's2',
          targetColumn: 'qty_FGStock_Left',
          mode: 'column' as const,
          value: '',
          sourceTableId: 't3',
          sourceColumn: 'StdQty',
        },
      ],
      wheres: [
        {
          id: 'w1',
          tableId: 't2',
          column: 'Jo_Code',
          op: 'IN' as const,
          value: 'JOD7412612-0086901\nJOD7412612-0086892',
          logic: 'AND' as const,
        },
      ],
      orders: [],
    };

    const sql = buildVisualQuerySql(spec);
    expect(sql).toContain('UPDATE [jod]');
    expect(sql).toContain('[Qty_FGStock] = ROUND(tfh.StdQty * joh.tot_aduk, 3)');
    expect(sql).toContain('[qty_FGStock_Left] = [tfh].[StdQty]');
    expect(sql).toContain("WHERE [joh].[Jo_Code] IN ('JOD7412612-0086901', 'JOD7412612-0086892');");

    const preview = buildVisualUpdatePreviewSql(spec);
    expect(preview).toContain('SELECT TOP 100');
    expect(preview).toContain('[jod].[Qty_FGStock] AS [Qty_FGStock_old]');
    expect(preview).toContain('ROUND(tfh.StdQty * joh.tot_aduk, 3) AS [Qty_FGStock_new]');
  });
});

describe('Visual UPDATE Builder with unfinished SET rows', () => {
  const build = (updateAssignments: VisualUpdateAssignment[]): string =>
    buildVisualQuerySql({
      dialect: 'sqlite',
      mode: 'update',
      tables: [{ id: 't1', schema: 'main', name: 'orders', alias: 'o' }],
      joins: [],
      selectedColumns: [],
      wheres: [],
      orders: [],
      updateAssignments,
    });
  const done: VisualUpdateAssignment = { id: 'a', targetColumn: 'status', mode: 'literal', value: 'paid' };

  it('writes no UPDATE while a SET row has no column', () => {
    expect(build([done, { id: 'b', targetColumn: '', mode: 'expression', value: '' }])).toMatch(/^-- Choose/);
  });

  it('writes no UPDATE while a source column is missing or its table was removed', () => {
    const row: VisualUpdateAssignment = { id: 'b', targetColumn: 'note', mode: 'column', value: '' };
    expect(build([row])).toMatch(/^-- Choose/);
    expect(build([{ ...row, sourceTableId: 'gone', sourceColumn: 'x' }])).toMatch(/^-- Choose/);
  });

  it('writes the UPDATE once every row is complete', () => {
    expect(build([done])).toContain("\"status\" = 'paid'");
  });
});
