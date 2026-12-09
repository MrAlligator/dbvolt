import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  DatabaseZap,
  FilePlus2,
  FolderOpen,
  Minus,
  Moon,
  Save,
  Settings,
  Square,
  Sun,
  X,
} from 'lucide-react';
import {
  formatResultSetCsv,
  formatResultSetJson,
} from '../../../shared/export-formatters';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';

function downloadBlob(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function TopBar(): React.JSX.Element {
  const language = useWorkspaceStore((s) => s.language);
  const theme = useWorkspaceStore((s) => s.theme);
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const sidebarCollapsed = useWorkspaceStore((s) => s.sidebarCollapsed);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);

  const openConnectionModal = useWorkspaceStore((s) => s.openConnectionModal);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const openSqlFromDisk = useWorkspaceStore((s) => s.openSqlFromDisk);
  const saveActiveSqlToDisk = useWorkspaceStore((s) => s.saveActiveSqlToDisk);
  const toggleInspectorDrawer = useWorkspaceStore((s) => s.toggleInspectorDrawer);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const cycleTheme = useWorkspaceStore((s) => s.cycleTheme);
  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsOpen);

  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const firstGrid = activeTab?.result?.resultSets[0] ?? null;

  const [moreOpen, setMoreOpen] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void window.dbvolt?.windowControls
      ?.isMaximized()
      .then((val) => setMaximized(val))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent): void => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  const handleToggleMaximize = async (): Promise<void> => {
    const next = await window.dbvolt?.windowControls?.toggleMaximize();
    if (typeof next === 'boolean') {
      setMaximized(next);
    }
  };

  return (
    <header
      className="app-drag flex h-[38px] shrink-0 items-center justify-between border-b pl-2.5 select-none"
      style={{
        backgroundColor: 'var(--bg-topbar)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      {/* Left integrated menu bar (modeled on user's reference topbar) */}
      <nav className="app-no-drag flex items-center gap-1" aria-label="Main Studio Actions">
        <button
          type="button"
          onClick={() => openConnectionModal(null)}
          className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-primary)' }}
        >
          <DatabaseZap className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
          <span>{t.newConnection}</span>
        </button>

        <button
          type="button"
          onClick={() => openNewTab()}
          className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <FilePlus2 className="h-3.5 w-3.5" />
          <span>{t.newQuery}</span>
        </button>

        <button
          type="button"
          onClick={() => void openSqlFromDisk()}
          className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span>{t.openScript}</span>
        </button>

        <button
          type="button"
          onClick={() => void saveActiveSqlToDisk(false)}
          className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Save className="h-3.5 w-3.5" />
          <span>{t.saveScript}</span>
        </button>

        <div ref={moreRef} className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((v) => !v)}
            className="flex items-center gap-1 rounded-md px-2.5 py-1 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{t.moreActions}</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>

          {moreOpen && (
            <div
              role="menu"
              className="absolute left-0 z-50 mt-1.5 min-w-52 rounded-xl p-1.5 shadow-2xl"
              style={{
                backgroundColor: 'var(--bg-popover)',
                border: '1px solid var(--border-popover)',
              }}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  void saveActiveSqlToDisk(true);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span>{t.saveScriptAs}</span>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Ctrl+Shift+S
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={!firstGrid}
                onClick={() => {
                  setMoreOpen(false);
                  if (firstGrid) {
                    downloadBlob(
                      'dbvolt-export.csv',
                      formatResultSetCsv(firstGrid),
                      'text/csv;charset=utf-8'
                    );
                  }
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{t.exportFirstCsv}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={!firstGrid}
                onClick={() => {
                  setMoreOpen(false);
                  if (firstGrid) {
                    downloadBlob(
                      'dbvolt-export.json',
                      formatResultSetJson(firstGrid),
                      'application/json;charset=utf-8'
                    );
                  }
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{t.exportFirstJson}</span>
              </button>

              <div
                className="my-1 border-t"
                style={{ borderColor: 'var(--border-hairline)' }}
              />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreOpen(false);
                  setSettingsOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>{t.openSettings}</span>
              </button>
            </div>
          )}
        </div>
      </nav>

      {/* Right utility icons + integrated frameless Windows caption buttons */}
      <div className="app-no-drag flex h-full items-center">
        <div className="flex items-center gap-1 pr-2">
          {/* Highlighted panel toggle with subtle indicator dot underneath when active */}
          <button
            type="button"
            onClick={toggleInspectorDrawer}
            aria-label={t.toggleInspector}
            title={t.toggleInspector}
            className="relative flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: inspectorOpen ? 'var(--accent-soft)' : undefined,
              color: inspectorOpen ? 'var(--accent-text)' : 'var(--text-secondary)',
            }}
          >
            <BookOpen className="h-3.5 w-3.5" />
            {inspectorOpen && (
              <span
                className="absolute bottom-0.5 h-1 w-1 rounded-full"
                style={{ backgroundColor: 'var(--accent)' }}
              />
            )}
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            aria-label={t.cycleTheme}
            title={t.cycleTheme}
            className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {theme === 'daylight' ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={t.toggleSidebar}
            title={t.toggleSidebar}
            className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {sidebarCollapsed ? (
              <ChevronsRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronsLeft className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={t.openSettings}
            title={t.openSettings}
            className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Seamless Windows Caption Controls */}
        <div
          className="flex h-full items-center border-l"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            onClick={() => void window.dbvolt?.windowControls?.minimize()}
            aria-label={t.minimizeWindow}
            title={t.minimizeWindow}
            className="flex h-full w-11 items-center justify-center transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void handleToggleMaximize()}
            aria-label={maximized ? t.restoreWindow : t.maximizeWindow}
            title={maximized ? t.restoreWindow : t.maximizeWindow}
            className="flex h-full w-11 items-center justify-center transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Square className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => void window.dbvolt?.windowControls?.close()}
            aria-label={t.closeWindow}
            title={t.closeWindow}
            className="flex h-full w-11 items-center justify-center transition-colors hover:bg-rose-600 hover:text-white"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
