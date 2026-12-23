import {
  buildLimitClause,
  buildSelectRowsQuery,
  formatSqlLiteral,
  qualifyObject,
  quoteIdent,
} from '../../../shared/sql-mutations';
import type { CellValue, ColumnMeta, DbDialect } from '../../../shared/types';

export type CodeModelTarget = 'typescript' | 'csharp' | 'php' | 'go';

export type TableCrudMode =
  | 'SELECT_TOP'
  | 'SELECT_ALL'
  | 'INSERT'
  | 'UPDATE'
  | 'DELETE'
  | 'CREATE';

export type DdlActionKind =
  | 'TRUNCATE_TABLE'
  | 'DROP_TABLE'
  | 'DROP_VIEW'
  | 'DROP_PROCEDURE'
  | 'DROP_FUNCTION'
  | 'DROP_TRIGGER'
  | 'DROP_SCHEMA'
  | 'DROP_DATABASE'
  | 'CREATE_SCHEMA';

export const DBVOLT_DRAG_SQL_MIME = 'application/x-dbvolt-sql-ident';
export const DBVOLT_DRAG_META_MIME = 'application/x-dbvolt-drag-meta';

export type DragSqlKind = 'database' | 'schema' | 'object' | 'column';

export interface DragMetaPayload {
  connectionId: string;
  database: string;
  sql: string;
  fullQuerySql?: string;
}

export function formatDragSqlIdentifier(args: {
  dialect: DbDialect;
  kind: DragSqlKind;
  database?: string;
  schema?: string;
  objectName?: string;
  columnName?: string;
}): string {
  const { dialect, kind } = args;
  if (kind === 'database') {
    return quoteIdent(dialect, args.database || 'main');
  }
  if (kind === 'schema') {
    return quoteIdent(dialect, args.schema || 'dbo');
  }
  if (kind === 'column') {
    const colQ = quoteIdent(dialect, args.columnName || '');
    if (args.objectName) {
      return `${quoteIdent(dialect, args.objectName)}.${colQ}`;
    }
    return colQ;
  }
  return qualifyObject(dialect, args.schema || '', args.objectName || '');
}

function toPascalCase(raw: string): string {
  const parts = raw
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'GeneratedModel';
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
}

function classifyLogicalType(
  dataType: string
): 'int' | 'bigint' | 'float' | 'bool' | 'date' | 'string' {
  const lower = dataType.trim().toLowerCase();
  if (/^(bit|bool|boolean)\b/.test(lower) || lower === 'tinyint(1)') return 'bool';
  if (/^(bigint|bigserial)\b/.test(lower)) return 'bigint';
  if (/^(int|integer|smallint|tinyint|mediumint|serial)\b/.test(lower)) return 'int';
  if (/^(decimal|numeric|float|double|real|money|smallmoney)\b/.test(lower)) return 'float';
  if (/(date|time|timestamp|year)/.test(lower)) return 'date';
  return 'string';
}

export function generateCodeModel(
  tableName: string,
  columns: ColumnMeta[],
  target: CodeModelTarget
): string {
  const className = toPascalCase(tableName);

  if (target === 'typescript') {
    const lines = columns.map((col) => {
      const cat = classifyLogicalType(col.dataType);
      let tsType = 'string';
      if (cat === 'int' || cat === 'bigint' || cat === 'float') tsType = 'number';
      else if (cat === 'bool') tsType = 'boolean';
      else if (cat === 'date') tsType = 'string';
      const nullUnion = col.nullable !== false && !col.isPrimaryKey ? ' | null' : '';
      return `  ${col.name}: ${tsType}${nullUnion};`;
    });
    return `export interface ${className} {\n${lines.join('\n')}\n}\n`;
  }

  if (target === 'csharp') {
    const lines = columns.map((col) => {
      const cat = classifyLogicalType(col.dataType);
      const nullable = col.nullable !== false && !col.isPrimaryKey;
      let csType = 'string';
      if (cat === 'bigint') csType = nullable ? 'long?' : 'long';
      else if (cat === 'int') csType = nullable ? 'int?' : 'int';
      else if (cat === 'float') csType = nullable ? 'decimal?' : 'decimal';
      else if (cat === 'bool') csType = nullable ? 'bool?' : 'bool';
      else if (cat === 'date') csType = nullable ? 'DateTime?' : 'DateTime';
      else csType = nullable ? 'string?' : 'string';
      return `    public ${csType} ${toPascalCase(col.name)} { get; set; }`;
    });
    return `public class ${className}\n{\n${lines.join('\n')}\n}\n`;
  }

  if (target === 'php') {
    const fillable = columns
      .filter((c) => !c.isPrimaryKey && !c.isAutoIncrement)
      .map((c) => `        '${c.name}',`)
      .join('\n');
    const pkCol = columns.find((c) => c.isPrimaryKey)?.name ?? 'id';
    return [
      '<?php',
      '',
      'namespace App\\Models;',
      '',
      'use Illuminate\\Database\\Eloquent\\Model;',
      '',
      `class ${className} extends Model`,
      '{',
      `    protected $table = '${tableName}';`,
      `    protected $primaryKey = '${pkCol}';`,
      '    protected $fillable = [',
      fillable,
      '    ];',
      '}',
      '',
    ].join('\n');
  }

  // Go struct
  const lines = columns.map((col) => {
    const cat = classifyLogicalType(col.dataType);
    const nullable = col.nullable !== false && !col.isPrimaryKey;
    let goType = 'string';
    if (cat === 'bigint') goType = nullable ? '*int64' : 'int64';
    else if (cat === 'int') goType = nullable ? '*int' : 'int';
    else if (cat === 'float') goType = nullable ? '*float64' : 'float64';
    else if (cat === 'bool') goType = nullable ? '*bool' : 'bool';
    else if (cat === 'date') goType = nullable ? '*time.Time' : 'time.Time';
    else goType = nullable ? '*string' : 'string';
    return `\t${toPascalCase(col.name)} ${goType} \`db:"${col.name}" json:"${col.name}"\``;
  });
  return `type ${className} struct {\n${lines.join('\n')}\n}\n`;
}

