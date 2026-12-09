import React from 'react';
import { AlertTriangle, FolderOpen, Moon, Plus, Save, Sun, X } from 'lucide-react';
import { useWorkspaceStore } from '../store/workspace-store';

export function QueryTabs(): React.JSX.Element {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const pendingTxCloseTabId = useWorkspaceStore((s) => s.pendingTxCloseTabId);
  const pendingTxTargetChange = useWorkspaceStore((s) => s.pendingTxTargetChange);
  const theme = useWorkspaceStore((s) => s.theme);

  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const confirmPendingTxTargetChange = useWorkspaceStore((s) => s.confirmPendingTxTargetChange);
  const dismissPendingTxClose = useWorkspaceStore((s) => s.dismissPendingTxClose);
  const openSqlFromDisk = useWorkspaceStore((s) => s.openSqlFromDisk);
  const saveActiveSqlToDisk = useWorkspaceStore((s) => s.saveActiveSqlToDisk);
  const toggleTheme = useWorkspaceStore((s) => s.toggleTheme);

  const pendingCloseTab = tabs.find((t) => t.id === pendingTxCloseTabId) ?? null;
  const pendingRetargetTab =
    tabs.find((t) => t.id === pendingTxTargetChange?.tabId) ?? null;
  const activeDialogTab = pendingCloseTab ?? pendingRetargetTab;
  const isRetarget = Boolean(!pendingCloseTab && pendingRetargetTab);

  return (
    <>
      <header
        className="flex items-center justify-between border-b px-2"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-subtle)',
          minHeight: '36px',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1" role="tablist">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                className="flex shrink-0 items-center gap-1.5 rounded border px-2.5 py-1 text-xs"
                style={{
                  backgroundColor: isActive ? 'var(--bg-elevated)' : 'transparent',
                  borderColor: isActive ? 'var(--border-strong)' : 'transparent',
                  color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className="flex items-center gap-1.5 text-left font-medium"
                >
                  <span className="max-w-40 truncate">
                    {tab.title}
                    {tab.isDirty ? ' *' : ''}
                  </span>
                  {tab.hasOpenTransaction && (
                    <span
                      className="rounded px-1 py-0.5 text-[10px] font-bold"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--status-warn)',
                      }}
                      title="This tab holds an uncommitted transaction"
                    >
                      TX OPEN
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`Close ${tab.title}`}
                  onClick={() => void closeTab(tab.id)}
                  className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            aria-label="New SQL Query Tab (Ctrl+T)"
            title="New Query Tab (Ctrl+T)"
            onClick={() => openNewTab()}
            className="rounded p-1.5 hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="ml-2 flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void openSqlFromDisk()}
            title="Open .sql File (Ctrl+O)"
            className="flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Open
          </button>
          <button
            type="button"
            onClick={() => void saveActiveSqlToDisk(false)}
            title="Save .sql File (Ctrl+S)"
            className="flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Save className="h-3.5 w-3.5" />
            Save
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="rounded p-1.5 hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {activeDialogTab && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tx-close-title"
        >
          <div
            className="w-full max-w-md rounded border p-4 shadow-xl"
            style={{
              backgroundColor: 'var(--bg-panel)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--status-warn)' }} />
              <div>
                <h3 id="tx-close-title" className="text-sm font-semibold">
                  Uncommitted Transaction in {activeDialogTab.title}
                </h3>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {isRetarget
                    ? 'Switching this tab connection or database will automatically execute ROLLBACK on its open transaction.'
                    : 'This tab still has an open transaction (BEGIN TRAN without COMMIT). Closing it will automatically execute ROLLBACK so database locks are released cleanly.'}
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={dismissPendingTxClose}
                className="rounded border px-3 py-1.5 text-xs"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  void (isRetarget
                    ? confirmPendingTxTargetChange()
                    : closeTab(activeDialogTab.id, { forceRollback: true }))
                }
                className="rounded px-3 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--status-err)',
                  color: '#ffffff',
                }}
              >
                {isRetarget ? 'Rollback & Switch' : 'Rollback & Close Tab'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
