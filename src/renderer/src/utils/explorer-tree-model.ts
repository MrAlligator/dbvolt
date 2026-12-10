import {
  getAdministerItemsForDialect,
  type DiagnosticKind,
} from '../../../shared/db-diagnostics';
import type { ConnectionProfile, SchemaObjectSummary } from '../../../shared/types';
import { dialectUsesSchemas } from '../components/explorer-tree';

export interface HydrationPlan {
  connectionIds: string[];
  databases: Array<{ connId: string; database: string }>;
  schemas: Array<{
    connId: string;
    database: string;
    schema: string;
    includeTriggers: boolean;
  }>;
  tables: Array<{
    connId: string;
    database: string;
    schema: string;
    table: string;
  }>;
}

export function planHydrationTargets(args: {
  connections: ConnectionProfile[];
  expanded: Record<string, boolean>;
  disconnectedIds: Record<string, boolean>;
}): HydrationPlan {
  const connMap = new Map<string, ConnectionProfile>();
  for (const c of args.connections) {
    connMap.set(c.id, c);
  }

  const connectionIds: string[] = [];
  const activeConnSet = new Set<string>();

  for (const conn of args.connections) {
    if (args.disconnectedIds[conn.id]) continue;
    if (args.expanded[`conn:${conn.id}`]) {
      connectionIds.push(conn.id);
      activeConnSet.add(conn.id);
    }
  }

  const databases: HydrationPlan['databases'] = [];
  const openDbSet = new Set<string>();

  for (const [key, isOpen] of Object.entries(args.expanded)) {
    if (!isOpen || !key.startsWith('dbnode:')) continue;
    const rest = key.slice('dbnode:'.length);
    const sep = rest.indexOf('::');
    if (sep <= 0) continue;
    const connId = rest.slice(0, sep);
    const database = rest.slice(sep + 2);
    if (!activeConnSet.has(connId) || !database) continue;
    databases.push({ connId, database });
    openDbSet.add(`${connId}::${database}`);
  }

  const schemas: HydrationPlan['schemas'] = [];
  const seenSchemas = new Set<string>();
  const expandedKeys = Object.entries(args.expanded);

  for (const { connId, database } of databases) {
    const conn = connMap.get(connId);
    if (!conn) continue;
    if (!dialectUsesSchemas(conn.dialect)) {
      const implicitSchema = conn.dialect === 'sqlite' ? 'main' : database;
      const schKey = `${connId}::${database}::${implicitSchema}`;
      if (!seenSchemas.has(schKey)) {
        seenSchemas.add(schKey);
        schemas.push({
          connId,
          database,
          schema: implicitSchema,
          includeTriggers: Boolean(args.expanded[`catnode:${schKey}::trigger`]),
        });
      }
      continue;
    }

    const prefix = `schnode:${connId}::${database}::`;
    for (const [key, isOpen] of expandedKeys) {
      if (!isOpen || !key.startsWith(prefix)) continue;
      const schema = key.slice(prefix.length);
      if (!schema) continue;
      const schKey = `${connId}::${database}::${schema}`;
      if (!seenSchemas.has(schKey)) {
        seenSchemas.add(schKey);
        schemas.push({
          connId,
          database,
          schema,
          includeTriggers: Boolean(args.expanded[`catnode:${schKey}::trigger`]),
        });
      }
    }
  }

  const tables: HydrationPlan['tables'] = [];
  for (const [key, isOpen] of Object.entries(args.expanded)) {
    if (!isOpen || !key.startsWith('objnode:')) continue;
    const rest = key.slice('objnode:'.length);
    const parts = rest.split('::');
    if (parts.length < 4) continue;
    const [connId, database, schema, ...tableParts] = parts;
    const table = tableParts.join('::');
    if (!openDbSet.has(`${connId}::${database}`)) continue;
    tables.push({ connId, database, schema, table });
  }

  return {
    connectionIds,
    databases,
    schemas,
    tables,
  };
}

