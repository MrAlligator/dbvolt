import React from 'react';
import {
  AlertCircle,
  BookOpen,
  GitCompareArrows,
  Loader2,
  Maximize2,
  Minimize2,
  Pin,
  TerminalSquare,
  X,
} from 'lucide-react';
import type { DbDialect } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import { hasDirtyResultGridForTab } from '../utils/result-grid-state-cache';
import { MultiDbCompareView } from './MultiDbCompareView';
import { SmartResultGrid } from './SmartResultGrid';
import { FullGridSkeleton, LoadingProgressBar } from './TableSkeleton';

export function StackedResultsPane(): React.JSX.Element {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const connections = useWorkspaceStore((s) => s.connections);
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const resultsMaximized = useWorkspaceStore((s) => s.resultsMaximized);
  const language = useWorkspaceStore((s) => s.language);

  const setTabSubView = useWorkspaceStore((s) => s.setTabSubView);
  const setTabResultsHidden = useWorkspaceStore((s) => s.setTabResultsHidden);
  const dismissTabResultSet = useWorkspaceStore((s) => s.dismissTabResultSet);
  const setActiveResultTab = useWorkspaceStore((s) => s.setActiveResultTab);
  const togglePinResultTab = useWorkspaceStore((s) => s.togglePinResultTab);
  const closeResultTab = useWorkspaceStore((s) => s.closeResultTab);
  const toggleResultsMaximized = useWorkspaceStore((s) => s.toggleResultsMaximized);
  const jumpEditorToLine = useWorkspaceStore((s) => s.jumpEditorToLine);
  const toggleInspectorDrawer = useWorkspaceStore((s) => s.toggleInspectorDrawer);

  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;

  if (!activeTab) {
    return <div className="flex-1" />;
  }

  const activeConn = connections.find((c) => c.id === activeTab.connectionId) ?? null;
  const activeDialect: DbDialect = activeConn?.dialect ?? 'mssql';
  const resultTabs = activeTab.resultTabs ?? [];
  const activeResultEntry =
    resultTabs.find((rt) => rt.id === activeTab.activeResultTabId) ??
    resultTabs[resultTabs.length - 1] ??
    null;
  const multiDbComparison = activeResultEntry?.multiDbComparison ?? null;
  const result = activeResultEntry ? activeResultEntry.result : activeTab.result;
  const effectiveSubView = activeResultEntry
    ? activeResultEntry.activeSubView
    : activeTab.activeSubView;
  const isSelectedEntryRunning = activeResultEntry
    ? activeResultEntry.isRunning
    : Boolean(activeTab.isRunning);
  const errorCount = result?.messages.filter((m) => m.level === 'error').length ?? 0;

  const handleCloseResultTab = (rtId: string): void => {
    if (
      hasDirtyResultGridForTab(activeTab.id, rtId) &&
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function'
    ) {
      if (!window.confirm(t.resDirtyOverwriteConfirm)) {
        return;
      }
    }
    closeResultTab(activeTab.id, rtId);
  };

  return (
    <section
      className="flex h-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)' }}
      aria-label="Query Results and Messages"
    >
      <div
        className="flex items-center justify-between gap-2 border-b px-2.5 py-1"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
          {/* Multi-Result Tab Strip (populated via F5, Ctrl+\, and Multi-DB Compare) */}
          {resultTabs.length > 0 && (
            <div className="flex items-center gap-1">
              {resultTabs.map((rt) => {
                const isActive = activeResultEntry?.id === rt.id;
                const rtHasError =
                  rt.result?.messages.some((m) => m.level === 'error') ?? false;
                return (
                  <div
                    key={rt.id}
                    className="group flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-xs transition-colors"
                    style={{
                      backgroundColor: isActive ? 'var(--tab-active-bg)' : 'var(--bg-control)',
                      border: `1px solid ${
                        isActive ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
                      }`,
                      color: rtHasError
                        ? 'var(--status-err)'
                        : isActive
                          ? 'var(--text-primary)'
                          : 'var(--text-secondary)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveResultTab(activeTab.id, rt.id)}
                      className="flex items-center gap-1.5 font-medium"
                    >
                      {rt.isRunning ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : rt.multiDbComparison ? (
                        <GitCompareArrows
                          className="h-3 w-3 shrink-0"
                          style={{ color: 'var(--accent-text)' }}
                        />
                      ) : null}
                      <span className="max-w-36 truncate">{rt.title}</span>
                    </button>

                    <button
                      type="button"
                      aria-label={rt.pinned ? t.unpinResultTabHint : t.pinResultTabHint}
                      title={rt.pinned ? t.unpinResultTabHint : t.pinResultTabHint}
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePinResultTab(activeTab.id, rt.id);
                      }}
                      className={`rounded p-0.5 transition-opacity hover:bg-[var(--bg-hover)] ${
                        rt.pinned ? 'opacity-100' : 'opacity-40 group-hover:opacity-100'
                      }`}
                      style={{ color: rt.pinned ? '#fbbf24' : 'var(--text-muted)' }}
                    >
                      <Pin className="h-2.5 w-2.5" />
                    </button>

                    <button
                      type="button"
                      aria-label={t.closeResultTabHint}
                      title={t.closeResultTabHint}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCloseResultTab(rt.id);
                      }}
                      className="rounded p-0.5 opacity-55 transition-opacity hover:bg-[var(--bg-hover)] hover:opacity-100"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {resultTabs.length > 0 && !multiDbComparison && (
            <span
              className="h-4 w-px shrink-0"
              style={{ backgroundColor: 'var(--border-hairline)' }}
            />
          )}

          {/* Soft segmented pill switcher: Results | Messages */}
          {!multiDbComparison && (
            <div
              className="flex shrink-0 items-center gap-1 rounded-lg p-0.5"
              style={{ backgroundColor: 'var(--bg-control)' }}
              role="tablist"
            >
              <button
                type="button"
                role="tab"
                aria-selected={effectiveSubView === 'results'}
                onClick={() => setTabSubView(activeTab.id, 'results')}
                className="rounded-md px-2 py-0.5 text-xs font-medium transition-colors"
                style={{
                  backgroundColor:
                    effectiveSubView === 'results' ? 'var(--bg-popover)' : 'transparent',
                  color:
                    effectiveSubView === 'results'
                      ? 'var(--text-primary)'
                      : 'var(--text-muted)',
                }}
              >
                {t.resultsTab} {result ? `(${result.resultSets.length})` : ''}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={effectiveSubView === 'messages'}
                onClick={() => setTabSubView(activeTab.id, 'messages')}
                className="flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium transition-colors"
                style={{
                  backgroundColor:
                    effectiveSubView === 'messages' ? 'var(--bg-popover)' : 'transparent',
                  color:
                    errorCount > 0
                      ? 'var(--status-err)'
                      : effectiveSubView === 'messages'
                        ? 'var(--text-primary)'
                        : 'var(--text-muted)',
                }}
              >
                {t.messagesTab} {result ? `(${result.messages.length})` : ''}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-xs font-mono-tabular">
          {result && (
            <span className="mr-1.5 hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
              {result.totalElapsedMs} ms · {result.totalAffectedRows} {t.affectedLabel}
            </span>
          )}
          <button
            type="button"
            onClick={toggleInspectorDrawer}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1 font-sans text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: inspectorOpen ? 'var(--accent-soft)' : undefined,
              color: inspectorOpen ? 'var(--accent-text)' : 'var(--text-secondary)',
            }}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span className="hidden md:inline">
              {inspectorOpen ? t.hideInspectorBtn : t.recordInspectorBtn}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleResultsMaximized}
            title={resultsMaximized ? t.resRestoreBtn : t.resMaximizeBtn}
            aria-label={resultsMaximized ? t.resRestoreBtn : t.resMaximizeBtn}
            className="flex h-6 w-6 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: resultsMaximized ? 'var(--accent-soft)' : undefined,
              color: resultsMaximized ? 'var(--accent-text)' : 'var(--text-muted)',
            }}
          >
            {resultsMaximized ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setTabResultsHidden(activeTab.id, true)}
            title={`${t.closeResultsBtn} (Ctrl+R)`}
            aria-label={t.closeResultsBtn}
            className="flex h-6 w-6 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <LoadingProgressBar visible={isSelectedEntryRunning} />

      <div className="min-h-0 flex-1 overflow-y-auto">
        {isSelectedEntryRunning ? (
          <FullGridSkeleton
            columnCount={
              result?.resultSets?.[0]?.columns.length
                ? Math.min(8, Math.max(3, result.resultSets[0].columns.length))
                : 5
            }
            rowCount={8}
          />
        ) : multiDbComparison ? (
          <MultiDbCompareView outcomes={multiDbComparison.outcomes} t={t} />
        ) : !result ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs">
            <TerminalSquare className="h-6 w-6 opacity-40" style={{ color: 'var(--text-muted)' }} />
            <span style={{ color: 'var(--text-muted)' }}>{t.emptyResultsPrompt}</span>
          </div>
        ) : effectiveSubView === 'results' ? (
          result.resultSets.length === 0 ? (
            <div className="p-5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {t.noTabularResults}
            </div>
          ) : (
            <div className="dbvolt-rows-enter flex h-full flex-col">
              {result.resultSets.map((rs) => (
                <SmartResultGrid
                  key={`${activeResultEntry?.id ?? 'default'}-${rs.index}`}
                  tabId={activeTab.id}
                  resultTabId={activeResultEntry?.id ?? null}
                  resultSet={rs}
                  fallbackSql={activeTab.sql}
                  connectionId={activeTab.connectionId}
                  database={activeTab.database}
                  dialect={activeDialect}
                  environment={activeConn?.environment}
                  connectionName={activeConn?.name}
                  hasOpenTransaction={activeTab.hasOpenTransaction}
                  totalGrids={result.resultSets.length}
                  onDismiss={() => dismissTabResultSet(activeTab.id, rs.index)}
                  t={t}
                />
              ))}
            </div>
          )
        ) : (
          <div className="space-y-2 p-3 font-mono-tabular text-xs">
            {result.messages.length === 0 ? (
              <div style={{ color: 'var(--text-muted)' }}>{t.noServerMessages}</div>
            ) : (
              result.messages.map((msg, idx) => {
                const isErr = msg.level === 'error';
                const isWarn = msg.level === 'warning';
                return (
                  <div
                    key={idx}
                    className="flex items-start justify-between gap-3 rounded-xl px-3.5 py-2.5"
                    style={{
                      backgroundColor: isErr
                        ? 'rgba(248, 113, 113, 0.08)'
                        : 'var(--bg-panel)',
                      border: `1px solid ${
                        isErr
                          ? 'rgba(248, 113, 113, 0.35)'
                          : isWarn
                            ? 'rgba(251, 191, 36, 0.35)'
                            : 'var(--border-hairline)'
                      }`,
                      color: isErr
                        ? 'var(--status-err)'
                        : isWarn
                          ? 'var(--status-warn)'
                          : 'var(--text-primary)',
                    }}
                  >
                    <div className="flex items-start gap-2 whitespace-pre-wrap">
                      {isErr && <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                      <span>{msg.text}</span>
                    </div>
                    {msg.line !== undefined && (
                      <button
                        type="button"
                        onClick={() => jumpEditorToLine(activeTab.id, msg.line!)}
                        className="shrink-0 rounded-lg px-2 py-0.5 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                        }}
                      >
                        {t.lineLabel} {msg.line}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </section>
  );
}
