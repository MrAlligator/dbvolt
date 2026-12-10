import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildResultGridCacheKey,
  clearResultGridStatesForPrefix,
  getResultGridState,
  hasDirtyResultGridForTab,
  setResultGridState,
} from '../../src/renderer/src/utils/result-grid-state-cache';
import { createWorkspaceStore } from '../../src/renderer/src/store/workspace-store';

describe('result-grid-state-cache & store patching', () => {
  beforeEach(() => {
    clearResultGridStatesForPrefix('');
  });

  it('persists staged edits across tab switches and detects dirty result grids per tab/resultTab', () => {
    const key = buildResultGridCacheKey('tab-1', 'rt-2', 0);
    setResultGridState(key, {
      columnWidths: { 0: 76, 1: 220 },
      pinnedColIndices: [0],
      hiddenColIndices: [],
      sort: null,
      quickFilter: 'admin',
      selectedTargetId: 'dbo.users::u',
      virtualKeyColsByTarget: {},
      stagedUpdatesByTarget: {
        'dbo.users::u': {
          '5': { keyValues: { id: 5 }, changesByDbCol: { username: 'admin2' } },
        },
      },
      stagedDeletesByTarget: {},
      stagedInserts: [],
    });

    expect(getResultGridState(key)?.quickFilter).toBe('admin');
    expect(hasDirtyResultGridForTab('tab-1')).toBe(true);
    expect(hasDirtyResultGridForTab('tab-1', 'rt-2')).toBe(true);
    expect(hasDirtyResultGridForTab('tab-1', 'rt-99')).toBe(false);

    clearResultGridStatesForPrefix('tab-1::rt-2::');
    expect(hasDirtyResultGridForTab('tab-1')).toBe(false);
  });

  it('toggles resultsMaximized and patches BatchResultSet rows in-place on workspace-store', () => {
    const store = createWorkspaceStore();
    const tabId = store.getState().openNewTab({
      title: 'q.sql',
      sql: 'SELECT id, name FROM users',
    });
    store.setState((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              result: {
                resultSets: [
                  {
                    index: 0,
                    columns: [
                      { name: 'id', dataType: 'int' },
                      { name: 'name', dataType: 'varchar' },
                    ],
                    rows: [[1, 'Old']],
                    truncated: false,
                    elapsedMs: 4,
                  },
                ],
                messages: [],
                totalAffectedRows: 1,
                totalElapsedMs: 4,
                hasOpenTransaction: false,
              },
            }
          : t
      ),
    }));

    expect(store.getState().resultsMaximized).toBe(false);
    store.getState().toggleResultsMaximized();
    expect(store.getState().resultsMaximized).toBe(true);

    store.getState().patchTabResultSet(tabId, null, 0, (rs) => ({
      ...rs,
      rows: [[1, 'Updated']],
    }));
    expect(
      store.getState().tabs.find((t) => t.id === tabId)?.result?.resultSets[0].rows
    ).toEqual([[1, 'Updated']]);

    // Dismissing a resultSet clears its dirty grid state cache so tab is no longer marked dirty
    const dismissGridKey = buildResultGridCacheKey(tabId, null, 0);
    setResultGridState(dismissGridKey, {
      columnWidths: {},
      pinnedColIndices: [],
      hiddenColIndices: [],
      sort: null,
      quickFilter: '',
      selectedTargetId: 'dbo.users::users',
      virtualKeyColsByTarget: {},
      stagedUpdatesByTarget: {
        'dbo.users::users': {
          '1': { keyValues: { id: 1 }, changesByDbCol: { name: 'Dirty' } },
        },
      },
      stagedDeletesByTarget: {},
      stagedInserts: [],
    });
    expect(hasDirtyResultGridForTab(tabId)).toBe(true);
    store.getState().dismissTabResultSet(tabId, 0);
    expect(hasDirtyResultGridForTab(tabId)).toBe(false);
  });
});
