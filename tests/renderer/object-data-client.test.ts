import { describe, expect, it, vi } from 'vitest';
import {
  applyObjectMutationsWithFallback,
  countObjectRowsWithFallback,
  fetchObjectDataWithFallback,
} from '../../src/renderer/src/utils/object-data-client';
import type { DbVoltApi } from '../../src/shared/types';

function buildLegacyPreloadApi(): {
  api: DbVoltApi;
  executedSqls: string[];
  closedTabs: string[];
} {
  const executedSqls: string[] = [];
  const closedTabs: string[] = [];

  const api: DbVoltApi = {
    connections: {
      list: vi.fn(async () => []),
      save: vi.fn(),
      delete: vi.fn(),
      test: vi.fn(),
      pickSqliteFile: vi.fn(),
    },
    explorer: {
      listDatabases: vi.fn(async () => ['emeeting_db']),
      listSchemas: vi.fn(async () => ['dbo']),
      listObjects: vi.fn(async () => []),
      listColumns: vi.fn(async () => [
        { name: 'id', dataType: 'int', isPrimaryKey: true, nullable: false },
        { name: 'title', dataType: 'nvarchar(100)', isPrimaryKey: false, nullable: true },
      ]),
      scriptObject: vi.fn(async () => ''),
      peekForeignKeyRow: vi.fn(),
      // Intentionally omit fetchObjectData / countObjectRows / applyMutations
      // to simulate an un-restarted Electron preload bridge during HMR!
    },
    query: {
      execute: vi.fn(async (req) => {
        executedSqls.push(req.sql);
        if (req.sql.includes('COUNT(*)')) {
          return {
            resultSets: [
              {
                index: 0,
                columns: [{ name: 'total_rows', dataType: 'int' }],
                rows: [[42]],
                truncated: false,
                elapsedMs: 3,
              },
            ],
            messages: [],
            totalAffectedRows: 0,
            totalElapsedMs: 3,
            hasOpenTransaction: false,
          };
        }
        return {
          resultSets: [
            {
              index: 0,
              columns: [
                { name: 'id', dataType: 'int' },
                { name: 'title', dataType: 'nvarchar' },
              ],
              rows: [[1, 'Boardroom']],
              truncated: false,
              elapsedMs: 8,
            },
          ],
          messages: [],
          totalAffectedRows: 1,
          totalElapsedMs: 8,
          hasOpenTransaction: false,
        };
      }),
      cancel: vi.fn(),
      closeTabSession: vi.fn(async (tabId: string) => {
        closedTabs.push(tabId);
      }),
    },
    tabs: {
      listDrafts: vi.fn(async () => []),
      saveDrafts: vi.fn(),
    },
    files: {
      openSql: vi.fn(),
      saveSql: vi.fn(),
    },
  };

  return { api, executedSqls, closedTabs };
}

describe('object-data-client fallback when preload bridge has not restarted', () => {
  it('falls back to listColumns + query.execute + closeTabSession when fetchObjectData/countObjectRows/applyMutations are missing on preload', async () => {
    const { api, executedSqls, closedTabs } = buildLegacyPreloadApi();

    const data = await fetchObjectDataWithFallback(api, 'mssql', {
      connectionId: 'conn-1',
      database: 'emeeting_db',
      schema: 'dbo',
      table: 'rooms',
      page: 1,
      pageSize: 100,
      whereClause: '',
      orderByClause: '',
    });

    expect(data.sql).toBe('SELECT TOP (100) * FROM [dbo].[rooms];');
    expect(data.columns[0].isPrimaryKey).toBe(true);
    expect(data.columns[1].dataType).toBe('nvarchar(100)');
    expect(data.rows).toEqual([[1, 'Boardroom']]);
    expect(closedTabs).toHaveLength(1);

    const total = await countObjectRowsWithFallback(api, 'mssql', {
      connectionId: 'conn-1',
      database: 'emeeting_db',
      schema: 'dbo',
      table: 'rooms',
      whereClause: '',
    });
    expect(total).toBe(42);
    expect(closedTabs).toHaveLength(2);

    await applyObjectMutationsWithFallback(api, 'mssql', {
      connectionId: 'conn-1',
      database: 'emeeting_db',
      statements: ["UPDATE [dbo].[rooms] SET [title] = N'Hall' WHERE [id] = 1;"],
      transactional: true,
    });
    expect(executedSqls).toContain('BEGIN TRANSACTION;');
    expect(executedSqls).toContain('COMMIT;');
    expect(closedTabs).toHaveLength(3);
  });
});
