import { qualifyObject, quoteIdent } from './sql-mutations';
import type { DatabaseSchemaBundle, DbDialect } from './types';

export type VisualJoinType = 'INNER' | 'LEFT' | 'RIGHT';
export type VisualAggFn = '' | 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX';
export type VisualWhereOp =
  | '='
  | '!='
  | '>'
  | '<'
  | '>='
  | '<='
  | 'LIKE'
  | 'IN'
  | 'IS NULL'
  | 'IS NOT NULL';

export interface VisualQueryTable {
  id: string;
  schema: string;
  name: string;
  alias: string;
}

export interface VisualQueryJoin {
  id: string;
  joinType: VisualJoinType;
  leftTableId: string;
  leftCol: string;
  rightTableId: string;
  rightCol: string;
}

export interface VisualQueryColumn {
  tableId: string;
  column: string;
  alias?: string;
  agg?: VisualAggFn;
}

export interface VisualQueryWhere {
  id: string;
  tableId: string;
  column: string;
  op: VisualWhereOp;
  value: string;
  logic: 'AND' | 'OR';
}

export interface VisualQueryOrder {
  id: string;
  tableId: string;
  column: string;
  dir: 'ASC' | 'DESC';
}

export interface VisualQuerySpec {
  dialect: DbDialect;
  tables: VisualQueryTable[];
  joins: VisualQueryJoin[];
  selectedColumns: VisualQueryColumn[];
  wheres: VisualQueryWhere[];
  orders: VisualQueryOrder[];
  limit?: number | null;
}

function formatLiteralForWhere(raw: string, op: VisualWhereOp): string {
  const trimmed = raw.trim();
  if (op === 'IN') {
    const inner = trimmed.replace(/^\((.*)\)$/, '$1');
    const items = inner
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((item) => {
        if (/^'.*'$/.test(item) || /^-?\d+(?:\.\d+)?$/.test(item)) return item;
        return `'${item.replace(/'/g, "''")}'`;
      });
    return `(${items.join(', ')})`;
  }
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return trimmed;
  if (/^'.*'$/.test(trimmed)) return trimmed;
  return `'${trimmed.replace(/'/g, "''")}'`;
}

/** Suggests a short unique SQL alias (e.g. u, u2) for a table name. */
export function allocateTableAlias(tableName: string, usedAliases: Set<string>): string {
  const parts = tableName.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  const base =
    parts.length > 1
      ? parts.map((p) => p[0].toLowerCase()).join('').slice(0, 3)
      : (parts[0]?.[0] ?? 't').toLowerCase();
  let candidate = base;
  let n = 2;
  while (usedAliases.has(candidate.toLowerCase())) {
    candidate = `${base}${n++}`;
  }
  return candidate;
}

/** Detects FK relationships between the newly added table and existing canvas tables. */
export function suggestAutoJoins(
  newTable: VisualQueryTable,
  existingTables: VisualQueryTable[],
  bundle: DatabaseSchemaBundle | null
): VisualQueryJoin[] {
  if (!bundle || existingTables.length === 0) return [];
  const joins: VisualQueryJoin[] = [];

  const findObj = (schema: string, name: string) =>
    bundle.objects.find(
      (o) =>
        o.schema.toLowerCase() === schema.toLowerCase() &&
        o.name.toLowerCase() === name.toLowerCase()
    );

  const newObj = findObj(newTable.schema, newTable.name);
  for (const existing of existingTables) {
    // 1. newTable has FK pointing to existing
    for (const col of newObj?.columns ?? []) {
      const fk = col.foreignKey;
      if (
        fk &&
        fk.referencedSchema.toLowerCase() === existing.schema.toLowerCase() &&
        fk.referencedTable.toLowerCase() === existing.name.toLowerCase()
      ) {
        joins.push({
          id: `j-${existing.id}-${newTable.id}-${col.name}`,
          joinType: 'INNER',
          leftTableId: existing.id,
          leftCol: fk.referencedColumn,
          rightTableId: newTable.id,
          rightCol: col.name,
        });
        return joins;
      }
    }

    // 2. existing table has FK pointing to newTable
    const exObj = findObj(existing.schema, existing.name);
    for (const col of exObj?.columns ?? []) {
      const fk = col.foreignKey;
      if (
        fk &&
        fk.referencedSchema.toLowerCase() === newTable.schema.toLowerCase() &&
        fk.referencedTable.toLowerCase() === newTable.name.toLowerCase()
      ) {
        joins.push({
          id: `j-${existing.id}-${newTable.id}-${col.name}`,
          joinType: 'INNER',
          leftTableId: existing.id,
          leftCol: col.name,
          rightTableId: newTable.id,
          rightCol: fk.referencedColumn,
        });
        return joins;
      }
    }
  }

  return joins;
}

