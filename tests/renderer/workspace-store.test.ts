import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createWorkspaceStore,
  hasUnsavedTabChanges,
} from '../../src/renderer/src/store/workspace-store';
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

  it('starts with zero open tabs when no saved drafts exist, and stays empty when the last tab is closed', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    expect(store.getState().tabs).toHaveLength(0);
    expect(store.getState().activeTabId).toBeNull();

    const createdId = store.getState().openNewTab();
    expect(store.getState().tabs).toHaveLength(1);
    expect(store.getState().activeTabId).toBe(createdId);

    const res = await store.getState().closeTab(createdId);
    expect(res.closed).toBe(true);
    expect(store.getState().tabs).toHaveLength(0);
    expect(store.getState().activeTabId).toBeNull();
  });

  it('defaults new tabs to rowLimit 100 and sends highlighted selection with exact starting line offset', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const activeId = store.getState().openNewTab();
    const activeTab = store.getState().tabs.find((t) => t.id === activeId)!;
    expect(activeTab.rowLimit).toBe(100);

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
      rowLimit: 100,
    });
  });

  it('requires confirmation before closing a tab with an open uncommitted transaction, then rolls back session on forced close', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tabId = store.getState().openNewTab();
    store.getState().updateTabSql(tabId, 'BEGIN TRAN; UPDATE dbo.Orders SET status = 1 WHERE id = 1;');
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

  it('gates updateTabTarget when tab holds an open transaction, then rolls back old session on confirmation', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tabId = store.getState().openNewTab();
    store.getState().updateTabSql(tabId, 'BEGIN TRAN; UPDATE dbo.Orders SET status = 2 WHERE id = 2;');
    await store.getState().runActiveQuery();

    const blocked = await store.getState().updateTabTarget(tabId, null, null);
    expect(blocked.changed).toBe(false);
    expect(blocked.requiresTransactionConfirm).toBe(true);
    expect(store.getState().tabs.find((t) => t.id === tabId)?.connectionId).toBe('conn-1');

    const forced = await store
      .getState()
      .updateTabTarget(tabId, null, null, { forceRollback: true });
    expect(forced.changed).toBe(true);
    expect(harness.closedSessionTabs).toContain(tabId);
    expect(store.getState().tabs.find((t) => t.id === tabId)?.hasOpenTransaction).toBe(false);
  });

  it('normalizes CRLF on opened .sql files, focuses messages tab when partial results include an error, and duplicates connections', async () => {
    (harness.api.files.openSql as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      filePath: 'D:\\scripts\\crlf.sql',
      content: 'SELECT 1;\r\nSELECT 2;\r\n',
    });
    (harness.api.connections.save as ReturnType<typeof vi.fn>).mockImplementationOnce(
      async (input) => ({
        ...input,
        id: 'conn-copy',
        hasPassword: Boolean(input.keepExistingPassword),
        updatedAt: '2026-12-09T01:00:00.000Z',
      })
    );

    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    await store.getState().openSqlFromDisk();
    const openedTab = store.getState().tabs.find((t) => t.id === store.getState().activeTabId)!;
    expect(openedTab.sql).toBe('SELECT 1;\nSELECT 2;\n');
    expect(openedTab.isDirty).toBe(false);

    (harness.api.query.execute as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      resultSets: [
        {
          index: 0,
          columns: [{ name: 'ok', dataType: 'int' }],
          rows: [[1]],
          truncated: false,
          elapsedMs: 2,
        },
      ],
      messages: [
        { level: 'error', text: 'Batch 2 failed', line: 2, timestamp: '2026-12-09T00:00:00.000Z' },
      ],
      totalAffectedRows: 0,
      totalElapsedMs: 5,
      hasOpenTransaction: false,
    });
    await store.getState().runActiveQuery();
    expect(
      store.getState().tabs.find((t) => t.id === openedTab.id)?.activeSubView
    ).toBe('messages');

    const duplicated = await store.getState().duplicateConnection('conn-1');
    expect(duplicated?.name).toBe('Local MSSQL (Copy)');
    expect(harness.api.connections.save).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Local MSSQL (Copy)',
        id: undefined,
      })
    );
  });

  it('defaults UI language to English ("en") and theme to "midnight", and updates theme, language, sidebar, and settings state', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    expect(store.getState().language).toBe('en');
    expect(store.getState().theme).toBe('midnight');
    expect(store.getState().sidebarCollapsed).toBe(false);
    expect(store.getState().settingsOpen).toBe(false);

    store.getState().setLanguage('id');
    expect(store.getState().language).toBe('id');

    store.getState().setTheme('ocean');
    expect(store.getState().theme).toBe('ocean');

    store.getState().cycleTheme();
    expect(store.getState().theme).toBe('nord');
    store.getState().cycleTheme();
    expect(store.getState().theme).toBe('monokai');
    store.getState().cycleTheme();
    expect(store.getState().theme).toBe('daylight');
    store.getState().cycleTheme();
    expect(store.getState().theme).toBe('warm-paper');
    store.getState().cycleTheme();
    expect(store.getState().theme).toBe('midnight');

    store.getState().setEditorTabSize(4);
    store.getState().setGridNullDisplay('NULL_UPPER');
    const exported = store.getState().exportUiPreferencesJson();
    store.getState().resetUiPreferences();
    expect(store.getState().editorTabSize).toBe(2);
    expect(store.getState().gridNullDisplay).toBe('null');
    const importRes = store.getState().importUiPreferencesJson(exported);
    expect(importRes.ok).toBe(true);
    expect(store.getState().editorTabSize).toBe(4);
    expect(store.getState().gridNullDisplay).toBe('NULL_UPPER');

    store.getState().toggleSidebar();
    expect(store.getState().sidebarCollapsed).toBe(true);

    store.getState().setSettingsOpen(true);
    expect(store.getState().settingsOpen).toBe(true);

    expect(store.getState().fontScale).toBe('default');
    store.getState().zoomInFont();
    expect(store.getState().fontScale).toBe('large');
    store.getState().zoomInFont();
    expect(store.getState().fontScale).toBe('xlarge');
    store.getState().zoomInFont();
    expect(store.getState().fontScale).toBe('xlarge');
    store.getState().zoomOutFont();
    expect(store.getState().fontScale).toBe('large');
    store.getState().resetFontScale();
    expect(store.getState().fontScale).toBe('default');
  });

  it('opens and deduplicates Object Detail Tabs across tables and routines without persisting them as .sql drafts', async () => {
    let persistedDrafts: unknown[] = [];
    (harness.api.tabs.saveDrafts as ReturnType<typeof vi.fn>).mockImplementation(
      async (drafts: unknown[]) => {
        persistedDrafts = drafts;
      }
    );

    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tblTabId = store.getState().openObjectTab({
      connectionId: 'conn-1',
      database: 'Sales',
      schema: 'dbo',
      name: 'tbvSalesDetail',
      objectKind: 'table',
    });

    const tblTab = store.getState().tabs.find((t) => t.id === tblTabId)!;
    expect(tblTab.tabType).toBe('object');
    expect(tblTab.title).toBe('tbvSalesDetail');
    expect(tblTab.objectTarget?.activeSection).toBe('data');

    // Opening a procedure defaults to 'definition'
    const procTabId = store.getState().openObjectTab({
      connectionId: 'conn-1',
      database: 'Sales',
      schema: 'dbo',
      name: 'sp_Reconcile',
      objectKind: 'procedure',
    });
    expect(
      store.getState().tabs.find((t) => t.id === procTabId)?.objectTarget?.activeSection
    ).toBe('definition');

    // Re-opening the same table focuses existing tab (no duplicate) and switches section if requested
    const reopenedId = store.getState().openObjectTab({
      connectionId: 'conn-1',
      database: 'Sales',
      schema: 'dbo',
      name: 'tbvSalesDetail',
      objectKind: 'table',
      activeSection: 'structure',
    });
    expect(reopenedId).toBe(tblTabId);
    expect(store.getState().tabs).toHaveLength(2);
    expect(store.getState().activeTabId).toBe(tblTabId);
    expect(
      store.getState().tabs.find((t) => t.id === tblTabId)?.objectTarget?.activeSection
    ).toBe('structure');

    store.getState().setObjectTabDirty(tblTabId, true);
    expect(store.getState().tabs.find((t) => t.id === tblTabId)?.isDirty).toBe(true);

    // Calling setObjectTabDirty or setObjectTabSection with unchanged values MUST NOT
    // emit store updates or clone tabs (prevents React Maximum update depth exceeded loop!)
    const tabsRefBefore = store.getState().tabs;
    let notifyCount = 0;
    const unsub = store.subscribe(() => {
      notifyCount++;
    });
    store.getState().setObjectTabDirty(tblTabId, true);
    store.getState().setObjectTabSection(tblTabId, 'structure');
    unsub();
    expect(notifyCount).toBe(0);
    expect(store.getState().tabs).toBe(tabsRefBefore);

    // Opening one regular .sql query tab persists ONLY the query tab to drafts
    const queryId = store.getState().openNewTab({ sql: 'SELECT 1;' });
    await new Promise((r) => setTimeout(r, 400));
    expect(persistedDrafts).toHaveLength(1);
    expect((persistedDrafts[0] as { id: string }).id).toBe(queryId);
  });

  it('disconnects an active connection (including HMR fallback when api.connections.disconnect is absent), clears its explorer caches, sets disconnectedConnectionIds, and clears offline state on reconnect', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    await store.getState().loadDatabases('conn-1');
    await store.getState().loadSchemas('conn-1', 'Sales');
    expect(store.getState().databasesByConn['conn-1']).toEqual(['Sales']);
    expect(store.getState().schemasByDb['conn-1::Sales']).toEqual(['dbo']);

    const tabId = store.getState().openNewTab();
    store.getState().updateTabSql(tabId, 'BEGIN TRAN; SELECT 1;');
    await store.getState().runActiveQuery();
    expect(store.getState().tabs.find((t) => t.id === tabId)?.hasOpenTransaction).toBe(true);

    // harness.api.connections.disconnect is intentionally undefined to verify HMR preload fallback
    await store.getState().disconnectConnection('conn-1');

    expect(store.getState().disconnectedConnectionIds['conn-1']).toBe(true);
    expect(store.getState().databasesByConn['conn-1']).toBeUndefined();
    expect(store.getState().schemasByDb['conn-1::Sales']).toBeUndefined();
    expect(harness.closedSessionTabs).toContain(tabId);
    expect(store.getState().tabs.find((t) => t.id === tabId)?.hasOpenTransaction).toBe(false);

    // Explicitly re-expanding / loading databases clears disconnectedConnectionIds
    await store.getState().loadDatabases('conn-1');
    expect(store.getState().disconnectedConnectionIds['conn-1']).toBeFalsy();
    expect(store.getState().databasesByConn['conn-1']).toEqual(['Sales']);
  });

  it('updates connection groupName and environment via updateConnectionMeta while preserving existing password and database', async () => {
    (harness.api.connections.save as ReturnType<typeof vi.fn>).mockImplementationOnce(
      async (input) => ({
        ...input,
        id: input.id ?? 'conn-1',
        hasPassword: Boolean(input.keepExistingPassword),
        updatedAt: '2026-12-09T02:00:00.000Z',
      })
    );

    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    await store.getState().updateConnectionMeta('conn-1', {
      groupName: 'Production',
      environment: 'production',
    });

    expect(harness.api.connections.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'conn-1',
        database: 'Sales',
        groupName: 'Production',
        environment: 'production',
        keepExistingPassword: true,
      })
    );
  });

  it('rethrows loadSchemaBundle errors when throwOnError is requested so exports and catalog indexing never report false success', async () => {
    harness.api.explorer.getSchemaBundle = vi.fn(async () => {
      throw new Error('SELECT permission denied on sys.objects');
    });

    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    // Default background autocomplete call remains non-throwing
    const silent = await store.getState().loadSchemaBundle('conn-1', 'Sales');
    expect(silent).toBeNull();

    // Explicit export/index call with throwOnError surfaces the real failure
    await expect(
      store.getState().loadSchemaBundle('conn-1', 'Sales', true, { throwOnError: true })
    ).rejects.toThrow(/permission denied/i);
  });

  it('routes Ctrl+S (triggerPrimarySave) to built-in Query Vault without OS folder dialogs, updates in-place on subsequent saves, and deduplicates openSavedQueryInTab', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tabId = store.getState().openNewTab({
      sql: 'SELECT TOP 25 * FROM [dbo].[Orders] ORDER BY OrderDate DESC;',
    });
    store.getState().updateTabSql(
      tabId,
      'SELECT TOP 25 * FROM [dbo].[Orders] WHERE Status = 1;'
    );
    expect(store.getState().tabs.find((t) => t.id === tabId)?.isDirty).toBe(true);

    // First Ctrl+S on a new tab opens internal Vault modal (NEVER calls OS files.saveSql!)
    await store.getState().triggerPrimarySave();
    expect(harness.api.files.saveSql).not.toHaveBeenCalled();
    expect(store.getState().vaultSaveModal.open).toBe(true);
    expect(store.getState().vaultSaveModal.suggestedTitle).toBe('Orders_query');

    // User presses Enter in internal Vault modal
    const saved = await store.getState().confirmSaveToVault({
      title: 'Active Sales Orders',
      collection: 'Sales',
    });
    expect(saved?.title).toBe('Active Sales Orders');
    expect(store.getState().vaultSaveModal.open).toBe(false);

    const boundTab = store.getState().tabs.find((t) => t.id === tabId)!;
    expect(boundTab.savedQueryId).toBe(saved!.id);
    expect(boundTab.title).toBe('Active Sales Orders');
    expect(boundTab.isDirty).toBe(false);

    // Subsequent edit + Ctrl+S saves IMMEDIATELY in-place to Query Vault with zero modal and zero OS dialog!
    store.getState().updateTabSql(
      tabId,
      'SELECT TOP 50 * FROM [dbo].[Orders] WHERE Status = 2;'
    );
    expect(store.getState().tabs.find((t) => t.id === tabId)?.isDirty).toBe(true);

    await store.getState().triggerPrimarySave();
    expect(store.getState().vaultSaveModal.open).toBe(false);
    expect(harness.api.files.saveSql).not.toHaveBeenCalled();
    expect(store.getState().tabs.find((t) => t.id === tabId)?.isDirty).toBe(false);
    expect(store.getState().savedQueries[0].sql).toContain('TOP 50');

    // Clicking the item in Query Vault while already open focuses existing tab instead of duplicating
    const otherId = store.getState().openNewTab({ sql: 'SELECT 1;' });
    expect(store.getState().activeTabId).toBe(otherId);
    const focusedId = store.getState().openSavedQueryInTab(saved!.id);
    expect(focusedId).toBe(tabId);
    expect(store.getState().activeTabId).toBe(tabId);
    expect(store.getState().tabs).toHaveLength(2);

    // Closing the tab and reopening from Query Vault restores SQL + connectionId + database
    await store.getState().closeTab(tabId);
    const reopenedId = store.getState().openSavedQueryInTab(saved!.id);
    const reopenedTab = store.getState().tabs.find((t) => t.id === reopenedId)!;
    expect(reopenedTab.savedQueryId).toBe(saved!.id);
    expect(reopenedTab.sql).toContain('TOP 50');
    expect(reopenedTab.connectionId).toBe('conn-1');
    expect(reopenedTab.database).toBe('Sales');

    // Deleting from Vault unlinks savedQueryId without destroying open tab text
    await store.getState().deleteSavedQuery(saved!.id);
    expect(store.getState().savedQueries).toHaveLength(0);
    expect(store.getState().tabs.find((t) => t.id === reopenedId)?.savedQueryId).toBeNull();
  });

  it('clears isDirty and hasUnsavedTabChanges when saving a Vault tab by explicit tabId or with stale connectionId', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const vaultTabId = store.getState().openNewTab({
      title: 'Work With Orion',
      connectionId: 'deleted-conn-999',
      database: 'orion2602',
      sql: 'SELECT 1;',
    });
    await store.getState().triggerPrimarySave(vaultTabId);
    const saved = await store.getState().confirmSaveToVault({ title: 'Work With Orion' });
    expect(saved?.connectionId).toBeNull();

    store.getState().updateTabSql(vaultTabId, 'SELECT 2;');
    const secondTabId = store.getState().openNewTab({ sql: 'SELECT 3;' });
    expect(store.getState().activeTabId).toBe(secondTabId);

    // Save the non-active Vault tab explicitly (e.g. from split pane Unsaved badge)
    await store.getState().triggerPrimarySave(vaultTabId);
    const updatedTab = store.getState().tabs.find((t) => t.id === vaultTabId)!;
    expect(updatedTab.isDirty).toBe(false);
    expect(hasUnsavedTabChanges(updatedTab)).toBe(false);
  });

  it('does not auto-open Record Inspector on grid row click unless openDrawer is explicitly requested', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    expect(store.getState().inspectorOpen).toBe(false);

    store.getState().inspectGridRow({
      columns: [{ name: 'username', dataType: 'varchar' }],
      row: ['budi.santoso'],
      rowIndex: 1,
      tableLabel: 'users',
    });

    // Row data is recorded, but closed drawer stays closed!
    expect(store.getState().inspectedRow?.row).toEqual(['budi.santoso']);
    expect(store.getState().inspectorOpen).toBe(false);

    // Explicit button click opens drawer
    store.getState().inspectGridRow(
      {
        columns: [{ name: 'username', dataType: 'varchar' }],
        row: ['siti.rahma'],
        rowIndex: 2,
        tableLabel: 'users',
      },
      { openDrawer: true }
    );
    expect(store.getState().inspectorOpen).toBe(true);
  });

  it('hides/closes results panel, dismisses individual stacked result sets, and auto-reopens results on next query run', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tabId = store.getState().openNewTab({ sql: 'SELECT 1; SELECT 2;' });

    (harness.api.query.execute as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      resultSets: [
        {
          index: 0,
          columns: [{ name: 'a', dataType: 'int' }],
          rows: [[1]],
          truncated: false,
          elapsedMs: 3,
        },
        {
          index: 1,
          columns: [{ name: 'b', dataType: 'int' }],
          rows: [[2]],
          truncated: false,
          elapsedMs: 4,
        },
      ],
      messages: [],
      totalAffectedRows: 0,
      totalElapsedMs: 7,
      hasOpenTransaction: false,
    });

    await store.getState().runActiveQuery({ mode: 'all' });
    expect(store.getState().tabs.find((t) => t.id === tabId)?.result?.resultSets).toHaveLength(2);
    expect(store.getState().tabs.find((t) => t.id === tabId)?.resultsHidden).toBe(false);

    // Dismiss first stacked result set -> keeps second result set open
    store.getState().dismissTabResultSet(tabId, 0);
    const remaining = store.getState().tabs.find((t) => t.id === tabId)?.result?.resultSets ?? [];
    expect(remaining).toHaveLength(1);
    expect(remaining[0].columns[0].name).toBe('b');

    // Hide/close entire results pane -> sets resultsHidden = true, then running query reopens it
    store.getState().setTabResultsHidden(tabId, true);
    expect(store.getState().tabs.find((t) => t.id === tabId)?.resultsHidden).toBe(true);

    await store.getState().runActiveQuery({ mode: 'all' });
    expect(store.getState().tabs.find((t) => t.id === tabId)?.resultsHidden).toBe(false);
  });

  it('executes only the single SQL statement under the cursor in smart mode, and executes the full script in all mode', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const script = [
      'SELECT * FROM dbo.users;',
      '',
      'SELECT * FROM dbo.roles;',
      '',
      'SELECT * FROM dbo.permissions;',
    ].join('\n');

    const tabId = store.getState().openNewTab({ sql: script });
    const cursorInRoles = script.indexOf('dbo.roles');

    await store.getState().runActiveQuery({
      mode: 'smart',
      cursorOffset: cursorInRoles,
    });

    expect(harness.executedRequests).toHaveLength(1);
    expect(harness.executedRequests[0].sql).toBe('SELECT * FROM dbo.roles;');
    expect(harness.executedRequests[0].selectionStartLine).toBe(3);

    await store.getState().runActiveQuery({ mode: 'all' });
    expect(harness.executedRequests).toHaveLength(2);
    expect(harness.executedRequests[1].sql).toBe(script);
  });

  it('wakes disconnected target connection, resolves a preferred user database when conn.database is empty, and preloads schemaBundle on updateTabTarget', async () => {
    (harness.api.connections.list as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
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
      {
        id: 'conn-mysql',
        name: 'Local MySQL',
        dialect: 'mysql' as const,
        host: '127.0.0.1',
        port: 3306,
        database: '',
        hasPassword: true,
        updatedAt: '2026-12-09T00:00:00.000Z',
      },
    ]);

    (harness.api.explorer.listDatabases as ReturnType<typeof vi.fn>).mockImplementation(
      async (connId: string) => {
        if (connId === 'conn-mysql') {
          return ['information_schema', 'mysql', 'performance_schema', 'shop_db'];
        }
        return ['Sales'];
      }
    );

    const mockGetSchemaBundle = vi.fn(async (_connId: string, db: string) => ({
      database: db,
      defaultSchema: db,
      objects: [
        {
          schema: db,
          name: 'products',
          kind: 'table' as const,
          columns: [{ name: 'id', dataType: 'int' }],
        },
      ],
    }));
    harness.api.explorer.getSchemaBundle = mockGetSchemaBundle;

    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tabId = store.getState().openNewTab({
      connectionId: 'conn-1',
      database: 'Sales',
      sql: 'SELECT * FROM dbo.Orders;',
    });

    // Disconnect conn-mysql first, then select it in the tab's Connection dropdown
    await store.getState().disconnectConnection('conn-mysql');
    expect(store.getState().disconnectedConnectionIds['conn-mysql']).toBe(true);

    await store.getState().updateTabTarget(tabId, 'conn-mysql');

    // Wait for async database resolution & schema bundle preload
    await vi.waitFor(() => {
      expect(store.getState().disconnectedConnectionIds['conn-mysql']).toBeFalsy();
      const updatedTab = store.getState().tabs.find((t) => t.id === tabId);
      expect(updatedTab?.connectionId).toBe('conn-mysql');
      expect(updatedTab?.database).toBe('shop_db');
      expect(store.getState().schemaBundles['conn-mysql::shop_db']).toBeDefined();
    });

    expect(mockGetSchemaBundle).toHaveBeenCalledWith('conn-mysql', 'shop_db');
  });

  it('supports running queries into a new result tab (Ctrl+\\ / inNewResultTab), switching/pinning result tabs, and closing individual result tabs', async () => {
    (harness.api.query.execute as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        resultSets: [
          {
            index: 0,
            columns: [{ name: 'user_id', dataType: 'int' }],
            rows: [[1]],
            truncated: false,
            elapsedMs: 4,
          },
        ],
        messages: [],
        totalAffectedRows: 0,
        totalElapsedMs: 4,
        hasOpenTransaction: false,
      })
      .mockResolvedValueOnce({
        resultSets: [
          {
            index: 0,
            columns: [{ name: 'role_name', dataType: 'varchar' }],
            rows: [['admin']],
            truncated: false,
            elapsedMs: 5,
          },
        ],
        messages: [],
        totalAffectedRows: 0,
        totalElapsedMs: 5,
        hasOpenTransaction: false,
      })
      .mockResolvedValueOnce({
        resultSets: [
          {
            index: 0,
            columns: [{ name: 'perm', dataType: 'varchar' }],
            rows: [['read']],
            truncated: false,
            elapsedMs: 3,
          },
        ],
        messages: [],
        totalAffectedRows: 0,
        totalElapsedMs: 3,
        hasOpenTransaction: false,
      });

    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const script = 'SELECT * FROM dbo.users;\nSELECT * FROM dbo.user_role;';
    const tabId = store.getState().openNewTab({ sql: script });

    // 1. Normal F5 run -> creates Result 1 (users)
    await store.getState().runActiveQuery({ mode: 'smart', cursorOffset: 5 });
    let tab = store.getState().tabs.find((t) => t.id === tabId)!;
    expect(tab.resultTabs).toHaveLength(1);
    expect(tab.resultTabs?.[0].title).toContain('users');
    expect(tab.result?.resultSets[0].columns[0].name).toBe('user_id');

    // 2. Ctrl+\ (inNewResultTab: true) -> keeps Result 1 intact and opens Result 2 (user_role)!
    await store.getState().runActiveQuery({
      mode: 'smart',
      cursorOffset: script.indexOf('user_role'),
      inNewResultTab: true,
    });
    tab = store.getState().tabs.find((t) => t.id === tabId)!;
    expect(tab.resultTabs).toHaveLength(2);
    expect(tab.resultTabs?.[0].result?.resultSets[0].columns[0].name).toBe('user_id');
    expect(tab.resultTabs?.[1].title).toContain('user_role');
    expect(tab.result?.resultSets[0].columns[0].name).toBe('role_name');

    // 3. Switch back to Result 1 -> tab.result immediately reflects Result 1
    const res1Id = tab.resultTabs![0].id;
    const res2Id = tab.resultTabs![1].id;
    store.getState().setActiveResultTab(tabId, res1Id);
    expect(store.getState().tabs.find((t) => t.id === tabId)?.result?.resultSets[0].columns[0].name).toBe(
      'user_id'
    );

    // 4. Pin Result 1 -> running normal F5 creates Result 3 instead of overwriting pinned Result 1!
    store.getState().togglePinResultTab(tabId, res1Id);
    expect(store.getState().tabs.find((t) => t.id === tabId)?.resultTabs?.[0].pinned).toBe(true);

    await store.getState().runActiveQuery({ mode: 'smart', cursorOffset: 5 });
    tab = store.getState().tabs.find((t) => t.id === tabId)!;
    expect(tab.resultTabs).toHaveLength(3);
    expect(tab.resultTabs?.[0].result?.resultSets[0].columns[0].name).toBe('user_id');

    // 5. Close Result 2 -> leaves 2 result tabs open
    store.getState().closeResultTab(tabId, res2Id);
    expect(store.getState().tabs.find((t) => t.id === tabId)?.resultTabs).toHaveLength(2);
  });

  it('alerts before closing dirty query/object tabs or exiting the app with unsaved changes, and supports Save & Close or Discard & Close', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    // 1. Dirty SQL query tab blocks immediate close until Save & Close or Discard & Close
    const queryTabId = store.getState().openNewTab({ title: 'report.sql' });
    store.getState().updateTabSql(queryTabId, 'SELECT * FROM dbo.users;');

    const blockedQueryClose = await store.getState().closeTab(queryTabId);
    expect(blockedQueryClose.closed).toBe(false);
    expect(blockedQueryClose.requiresUnsavedConfirm).toBe(true);
    expect(store.getState().pendingUnsavedCloseTabId).toBe(queryTabId);

    // App exit check also blocks and opens pendingAppCloseConfirm when dirty tabs exist
    expect(store.getState().requestAppClose()).toBe(false);
    expect(store.getState().pendingAppCloseConfirm).toBe(true);
    store.getState().dismissAppCloseConfirm();
    expect(store.getState().pendingAppCloseConfirm).toBe(false);

    // Save & Close on an untitled query opens Vault Save Modal, and confirming Vault save closes the tab!
    await store.getState().saveAndCloseTab(queryTabId);
    expect(store.getState().vaultSaveModal.open).toBe(true);
    await store.getState().confirmSaveToVault({ title: 'Users Report' });
    expect(store.getState().tabs.find((t) => t.id === queryTabId)).toBeUndefined();

    // 2. Dirty Object Detail Tab (e.g. unsaved cell/structure edits) blocks immediate close, then closes on forceDiscard
    const objTabId = store.getState().openObjectTab({
      connectionId: 'conn-1',
      database: 'Sales',
      schema: 'dbo',
      name: 'Orders',
      objectKind: 'table',
    });
    store.getState().setObjectTabDirty(objTabId, true);

    const blockedObjClose = await store.getState().closeTab(objTabId);
    expect(blockedObjClose.closed).toBe(false);
    expect(blockedObjClose.requiresUnsavedConfirm).toBe(true);
    expect(store.getState().pendingUnsavedCloseTabId).toBe(objTabId);

    const forcedDiscard = await store.getState().closeTab(objTabId, { forceDiscard: true });
    expect(forcedDiscard.closed).toBe(true);
    expect(store.getState().tabs).toHaveLength(0);

    // With 0 dirty tabs remaining, requestAppClose returns true immediately
    expect(store.getState().requestAppClose()).toBe(true);
  });

  it('executes SQL across multiple databases in parallel (runMultiTargetQuery) and opens per-DB result tabs plus a Compare tab', async () => {
    (harness.api.query.execute as ReturnType<typeof vi.fn>).mockImplementation(
      async (req: QueryExecutionRequest) => ({
        resultSets: [
          {
            index: 0,
            columns: [
              { name: 'id', dataType: 'int', isPrimaryKey: true },
              { name: 'env_val', dataType: 'varchar' },
            ],
            rows: req.database === 'emeeting_trial' ? [[1, 'trial']] : [[1, 'live']],
            truncated: false,
            elapsedMs: 5,
          },
        ],
        messages: [],
        totalAffectedRows: 0,
        totalElapsedMs: 5,
        hasOpenTransaction: false,
      })
    );

    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tabId = store.getState().openNewTab({
      connectionId: 'conn-1',
      database: 'emeeting_trial',
      sql: 'SELECT * FROM dbo.system_settings;',
    });

    await store.getState().runMultiTargetQuery({
      targets: [
        { connectionId: 'conn-1', database: 'emeeting_trial' },
        { connectionId: 'conn-1', database: 'emeeting_live' },
      ],
    });

    const tab = store.getState().tabs.find((t) => t.id === tabId)!;
    // Creates 2 individual DB result tabs + 1 active Compare result tab = 3 tabs
    expect(tab.resultTabs).toHaveLength(3);
    const compareEntry = tab.resultTabs!.find((rt) => rt.id === tab.activeResultTabId)!;
    expect(compareEntry.multiDbComparison?.outcomes).toHaveLength(2);
    expect(compareEntry.multiDbComparison?.outcomes.map((o) => o.database)).toEqual([
      'emeeting_trial',
      'emeeting_live',
    ]);
    // Ephemeral multi-DB sessions are cleaned up automatically
    expect(harness.closedSessionTabs.length).toBeGreaterThanOrEqual(2);
  });

  it('persists defaultRowLimit changes via setDefaultRowLimit and inherits them on openNewTab', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    expect(store.getState().defaultRowLimit).toBe(100);

    store.getState().setDefaultRowLimit(250);
    expect(store.getState().defaultRowLimit).toBe(250);
    const tabId = store.getState().openNewTab();
    expect(store.getState().tabs.find((t) => t.id === tabId)?.rowLimit).toBe(250);

    store.getState().setDefaultRowLimit(null);
    const tabId2 = store.getState().openNewTab();
    expect(store.getState().tabs.find((t) => t.id === tabId2)?.rowLimit).toBeNull();
  });

  it('updates rowLimit and re-runs the exact SQL batch when reRunResultTab is invoked', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tabId = store.getState().openNewTab({ sql: 'SELECT * FROM dbo.Orders;\nSELECT 1;' });
    store.getState().updateTabSelection(tabId, { from: 0, to: 25 });
    await store.getState().runActiveQuery();
    expect(harness.executedRequests[0].rowLimit).toBe(100);

    store.getState().updateTabRowLimit(tabId, 250);
    await store.getState().reRunResultTab(tabId, store.getState().tabs[0].activeResultTabId);
    expect(harness.executedRequests[1].sql).toBe('SELECT * FROM dbo.Orders;');
    expect(harness.executedRequests[1].rowLimit).toBe(250);
  });

  it('splits editor right with move or companion blank tab, maintains activeTabId focus sync, and auto-closes split when right empties', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tab1 = store.getState().openNewTab({ title: 'Q1' });
    store.getState().splitEditorRight(tab1);
    expect(store.getState().splitGroupOpen).toBe(true);
    expect(store.getState().tabs).toHaveLength(2);
    expect(store.getState().activeGroupId).toBe('right');
    const rightTab = store.getState().activeTabByGroup.right!;
    expect(rightTab).not.toBe(tab1);
    expect(store.getState().activeTabId).toBe(rightTab);

    // Focusing left switches activeTabId cleanly
    store.getState().setActiveGroup('left');
    expect(store.getState().activeTabId).toBe(tab1);

    // Moving a second left tab to right and closing right tabs auto-closes split when right empties
    const tabLeft2 = store.getState().openNewTab({ title: 'Q3' });
    expect(store.getState().tabs.find((t) => t.id === tabLeft2)?.groupId ?? 'left').toBe('left');
    store.getState().moveTabToGroup(tabLeft2, 'right');
    expect(store.getState().activeGroupId).toBe('right');
    expect(store.getState().activeTabByGroup.right).toBe(tabLeft2);

    await store.getState().closeTab(rightTab);
    await store.getState().closeTab(tabLeft2);
    expect(store.getState().splitGroupOpen).toBe(false);
    expect(store.getState().activeGroupId).toBe('left');
    expect(store.getState().activeTabId).toBe(tab1);
  });

  it('executes left and right group queries against their explicit tabIds independently', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const leftId = store.getState().openNewTab({ sql: 'SELECT 111;' });
    store.getState().splitEditorRight(leftId);
    const rightId = store.getState().activeTabByGroup.right!;
    store.getState().updateTabSql(rightId, 'SELECT 222;');

    // Even while right is focused, running leftId via runTabQuery targets SELECT 111
    await store.getState().runTabQuery(leftId);
    expect(harness.executedRequests[0].tabId).toBe(leftId);
    expect(harness.executedRequests[0].sql).toBe('SELECT 111;');
  });

  it('toggles side-by-side results layout and secondary result tab selection safely across closes', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();
    const tabId = store.getState().openNewTab({ sql: 'SELECT 1; SELECT 2;' });

    await store.getState().runTabQuery(tabId);
    const rt1 = store.getState().tabs[0].activeResultTabId!;
    await store.getState().runTabQuery(tabId, { inNewResultTab: true });
    const rt2 = store.getState().tabs[0].activeResultTabId!;

    expect(rt1).not.toBe(rt2);
    store.getState().toggleSplitResultTab(tabId, rt1);
    let tab = store.getState().tabs.find((t) => t.id === tabId)!;
    expect(tab.resultsLayoutMode).toBe('split');
    expect(tab.splitSecondaryResultTabId).toBe(rt1);

    // Closing the secondary result tab automatically clears stale split pointer
    store.getState().closeResultTab(tabId, rt1);
    tab = store.getState().tabs.find((t) => t.id === tabId)!;
    expect(tab.splitSecondaryResultTabId).toBeNull();
  });

  it('keeps activeTabId synchronized with activeGroupId when opening an already-open saved query across split groups', async () => {
    const store = createWorkspaceStore({
      ...harness.api,
      savedQueries: {
        list: vi.fn(async () => [
          {
            id: 'sq-1',
            title: 'Orders Audit',
            sql: 'SELECT 1;',
            connectionId: 'conn-1',
            database: 'Sales',
            pinned: false,
            createdAt: '2026-12-11T00:00:00.000Z',
            updatedAt: '2026-12-11T00:00:00.000Z',
          },
        ]),
        save: vi.fn(),
        delete: vi.fn(async () => undefined),
      },
    });
    await store.getState().bootstrap();

    const leftSavedId = store.getState().openSavedQueryInTab('sq-1')!;
    store.getState().splitEditorRight(leftSavedId);
    expect(store.getState().activeGroupId).toBe('right');
    expect(store.getState().activeTabId).toBe(store.getState().activeTabByGroup.right);

    // Re-opening the saved query that lives in 'left' must focus 'left' too
    store.getState().openSavedQueryInTab('sq-1');
    expect(store.getState().activeGroupId).toBe('left');
    expect(store.getState().activeTabByGroup.left).toBe(leftSavedId);
    expect(store.getState().activeTabId).toBe(leftSavedId);
  });

  it('reRunResultTab preserves selectionStartLine and routes per-DB Multi-DB tabs to their target database without mutating limit on cancel', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tabId = store.getState().openNewTab({
      connectionId: 'conn-1',
      database: 'Sales',
      sql: '-- line 1\n-- line 2\nSELECT * FROM dbo.Orders;',
    });
    const selFrom = store.getState().tabs[0].sql.indexOf('SELECT * FROM dbo.Orders;');
    store.getState().updateTabSelection(tabId, {
      from: selFrom,
      to: store.getState().tabs[0].sql.length,
    });
    await store.getState().runTabQuery(tabId);
    expect(harness.executedRequests[0].selectionStartLine).toBe(3);

    const rtId = store.getState().tabs[0].activeResultTabId!;
    await store.getState().reRunResultTab(tabId, rtId, 300);
    expect(harness.executedRequests[1].selectionStartLine).toBe(3);
    expect(harness.executedRequests[1].rowLimit).toBe(300);

    // Multi-DB per-DB result tab remembers its own target database when re-run
    await store.getState().runMultiTargetQueryForTab(tabId, {
      targets: [
        { connectionId: 'conn-1', database: 'TrialDb' },
        { connectionId: 'conn-1', database: 'LiveDb' },
      ],
    });
    const rts = store.getState().tabs.find((t) => t.id === tabId)!.resultTabs!;
    const liveRt = rts.find((rt) => rt.title.includes('LiveDb'))!;
    expect(liveRt).toBeTruthy();

    await store.getState().reRunResultTab(tabId, liveRt.id, 50);
    const lastReq = harness.executedRequests[harness.executedRequests.length - 1];
    expect(lastReq.database).toBe('LiveDb');
    expect(lastReq.rowLimit).toBe(50);
  });

  it('gates dangerous SQL statements (DELETE/UPDATE without WHERE, TRUNCATE, DROP) behind confirmation and executes on confirm', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();
    const tabId = store.getState().openNewTab({
      connectionId: 'conn-1',
      sql: 'DELETE FROM dbo.Orders;',
    });

    await store.getState().runTabQuery(tabId);
    expect(harness.executedRequests).toHaveLength(0);
    expect(store.getState().pendingDangerousRun?.tabId).toBe(tabId);
    expect(store.getState().pendingDangerousRun?.findings[0]?.kind).toBe('delete_no_where');

    // Confirm executes the guarded query
    await store.getState().confirmPendingDangerousRun();
    expect(store.getState().pendingDangerousRun).toBeNull();
    expect(harness.executedRequests).toHaveLength(1);
    expect(harness.executedRequests[0].sql).toBe('DELETE FROM dbo.Orders;');
  });

  it('records executed queries into queryHistory and allows clearing history', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();
    const tabId = store.getState().openNewTab({
      connectionId: 'conn-1',
      database: 'Sales',
      sql: 'SELECT 1 AS ok;',
    });

    await store.getState().runTabQuery(tabId);
    expect(store.getState().queryHistory).toHaveLength(1);
    expect(store.getState().queryHistory[0]).toMatchObject({
      sql: 'SELECT 1 AS ok;',
      connectionId: 'conn-1',
      database: 'Sales',
      status: 'ok',
    });

    await store.getState().clearQueryHistory();
    expect(store.getState().queryHistory).toHaveLength(0);
  });

  it('opens and deduplicates table/schema diagram tabs and opens query JOIN diagram tabs', async () => {
    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();

    const tblDiagram1 = store.getState().openDiagramTab({
      mode: 'table',
      connectionId: 'conn-1',
      database: 'Sales',
      schema: 'dbo',
      table: 'Orders',
    });
    const tblDiagram2 = store.getState().openDiagramTab({
      mode: 'table',
      connectionId: 'conn-1',
      database: 'Sales',
      schema: 'dbo',
      table: 'Orders',
    });
    expect(tblDiagram2).toBe(tblDiagram1);

    const queryDiagramId = store.getState().openDiagramTab({
      mode: 'query',
      connectionId: 'conn-1',
      database: 'Sales',
      sql: 'SELECT * FROM dbo.users u JOIN dbo.user_role ur ON u.role_id = ur.id;',
      title: 'Diagram: JoinTest',
    });
    expect(queryDiagramId).not.toBe(tblDiagram1);
    const queryDiagramId2 = store.getState().openDiagramTab({
      mode: 'query',
      connectionId: 'conn-1',
      database: 'Sales',
      sql: '  SELECT * FROM dbo.users u JOIN dbo.user_role ur ON u.role_id = ur.id;  ',
      title: 'Diagram: JoinTest',
    });
    expect(queryDiagramId2).toBe(queryDiagramId);
    const qTab = store.getState().tabs.find((t) => t.id === queryDiagramId);
    expect(qTab?.tabType).toBe('diagram');
    expect(qTab?.diagramTarget?.mode).toBe('query');
  });

  it('loadMoreResultRows fetches next chunk by tab.rowLimit without changing step size', async () => {
    const makeRows = (count: number) =>
      Array.from({ length: count }, (_, idx) => [idx + 1]);

    vi.mocked(harness.api.query.execute).mockImplementation(async (req) => {
      harness.executedRequests.push(req);
      const limit = req.rowLimit ?? 100;
      const totalAvailable = 250;
      const count = Math.min(limit, totalAvailable);
      return {
        resultSets: [
          {
            index: 0,
            columns: [{ name: 'id', dataType: 'int', nullable: false }],
            rows: makeRows(count),
            truncated: totalAvailable > count,
            elapsedMs: 15,
          },
        ],
        messages: [],
        totalAffectedRows: count,
        totalElapsedMs: 15,
        hasOpenTransaction: false,
        activeDatabase: req.database ?? 'Sales',
      };
    });

    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();
    const tabId = store.getState().openNewTab({
      connectionId: 'conn-1',
      database: 'Sales',
      sql: 'SELECT id FROM dbo.BigTable;',
    });

    await store.getState().runTabQuery(tabId);
    let tab = store.getState().tabs.find((t) => t.id === tabId)!;
    expect(tab.rowLimit).toBe(100);
    expect(tab.result?.resultSets[0].rows).toHaveLength(100);
    expect(tab.result?.resultSets[0].truncated).toBe(true);

    // First load more: 100 + 100 = 200
    await store.getState().loadMoreResultRows(tabId);
    tab = store.getState().tabs.find((t) => t.id === tabId)!;
    expect(harness.executedRequests[1].rowLimit).toBe(200);
    expect(tab.rowLimit).toBe(100);
    expect(tab.result?.resultSets[0].rows).toHaveLength(200);
    expect(tab.result?.resultSets[0].truncated).toBe(true);

    // Second load more: 200 + 100 = 300, hits end at 250 rows (truncated: false)
    await store.getState().loadMoreResultRows(tabId);
    tab = store.getState().tabs.find((t) => t.id === tabId)!;
    expect(harness.executedRequests[2].rowLimit).toBe(300);
    expect(tab.rowLimit).toBe(100);
    expect(tab.result?.resultSets[0].rows).toHaveLength(250);
    expect(tab.result?.resultSets[0].truncated).toBe(false);

    // Third load more: no-op since truncated is false
    await store.getState().loadMoreResultRows(tabId);
    expect(harness.executedRequests).toHaveLength(3);
  });

  it('loadMoreResultRows preserves existing rows and appends error message on failure', async () => {
    vi.mocked(harness.api.query.execute)
      .mockImplementationOnce(async (req) => {
        harness.executedRequests.push(req);
        return {
          resultSets: [
            {
              index: 0,
              columns: [{ name: 'id', dataType: 'int', nullable: false }],
              rows: Array.from({ length: 100 }, (_, i) => [i + 1]),
              truncated: true,
              elapsedMs: 10,
            },
          ],
          messages: [],
          totalAffectedRows: 100,
          totalElapsedMs: 10,
          hasOpenTransaction: false,
          activeDatabase: 'Sales',
        };
      })
      .mockRejectedValueOnce(new Error('Connection lost during Load More'));

    const store = createWorkspaceStore(harness.api);
    await store.getState().bootstrap();
    const tabId = store.getState().openNewTab({
      connectionId: 'conn-1',
      database: 'Sales',
      sql: 'SELECT id FROM dbo.BigTable;',
    });

    await store.getState().runTabQuery(tabId);
    await store.getState().loadMoreResultRows(tabId);

    const tab = store.getState().tabs.find((t) => t.id === tabId)!;
    expect(tab.result?.resultSets[0].rows).toHaveLength(100);
    expect(tab.result?.messages.some((m) => m.level === 'error' && m.text.includes('Connection lost during Load More'))).toBe(true);
  });
});
