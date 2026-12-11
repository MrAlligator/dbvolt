import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUERY_ROW_LIMIT,
  MAX_CUSTOM_ROW_LIMIT,
  normalizeRowLimit,
} from '../../src/shared/row-limit';

describe('row-limit helpers', () => {
  it('defaults query row limit to 100 and validates integer bounds + null', () => {
    expect(DEFAULT_QUERY_ROW_LIMIT).toBe(100);
    expect(normalizeRowLimit(250)).toBe(250);
    expect(normalizeRowLimit('500')).toBe(500);
    expect(normalizeRowLimit(null)).toBeNull();
    expect(normalizeRowLimit(0)).toBe(100);
    expect(normalizeRowLimit(-12)).toBe(100);
    expect(normalizeRowLimit('abc')).toBe(100);
    expect(normalizeRowLimit(9999999)).toBe(MAX_CUSTOM_ROW_LIMIT);
    expect(normalizeRowLimit(null, 100, { allowNull: false })).toBe(100);
  });
});

