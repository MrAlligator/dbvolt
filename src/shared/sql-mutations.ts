import { assertNoIncompleteBinary, formatBinaryLiteral, readBinaryCell } from './binary-cell';
import type { CellValue, ColumnMeta, DbDialect, SchemaObjectSummary } from './types';

export interface StructureColumnDraft {
  id: string;
  isNew: boolean;
  markedForDrop?: boolean;
  originalName?: string;
  name: string;
  dataType: string;
  nullable: boolean;
  defaultValue: string;
  comment?: string;
  isPrimaryKey: boolean;
  isAutoIncrement?: boolean;
  defaultConstraintName?: string;
}

const LENGTH_CAPABLE_TYPES: Record<DbDialect, Set<string>> = {
  mssql: new Set([
    'varchar',
    'nvarchar',
    'char',
    'nchar',
    'binary',
    'varbinary',
    'decimal',
    'numeric',
    'float',
    'datetime2',
    'datetimeoffset',
    'time',
  ]),
  postgres: new Set([
    'varchar',
    'character varying',
    'char',
    'character',
    'decimal',
    'numeric',
    'bit',
    'bit varying',
    'varbit',
    'time',
    'timetz',
    'timestamp',
    'timestamptz',
  ]),
  mysql: new Set([
    'varchar',
    'char',
    'binary',
    'varbinary',
    'decimal',
    'numeric',
    'float',
    'double',
    'bit',
    'tinyint',
    'smallint',
    'mediumint',
    'int',
    'bigint',
    'datetime',
    'timestamp',
    'time',
  ]),
  sqlite: new Set(['varchar', 'nvarchar', 'char', 'numeric', 'decimal']),
  oracle: new Set(['varchar2', 'nvarchar2', 'char', 'nchar', 'number', 'raw', 'float', 'timestamp']),
  mongodb: new Set(),
  duckdb: new Set(['varchar', 'decimal', 'numeric']),
  odbc: new Set(['varchar', 'nvarchar', 'char', 'decimal', 'numeric']),
  clickhouse: new Set(['String', 'FixedString', 'Decimal']),
};

export function parseColumnDataType(rawType: string): { baseType: string; length: string } {
  const trimmed = rawType.trim();
  const match = /^([A-Za-z][A-Za-z0-9_ ]*?)\s*\(\s*([^)]+?)\s*\)\s*$/.exec(trimmed);
  if (match) {
    return {
      baseType: match[1].trim(),
      length: match[2].trim(),
    };
  }
  return {
    baseType: trimmed,
    length: '',
  };
}

export function typeSupportsLength(dialect: DbDialect, baseType: string): boolean {
  return LENGTH_CAPABLE_TYPES[dialect].has(baseType.trim().toLowerCase());
}

export function defaultLengthForBaseType(dialect: DbDialect, baseType: string): string {
  const lower = baseType.trim().toLowerCase();
  if (!typeSupportsLength(dialect, lower)) return '';
  if (lower === 'decimal' || lower === 'numeric') return '18, 2';
  if (
    lower === 'varchar' ||
    lower === 'nvarchar' ||
    lower === 'character varying'
  ) {
    return '50';
  }
  if (lower === 'char' || lower === 'nchar' || lower === 'character') return '10';
  if (lower === 'tinyint' && dialect === 'mysql') return '1';
  return '';
}

export function composeColumnDataType(
  dialect: DbDialect,
  baseType: string,
  length: string
): string {
  const cleanBase = baseType.trim();
  if (!cleanBase) return '';
  if (cleanBase.includes('(')) return cleanBase;
  const cleanLen = length.trim();
  if (!cleanLen || !typeSupportsLength(dialect, cleanBase)) {
    return cleanBase;
  }
  return `${cleanBase}(${cleanLen})`;
}

