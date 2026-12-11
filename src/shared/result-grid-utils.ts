import type { CellValue, ColumnMeta, UiFontScale } from './types';

export const MAX_AUTO_RESULT_ROWS = 10;

export function getResultRowHeight(fontScale: UiFontScale): number {
  switch (fontScale) {
    case 'compact':
      return 29;
    case 'large':
      return 35;
    case 'xlarge':
      return 38;
    default:
      return 32;
  }
}

export function computeResultViewportHeight(opts: {
  rowCount: number;
  fontScale: UiFontScale;
  hasHorizontalOverflow: boolean;
  headerHeight?: number;
}): { viewportHeightPx: number; cappedAtMaxRows: boolean } {
  const headerHeight = opts.headerHeight ?? 36;
  const rowHeight = getResultRowHeight(opts.fontScale);
  const scrollbarAllowance = opts.hasHorizontalOverflow ? 9 : 0;
  if (opts.rowCount <= 0) {
    return {
      viewportHeightPx: Math.max(72, headerHeight + 36 + scrollbarAllowance),
      cappedAtMaxRows: false,
    };
  }
  const cappedAtMaxRows = opts.rowCount > MAX_AUTO_RESULT_ROWS;
  const visibleRows = Math.min(MAX_AUTO_RESULT_ROWS, opts.rowCount);
  return {
    viewportHeightPx: headerHeight + visibleRows * rowHeight + scrollbarAllowance,
    cappedAtMaxRows,
  };
}

export type ResultValueCategory =
  | 'null'
  | 'number'
  | 'boolean'
  | 'date'
  | 'json'
  | 'string';

export type ResultSortState = {
  colIdx: number;
  dir: 'asc' | 'desc';
} | null;

export interface SelectionAggregates {
  count: number;
  nonNullCount: number;
  nullCount: number;
  numericCount: number;
  sum: number | null;
  avg: number | null;
  min: number | null;
  max: number | null;
}

const NUMERIC_TYPE_RE =
  /^(?:int|int2|int4|int8|bigint|smallint|tinyint|mediumint|integer|decimal|numeric|float|float4|float8|double|real|money|smallmoney|serial|bigserial)\b/i;

const BOOLEAN_TYPE_RE = /^(?:bit|bool|boolean)\b/i;

const DATE_TYPE_RE =
  /^(?:date|datetime|datetime2|datetimeoffset|smalldatetime|time|timetz|timestamp|timestamptz|year)\b/i;

const ISO_DATE_VALUE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?/;

export function formatCompactDataType(rawType: string): string {
  const t = (rawType || '').trim();
  if (!t) return '';
  const lower = t.toLowerCase();
  if (lower === 'sql_variant') return 'variant';
  if (lower.startsWith('character varying')) {
    return t.replace(/^character varying/i, 'varchar');
  }
  if (lower.startsWith('timestamp without time zone')) {
    return 'timestamp';
  }
  if (lower.startsWith('timestamp with time zone')) {
    return 'timestamptz';
  }
  if (lower.startsWith('double precision')) {
    return 'double';
  }
  return lower;
}

export function isNumericColumnType(dataType: string): boolean {
  return NUMERIC_TYPE_RE.test((dataType || '').trim());
}

export function classifyResultCellValue(
  val: CellValue,
  dataType: string
): ResultValueCategory {
  if (val === null || val === undefined) {
    return 'null';
  }
  const dt = (dataType || '').trim().toLowerCase();
  if (typeof val === 'boolean' || BOOLEAN_TYPE_RE.test(dt)) {
    return 'boolean';
  }
  if (typeof val === 'number' || NUMERIC_TYPE_RE.test(dt)) {
    if (typeof val === 'number' || /^-?\d+(?:\.\d+)?$/.test(String(val).trim())) {
      return 'number';
    }
  }
  if (DATE_TYPE_RE.test(dt)) {
    return 'date';
  }
  const str = String(val).trim();
  if (dt === 'json' || dt === 'jsonb') {
    return 'json';
  }
  if (
    str.length >= 2 &&
    ((str.startsWith('{') && str.endsWith('}')) ||
      (str.startsWith('[') && str.endsWith(']')))
  ) {
    try {
      const parsed = JSON.parse(str);
      if (parsed !== null && typeof parsed === 'object') {
        return 'json';
      }
    } catch {
      // Not valid JSON
    }
  }
  if (ISO_DATE_VALUE_RE.test(str)) {
    return 'date';
  }
  return 'string';
}

