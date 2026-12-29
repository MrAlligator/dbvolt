import React, { Suspense, lazy, useEffect, useState } from 'react';
import { DatabaseZap, FilePlus2, FolderOpen } from 'lucide-react';
import { BrandLogo } from './components/BrandLogo';
import { ObjectExplorer } from './components/ObjectExplorer';
import { TopBar } from './components/TopBar';
import { WorkspaceGroupPane } from './components/WorkspaceGroupPane';
import { getTranslations } from './i18n/translations';
import {
  getWorkspaceStore,
  hasUnsavedTabChanges,
  isAppExitConfirmed,
  useWorkspaceStore,
} from './store/workspace-store';
import {
  DBVOLT_DRAG_META_MIME,
  type DragMetaPayload,
} from './utils/explorer-actions';

const RecordInspector = lazy(() =>
  import('./components/RecordInspector').then((m) => ({ default: m.RecordInspector }))
);
const AiSidebarPane = lazy(() =>
  import('./components/AiSidebarPane').then((m) => ({ default: m.AiSidebarPane }))
);
const ConnectionModal = lazy(() =>
  import('./components/ConnectionModal').then((m) => ({ default: m.ConnectionModal }))
);
const VaultSaveModal = lazy(() =>
  import('./components/VaultSaveModal').then((m) => ({ default: m.VaultSaveModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const SchemaSyncModal = lazy(() =>
  import('./components/SchemaSyncModal').then((m) => ({ default: m.SchemaSyncModal }))
);
const DataDictionaryModal = lazy(() =>
  import('./components/DataDictionaryModal').then((m) => ({ default: m.DataDictionaryModal }))
);
const VisualQueryBuilderModal = lazy(() =>
  import('./components/VisualQueryBuilderModal').then((m) => ({
    default: m.VisualQueryBuilderModal,
  }))
);
const DataTransferModal = lazy(() =>
  import('./components/DataTransferModal').then((m) => ({
    default: m.DataTransferModal,
  }))
);
const DataImportModal = lazy(() =>
  import('./components/DataImportModal').then((m) => ({
    default: m.DataImportModal,
  }))
);
const BackupRestoreModal = lazy(() =>
  import('./components/BackupRestoreModal').then((m) => ({
    default: m.BackupRestoreModal,
  }))
);
const DefinitionSearchModal = lazy(() =>
  import('./components/DefinitionSearchModal').then((m) => ({
    default: m.DefinitionSearchModal,
  }))
);
const GlobalDataSearchModal = lazy(() =>
  import('./components/GlobalDataSearchModal').then((m) => ({
    default: m.GlobalDataSearchModal,
  }))
);
const DbAdvisorModal = lazy(() =>
  import('./components/DbAdvisorModal').then((m) => ({
    default: m.DbAdvisorModal,
  }))
);
const MockDataModal = lazy(() =>
  import('./components/MockDataModal').then((m) => ({
    default: m.MockDataModal,
  }))
);
const UserPermissionsModal = lazy(() =>
  import('./components/UserPermissionsModal').then((m) => ({
    default: m.UserPermissionsModal,
  }))
);
const WorkspaceBundleModal = lazy(() =>
  import('./components/WorkspaceBundleModal').then((m) => ({
    default: m.WorkspaceBundleModal,
  }))
);
const CommandPaletteModal = lazy(() =>
  import('./components/CommandPaletteModal').then((m) => ({
    default: m.CommandPaletteModal,
  }))
);
const ImportConnectionsModal = lazy(() =>
  import('./components/ImportConnectionsModal').then((m) => ({
    default: m.ImportConnectionsModal,
  }))
);
const UpdateModal = lazy(() =>
  import('./components/UpdateModal').then((m) => ({
    default: m.UpdateModal,
  }))
);
const ForeignKeyPopover = lazy(() =>
  import('./components/ForeignKeyPopover').then((m) => ({ default: m.ForeignKeyPopover }))
);

const SIDEBAR_WIDTH_STORAGE_KEY = 'dbvolt:sidebar-width';

function loadSavedSidebarWidth(): number {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = Number.parseInt(localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY) ?? '', 10);
      if (Number.isFinite(raw)) {
        return Math.max(195, Math.min(480, raw));
      }
    }
  } catch {
    // Ignore storage error
  }
  return 258;
}

export function App(): React.JSX.Element {
  const initialized = useWorkspaceStore((s) => s.initialized);
  const sidebarCollapsed = useWorkspaceStore((s) => s.sidebarCollapsed);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const splitGroupOpen = useWorkspaceStore((s) => s.splitGroupOpen);
  const groupSplitRatio = useWorkspaceStore((s) => s.groupSplitRatio);
  const setGroupSplitRatio = useWorkspaceStore((s) => s.setGroupSplitRatio);
  const hasOpenTabs = tabs.length > 0;
  const language = useWorkspaceStore((s) => s.language);
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const aiSidebarOpen = useWorkspaceStore((s) => s.aiSidebarOpen);
  const connectionModalOpen = useWorkspaceStore((s) => s.connectionModal.open);
  const vaultSaveModalOpen = useWorkspaceStore((s) => s.vaultSaveModal.open);
  const settingsOpen = useWorkspaceStore((s) => s.settingsOpen);
  const updateModalOpen = useWorkspaceStore((s) => s.updateModalOpen);
  const importConnectionsModalOpen = useWorkspaceStore((s) => s.importConnectionsModalOpen);
  const schemaSyncOpen = useWorkspaceStore((s) => s.schemaSyncModal.open);
  const dataDictionaryOpen = useWorkspaceStore((s) => s.dataDictionaryModal.open);
  const visualQueryBuilderOpen = useWorkspaceStore((s) => s.visualQueryBuilderModal.open);
  const dataTransferOpen = useWorkspaceStore((s) => s.dataTransferModal.open);
  const dataImportOpen = useWorkspaceStore((s) => s.dataImportModal.open);
  const backupRestoreOpen = useWorkspaceStore((s) => s.backupRestoreModal.open);
  const definitionSearchOpen = useWorkspaceStore((s) => s.definitionSearchModal.open);
  const globalDataSearchOpen = useWorkspaceStore((s) => s.globalDataSearchModal.open);
  const dbAdvisorOpen = useWorkspaceStore((s) => s.dbAdvisorModal.open);
  const mockDataOpen = useWorkspaceStore((s) => s.mockDataModal.open);
  const userPermissionsOpen = useWorkspaceStore((s) => s.userPermissionsModal.open);
  const workspaceBundleOpen = useWorkspaceStore((s) => s.workspaceBundleModalOpen);
  const commandPaletteOpen = useWorkspaceStore((s) => s.commandPaletteOpen);
  const hasFkPeek = useWorkspaceStore((s) => s.fkPeek !== null);
  const bootstrap = useWorkspaceStore((s) => s.bootstrap);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const openSqlFromDisk = useWorkspaceStore((s) => s.openSqlFromDisk);
  const openConnectionModal = useWorkspaceStore((s) => s.openConnectionModal);

  const t = getTranslations(language);

  const [sidebarWidth, setSidebarWidth] = useState<number>(() => loadSavedSidebarWidth());

  useEffect(() => {
    let cancelled = false;
    void bootstrap().finally(() => {
      if (cancelled) return;
      const splash = document.getElementById('dbvolt-boot-splash');
      const bar = document.getElementById('dbvolt-boot-bar');
      if (bar) {
        const currentWidth = getComputedStyle(bar).width;
        bar.style.animation = 'none';
        bar.style.width = currentWidth;
        void bar.offsetWidth;
        bar.style.width = '100%';
      }
      window.setTimeout(() => {
        if (!splash) return;
        splash.style.opacity = '0';
        window.setTimeout(() => splash.remove(), 180);
      }, 130);
    });
    return () => {
      cancelled = true;
    };
  }, [bootstrap]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const store = getWorkspaceStore().getState();
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === 'Escape' && store.resultsMaximized) {
        if (
          !store.settingsOpen &&
          !store.connectionModal.open &&
          !store.vaultSaveModal.open &&
          !store.fkPeek
        ) {
          e.preventDefault();
          store.toggleResultsMaximized();
          return;
        }
      }

      if (e.defaultPrevented) {
        return;
      }

      if (e.key === 'F5') {
        e.preventDefault();
        void store.runActiveQuery({ mode: e.shiftKey ? 'all' : 'smart' });
        return;
      }

      if (mod && e.altKey && (e.key === '\\' || e.code === 'Backslash')) {
        e.preventDefault();
        store.splitEditorRight();
        return;
      }

      if (mod && !e.altKey && (e.key === '\\' || e.code === 'Backslash')) {
        e.preventDefault();
        void store.runActiveQuery({
          mode: e.shiftKey ? 'all' : 'smart',
          inNewResultTab: true,
        });
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && e.key === '1') {
        if (store.splitGroupOpen) {
          e.preventDefault();
          store.setActiveGroup('left');
          return;
        }
      }

      if (mod && !e.shiftKey && !e.altKey && e.key === '2') {
        if (store.splitGroupOpen) {
          e.preventDefault();
          store.setActiveGroup('right');
          return;
        }
      }

      if (mod && e.shiftKey && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        store.formatActiveTabSql();
        return;
      }

      if (mod && !e.shiftKey && (e.key === 'r' || e.key === 'R')) {
        const currentTab = store.tabs.find((tab) => tab.id === store.activeTabId);
        if (currentTab && (!currentTab.tabType || currentTab.tabType === 'query') && currentTab.result) {
          e.preventDefault();
          store.setTabResultsHidden(currentTab.id, !currentTab.resultsHidden);
          return;
        }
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

      if (mod && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        store.setCommandPaletteOpen(!store.commandPaletteOpen);
        return;
      }

      if (mod && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        if (e.shiftKey) {
          void store.saveActiveSqlToDisk(true);
        } else {
          void store.triggerPrimarySave();
        }
        return;
      }

      if (mod && e.shiftKey && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault();
        store.setSidebarMode(
          !store.sidebarCollapsed && store.sidebarMode === 'vault'
            ? 'explorer'
            : 'vault'
        );
        return;
      }

      if (mod && e.shiftKey && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        store.setSidebarMode(
          !store.sidebarCollapsed && store.sidebarMode === 'history'
            ? 'explorer'
            : 'history'
        );
        return;
      }

      if (mod && (e.key === 'b' || e.key === 'B')) {
        e.preventDefault();
        store.toggleSidebar();
        return;
      }

      if (mod && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        store.toggleAiSidebar();
        return;
      }

      if (mod && e.key === ',') {
        e.preventDefault();
        store.setSettingsOpen(true);
        return;
      }

      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        store.zoomInFont();
        return;
      }

      if (mod && e.key === '-') {
        e.preventDefault();
        store.zoomOutFont();
        return;
      }

      if (mod && e.key === '0') {
        e.preventDefault();
        store.resetFontScale();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!initialized) return;
    let cancelled = false;
    const loaders: Array<() => Promise<unknown>> = [
      () => import('./components/CommandPaletteModal'),
      () => import('./components/ConnectionModal'),
      () => import('./components/SettingsModal'),
      () => import('./components/VaultSaveModal'),
      () => import('./components/AiSidebarPane'),
      () => import('./components/RecordInspector'),
      () => import('./components/VisualQueryBuilderModal'),
      () => import('./components/SchemaSyncModal'),
      () => import('./components/DataDictionaryModal'),
      () => import('./components/DataTransferModal'),
      () => import('./components/DataImportModal'),
      () => import('./components/BackupRestoreModal'),
      () => import('./components/DefinitionSearchModal'),
      () => import('./components/ForeignKeyPopover'),
    ];
    let idx = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pump = (): void => {
      if (cancelled || idx >= loaders.length) return;
      const load = loaders[idx++];
      void load()
        .catch(() => undefined)
        .finally(() => {
          if (!cancelled && idx < loaders.length) {
            timer = setTimeout(scheduleNext, 120);
          }
        });
    };
    const scheduleNext = (): void => {
      if (cancelled || idx >= loaders.length) return;
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
      if (typeof ric === 'function') {
        ric(pump, { timeout: 1000 });
      } else {
        timer = setTimeout(pump, 150);
      }
    };
    timer = setTimeout(scheduleNext, 900);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [initialized]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      if (isAppExitConfirmed()) {
        return;
      }
      const store = getWorkspaceStore().getState();
      const hasBlockingWork = store.tabs.some(
        (tab) => hasUnsavedTabChanges(tab) || Boolean(tab.hasOpenTransaction)
      );
      if (hasBlockingWork) {
        e.preventDefault();
        e.returnValue = '';
        store.requestAppClose();
      }
    };

    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const startSidebarResize = (e: React.MouseEvent): void => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    let latestW = startW;
    const onMove = (ev: MouseEvent): void => {
      latestW = Math.max(195, Math.min(480, startW + (ev.clientX - startX)));
      setSidebarWidth(latestW);
    };
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      try {
        localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(latestW));
      } catch {
        // Ignore storage error
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startGroupSplitResize = (e: React.MouseEvent): void => {
    e.preventDefault();
    const container = e.currentTarget.parentElement;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent): void => {
      const rel = (ev.clientX - rect.left) / rect.width;
      setGroupSplitRatio(rel);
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
      <div
        className="flex h-full w-full flex-col items-center justify-center gap-3.5 select-none"
        style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
      >
        <img
          src="./icon.svg"
          alt="DBVolt"
          className="h-14 w-14 animate-pulse drop-shadow-lg"
        />
        <div className="text-[15px] font-semibold tracking-wide">DBVolt</div>
        <div
          className="h-1 w-36 overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--border-hairline)' }}
        >
          <div
            className="dbvolt-progress-fill h-full w-1/2 rounded-full"
            style={{ backgroundColor: 'var(--accent)' }}
          />
        </div>
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {language === 'id' ? 'Memuat DBVolt Studio...' : 'Loading DBVolt Studio...'}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      {/* Row 1: Integrated Frameless TopBar */}
      <TopBar />

      {/* Workspace Body (Row 2 headers align across Explorer, SQL Tab Strip, and Record Inspector) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Keep ObjectExplorer mounted when collapsed so expanded folders, scroll position, and filters never reset! */}
        <div
          style={{
            width: `${sidebarWidth}px`,
            maxWidth: '38vw',
            minWidth: '185px',
          }}
          className={sidebarCollapsed ? 'hidden' : 'h-full shrink-0'}
        >
          <ObjectExplorer />
        </div>

        {!sidebarCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize Explorer Sidebar"
            onMouseDown={startSidebarResize}
            className="relative z-10 -mx-0.5 w-1 shrink-0 cursor-col-resize transition-colors hover:bg-[var(--accent)]"
          />
        )}

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {hasOpenTabs ? (
            splitGroupOpen ? (
              <div className="flex min-h-0 flex-1 overflow-hidden">
                <div
                  className="flex min-w-0 flex-col overflow-hidden"
                  style={{ width: `${Math.round(groupSplitRatio * 100)}%` }}
                >
                  <WorkspaceGroupPane groupId="left" />
                </div>

                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize Split Editor Groups"
                  onMouseDown={startGroupSplitResize}
                  onDoubleClick={() => setGroupSplitRatio(0.5)}
                  className="relative z-10 -mx-0.5 w-1 shrink-0 cursor-col-resize transition-colors hover:bg-[var(--accent)]"
                  style={{ backgroundColor: 'var(--border-hairline)' }}
                />

                <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
                  <WorkspaceGroupPane groupId="right" />
                </div>
              </div>
            ) : (
              <WorkspaceGroupPane groupId="left" />
            )
          ) : (
            <div
              onDragOver={(e) => {
                if (e.dataTransfer?.types.includes(DBVOLT_DRAG_META_MIME)) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                }
              }}
              onDrop={(e) => {
                const rawMeta = e.dataTransfer?.getData(DBVOLT_DRAG_META_MIME);
                if (!rawMeta) return;
                e.preventDefault();
                try {
                  const meta = JSON.parse(rawMeta) as DragMetaPayload;
                  openNewTab({
                    connectionId: meta.connectionId,
                    database: meta.database || null,
                    sql: meta.fullQuerySql || meta.sql,
                  });
                } catch {
                  // Ignore malformed drop payload
                }
              }}
              className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center select-none"
              style={{ backgroundColor: 'var(--bg-app)' }}
            >
              <BrandLogo size={54} className="mb-3.5 drop-shadow-lg" />
              <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                {t.emptyWorkspaceTitle}
              </p>
              <p
                className="mt-1 max-w-sm text-xs leading-relaxed"
                style={{ color: 'var(--text-muted)' }}
              >
                {t.emptyWorkspaceSubtitle}
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openNewTab()}
                  className="dbvolt-btn-primary flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span>{t.newQuery}</span>
                  <span className="ml-1 opacity-75 font-mono-tabular text-[11px]">Ctrl+T</span>
                </button>

                <button
                  type="button"
                  onClick={() => void openSqlFromDisk()}
                  className="flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>{t.openScript}</span>
                  <span className="ml-1 opacity-70 font-mono-tabular text-[11px]">Ctrl+O</span>
                </button>

                <button
                  type="button"
                  onClick={() => openConnectionModal(null)}
                  className="flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <DatabaseZap className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>{t.newConnection}</span>
                </button>
              </div>
            </div>
          )}
        </main>

        {inspectorOpen && (
          <Suspense fallback={null}>
            <RecordInspector />
          </Suspense>
        )}

        {aiSidebarOpen && (
          <Suspense fallback={null}>
            <AiSidebarPane />
          </Suspense>
        )}
      </div>

      {connectionModalOpen && (
        <Suspense fallback={null}>
          <ConnectionModal />
        </Suspense>
      )}
      {vaultSaveModalOpen && (
        <Suspense fallback={null}>
          <VaultSaveModal />
        </Suspense>
      )}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal />
        </Suspense>
      )}
      {updateModalOpen && (
        <Suspense fallback={null}>
          <UpdateModal />
        </Suspense>
      )}
      {importConnectionsModalOpen && (
        <Suspense fallback={null}>
          <ImportConnectionsModal />
        </Suspense>
      )}
      {schemaSyncOpen && (
        <Suspense fallback={null}>
          <SchemaSyncModal />
        </Suspense>
      )}
      {dataDictionaryOpen && (
        <Suspense fallback={null}>
          <DataDictionaryModal />
        </Suspense>
      )}
      {visualQueryBuilderOpen && (
        <Suspense fallback={null}>
          <VisualQueryBuilderModal />
        </Suspense>
      )}
      {dataTransferOpen && (
        <Suspense fallback={null}>
          <DataTransferModal />
        </Suspense>
      )}
      {dataImportOpen && (
        <Suspense fallback={null}>
          <DataImportModal />
        </Suspense>
      )}
      {backupRestoreOpen && (
        <Suspense fallback={null}>
          <BackupRestoreModal />
        </Suspense>
      )}
      {definitionSearchOpen && (
        <Suspense fallback={null}>
          <DefinitionSearchModal />
        </Suspense>
      )}
      {globalDataSearchOpen && (
        <Suspense fallback={null}>
          <GlobalDataSearchModal />
        </Suspense>
      )}
      {dbAdvisorOpen && (
        <Suspense fallback={null}>
          <DbAdvisorModal />
        </Suspense>
      )}
      {mockDataOpen && (
        <Suspense fallback={null}>
          <MockDataModal />
        </Suspense>
      )}
      {userPermissionsOpen && (
        <Suspense fallback={null}>
          <UserPermissionsModal />
        </Suspense>
      )}
      {workspaceBundleOpen && (
        <Suspense fallback={null}>
          <WorkspaceBundleModal />
        </Suspense>
      )}
      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPaletteModal />
        </Suspense>
      )}
      {hasFkPeek && (
        <Suspense fallback={null}>
          <ForeignKeyPopover />
        </Suspense>
      )}
    </div>
  );
}
