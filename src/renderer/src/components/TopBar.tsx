import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  BookOpen,
  BookText,
  Check,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  DatabaseZap,
  Download,
  FilePlus2,
  FileSearch,
  FileUp,
  FolderOpen,
  Gauge,
  GitCompareArrows,
  HardDriveDownload,
  Lock,
  Moon,
  MoreHorizontal,
  Repeat,
  Save,
  Search,
  Settings,
  Shield,
  Sparkles,
  Sun,
  Workflow,
  Wrench,
} from 'lucide-react';
import {
  formatResultSetCsv,
  formatResultSetExcelXml,
  formatResultSetJson,
  formatResultSetMarkdown,
  formatResultSetSqlInsert,
} from '../../../shared/export-formatters';
import type { AppUpdateStatus } from '../../../shared/types';
import { isLightTheme } from '../../../shared/ui-preferences';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import { classifyToolbarDensity, useElementWidth } from '../utils/use-element-width';
import { BrandLogo } from './BrandLogo';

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
  const aiSidebarOpen = useWorkspaceStore((s) => s.aiSidebarOpen);
  const toggleAiSidebar = useWorkspaceStore((s) => s.toggleAiSidebar);
  const sidebarCollapsed = useWorkspaceStore((s) => s.sidebarCollapsed);
  const sidebarMode = useWorkspaceStore((s) => s.sidebarMode);
  const savedQueries = useWorkspaceStore((s) => s.savedQueries);
  const lastVaultSaveFlash = useWorkspaceStore((s) => s.lastVaultSaveFlash);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const connections = useWorkspaceStore((s) => s.connections);

  const openConnectionModal = useWorkspaceStore((s) => s.openConnectionModal);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const openSqlFromDisk = useWorkspaceStore((s) => s.openSqlFromDisk);
  const saveActiveSqlToDisk = useWorkspaceStore((s) => s.saveActiveSqlToDisk);
  const triggerPrimarySave = useWorkspaceStore((s) => s.triggerPrimarySave);
  const openSaveToVaultModal = useWorkspaceStore((s) => s.openSaveToVaultModal);
  const setSidebarMode = useWorkspaceStore((s) => s.setSidebarMode);
  const toggleInspectorDrawer = useWorkspaceStore((s) => s.toggleInspectorDrawer);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const cycleTheme = useWorkspaceStore((s) => s.cycleTheme);
  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsOpen);
  const setUpdateModalOpen = useWorkspaceStore((s) => s.setUpdateModalOpen);
  const openSchemaSyncModal = useWorkspaceStore((s) => s.openSchemaSyncModal);
  const openDataDictionaryModal = useWorkspaceStore((s) => s.openDataDictionaryModal);
  const openVisualQueryBuilderModal = useWorkspaceStore((s) => s.openVisualQueryBuilderModal);
  const openDataTransferModal = useWorkspaceStore((s) => s.openDataTransferModal);
  const openDataImportModal = useWorkspaceStore((s) => s.openDataImportModal);
  const openBackupRestoreModal = useWorkspaceStore((s) => s.openBackupRestoreModal);
  const openDefinitionSearchModal = useWorkspaceStore((s) => s.openDefinitionSearchModal);
  const openGlobalDataSearchModal = useWorkspaceStore((s) => s.openGlobalDataSearchModal);
  const openDbAdvisorModal = useWorkspaceStore((s) => s.openDbAdvisorModal);
  const openMockDataModal = useWorkspaceStore((s) => s.openMockDataModal);
  const openUserPermissionsModal = useWorkspaceStore((s) => s.openUserPermissionsModal);
  const openWorkspaceBundleModal = useWorkspaceStore((s) => s.openWorkspaceBundleModal);
  const setImportConnectionsModalOpen = useWorkspaceStore((s) => s.setImportConnectionsModalOpen);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const requestAppClose = useWorkspaceStore((s) => s.requestAppClose);

  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const activeConn = connections.find((c) => c.id === activeTab?.connectionId) ?? null;
  const activeResultEntry =
    activeTab?.resultTabs?.find((rt) => rt.id === activeTab.activeResultTabId) ??
    activeTab?.resultTabs?.[activeTab.resultTabs.length - 1] ??
    null;
  const firstGrid =
    activeResultEntry?.result?.resultSets[0] ?? activeTab?.result?.resultSets[0] ?? null;

  const [moreOpen, setMoreOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [showSavedFlash, setShowSavedFlash] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const topBarWidth = useElementWidth(headerRef, 1280);
  const density = classifyToolbarDensity(topBarWidth, {
    mediumBelow: 1120,
    compactBelow: 900,
  });

  useEffect(() => {
    if (!lastVaultSaveFlash) return;
    setShowSavedFlash(true);
    const timer = setTimeout(() => setShowSavedFlash(false), 1800);
    return () => clearTimeout(timer);
  }, [lastVaultSaveFlash]);

  useEffect(() => {
    const updater = window.dbvolt?.updater;
    if (!updater) return;
    void updater.getState().then((s) => setUpdateStatus(s)).catch(() => undefined);
    return updater.onStatus((next) => setUpdateStatus(next));
  }, []);

  useEffect(() => {
    const syncMaximized = (): void => {
      void window.dbvolt?.windowControls
        ?.isMaximized()
        .then((val) => setMaximized(val))
        .catch(() => undefined);
    };
    syncMaximized();
    window.addEventListener('resize', syncMaximized);
    return () => window.removeEventListener('resize', syncMaximized);
  }, []);

  useEffect(() => {
    if (!moreOpen && !toolsOpen) return;
    const onDown = (e: MouseEvent): void => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
        setToolsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [moreOpen, toolsOpen]);

  const handleToggleMaximize = async (): Promise<void> => {
    const next = await window.dbvolt?.windowControls?.toggleMaximize();
    if (typeof next === 'boolean') {
      setMaximized(next);
    }
  };

  return (
    <header
      ref={headerRef}
      className="app-drag flex h-[38px] shrink-0 items-center justify-between gap-2 border-b pl-2.5 select-none"
      style={{
        backgroundColor: 'var(--bg-topbar)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      {/* Left brand identity + integrated studio action bar */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <div className="flex shrink-0 items-center gap-2 pr-1">
          <BrandLogo size={20} className="shrink-0" />
          <span
            className="text-[13px] font-bold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            DB<span style={{ color: 'var(--accent-text)' }}>Volt</span>
          </span>
        </div>

        <span
          aria-hidden="true"
          className="h-3.5 w-px shrink-0"
          style={{ backgroundColor: 'var(--border-hairline)' }}
        />

        <nav className="app-no-drag flex min-w-0 items-center gap-0.5" aria-label="Main Studio Actions">
        <button
          type="button"
          onClick={() => openConnectionModal(null)}
          title={t.newConnection}
          aria-label={t.newConnection}
          className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-primary)' }}
        >
          <DatabaseZap className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
          {density !== 'compact' && <span>{t.newConnection}</span>}
        </button>

        <button
          type="button"
          onClick={() => openNewTab()}
          title={`${t.newQuery} (Ctrl+T)`}
          aria-label={t.newQuery}
          className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <FilePlus2 className="h-3.5 w-3.5 shrink-0" />
          {density !== 'compact' && <span>{t.newQuery}</span>}
        </button>

        <button
          type="button"
          onClick={() => void openSqlFromDisk()}
          title={`${t.openScript} (Ctrl+O)`}
          aria-label={t.openScript}
          className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          {density === 'wide' && <span>{t.openScript}</span>}
        </button>

        <button
          type="button"
          onClick={() => void triggerPrimarySave()}
          title={`${t.saveScript} (Ctrl+S)`}
          aria-label={t.saveScript}
          className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: showSavedFlash ? 'var(--status-ok)' : 'var(--text-secondary)' }}
        >
          {showSavedFlash ? (
            <Check className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Save className="h-3.5 w-3.5 shrink-0" />
          )}
          {(density === 'wide' || showSavedFlash) && (
            <span>{showSavedFlash ? t.savedToVaultToast : t.saveScript}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() =>
            setSidebarMode(
              !sidebarCollapsed && sidebarMode === 'vault' ? 'explorer' : 'vault'
            )
          }
          title={`${t.queryVaultNavTab} (Ctrl+Shift+L)`}
          aria-label={t.queryVaultNavTab}
          className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor:
              !sidebarCollapsed && sidebarMode === 'vault'
                ? 'var(--accent-soft)'
                : undefined,
            color:
              !sidebarCollapsed && sidebarMode === 'vault'
                ? 'var(--accent-text)'
                : 'var(--text-secondary)',
          }}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: '#fbbf24' }} />
          {density === 'wide' && <span>{t.queryVaultNavTab}</span>}
          {savedQueries.length > 0 && (
            <span
              className="rounded-full px-1.5 font-mono-tabular text-[10px]"
              style={{
                backgroundColor: 'var(--bg-hover)',
                color: 'var(--text-muted)',
              }}
            >
              {savedQueries.length}
            </span>
          )}
        </button>

        <div ref={moreRef} className="relative shrink-0">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            aria-label={t.moreActions}
            title={t.moreActions}
            onClick={() => setMoreOpen((v) => !v)}
            className="flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            {density === 'compact' ? (
              <MoreHorizontal className="h-3.5 w-3.5" />
            ) : (
              <>
                <span>{t.moreActions}</span>
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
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
                disabled={!activeTab || Boolean(activeTab.tabType && activeTab.tabType !== 'query')}
                onClick={() => {
                  setMoreOpen(false);
                  openSaveToVaultModal();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <span className="flex items-center gap-2">
                  <BookmarkPlus className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                  <span>{t.saveCopyToVaultMenu}</span>
                </span>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Ctrl+S
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={!activeTab || Boolean(activeTab.tabType && activeTab.tabType !== 'query')}
                onClick={() => {
                  setMoreOpen(false);
                  void saveActiveSqlToDisk(true);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <span>{t.exportScriptToDiskMenu}</span>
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
                      formatResultSetCsv(firstGrid, { includeBom: true }),
                      'text/csv;charset=utf-8'
                    );
                  }
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t.exportFormatCsv}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={!firstGrid}
                onClick={() => {
                  setMoreOpen(false);
                  if (firstGrid) {
                    downloadBlob(
                      'dbvolt-export.xls',
                      formatResultSetExcelXml(firstGrid, 'Results'),
                      'application/vnd.ms-excel;charset=utf-8'
                    );
                  }
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t.exportFormatExcel}</span>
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
                <Download className="h-3.5 w-3.5" />
                <span>{t.exportFormatJson}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={!firstGrid}
                onClick={() => {
                  setMoreOpen(false);
                  if (firstGrid) {
                    downloadBlob(
                      'dbvolt-export.sql',
                      formatResultSetSqlInsert(firstGrid, {
                        dialect: activeConn?.dialect ?? 'mssql',
                      }),
                      'application/sql;charset=utf-8'
                    );
                  }
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t.exportFormatSqlInsert}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={!firstGrid}
                onClick={() => {
                  setMoreOpen(false);
                  if (firstGrid) {
                    downloadBlob(
                      'dbvolt-export.md',
                      formatResultSetMarkdown(firstGrid),
                      'text/markdown;charset=utf-8'
                    );
                  }
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t.exportFormatMarkdown}</span>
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
      </div>

      {/* Right utility icons + integrated frameless Windows caption buttons */}
      <div className="app-no-drag flex h-full shrink-0 items-center">
        <div className="flex items-center gap-1 pr-2">
          {updateStatus?.state === 'available' && (
            <button
              type="button"
              onClick={() => setUpdateModalOpen(true)}
              title={
                language === 'id'
                  ? `Update v${updateStatus.availableVersion ?? ''} tersedia. Klik untuk lihat detail.`
                  : `Update v${updateStatus.availableVersion ?? ''} available. Click to view details.`
              }
              className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-text)',
                border: '1px solid var(--btn-primary-border)',
              }}
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span>Update v{updateStatus.availableVersion ?? ''}</span>
            </button>
          )}

          {updateStatus?.state === 'downloaded' && (
            <button
              type="button"
              onClick={() => setUpdateModalOpen(true)}
              title={
                language === 'id'
                  ? `Update v${updateStatus.availableVersion ?? ''} siap. Klik untuk restart.`
                  : `Update v${updateStatus.availableVersion ?? ''} ready. Click to restart.`
              }
              className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors"
              style={{
                backgroundColor: 'rgba(52, 211, 153, 0.16)',
                color: '#34d399',
                border: '1px solid rgba(52, 211, 153, 0.3)',
              }}
            >
              <Download className="h-3 w-3 shrink-0" />
              <span>
                {language === 'id' ? 'Restart Update' : 'Restart to Update'}
              </span>
            </button>
          )}

          {updateStatus?.state === 'downloading' && (
            <button
              type="button"
              onClick={() => setUpdateModalOpen(true)}
              className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--bg-control)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <Download className="h-3 w-3 shrink-0 animate-pulse" />
              <span>{updateStatus.progressPercent ?? 0}%</span>
            </button>
          )}

          <div ref={toolsRef} className="relative">
            <button
              type="button"
              onClick={() => setToolsOpen((v) => !v)}
              aria-expanded={toolsOpen}
              aria-haspopup="menu"
              aria-label={language === 'id' ? 'Alat Database' : 'Database Tools'}
              title={language === 'id' ? 'Alat Database' : 'Database Tools'}
              className="flex h-7 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[12px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: toolsOpen ? 'var(--bg-hover)' : undefined,
                color: 'var(--text-secondary)',
              }}
            >
              <Wrench className="h-3.5 w-3.5 shrink-0" />
              {density !== 'compact' && (
                <span>{language === 'id' ? 'Alat' : 'Tools'}</span>
              )}
              <ChevronDown className="h-3 w-3 shrink-0" />
            </button>

            {toolsOpen && (
              <div
                role="menu"
                className="absolute right-0 z-50 mt-1.5 min-w-60 rounded-xl p-1.5 shadow-2xl"
                style={{
                  backgroundColor: 'var(--bg-popover)',
                  border: '1px solid var(--border-popover)',
                }}
              >
                {[
                  {
                    icon: GitCompareArrows,
                    label:
                      language === 'id'
                        ? 'Sinkronisasi Struktur (Schema Sync)'
                        : 'Structure Synchronization',
                    onClick: openSchemaSyncModal,
                  },
                  {
                    icon: BookText,
                    label:
                      language === 'id'
                        ? 'Data Dictionary (Dokumentasi Skema)'
                        : 'Data Dictionary',
                    onClick: openDataDictionaryModal,
                  },
                  {
                    icon: Workflow,
                    label: 'Visual Query Builder',
                    onClick: () => openVisualQueryBuilderModal(),
                  },
                  {
                    icon: Repeat,
                    label:
                      language === 'id'
                        ? 'Data Transfer & Sinkronisasi'
                        : 'Data Transfer & Sync',
                    onClick: openDataTransferModal,
                  },
                  {
                    icon: FileUp,
                    label:
                      language === 'id'
                        ? 'Impor Data (CSV / JSON)'
                        : 'Data Import Wizard (CSV / JSON)',
                    onClick: openDataImportModal,
                  },
                  {
                    icon: HardDriveDownload,
                    label:
                      language === 'id'
                        ? 'Backup / Dump & Restore (.sql)'
                        : 'Backup / Dump & Restore (.sql)',
                    onClick: openBackupRestoreModal,
                  },
                  {
                    icon: FileSearch,
                    label:
                      language === 'id'
                        ? 'Cari Definisi SQL (SP/View/Func)'
                        : 'Global SQL Definition Search',
                    onClick: openDefinitionSearchModal,
                  },
                  {
                    icon: Search,
                    label:
                      language === 'id'
                        ? 'Global Data Search (Cari Isi Tabel)'
                        : 'Global Data Search',
                    onClick: openGlobalDataSearchModal,
                  },
                  {
                    icon: Gauge,
                    label:
                      language === 'id'
                        ? 'Index Advisor & Ukuran Tabel'
                        : 'Index Advisor & Table Sizes',
                    onClick: openDbAdvisorModal,
                  },
                  {
                    icon: Sparkles,
                    label: 'Mock / Dummy Data Generator',
                    onClick: openMockDataModal,
                  },
                  {
                    icon: Shield,
                    label:
                      language === 'id'
                        ? 'Manajer User, Role & Hak Akses'
                        : 'User, Role & Permission Manager',
                    onClick: openUserPermissionsModal,
                  },
                  {
                    icon: Lock,
                    label:
                      language === 'id'
                        ? 'Workspace Bundle Terenkripsi'
                        : 'Encrypted Workspace Bundle',
                    onClick: openWorkspaceBundleModal,
                  },
                  {
                    icon: DatabaseZap,
                    label:
                      language === 'id'
                        ? 'Impor Koneksi (DBeaver / DBX / URL)'
                        : 'Import Connections (DBeaver / DBX / URL)',
                    onClick: () => setImportConnectionsModalOpen(true),
                  },
                ].map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.label}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setToolsOpen(false);
                        tool.onClick();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                      <span>{tool.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Command Palette (Ctrl+P)"
            title={language === 'id' ? 'Command Palette / Quick Open (Ctrl+P)' : 'Command Palette / Quick Open (Ctrl+P)'}
            className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleAiSidebar}
            aria-label={t.aiAskBtn}
            title={`${t.aiAskBtn} (Ctrl+K)`}
            className="relative flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: aiSidebarOpen ? 'var(--accent-soft)' : undefined,
              color: aiSidebarOpen ? '#fbbf24' : 'var(--text-secondary)',
            }}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {aiSidebarOpen && (
              <span
                className="absolute bottom-0.5 h-1 w-1 rounded-full"
                style={{ backgroundColor: '#fbbf24' }}
              />
            )}
          </button>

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
            {isLightTheme(theme) ? (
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

        {/* macOS-style Traffic-Light Window Controls */}
        <div
          className="group/traffic flex h-full items-center gap-2 border-l px-3"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            onClick={() => void window.dbvolt?.windowControls?.minimize()}
            aria-label={t.minimizeWindow}
            title={t.minimizeWindow}
            className="flex h-3.5 w-3.5 items-center justify-center rounded-full border border-black/20 bg-[#febc2e] text-[#6b4400] shadow-inner transition-transform duration-150 hover:scale-110 hover:brightness-105 active:scale-95"
          >
            <svg
              viewBox="0 0 10 10"
              className="h-2.5 w-2.5 opacity-0 transition-opacity duration-150 group-hover/traffic:opacity-100 group-focus-within/traffic:opacity-100"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            >
              <path d="M2.2 5h5.6" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleMaximize()}
            aria-label={maximized ? t.restoreWindow : t.maximizeWindow}
            title={maximized ? t.restoreWindow : t.maximizeWindow}
            className="flex h-3.5 w-3.5 items-center justify-center rounded-full border border-black/20 bg-[#28c840] text-[#004d00] shadow-inner transition-transform duration-150 hover:scale-110 hover:brightness-105 active:scale-95"
          >
            {maximized ? (
              <svg
                viewBox="0 0 10 10"
                className="h-2.5 w-2.5 opacity-80 transition-opacity duration-150 group-hover/traffic:opacity-100 group-focus-within/traffic:opacity-100"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.45"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M1.8 4.4H4.4V1.8" />
                <path d="M8.2 5.6H5.6V8.2" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 10 10"
                className="h-2.5 w-2.5 opacity-0 transition-opacity duration-150 group-hover/traffic:opacity-100 group-focus-within/traffic:opacity-100"
                fill="currentColor"
              >
                <path d="M2.2 2.2h3.3L2.2 5.5V2.2zm5.6 5.6H4.5l3.3-3.3v3.3z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (requestAppClose()) {
                void window.dbvolt?.windowControls?.close();
              }
            }}
            aria-label={t.closeWindow}
            title={t.closeWindow}
            className="flex h-3.5 w-3.5 items-center justify-center rounded-full border border-black/20 bg-[#ff5f57] text-[#4d0000] shadow-inner transition-transform duration-150 hover:scale-110 hover:brightness-105 active:scale-95"
          >
            <svg
              viewBox="0 0 10 10"
              className="h-2.5 w-2.5 opacity-0 transition-opacity duration-150 group-hover/traffic:opacity-100 group-focus-within/traffic:opacity-100"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            >
              <path d="M2.7 2.7l4.6 4.6M7.3 2.7L2.7 7.3" />
            </svg>
          </button>
        </div>
      </div>
    </header>
  );
}