export function computeAutoColumnWidths(
  columns: ColumnMeta[],
  rows: CellValue[][],
  opts?: { sampleLimit?: number; minWidth?: number; maxWidth?: number }
): number[] {
  const sampleLimit = opts?.sampleLimit ?? 100;
  const minWidth = opts?.minWidth ?? 64;
  const maxWidth = opts?.maxWidth ?? 340;
  const sampleCount = Math.min(rows.length, sampleLimit);

  return columns.map((col, colIdx) => {
    const compactType = formatCompactDataType(col.dataType);
    const iconAllowance = (col.isPrimaryKey ? 16 : 0) + (col.foreignKey ? 16 : 0);
    // Header width needs room for column name + short type badge + sort icon + padding
    const headerEstimate = Math.ceil(
      col.name.length * 7.8 +
        Math.min(compactType.length, 10) * 5.6 +
        iconAllowance +
        30
    );

    let maxDataChars = 0;
    for (let r = 0; r < sampleCount; r++) {
      const cell = rows[r]?.[colIdx];
      if (cell === null || cell === undefined) {
        if (maxDataChars < 4) maxDataChars = 4;
        continue;
      }
      const firstLine = String(cell).split(/\r?\n/, 1)[0] ?? '';
      if (firstLine.length > maxDataChars) {
        maxDataChars = firstLine.length;
      }
    }

    const fkBtnAllowance = col.foreignKey ? 20 : 0;
    const dataEstimate = Math.ceil(maxDataChars * 7.6 + 24 + fkBtnAllowance);
    const isNum = isNumericColumnType(col.dataType);

    // Keep short numeric ID columns crisp instead of inflating excessively
    const raw = Math.max(headerEstimate, dataEstimate);
    if (isNum && maxDataChars <= 8 && col.name.length <= 6) {
      return Math.max(minWidth, Math.min(raw, 108));
    }
    return Math.max(minWidth, Math.min(raw, maxWidth));
  });
}

export function computeFullFitColumnWidth(
  column: ColumnMeta,
  rows: CellValue[][],
  colIdx: number,
  maxWidth = 520
): number {
  const sampleLimit = Math.min(rows.length, 1000);
  const compactType = formatCompactDataType(column.dataType);
  let width = Math.ceil(
    column.name.length * 7.8 + Math.min(compactType.length, 12) * 5.8 + 44
  );

  for (let r = 0; r < sampleLimit; r++) {
    const cell = rows[r]?.[colIdx];
    if (cell === null || cell === undefined) continue;
    const firstLine = String(cell).split(/\r?\n/, 1)[0] ?? '';
    const est = Math.ceil(firstLine.length * 7.7 + (column.foreignKey ? 44 : 26));
    if (est > width) width = est;
  }

  return Math.max(64, Math.min(width, maxWidth));
}

function compareCells(a: CellValue, b: CellValue, isNumericCol: boolean): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1; // Push NULLs last cleanly
  if (b === null || b === undefined) return -1;

  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return Number(a) - Number(b);
  }

  const sa = String(a);
  const sb = String(b);

  if (isNumericCol) {
    const na = Number(sa);
    const nb = Number(sb);
    if (Number.isFinite(na) && Number.isFinite(nb)) {
      if (na !== nb) return na - nb;
    }
  }

  return sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' });
}

