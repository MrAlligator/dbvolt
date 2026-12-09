import { describe, expect, it } from 'vitest';
import {
  dialectUsesSchemas,
  getCategoriesForDialect,
  groupSchemaObjectsByCategory,
} from '../../src/renderer/src/components/explorer-tree';
import type { SchemaObjectSummary } from '../../src/shared/types';

const sampleObjects: SchemaObjectSummary[] = [
  { schema: 'dbo', name: 'users', kind: 'table' },
  { schema: 'dbo', name: 'assets', kind: 'table' },
  { schema: 'dbo', name: 'vw_active_assets', kind: 'view' },
  { schema: 'dbo', name: 'sp_assign_asset', kind: 'procedure' },
  { schema: 'dbo', name: 'fn_calc_depreciation', kind: 'function' },
];

describe('explorer-tree categorization', () => {
  it('exposes Tables, Views, Procedures, and Functions categories for MSSQL, Postgres, and MySQL, and Tables + Views for SQLite', () => {
    expect(getCategoriesForDialect('mssql')).toEqual([
      'table',
      'view',
      'procedure',
      'function',
    ]);
    expect(getCategoriesForDialect('postgres')).toEqual([
      'table',
      'view',
      'procedure',
      'function',
    ]);
    expect(getCategoriesForDialect('mysql')).toEqual([
      'table',
      'view',
      'procedure',
      'function',
    ]);
    expect(getCategoriesForDialect('sqlite')).toEqual(['table', 'view']);
  });

  it('uses schema tree level for MSSQL and Postgres, and skips redundant duplicate schema level for MySQL and SQLite', () => {
    expect(dialectUsesSchemas('mssql')).toBe(true);
    expect(dialectUsesSchemas('postgres')).toBe(true);
    expect(dialectUsesSchemas('mysql')).toBe(false);
    expect(dialectUsesSchemas('sqlite')).toBe(false);
  });

  it('groups mixed schema objects into sorted Tables, Views, Procedures, and Functions buckets including empty categories', () => {
    const groups = groupSchemaObjectsByCategory(
      [{ schema: 'dbo', name: 'zebra', kind: 'table' }, { schema: 'dbo', name: 'alpha', kind: 'table' }],
      'mssql',
      ''
    );

    expect(groups.map((g) => g.kind)).toEqual(['table', 'view', 'procedure', 'function']);
    expect(groups[0].items.map((i) => i.name)).toEqual(['alpha', 'zebra']);
    expect(groups[0].count).toBe(2);
    expect(groups[1].count).toBe(0);
    expect(groups[2].count).toBe(0);
    expect(groups[3].count).toBe(0);
  });

  it('filters objects across all categories case-insensitively when search filter is active', () => {
    const groups = groupSchemaObjectsByCategory(sampleObjects, 'mssql', 'asset');

    expect(groups.find((g) => g.kind === 'table')?.items.map((i) => i.name)).toEqual(['assets']);
    expect(groups.find((g) => g.kind === 'view')?.items.map((i) => i.name)).toEqual([
      'vw_active_assets',
    ]);
    expect(groups.find((g) => g.kind === 'procedure')?.items.map((i) => i.name)).toEqual([
      'sp_assign_asset',
    ]);
    expect(groups.find((g) => g.kind === 'function')?.items).toEqual([]);
  });
});
