import { describe, expect, it } from 'vitest';
import {
  buildQueryDiagramGraph,
  buildSchemaDiagramGraph,
  computeDiagramLayout,
  exportDiagramMermaid,
  getVisibleDiagramColumns,
  parseSqlJoinGraph,
} from '../../src/shared/diagram-builder';
import type { DatabaseSchemaBundle } from '../../src/shared/types';

const sampleBundle: DatabaseSchemaBundle = {
  database: 'emeeting_db',
  defaultSchema: 'dbo',
  objects: [
    { schema: 'dbo', name: 'users', kind: 'table', columns: [
      { name: 'id', dataType: 'int', isPrimaryKey: true },
      { name: 'username', dataType: 'varchar(100)' },
      { name: 'role_id', dataType: 'int', foreignKey: {
        constraintName: 'FK_users_role',
        referencedSchema: 'dbo',
        referencedTable: 'user_role',
        referencedColumn: 'id',
      }},
    ]},
    { schema: 'dbo', name: 'user_role', kind: 'table', columns: [
      { name: 'id', dataType: 'int', isPrimaryKey: true },
      { name: 'role_name', dataType: 'varchar(50)' },
    ]},
    { schema: 'dbo', name: 'bookings', kind: 'table', columns: [
      { name: 'id', dataType: 'int', isPrimaryKey: true },
      { name: 'user_id', dataType: 'int', foreignKey: {
        constraintName: 'FK_bookings_user',
        referencedSchema: 'dbo',
        referencedTable: 'users',
        referencedColumn: 'id',
      }},
      { name: 'room_id', dataType: 'int' },
    ]},
    { schema: 'dbo', name: 'audit_logs', kind: 'table', columns: [
      { name: 'id', dataType: 'bigint', isPrimaryKey: true },
      { name: 'action', dataType: 'varchar(50)' },
    ]},
  ],
};

describe('diagram-builder', () => {
  it('parses FROM and JOIN tables, aliases, and ON conditions while ignoring comments and strings', () => {
    const sql = `
      -- SELECT * FROM fake_comment_table
      SELECT u.id, u.username, ur.role_name, 'JOIN fake_string fs ON fs.id = u.id' AS txt
      FROM dbo.users u
      LEFT JOIN dbo.user_role ur ON u.role_id = ur.id
      INNER JOIN bookings AS b ON b.user_id = u.id
      WHERE u.id > 0;
    `;
    const parsed = parseSqlJoinGraph(sql);
    expect(parsed.tables.map((t) => ({ table: t.table, alias: t.alias, joinType: t.joinType }))).toEqual([
      { table: 'users', alias: 'u', joinType: 'FROM' },
      { table: 'user_role', alias: 'ur', joinType: 'LEFT JOIN' },
      { table: 'bookings', alias: 'b', joinType: 'INNER JOIN' },
    ]);
    expect(parsed.joins).toEqual([
      {
        leftRef: 'u',
        leftCol: 'role_id',
        rightRef: 'ur',
        rightCol: 'id',
        joinType: 'LEFT JOIN',
      },
      {
        leftRef: 'b',
        leftCol: 'user_id',
        rightRef: 'u',
        rightCol: 'id',
        joinType: 'INNER JOIN',
      },
    ]);
  });

  it('builds a focused table ER diagram including incoming and outgoing FKs and excludes unrelated tables', () => {
    const graph = buildSchemaDiagramGraph(sampleBundle, {
      focusTable: { schema: 'dbo', table: 'users' },
      connectedOnly: true,
    });

    const nodeNames = graph.nodes.map((n) => n.table).sort();
    expect(nodeNames).toEqual(['bookings', 'user_role', 'users']);
    expect(graph.edges).toHaveLength(2);
    expect(graph.nodes.find((n) => n.table === 'users')?.isFocal).toBe(true);
  });

  it('builds a query JOIN diagram enriched with schema columns and exports Mermaid erDiagram', () => {
    const sql = `
      SELECT u.username, ur.role_name
      FROM dbo.users u
      LEFT JOIN dbo.user_role ur ON u.role_id = ur.id;
    `;
    const graph = buildQueryDiagramGraph(sql, sampleBundle);
    expect(graph.nodes).toHaveLength(2);
    const usersNode = graph.nodes.find((n) => n.table === 'users');
    expect(usersNode?.alias).toBe('u');
    expect(usersNode?.columns.some((c) => c.name === 'username')).toBe(true);
    expect(usersNode?.highlightedColumns).toContain('role_id');
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].label).toContain('LEFT JOIN');

    const laidOut = computeDiagramLayout(graph.nodes, graph.edges);
    expect(laidOut.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);

    const mermaid = exportDiagramMermaid(graph);
    expect(mermaid).toContain('erDiagram');
    expect(mermaid).toContain('users');
    expect(mermaid).toContain('user_role');
  });

  it('projects only selected and joined columns when selectedOnly is true, and keeps all columns for SELECT *', () => {
    const sql = `
      SELECT u.username, ur.role_name
      FROM dbo.users u
      LEFT JOIN dbo.user_role ur ON u.role_id = ur.id;
    `;
    const projected = buildQueryDiagramGraph(sql, sampleBundle, { selectedOnly: true });
    const usersCols = projected.nodes.find((n) => n.table === 'users')?.columns.map((c) => c.name) ?? [];
    expect(usersCols.sort()).toEqual(['role_id', 'username']);

    const starSql = `SELECT u.* FROM dbo.users u;`;
    const starGraph = buildQueryDiagramGraph(starSql, sampleBundle, { selectedOnly: true });
    const starCols = starGraph.nodes.find((n) => n.table === 'users')?.columns.map((c) => c.name) ?? [];
    expect(starCols).toEqual(['id', 'username', 'role_id']);
  });

  it('keeps highlighted join/FK columns visible even when a table has more than 12 columns', () => {
    const manyCols = Array.from({ length: 18 }, (_, i) => ({
      name: i === 15 ? 'department_id' : `col_${i}`,
      dataType: 'int',
      isPrimaryKey: i === 0,
      isForeignKey: i === 15,
    }));
    const visible = getVisibleDiagramColumns({
      id: 'dbo.big_table',
      schema: 'dbo',
      table: 'big_table',
      kind: 'table',
      columns: manyCols,
      highlightedColumns: ['department_id'],
      x: 0,
      y: 0,
    });
    expect(visible).toHaveLength(13);
    expect(visible.some((c) => c.name === 'department_id')).toBe(true);
  });
});
