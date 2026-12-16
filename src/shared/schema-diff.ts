import { qualifyObject, quoteIdent } from './sql-mutations';
import type { ColumnMeta, DatabaseSchemaBundle, DbDialect, SchemaBundleObject } from './types';

export type SchemaDiffStatus = 'create' | 'alter' | 'drop' | 'same';

export type ColumnDiffKind = 'add' | 'modify' | 'drop' | 'same';

export interface ColumnDiffEntry {
  name: string;
  kind: ColumnDiffKind;
  sourceType?: string;
  targetType?: string;
  sourceNullable?: boolean;
  targetNullable?: boolean;
  sourcePk?: boolean;
  targetPk?: boolean;
}

export interface SchemaDiffItem {
  id: string;
  schema: string;
  name: string;
  kind: 'table' | 'view';
  status: SchemaDiffStatus;
  defaultChecked: boolean;
  columnDiffs: ColumnDiffEntry[];
  sql: string;
}

export interface SchemaDiffResult {
  items: SchemaDiffItem[];
  summary: {
    create: number;
    alter: number;
    drop: number;
    same: number;
  };
}

function normalizeType(dataType?: string): string {
  return (dataType ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeNullable(nullable?: boolean): boolean {
  return nullable !== false;
}

function formatColType(col: ColumnMeta): string {
  const dt = (col.dataType || 'varchar(255)').trim();
  return dt;
}

function formatNullability(nullable?: boolean): string {
  return nullable === false ? 'NOT NULL' : 'NULL';
}

function buildCreateTableSql(
  obj: SchemaBundleObject,
  targetSchema: string,
  dialect: DbDialect
): string {
  const qualified = qualifyObject(dialect, targetSchema, obj.name);
  const cols = obj.columns ?? [];
  if (cols.length === 0) {
    return `-- No column metadata available to generate CREATE TABLE for ${qualified}`;
  }

  const lines = cols.map((col) => {
    const colName = quoteIdent(dialect, col.name);
    return `  ${colName} ${formatColType(col)} ${formatNullability(col.nullable)}`;
  });

  const pkCols = cols.filter((c) => c.isPrimaryKey).map((c) => quoteIdent(dialect, c.name));
  if (pkCols.length > 0) {
    lines.push(`  PRIMARY KEY (${pkCols.join(', ')})`);
  }

  return `CREATE TABLE ${qualified} (\n${lines.join(',\n')}\n);`;
}

function buildAlterColumnSql(
  qualifiedTable: string,
  srcCol: ColumnMeta,
  dialect: DbDialect
): string[] {
  const colIdent = quoteIdent(dialect, srcCol.name);
  const typeStr = formatColType(srcCol);
  const nullStr = formatNullability(srcCol.nullable);

  switch (dialect) {
    case 'mssql':
      return [`ALTER TABLE ${qualifiedTable} ALTER COLUMN ${colIdent} ${typeStr} ${nullStr};`];
    case 'oracle':
      return [`ALTER TABLE ${qualifiedTable} MODIFY (${colIdent} ${typeStr} ${nullStr});`];
    case 'mongodb':
    case 'duckdb':
    case 'odbc':
    case 'clickhouse':
      return [`ALTER TABLE ${qualifiedTable} ALTER COLUMN ${colIdent} TYPE ${typeStr};`];
    case 'postgres':
      return [
        `ALTER TABLE ${qualifiedTable} ALTER COLUMN ${colIdent} TYPE ${typeStr};`,
        `ALTER TABLE ${qualifiedTable} ALTER COLUMN ${colIdent} ${
          srcCol.nullable === false ? 'SET NOT NULL' : 'DROP NOT NULL'
        };`,
      ];
    case 'mysql':
      return [`ALTER TABLE ${qualifiedTable} MODIFY COLUMN ${colIdent} ${typeStr} ${nullStr};`];
    case 'sqlite':
      return [
        `-- SQLite does not support ALTER COLUMN directly; rebuild ${qualifiedTable} to modify ${colIdent} (${typeStr} ${nullStr}).`,
      ];
  }
}

function buildAddColumnSql(
  qualifiedTable: string,
  srcCol: ColumnMeta,
  dialect: DbDialect
): string {
  const colIdent = quoteIdent(dialect, srcCol.name);
  const typeStr = formatColType(srcCol);
  const nullStr = formatNullability(srcCol.nullable);
  const addKw = dialect === 'mssql' ? 'ADD' : 'ADD COLUMN';
  if (dialect === 'sqlite' && srcCol.nullable === false) {
    return `ALTER TABLE ${qualifiedTable} ADD COLUMN ${colIdent} ${typeStr}; -- Note: add DEFAULT or backfill before NOT NULL in SQLite`;
  }
  return `ALTER TABLE ${qualifiedTable} ${addKw} ${colIdent} ${typeStr} ${nullStr};`;
}

function buildDropColumnSql(
  qualifiedTable: string,
  targetCol: ColumnMeta,
  dialect: DbDialect
): string {
  const colIdent = quoteIdent(dialect, targetCol.name);
  return `ALTER TABLE ${qualifiedTable} DROP COLUMN ${colIdent};`;
}

function buildTableDiffItem(
  srcObj: SchemaBundleObject | undefined,
  tgtObj: SchemaBundleObject | undefined,
  targetDialect: DbDialect,
  defaultTargetSchema: string
): SchemaDiffItem {
  const schema = tgtObj?.schema || srcObj?.schema || defaultTargetSchema;
  const name = (srcObj ?? tgtObj)!.name;
  const id = `table:${schema.toLowerCase()}.${name.toLowerCase()}`;
  const qualified = qualifyObject(targetDialect, schema, name);

  if (srcObj && !tgtObj) {
    const columnDiffs: ColumnDiffEntry[] = (srcObj.columns ?? []).map((c) => ({
      name: c.name,
      kind: 'add',
      sourceType: c.dataType,
      sourceNullable: normalizeNullable(c.nullable),
      sourcePk: Boolean(c.isPrimaryKey),
    }));
    return {
      id,
      schema,
      name,
      kind: 'table',
      status: 'create',
      defaultChecked: true,
      columnDiffs,
      sql: buildCreateTableSql(srcObj, schema, targetDialect),
    };
  }

  if (!srcObj && tgtObj) {
    const columnDiffs: ColumnDiffEntry[] = (tgtObj.columns ?? []).map((c) => ({
      name: c.name,
      kind: 'drop',
      targetType: c.dataType,
      targetNullable: normalizeNullable(c.nullable),
      targetPk: Boolean(c.isPrimaryKey),
    }));
    return {
      id,
      schema,
      name,
      kind: 'table',
      status: 'drop',
      defaultChecked: false,
      columnDiffs,
      sql: `DROP TABLE ${qualified};`,
    };
  }

  // Both exist -> compare columns
  const srcCols = srcObj!.columns ?? [];
  const tgtCols = tgtObj!.columns ?? [];
  const tgtByName = new Map<string, ColumnMeta>();
  for (const c of tgtCols) {
    tgtByName.set(c.name.toLowerCase(), c);
  }
  const srcByName = new Map<string, ColumnMeta>();
  for (const c of srcCols) {
    srcByName.set(c.name.toLowerCase(), c);
  }

  const columnDiffs: ColumnDiffEntry[] = [];
  const statements: string[] = [];

  for (const sc of srcCols) {
    const tc = tgtByName.get(sc.name.toLowerCase());
    if (!tc) {
      columnDiffs.push({
        name: sc.name,
        kind: 'add',
        sourceType: sc.dataType,
        sourceNullable: normalizeNullable(sc.nullable),
        sourcePk: Boolean(sc.isPrimaryKey),
      });
      statements.push(buildAddColumnSql(qualified, sc, targetDialect));
      continue;
    }

    const typeChanged = normalizeType(sc.dataType) !== normalizeType(tc.dataType);
    const nullChanged = normalizeNullable(sc.nullable) !== normalizeNullable(tc.nullable);
    if (typeChanged || nullChanged) {
      columnDiffs.push({
        name: sc.name,
        kind: 'modify',
        sourceType: sc.dataType,
        targetType: tc.dataType,
        sourceNullable: normalizeNullable(sc.nullable),
        targetNullable: normalizeNullable(tc.nullable),
        sourcePk: Boolean(sc.isPrimaryKey),
        targetPk: Boolean(tc.isPrimaryKey),
      });
      statements.push(...buildAlterColumnSql(qualified, sc, targetDialect));
    } else {
      columnDiffs.push({
        name: sc.name,
        kind: 'same',
        sourceType: sc.dataType,
        targetType: tc.dataType,
        sourceNullable: normalizeNullable(sc.nullable),
        targetNullable: normalizeNullable(tc.nullable),
        sourcePk: Boolean(sc.isPrimaryKey),
        targetPk: Boolean(tc.isPrimaryKey),
      });
    }
  }

  for (const tc of tgtCols) {
    if (!srcByName.has(tc.name.toLowerCase())) {
      columnDiffs.push({
        name: tc.name,
        kind: 'drop',
        targetType: tc.dataType,
        targetNullable: normalizeNullable(tc.nullable),
        targetPk: Boolean(tc.isPrimaryKey),
      });
      statements.push(buildDropColumnSql(qualified, tc, targetDialect));
    }
  }

  const hasChanges = statements.length > 0;
  return {
    id,
    schema,
    name,
    kind: 'table',
    status: hasChanges ? 'alter' : 'same',
    defaultChecked: hasChanges,
    columnDiffs,
    sql: statements.join('\n'),
  };
}

/** Compares two database schema bundles and generates synchronization DDL for the target dialect. */
export function compareSchemas(
  source: DatabaseSchemaBundle,
  target: DatabaseSchemaBundle,
  targetDialect: DbDialect
): SchemaDiffResult {
  const srcTables = source.objects.filter((o) => o.kind === 'table');
  const tgtTables = target.objects.filter((o) => o.kind === 'table');

  const srcMap = new Map<string, SchemaBundleObject>();
  for (const obj of srcTables) {
    srcMap.set(`${obj.schema.toLowerCase()}.${obj.name.toLowerCase()}`, obj);
  }

  const tgtMap = new Map<string, SchemaBundleObject>();
  for (const obj of tgtTables) {
    tgtMap.set(`${obj.schema.toLowerCase()}.${obj.name.toLowerCase()}`, obj);
  }

  const allKeys = Array.from(new Set([...srcMap.keys(), ...tgtMap.keys()])).sort();
  const items: SchemaDiffItem[] = [];
  const summary = { create: 0, alter: 0, drop: 0, same: 0 };

  for (const key of allKeys) {
    const item = buildTableDiffItem(
      srcMap.get(key),
      tgtMap.get(key),
      targetDialect,
      target.defaultSchema || 'dbo'
    );
    items.push(item);
    summary[item.status]++;
  }

  // Sort actionable diffs first (create -> alter -> drop -> same)
  const order: Record<SchemaDiffStatus, number> = {
    create: 0,
    alter: 1,
    drop: 2,
    same: 3,
  };
  items.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));

  return { items, summary };
}

export function buildCombinedSyncScript(
  items: SchemaDiffItem[],
  selectedIds: Set<string>
): string {
  const chosen = items.filter((item) => selectedIds.has(item.id) && item.sql.trim().length > 0);
  if (chosen.length === 0) {
    return '-- No schema changes selected.';
  }
  return chosen
    .map((item) => `-- [${item.status.toUpperCase()}] ${item.schema}.${item.name}\n${item.sql}`)
    .join('\n\n');
}
