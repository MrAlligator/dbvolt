import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkspaceStore } from '../../src/renderer/src/store/workspace-store';
import type { DbVoltApi, QueryExecutionRequest } from '../../src/shared/types';

function createMockApi(): {
  api: DbVoltApi;
  executedRequests: QueryExecutionRequest[];
  closedSessionTabs: string[];
  savedDraftSnapshots: number;
} {
  const executedRequests: QueryExecutionRequest[] = [];
  const closedSessionTabs: string[] = [];
  let savedDraftSnapshots = 0;

  const api: DbVoltApi = {
    connections: {
      list: vi.fn(async () => [
        {
          id: 'conn-1',
          name: 'Local MSSQL',
          dialect: 'mssql' as const,
          host: 'localhost',
          port: 1433,
          database: 'Sales',
          hasPassword: true,
          updatedAt: '2026-12-09T00:00:00.000Z',
        },
      ]),
      save: vi.fn(),
      delete: vi.fn(async () => undefined),
      test: vi.fn(async () => ({ ok: true as const, serverVersion: '16.0' })),
      pickSqliteFile: vi.fn(async () => null),
    },
    explorer: {
      listDatabases: vi.fn(async () => ['Sales']),
      listSchemas: vi.fn(async () => ['dbo']),
      listObjects: vi.fn(async () => []),
      listColumns: vi.fn(async () => []),
      scriptObject: vi.fn(async () => 'SELECT TOP 1000 * FROM [dbo].[Orders];'),
      peekForeignKeyRow: vi.fn(),
    },
    query: {
      execute: vi.fn(async (req: QueryExecutionRequest) => {
        executedRequests.push(req);
        return {
          resultSets: [],
          messages: [{ level: 'info' as const, text: 'OK', timestamp: '2026-12-09T00:00:00.000Z' }],
          totalAffectedRows: 1,
          totalElapsedMs: 12,
          hasOpenTransaction: req.sql.includes('BEGIN TRAN'),
          activeDatabase: req.database ?? 'Sales',
        };
      }),
      cancel: vi.fn(async () => undefined),
      closeTabSession: vi.fn(async (tabId: string) => {
        closedSessionTabs.push(tabId);
      }),
    },
    tabs: {
      listDrafts: vi.fn(async () => []),
      saveDrafts: vi.fn(async () => {
        savedDraftSnapshots++;
      }),
    },
    files: {
      openSql: vi.fn(async () => null),
      saveSql: vi.fn(async () => null),
    },
  };

  return {
    api,
    executedRequests,
    closedSessionTabs,
    get savedDraftSnapshots() {
      return savedDraftSnapshots;
    },
  };
}

describe('workspace-store', () => {
  let harness: ReturnType<typeof createMockApi>;

  beforeEach(() => {
    harness = createMockApi();
  });

  it('defaults new tabs to rowLimit 5000 and sends highlighted selection with exact starting line offset', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const activeId = store.getState().activeTabId!;
    const activeTab = store.getState().tabs.find((t) => t.id === activeId)!;
    expect(activeTab.rowLimit).toBe(5000);

    const multiLineDoc = [
      ...Array.from({ length: 41 }, (_, idx) => `-- comment line ${idx + 1}`),
      'SELECT TOP 10 *',
      'FROM dbo.Orders;',
      'SELECT 999;',
    ].join('\n');

    store.getState().updateTabSql(activeId, multiLineDoc);
    const selFrom = multiLineDoc.indexOf('SELECT TOP 10 *');
    const selTo = selFrom + 'SELECT TOP 10 *\nFROM dbo.Orders;'.length;
    store.getState().updateTabSelection(activeId, { from: selFrom, to: selTo });

    await store.getState().runActiveQuery();

    expect(harness.executedRequests).toHaveLength(1);
    expect(harness.executedRequests[0]).toMatchObject({
      tabId: activeId,
      connectionId: 'conn-1',
      sql: 'SELECT TOP 10 *\nFROM dbo.Orders;',
      selectionStartLine: 42,
      rowLimit: 5000,
    });
  });

  it('requires confirmation before closing a tab with an open uncommitted transaction, then rolls back session on forced close', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tabId = store.getState().activeTabId!;
    store.getState().updateTabSql(tabId, 'BEGIN TRAN; UPDATE dbo.Orders SET status = 1;');
    await store.getState().runActiveQuery();

    expect(store.getState().tabs.find((t) => t.id === tabId)?.hasOpenTransaction).toBe(true);

    const firstAttempt = await store.getState().closeTab(tabId);
    expect(firstAttempt.closed).toBe(false);
    expect(firstAttempt.requiresTransactionConfirm).toBe(true);
    expect(harness.closedSessionTabs).toHaveLength(0);

    const confirmed = await store.getState().closeTab(tabId, { forceRollback: true });
    expect(confirmed.closed).toBe(true);
    expect(harness.closedSessionTabs).toContain(tabId);
  });
});
