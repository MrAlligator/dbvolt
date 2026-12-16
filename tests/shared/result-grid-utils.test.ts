import { describe, expect, it } from 'vitest';
import {
  classifyResultCellValue,
  computeAutoColumnWidths,
  computeFullFitColumnWidth,
  computeResultViewportHeight,
  computeSelectionAggregates,
  filterAndSortResultRows,
  formatCompactDataType,
  formatSqlInClause,
  MAX_AUTO_RESULT_ROWS,
  parseClipboardGridValues,
} from '../../src/shared/result-grid-utils';

describe('result-grid-utils', () => {
  it('sizes narrow numeric ID columns compactly and wide text columns up to maxWidth', () => {
    const cols = [
      { name: 'id', dataType: 'int', isPrimaryKey: true },
      { name: 'description', dataType: 'nvarchar(500)' },
      { name: 'meta', dataType: 'sql_variant' },
    ];
    const rows = [
      [1, 'A long project description explaining Trial vs Live database migration steps', 'ok'],
      [2, 'Short', null],
    ];
    const widths = computeAutoColumnWidths(cols, rows);
    expect(widths[0]).toBeGreaterThanOrEqual(64);
    expect(widths[0]).toBeLessThan(115);
    expect(widths[1]).toBeGreaterThan(220);
    expect(widths[1]).toBeLessThanOrEqual(340);

    const fullFit = computeFullFitColumnWidth(cols[1], rows, 1);
    expect(fullFit).toBeGreaterThanOrEqual(widths[1]);
    expect(fullFit).toBeLessThanOrEqual(520);

    expect(formatCompactDataType('sql_variant')).toBe('variant');
    expect(formatCompactDataType('character varying(255)')).toBe('varchar(255)');
    expect(formatCompactDataType('timestamp without time zone')).toBe('timestamp');
  });

  it('classifies cell types including JSON objects/arrays and filters + sorts original row indices stably', () => {
    const cols = [
      { name: 'id', dataType: 'int' },
      { name: 'payload', dataType: 'nvarchar' },
    ];
    const rows = [
      [10, '{"role":"admin"}'],
      [2, 'plain text'],
      [25, '{"role":"staff"}'],
    ];
    expect(classifyResultCellValue('{"role":"admin"}', 'nvarchar')).toBe('json');
    expect(classifyResultCellValue('[1, 2, 3]', 'text')).toBe('json');
    expect(classifyResultCellValue(25, 'int')).toBe('number');
    expect(classifyResultCellValue(true, 'bit')).toBe('boolean');
    expect(classifyResultCellValue('2026-12-10 19:40:00', 'datetime')).toBe('date');
    expect(classifyResultCellValue(null, 'int')).toBe('null');

    const filtered = filterAndSortResultRows(rows, [0, 1], cols, 'role', {
      colIdx: 0,
      dir: 'desc',
    });
    expect(filtered).toEqual([2, 0]);

    // Per-column equals & not-equals quick filters use exact value match (id=2 matches only 2, not 25)
    expect(filterAndSortResultRows(rows, [0, 1], cols, 'id=2', null)).toEqual([1]);
    expect(filterAndSortResultRows(rows, [0, 1], cols, 'id!=2', null)).toEqual([0, 2]);
  });

  it('computes Excel-style aggregates while skipping unsafe >53-bit integer strings from floating-point sum', () => {
    const agg = computeSelectionAggregates([10, '20.5', null, 'hello', '9007199254740993']);
    expect(agg).toEqual({
      count: 5,
      nonNullCount: 4,
      nullCount: 1,
      numericCount: 2,
      sum: 30.5,
      avg: 15.25,
      min: 10,
      max: 20.5,
    });
  });

  it('caps adaptive result viewport height at 10 data rows while shrinking tightly for smaller results', () => {
    expect(MAX_AUTO_RESULT_ROWS).toBe(10);
    const zero = computeResultViewportHeight({
      rowCount: 0,
      fontScale: 'default',
      hasHorizontalOverflow: false,
    });
    const three = computeResultViewportHeight({
      rowCount: 3,
      fontScale: 'default',
      hasHorizontalOverflow: false,
    });
    const ten = computeResultViewportHeight({
      rowCount: 10,
      fontScale: 'default',
      hasHorizontalOverflow: false,
    });
    const fiveHundred = computeResultViewportHeight({
      rowCount: 500,
      fontScale: 'default',
      hasHorizontalOverflow: true,
    });

    expect(three.cappedAtMaxRows).toBe(false);
    expect(three.viewportHeightPx).toBe(36 + 3 * 32);
    expect(ten.cappedAtMaxRows).toBe(false);
    expect(ten.viewportHeightPx).toBe(36 + 10 * 32);
    expect(fiveHundred.cappedAtMaxRows).toBe(true);
    expect(fiveHundred.viewportHeightPx).toBe(36 + 10 * 32 + 9);
    expect(zero.viewportHeightPx).toBeGreaterThanOrEqual(72);
  });

  it('formats deduplicated SQL IN (...) clauses for numeric and string values', () => {
    expect(formatSqlInClause([1, 2, 2, null, 3], 'id')).toBe('id IN (1, 2, 3)');
    expect(formatSqlInClause(["O'Brien", 'Admin', 'Admin'], 'role')).toBe(
      "role IN ('O''Brien', 'Admin')"
    );
    expect(formatSqlInClause([null, null], 'deleted_at')).toBe('deleted_at IS NULL');
  });

  it('parses clipboard TSV/text values for multi-cell grid paste', () => {
    expect(parseClipboardGridValues('active\r\n')).toEqual([['active']]);
    expect(parseClipboardGridValues('a\tb\nc\td\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(parseClipboardGridValues('')).toEqual([]);
  });

  it('applies per-column filters with substring, exact, negation, null, and numeric operators', () => {
    const cols = [
      { name: 'id', dataType: 'int' },
      { name: 'status', dataType: 'varchar' },
      { name: 'qty', dataType: 'int' },
    ];
    const rows = [
      [1, 'ACTIVE', 5],
      [2, 'INACTIVE', 20],
      [3, 'ACTIVE', 50],
      [4, null, 100],
    ];

    // Combined AND across columns: status exact ACTIVE + qty > 10
    expect(
      filterAndSortResultRows(rows, [0, 1, 2], cols, '', null, {
        1: '=ACTIVE',
        2: '>10',
      })
    ).toEqual([2]);

    // Substring + negation
    expect(
      filterAndSortResultRows(rows, [0, 1, 2], cols, '', null, {
        1: 'active',
        2: '!=20',
      })
    ).toEqual([0, 2]);

    // Null match & <= comparison
    expect(
      filterAndSortResultRows(rows, [0, 1, 2], cols, '', null, {
        1: '=null',
      })
    ).toEqual([3]);

    expect(
      filterAndSortResultRows(rows, [0, 1, 2], cols, '', null, {
        2: '<=20',
      })
    ).toEqual([0, 1]);

    // Checklist value filter (multi-select values including NULL)
    expect(
      filterAndSortResultRows(rows, [0, 1, 2], cols, '', null, undefined, {
        1: ['INACTIVE', '__DBVOLT_NULL__'],
      })
    ).toEqual([1, 3]);
  });
});