export async function executeHydrationPlan(
  plan: HydrationPlan,
  connections: ConnectionProfile[],
  callbacks: {
    loadDatabases: (connId: string) => Promise<unknown>;
    loadSchemaBundle: (connId: string, database: string) => Promise<unknown>;
    loadSchemas: (connId: string, database: string) => Promise<unknown>;
    loadObjects: (connId: string, database: string, schema: string) => Promise<unknown>;
    loadTriggers: (
      conn: ConnectionProfile,
      database: string,
      schema: string
    ) => Promise<unknown>;
    loadTableMeta: (
      conn: ConnectionProfile,
      database: string,
      schema: string,
      table: string
    ) => Promise<unknown>;
  },
  options?: {
    eagerBundleKeys?: Set<string>;
  }
): Promise<void> {
  const connById = new Map(connections.map((c) => [c.id, c]));
  const eagerBundles = options?.eagerBundleKeys;

  await Promise.all(plan.connectionIds.map((connId) => callbacks.loadDatabases(connId)));

  await Promise.all(
    plan.databases.map(async ({ connId, database }) => {
      const conn = connById.get(connId);
      if (!conn) return;
      if (eagerBundles?.has(`${connId}::${database}`)) {
        void callbacks.loadSchemaBundle(connId, database);
      }
      if (dialectUsesSchemas(conn.dialect)) {
        await callbacks.loadSchemas(connId, database);
      }
    })
  );

  await Promise.all(
    plan.schemas.map(async ({ connId, database, schema, includeTriggers }) => {
      const conn = connById.get(connId);
      if (!conn) return;
      await callbacks.loadObjects(connId, database, schema);
      if (includeTriggers) {
        await callbacks.loadTriggers(conn, database, schema);
      }
    })
  );

  await Promise.all(
    plan.tables.map(async ({ connId, database, schema, table }) => {
      const conn = connById.get(connId);
      if (!conn) return;
      await callbacks.loadTableMeta(conn, database, schema, table);
    })
  );
}

