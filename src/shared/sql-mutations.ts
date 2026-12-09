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
  isPrimaryKey: boolean;
  isAutoIncrement?: boolean;
  defaultConstraintName?: string;
}

export function quoteIdent(dialect: DbDialect, identifier: string): string {
  switch (dialect) {
    case 'mssql':
      return `[${identifier.replace(/\]/g, ']]')}]`;
    case 'mysql':
      return `\`${identifier.replace(/`/g, '``')}\``;
    case 'postgres':
    case 'sqlite':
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

  const str = String(value);
  if (dialect === 'mysql') {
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

function buildKeyWhereClause(
  dialect: DbDialect,
  keyCols: string[],
  keyValues: Record<string, CellValue>,
  colTypeMap: Map<string, string>
): string {
  const parts: string[] = [];
  for (const col of keyCols) {
    const val = Object.prototype.hasOwnProperty.call(keyValues, col) ? keyValues[col] : null;
    const qCol = quoteIdent(dialect, col);
    if (val === null || val === undefined) {
      parts.push(`${qCol} IS NULL`);
    } else {
      parts.push(`${qCol} = ${formatSqlLiteral(dialect, val, colTypeMap.get(col))}`);
    }
  }
  return parts.join(' AND ');
}

export function buildDataMutationStatements(args: {
  dialect: DbDialect;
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
  const { dialect, schema, table, columns, inserts, updates, deletes } = args;
  const qualified = qualifyObject(dialect, schema, table);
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
  for (const col of columns) {
    colTypeMap.set(col.name, col.dataType);
  }

  const statements: string[] = [];

  for (const del of deletes) {
    const whereSql = buildKeyWhereClause(dialect, keyCols, del.keyValues, colTypeMap);
    statements.push(`DELETE FROM ${qualified} WHERE ${whereSql};`);
  }

  for (const upd of updates) {
    const entries = Object.entries(upd.changesByCol);
    if (entries.length === 0) continue;
    const setSql = entries
      .map(
        ([colName, val]) =>
          `${quoteIdent(dialect, colName)} = ${formatSqlLiteral(
            dialect,
            val,
            colTypeMap.get(colName)
          )}`
      )
      .join(', ');
    const whereSql = buildKeyWhereClause(dialect, keyCols, upd.keyValues, colTypeMap);
    statements.push(`UPDATE ${qualified} SET ${setSql} WHERE ${whereSql};`);
  }

  for (const ins of inserts) {
    const definedCols = columns.filter((col) => {
      if (col.isComputed) return false;
      const val = ins.valuesByCol[col.name];
      return val !== undefined;
    });

    if (definedCols.length === 0) {
      if (dialect === 'mysql') {
        statements.push(`INSERT INTO ${qualified} () VALUES ();`);
      } else {
        statements.push(`INSERT INTO ${qualified} DEFAULT VALUES;`);
      }
      continue;
    }

    const colNamesSql = definedCols.map((c) => quoteIdent(dialect, c.name)).join(', ');
    const valsSql = definedCols
      .map((c) =>
        formatSqlLiteral(dialect, ins.valuesByCol[c.name] ?? null, c.dataType)
      )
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

      const renamed = nextName !== origName;
      const typeChanged = nextType.toLowerCase() !== orig.dataType.trim().toLowerCase();
      const nullChanged = col.nullable !== origNullable;
      const defaultChanged = nextDefault !== origDefault;

      if (!renamed && !typeChanged && !nullChanged && !defaultChanged) {
        continue;
      }

      const nullSql = col.nullable ? 'NULL' : 'NOT NULL';
      const defaultSql = nextDefault ? ` DEFAULT ${nextDefault}` : '';
      const autoIncSql = col.isAutoIncrement ? ' AUTO_INCREMENT' : '';

      if (renamed) {
        clauses.push(
          `CHANGE COLUMN ${quoteIdent('mysql', origName)} ${quoteIdent('mysql', nextName)} ${nextType} ${nullSql}${defaultSql}${autoIncSql}`
        );
      } else {
        clauses.push(
          `MODIFY COLUMN ${quoteIdent('mysql', nextName)} ${nextType} ${nullSql}${defaultSql}${autoIncSql}`
        );
      }
    }

    for (const col of added) {
      const nextName = col.name.trim();
      const nextType = col.dataType.trim() || 'varchar(255)';
      const nullSql = col.nullable ? 'NULL' : 'NOT NULL';
      const nextDefault = normalizeDefaultComparison(col.defaultValue);
      const defaultSql = nextDefault ? ` DEFAULT ${nextDefault}` : '';
      const pkSql = col.isPrimaryKey ? ' PRIMARY KEY' : '';
      clauses.push(
        `ADD COLUMN ${quoteIdent('mysql', nextName)} ${nextType} ${nullSql}${defaultSql}${pkSql}`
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

    const renamed = nextName !== origName;
    const typeChanged = nextType.toLowerCase() !== orig.dataType.trim().toLowerCase();
    const nullChanged = col.nullable !== origNullable;
    const defaultChanged = nextDefault !== origDefault;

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
    const nullSql = col.nullable ? 'NULL' : 'NOT NULL';
    const nextDefault = normalizeDefaultComparison(col.defaultValue);
    const pkSql = col.isPrimaryKey ? ' PRIMARY KEY' : '';

    if (dialect === 'mssql') {
      const defaultSql = nextDefault
        ? ` DEFAULT ${stripOuterParensForMssqlAdd(nextDefault)}`
        : '';
      statements.push(
        `ALTER TABLE ${qualified} ADD ${quoteIdent('mssql', nextName)} ${nextType} ${nullSql}${defaultSql}${pkSql};`
      );
    } else {
      const defaultSql = nextDefault ? ` DEFAULT ${nextDefault}` : '';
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
