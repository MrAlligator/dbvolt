import { formatResultSetSqlInsert } from './export-formatters';
import { qualifyObject, quoteIdent } from './sql-mutations';
import type { BatchResultSet, CellValue, ColumnMeta, DbDialect } from './types';

export interface ColumnMappingEntry {
  sourceCol: string;
  targetCol: string;
  enabled: boolean;
}

function formatLiteral(val: CellValue, dialect: DbDialect): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'NULL';
  }
  if (typeof val === 'boolean') {
    if (dialect === 'postgres') return val ? 'TRUE' : 'FALSE';
    return val ? '1' : '0';
  }
  return `'${String(val).replace(/'/g, "''")}'`;
}

function normalizeCellKey(val: CellValue): string {
  if (val === null || val === undefined) return '__NULL__';
  if (typeof val === 'boolean') return val ? '1' : '0';
  return String(val);
}

/** Auto-maps source columns to target columns case-insensitively by name. */
export function autoMapColumns(
  sourceCols: ColumnMeta[],
  targetCols: ColumnMeta[]
): ColumnMappingEntry[] {
  const targetByLower = new Map<string, string>();
  for (const tc of targetCols) {
    targetByLower.set(tc.name.toLowerCase(), tc.name);
  }
  return sourceCols.map((sc) => {
    const matched = targetByLower.get(sc.name.toLowerCase()) ?? '';
    return {
      sourceCol: sc.name,
      targetCol: matched,
      enabled: Boolean(matched),
    };
  });
}

/** Builds chunked INSERT statements for transferring rows to a target table. */
export function buildTransferInsertStatements(opts: {
  targetDialect: DbDialect;
  targetSchema: string;
  targetTable: string;
  targetColumns: string[];
  rows: CellValue[][];
  batchSize?: number;
}): string[] {
  if (opts.rows.length === 0 || opts.targetColumns.length === 0) return [];
  const batchSize = Math.max(1, opts.batchSize ?? 100);
  const tableName =
    opts.targetDialect === 'sqlite'
      ? opts.targetTable
      : `${opts.targetSchema}.${opts.targetTable}`;

  const statements: string[] = [];
  for (let i = 0; i < opts.rows.length; i += batchSize) {
    const chunk = opts.rows.slice(i, i + batchSize);
    const rs: BatchResultSet = {
      index: 0,
      columns: opts.targetColumns.map((name) => ({ name, dataType: 'text' })),
      rows: chunk,
      truncated: false,
      elapsedMs: 0,
    };
    statements.push(
      formatResultSetSqlInsert(rs, {
        dialect: opts.targetDialect,
        tableName,
        batchSize,
      })
    );
  }
  return statements;
}

/** Computes INSERT and UPDATE statements to synchronize target rows with source rows by PK. */
export function buildSyncDiffStatements(opts: {
  targetDialect: DbDialect;
  targetSchema: string;
  targetTable: string;
  pkColumns: string[];
  mappedColumns: string[];
  sourceRows: CellValue[][];
  targetRows: CellValue[][];
}): {
  statements: string[];
  summary: { toInsert: number; toUpdate: number; unchanged: number };
} {
  const {
    targetDialect,
    targetSchema,
    targetTable,
    pkColumns,
    mappedColumns,
    sourceRows,
    targetRows,
  } = opts;

  if (mappedColumns.length === 0 || pkColumns.length === 0) {
    return {
      statements: [],
      summary: { toInsert: 0, toUpdate: 0, unchanged: 0 },
    };
  }

  const colIndex = new Map<string, number>();
  mappedColumns.forEach((c, idx) => colIndex.set(c.toLowerCase(), idx));

  const pkIndices = pkColumns
    .map((pk) => colIndex.get(pk.toLowerCase()) ?? -1)
    .filter((i) => i >= 0);

  if (pkIndices.length === 0) {
    return {
      statements: [],
      summary: { toInsert: 0, toUpdate: 0, unchanged: 0 },
    };
  }

  const pkSet = new Set(pkIndices);
  const nonPkIndices = mappedColumns
    .map((_, idx) => idx)
    .filter((idx) => !pkSet.has(idx));

  const buildRowKey = (row: CellValue[]): string =>
    pkIndices.map((idx) => normalizeCellKey(row[idx] ?? null)).join('\u0001');

  const targetByKey = new Map<string, CellValue[]>();
  for (const tr of targetRows) {
    targetByKey.set(buildRowKey(tr), tr);
  }

  const rowsToInsert: CellValue[][] = [];
  const updateStatements: string[] = [];
  let unchanged = 0;

  const qualified = qualifyObject(targetDialect, targetSchema, targetTable);

  for (const sr of sourceRows) {
    const key = buildRowKey(sr);
    const existing = targetByKey.get(key);
    if (!existing) {
      rowsToInsert.push(sr);
      continue;
    }

    const changedAssignments: string[] = [];
    for (const idx of nonPkIndices) {
      const sVal = sr[idx] ?? null;
      const tVal = existing[idx] ?? null;
      if (normalizeCellKey(sVal) !== normalizeCellKey(tVal)) {
        changedAssignments.push(
          `${quoteIdent(targetDialect, mappedColumns[idx])} = ${formatLiteral(sVal, targetDialect)}`
        );
      }
    }

    if (changedAssignments.length === 0) {
      unchanged++;
      continue;
    }

    const whereConds = pkIndices
      .map((idx) => {
        const col = quoteIdent(targetDialect, mappedColumns[idx]);
        const val = sr[idx] ?? null;
        return val === null || val === undefined
          ? `${col} IS NULL`
          : `${col} = ${formatLiteral(val, targetDialect)}`;
      })
      .join(' AND ');

    updateStatements.push(
      `UPDATE ${qualified} SET ${changedAssignments.join(', ')} WHERE ${whereConds};`
    );
  }

  const insertStatements = buildTransferInsertStatements({
    targetDialect,
    targetSchema,
    targetTable,
    targetColumns: mappedColumns,
    rows: rowsToInsert,
  });

  return {
    statements: [...insertStatements, ...updateStatements],
    summary: {
      toInsert: rowsToInsert.length,
      toUpdate: updateStatements.length,
      unchanged,
    },
  };
}