export function groupConnectionsByFolder(connections: ConnectionProfile[]): {
  groups: Array<{ name: string; connections: ConnectionProfile[] }>;
  ungrouped: ConnectionProfile[];
} {
  const byGroup = new Map<string, ConnectionProfile[]>();
  const ungrouped: ConnectionProfile[] = [];

  for (const conn of connections) {
    const grp = conn.groupName?.trim();
    if (grp) {
      let arr = byGroup.get(grp);
      if (!arr) {
        arr = [];
        byGroup.set(grp, arr);
      }
      arr.push(conn);
    } else {
      ungrouped.push(conn);
    }
  }

  const sortConns = (list: ConnectionProfile[]): ConnectionProfile[] =>
    [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  const groups = [...byGroup.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
    .map(([name, list]) => ({
      name,
      connections: sortConns(list),
    }));

  return {
    groups,
    ungrouped: sortConns(ungrouped),
  };
}

export interface KeyboardTreeNodeDescriptor {
  key: string;
  parentKey: string | null;
  expandable: boolean;
  expanded: boolean;
}

export type KeyboardTreeAction =
  | { type: 'none' }
  | {
      type: 'select' | 'expand' | 'collapse' | 'activate' | 'rename' | 'delete';
      targetKey: string;
    };

export function computeKeyboardTreeAction(args: {
  key: string;
  nodes: KeyboardTreeNodeDescriptor[];
  selectedKey: string | null;
}): KeyboardTreeAction {
  const { key, nodes, selectedKey } = args;
  if (nodes.length === 0) {
    return { type: 'none' };
  }

  const idx = selectedKey ? nodes.findIndex((n) => n.key === selectedKey) : -1;

  if (key === 'ArrowDown') {
    if (idx < 0) return { type: 'select', targetKey: nodes[0].key };
    const nextIdx = Math.min(nodes.length - 1, idx + 1);
    return { type: 'select', targetKey: nodes[nextIdx].key };
  }

  if (key === 'ArrowUp') {
    if (idx < 0) return { type: 'select', targetKey: nodes[0].key };
    const prevIdx = Math.max(0, idx - 1);
    return { type: 'select', targetKey: nodes[prevIdx].key };
  }

  if (idx < 0) {
    return { type: 'none' };
  }

  const current = nodes[idx];

  if (key === 'ArrowRight') {
    if (current.expandable && !current.expanded) {
      return { type: 'expand', targetKey: current.key };
    }
    if (current.expandable && current.expanded) {
      const next = nodes[idx + 1];
      if (next && next.parentKey === current.key) {
        return { type: 'select', targetKey: next.key };
      }
    }
    return { type: 'none' };
  }

  if (key === 'ArrowLeft') {
    if (current.expandable && current.expanded) {
      return { type: 'collapse', targetKey: current.key };
    }
    if (current.parentKey) {
      return { type: 'select', targetKey: current.parentKey };
    }
    return { type: 'none' };
  }

  if (key === 'Enter') {
    return { type: 'activate', targetKey: current.key };
  }

  if (key === 'F2') {
    return { type: 'rename', targetKey: current.key };
  }

  if (key === 'Delete') {
    return { type: 'delete', targetKey: current.key };
  }

  return { type: 'none' };
}

export function computeLocateTabExpansion(args: {
  tab: {
    tabType?: 'query' | 'object' | 'diagnostic';
    connectionId: string | null;
    database: string | null;
    objectTarget?: {
      schema: string;
      name: string;
      kind: SchemaObjectSummary['kind'];
    };
    diagnosticKind?: DiagnosticKind;
  };
  connection: ConnectionProfile;
}): { keysToExpand: string[]; targetNodeKey: string } {
  const { tab, connection } = args;
  const keysToExpand: string[] = [];

  if (connection.groupName?.trim()) {
    keysToExpand.push(`conngroup:${connection.groupName.trim()}`);
  }

  const connKey = `conn:${connection.id}`;
  keysToExpand.push(connKey);

  if (tab.tabType === 'diagnostic' && tab.diagnosticKind && tab.diagnosticKind !== 'databaseOverview') {
    const isAdmin = getAdministerItemsForDialect(connection.dialect).includes(tab.diagnosticKind);
    const grpKey = isAdmin ? `admingroup:${connection.id}` : `sysgroup:${connection.id}`;
    keysToExpand.push(grpKey);
    return {
      keysToExpand,
      targetNodeKey: `diag:${connection.id}::${tab.diagnosticKind}`,
    };
  }

  const db =
    tab.database ||
    connection.database ||
    (connection.dialect === 'sqlite' ? 'main' : '');

  if (!db) {
    return { keysToExpand, targetNodeKey: connKey };
  }

  keysToExpand.push(`dbsgroup:${connection.id}`);
  const dbCacheKey = `${connection.id}::${db}`;
  const dbNodeKey = `dbnode:${dbCacheKey}`;

  if (tab.tabType === 'object' && tab.objectTarget) {
    keysToExpand.push(dbNodeKey);
    const usesSchemas = dialectUsesSchemas(connection.dialect);
    const sch = usesSchemas
      ? tab.objectTarget.schema || (connection.dialect === 'mssql' ? 'dbo' : 'public')
      : connection.dialect === 'sqlite'
        ? 'main'
        : db;
    const schCacheKey = `${connection.id}::${db}::${sch}`;
    if (usesSchemas) {
      keysToExpand.push(`schnode:${schCacheKey}`);
    }
    keysToExpand.push(`catnode:${schCacheKey}::${tab.objectTarget.kind}`);
    return {
      keysToExpand,
      targetNodeKey: `objnode:${schCacheKey}::${tab.objectTarget.name}`,
    };
  }

  return {
    keysToExpand,
    targetNodeKey: dbNodeKey,
  };
}
