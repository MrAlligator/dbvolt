import React, { useEffect, useState } from 'react';
import { ConnectionModal } from './components/ConnectionModal';
import { ForeignKeyPopover } from './components/ForeignKeyPopover';
import { ObjectExplorer } from './components/ObjectExplorer';
import { QueryTabs } from './components/QueryTabs';
import { RecordInspector } from './components/RecordInspector';
import { SqlEditor } from './components/SqlEditor';
import { StackedResultsPane } from './components/StackedResultsPane';
import { getWorkspaceStore, useWorkspaceStore } from './store/workspace-store';

export function App(): React.JSX.Element {
  const initialized = useWorkspaceStore((s) => s.initialized);
  const bootstrap = useWorkspaceStore((s) => s.bootstrap);

  const [sidebarWidth, setSidebarWidth] = useState(265);
  const [editorRatio, setEditorRatio] = useState(0.46);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const store = getWorkspaceStore().getState();
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === 'F5') {
        e.preventDefault();
        void store.runActiveQuery();
        return;
      }

      if (mod && (e.key === 't' || e.key === 'T' || e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        store.openNewTab();
        return;
      }

      if (mod && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        if (store.activeTabId) {
          void store.closeTab(store.activeTabId);
        }
        return;
      }

      if (mod && (e.key === 'o' || e.key === 'O')) {
        e.preventDefault();
        void store.openSqlFromDisk();
        return;
      }

      if (mod && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        void store.saveActiveSqlToDisk(e.shiftKey);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const startSidebarResize = (e: React.MouseEvent): void => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (ev: MouseEvent): void => {
      const next = Math.max(190, Math.min(480, startW + (ev.clientX - startX)));
      setSidebarWidth(next);
    };
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startVerticalResize = (e: React.MouseEvent): void => {
    e.preventDefault();
    const container = e.currentTarget.parentElement;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent): void => {
      const rel = (ev.clientY - rect.top) / rect.height;
      setEditorRatio(Math.max(0.2, Math.min(0.8, rel)));
    };
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (!initialized) {
    return (
      <div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
        Initializing DBVolt Studio...
      </div>
    );
  }

  return (
    <div className="flex h-full w-full overflow-hidden">
      <div style={{ width: `${sidebarWidth}px` }} className="h-full shrink-0">
        <ObjectExplorer />
      </div>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Explorer Sidebar"
        onMouseDown={startSidebarResize}
        className="w-1 shrink-0 cursor-col-resize hover:bg-[var(--accent)]"
        style={{ backgroundColor: 'var(--bg-app)' }}
      />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <QueryTabs />

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <div style={{ height: `${Math.round(editorRatio * 100)}%` }} className="min-h-0 shrink-0">
              <SqlEditor />
            </div>

            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize Editor and Results Split"
              onMouseDown={startVerticalResize}
              className="h-1 shrink-0 cursor-row-resize hover:bg-[var(--accent)]"
              style={{ backgroundColor: 'var(--border-subtle)' }}
            />

            <div className="min-h-0 flex-1 overflow-hidden">
              <StackedResultsPane />
            </div>
          </div>

          <RecordInspector />
        </div>
      </main>

      <ConnectionModal />
      <ForeignKeyPopover />
    </div>
  );
}
