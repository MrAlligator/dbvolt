import {
  formatResultSetCsv,
  formatResultSetJson,
} from '../../../shared/export-formatters';
import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  DbDialect,
} from '../../../shared/types';
import { formatRowsAsSqlInserts } from './explorer-actions';

export async function exportFullObjectDataChunked(args: {
  dialect: DbDialect;
  schema: string;
  table: string;
  format: 'csv' | 'json' | 'sql';
  pageSize?: number;
  maxRows?: number;
  fetchPage: (
    page: number,
    pageSize: number
  ) => Promise<{ columns: ColumnMeta[]; rows: CellValue[][]; elapsedMs: number }>;
  onProgress?: (loadedRows: number) => void;
}): Promise<{
  filename: string;
  mime: string;
  content: string;
  rowCount: number;
  capped: boolean;
}> {
  const pageSize = Math.max(1, args.pageSize ?? 5000);
  const maxRows = Math.max(1, args.maxRows ?? 50000);
  let columns: ColumnMeta[] = [];
  const collected: CellValue[][] = [];
  let page = 1;
  let capped = false;
  let totalElapsed = 0;

  while (true) {
    const chunk = await args.fetchPage(page, pageSize);
    if (page === 1 || columns.length === 0) {
      columns = chunk.columns;
    }
    totalElapsed += chunk.elapsedMs;

    if (chunk.rows.length === 0) {
      break;
    }

    const remaining = maxRows - collected.length;
    if (chunk.rows.length > remaining) {
      collected.push(...chunk.rows.slice(0, remaining));
      capped = true;
      args.onProgress?.(collected.length);
      break;
    }

    collected.push(...chunk.rows);
    args.onProgress?.(collected.length);

    if (chunk.rows.length < pageSize) {
      break;
    }

    if (collected.length >= maxRows) {
      // Probe next page with the same pageSize so (page - 1) * pageSize offset stays exact
      const probe = await args.fetchPage(page + 1, pageSize);
      if (probe.rows.length > 0) {
        capped = true;
      }
      break;
    }

    page++;
  }

  const batch: BatchResultSet = {
    index: 0,
    columns,
    rows: collected,
    truncated: capped,
    elapsedMs: totalElapsed,
  };

  if (args.format === 'csv') {
    return {
      filename: `${args.table}.csv`,
      mime: 'text/csv;charset=utf-8',
      content: formatResultSetCsv(batch),
      rowCount: collected.length,
      capped,
    };
  }

  if (args.format === 'json') {
    return {
      filename: `${args.table}.json`,
      mime: 'application/json;charset=utf-8',
      content: formatResultSetJson(batch),
      rowCount: collected.length,
      capped,
    };
  }

  const inserts = formatRowsAsSqlInserts(
    args.dialect,
    args.schema,
    args.table,
    columns,
    collected
  );
  const capBanner = capped
    ? `-- NOTE: Export capped at ${collected.length} rows (${args.table} contains additional rows).\n`
    : '';

  return {
    filename: `${args.table}_insert.sql`,
    mime: 'text/plain;charset=utf-8',
    content: `${capBanner}${inserts}`,
    rowCount: collected.length,
    capped,
  };
}

export async function runBatchedWithProgress<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
  onProgress?: (done: number, total: number) => void
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  let completed = 0;

  const runLane = async (): Promise<void> => {
    while (true) {
      const current = nextIdx;
      if (current >= items.length) {
        return;
      }
      nextIdx++;
      results[current] = await worker(items[current], current);
      completed++;
      onProgress?.(completed, items.length);
    }
  };

  await Promise.all(Array.from({ length: limit }, () => runLane()));
  return results;
}
