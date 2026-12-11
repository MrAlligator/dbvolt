import { describe, expect, it } from 'vitest';
import {
  buildChartSeries,
  profileResultSetColumns,
} from '../../src/shared/result-analytics';
import type { BatchResultSet } from '../../src/shared/types';

const sampleData: BatchResultSet = {
  index: 0,
  columns: [
    { name: 'dept', dataType: 'varchar' },
    { name: 'salary', dataType: 'int' },
  ],
  rows: [
    ['Engineering', 100],
    ['Engineering', 200],
    ['Sales', 150],
    ['Sales', null],
  ],
  truncated: false,
  elapsedMs: 12,
};

describe('result-analytics', () => {
  it('profiles numeric and categorical columns with min, max, avg, sum, median, nulls, and top values', () => {
    const profile = profileResultSetColumns(sampleData);
    expect(profile.totalRows).toBe(4);
    expect(profile.nullCells).toBe(1);

    const deptCol = profile.columns[0];
    expect(deptCol.isNumeric).toBe(false);
    expect(deptCol.distinctCount).toBe(2);
    expect(deptCol.duplicateCount).toBe(2);
    expect(deptCol.uniquePct).toBe(50);
    expect(deptCol.emptyCount).toBe(0);
    expect(deptCol.minLength).toBe(5);
    expect(deptCol.maxLength).toBe(11);
    expect(deptCol.topValues[0]).toMatchObject({ label: 'Engineering', count: 2 });

    const salCol = profile.columns[1];
    expect(salCol.isNumeric).toBe(true);
    expect(salCol.nullCount).toBe(1);
    expect(salCol.min).toBe(100);
    expect(salCol.max).toBe(200);
    expect(salCol.sum).toBe(450);
    expect(salCol.avg).toBe(150);
    expect(salCol.median).toBe(150);
  });

  it('aggregates chart series by sum, count, and avg with sorting and limit', () => {
    const summed = buildChartSeries(sampleData, {
      xColIndex: 0,
      yColIndex: 1,
      aggregation: 'sum',
      sort: 'desc',
      limit: 10,
    });
    expect(summed.labels).toEqual(['Engineering', 'Sales']);
    expect(summed.values).toEqual([300, 150]);

    const counted = buildChartSeries(sampleData, {
      xColIndex: 0,
      yColIndex: null,
      aggregation: 'count',
      sort: 'desc',
      limit: 1,
    });
    expect(counted.labels).toEqual(['Engineering']);
    expect(counted.values).toEqual([2]);
  });
});
