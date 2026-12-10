import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  ConnectionEnvironment,
  DbDialect,
} from './types';

export interface MultiDbTargetSpec {
  connectionId: string;
  database: string;
}

export interface MultiDbTargetOutcome {
  targetKey: string;
  label: string;
  connectionId: string;
  connectionName: string;
  database: string;
  dialect: DbDialect;
  environment?: ConnectionEnvironment;
  elapsedMs: number;
  affectedRows: number;
  resultSet: BatchResultSet | null;
  error?: string;
}

export interface SchemaColumnDiff {
  column: string;
  kind: 'only_left' | 'only_right' | 'type_mismatch';
  leftType?: string;
  rightType?: string;
}

export type RowDiffStatus = 'identical' | 'modified' | 'only_left' | 'only_right';

export interface ComparedRowEntry {
  status: RowDiffStatus;
  keyLabel: string;
  changedColumns: string[];
  leftValuesByCol: Record<string, CellValue>;
  rightValuesByCol: Record<string, CellValue>;
}

export interface MultiDbComparisonReport {
  left: MultiDbTargetOutcome;
  right: MultiDbTargetOutcome;
  unifiedColumns: ColumnMeta[];
  commonColumnNames: string[];
  keyColumns: string[];
  schemaDiffs: SchemaColumnDiff[];
  rows: ComparedRowEntry[];
  counts: {
    identical: number;
    modified: number;
    onlyLeft: number;
    onlyRight: number;
    total: number;
  };
}

function normalizeCellForCompare(val: CellValue): string {
  if (val === null || val === undefined) return '\u0000NULL';
  if (typeof val === 'boolean') return val ? '1' : '0';
  if (typeof val === 'number') return String(val);
  return String(val);
}

function detectBestKeyColumns(
  leftSet: BatchResultSet,
  rightSet: BatchResultSet,
  commonCols: string[],
  explicitKeys?: string[]
): string[] {
  if (explicitKeys && explicitKeys.length > 0) {
    const valid = explicitKeys.filter((k) =>
      commonCols.some((c) => c.toLowerCase() === k.toLowerCase())
    );
    if (valid.length > 0) return valid;
  }

  // 1. Formal Primary Key columns present in both sets
  const pkCols = leftSet.columns
    .filter((c) => c.isPrimaryKey && commonCols.some((cc) => cc.toLowerCase() === c.name.toLowerCase()))
    .map((c) => c.name);
  if (pkCols.length > 0) {
    return pkCols;
  }

  // 2. Check common key-like first column (id, code, *_id, *_code) if values are unique in both sets
  const candidateCols = [
    ...commonCols.filter((c) => /^(id|code|uuid|key)$/i.test(c)),
    ...commonCols.filter((c) => /(_id|_code|id|code)$/i.test(c)),
    ...(commonCols.length > 0 ? [commonCols[0]] : []),
  ];
  const seenTested = new Set<string>();

  const isUniqueInSet = (rs: BatchResultSet, colName: string): boolean => {
    if (rs.rows.length === 0) return true;
    const idx = rs.columns.findIndex((c) => c.name.toLowerCase() === colName.toLowerCase());
    if (idx < 0) return false;
    const seen = new Set<string>();
    for (const row of rs.rows) {
      const v = row[idx];
      if (v === null || v === undefined) return false;
      const s = normalizeCellForCompare(v);
      if (seen.has(s)) return false;
      seen.add(s);
    }
    return true;
  };

  for (const cand of candidateCols) {
    const lower = cand.toLowerCase();
    if (seenTested.has(lower)) continue;
    seenTested.add(lower);
    if (isUniqueInSet(leftSet, cand) && isUniqueInSet(rightSet, cand)) {
      return [cand];
    }
  }

  // 3. Fallback: use all common columns (full-row tuple identity)
  return commonCols;
}

function rowToMap(rs: BatchResultSet, row: CellValue[]): Record<string, CellValue> {
  const rec: Record<string, CellValue> = {};
  for (let i = 0; i < rs.columns.length; i++) {
    rec[rs.columns[i].name] = row[i] ?? null;
  }
  return rec;
}

