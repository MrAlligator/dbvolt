import { describe, expect, it } from 'vitest';
import {
  deleteVaultQueryWithFallback,
  filterAndRankSavedQueries,
  inferSmartQueryTitle,
  listVaultQueriesWithFallback,
  saveVaultQueryWithFallback,
} from '../../src/renderer/src/utils/saved-queries-client';
import type { DbVoltApi, SavedQueryItem } from '../../src/shared/types';

describe('saved-queries-client: HMR fallback storage, smart SQL title inference, and Vault filtering', () => {
  it('infers a clean smart default title from SQL text when tab title is generic ("Query 1")', () => {
    expect(inferSmartQueryTitle('Query 1', 'SELECT TOP 100 * FROM [dbo].[asset_assignments] WHERE id > 1;')).toBe(
      'asset_assignments_query'
    );
    expect(inferSmartQueryTitle('Sales Report', 'SELECT 1;')).toBe('Sales Report');
    expect(inferSmartQueryTitle('Query 3.sql', 'EXEC dbo.sp_close_fiscal_month @year = 2026;')).toBe(
      'sp_close_fiscal_month'
    );
  });

  it('falls back seamlessly to memory/localStorage when preload savedQueries bridge is absent and filters by collection, pinned, and SQL body', async () => {
    const partialApi = { connections: {}, explorer: {}, query: {}, tabs: {}, files: {} } as unknown as DbVoltApi;
    const saved1 = await saveVaultQueryWithFallback(partialApi, {
      title: 'Unreturned Laptops',
      collection: 'Assets',
      sql: "SELECT * FROM assets WHERE category = 'Laptop' AND return_date IS NULL;",
      connectionId: 'c1',
      database: 'asset_db',
      pinned: false,
    });
    const saved2 = await saveVaultQueryWithFallback(partialApi, {
      title: 'Monthly Revenue',
      collection: 'Finance',
      sql: 'SELECT SUM(amount) FROM invoices;',
      connectionId: 'c1',
      database: 'billing_db',
      pinned: true,
    });

    const all = await listVaultQueriesWithFallback(partialApi);
    expect(all.map((i: SavedQueryItem) => i.id)).toContain(saved1.id);
    expect(all.map((i: SavedQueryItem) => i.id)).toContain(saved2.id);

    // Pinned items sort first
    const ranked = filterAndRankSavedQueries(all, { search: '', collection: 'ALL', pinnedOnly: false });
    expect(ranked[0].id).toBe(saved2.id);

    // Full-text search matches inside SQL body ('return_date')
    const bodyMatch = filterAndRankSavedQueries(all, {
      search: 'return_date',
      collection: 'ALL',
      pinnedOnly: false,
    });
    expect(bodyMatch.map((i) => i.id)).toEqual([saved1.id]);

    // Collection filter
    const financeOnly = filterAndRankSavedQueries(all, {
      search: '',
      collection: 'Finance',
      pinnedOnly: false,
    });
    expect(financeOnly.map((i) => i.id)).toEqual([saved2.id]);

    await deleteVaultQueryWithFallback(partialApi, saved1.id);
    await deleteVaultQueryWithFallback(partialApi, saved2.id);
  });
});
