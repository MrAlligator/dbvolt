import { describe, expect, it } from 'vitest';
import {
  formatResultSetCsv,
  formatResultSetJson,
} from '../../src/shared/export-formatters';
import type { BatchResultSet } from '../../src/shared/types';

const sampleResult: BatchResultSet = {
  index: 0,
  columns: [
    { name: 'id', dataType: 'int' },
    { name: 'id', dataType: 'int' },
    { name: 'note', dataType: 'text' },
    { name: 'snowflake', dataType: 'bigint' },
  ],
  rows: [
    [1, 100, 'Hello, "World"\nLine 2', '9007199254740993'],
    [2, null, 'Plain', '42'],
  ],
  truncated: false,
  elapsedMs: 5,
};

describe('export-formatters', () => {
  it('formats RFC-4180 CSV with duplicate headers intact, quoted multiline/comma cells, empty NULLs, and exact BIGINT strings', () => {
    const csv = formatResultSetCsv(sampleResult);
    expect(csv).toBe(
      [
        'id,id,note,snowflake',
        '1,100,"Hello, ""World""\nLine 2",9007199254740993',
        '2,,Plain,42',
      ].join('\n')
    );
  });

  it('formats JSON with disambiguated duplicate column keys (id, id_2) without losing values', () => {
    const parsed = JSON.parse(formatResultSetJson(sampleResult)) as Array<Record<string, unknown>>;
    expect(parsed).toEqual([
      {
        id: 1,
        id_2: 100,
        note: 'Hello, "World"\nLine 2',
        snowflake: '9007199254740993',
      },
      {
        id: 2,
        id_2: null,
        note: 'Plain',
        snowflake: '42',
      },
    ]);
  });
});
