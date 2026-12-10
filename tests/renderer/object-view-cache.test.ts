import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildObjectCacheKey,
  clearAllObjectViewCaches,
  getCachedDiagnosticView,
  getCachedObjectData,
  getCachedObjectDefinition,
  getCachedObjectStructure,
  invalidateObjectViewCache,
  resolveSeedColumnsFromCatalog,
  setCachedDiagnosticView,
  setCachedObjectData,
  setCachedObjectDefinition,
  setCachedObjectStructure,
} from '../../src/renderer/src/utils/object-view-cache';
import type { ColumnMeta, DatabaseSchemaBundle } from '../../src/shared/types';

describe('object-view-cache smooth tab switching cache', () => {
  beforeEach(() => {
    clearAllObjectViewCaches();
  });

  it('stores, retrieves, and invalidates per-object data, structure, definition, and diagnostic snapshots without cross-table leakage', () => {
    const keyUsers = buildObjectCacheKey('conn-1', 'emeeting_db', 'dbo', 'users');
    const keyRoles = buildObjectCacheKey('conn-1', 'emeeting_db', 'dbo', 'user_role');

    const userCols: ColumnMeta[] = [
      { name: 'id', dataType: 'int', isPrimaryKey: true },
      { name: 'username', dataType: 'nvarchar(50)' },
    ];
    const roleCols: ColumnMeta[] = [
      { name: 'id', dataType: 'int', isPrimaryKey: true },
      { name: 'role', dataType: 'nvarchar(30)' },
    ];

    setCachedObjectData(keyUsers, {
      columns: userCols,
      rows: [[1, 'alice']],
      executedSql: 'SELECT TOP (100) * FROM [dbo].[users];',
      elapsedMs: 11,
      whereInput: 'id > 0',
      appliedWhere: 'id > 0',
      orderByInput: 'id ASC',
      appliedOrderBy: 'id ASC',
      page: 2,
      pageSize: 100,
      totalRowCount: 145,
      virtualKeyCols: [],
    });

    setCachedObjectData(keyRoles, {
      columns: roleCols,
      rows: [[10, 'admin']],
      executedSql: 'SELECT TOP (100) * FROM [dbo].[user_role];',
      elapsedMs: 6,
      whereInput: '',
      appliedWhere: '',
      orderByInput: '',
      appliedOrderBy: '',
      page: 1,
      pageSize: 100,
      totalRowCount: 1,
      virtualKeyCols: [],
    });

    setCachedObjectStructure(keyUsers, {
      originalCols: userCols,
      indexes: [],
    });
    setCachedObjectDefinition(keyUsers, true, 'CREATE TABLE [dbo].[users] (...);');
    setCachedDiagnosticView('conn-1::emeeting_db::sessions', {
      resultSet: {
        index: 0,
        columns: [{ name: 'session_id', dataType: 'int' }],
        rows: [[54]],
        truncated: false,
        elapsedMs: 4,
      },
      executedSql: 'SELECT session_id FROM sys.dm_exec_sessions;',
      elapsedMs: 4,
    });

    // Opening a brand-new uncached table returns null immediately (never leaks users or user_role!)
    const keyNew = buildObjectCacheKey('conn-1', 'emeeting_db', 'dbo', 'audit_logs');
    expect(getCachedObjectData(keyNew)).toBeNull();

    // Switching back to users restores exact cached rows, filters, and pagination
    expect(getCachedObjectData(keyUsers)?.rows).toEqual([[1, 'alice']]);
    expect(getCachedObjectData(keyUsers)?.page).toBe(2);
    expect(getCachedObjectData(keyUsers)?.appliedWhere).toBe('id > 0');
    expect(getCachedObjectStructure(keyUsers)?.originalCols).toEqual(userCols);
    expect(getCachedObjectDefinition(keyUsers, true)).toContain('CREATE TABLE');
    expect(getCachedDiagnosticView('conn-1::emeeting_db::sessions')?.elapsedMs).toBe(4);

    // Invalidating users purges users' data/structure/DDL while preserving user_role
    invalidateObjectViewCache('conn-1', 'emeeting_db', 'dbo', 'users');
    expect(getCachedObjectData(keyUsers)).toBeNull();
    expect(getCachedObjectStructure(keyUsers)).toBeNull();
    expect(getCachedObjectDefinition(keyUsers, true)).toBeNull();
    expect(getCachedObjectData(keyRoles)?.rows).toEqual([[10, 'admin']]);
  });

  it('enforces bounded LRU eviction and resolves instant seed columns from columnsByTable or schemaBundles', () => {
    for (let i = 0; i < 30; i++) {
      const key = buildObjectCacheKey('conn-1', 'db', 'dbo', `tbl_${i}`);
      setCachedObjectData(key, {
        columns: [{ name: 'id', dataType: 'int' }],
        rows: [[i]],
        executedSql: 'SELECT 1',
        elapsedMs: 1,
        whereInput: '',
        appliedWhere: '',
        orderByInput: '',
        appliedOrderBy: '',
        page: 1,
        pageSize: 100,
        totalRowCount: null,
        virtualKeyCols: [],
      });
    }

    // Oldest entries (tbl_0 .. tbl_5) evicted past capacity 24; newest entries remain
    expect(getCachedObjectData(buildObjectCacheKey('conn-1', 'db', 'dbo', 'tbl_0'))).toBeNull();
    expect(
      getCachedObjectData(buildObjectCacheKey('conn-1', 'db', 'dbo', 'tbl_29'))?.rows
    ).toEqual([[29]]);

    const bundle: DatabaseSchemaBundle = {
      database: 'emeeting_db',
      defaultSchema: 'dbo',
      objects: [
        {
          schema: 'dbo',
          name: 'tbvSalesDetail',
          kind: 'table',
          columns: [
            { name: 'Code', dataType: 'nvarchar(20)', isPrimaryKey: true },
            { name: 'SysDate', dataType: 'datetime' },
          ],
        },
      ],
    };

    const seeded = resolveSeedColumnsFromCatalog({
      connectionId: 'conn-1',
      database: 'emeeting_db',
      schema: 'dbo',
      name: 'tbvSalesDetail',
      columnsByTable: {},
      schemaBundles: { 'conn-1::emeeting_db': bundle },
    });

    expect(seeded.map((c) => c.name)).toEqual(['Code', 'SysDate']);
  });
});
