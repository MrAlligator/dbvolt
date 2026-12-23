import { buildTransferInsertStatements } from './data-transfer';
import { qualifyObject, quoteIdent } from './sql-mutations';
import { extractSqlStatementsWithRanges } from './sql-statements';
import type { CellValue, ConnectionProfile, DbDialect, SchemaBundleObject } from './types';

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

export type NativeBackupFormat = 'plain' | 'custom';

export interface NativeBackupPlan {
  kind: 'cli' | 'sql';
  executable?: string;
  args?: string[];
  env?: Record<string, string>;
  sql?: string;
  commandPreview: string;
}

/** Engines that have a native backup plan below; the others only support the SQL dump. */
export function supportsNativeBackup(dialect: DbDialect): boolean {
  return (
    dialect === 'mssql' || dialect === 'postgres' || dialect === 'mysql' || dialect === 'sqlite'
  );
}

export function defaultNativeBackupExtension(
  dialect: DbDialect,
  format: NativeBackupFormat = 'custom'
): string {
  switch (dialect) {
    case 'mssql':
      return 'bak';
    case 'sqlite':
      return 'sqlite';
    case 'postgres':
      return format === 'custom' ? 'dump' : 'sql';
    case 'oracle':
      return 'dmp';
    case 'mongodb':
      return 'archive';
    case 'duckdb':
      return 'duckdb';
    case 'odbc':
    case 'clickhouse':
      return 'sql';
    case 'mysql':
      return 'sql';
  }
}

function escapeSqlLiteral(val: string): string {
  return val.replace(/'/g, "''");
}

/**
 * Builds a dialect-specific native backup execution plan (`pg_dump`, `mysqldump`,
 * T-SQL `BACKUP DATABASE`, or SQLite `VACUUM INTO`) without embedding secrets in CLI args.
 */
export function buildNativeBackupPlan(opts: {
  profile: ConnectionProfile;
  password?: string;
  database: string;
  outputPath: string;
  format?: NativeBackupFormat;
  compression?: boolean;
  customCliPath?: string;
}): NativeBackupPlan {
  const {
    profile,
    password = '',
    database,
    outputPath,
    format = 'custom',
    compression = true,
    customCliPath,
  } = opts;

  if (!supportsNativeBackup(profile.dialect)) {
    throw new Error(`Native backup is not available for ${profile.dialect}.`);
  }

  const trimmedOut = outputPath.trim();
  const trimmedDb = database.trim() || profile.database;

  if (profile.dialect === 'mssql') {
    const dbIdent = `[${trimmedDb.replace(/]/g, ']]')}]`;
    const diskLiteral = `N'${escapeSqlLiteral(trimmedOut)}'`;
    const nameLiteral = `N'DBVolt Full Backup - ${escapeSqlLiteral(trimmedDb)}'`;
    const withOpts = ['FORMAT', 'INIT', `NAME = ${nameLiteral}`];
    if (compression) {
      withOpts.push('COMPRESSION');
    }
    const sql = `BACKUP DATABASE ${dbIdent}\nTO DISK = ${diskLiteral}\nWITH ${withOpts.join(', ')};`;
    return {
      kind: 'sql',
      sql,
      commandPreview: sql,
    };
  }

  if (profile.dialect === 'sqlite') {
    const sql = `VACUUM INTO '${escapeSqlLiteral(trimmedOut)}';`;
    return {
      kind: 'sql',
      sql,
      commandPreview: sql,
    };
  }

  const host = (profile.host || '127.0.0.1').trim();
  const port = String(profile.port ?? (profile.dialect === 'postgres' ? 5432 : 3306));
  const user = (profile.username || '').trim();

  if (profile.dialect === 'postgres') {
    const executable = customCliPath?.trim() || 'pg_dump';
    const args: string[] = ['-h', host, '-p', port];
    if (user) args.push('-U', user);
    args.push('-F', format === 'custom' ? 'c' : 'p');
    if (compression && format === 'custom') {
      args.push('-Z', '6');
    }
    args.push('-f', trimmedOut, trimmedDb);
    return {
      kind: 'cli',
      executable,
      args,
      env: password ? { PGPASSWORD: password } : undefined,
      commandPreview: `${executable} ${args.join(' ')}`,
    };
  }

  // MySQL / MariaDB
  const executable = customCliPath?.trim() || 'mysqldump';
  const args: string[] = ['-h', host, '-P', port];
  if (user) args.push('-u', user);
  args.push('--single-transaction', '--routines', '--triggers', `--result-file=${trimmedOut}`, trimmedDb);
  return {
    kind: 'cli',
    executable,
    args,
    env: password ? { MYSQL_PWD: password } : undefined,
    commandPreview: `${executable} ${args.join(' ')}`,
  };
}
