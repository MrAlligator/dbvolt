import { buildTransferInsertStatements } from './data-transfer';
import { qualifyObject, quoteIdent } from './sql-mutations';
import { extractSqlStatementsWithRanges } from './sql-statements';
import type { CellValue, DbDialect, SchemaBundleObject } from './types';

export function buildDatabaseDumpHeader(opts: {
  database: string;
  dialect: DbDialect;
  includeSchema: boolean;
  includeData: boolean;
  generatedAt?: string;
}): string {
  const ts = opts.generatedAt || new Date().toISOString().slice(0, 19).replace('T', ' ');
  return [
    `-- ============================================================`,
    `-- DBVolt SQL Dump`,
    `-- Database : ${opts.database}`,
    `-- Engine   : ${opts.dialect.toUpperCase()}`,
    `-- Contents : ${[opts.includeSchema ? 'Schema' : null, opts.includeData ? 'Data' : null]
      .filter(Boolean)
      .join(' + ')}`,
    `-- Generated: ${ts}`,
    `-- ============================================================`,
    '',
  ].join('\n');
}

function buildCreateTableDump(obj: SchemaBundleObject, dialect: DbDialect): string {
  const qualified = qualifyObject(dialect, obj.schema, obj.name);
  const cols = obj.columns ?? [];
  if (cols.length === 0) {
    return `-- No column metadata available for ${qualified}`;
  }

  const lines = cols.map((col) => {
    const colName = quoteIdent(dialect, col.name);
    const dt = (col.dataType || 'varchar(255)').trim();
    const nullStr = col.nullable === false ? 'NOT NULL' : 'NULL';
    return `  ${colName} ${dt} ${nullStr}`;
  });

  const pkCols = cols.filter((c) => c.isPrimaryKey).map((c) => quoteIdent(dialect, c.name));
  if (pkCols.length > 0) {
    lines.push(`  PRIMARY KEY (${pkCols.join(', ')})`);
  }

  return `CREATE TABLE ${qualified} (\n${lines.join(',\n')}\n);`;
}

/** Builds a SQL dump section for a single table (optional DROP, CREATE TABLE, and batched INSERTs). */
export function buildTableDumpSql(opts: {
  dialect: DbDialect;
  obj: SchemaBundleObject;
  rows?: CellValue[][];
  includeSchema: boolean;
  includeData: boolean;
  dropIfExists?: boolean;
  batchSize?: number;
}): string {
  const { dialect, obj, rows = [], includeSchema, includeData, dropIfExists = false } = opts;
  const qualified = qualifyObject(dialect, obj.schema, obj.name);
  const parts: string[] = [`-- Table: ${obj.schema}.${obj.name}`];

  if (dropIfExists && includeSchema) {
    parts.push(`DROP TABLE IF EXISTS ${qualified};`);
  }

  if (includeSchema) {
    parts.push(buildCreateTableDump(obj, dialect));
  }

  if (includeData && rows.length > 0 && (obj.columns?.length ?? 0) > 0) {
    const inserts = buildTransferInsertStatements({
      targetDialect: dialect,
      targetSchema: obj.schema,
      targetTable: obj.name,
      targetColumns: (obj.columns ?? []).map((c) => c.name),
      rows,
      batchSize: opts.batchSize ?? 100,
    });
    parts.push(...inserts);
  }

  return parts.join('\n\n');
}

/** Splits a .sql restore script into executable statements using DBVolt's dialect-aware lexer. */
export function splitRestoreSqlBatches(sql: string, dialect: DbDialect): string[] {
  return extractSqlStatementsWithRanges(sql, dialect)
    .map((s) => s.sql.trim())
    .filter((s) => s.length > 0);
}