export function compareMultiDbResults(
  left: MultiDbTargetOutcome,
  right: MultiDbTargetOutcome,
  explicitKeyColumns?: string[]
): MultiDbComparisonReport {
  const leftSet: BatchResultSet = left.resultSet ?? {
    index: 0,
    columns: [],
    rows: [],
    truncated: false,
    elapsedMs: 0,
  };
  const rightSet: BatchResultSet = right.resultSet ?? {
    index: 0,
    columns: [],
    rows: [],
    truncated: false,
    elapsedMs: 0,
  };

  const rightColByLower = new Map<string, ColumnMeta>();
  for (const rc of rightSet.columns) {
    rightColByLower.set(rc.name.toLowerCase(), rc);
  }
  const leftColByLower = new Map<string, ColumnMeta>();
  for (const lc of leftSet.columns) {
    leftColByLower.set(lc.name.toLowerCase(), lc);
  }

  const unifiedColumns: ColumnMeta[] = [];
  const commonColumnNames: string[] = [];
  const schemaDiffs: SchemaColumnDiff[] = [];

  for (const lc of leftSet.columns) {
    unifiedColumns.push(lc);
    const rc = rightColByLower.get(lc.name.toLowerCase());
    if (!rc) {
      schemaDiffs.push({
        column: lc.name,
        kind: 'only_left',
        leftType: lc.dataType,
      });
    } else {
      commonColumnNames.push(lc.name);
      if (lc.dataType.trim().toLowerCase() !== rc.dataType.trim().toLowerCase()) {
        schemaDiffs.push({
          column: lc.name,
          kind: 'type_mismatch',
          leftType: lc.dataType,
          rightType: rc.dataType,
        });
      }
    }
  }

  for (const rc of rightSet.columns) {
    if (!leftColByLower.has(rc.name.toLowerCase())) {
      unifiedColumns.push(rc);
      schemaDiffs.push({
        column: rc.name,
        kind: 'only_right',
        rightType: rc.dataType,
      });
    }
  }

  const keyColumns = detectBestKeyColumns(
    leftSet,
    rightSet,
    commonColumnNames,
    explicitKeyColumns
  );

  const buildKey = (rec: Record<string, CellValue>): { id: string; label: string } => {
    const rawParts = keyColumns.map((k) => {
      const hit = Object.keys(rec).find((rk) => rk.toLowerCase() === k.toLowerCase());
      const v = hit ? rec[hit] : null;
      return { norm: normalizeCellForCompare(v), text: v === null || v === undefined ? 'NULL' : String(v) };
    });
    return {
      id: rawParts.map((p) => p.norm).join('\u0001'),
      label: rawParts.map((p) => p.text).join(' · '),
    };
  };

  // Use queues per key so duplicate rows (when keyless) still pair 1-to-1 accurately!
  const rightBuckets = new Map<string, Array<{ label: string; rec: Record<string, CellValue> }>>();
  for (const rRow of rightSet.rows) {
    const rec = rowToMap(rightSet, rRow);
    const k = buildKey(rec);
    const arr = rightBuckets.get(k.id);
    if (arr) arr.push({ label: k.label, rec });
    else rightBuckets.set(k.id, [{ label: k.label, rec }]);
  }

  const rows: ComparedRowEntry[] = [];
  let identical = 0;
  let modified = 0;
  let onlyLeft = 0;
  let onlyRight = 0;

  for (const lRow of leftSet.rows) {
    const lRec = rowToMap(leftSet, lRow);
    const k = buildKey(lRec);
    const bucket = rightBuckets.get(k.id);
    const matchedRight = bucket && bucket.length > 0 ? bucket.shift()! : null;

    if (!matchedRight) {
      onlyLeft++;
      rows.push({
        status: 'only_left',
        keyLabel: k.label,
        changedColumns: [],
        leftValuesByCol: lRec,
        rightValuesByCol: {},
      });
      continue;
    }

    const rRec = matchedRight.rec;
    const changedCols: string[] = [];
    for (const colName of commonColumnNames) {
      const rActualKey =
        Object.keys(rRec).find((rk) => rk.toLowerCase() === colName.toLowerCase()) ?? colName;
      const lv = lRec[colName] ?? null;
      const rv = rRec[rActualKey] ?? null;
      if (normalizeCellForCompare(lv) !== normalizeCellForCompare(rv)) {
        changedCols.push(colName);
      }
    }

    if (changedCols.length === 0) {
      identical++;
      rows.push({
        status: 'identical',
        keyLabel: k.label,
        changedColumns: [],
        leftValuesByCol: lRec,
        rightValuesByCol: rRec,
      });
    } else {
      modified++;
      rows.push({
        status: 'modified',
        keyLabel: k.label,
        changedColumns: changedCols,
        leftValuesByCol: lRec,
        rightValuesByCol: rRec,
      });
    }
  }

  for (const leftoverList of rightBuckets.values()) {
    for (const item of leftoverList) {
      onlyRight++;
      rows.push({
        status: 'only_right',
        keyLabel: item.label,
        changedColumns: [],
        leftValuesByCol: {},
        rightValuesByCol: item.rec,
      });
    }
  }

  // Sort differences first (modified -> only_left -> only_right -> identical) for instant visual triage!
  const statusRank: Record<RowDiffStatus, number> = {
    modified: 0,
    only_left: 1,
    only_right: 2,
    identical: 3,
  };
  rows.sort((a, b) => statusRank[a.status] - statusRank[b.status]);

  return {
    left,
    right,
    unifiedColumns,
    commonColumnNames,
    keyColumns,
    schemaDiffs,
    rows,
    counts: {
      identical,
      modified,
      onlyLeft,
      onlyRight,
      total: rows.length,
    },
  };
}

