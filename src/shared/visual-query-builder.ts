import { buildLimitClause, qualifyObject, quoteIdent } from './sql-mutations';
import type { DatabaseSchemaBundle, DbDialect } from './types';

export type VisualJoinType = 'INNER' | 'LEFT' | 'RIGHT';
export type VisualAggFn = '' | 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX';
export type VisualQueryMode = 'select' | 'update';
export type VisualSetValueMode = 'literal' | 'column' | 'expression';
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
  /** Set when the table is a subquery: its SQL is kept as written */
  subquery?: { sql: string; columns: string[] };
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
  /** '*' only together with COUNT */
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

export interface VisualUpdateAssignment {
  id: string;
  targetColumn: string;
  mode: VisualSetValueMode;
  value: string;
  sourceTableId?: string;
  sourceColumn?: string;
}

export interface VisualQuerySpec {
  dialect: DbDialect;
  mode?: VisualQueryMode;
  tables: VisualQueryTable[];
  joins: VisualQueryJoin[];
  selectedColumns: VisualQueryColumn[];
  wheres: VisualQueryWhere[];
  orders: VisualQueryOrder[];
  limit?: number | null;
  updateTargetTableId?: string;
  updateAssignments?: VisualUpdateAssignment[];
}

/** Plain numbers only: values such as 007 keep their leading zeros by staying quoted. */
const NUMERIC_LITERAL_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const QUOTED_LITERAL_RE = /^'(?:[^']|'')*'$/;

