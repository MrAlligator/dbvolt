import type { ColumnMeta, DbDialect, ScriptKind } from '../../shared/types';

export function quoteIdentifier(dialect: DbDialect, identifier: string): string {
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

export function qualifyTableName(dialect: DbDialect, schema: string, table: string): string {
  if (dialect === 'sqlite') {
    if (!schema || schema === 'main') {
      return quoteIdentifier(dialect, table);
    }
  }
  if (!schema) {
    return quoteIdentifier(dialect, table);
  }
  return `${quoteIdentifier(dialect, schema)}.${quoteIdentifier(dialect, table)}`;
}

export function buildTableScript(
  dialect: DbDialect,
  schema: string,
  table: string,
  columns: ColumnMeta[],
  kind: ScriptKind
): string {
  const qualified = qualifyTableName(dialect, schema, table);
  const colList =
    columns.length > 0
      ? columns.map((col) => quoteIdentifier(dialect, col.name)).join(', ')
      : '*';

  switch (kind) {
    case 'SELECT_TOP_1000': {
      if (dialect === 'mssql') {
        return `SELECT TOP 1000 ${colList}\nFROM ${qualified};`;
      }
      return `SELECT ${colList}\nFROM ${qualified}\nLIMIT 1000;`;
    }

    case 'SELECT': {
      return `SELECT ${colList}\nFROM ${qualified};`;
    }

    case 'INSERT': {
      const insertCols = columns.length > 0 ? columns : [{ name: 'column1', dataType: 'text' }];
      const names = insertCols.map((c) => quoteIdentifier(dialect, c.name)).join(', ');
      const placeholders = insertCols
        .map((c) => `/* ${c.name}: ${c.dataType} */ NULL`)
        .join(', ');
      return `INSERT INTO ${qualified} (${names})\nVALUES (${placeholders});`;
    }

    case 'CREATE': {
      const lines = columns.map((col) => {
        const nullability = col.nullable === false ? ' NOT NULL' : '';
        return `  ${quoteIdentifier(dialect, col.name)} ${col.dataType}${nullability}`;
      });
      const pkCols = columns
        .filter((col) => col.isPrimaryKey)
        .map((col) => quoteIdentifier(dialect, col.name));
      if (pkCols.length > 0) {
        lines.push(`  PRIMARY KEY (${pkCols.join(', ')})`);
      }
      return `CREATE TABLE ${qualified} (\n${lines.join(',\n')}\n);`;
    }
  }
}
