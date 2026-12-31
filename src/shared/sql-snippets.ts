import type { DbDialect } from './types';

export interface SqlSnippetDef {
  trigger: string;
  label: string;
  detail: string;
  template: (dialect: DbDialect) => string;
}

export const SQL_SNIPPETS: SqlSnippetDef[] = [
  {
    trigger: 'sel',
    label: 'sel',
    detail: 'SELECT * FROM table',
    template: (dialect) =>
      dialect === 'mssql'
        ? 'SELECT TOP 100 *\nFROM ${table_name} ${alias}\nWHERE ${1=1};'
        : 'SELECT *\nFROM ${table_name} ${alias}\nWHERE ${1=1}\nLIMIT 100;',
  },
  {
    trigger: 'selc',
    label: 'selc',
    detail: 'SELECT COUNT(*) FROM table',
    template: () => 'SELECT COUNT(*) AS total\nFROM ${table_name}\nWHERE ${1=1};',
  },
  {
    trigger: 'grp',
    label: 'grp',
    detail: 'SELECT ... GROUP BY ... HAVING',
    template: () =>
      'SELECT ${col}, COUNT(*) AS cnt\nFROM ${table_name}\nGROUP BY ${col}\nHAVING COUNT(*) > ${1}\nORDER BY cnt DESC;',
  },
  {
    trigger: 'cte',
    label: 'cte',
    detail: 'WITH cte AS (...) SELECT ...',
    template: () =>
      'WITH ${cte_name} AS (\n  SELECT ${columns}\n  FROM ${table_name}\n  WHERE ${condition}\n)\nSELECT *\nFROM ${cte_name};',
  },
  {
    trigger: 'upd',
    label: 'upd',
    detail: 'UPDATE table SET ... WHERE ...',
    template: () =>
      'UPDATE ${table_name}\nSET ${column} = ${value}\nWHERE ${id} = ${1};',
  },
  {
    trigger: 'updjoin',
    label: 'updjoin',
    detail: 'UPDATE with JOIN (dialect-aware)',
    template: (dialect) => {
      if (dialect === 'mssql') {
        return 'UPDATE ${t}\nSET ${t}.${col} = ${s}.${src_col}\nFROM ${target_table} ${t}\nINNER JOIN ${source_table} ${s} ON ${s}.${key} = ${t}.${key}\nWHERE ${condition};';
      }
      if (dialect === 'mysql') {
        return 'UPDATE ${target_table} ${t}\nINNER JOIN ${source_table} ${s} ON ${s}.${key} = ${t}.${key}\nSET ${t}.${col} = ${s}.${src_col}\nWHERE ${condition};';
      }
      return 'UPDATE ${target_table} ${t}\nSET ${col} = ${s}.${src_col}\nFROM ${source_table} ${s}\nWHERE ${s}.${key} = ${t}.${key}\n  AND ${condition};';
    },
  },
  {
    trigger: 'ins',
    label: 'ins',
    detail: 'INSERT INTO table (...) VALUES (...)',
    template: () =>
      'INSERT INTO ${table_name} (${col1}, ${col2})\nVALUES (${val1}, ${val2});',
  },
  {
    trigger: 'del',
    label: 'del',
    detail: 'DELETE FROM table WHERE ...',
    template: () => 'DELETE FROM ${table_name}\nWHERE ${id} = ${1};',
  },
  {
    trigger: 'ctbl',
    label: 'ctbl',
    detail: 'CREATE TABLE ...',
    template: (dialect) =>
      dialect === 'mssql'
        ? 'CREATE TABLE ${dbo.table_name} (\n  Id INT IDENTITY(1,1) PRIMARY KEY,\n  Name NVARCHAR(120) NOT NULL,\n  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()\n);'
        : 'CREATE TABLE ${table_name} (\n  id SERIAL PRIMARY KEY,\n  name VARCHAR(120) NOT NULL,\n  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP\n);',
  },
  {
    trigger: 'case',
    label: 'case',
    detail: 'CASE WHEN ... THEN ... ELSE ... END',
    template: () =>
      'CASE\n  WHEN ${condition} THEN ${result1}\n  ELSE ${default_result}\nEND',
  },
];

export interface CustomSqlSnippet {
  id: string;
  trigger: string;
  detail: string;
  body: string;
}

const CUSTOM_SNIPPETS_KEY = 'dbvolt.customSqlSnippets.v1';

export function loadCustomSqlSnippets(): CustomSqlSnippet[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_SNIPPETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomSqlSnippet =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as CustomSqlSnippet).id === 'string' &&
        typeof (item as CustomSqlSnippet).trigger === 'string' &&
        typeof (item as CustomSqlSnippet).body === 'string'
    );
  } catch {
    return [];
  }
}

export function saveCustomSqlSnippets(items: CustomSqlSnippet[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CUSTOM_SNIPPETS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}