export function buildTableCrudScript(
  dialect: DbDialect,
  schema: string,
  table: string,
  columns: ColumnMeta[],
  mode: TableCrudMode
): string {
  const qualified = qualifyObject(dialect, schema, table);
  const colList =
    columns.length > 0
      ? columns.map((c) => quoteIdent(dialect, c.name)).join(', ')
      : '*';

  if (dialect === 'mongodb' && (mode === 'SELECT_TOP' || mode === 'SELECT_ALL')) {
    return buildSelectRowsQuery(dialect, schema, table);
  }

  if (mode === 'SELECT_TOP') {
    if (dialect === 'mssql') {
      return `SELECT TOP (1000) ${colList}\nFROM ${qualified};`;
    }
    return `SELECT ${colList}\nFROM ${qualified}\n${buildLimitClause(dialect, 1000)};`;
  }

  if (mode === 'SELECT_ALL') {
    return `SELECT ${colList}\nFROM ${qualified};`;
  }

  if (mode === 'INSERT') {
    const writable = columns.filter((c) => !c.isAutoIncrement && !c.isComputed);
    const targetCols = writable.length > 0 ? writable : columns;
    const names = targetCols.map((c) => quoteIdent(dialect, c.name)).join(', ');
    const vals = targetCols.map((c) => `/* ${c.name}: ${c.dataType} */ NULL`).join(', ');
    return `INSERT INTO ${qualified} (${names})\nVALUES (${vals});`;
  }

  const pkCols = columns.filter((c) => c.isPrimaryKey);
  const whereCols = pkCols.length > 0 ? pkCols : columns.slice(0, 1);
  const whereSql =
    whereCols.length > 0
      ? whereCols
          .map((c) => `${quoteIdent(dialect, c.name)} = /* ${c.dataType} */ NULL`)
          .join(' AND ')
      : '1 = 0';

  if (mode === 'UPDATE') {
    const nonPk = columns.filter((c) => !c.isPrimaryKey && !c.isAutoIncrement && !c.isComputed);
    const setCols = nonPk.length > 0 ? nonPk : columns;
    const setSql = setCols
      .map((c) => `  ${quoteIdent(dialect, c.name)} = /* ${c.dataType} */ NULL`)
      .join(',\n');
    return `UPDATE ${qualified}\nSET\n${setSql}\nWHERE ${whereSql};`;
  }

  if (mode === 'DELETE') {
    return `DELETE FROM ${qualified}\nWHERE ${whereSql};`;
  }

  // CREATE
  const colDefs = columns.map((c) => {
    const nullSql = c.nullable === false ? ' NOT NULL' : '';
    const defSql = c.defaultValue ? ` DEFAULT ${c.defaultValue}` : '';
    return `  ${quoteIdent(dialect, c.name)} ${c.dataType}${nullSql}${defSql}`;
  });
  if (pkCols.length > 0) {
    colDefs.push(
      `  PRIMARY KEY (${pkCols.map((c) => quoteIdent(dialect, c.name)).join(', ')})`
    );
  }
  return `CREATE TABLE ${qualified} (\n${colDefs.join(',\n')}\n);`;
}

export function formatRowsAsSqlInserts(
  dialect: DbDialect,
  schema: string,
  table: string,
  columns: ColumnMeta[],
  rows: CellValue[][]
): string {
  const qualified = qualifyObject(dialect, schema, table);
  const colNames = columns.map((c) => quoteIdent(dialect, c.name)).join(', ');
  if (rows.length === 0) {
    return `-- 0 rows exported from ${qualified}\n`;
  }
  return rows
    .map((row) => {
      const vals = columns
        .map((c, idx) => formatSqlLiteral(dialect, row[idx] ?? null, c.dataType))
        .join(', ');
      return `INSERT INTO ${qualified} (${colNames}) VALUES (${vals});`;
    })
    .join('\n');
}

