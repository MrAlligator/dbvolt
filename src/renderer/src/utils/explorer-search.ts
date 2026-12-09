import type {
  ConnectionProfile,
  DatabaseSchemaBundle,
  DbDialect,
  SchemaObjectSummary,
} from '../../../shared/types';
import { formatDragSqlIdentifier } from './explorer-actions';

export interface CatalogSearchHit {
  key: string;
  connectionId: string;
  connectionName: string;
  dialect: DbDialect;
  database: string;
  schema: string;
  objectName: string;
  objectKind: SchemaObjectSummary['kind'];
  columnName?: string;
  columnType?: string;
  dragSql: string;
}

interface ScoredHit {
  score: number;
  hit: CatalogSearchHit;
}

export function searchCatalogBundles(args: {
  query: string;
  connections: ConnectionProfile[];
  schemaBundles: Record<string, DatabaseSchemaBundle>;
  limit?: number;
}): CatalogSearchHit[] {
  const q = args.query.trim().toLowerCase();
  if (q.length < 2) {
    return [];
  }

  const limit = args.limit ?? 60;
  const connById = new Map<string, ConnectionProfile>();
  for (const c of args.connections) {
    connById.set(c.id, c);
  }

  const scored: ScoredHit[] = [];

  for (const [bundleKey, bundle] of Object.entries(args.schemaBundles)) {
    if (!bundle) continue;
    const sepIdx = bundleKey.indexOf('::');
    if (sepIdx <= 0) continue;
    const connId = bundleKey.slice(0, sepIdx);
    const dbName = bundleKey.slice(sepIdx + 2);
    const conn = connById.get(connId);
    if (!conn) continue;

    for (const obj of bundle.objects) {
      const objLower = obj.name.toLowerCase();
      const fullLower = `${obj.schema}.${obj.name}`.toLowerCase();

      if (objLower.includes(q) || fullLower.includes(q)) {
        const score =
          objLower === q
            ? 0
            : objLower.startsWith(q)
              ? 1
              : 2;

        scored.push({
          score,
          hit: {
            key: `obj:${connId}::${dbName}::${obj.schema}::${obj.kind}::${obj.name}`,
            connectionId: connId,
            connectionName: conn.name,
            dialect: conn.dialect,
            database: dbName,
            schema: obj.schema,
            objectName: obj.name,
            objectKind: obj.kind,
            dragSql: formatDragSqlIdentifier({
              dialect: conn.dialect,
              kind: 'object',
              schema: obj.schema,
              objectName: obj.name,
            }),
          },
        });
      }

      for (const col of obj.columns ?? []) {
        const colLower = col.name.toLowerCase();
        if (colLower.includes(q)) {
          const score = colLower === q ? 3 : colLower.startsWith(q) ? 4 : 5;
          scored.push({
            score,
            hit: {
              key: `col:${connId}::${dbName}::${obj.schema}::${obj.name}::${col.name}`,
              connectionId: connId,
              connectionName: conn.name,
              dialect: conn.dialect,
              database: dbName,
              schema: obj.schema,
              objectName: obj.name,
              objectKind: obj.kind,
              columnName: col.name,
              columnType: col.dataType,
              dragSql: formatDragSqlIdentifier({
                dialect: conn.dialect,
                kind: 'column',
                schema: obj.schema,
                objectName: obj.name,
                columnName: col.name,
              }),
            },
          });
        }
      }
    }
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    return a.hit.objectName.localeCompare(b.hit.objectName, undefined, { sensitivity: 'base' });
  });

  return scored.slice(0, limit).map((s) => s.hit);
}

export function listUnindexedDatabases(args: {
  connections: ConnectionProfile[];
  databasesByConn: Record<string, string[]>;
  schemaBundles: Record<string, DatabaseSchemaBundle>;
  disconnectedIds?: Record<string, boolean>;
}): Array<{ connectionId: string; database: string }> {
  const out: Array<{ connectionId: string; database: string }> = [];
  const seen = new Set<string>();

  for (const conn of args.connections) {
    if (args.disconnectedIds?.[conn.id]) continue;
    const loadedDbs = args.databasesByConn[conn.id];
    if (!loadedDbs || loadedDbs.length === 0) continue;

    for (const db of loadedDbs) {
      const key = `${conn.id}::${db}`;
      if (!seen.has(key) && !args.schemaBundles[key]) {
        seen.add(key);
        out.push({ connectionId: conn.id, database: db });
      }
    }
  }

  return out;
}