/** Generates dialect-aware SQL from a VisualQuerySpec. */
export function buildVisualQuerySql(spec: VisualQuerySpec): string {
  if (spec.tables.length === 0) {
    return '-- Add at least one table from the left panel to build a query.';
  }

  const { dialect } = spec;
  const tableMap = new Map<string, VisualQueryTable>(spec.tables.map((t) => [t.id, t]));
  const hasLimit = typeof spec.limit === 'number' && spec.limit > 0;
  const topClause = dialect === 'mssql' && hasLimit ? `TOP ${Math.floor(spec.limit!)} ` : '';

  const hasAnyAgg = spec.selectedColumns.some((c) => Boolean(c.agg));
  const nonAggGroupExprs: string[] = [];

  const selectItems =
    spec.selectedColumns.length > 0
      ? spec.selectedColumns
          .map((col) => {
            const tbl = tableMap.get(col.tableId);
            if (!tbl) return null;
            const ref = `${quoteIdent(dialect, tbl.alias)}.${quoteIdent(dialect, col.column)}`;
            const expr = col.agg ? `${col.agg}(${ref})` : ref;
            if (hasAnyAgg && !col.agg) {
              nonAggGroupExprs.push(ref);
            }
            const aliasPart = col.alias?.trim()
              ? ` AS ${quoteIdent(dialect, col.alias.trim())}`
              : '';
            return `  ${expr}${aliasPart}`;
          })
          .filter((v): v is string => v !== null)
      : spec.tables.map((tbl) => `  ${quoteIdent(dialect, tbl.alias)}.*`);

  const baseTable = spec.tables[0];
  const fromLine = `FROM ${qualifyObject(dialect, baseTable.schema, baseTable.name)} ${quoteIdent(
    dialect,
    baseTable.alias
  )}`;

  const joinedTableIds = new Set<string>([baseTable.id]);
  const joinLines: string[] = [];

  for (const j of spec.joins) {
    const left = tableMap.get(j.leftTableId);
    const right = tableMap.get(j.rightTableId);
    if (!left || !right) continue;
    const target = !joinedTableIds.has(right.id) ? right : left;
    joinedTableIds.add(target.id);
    joinLines.push(
      `${j.joinType} JOIN ${qualifyObject(dialect, target.schema, target.name)} ${quoteIdent(
        dialect,
        target.alias
      )}\n  ON ${quoteIdent(dialect, left.alias)}.${quoteIdent(dialect, j.leftCol)} = ${quoteIdent(
        dialect,
        right.alias
      )}.${quoteIdent(dialect, j.rightCol)}`
    );
  }

  for (const tbl of spec.tables) {
    if (!joinedTableIds.has(tbl.id)) {
      joinLines.push(
        `CROSS JOIN ${qualifyObject(dialect, tbl.schema, tbl.name)} ${quoteIdent(
          dialect,
          tbl.alias
        )}`
      );
      joinedTableIds.add(tbl.id);
    }
  }

  const whereParts = spec.wheres
    .map((w, idx) => {
      const tbl = tableMap.get(w.tableId);
      if (!tbl || !w.column) return null;
      const colRef = `${quoteIdent(dialect, tbl.alias)}.${quoteIdent(dialect, w.column)}`;
      const cond =
        w.op === 'IS NULL' || w.op === 'IS NOT NULL'
          ? `${colRef} ${w.op}`
          : `${colRef} ${w.op} ${formatLiteralForWhere(w.value, w.op)}`;
      return idx === 0 ? cond : `${w.logic} ${cond}`;
    })
    .filter((v): v is string => v !== null);

  const orderParts = spec.orders
    .map((o) => {
      const tbl = tableMap.get(o.tableId);
      if (!tbl || !o.column) return null;
      return `${quoteIdent(dialect, tbl.alias)}.${quoteIdent(dialect, o.column)} ${o.dir}`;
    })
    .filter((v): v is string => v !== null);

  const lines: string[] = [
    `SELECT ${topClause}`.trimEnd(),
    selectItems.join(',\n'),
    fromLine,
    ...joinLines,
  ];

  if (whereParts.length > 0) {
    lines.push(`WHERE ${whereParts.join('\n  ')}`);
  }
  if (hasAnyAgg && nonAggGroupExprs.length > 0) {
    lines.push(`GROUP BY ${nonAggGroupExprs.join(', ')}`);
  }
  if (orderParts.length > 0) {
    lines.push(`ORDER BY ${orderParts.join(', ')}`);
  }
  if (dialect !== 'mssql' && hasLimit) {
    lines.push(`LIMIT ${Math.floor(spec.limit!)}`);
  }

  return `${lines.join('\n')};`;
}
