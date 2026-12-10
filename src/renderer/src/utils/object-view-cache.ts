import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  DatabaseSchemaBundle,
} from '../../../shared/types';
import type { TableIndexInfo } from './object-data-client';

const MAX_CACHE_ENTRIES = 24;

export interface ObjectDataCacheEntry {
  columns: ColumnMeta[];
  rows: CellValue[][];
  executedSql: string;
  elapsedMs: number;
  whereInput: string;
  appliedWhere: string;
  orderByInput: string;
  appliedOrderBy: string;
  page: number;
  pageSize: number;
  totalRowCount: number | null;
  virtualKeyCols: string[];
}

export interface ObjectStructureCacheEntry {
  originalCols: ColumnMeta[];
  indexes: TableIndexInfo[];
}

export interface DiagnosticCacheEntry {
  resultSet: BatchResultSet | null;
  executedSql: string;
  elapsedMs: number;
}

class BoundedLruMap<V> {
  private readonly map = new Map<string, V>();
  constructor(private readonly maxEntries: number) {}

  get(key: string): V | null {
    if (!this.map.has(key)) return null;
    const val = this.map.get(key)!;
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  set(key: string, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, value);
  }

  deleteMatching(predicate: (key: string) => boolean): void {
    for (const k of [...this.map.keys()]) {
      if (predicate(k)) {
        this.map.delete(k);
      }
    }
  }

  clear(): void {
    this.map.clear();
  }
}

const dataCache = new BoundedLruMap<ObjectDataCacheEntry>(MAX_CACHE_ENTRIES);
const structureCache = new BoundedLruMap<ObjectStructureCacheEntry>(MAX_CACHE_ENTRIES);
const definitionCache = new BoundedLruMap<string>(MAX_CACHE_ENTRIES);
const diagnosticCache = new BoundedLruMap<DiagnosticCacheEntry>(MAX_CACHE_ENTRIES);

export function buildObjectCacheKey(
  connectionId: string,
  database: string,
  schema: string,
  name: string
): string {
  return `${connectionId}::${database}::${schema}::${name}`;
}

export function getCachedObjectData(objectKey: string): ObjectDataCacheEntry | null {
  return dataCache.get(objectKey);
}

export function setCachedObjectData(objectKey: string, entry: ObjectDataCacheEntry): void {
  dataCache.set(objectKey, entry);
}

export function getCachedObjectStructure(objectKey: string): ObjectStructureCacheEntry | null {
  return structureCache.get(objectKey);
}

export function setCachedObjectStructure(
  objectKey: string,
  entry: ObjectStructureCacheEntry
): void {
  structureCache.set(objectKey, entry);
}

export function getCachedObjectDefinition(objectKey: string, readOnly: boolean): string | null {
  return definitionCache.get(`${objectKey}::${readOnly ? 'ro' : 'rw'}`);
}

export function setCachedObjectDefinition(
  objectKey: string,
  readOnly: boolean,
  ddl: string
): void {
  definitionCache.set(`${objectKey}::${readOnly ? 'ro' : 'rw'}`, ddl);
}

export function getCachedDiagnosticView(diagKey: string): DiagnosticCacheEntry | null {
  return diagnosticCache.get(diagKey);
}

export function setCachedDiagnosticView(diagKey: string, entry: DiagnosticCacheEntry): void {
  diagnosticCache.set(diagKey, entry);
}

export function invalidateObjectViewCache(
  connectionId: string,
  database?: string,
  schema?: string,
  name?: string
): void {
  const prefix =
    database !== undefined && schema !== undefined && name !== undefined
      ? `${connectionId}::${database}::${schema}::${name}`
      : database !== undefined
        ? `${connectionId}::${database}::`
        : `${connectionId}::`;

  const matches = (k: string): boolean => k === prefix || k.startsWith(`${prefix}::`) || k.startsWith(prefix);
  dataCache.deleteMatching(matches);
  structureCache.deleteMatching(matches);
  definitionCache.deleteMatching(matches);
  if (schema === undefined && name === undefined) {
    diagnosticCache.deleteMatching(matches);
  }
}

export function clearAllObjectViewCaches(): void {
  dataCache.clear();
  structureCache.clear();
  definitionCache.clear();
  diagnosticCache.clear();
}

export function resolveSeedColumnsFromCatalog(args: {
  connectionId: string;
  database: string;
  schema: string;
  name: string;
  columnsByTable: Record<string, ColumnMeta[]>;
  schemaBundles: Record<string, DatabaseSchemaBundle>;
}): ColumnMeta[] {
  const exactColKey = `${args.connectionId}::${args.database}::${args.schema}::${args.name}`;
  const fromColumnsMap = args.columnsByTable[exactColKey];
  if (fromColumnsMap && fromColumnsMap.length > 0) {
    return fromColumnsMap;
  }

  const bundleKey = `${args.connectionId}::${args.database}`;
  const bundle =
    args.schemaBundles[bundleKey] ??
    Object.entries(args.schemaBundles).find(
      ([k]) => k.toLowerCase() === bundleKey.toLowerCase()
    )?.[1];

  if (!bundle) return [];

  const targetNameLower = args.name.toLowerCase();
  const targetSchemaLower = args.schema.toLowerCase();
  const matched = bundle.objects.find(
    (obj) =>
      obj.name.toLowerCase() === targetNameLower &&
      (!obj.schema || !targetSchemaLower || obj.schema.toLowerCase() === targetSchemaLower)
  );

  if (!matched || matched.columns.length === 0) return [];
  return matched.columns.map((c) => ({
    name: c.name,
    dataType: c.dataType,
    isPrimaryKey: c.isPrimaryKey,
  }));
}
