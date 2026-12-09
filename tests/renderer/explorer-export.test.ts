import { describe, expect, it } from 'vitest';
import {
  exportFullObjectDataChunked,
  runBatchedWithProgress,
} from '../../src/renderer/src/utils/explorer-export';
import type { ColumnMeta } from '../../src/shared/types';

const cols: ColumnMeta[] = [
  { name: 'id', dataType: 'int', isPrimaryKey: true, nullable: false },
  { name: 'label', dataType: 'nvarchar(50)', nullable: false },
];

describe('explorer-export: chunked multi-page data export and bounded concurrency batching', () => {
  it('pages across multiple chunks without silent 5k truncation and handles 0-row tables cleanly', async () => {
    const allRows = [
      [1, 'A'],
      [2, 'B'],
      [3, 'C'],
      [4, 'D'],
      [5, 'E'],
    ];
    const progressCalls: number[] = [];
    let fetchCalls = 0;

    const res = await exportFullObjectDataChunked({
      dialect: 'mssql',
      schema: 'dbo',
      table: 'items',
      format: 'csv',
      pageSize: 2,
      maxRows: 50000,
      fetchPage: async (page, pageSize) => {
        fetchCalls++;
        const start = (page - 1) * pageSize;
        return {
          columns: cols,
          rows: allRows.slice(start, start + pageSize),
          elapsedMs: 2,
        };
      },
      onProgress: (n) => progressCalls.push(n),
    });

    expect(fetchCalls).toBe(3);
    expect(res.rowCount).toBe(5);
    expect(res.capped).toBe(false);
    expect(progressCalls).toEqual([2, 4, 5]);
    expect(res.content).toContain('id,label');
    expect(res.content).toContain('5,E');

    let emptyFetches = 0;
    const emptyRes = await exportFullObjectDataChunked({
      dialect: 'postgres',
      schema: 'public',
      table: 'empty_tbl',
      format: 'json',
      pageSize: 100,
      fetchPage: async () => {
        emptyFetches++;
        return { columns: cols, rows: [], elapsedMs: 1 };
      },
    });
    expect(emptyFetches).toBe(1);
    expect(emptyRes.rowCount).toBe(0);
    expect(emptyRes.capped).toBe(false);
  });

  it('flags capped: true and prepends explicit warning comment when table exceeds maxRows', async () => {
    const res = await exportFullObjectDataChunked({
      dialect: 'mssql',
      schema: 'dbo',
      table: 'big_logs',
      format: 'sql',
      pageSize: 2,
      maxRows: 4,
      fetchPage: async (page) => ({
        columns: cols,
        rows: [
          [page * 10 + 1, 'rowA'],
          [page * 10 + 2, 'rowB'],
        ],
        elapsedMs: 1,
      }),
    });

    expect(res.rowCount).toBe(4);
    expect(res.capped).toBe(true);
    expect(res.content).toMatch(/^-- NOTE: Export capped at 4 rows/i);
  });

  it('executes async tasks in bounded concurrency while preserving output order and reporting progress', async () => {
    let active = 0;
    let peakActive = 0;
    const progressLog: string[] = [];

    const out = await runBatchedWithProgress(
      [10, 20, 30, 40, 50],
      2,
      async (item) => {
        active++;
        peakActive = Math.max(peakActive, active);
        await new Promise((r) => setTimeout(r, 8));
        active--;
        return item * 2;
      },
      (done, total) => progressLog.push(`${done}/${total}`)
    );

    expect(peakActive).toBeLessThanOrEqual(2);
    expect(out).toEqual([20, 40, 60, 80, 100]);
    expect(progressLog).toHaveLength(5);
    expect(progressLog[4]).toBe('5/5');
  });
});
