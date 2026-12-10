import { describe, expect, it } from 'vitest';
import {
  listUnindexedDatabases,
  matchExplorerName,
  searchCatalogBundles,
} from '../../src/renderer/src/utils/explorer-search';
import type { ConnectionProfile, DatabaseSchemaBundle } from '../../src/shared/types';

const connections: ConnectionProfile[] = [
  {
    id: 'c1',
    name: 'Local SQL Server',
    dialect: 'mssql',
    host: 'localhost',
    port: 1433,
    database: 'asset_db',
    hasPassword: false,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'c2',
    name: 'Analytics PG',
    dialect: 'postgres',
    host: '127.0.0.1',
    port: 5432,
    database: 'analytics',
    hasPassword: false,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
];

const bundles: Record<string, DatabaseSchemaBundle> = {
  'c1::asset_db': {
    database: 'asset_db',
    defaultSchema: 'dbo',
    objects: [
      {
        schema: 'dbo',
        name: 'asset_assignments',
        kind: 'table',
        columns: [
          { name: 'id', dataType: 'bigint' },
          { name: 'handover_doc_path', dataType: 'varchar(255)' },
        ],
      },
      {
        schema: 'reporting',
        name: 'sp_asset_summary',
        kind: 'procedure',
        columns: [],
      },
    ],
  },
  'c2::analytics': {
    database: 'analytics',
    defaultSchema: 'public',
    objects: [
      {
        schema: 'public',
        name: 'daily_handover_view',
        kind: 'view',
        columns: [{ name: 'total_count', dataType: 'integer' }],
      },
    ],
  },
};

describe('explorer-search: Global Catalog Search across schemas, routines, and columns', () => {
  it('returns empty results for 0 or 1 character queries', () => {
    expect(searchCatalogBundles({ query: '', connections, schemaBundles: bundles })).toEqual([]);
    expect(searchCatalogBundles({ query: 'a', connections, schemaBundles: bundles })).toEqual([]);
  });

  it('finds objects and columns across unexpanded schemas and ranks prefix object hits ahead of column hits', () => {
    const hits = searchCatalogBundles({
      query: 'handover',
      connections,
      schemaBundles: bundles,
    });

    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({
      connectionId: 'c2',
      database: 'analytics',
      schema: 'public',
      objectName: 'daily_handover_view',
      objectKind: 'view',
      dragSql: '"public"."daily_handover_view"',
    });
    expect(hits[0].columnName).toBeUndefined();

    expect(hits[1]).toMatchObject({
      connectionId: 'c1',
      database: 'asset_db',
      schema: 'dbo',
      objectName: 'asset_assignments',
      columnName: 'handover_doc_path',
      columnType: 'varchar(255)',
      dragSql: '[asset_assignments].[handover_doc_path]',
    });

    const procHits = searchCatalogBundles({
      query: 'sp_asset',
      connections,
      schemaBundles: bundles,
    });
    expect(procHits).toHaveLength(1);
    expect(procHits[0].objectKind).toBe('procedure');
    expect(procHits[0].schema).toBe('reporting');
  });

  it('lists unindexed databases while excluding already-bundled DBs and disconnected connections', () => {
    const unindexed = listUnindexedDatabases({
      connections,
      databasesByConn: {
        c1: ['asset_db', 'hrms_db', 'sales_db'],
        c2: ['analytics', 'warehouse'],
      },
      schemaBundles: bundles,
      disconnectedIds: { c2: true },
    });

    expect(unindexed).toEqual([
      { connectionId: 'c1', database: 'hrms_db' },
      { connectionId: 'c1', database: 'sales_db' },
    ]);
  });

  it('matches both users and user_access in similar mode while matching ONLY users in exact mode (with optional case sensitivity)', () => {
    // Similar mode (default, case-insensitive): "users" matches users, USERS, user_access, access_user, app_users
    const exactHit = matchExplorerName('users', 'users', { mode: 'similar' });
    const upperHit = matchExplorerName('USERS', 'users', { mode: 'similar' });
    const subseqHit = matchExplorerName('user_access', 'users', { mode: 'similar' });
    const multiTokenHit = matchExplorerName('access_user', 'users', { mode: 'similar' });
    const substrHit = matchExplorerName('app_users', 'users', { mode: 'similar' });

    expect(exactHit.matched).toBe(true);
    expect(upperHit.matched).toBe(true);
    expect(subseqHit.matched).toBe(true);
    expect(multiTokenHit.matched).toBe(true);
    expect(substrHit.matched).toBe(true);
    // Exact name ranks higher than fuzzy letter match
    expect(exactHit.score).toBeGreaterThan(subseqHit.score);

    // Rejects noisy unrelated scatter
    expect(matchExplorerName('business_partners', 'users', { mode: 'similar' }).matched).toBe(false);
    expect(matchExplorerName('assets', 'users', { mode: 'similar' }).matched).toBe(false);

    // Exact mode (case-insensitive by default): ONLY "users" / "USERS" match!
    expect(matchExplorerName('users', 'users', { mode: 'exact' }).matched).toBe(true);
    expect(matchExplorerName('USERS', 'users', { mode: 'exact' }).matched).toBe(true);
    expect(matchExplorerName('user_access', 'users', { mode: 'exact' }).matched).toBe(false);
    expect(matchExplorerName('app_users', 'users', { mode: 'exact' }).matched).toBe(false);

    // Case-sensitive toggle ON ("Aa"): "USERS" rejected when searching lowercase "users"
    expect(
      matchExplorerName('USERS', 'users', { mode: 'exact', caseSensitive: true }).matched
    ).toBe(false);
    expect(
      matchExplorerName('users', 'users', { mode: 'exact', caseSensitive: true }).matched
    ).toBe(true);

    // searchCatalogBundles respects exact vs similar mode
    const userBundles: Record<string, DatabaseSchemaBundle> = {
      'c1::asset_db': {
        database: 'asset_db',
        defaultSchema: 'dbo',
        objects: [
          { schema: 'dbo', name: 'user_access', kind: 'table', columns: [] },
          { schema: 'dbo', name: 'users', kind: 'table', columns: [] },
          { schema: 'dbo', name: 'business_partners', kind: 'table', columns: [] },
        ],
      },
    };

    const similarHits = searchCatalogBundles({
      query: 'users',
      connections,
      schemaBundles: userBundles,
      mode: 'similar',
    });
    expect(similarHits.map((h) => h.objectName)).toEqual(['users', 'user_access']);

    const exactHits = searchCatalogBundles({
      query: 'users',
      connections,
      schemaBundles: userBundles,
      mode: 'exact',
    });
    expect(exactHits.map((h) => h.objectName)).toEqual(['users']);
  });
});
