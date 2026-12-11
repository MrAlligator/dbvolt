import type { BatchResultSet, CellValue } from './types';

export interface ColumnProfile {
  colIndex: number;
  name: string;
  dataType: string;
  totalCount: number;
  nonNullCount: number;
  nullCount: number;
  nullPct: number;
  distinctCount: number;
  duplicateCount: number;
  uniquePct: number;
  emptyCount: number;
  isNumeric: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  sum?: number;
  avg?: number;
  median?: number;
  histogram: number[];
  topValues: Array<{ label: string; count: number; pct: number }>;
}

export interface ResultSetProfile {
  totalRows: number;
  totalCols: number;
  totalCells: number;
  nullCells: number;
  numericColCount: number;
  columns: ColumnProfile[];
}

export type ChartKind = 'bar' | 'line' | 'area' | 'pie';
export type ChartAggregation = 'sum' | 'count' | 'avg' | 'raw';
export type ChartSort = 'none' | 'desc' | 'asc';

export interface ChartSeriesResult {
  labels: string[];
  values: number[];
  totalValue: number;
  seriesLabel: string;
}

function toFiniteNumber(val: CellValue): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

export function profileResultSetColumns(result: BatchResultSet): ResultSetProfile {
  const totalRows = result.rows.length;
  const totalCols = result.columns.length;
  let nullCells = 0;
  let numericColCount = 0;

  const columns: ColumnProfile[] = result.columns.map((col, colIndex) => {
    let nullCount = 0;
    let emptyCount = 0;
    let minLen = Infinity;
    let maxLen = 0;
    const freq = new Map<string, number>();
    const nums: number[] = [];

    for (let r = 0; r < totalRows; r++) {
      const val = result.rows[r]?.[colIndex] ?? null;
      if (val === null || val === undefined) {
        nullCount++;
        nullCells++;
        continue;
      }
      const key = String(val);
      if (key.length === 0) {
        emptyCount++;
      }
      if (key.length < minLen) minLen = key.length;
      if (key.length > maxLen) maxLen = key.length;
      freq.set(key, (freq.get(key) ?? 0) + 1);
      const n = toFiniteNumber(val);
      if (n !== null) {
        nums.push(n);
      }
    }

    const nonNullCount = totalRows - nullCount;
    const isNumeric = nonNullCount > 0 && nums.length === nonNullCount;
    if (isNumeric) numericColCount++;
    const duplicateCount = Math.max(0, nonNullCount - freq.size);
    const uniquePct = nonNullCount > 0 ? (freq.size / nonNullCount) * 100 : 0;

    let min: number | undefined;
    let max: number | undefined;
    let sum: number | undefined;
    let avg: number | undefined;
    let median: number | undefined;
    const histogram: number[] = [];

    if (isNumeric && nums.length > 0) {
      const sorted = [...nums].sort((a, b) => a - b);
      min = sorted[0];
      max = sorted[sorted.length - 1];
      sum = nums.reduce((acc, v) => acc + v, 0);
      avg = sum / nums.length;
      const mid = Math.floor(sorted.length / 2);
      median =
        sorted.length % 2 === 1
          ? sorted[mid]
          : (sorted[mid - 1] + sorted[mid]) / 2;

      const bins = 8;
      for (let b = 0; b < bins; b++) histogram.push(0);
      const span = max - min;
      for (const n of nums) {
        const idx =
          span === 0
            ? 0
            : Math.min(bins - 1, Math.floor(((n - min) / span) * bins));
        histogram[idx]++;
      }
    }

    const topValues = [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([label, count]) => ({
        label,
        count,
        pct: nonNullCount > 0 ? (count / nonNullCount) * 100 : 0,
      }));

    return {
      colIndex,
      name: col.name,
      dataType: col.dataType,
      totalCount: totalRows,
      nonNullCount,
      nullCount,
      nullPct: totalRows > 0 ? (nullCount / totalRows) * 100 : 0,
      distinctCount: freq.size,
      duplicateCount,
      uniquePct,
      emptyCount,
      isNumeric,
      minLength: nonNullCount > 0 ? minLen : undefined,
      maxLength: nonNullCount > 0 ? maxLen : undefined,
      min,
      max,
      sum,
      avg,
      median,
      histogram,
      topValues,
    };
  });

  return {
    totalRows,
    totalCols,
    totalCells: totalRows * totalCols,
    nullCells,
    numericColCount,
    columns,
  };
}

export function buildChartSeries(
  result: BatchResultSet,
  opts: {
    xColIndex: number;
    yColIndex: number | null;
    aggregation: ChartAggregation;
    sort: ChartSort;
    limit: number;
  }
): ChartSeriesResult {
  const safeLimit = Math.max(1, opts.limit);
  const xCol = result.columns[opts.xColIndex];
  const yCol = opts.yColIndex !== null ? result.columns[opts.yColIndex] : undefined;
  const seriesLabel =
    opts.aggregation === 'count'
      ? `COUNT(${xCol?.name ?? 'rows'})`
      : `${opts.aggregation.toUpperCase()}(${yCol?.name ?? 'value'})`;

  if (opts.aggregation === 'raw') {
    const pairs: Array<{ label: string; value: number }> = [];
    for (let r = 0; r < result.rows.length; r++) {
      const rawX = result.rows[r]?.[opts.xColIndex];
      const label = rawX === null || rawX === undefined ? 'NULL' : String(rawX);
      const rawY =
        opts.yColIndex !== null ? result.rows[r]?.[opts.yColIndex] ?? null : 1;
      const numY = opts.yColIndex !== null ? toFiniteNumber(rawY) : 1;
      if (numY === null) continue;
      pairs.push({ label, value: numY });
    }
    if (opts.sort === 'desc') pairs.sort((a, b) => b.value - a.value);
    else if (opts.sort === 'asc') pairs.sort((a, b) => a.value - b.value);
    const sliced = pairs.slice(0, safeLimit);
    return {
      labels: sliced.map((p) => p.label),
      values: sliced.map((p) => p.value),
      totalValue: sliced.reduce((s, p) => s + p.value, 0),
      seriesLabel,
    };
  }

  const groups = new Map<string, { sum: number; count: number }>();
  for (let r = 0; r < result.rows.length; r++) {
    const rawX = result.rows[r]?.[opts.xColIndex];
    const label = rawX === null || rawX === undefined ? 'NULL' : String(rawX);
    const entry = groups.get(label) ?? { sum: 0, count: 0 };

    if (opts.aggregation === 'count') {
      entry.count++;
      entry.sum++;
      groups.set(label, entry);
      continue;
    }

    const rawY = opts.yColIndex !== null ? result.rows[r]?.[opts.yColIndex] ?? null : null;
    const numY = toFiniteNumber(rawY);
    if (numY === null) continue;
    entry.sum += numY;
    entry.count++;
    groups.set(label, entry);
  }

  const aggregated = [...groups.entries()].map(([label, g]) => ({
    label,
    value:
      opts.aggregation === 'avg'
        ? g.count > 0
          ? g.sum / g.count
          : 0
        : opts.aggregation === 'count'
          ? g.count
          : g.sum,
  }));

  if (opts.sort === 'desc') aggregated.sort((a, b) => b.value - a.value);
  else if (opts.sort === 'asc') aggregated.sort((a, b) => a.value - b.value);

  const sliced = aggregated.slice(0, safeLimit);
  return {
    labels: sliced.map((p) => p.label),
    values: sliced.map((p) => p.value),
    totalValue: sliced.reduce((s, p) => s + p.value, 0),
    seriesLabel,
  };
}
