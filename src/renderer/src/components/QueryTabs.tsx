import React from 'react';
import {
  Activity,
  AlertTriangle,
  BookmarkCheck,
  Braces,
  ChevronsRight,
  Eye,
  FileCode2,
  FilePlus2,
  Save,
  Table2,
  X,
} from 'lucide-react';
import type { DbDialect } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import {
  hasUnsavedTabChanges,
  markAppExitConfirmed,
  useWorkspaceStore,
} from '../store/workspace-store';
import { hasDirtyResultGridForTab } from '../utils/result-grid-state-cache';

const DIALECT_ICON_COLOR: Record<DbDialect, string> = {
  mssql: '#60a5fa',
  postgres: '#818cf8',
  mysql: '#38bdf8',
  sqlite: '#34d399',
};

export function QueryTabs(): React.JSX.Element {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const connections = useWorkspaceStore((s) => s.connections);
  const language = useWorkspaceStore((s) => s.language);
  const sidebarCollapsed = useWorkspaceStore((s) => s.sidebarCollapsed);
  const pendingTxCloseTabId = useWorkspaceStore((s) => s.pendingTxCloseTabId);
  const pendingUnsavedCloseTabId = useWorkspaceStore((s) => s.pendingUnsavedCloseTabId);
  const pendingAppCloseConfirm = useWorkspaceStore((s) => s.pendingAppCloseConfirm);
  const pendingTxTargetChange = useWorkspaceStore((s) => s.pendingTxTargetChange);

  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const saveAndCloseTab = useWorkspaceStore((s) => s.saveAndCloseTab);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const confirmPendingTxTargetChange = useWorkspaceStore((s) => s.confirmPendingTxTargetChange);
  const dismissPendingTxClose = useWorkspaceStore((s) => s.dismissPendingTxClose);
  const dismissUnsavedClose = useWorkspaceStore((s) => s.dismissUnsavedClose);
  const dismissAppCloseConfirm = useWorkspaceStore((s) => s.dismissAppCloseConfirm);

  const t = getTranslations(language);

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
        className="dbvolt-no-scrollbar flex h-[36px] shrink-0 items-stretch overflow-x-auto border-b select-none"
        style={{
          backgroundColor: 'var(--bg-tabstrip)',
          borderColor: 'var(--border-hairline)',
        }}
        role="tablist"
      >
        {sidebarCollapsed && (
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

        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const isObjectTab = tab.tabType === 'object' && Boolean(tab.objectTarget);
          const isDiagTab = tab.tabType === 'diagnostic' && Boolean(tab.diagnosticTarget);
          const conn = connections.find((c) => c.id === tab.connectionId);
          const iconColor = conn
            ? conn.color || DIALECT_ICON_COLOR[conn.dialect]
            : '#60a5fa';
          const isVaultSaved = Boolean(tab.savedQueryId);
          const displayTitle =
            isObjectTab || isDiagTab || isVaultSaved
              ? tab.title
              : tab.title.endsWith('.sql')
                ? tab.title
                : `${tab.title}.sql`;

          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className="group relative flex h-full shrink-0 cursor-pointer items-center gap-2 border-r px-3.5 text-xs transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: isActive ? 'var(--tab-active-bg)' : undefined,
                borderColor: 'var(--border-hairline)',
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {isActive && (
                <span
                  className="absolute inset-x-0 bottom-0 h-[2px]"
                  style={{ backgroundColor: 'var(--tab-active-accent)' }}
                />
              )}

              {isDiagTab ? (
                <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: '#fb923c' }} />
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
          onClick={() => openNewTab()}
          className="flex h-full w-9 shrink-0 items-center justify-center border-r transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-muted)',
          }}
        >
          <FilePlus2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {activeDialogTab && (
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
      {pendingUnsavedTab &&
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

      {/* Unsaved Work Before App Exit Confirmation Modal */}
      {pendingAppCloseConfirm && dirtyOrTxTabs.length > 0 && (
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
    </>
  );
}