function buildMssqlColumnCommentStatement(
  schema: string,
  table: string,
  column: string,
  commentText: string
): string {
  const schLit = (schema || 'dbo').replace(/'/g, "''");
  const tblLit = table.replace(/'/g, "''");
  const colLit = column.replace(/'/g, "''");
  const objPath = `${quoteIdent('mssql', schema || 'dbo')}.${quoteIdent('mssql', table)}`.replace(
    /'/g,
    "''"
  );
  if (!commentText) {
    return `IF EXISTS (SELECT 1 FROM sys.extended_properties WHERE major_id = OBJECT_ID(N'${objPath}') AND minor_id = COLUMNPROPERTY(OBJECT_ID(N'${objPath}'), N'${colLit}', 'ColumnId') AND name = N'MS_Description') EXEC sp_dropextendedproperty @name = N'MS_Description', @level0type = N'SCHEMA', @level0name = N'${schLit}', @level1type = N'TABLE', @level1name = N'${tblLit}', @level2type = N'COLUMN', @level2name = N'${colLit}';`;
  }
  const valLit = commentText.replace(/'/g, "''");
  return `IF EXISTS (SELECT 1 FROM sys.extended_properties WHERE major_id = OBJECT_ID(N'${objPath}') AND minor_id = COLUMNPROPERTY(OBJECT_ID(N'${objPath}'), N'${colLit}', 'ColumnId') AND name = N'MS_Description') EXEC sp_updateextendedproperty @name = N'MS_Description', @value = N'${valLit}', @level0type = N'SCHEMA', @level0name = N'${schLit}', @level1type = N'TABLE', @level1name = N'${tblLit}', @level2type = N'COLUMN', @level2name = N'${colLit}'; ELSE EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'${valLit}', @level0type = N'SCHEMA', @level0name = N'${schLit}', @level1type = N'TABLE', @level1name = N'${tblLit}', @level2type = N'COLUMN', @level2name = N'${colLit}';`;
}

export function quoteIdent(dialect: DbDialect, identifier: string): string {
  switch (dialect) {
    case 'mssql':
      return `[${identifier.replace(/\]/g, ']]')}]`;
    case 'mysql':
      return `\`${identifier.replace(/`/g, '``')}\``;
    case 'postgres':
    case 'sqlite':
    case 'oracle':
    case 'mongodb':
    case 'duckdb':
    case 'odbc':
    case 'clickhouse':
      return `"${identifier.replace(/"/g, '""')}"`;
  }
}

export function qualifyObject(dialect: DbDialect, schema: string, name: string): string {
  if (dialect === 'sqlite' && (!schema || schema === 'main')) {
    return quoteIdent(dialect, name);
  }
  if (!schema) {
    return quoteIdent(dialect, name);
  }
  return `${quoteIdent(dialect, schema)}.${quoteIdent(dialect, name)}`;
}

export function buildLimitClause(dialect: DbDialect, limit: number): string {
  return dialect === 'oracle' ? `FETCH FIRST ${limit} ROWS ONLY` : `LIMIT ${limit}`;
}

/** Ready-to-run query for a table's rows, or its first `limit` rows, in the engine's own syntax. */
export function buildSelectRowsQuery(
  dialect: DbDialect,
  schema: string,
  name: string,
  limit?: number,
  columnList = '*'
): string {
  if (dialect === 'mongodb') return `db.${name}.find({})`;
  const qualified = qualifyObject(dialect, schema, name);
  if (limit === undefined) return `SELECT ${columnList} FROM ${qualified};`;
  if (dialect === 'mssql') return `SELECT TOP (${limit}) ${columnList} FROM ${qualified};`;
  return `SELECT ${columnList} FROM ${qualified} ${buildLimitClause(dialect, limit)};`;
}

function stripLeadingKeyword(clause: string, kw: 'WHERE' | 'ORDER BY'): string {
  const trimmed = clause.trim().replace(/;+\s*$/, '');
  if (!trimmed) return '';
  const re = kw === 'WHERE' ? /^WHERE\s+/i : /^ORDER\s+BY\s+/i;
  return trimmed.replace(re, '').trim();
}

export function buildObjectDataQuery(args: {
  dialect: DbDialect;
  schema: string;
  table: string;
  page: number;
  pageSize: number;
  whereClause?: string;
  orderByClause?: string;
}): string {
  const { dialect, schema, table } = args;
  const page = Math.max(1, Math.floor(args.page || 1));
  const pageSize = Math.max(1, Math.floor(args.pageSize || 100));
  const offset = (page - 1) * pageSize;
  const qualified = qualifyObject(dialect, schema, table);
  const whereClean = stripLeadingKeyword(args.whereClause ?? '', 'WHERE');
  const orderClean = stripLeadingKeyword(args.orderByClause ?? '', 'ORDER BY');

  const wherePart = whereClean ? ` WHERE ${whereClean}` : '';

  if (dialect === 'mssql') {
    if (page === 1 && !orderClean) {
      return `SELECT TOP (${pageSize}) * FROM ${qualified}${wherePart};`;
    }
    const effectiveOrder = orderClean || '(SELECT NULL)';
    return `SELECT * FROM ${qualified}${wherePart} ORDER BY ${effectiveOrder} OFFSET ${offset} ROWS FETCH NEXT ${pageSize} ROWS ONLY;`;
  }

  const orderPart = orderClean ? ` ORDER BY ${orderClean}` : '';
  if (dialect === 'oracle') {
    return `SELECT * FROM ${qualified}${wherePart}${orderPart} OFFSET ${offset} ROWS FETCH NEXT ${pageSize} ROWS ONLY;`;
  }
  const offsetPart = offset > 0 ? ` OFFSET ${offset}` : '';
  return `SELECT * FROM ${qualified}${wherePart}${orderPart} LIMIT ${pageSize}${offsetPart};`;
}

export function buildObjectCountQuery(args: {
  dialect: DbDialect;
  schema: string;
  table: string;
  whereClause?: string;
}): string {
  const qualified = qualifyObject(args.dialect, args.schema, args.table);
  const whereClean = stripLeadingKeyword(args.whereClause ?? '', 'WHERE');
  const wherePart = whereClean ? ` WHERE ${whereClean}` : '';
  return `SELECT COUNT(*) AS total_rows FROM ${qualified}${wherePart};`;
}

export function formatSqlLiteral(
  dialect: DbDialect,
  value: CellValue,
  dataType?: string
): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  if (typeof value === 'boolean') {
    if (dialect === 'mssql' || dialect === 'sqlite') {
      return value ? '1' : '0';
    }
    return value ? 'TRUE' : 'FALSE';
  }
  if (typeof value === 'number') {
    if (Number.isFinite(value)) {
      return String(value);
    }
    return `'${String(value)}'`;
  }

  const binary = readBinaryCell(value);
  if (binary === 'incomplete') {
    return 'NULL /* binary data not loaded */';
  }
  if (binary) {
    return formatBinaryLiteral(dialect, binary.hex);
  }

  const str = String(value);
  if (dialect === 'mysql' || dialect === 'clickhouse') {
    const escaped = str.replace(/\\/g, '\\\\').replace(/'/g, "''");
    return `'${escaped}'`;
  }

  const escaped = str.replace(/'/g, "''");
  if (dialect === 'mssql') {
    const isUnicodeCol = Boolean(dataType && /^(nvarchar|nchar|ntext)\b/i.test(dataType.trim()));
    // eslint-disable-next-line no-control-regex
    const hasNonAscii = /[^\x00-\x7F]/.test(str);
    if (isUnicodeCol || hasNonAscii) {
      return `N'${escaped}'`;
    }
  }
  return `'${escaped}'`;
}

function findCaseInsensitiveKey(
  record: Record<string, unknown>,
  targetCol: string
): string | undefined {
  if (Object.prototype.hasOwnProperty.call(record, targetCol)) {
    return targetCol;
  }
  const lower = targetCol.toLowerCase();
  return Object.keys(record).find((k) => k.toLowerCase() === lower);
}

function buildKeyWhereClause(
  dialect: DbDialect,
  keyCols: string[],
  keyValues: Record<string, CellValue>,
  colTypeMap: Map<string, string>
): string {
  const parts: string[] = [];
  for (const col of keyCols) {
    const actualKey = findCaseInsensitiveKey(keyValues, col);
    const val = actualKey !== undefined ? keyValues[actualKey] : null;
    const qCol = quoteIdent(dialect, col);
    if (val === null || val === undefined) {
      parts.push(`${qCol} IS NULL`);
    } else {
      parts.push(`${qCol} = ${formatSqlLiteral(dialect, val, colTypeMap.get(col.toLowerCase()))}`);
    }
  }
  return parts.join(' AND ');
}

export function buildDataMutationStatements(args: {
  dialect: DbDialect;
  database?: string;
  schema: string;
  table: string;
  columns: ColumnMeta[];
  virtualKeyColumns?: string[];
  inserts: Array<{ valuesByCol: Record<string, CellValue | undefined> }>;
  updates: Array<{
    keyValues: Record<string, CellValue>;
    changesByCol: Record<string, CellValue>;
  }>;
  deletes: Array<{ keyValues: Record<string, CellValue> }>;
}): string[] {
  const { dialect, database, schema, table, columns, inserts, updates, deletes } = args;
  const baseQualified = qualifyObject(
    dialect,
    dialect === 'mysql' && database ? database : schema,
    table
  );
  const qualified =
    dialect === 'mssql' && database
      ? `${quoteIdent('mssql', database)}.${baseQualified}`
      : baseQualified;
  const pkCols = columns.filter((c) => c.isPrimaryKey).map((c) => c.name);
  const keyCols =
    pkCols.length > 0
      ? pkCols
      : (args.virtualKeyColumns ?? []).filter((name) =>
          columns.some((c) => c.name === name)
        );

  if ((updates.length > 0 || deletes.length > 0) && keyCols.length === 0) {
    throw new Error(
      'Cannot generate UPDATE or DELETE without a Primary Key or selected Virtual Key columns.'
    );
  }

  const colTypeMap = new Map<string, string>();
  const canonicalColNameMap = new Map<string, string>();
  for (const col of columns) {
    colTypeMap.set(col.name.toLowerCase(), col.dataType);
    canonicalColNameMap.set(col.name.toLowerCase(), col.name);
  }

  for (const rec of [
    ...deletes.map((d) => d.keyValues),
    ...updates.flatMap((u) => [u.keyValues, u.changesByCol]),
    ...inserts.map((i) => i.valuesByCol),
  ]) {
    for (const [col, val] of Object.entries(rec)) assertNoIncompleteBinary(val, col);
  }

  const statements: string[] = [];

  for (const del of deletes) {
    const whereSql = buildKeyWhereClause(dialect, keyCols, del.keyValues, colTypeMap);
    statements.push(
      dialect === 'clickhouse'
        ? `ALTER TABLE ${qualified} DELETE WHERE ${whereSql};`
        : `DELETE FROM ${qualified} WHERE ${whereSql};`
    );
  }

  for (const upd of updates) {
    const entries = Object.entries(upd.changesByCol);
    if (entries.length === 0) continue;
    const setSql = entries
      .map(([rawColName, val]) => {
        const canonicalName = canonicalColNameMap.get(rawColName.toLowerCase()) ?? rawColName;
        return `${quoteIdent(dialect, canonicalName)} = ${formatSqlLiteral(
          dialect,
          val,
          colTypeMap.get(rawColName.toLowerCase())
        )}`;
      })
      .join(', ');
    const whereSql = buildKeyWhereClause(dialect, keyCols, upd.keyValues, colTypeMap);
    statements.push(
      dialect === 'clickhouse'
        ? `ALTER TABLE ${qualified} UPDATE ${setSql} WHERE ${whereSql};`
        : `UPDATE ${qualified} SET ${setSql} WHERE ${whereSql};`
    );
  }

  for (const ins of inserts) {
    const definedCols = columns.filter((col) => {
      if (col.isComputed) return false;
      const actualKey = findCaseInsensitiveKey(ins.valuesByCol, col.name);
      return actualKey !== undefined && ins.valuesByCol[actualKey] !== undefined;
    });

    if (definedCols.length === 0) {
      if (dialect === 'mysql') {
        statements.push(`INSERT INTO ${qualified} () VALUES ();`);
      } else if (dialect === 'clickhouse' && columns.length > 0) {
        statements.push(
          `INSERT INTO ${qualified} (${quoteIdent(dialect, columns[0].name)}) VALUES (DEFAULT);`
        );
      } else {
        statements.push(`INSERT INTO ${qualified} DEFAULT VALUES;`);
      }
      continue;
    }

    const colNamesSql = definedCols.map((c) => quoteIdent(dialect, c.name)).join(', ');
    const valsSql = definedCols
      .map((c) => {
        const actualKey = findCaseInsensitiveKey(ins.valuesByCol, c.name);
        const rawVal = actualKey !== undefined ? ins.valuesByCol[actualKey] : null;
        return formatSqlLiteral(dialect, rawVal ?? null, c.dataType);
      })
      .join(', ');
    statements.push(`INSERT INTO ${qualified} (${colNamesSql}) VALUES (${valsSql});`);
  }

  return statements;
}

function normalizeDefaultComparison(val: string | null | undefined): string {
  return (val ?? '').trim();
}

function stripOuterParensForMssqlAdd(expr: string): string {
  const trimmed = expr.trim();
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    return trimmed;
  }
  return `(${trimmed})`;
}

export function buildStructureMutationStatements(args: {
  dialect: DbDialect;
  schema: string;
  table: string;
  originalColumns: ColumnMeta[];
  draftColumns: StructureColumnDraft[];
}): string[] {
  const { dialect, schema, table, originalColumns, draftColumns } = args;
  const qualified = qualifyObject(dialect, schema, table);
  const origByName = new Map<string, ColumnMeta>();
  for (const col of originalColumns) {
    origByName.set(col.name, col);
  }

  const dropped = draftColumns.filter((d) => !d.isNew && d.markedForDrop);
  const existingActive = draftColumns.filter((d) => !d.isNew && !d.markedForDrop);
  const added = draftColumns.filter((d) => d.isNew && !d.markedForDrop && d.name.trim().length > 0);

  if (dialect === 'mysql') {
    const clauses: string[] = [];

    for (const col of dropped) {
      const targetName = col.originalName || col.name;
      clauses.push(`DROP COLUMN ${quoteIdent('mysql', targetName)}`);
    }

    for (const col of existingActive) {
      const origName = col.originalName || col.name;
      const orig = origByName.get(origName);
      if (!orig) continue;

      const nextName = col.name.trim();
      const nextType = col.dataType.trim();
      const origNullable = orig.nullable !== false;
      const origDefault = normalizeDefaultComparison(orig.defaultValue);
      const nextDefault = normalizeDefaultComparison(col.defaultValue);
      const origComment = (orig.comment ?? '').trim();
      const nextComment = (col.comment ?? '').trim();
      const origAutoInc = Boolean(orig.isAutoIncrement);
      const nextAutoInc = Boolean(col.isAutoIncrement);

      const renamed = nextName !== origName;
      const typeChanged = nextType.toLowerCase() !== orig.dataType.trim().toLowerCase();
      const nullChanged = col.nullable !== origNullable;
      const defaultChanged = nextDefault !== origDefault;
      const commentChanged = nextComment !== origComment;
      const autoIncChanged = nextAutoInc !== origAutoInc;

      if (
        !renamed &&
        !typeChanged &&
        !nullChanged &&
        !defaultChanged &&
        !commentChanged &&
        !autoIncChanged
      ) {
        continue;
      }

      const nullSql = col.nullable ? 'NULL' : 'NOT NULL';
      const defaultSql = nextDefault ? ` DEFAULT ${nextDefault}` : '';
      const autoIncSql = nextAutoInc ? ' AUTO_INCREMENT' : '';
      const commentSql =
        nextComment || commentChanged
          ? ` COMMENT ${formatSqlLiteral('mysql', nextComment)}`
          : '';

      if (renamed) {
        clauses.push(
          `CHANGE COLUMN ${quoteIdent('mysql', origName)} ${quoteIdent('mysql', nextName)} ${nextType} ${nullSql}${defaultSql}${autoIncSql}${commentSql}`
        );
      } else {
        clauses.push(
          `MODIFY COLUMN ${quoteIdent('mysql', nextName)} ${nextType} ${nullSql}${defaultSql}${autoIncSql}${commentSql}`
        );
      }
    }

    for (const col of added) {
      const nextName = col.name.trim();
      const nextType = col.dataType.trim() || 'varchar(255)';
      const nullSql = col.nullable ? 'NULL' : 'NOT NULL';
      const nextDefault = normalizeDefaultComparison(col.defaultValue);
      const defaultSql = nextDefault ? ` DEFAULT ${nextDefault}` : '';
      const autoIncSql = col.isAutoIncrement ? ' AUTO_INCREMENT' : '';
      const pkSql = col.isPrimaryKey ? ' PRIMARY KEY' : '';
      const nextComment = (col.comment ?? '').trim();
      const commentSql = nextComment
        ? ` COMMENT ${formatSqlLiteral('mysql', nextComment)}`
        : '';
      clauses.push(
        `ADD COLUMN ${quoteIdent('mysql', nextName)} ${nextType} ${nullSql}${defaultSql}${autoIncSql}${pkSql}${commentSql}`
      );
    }

    if (clauses.length === 0) return [];
    return [`ALTER TABLE ${qualified}\n  ${clauses.join(',\n  ')};`];
  }

  const statements: string[] = [];

  // 1. Drops
  for (const col of dropped) {
    const targetName = col.originalName || col.name;
    const orig = origByName.get(targetName);
    const dcName = col.defaultConstraintName || orig?.defaultConstraintName;
    if (dialect === 'mssql' && dcName) {
      statements.push(
        `ALTER TABLE ${qualified} DROP CONSTRAINT ${quoteIdent('mssql', dcName)};`
      );
    }
    statements.push(`ALTER TABLE ${qualified} DROP COLUMN ${quoteIdent(dialect, targetName)};`);
  }

  // 2. Existing modifications
  for (const col of existingActive) {
    const origName = col.originalName || col.name;
    const orig = origByName.get(origName);
    if (!orig) continue;

    const nextName = col.name.trim();
    const nextType = col.dataType.trim();
    const origNullable = orig.nullable !== false;
    const origDefault = normalizeDefaultComparison(orig.defaultValue);
    const nextDefault = normalizeDefaultComparison(col.defaultValue);
    const origComment = (orig.comment ?? '').trim();
    const nextComment = (col.comment ?? '').trim();

    const renamed = nextName !== origName;
    const typeChanged = nextType.toLowerCase() !== orig.dataType.trim().toLowerCase();
    const nullChanged = col.nullable !== origNullable;
    const defaultChanged = nextDefault !== origDefault;
    const commentChanged = nextComment !== origComment;

    if (dialect === 'mssql') {
      if (renamed) {
        const targetPath = `${quoteIdent('mssql', schema || 'dbo')}.${quoteIdent(
          'mssql',
          table
        )}.${quoteIdent('mssql', origName)}`.replace(/'/g, "''");
        const escapedNew = nextName.replace(/'/g, "''");
        statements.push(`EXEC sp_rename N'${targetPath}', N'${escapedNew}', N'COLUMN';`);
      }
      if (typeChanged || nullChanged) {
        const nullSql = col.nullable ? 'NULL' : 'NOT NULL';
        statements.push(
          `ALTER TABLE ${qualified} ALTER COLUMN ${quoteIdent('mssql', nextName)} ${nextType} ${nullSql};`
        );
      }
      if (defaultChanged) {
        const dcName = col.defaultConstraintName || orig.defaultConstraintName;
        if (dcName) {
          statements.push(
            `ALTER TABLE ${qualified} DROP CONSTRAINT ${quoteIdent('mssql', dcName)};`
          );
        }
        if (nextDefault) {
          statements.push(
            `ALTER TABLE ${qualified} ADD DEFAULT ${stripOuterParensForMssqlAdd(nextDefault)} FOR ${quoteIdent('mssql', nextName)};`
          );
        }
      }
      if (commentChanged) {
        statements.push(
          buildMssqlColumnCommentStatement(schema || 'dbo', table, nextName, nextComment)
        );
      }
    } else if (dialect === 'postgres') {
      if (renamed) {
        statements.push(
          `ALTER TABLE ${qualified} RENAME COLUMN ${quoteIdent('postgres', origName)} TO ${quoteIdent('postgres', nextName)};`
        );
      }
      if (typeChanged) {
        statements.push(
          `ALTER TABLE ${qualified} ALTER COLUMN ${quoteIdent('postgres', nextName)} TYPE ${nextType};`
        );
      }
      if (nullChanged) {
        statements.push(
          `ALTER TABLE ${qualified} ALTER COLUMN ${quoteIdent('postgres', nextName)} ${
            col.nullable ? 'DROP NOT NULL' : 'SET NOT NULL'
          };`
        );
      }
      if (defaultChanged) {
        if (nextDefault) {
          statements.push(
            `ALTER TABLE ${qualified} ALTER COLUMN ${quoteIdent('postgres', nextName)} SET DEFAULT ${nextDefault};`
          );
        } else {
          statements.push(
            `ALTER TABLE ${qualified} ALTER COLUMN ${quoteIdent('postgres', nextName)} DROP DEFAULT;`
          );
        }
      }
      if (commentChanged) {
        const commentLit = nextComment ? formatSqlLiteral('postgres', nextComment) : 'NULL';
        statements.push(
          `COMMENT ON COLUMN ${qualified}.${quoteIdent('postgres', nextName)} IS ${commentLit};`
        );
      }
    } else if (dialect === 'sqlite') {
      if (typeChanged || nullChanged || defaultChanged) {
        throw new Error(
          'SQLite does not support altering column type, nullability, or default in-place.'
        );
      }
      if (renamed) {
        statements.push(
          `ALTER TABLE ${qualified} RENAME COLUMN ${quoteIdent('sqlite', origName)} TO ${quoteIdent('sqlite', nextName)};`
        );
      }
    }
  }

  // 3. Additions
  for (const col of added) {
    const nextName = col.name.trim();
    const nextType = col.dataType.trim() || (dialect === 'sqlite' ? 'TEXT' : 'varchar(255)');
    const nullSql = col.isAutoIncrement || col.isPrimaryKey ? 'NOT NULL' : col.nullable ? 'NULL' : 'NOT NULL';
    const nextDefault = normalizeDefaultComparison(col.defaultValue);
    const nextComment = (col.comment ?? '').trim();

    if (dialect === 'mssql') {
      const identitySql = col.isAutoIncrement ? ' IDENTITY(1, 1)' : '';
      const defaultSql =
        nextDefault && !col.isAutoIncrement
          ? ` DEFAULT ${stripOuterParensForMssqlAdd(nextDefault)}`
          : '';
      const pkSql = col.isPrimaryKey ? ' PRIMARY KEY' : '';
      statements.push(
        `ALTER TABLE ${qualified} ADD ${quoteIdent('mssql', nextName)} ${nextType} ${nullSql}${identitySql}${defaultSql}${pkSql};`
      );
      if (nextComment) {
        statements.push(
          buildMssqlColumnCommentStatement(schema || 'dbo', table, nextName, nextComment)
        );
      }
    } else if (dialect === 'postgres') {
      const identitySql = col.isAutoIncrement ? ' GENERATED BY DEFAULT AS IDENTITY' : '';
      const defaultSql =
        nextDefault && !col.isAutoIncrement ? ` DEFAULT ${nextDefault}` : '';
      const pkSql = col.isPrimaryKey ? ' PRIMARY KEY' : '';
      statements.push(
        `ALTER TABLE ${qualified} ADD COLUMN ${quoteIdent('postgres', nextName)} ${nextType} ${nullSql}${identitySql}${defaultSql}${pkSql};`
      );
      if (nextComment) {
        statements.push(
          `COMMENT ON COLUMN ${qualified}.${quoteIdent('postgres', nextName)} IS ${formatSqlLiteral('postgres', nextComment)};`
        );
      }
    } else {
      const defaultSql = nextDefault ? ` DEFAULT ${nextDefault}` : '';
      const pkSql = col.isPrimaryKey
        ? col.isAutoIncrement && /^INTEGER$/i.test(nextType)
          ? ' PRIMARY KEY AUTOINCREMENT'
          : ' PRIMARY KEY'
        : '';
      statements.push(
        `ALTER TABLE ${qualified} ADD COLUMN ${quoteIdent(dialect, nextName)} ${nextType} ${nullSql}${defaultSql}${pkSql};`
      );
    }
  }

  return statements;
}

export function normalizeRoutineDefinitionForEdit(
  dialect: DbDialect,
  kind: SchemaObjectSummary['kind'],
  rawSql: string
): string {
  const trimmed = rawSql.trim();
  if (!trimmed) return rawSql;

  if (dialect === 'mssql' && (kind === 'view' || kind === 'procedure' || kind === 'function')) {
    // Convert leading CREATE VIEW|PROC|PROCEDURE|FUNCTION (ignoring leading comments/whitespace)
    return rawSql.replace(
      /^(\s*(?:(?:--[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*)CREATE\s+(VIEW|PROC|PROCEDURE|FUNCTION)\b/i,
      '$1CREATE OR ALTER $2'
    );
  }

  if (dialect === 'mysql') {
    const withoutDefiner = rawSql.replace(
      /\s+DEFINER\s*=\s*(?:`[^`]+`|'[^']+'|[A-Za-z0-9_]+)\s*@\s*(?:`[^`]+`|'[^']+'|[A-Za-z0-9_%.-]+)/gi,
      ''
    );
    if (kind === 'view') {
      return withoutDefiner.replace(
        /^\s*CREATE(?!\s+OR\s+REPLACE)\b/i,
        'CREATE OR REPLACE'
      );
    }
    return withoutDefiner;
  }

  return rawSql;
}

export function buildRoutineSaveStatements(args: {
  dialect: DbDialect;
  database: string;
  schema: string;
  name: string;
  kind: SchemaObjectSummary['kind'];
  sql: string;
}): { statements: string[]; nonTransactionalWarning: boolean } {
  const { dialect, database, name, kind } = args;
  const cleanedSql = args.sql.trim();
  if (!cleanedSql) {
    return { statements: [], nonTransactionalWarning: false };
  }

  if (dialect === 'mysql' && (kind === 'procedure' || kind === 'function')) {
    const hasExplicitDrop = new RegExp(`^\\s*DROP\\s+${kind}\\b`, 'i').test(cleanedSql);
    if (hasExplicitDrop) {
      return { statements: [cleanedSql], nonTransactionalWarning: true };
    }
    const kw = kind === 'procedure' ? 'PROCEDURE' : 'FUNCTION';
    const target = database
      ? `${quoteIdent('mysql', database)}.${quoteIdent('mysql', name)}`
      : quoteIdent('mysql', name);
    return {
      statements: [`DROP ${kw} IF EXISTS ${target};`, cleanedSql],
      nonTransactionalWarning: true,
    };
  }

  if (dialect === 'sqlite' && kind === 'view') {
    const hasExplicitDrop = /^\s*DROP\s+VIEW\b/i.test(cleanedSql);
    if (hasExplicitDrop) {
      return { statements: [cleanedSql], nonTransactionalWarning: false };
    }
    return {
      statements: [`DROP VIEW IF EXISTS ${quoteIdent('sqlite', name)};`, cleanedSql],
      nonTransactionalWarning: false,
    };
  }

  return { statements: [cleanedSql], nonTransactionalWarning: false };
}