export function buildRenameTableStatement(
  dialect: DbDialect,
  schema: string,
  oldName: string,
  newName: string
): string {
  const cleanNew = newName.trim();
  if (!cleanNew) {
    throw new Error('New table name is required.');
  }
  if (dialect === 'mssql') {
    const src = `${quoteIdent('mssql', schema || 'dbo')}.${quoteIdent('mssql', oldName)}`.replace(
      /'/g,
      "''"
    );
    const dst = cleanNew.replace(/'/g, "''");
    return `EXEC sp_rename N'${src}', N'${dst}';`;
  }
  if (dialect === 'mysql') {
    return `RENAME TABLE ${qualifyObject('mysql', schema, oldName)} TO ${qualifyObject(
      'mysql',
      schema,
      cleanNew
    )};`;
  }
  return `ALTER TABLE ${qualifyObject(dialect, schema, oldName)} RENAME TO ${quoteIdent(
    dialect,
    cleanNew
  )};`;
}

export function buildCloneTableStatement(
  dialect: DbDialect,
  schema: string,
  sourceTable: string,
  targetTable: string,
  includeData: boolean
): string {
  const cleanTarget = targetTable.trim();
  if (!cleanTarget) {
    throw new Error('Target table name is required.');
  }
  const srcQ = qualifyObject(dialect, schema, sourceTable);
  const dstQ = qualifyObject(dialect, schema, cleanTarget);

  if (dialect === 'mssql') {
    return includeData
      ? `SELECT * INTO ${dstQ} FROM ${srcQ};`
      : `SELECT TOP (0) * INTO ${dstQ} FROM ${srcQ};`;
  }

  if (dialect === 'mysql') {
    if (!includeData) {
      return `CREATE TABLE ${dstQ} LIKE ${srcQ};`;
    }
    return `CREATE TABLE ${dstQ} AS SELECT * FROM ${srcQ};`;
  }

  return includeData
    ? `CREATE TABLE ${dstQ} AS SELECT * FROM ${srcQ};`
    : `CREATE TABLE ${dstQ} AS SELECT * FROM ${srcQ} WHERE 1 = 0;`;
}

export function buildDdlActionStatement(
  dialect: DbDialect,
  action: DdlActionKind,
  args: { database?: string; schema?: string; tableName?: string; name: string }
): string {
  const schema = args.schema || '';
  const name = args.name.trim();

  switch (action) {
    case 'TRUNCATE_TABLE':
      if (dialect === 'sqlite') {
        return `DELETE FROM ${qualifyObject('sqlite', schema, name)};`;
      }
      return `TRUNCATE TABLE ${qualifyObject(dialect, schema, name)};`;

    case 'DROP_TABLE':
      return `DROP TABLE ${qualifyObject(dialect, schema, name)};`;

    case 'DROP_VIEW':
      return `DROP VIEW ${qualifyObject(dialect, schema, name)};`;

    case 'DROP_PROCEDURE':
      return `DROP PROCEDURE ${qualifyObject(dialect, schema, name)};`;

    case 'DROP_FUNCTION':
      return `DROP FUNCTION ${qualifyObject(dialect, schema, name)};`;

    case 'DROP_TRIGGER': {
      if (dialect === 'postgres') {
        const tbl = args.tableName?.trim();
        if (!tbl) {
          throw new Error('PostgreSQL DROP TRIGGER requires parent tableName.');
        }
        return `DROP TRIGGER ${quoteIdent('postgres', name)} ON ${qualifyObject(
          'postgres',
          schema || 'public',
          tbl
        )};`;
      }
      return `DROP TRIGGER ${qualifyObject(dialect, schema, name)};`;
    }

    case 'CREATE_SCHEMA':
      return `CREATE SCHEMA ${quoteIdent(dialect, name)};`;

    case 'DROP_SCHEMA':
      return `DROP SCHEMA ${quoteIdent(dialect, name)};`;

    case 'DROP_DATABASE':
      return `DROP DATABASE ${quoteIdent(dialect, name)};`;
  }
}

export function buildMarkdownDataDictionary(
  title: string,
  tables: Array<{ schema: string; name: string; columns: ColumnMeta[] }>
): string {
  const lines: string[] = [
    `# Data Dictionary: ${title}`,
    '',
    `Generated by DBVolt (${tables.length} tables)`,
    '',
  ];

  for (const tbl of tables) {
    const heading = tbl.schema ? `${tbl.schema}.${tbl.name}` : tbl.name;
    lines.push(`## ${heading}`);
    lines.push('');
    lines.push('| Column | Type | Nullable | Key | Default | Comment |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const col of tbl.columns) {
      const nullTxt = col.nullable === false ? 'NO' : 'YES';
      const keyTxt = col.isPrimaryKey
        ? 'PK'
        : col.foreignKey
          ? `FK -> ${col.foreignKey.referencedTable}.${col.foreignKey.referencedColumn}`
          : '';
      const defTxt = (col.defaultValue ?? '').replace(/\|/g, '\\|');
      const cmtTxt = (col.comment ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      lines.push(
        `| ${col.name} | \`${col.dataType}\` | ${nullTxt} | ${keyTxt} | ${defTxt} | ${cmtTxt} |`
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}