export function buildDiffExportResultSet(
  report: MultiDbComparisonReport,
  filter: 'all' | 'diffs' | RowDiffStatus = 'diffs'
): BatchResultSet {
  const filtered = report.rows.filter((r) => {
    if (filter === 'all') return true;
    if (filter === 'diffs') return r.status !== 'identical';
    return r.status === filter;
  });

  const statusText = (s: RowDiffStatus): string => {
    switch (s) {
      case 'modified':
        return 'MODIFIED';
      case 'only_left':
        return `ONLY IN ${report.left.database}`;
      case 'only_right':
        return `ONLY IN ${report.right.database}`;
      case 'identical':
        return 'IDENTICAL';
    }
  };

  const columns: ColumnMeta[] = [
    { name: '_diff_status', dataType: 'varchar' },
    ...report.unifiedColumns,
  ];

  const rows: CellValue[][] = filtered.map((entry) => {
    const cells: CellValue[] = [statusText(entry.status)];
    for (const col of report.unifiedColumns) {
      const lv = entry.leftValuesByCol[col.name];
      const rKey =
        Object.keys(entry.rightValuesByCol).find(
          (rk) => rk.toLowerCase() === col.name.toLowerCase()
        ) ?? col.name;
      const rv = entry.rightValuesByCol[rKey];

      if (entry.status === 'only_left') {
        cells.push(lv ?? null);
      } else if (entry.status === 'only_right') {
        cells.push(rv ?? null);
      } else if (entry.changedColumns.includes(col.name)) {
        cells.push(`${lv ?? 'NULL'} -> ${rv ?? 'NULL'}`);
      } else {
        cells.push(lv ?? rv ?? null);
      }
    }
    return cells;
  });

  return {
    index: 0,
    columns,
    rows,
    truncated: false,
    elapsedMs: report.left.elapsedMs + report.right.elapsedMs,
  };
}

export function buildMissingRowsResultSet(
  report: MultiDbComparisonReport,
  side: 'only_left' | 'only_right'
): BatchResultSet {
  const sourceSet = side === 'only_left' ? report.left.resultSet : report.right.resultSet;
  const cols = sourceSet?.columns ?? report.unifiedColumns;
  const matching = report.rows.filter((r) => r.status === side);

  const rows: CellValue[][] = matching.map((entry) => {
    const map = side === 'only_left' ? entry.leftValuesByCol : entry.rightValuesByCol;
    return cols.map((c) => {
      const k = Object.keys(map).find((mk) => mk.toLowerCase() === c.name.toLowerCase()) ?? c.name;
      return map[k] ?? null;
    });
  });

  return {
    index: 0,
    columns: cols,
    rows,
    sourceTable: sourceSet?.sourceTable,
    truncated: false,
    elapsedMs: 0,
  };
}