export function formatLiteralForWhere(raw: string, op: VisualWhereOp): string {
  const trimmed = raw.trim();
  if (op === 'IN') {
    const inner = trimmed.replace(/^\((.*)\)$/, '$1');
    const items = inner
      .split(/[,\r\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((item) => {
        if (QUOTED_LITERAL_RE.test(item) || NUMERIC_LITERAL_RE.test(item)) return item;
        return `'${item.replace(/'/g, "''")}'`;
      });
    return items.length > 0 ? `(${items.join(', ')})` : '(NULL)';
  }
  if (NUMERIC_LITERAL_RE.test(trimmed)) return trimmed;
  if (QUOTED_LITERAL_RE.test(trimmed)) return trimmed;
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

export function formatLiteralForSet(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toUpperCase() === 'NULL') return 'NULL';
  if (NUMERIC_LITERAL_RE.test(trimmed)) return trimmed;
  if (QUOTED_LITERAL_RE.test(trimmed)) return trimmed;
  return `'${trimmed.replace(/'/g, "''")}'`;
}

/** A SET row is usable once its column, and its source column in 'column' mode, are chosen. */
export function isUpdateAssignmentReady(
  a: VisualUpdateAssignment,
  tables: VisualQueryTable[]
): boolean {
  if (!a.targetColumn) return false;
  if (a.mode !== 'column') return true;
  return Boolean(a.sourceColumn) && tables.some((t) => t.id === a.sourceTableId);
}

function buildUpdateRhs(
  dialect: DbDialect,
  a: VisualUpdateAssignment,
  tableMap: Map<string, VisualQueryTable>
): string {
  if (a.mode === 'column') {
    const srcTbl = a.sourceTableId ? tableMap.get(a.sourceTableId) : undefined;
    if (srcTbl && a.sourceColumn) {
      return `${quoteIdent(dialect, srcTbl.alias)}.${quoteIdent(dialect, a.sourceColumn)}`;
    }
    return 'NULL';
  }
  if (a.mode === 'expression') {
    return a.value.trim() || 'NULL';
  }
  return formatLiteralForSet(a.value);
}

function tableSource(dialect: DbDialect, t: VisualQueryTable): string {
  return t.subquery ? `(\n${t.subquery.sql}\n)` : qualifyObject(dialect, t.schema, t.name);
}

function buildJoinLines(
  dialect: DbDialect,
  baseTable: VisualQueryTable,
  tables: VisualQueryTable[],
  joins: VisualQueryJoin[],
  tableMap: Map<string, VisualQueryTable>
): string[] {
  const joinedAt = new Map<string, number>([[baseTable.id, -1]]);
  const lines: Array<{ head: string; conditions: string[] }> = [];
  const add = (joinType: string, table: VisualQueryTable): void => {
    joinedAt.set(table.id, lines.length);
    lines.push({
      head: `${joinType} JOIN ${tableSource(dialect, table)} ${quoteIdent(dialect, table.alias)}`,
      conditions: [],
    });
  };

  const pending = joins.filter((j) => tableMap.has(j.leftTableId) && tableMap.has(j.rightTableId));
  while (pending.length > 0) {
    // A join can only be written once one of its two tables is already part of the statement
    const next = pending.findIndex((j) => joinedAt.has(j.leftTableId) || joinedAt.has(j.rightTableId));
    const [j] = pending.splice(Math.max(next, 0), 1);
    const left = tableMap.get(j.leftTableId)!;
    const right = tableMap.get(j.rightTableId)!;
    if (next === -1) add('CROSS', left);
    if (!joinedAt.has(right.id)) add(j.joinType, right);
    else if (!joinedAt.has(left.id)) add(j.joinType, left);
    // When both are present already, this is one more condition for the later of the two
    const line = lines[Math.max(joinedAt.get(left.id)!, joinedAt.get(right.id)!)];
    line?.conditions.push(
      `${quoteIdent(dialect, left.alias)}.${quoteIdent(dialect, j.leftCol)} = ${quoteIdent(
        dialect,
        right.alias
      )}.${quoteIdent(dialect, j.rightCol)}`
    );
  }

  for (const table of tables) {
    if (!joinedAt.has(table.id)) add('CROSS', table);
  }
  return lines.map(({ head, conditions }) =>
    conditions.length > 0 ? `${head}\n  ON ${conditions.join('\n  AND ')}` : head
  );
}

function buildWhereParts(
  dialect: DbDialect,
  wheres: VisualQueryWhere[],
  tableMap: Map<string, VisualQueryTable>
): string[] {
  return wheres
    .filter((w) => w.column && tableMap.has(w.tableId))
    .map((w, idx) => {
      const tbl = tableMap.get(w.tableId)!;
      const colRef = `${quoteIdent(dialect, tbl.alias)}.${quoteIdent(dialect, w.column)}`;
      const cond =
        w.op === 'IS NULL' || w.op === 'IS NOT NULL'
          ? `${colRef} ${w.op}`
          : `${colRef} ${w.op} ${formatLiteralForWhere(w.value, w.op)}`;
      return idx === 0 ? cond : `${w.logic} ${cond}`;
    });
}

/** UPDATE ... FROM lists joined tables in WHERE, so every join there behaves as INNER. */
function usesUpdateFromSyntax(dialect: DbDialect): boolean {
  return dialect !== 'mysql' && dialect !== 'mssql';
}

/** Generates a read-only SELECT preview (Old vs New) for a Visual UPDATE spec. */
export function buildVisualUpdatePreviewSql(spec: VisualQuerySpec): string {
  if (spec.tables.length === 0) {
    return '-- Add at least one table from the left panel to preview impact.';
  }
  const { dialect } = spec;
  const tableMap = new Map<string, VisualQueryTable>(spec.tables.map((t) => [t.id, t]));
  const targetTable =
    (spec.updateTargetTableId ? tableMap.get(spec.updateTargetTableId) : undefined) ??
    spec.tables[0];
  const assignments = (spec.updateAssignments ?? []).filter((a) =>
    isUpdateAssignmentReady(a, spec.tables)
  );
  // Preview must match exactly the rows the generated UPDATE will touch
  const effectiveJoins = usesUpdateFromSyntax(dialect)
    ? spec.joins.map((j) => ({ ...j, joinType: 'INNER' as const }))
    : spec.joins;
  const joinLines = buildJoinLines(dialect, targetTable, spec.tables, effectiveJoins, tableMap);
  const whereParts = buildWhereParts(dialect, spec.wheres, tableMap);

  const selectItems =
    assignments.length > 0
      ? assignments.flatMap((a) => {
          const oldRef = `${quoteIdent(dialect, targetTable.alias)}.${quoteIdent(dialect, a.targetColumn)}`;
          const newExpr = buildUpdateRhs(dialect, a, tableMap);
          return [
            `  ${oldRef} AS ${quoteIdent(dialect, `${a.targetColumn}_old`)}`,
            `  ${newExpr} AS ${quoteIdent(dialect, `${a.targetColumn}_new`)}`,
          ];
        })
      : [`  ${quoteIdent(dialect, targetTable.alias)}.*`];

  const topClause = dialect === 'mssql' ? 'TOP 100 ' : '';
  const lines: string[] = [
    `SELECT ${topClause}`.trimEnd(),
    selectItems.join(',\n'),
    `FROM ${tableSource(dialect, targetTable)} ${quoteIdent(
      dialect,
      targetTable.alias
    )}`,
    ...joinLines,
  ];
  if (whereParts.length > 0) {
    lines.push(`WHERE ${whereParts.join('\n  ')}`);
  }
  if (dialect !== 'mssql') {
    lines.push(buildLimitClause(dialect, 100));
  }
  return `${lines.join('\n')};`;
}

/** Generates dialect-aware SQL from a VisualQuerySpec. */
export function buildVisualQuerySql(spec: VisualQuerySpec): string {
  if (spec.tables.length === 0) {
    return '-- Add at least one table from the left panel to build a query.';
  }

  const { dialect } = spec;
  const tableMap = new Map<string, VisualQueryTable>(spec.tables.map((t) => [t.id, t]));

  if (spec.mode === 'update') {
    const targetTable =
      (spec.updateTargetTableId ? tableMap.get(spec.updateTargetTableId) : undefined) ??
      spec.tables[0];
    const assignments = spec.updateAssignments ?? [];
    if (assignments.length === 0) {
      return '-- Add at least one SET field to generate the UPDATE statement.';
    }
    // Leaving the row out instead would run an UPDATE that misses a field the user added
    if (!assignments.every((a) => isUpdateAssignmentReady(a, spec.tables))) {
      return '-- Choose a column in every SET row to generate the UPDATE statement.';
    }
    const joinLines = buildJoinLines(dialect, targetTable, spec.tables, spec.joins, tableMap);
    const whereParts = buildWhereParts(dialect, spec.wheres, tableMap);

    if (dialect === 'mysql') {
      const setItems = assignments.map(
        (a) =>
          `  ${quoteIdent(dialect, targetTable.alias)}.${quoteIdent(dialect, a.targetColumn)} = ${buildUpdateRhs(
            dialect,
            a,
            tableMap
          )}`
      );
      const lines: string[] = [
        `UPDATE ${tableSource(dialect, targetTable)} ${quoteIdent(
          dialect,
          targetTable.alias
        )}`,
        ...joinLines,
        'SET',
        setItems.join(',\n'),
      ];
      if (whereParts.length > 0) lines.push(`WHERE ${whereParts.join('\n  ')}`);
      return `${lines.join('\n')};`;
    }

    if (dialect === 'mssql') {
      const setItems = assignments.map(
        (a) =>
          `  ${quoteIdent(dialect, a.targetColumn)} = ${buildUpdateRhs(dialect, a, tableMap)}`
      );
      const lines: string[] = [
        `UPDATE ${quoteIdent(dialect, targetTable.alias)}`,
        'SET',
        setItems.join(',\n'),
        `FROM ${tableSource(dialect, targetTable)} ${quoteIdent(
          dialect,
          targetTable.alias
        )}`,
        ...joinLines,
      ];
      if (whereParts.length > 0) lines.push(`WHERE ${whereParts.join('\n  ')}`);
      return `${lines.join('\n')};`;
    }

    // PostgreSQL / SQLite / DuckDB / generic SQL UPDATE ... FROM
    const setItems = assignments.map(
      (a) => `  ${quoteIdent(dialect, a.targetColumn)} = ${buildUpdateRhs(dialect, a, tableMap)}`
    );
    const otherTables = spec.tables.filter((t) => t.id !== targetTable.id);
    // SQLite accepts an alias here only with AS, Oracle only without it
    const as = dialect === 'sqlite' ? 'AS ' : '';
    const lines: string[] = [
      `UPDATE ${tableSource(dialect, targetTable)} ${as}${quoteIdent(
        dialect,
        targetTable.alias
      )}`,
      'SET',
      setItems.join(',\n'),
    ];
    if (otherTables.length > 0) {
      const fromTables = otherTables.map(
        (t) => `${tableSource(dialect, t)} ${quoteIdent(dialect, t.alias)}`
      );
      lines.push(`FROM ${fromTables.join(', ')}`);
      const joinConds = spec.joins
        .map((j) => {
          const left = tableMap.get(j.leftTableId);
          const right = tableMap.get(j.rightTableId);
          if (!left || !right) return null;
          return `${quoteIdent(dialect, left.alias)}.${quoteIdent(dialect, j.leftCol)} = ${quoteIdent(
            dialect,
            right.alias
          )}.${quoteIdent(dialect, j.rightCol)}`;
        })
        .filter((v): v is string => v !== null);
      const conditions = [...joinConds];
      if (whereParts.length > 0) {
        const filter = whereParts.join('\n  ');
        // Without parentheses an OR filter would escape the join conditions
        conditions.push(joinConds.length > 0 && whereParts.length > 1 ? `(${filter})` : filter);
      }
      if (conditions.length > 0) lines.push(`WHERE ${conditions.join('\n  AND ')}`);
      if (spec.joins.some((j) => j.joinType !== 'INNER')) {
        lines.unshift('-- Note: LEFT/RIGHT joins act as INNER JOIN in UPDATE ... FROM.');
      }
    } else if (whereParts.length > 0) {
      lines.push(`WHERE ${whereParts.join('\n  ')}`);
    }
    return `${lines.join('\n')};`;
  }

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
            const expr = col.agg ? `${col.agg}(${col.column === '*' ? '*' : ref})` : ref;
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
  const fromLine = `FROM ${tableSource(dialect, baseTable)} ${quoteIdent(
    dialect,
    baseTable.alias
  )}`;

  const joinLines = buildJoinLines(dialect, baseTable, spec.tables, spec.joins, tableMap);
  const whereParts = buildWhereParts(dialect, spec.wheres, tableMap);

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
    lines.push(buildLimitClause(dialect, Math.floor(spec.limit!)));
  }

  return `${lines.join('\n')};`;
}
