import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  BookmarkCheck,
  Braces,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Columns2,
  Eye,
  FileCode2,
  FilePlus2,
  PanelLeftClose,
  Save,
  Table2,
  Workflow,
  X,
} from 'lucide-react';
import type { DbDialect } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import {
  hasUnsavedTabChanges,
  markAppExitConfirmed,
  useWorkspaceStore,
  type EditorGroupId,
  type WorkspaceTab,
} from '../store/workspace-store';
import { hasDirtyResultGridForTab } from '../utils/result-grid-state-cache';

const DIALECT_ICON_COLOR: Record<DbDialect, string> = {
  mssql: '#60a5fa',
  postgres: '#818cf8',
  mysql: '#38bdf8',
  sqlite: '#34d399',
  oracle: '#f87171',
  mongodb: '#47a248',
  duckdb: '#fff000',
  odbc: '#94a3b8',
  clickhouse: '#ffcc00',
};

export function QueryTabs({
  groupId = 'left',
}: {
  groupId?: EditorGroupId;
} = {}): React.JSX.Element {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const splitGroupOpen = useWorkspaceStore((s) => s.splitGroupOpen);
  const activeGroupId = useWorkspaceStore((s) => s.activeGroupId);
  const activeTabByGroup = useWorkspaceStore((s) => s.activeTabByGroup);
  const storeActiveTabId = useWorkspaceStore((s) => s.activeTabId);
  const activeTabId = splitGroupOpen
    ? activeTabByGroup[groupId] ?? null
    : storeActiveTabId;
  const connections = useWorkspaceStore((s) => s.connections);
  const language = useWorkspaceStore((s) => s.language);
  const sidebarCollapsed = useWorkspaceStore((s) => s.sidebarCollapsed);
  const pendingTxCloseTabId = useWorkspaceStore((s) => s.pendingTxCloseTabId);
  const pendingUnsavedCloseTabId = useWorkspaceStore((s) => s.pendingUnsavedCloseTabId);
  const pendingAppCloseConfirm = useWorkspaceStore((s) => s.pendingAppCloseConfirm);
  const pendingTxTargetChange = useWorkspaceStore((s) => s.pendingTxTargetChange);
  const pendingDangerousRun = useWorkspaceStore((s) => s.pendingDangerousRun);

  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const saveAndCloseTab = useWorkspaceStore((s) => s.saveAndCloseTab);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const splitEditorRight = useWorkspaceStore((s) => s.splitEditorRight);
  const moveTabToGroup = useWorkspaceStore((s) => s.moveTabToGroup);
  const duplicateQueryTabToRight = useWorkspaceStore((s) => s.duplicateQueryTabToRight);
  const closeSplitGroup = useWorkspaceStore((s) => s.closeSplitGroup);
  const confirmPendingTxTargetChange = useWorkspaceStore((s) => s.confirmPendingTxTargetChange);
  const dismissPendingTxClose = useWorkspaceStore((s) => s.dismissPendingTxClose);
  const dismissUnsavedClose = useWorkspaceStore((s) => s.dismissUnsavedClose);
  const dismissAppCloseConfirm = useWorkspaceStore((s) => s.dismissAppCloseConfirm);
  const confirmPendingDangerousRun = useWorkspaceStore((s) => s.confirmPendingDangerousRun);
  const dismissPendingDangerousRun = useWorkspaceStore((s) => s.dismissPendingDangerousRun);

  const [tabCtxMenu, setTabCtxMenu] = useState<{
    tab: WorkspaceTab;
    x: number;
    y: number;
  } | null>(null);
  const tabCtxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!tabCtxMenu) return;
    const onDown = (e: MouseEvent): void => {
      if (tabCtxRef.current && !tabCtxRef.current.contains(e.target as Node)) {
        setTabCtxMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setTabCtxMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [tabCtxMenu]);

  const t = getTranslations(language);
  const groupTabs = tabs.filter((tab) => (tab.groupId ?? 'left') === groupId);
  const isGroupFocused = !splitGroupOpen || activeGroupId === groupId;

  const tabStripRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const syncScrollIndicators = (): void => {
    const el = tabStripRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  };

  useEffect(() => {
    syncScrollIndicators();
    const el = tabStripRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncScrollIndicators());
    ro.observe(el);
    return () => ro.disconnect();
  }, [groupTabs.length, sidebarCollapsed, splitGroupOpen]);

  useEffect(() => {
    const el = tabStripRef.current;
    if (!el || !activeTabId) return;
    const activeEl = el.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(activeTabId)}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
    const timer = window.setTimeout(syncScrollIndicators, 180);
    return () => window.clearTimeout(timer);
  }, [activeTabId, groupTabs.length]);

  const pendingCloseTab = tabs.find((tab) => tab.id === pendingTxCloseTabId) ?? null;
  const pendingUnsavedTab =
    tabs.find((tab) => tab.id === pendingUnsavedCloseTabId) ?? null;
  const pendingRetargetTab =
    tabs.find((tab) => tab.id === pendingTxTargetChange?.tabId) ?? null;
  const activeDialogTab = pendingCloseTab ?? pendingRetargetTab;
  const isRetarget = Boolean(!pendingCloseTab && pendingRetargetTab);
  const dirtyOrTxTabs = tabs.filter(
    (tab) => hasUnsavedTabChanges(tab) || Boolean(tab.hasOpenTransaction)
  );

  return (
    <>
      {/* Flush Row-2 Seamless SQL Tab Strip matching reference screenshot */}
      <div
        className="flex h-[36px] shrink-0 items-stretch justify-between border-b select-none"
        style={{
          backgroundColor: 'var(--bg-tabstrip)',
          borderColor: 'var(--border-hairline)',
        }}
        role="tablist"
      >
        {canScrollLeft && (
          <button
            type="button"
            aria-label="Scroll tabs left"
            onClick={() => {
              tabStripRef.current?.scrollBy({ left: -200, behavior: 'smooth' });
            }}
            className="flex h-full w-6 shrink-0 items-center justify-center border-r transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        )}

        <div
          ref={tabStripRef}
          onScroll={syncScrollIndicators}
          onWheel={(e) => {
            const el = tabStripRef.current;
            if (!el || el.scrollWidth <= el.clientWidth) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              el.scrollLeft += e.deltaY;
              syncScrollIndicators();
            }
          }}
          className="dbvolt-no-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto"
        >
        {sidebarCollapsed && groupId === 'left' && (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={t.toggleSidebar}
            title={`${t.toggleSidebar} (Ctrl+B)`}
            className="flex h-full w-9 shrink-0 items-center justify-center border-r transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ChevronsRight className="h-3.5 w-3.5" />
          </button>
        )}

        {groupTabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const isObjectTab = tab.tabType === 'object' && Boolean(tab.objectTarget);
          const isDiagTab = tab.tabType === 'diagnostic' && Boolean(tab.diagnosticTarget);
          const isDiagramTab = tab.tabType === 'diagram' && Boolean(tab.diagramTarget);
          const conn = connections.find((c) => c.id === tab.connectionId);
          const iconColor = conn
            ? conn.color || DIALECT_ICON_COLOR[conn.dialect]
            : '#60a5fa';
          const isVaultSaved = Boolean(tab.savedQueryId);
          const displayTitle =
            isObjectTab || isDiagTab || isDiagramTab || isVaultSaved
              ? tab.title
              : tab.title.endsWith('.sql')
                ? tab.title
                : `${tab.title}.sql`;

          return (
            <div
              key={tab.id}
              data-tab-id={tab.id}
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setTabCtxMenu({ tab, x: e.clientX, y: e.clientY });
              }}
              className="group relative flex h-full shrink-0 cursor-pointer items-center gap-2 border-r px-3.5 text-xs transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: isActive ? 'var(--tab-active-bg)' : undefined,
                borderColor: 'var(--border-hairline)',
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                opacity: isActive && !isGroupFocused ? 0.78 : 1,
              }}
            >
              {isActive && (
                <span
                  className="absolute inset-x-0 bottom-0 h-[2px]"
                  style={{
                    backgroundColor: isGroupFocused
                      ? 'var(--tab-active-accent)'
                      : 'var(--border-strong)',
                  }}
                />
              )}

              {isDiagTab ? (
                <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: '#fb923c' }} />
              ) : isDiagramTab ? (
                <Workflow className="h-3.5 w-3.5 shrink-0" style={{ color: '#38bdf8' }} />
              ) : isObjectTab && tab.objectTarget ? (
                tab.objectTarget.objectKind === 'table' ? (
                  <Table2 className="h-3.5 w-3.5 shrink-0" style={{ color: '#60a5fa' }} />
                ) : tab.objectTarget.objectKind === 'view' ? (
                  <Eye className="h-3.5 w-3.5 shrink-0" style={{ color: '#c084fc' }} />
                ) : tab.objectTarget.objectKind === 'procedure' ? (
                  <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: '#fbbf24' }} />
                ) : (
                  <Braces className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />
                )
              ) : isVaultSaved ? (
                <BookmarkCheck
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: '#fbbf24' }}
                />
              ) : (
                <FileCode2
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: iconColor }}
                />
              )}

              <span
                className={`max-w-44 truncate ${
                  hasUnsavedTabChanges(tab) ? 'italic font-semibold' : isActive ? 'font-medium' : ''
                }`}
              >
                {displayTitle}
              </span>

              {hasUnsavedTabChanges(tab) && (
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: '#fbbf24',
                    boxShadow: '0 0 6px rgba(251, 191, 36, 0.75)',
                  }}
                  title={t.unsavedBadge}
                  aria-label={t.unsavedBadge}
                />
              )}

              {tab.hasOpenTransaction && (
                <span
                  className="rounded-full px-1.5 py-0.2 text-[9.5px] font-bold tracking-tight"
                  style={{
                    backgroundColor: 'rgba(251, 191, 36, 0.16)',
                    color: 'var(--status-warn)',
                  }}
                  title={t.uncommittedTxTitle}
                >
                  {t.txOpenBadge}
                </span>
              )}

              <button
                type="button"
                aria-label={`Close ${tab.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTab(tab.id);
                }}
                className={`ml-0.5 rounded p-0.5 transition-opacity hover:bg-[var(--bg-active)] ${
                  isActive ? 'opacity-80 hover:opacity-100' : 'opacity-45 group-hover:opacity-90'
                }`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          aria-label={t.newQuery}
          title={`${t.newQuery} (Ctrl+T)`}
          onClick={() => openNewTab({ groupId })}
          className="flex h-full w-9 shrink-0 items-center justify-center border-r transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-muted)',
          }}
        >
          <FilePlus2 className="h-3.5 w-3.5" />
        </button>
        </div>

        {canScrollRight && (
          <button
            type="button"
            aria-label="Scroll tabs right"
            onClick={() => {
              tabStripRef.current?.scrollBy({ left: 200, behavior: 'smooth' });
            }}
            className="flex h-full w-6 shrink-0 items-center justify-center border-l transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Right VS Code-style Group Split / Merge Actions */}
        <div
          className="flex h-full shrink-0 items-center border-l"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          {groupId === 'left' && groupTabs.length > 0 && (
            <button
              type="button"
              aria-label={t.splitEditorRightBtn}
              title={t.splitEditorRightBtn}
              onClick={() => splitEditorRight(activeTabId ?? undefined)}
              className="flex h-full w-8 items-center justify-center transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                color: splitGroupOpen ? 'var(--accent-text)' : 'var(--text-muted)',
              }}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          )}
          {splitGroupOpen && groupId === 'right' && (
            <button
              type="button"
              aria-label={t.closeSplitEditorBtn}
              title={t.closeSplitEditorBtn}
              onClick={closeSplitGroup}
              className="flex h-full w-8 items-center justify-center transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Tab Right-Click Context Menu */}
      {tabCtxMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tabCtxRef}
            role="menu"
            className="dbvolt-pane-enter fixed z-[120] min-w-52 rounded-xl p-1.5 shadow-2xl"
            style={{
              left: `${Math.min(tabCtxMenu.x, window.innerWidth - 220)}px`,
              top: `${Math.min(tabCtxMenu.y, window.innerHeight - 210)}px`,
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
              color: 'var(--text-primary)',
            }}
          >
            {groupId === 'left' ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = tabCtxMenu.tab;
                    setTabCtxMenu(null);
                    splitEditorRight(target.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <Columns2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                  <span>{t.moveTabRightMenu}</span>
                </button>
                {(!tabCtxMenu.tab.tabType || tabCtxMenu.tab.tabType === 'query') && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const target = tabCtxMenu.tab;
                      setTabCtxMenu(null);
                      duplicateQueryTabToRight(target.id);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    <span>{t.duplicateTabRightMenu}</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = tabCtxMenu.tab;
                  setTabCtxMenu(null);
                  moveTabToGroup(target.id, 'left');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <PanelLeftClose className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                <span>{t.moveTabLeftMenu}</span>
              </button>
            )}
            <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = tabCtxMenu.tab;
                setTabCtxMenu(null);
                void closeTab(target.id);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
            >
              <X className="h-3.5 w-3.5" />
              <span>{t.closeTabMenu}</span>
            </button>
            {groupTabs.length > 1 && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const keepId = tabCtxMenu.tab.id;
                  const others = groupTabs.filter((gt) => gt.id !== keepId);
                  setTabCtxMenu(null);
                  for (const o of others) {
                    void closeTab(o.id);
                  }
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <X className="h-3.5 w-3.5 opacity-60" />
                <span>{t.closeOthersInGroupMenu}</span>
              </button>
            )}
          </div>,
          document.body
        )}

      {groupId === 'left' && activeDialogTab && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tx-close-title"
        >
          <div
            className="w-full max-w-md rounded-2xl p-5 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
            }}
          >
            <div className="flex items-start gap-3">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'rgba(251, 191, 36, 0.14)' }}
              >
                <AlertTriangle className="h-4 w-4" style={{ color: 'var(--status-warn)' }} />
              </div>
              <div>
                <h3 id="tx-close-title" className="text-sm font-semibold">
                  {t.uncommittedTxTitle} ({activeDialogTab.title})
                </h3>
                <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {isRetarget ? t.uncommittedTxSwitchBody : t.uncommittedTxCloseBody}
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={dismissPendingTxClose}
                className="rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={() =>
                  void (isRetarget
                    ? confirmPendingTxTargetChange()
                    : closeTab(activeDialogTab.id, { forceRollback: true }))
                }
                className="dbvolt-btn-danger rounded-lg px-3.5 py-1.5 text-xs font-semibold"
              >
                {isRetarget ? t.rollbackAndSwitch : t.rollbackAndClose}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Tab Changes Confirmation Modal */}
      {groupId === 'left' && pendingUnsavedTab &&
        (() => {
          const hasSqlTextUnsaved = Boolean(
            (!pendingUnsavedTab.tabType || pendingUnsavedTab.tabType === 'query') &&
              pendingUnsavedTab.isDirty &&
              (pendingUnsavedTab.sql.trim().length > 0 ||
                Boolean(pendingUnsavedTab.filePath) ||
                Boolean(pendingUnsavedTab.savedQueryId))
          );
          const hasGridUnsaved = hasDirtyResultGridForTab(pendingUnsavedTab.id);
          const isObjectOrGridOnly =
            pendingUnsavedTab.tabType === 'object' || (hasGridUnsaved && !hasSqlTextUnsaved);

          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
              role="dialog"
              aria-modal="true"
              aria-labelledby="unsaved-close-title"
            >
              <div
                className="w-full max-w-md rounded-2xl p-5 shadow-2xl"
                style={{
                  backgroundColor: 'var(--bg-popover)',
                  border: '1px solid var(--border-popover)',
                }}
              >
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: 'rgba(251, 191, 36, 0.14)' }}
                  >
                    <AlertTriangle className="h-4 w-4" style={{ color: 'var(--status-warn)' }} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 id="unsaved-close-title" className="truncate text-sm font-semibold">
                      {t.unsavedTabCloseTitle} ({pendingUnsavedTab.title})
                    </h3>
                    <p
                      className="mt-1 text-xs leading-relaxed"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {isObjectOrGridOnly
                        ? t.unsavedObjectCloseBody
                        : t.unsavedQueryCloseBody}
                    </p>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isObjectOrGridOnly || hasGridUnsaved) {
                        setActiveTab(pendingUnsavedTab.id);
                      }
                      dismissUnsavedClose();
                    }}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {isObjectOrGridOnly ? t.reviewChangesBtn : t.cancel}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void closeTab(pendingUnsavedTab.id, {
                        forceDiscard: true,
                        forceRollback: true,
                      })
                    }
                    className="dbvolt-btn-danger rounded-lg px-3 py-1.5 text-xs font-semibold"
                  >
                    {t.discardAndCloseBtn}
                  </button>

                  {hasSqlTextUnsaved && (
                    <button
                      type="button"
                      onClick={() => void saveAndCloseTab(pendingUnsavedTab.id)}
                      className="dbvolt-btn-primary flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{t.saveAndCloseBtn}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

      {/* App Exit Unsaved / Open Transaction Warning Modal */}
      {groupId === 'left' && pendingAppCloseConfirm && dirtyOrTxTabs.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-exit-title"
        >
          <div
            className="w-full max-w-md rounded-2xl p-5 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
            }}
          >
            <div className="flex items-start gap-3">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'rgba(251, 191, 36, 0.14)' }}
              >
                <AlertTriangle className="h-4 w-4" style={{ color: 'var(--status-warn)' }} />
              </div>
              <div className="min-w-0 flex-1">
                <h3 id="unsaved-exit-title" className="text-sm font-semibold">
                  {t.unsavedAppExitTitle}
                </h3>
                <p
                  className="mt-1 text-xs leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {t.unsavedAppExitBody}
                </p>

                <ul
                  className="mt-2.5 max-h-32 space-y-1 overflow-y-auto rounded-lg p-2 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  {dirtyOrTxTabs.map((dt) => (
                    <li
                      key={dt.id}
                      className="flex items-center justify-between gap-2 font-mono-tabular"
                    >
                      <span className="truncate" style={{ color: 'var(--text-primary)' }}>
                        • {dt.title}
                      </span>
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: 'rgba(251, 191, 36, 0.16)',
                          color: 'var(--status-warn)',
                        }}
                      >
                        {dt.hasOpenTransaction ? t.txOpenBadge : t.unsavedBadge}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab(dirtyOrTxTabs[0].id);
                  dismissAppCloseConfirm();
                }}
                className="rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t.reviewChangesBtn}
              </button>

              <button
                type="button"
                onClick={() => {
                  markAppExitConfirmed();
                  dismissAppCloseConfirm();
                  void window.dbvolt?.windowControls?.close();
                }}
                className="dbvolt-btn-danger rounded-lg px-3.5 py-1.5 text-xs font-semibold"
              >
                {t.discardAndExitBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safe Execution Guard Modal (DELETE/UPDATE without WHERE, TRUNCATE, DROP) */}
      {groupId === 'left' && pendingDangerousRun && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="safe-guard-title"
        >
          <div
            className="w-full max-w-lg rounded-2xl p-5 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
            }}
          >
            <div className="flex items-start gap-3">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'rgba(248, 113, 113, 0.16)' }}
              >
                <AlertTriangle className="h-4 w-4" style={{ color: 'var(--status-err)' }} />
              </div>
              <div className="min-w-0 flex-1">
                <h3 id="safe-guard-title" className="text-sm font-semibold">
                  {t.safeGuardTitle}
                </h3>
                <p className="mt-0.5 text-[11px] font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                  {pendingDangerousRun.connectionName}
                  {pendingDangerousRun.database ? ` / ${pendingDangerousRun.database}` : ''}
                </p>

                {pendingDangerousRun.environment === 'production' && (
                  <div
                    className="mt-2 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold"
                    style={{
                      backgroundColor: 'rgba(248, 113, 113, 0.15)',
                      border: '1px solid rgba(248, 113, 113, 0.35)',
                      color: 'var(--status-err)',
                    }}
                  >
                    {t.safeGuardProdBanner}
                  </div>
                )}

                <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {t.safeGuardBody}
                </p>

                <ul
                  className="mt-2 max-h-36 space-y-1.5 overflow-y-auto rounded-lg p-2.5 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  {pendingDangerousRun.findings.map((f, idx) => {
                    const label =
                      f.kind === 'delete_no_where'
                        ? t.safeGuardDeleteNoWhere
                        : f.kind === 'update_no_where'
                          ? t.safeGuardUpdateNoWhere
                          : f.kind === 'truncate_table'
                            ? t.safeGuardTruncate
                            : t.safeGuardDrop;
                    return (
                      <li key={idx} className="space-y-0.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold" style={{ color: 'var(--status-err)' }}>
                          <span>{label}</span>
                          <span className="font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                            {t.lineLabel} {f.line}
                          </span>
                        </div>
                        <div className="truncate font-mono-tabular text-[11px]" style={{ color: 'var(--text-primary)' }}>
                          {f.snippet}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={dismissPendingDangerousRun}
                className="rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={() => void confirmPendingDangerousRun()}
                className="dbvolt-btn-danger rounded-lg px-3.5 py-1.5 text-xs font-semibold"
              >
                {t.safeGuardExecuteBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