export function filterAndSortResultRows(
  rows: CellValue[][],
  visibleColIndices: number[],
  columns: ColumnMeta[],
  filterText: string,
  sort: ResultSortState
): number[] {
  const rawTrimmed = filterText.trim();
  const indices: number[] = [];

  if (!rawTrimmed) {
    for (let i = 0; i < rows.length; i++) indices.push(i);
  } else {
    const checkCols =
      visibleColIndices.length > 0
        ? visibleColIndices
        : columns.map((_, idx) => idx);

    // Check column-scoped filter: `col=value` or `col!=value`
    const colOpMatch = rawTrimmed.match(/^([^=!]+?)\s*(!?=)\s*([\s\S]*)$/);
    const matchedColIdx = colOpMatch
      ? checkCols.find(
          (cIdx) =>
            columns[cIdx]?.name.toLowerCase() === colOpMatch[1].trim().toLowerCase()
        )
      : undefined;

    if (colOpMatch && matchedColIdx !== undefined) {
      const isNot = colOpMatch[2] === '!=';
      const needle = colOpMatch[3].trim().toLowerCase();
      for (let i = 0; i < rows.length; i++) {
        const val = rows[i][matchedColIdx];
        const text =
          val === null || val === undefined ? 'null' : String(val).trim().toLowerCase();
        const eqHit = text === needle;
        if (isNot ? !eqHit : eqHit) {
          indices.push(i);
        }
      }
    } else if (rawTrimmed.startsWith('!') && rawTrimmed.length > 1) {
      const needle = rawTrimmed.slice(1).trim().toLowerCase();
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        let anyHit = false;
        for (let c = 0; c < checkCols.length; c++) {
          const val = row[checkCols[c]];
          const text = val === null || val === undefined ? 'null' : String(val);
          if (text.toLowerCase().includes(needle)) {
            anyHit = true;
            break;
          }
        }
        if (!anyHit) indices.push(i);
      }
    } else {
      const query = rawTrimmed.toLowerCase();
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        let matched = false;
        for (let c = 0; c < checkCols.length; c++) {
          const val = row[checkCols[c]];
          const text = val === null || val === undefined ? 'null' : String(val);
          if (text.toLowerCase().includes(query)) {
            matched = true;
            break;
          }
        }
        if (matched) indices.push(i);
      }
    }
  }

  if (sort && sort.colIdx >= 0 && sort.colIdx < columns.length) {
    const colIdx = sort.colIdx;
    const mult = sort.dir === 'asc' ? 1 : -1;
    const isNum = isNumericColumnType(columns[colIdx]?.dataType ?? '');
    indices.sort((idxA, idxB) => {
      const va = rows[idxA]?.[colIdx] ?? null;
      const vb = rows[idxB]?.[colIdx] ?? null;
      if (va === null && vb === null) return idxA - idxB;
      if (va === null) return 1;
      if (vb === null) return -1;
      const cmp = compareCells(va, vb, isNum);
      return cmp !== 0 ? cmp * mult : idxA - idxB;
    });
  }

  return indices;
}

function parseSafeNumericForAggregate(val: CellValue): number | null {
  if (val === null || val === undefined || typeof val === 'boolean') {
    return null;
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  const s = String(val).trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(s)) {
    return null;
  }
  // Skip >53-bit integer strings (e.g. Snowflake BIGINT IDs) so float sum doesn't lose precision silently
  const intDigits = s.replace(/^-/, '').split('.')[0] ?? '';
  if (!s.includes('.') && intDigits.length >= 16) {
    const asBig = BigInt(s);
    if (
      asBig > BigInt(Number.MAX_SAFE_INTEGER) ||
      asBig < BigInt(Number.MIN_SAFE_INTEGER)
    ) {
      return null;
    }
  }
  const num = Number(s);
  return Number.isFinite(num) ? num : null;
}

export function computeSelectionAggregates(values: CellValue[]): SelectionAggregates {
  let nonNullCount = 0;
  let nullCount = 0;
  let numericCount = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;

  for (const v of values) {
    if (v === null || v === undefined) {
      nullCount++;
      continue;
    }
    nonNullCount++;
    const num = parseSafeNumericForAggregate(v);
    if (num !== null) {
      numericCount++;
      sum += num;
      if (num < min) min = num;
      if (num > max) max = num;
    }
  }

  if (numericCount === 0) {
    return {
      count: values.length,
      nonNullCount,
      nullCount,
      numericCount: 0,
      sum: null,
      avg: null,
      min: null,
      max: null,
    };
  }

  // Round floating-point tail noise (e.g. 0.1 + 0.2 = 0.30000000000000004)
  const cleanSum = Number(sum.toFixed(10));
  const cleanAvg = Number((sum / numericCount).toFixed(10));

  return {
    count: values.length,
    nonNullCount,
    nullCount,
    numericCount,
    sum: cleanSum,
    avg: cleanAvg,
    min,
    max,
  };
}

/** Formats selected or column values into a SQL `col IN (...)` clause, deduplicating non-null items. */
export function formatSqlInClause(values: CellValue[], columnName?: string): string {
  const seen = new Set<string>();
  const literals: string[] = [];

  for (const val of values) {
    if (val === null || val === undefined) continue;
    let literal: string;
    if (typeof val === 'number' && Number.isFinite(val)) {
      literal = String(val);
    } else if (typeof val === 'boolean') {
      literal = val ? '1' : '0';
    } else {
      literal = `'${String(val).replace(/'/g, "''")}'`;
    }
    if (!seen.has(literal)) {
      seen.add(literal);
      literals.push(literal);
    }
  }

  if (literals.length === 0) {
    return columnName ? `${columnName} IS NULL` : 'IN ()';
  }
  const inPart = `IN (${literals.join(', ')})`;
  return columnName ? `${columnName} IN (${literals.join(', ')})` : inPart;
}

/** Parses clipboard TSV/plain text into a 2D matrix for grid paste. */
export function parseClipboardGridValues(raw: string): string[][] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\n$/, '');
  if (normalized.length === 0) return [];
  return normalized.split('\n').map((line) => line.split('\t'));
}
