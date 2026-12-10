import { describe, expect, it } from 'vitest';
import {
  computeKeyboardTreeAction,
  computeLocateTabExpansion,
  executeHydrationPlan,
  groupConnectionsByFolder,
  planHydrationTargets,
} from '../../src/renderer/src/utils/explorer-tree-model';
import type { ConnectionProfile } from '../../src/shared/types';

const connections: ConnectionProfile[] = [
  {
    id: 'c-prod',
    name: 'Prod SQL Server',
    dialect: 'mssql',
    host: 'sql.prod.internal',
    port: 1433,
    database: 'asset_db',
    groupName: 'Production',
    environment: 'production',
    hasPassword: true,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'c-mysql',
    name: 'Local MySQL',
    dialect: 'mysql',
    host: '127.0.0.1',
    port: 3306,
    database: 'shop',
    hasPassword: false,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'c-disc',
    name: 'Offline PG',
    dialect: 'postgres',
    host: '127.0.0.1',
    port: 5432,
    database: 'analytics',
    groupName: 'Production',
    hasPassword: false,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
];

describe('explorer-tree-model: deep hydration, connection grouping, keyboard nav, and locate-tab', () => {
  it('plans deep startup hydration for expanded connections, databases, schemas, triggers, and tables while skipping disconnected connections', () => {
    const plan = planHydrationTargets({
      connections,
      expanded: {
        'conn:c-prod': true,
        'dbnode:c-prod::asset_db': true,
        'schnode:c-prod::asset_db::dbo': true,
        'catnode:c-prod::asset_db::dbo::trigger': true,
        'objnode:c-prod::asset_db::dbo::assets': true,
        'conn:c-mysql': true,
        'dbnode:c-mysql::shop': true,
        'conn:c-disc': true,
        'dbnode:c-disc::analytics': true,
      },
      disconnectedIds: { 'c-disc': true },
    });

    expect(plan.connectionIds).toEqual(['c-prod', 'c-mysql']);
    expect(plan.databases).toEqual([
      { connId: 'c-prod', database: 'asset_db' },
      { connId: 'c-mysql', database: 'shop' },
    ]);
    expect(plan.schemas).toEqual([
      { connId: 'c-prod', database: 'asset_db', schema: 'dbo', includeTriggers: true },
      { connId: 'c-mysql', database: 'shop', schema: 'shop', includeTriggers: false },
    ]);
    expect(plan.tables).toEqual([
      { connId: 'c-prod', database: 'asset_db', schema: 'dbo', table: 'assets' },
    ]);
  });

  it('groups connections alphabetically by groupName and keeps ungrouped connections separate', () => {
    const grouped = groupConnectionsByFolder(connections);
    expect(grouped.groups).toHaveLength(1);
    expect(grouped.groups[0].name).toBe('Production');
    expect(grouped.groups[0].connections.map((c) => c.id)).toEqual(['c-disc', 'c-prod']);
    expect(grouped.ungrouped.map((c) => c.id)).toEqual(['c-mysql']);
  });

  it('computes deterministic keyboard tree actions for arrows, Enter, F2, Delete, and empty trees', () => {
    expect(
      computeKeyboardTreeAction({ key: 'ArrowDown', nodes: [], selectedKey: null })
    ).toEqual({ type: 'none' });

    const nodes = [
      { key: 'conn:c1', parentKey: null, expandable: true, expanded: true },
      { key: 'dbnode:c1::db1', parentKey: 'conn:c1', expandable: true, expanded: false },
      { key: 'objnode:c1::db1::dbo::users', parentKey: 'dbnode:c1::db1', expandable: true, expanded: false },
    ];

    expect(
      computeKeyboardTreeAction({ key: 'ArrowDown', nodes, selectedKey: 'conn:c1' })
    ).toEqual({ type: 'select', targetKey: 'dbnode:c1::db1' });

    // Right arrow on closed expandable node expands it
    expect(
      computeKeyboardTreeAction({ key: 'ArrowRight', nodes, selectedKey: 'dbnode:c1::db1' })
    ).toEqual({ type: 'expand', targetKey: 'dbnode:c1::db1' });

    // Right arrow on already-open node selects its first child
    expect(
      computeKeyboardTreeAction({ key: 'ArrowRight', nodes, selectedKey: 'conn:c1' })
    ).toEqual({ type: 'select', targetKey: 'dbnode:c1::db1' });

    // Left arrow on closed node jumps to parentKey
    expect(
      computeKeyboardTreeAction({ key: 'ArrowLeft', nodes, selectedKey: 'dbnode:c1::db1' })
    ).toEqual({ type: 'select', targetKey: 'conn:c1' });

    // Left arrow on open node collapses it
    expect(
      computeKeyboardTreeAction({ key: 'ArrowLeft', nodes, selectedKey: 'conn:c1' })
    ).toEqual({ type: 'collapse', targetKey: 'conn:c1' });

    expect(
      computeKeyboardTreeAction({
        key: 'F2',
        nodes,
        selectedKey: 'objnode:c1::db1::dbo::users',
      })
    ).toEqual({ type: 'rename', targetKey: 'objnode:c1::db1::dbo::users' });

    expect(
      computeKeyboardTreeAction({
        key: 'Delete',
        nodes,
        selectedKey: 'objnode:c1::db1::dbo::users',
      })
    ).toEqual({ type: 'delete', targetKey: 'objnode:c1::db1::dbo::users' });

    expect(
      computeKeyboardTreeAction({
        key: 'Enter',
        nodes,
        selectedKey: 'objnode:c1::db1::dbo::users',
      })
    ).toEqual({ type: 'activate', targetKey: 'objnode:c1::db1::dbo::users' });
  });

  it('computes ancestor expansion keys and targetNodeKey for Locate Active Tab across object, query, and diagnostic tabs', () => {
    const objLoc = computeLocateTabExpansion({
      tab: {
        tabType: 'object',
        connectionId: 'c-prod',
        database: 'asset_db',
        objectTarget: { schema: 'dbo', name: 'assets', kind: 'table' },
      },
      connection: connections[0],
    });

    expect(objLoc.keysToExpand).toEqual([
      'conngroup:Production',
      'conn:c-prod',
      'dbsgroup:c-prod',
      'dbnode:c-prod::asset_db',
      'schnode:c-prod::asset_db::dbo',
      'catnode:c-prod::asset_db::dbo::table',
    ]);
    expect(objLoc.targetNodeKey).toBe('objnode:c-prod::asset_db::dbo::assets');

    const mysqlQueryLoc = computeLocateTabExpansion({
      tab: {
        tabType: 'query',
        connectionId: 'c-mysql',
        database: 'shop',
      },
      connection: connections[1],
    });
    expect(mysqlQueryLoc.keysToExpand).toEqual(['conn:c-mysql', 'dbsgroup:c-mysql']);
    expect(mysqlQueryLoc.targetNodeKey).toBe('dbnode:c-mysql::shop');
  });

  it('executes 4-stage deep hydration while deferring heavy schemaBundle column dumps to active editor databases only', async () => {
    const events: string[] = [];
    const plan = planHydrationTargets({
      connections: [connections[0], connections[1]],
      expanded: {
        'conn:c-prod': true,
        'dbnode:c-prod::asset_db': true,
        'schnode:c-prod::asset_db::dbo': true,
        'catnode:c-prod::asset_db::dbo::trigger': true,
        'objnode:c-prod::asset_db::dbo::assets': true,
        'conn:c-mysql': true,
        'dbnode:c-mysql::shop': true,
      },
      disconnectedIds: {},
    });

    await executeHydrationPlan(
      plan,
      [connections[0], connections[1]],
      {
        loadDatabases: async (connId) => {
          events.push(`dbs:${connId}`);
        },
        loadSchemaBundle: async (connId, db) => {
          events.push(`bundle:${connId}:${db}`);
        },
        loadSchemas: async (connId, db) => {
          events.push(`schemas:${connId}:${db}`);
        },
        loadObjects: async (connId, db, sch) => {
          events.push(`objects:${connId}:${db}:${sch}`);
        },
        loadTriggers: async (conn, db, sch) => {
          events.push(`triggers:${conn.id}:${db}:${sch}`);
        },
        loadTableMeta: async (conn, db, sch, tbl) => {
          events.push(`tableMeta:${conn.id}:${db}:${sch}:${tbl}`);
        },
      },
      {
        // Only c-prod::asset_db has an open active query tab; c-mysql::shop must NOT dump all columns on boot
        eagerBundleKeys: new Set(['c-prod::asset_db']),
      }
    );

    expect(events).toContain('bundle:c-prod:asset_db');
    expect(events).not.toContain('bundle:c-mysql:shop');
    expect(events).toContain('schemas:c-prod:asset_db');
    expect(events).toContain('objects:c-prod:asset_db:dbo');
    expect(events).toContain('objects:c-mysql:shop:shop');
    expect(events).toContain('triggers:c-prod:asset_db:dbo');
    expect(events).toContain('tableMeta:c-prod:asset_db:dbo:assets');
  });
});
