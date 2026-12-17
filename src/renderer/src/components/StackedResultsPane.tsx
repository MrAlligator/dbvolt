import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Columns2,
  GitCompareArrows,
  Loader2,
  Maximize2,
  Minimize2,
  Pin,
  RefreshCw,
  Rows2,
  TerminalSquare,
  X,
} from 'lucide-react';
import type { DbDialect } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import {
  useWorkspaceStore,
  type EditorGroupId,
  type QueryResultTabItem,
} from '../store/workspace-store';
import { hasDirtyResultGridForTab } from '../utils/result-grid-state-cache';
import { classifyToolbarDensity, useElementWidth } from '../utils/use-element-width';
import { MultiDbCompareView } from './MultiDbCompareView';
import { LiveQueryTimer } from './LiveQueryTimer';
import { ExplainPlanView } from './ExplainPlanView';
import { SmartResultGrid } from './SmartResultGrid';
import { FullGridSkeleton, LoadingProgressBar } from './TableSkeleton';

function formatResultTabChipLabel(rt: QueryResultTabItem, index: number): string {
  const firstSource = rt.result?.resultSets?.[0]?.sourceTable;
  if (firstSource && (rt.result?.resultSets.length ?? 0) === 1 && /^\s*select\b/i.test(rt.title)) {
    return firstSource.schema ? `${firstSource.schema}.${firstSource.table}` : firstSource.table;
  }
  return rt.title || `Result #${index + 1}`;
}

export function StackedResultsPane({
  groupId,
  isUserResized = false,
}: {
  groupId?: EditorGroupId;
  isUserResized?: boolean;
} = {}): React.JSX.Element {
  const headerRef = useRef<HTMLDivElement | null>(null);
  const headerWidth = useElementWidth(headerRef, 960);
  const density = classifyToolbarDensity(headerWidth, { mediumBelow: 820, compactBelow: 580 });

  const tabs = useWorkspaceStore((s) => s.tabs);
  const storeActiveTabId = useWorkspaceStore((s) => s.activeTabId);
  const activeTabByGroup = useWorkspaceStore((s) => s.activeTabByGroup);
  const activeTabId = groupId ? activeTabByGroup[groupId] : storeActiveTabId;
  const connections = useWorkspaceStore((s) => s.connections);
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const globalResultsMaximized = useWorkspaceStore((s) => s.resultsMaximized);
  const resultsMaximizedByGroup = useWorkspaceStore((s) => s.resultsMaximizedByGroup);
  const resultsMaximized = groupId
    ? resultsMaximizedByGroup[groupId]
    : globalResultsMaximized;
  const language = useWorkspaceStore((s) => s.language);

  const setTabSubView = useWorkspaceStore((s) => s.setTabSubView);
  const setTabResultsHidden = useWorkspaceStore((s) => s.setTabResultsHidden);
  const setTabResultsLayoutMode = useWorkspaceStore((s) => s.setTabResultsLayoutMode);
  const toggleSplitResultTab = useWorkspaceStore((s) => s.toggleSplitResultTab);
  const dismissTabResultSet = useWorkspaceStore((s) => s.dismissTabResultSet);
  const setActiveResultTab = useWorkspaceStore((s) => s.setActiveResultTab);
  const togglePinResultTab = useWorkspaceStore((s) => s.togglePinResultTab);
  const closeResultTab = useWorkspaceStore((s) => s.closeResultTab);
  const reRunResultTab = useWorkspaceStore((s) => s.reRunResultTab);
  const loadMoreResultRows = useWorkspaceStore((s) => s.loadMoreResultRows);
  const toggleResultsMaximized = useWorkspaceStore((s) => s.toggleResultsMaximized);
  const jumpEditorToLine = useWorkspaceStore((s) => s.jumpEditorToLine);
  const toggleInspectorDrawer = useWorkspaceStore((s) => s.toggleInspectorDrawer);

  const [resultSplitRatio, setResultSplitRatio] = useState(0.5);
  const [autoRefreshSec, setAutoRefreshSec] = useState<0 | 5 | 10 | 30>(0);
  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const activeResultTabIdForPoll =
    activeTab?.activeResultTabId ??
    activeTab?.resultTabs?.[activeTab.resultTabs.length - 1]?.id ??
    null;
  const activeResultIsRunning = Boolean(
    activeTab?.isRunning ||
      activeTab?.resultTabs?.find((rt) => rt.id === activeResultTabIdForPoll)?.isRunning
  );

  useEffect(() => {
    if (!activeTab || autoRefreshSec <= 0) return;
    const timer = window.setInterval(() => {
      if (activeResultIsRunning) return;
      if (hasDirtyResultGridForTab(activeTab.id, activeResultTabIdForPoll ?? 'default')) {
        return;
      }
      void reRunResultTab(activeTab.id, activeResultTabIdForPoll);
    }, autoRefreshSec * 1000);
    return () => window.clearInterval(timer);
  }, [
    activeTab,
    activeResultTabIdForPoll,
    activeResultIsRunning,
    autoRefreshSec,
    reRunResultTab,
  ]);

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
  const secondaryResultEntry =
    activeTab.resultsLayoutMode === 'split' && activeTab.splitSecondaryResultTabId
      ? resultTabs.find(
          (rt) =>
            rt.id === activeTab.splitSecondaryResultTabId &&
            rt.id !== activeResultEntry?.id
        ) ?? null
      : null;
  const multiDbComparison = activeResultEntry?.multiDbComparison ?? null;
  const result = activeResultEntry ? activeResultEntry.result : activeTab.result;
  const effectiveSubView = activeResultEntry
    ? activeResultEntry.activeSubView
    : activeTab.activeSubView;
  const isSelectedEntryRunning = activeResultEntry
    ? activeResultEntry.isRunning
    : Boolean(activeTab.isRunning);
  const errorCount = result?.messages.filter((m) => m.level === 'error').length ?? 0;

  const canSplitResults =
    (result?.resultSets.length ?? 0) >= 2 || resultTabs.length >= 2;
  const isResultsSplitMode = activeTab.resultsLayoutMode === 'split' && canSplitResults;
  const canRenderSideBySide = isResultsSplitMode && (headerWidth === 0 || headerWidth >= 560);

  const startResultSplitResize = (e: React.MouseEvent): void => {
    e.preventDefault();
    const container = e.currentTarget.parentElement;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent): void => {
      const rel = (ev.clientX - rect.left) / rect.width;
      setResultSplitRatio(Math.max(0.25, Math.min(0.75, rel)));
    };
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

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

  const showFullResultTabStrip =
    resultTabs.length > 1 ||
    resultTabs.some((rt) => rt.pinned || Boolean(rt.multiDbComparison));
  const singleUnpinnedTab =
    !showFullResultTabStrip && resultTabs.length === 1 ? resultTabs[0] : null;

  const makeLoadMoreHandler = (
    resultTabId: string | null | undefined,
    rs: { index: number; truncated: boolean }
  ): (() => Promise<void>) | undefined =>
    activeTab.rowLimit !== null && rs.truncated
      ? () => loadMoreResultRows(activeTab.id, resultTabId ?? null, rs.index)
      : undefined;

  return (
    <section
      className="flex h-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)' }}
      aria-label="Query Results and Messages"
    >
      <div
        ref={headerRef}
        className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b px-2.5"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="dbvolt-no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
          {/* Anchored Soft Segmented Switcher: Results | Messages */}
          {!multiDbComparison && (
            <div
              className="flex h-[26px] shrink-0 items-center gap-0.5 rounded-md p-0.5"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
              role="tablist"
            >
              <button
                type="button"
                role="tab"
                aria-selected={effectiveSubView === 'results'}
                onClick={() => setTabSubView(activeTab.id, 'results')}
                className="flex h-[20px] items-center rounded px-2 text-[11.5px] font-medium transition-colors"
                style={{
                  backgroundColor:
                    effectiveSubView === 'results' ? 'var(--tab-active-bg)' : 'transparent',
                  color:
                    effectiveSubView === 'results'
                      ? 'var(--text-primary)'
                      : 'var(--text-muted)',
                }}
              >
                {t.resultsTab}
                {result ? ` (${result.resultSets.length})` : ''}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={effectiveSubView === 'messages'}
                onClick={() => setTabSubView(activeTab.id, 'messages')}
                className="flex h-[20px] items-center gap-1 rounded px-2 text-[11.5px] font-medium transition-colors"
                style={{
                  backgroundColor:
                    effectiveSubView === 'messages' ? 'var(--tab-active-bg)' : 'transparent',
                  color:
                    errorCount > 0
                      ? 'var(--status-err)'
                      : effectiveSubView === 'messages'
                        ? 'var(--text-primary)'
                        : 'var(--text-muted)',
                }}
              >
                {t.messagesTab}
                {result ? ` (${result.messages.length})` : ''}
              </button>

              {(activeResultEntry?.explainPlan || activeTab.explainPlan) && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveSubView === 'plan'}
                  onClick={() => setTabSubView(activeTab.id, 'plan')}
                  className="flex h-[20px] items-center gap-1 rounded px-2 text-[11.5px] font-medium transition-colors"
                  style={{
                    backgroundColor:
                      effectiveSubView === 'plan' ? 'var(--tab-active-bg)' : 'transparent',
                    color:
                      effectiveSubView === 'plan'
                        ? 'var(--accent-text)'
                        : 'var(--text-muted)',
                  }}
                >
                  {t.explainTab}
                </button>
              )}
            </div>
          )}

          {/* Quick Pin button when there is only 1 default result tab (avoids repeating the table/SQL chip above SmartResultGrid!) */}
          {singleUnpinnedTab && (
            <button
              type="button"
              aria-label={t.pinResultTabHint}
              title={t.pinResultTabHint}
              onClick={() => togglePinResultTab(activeTab.id, singleUnpinnedTab.id)}
              className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-muted)',
              }}
            >
              <Pin className="h-3 w-3" />
            </button>
          )}

          {showFullResultTabStrip && !multiDbComparison && (
            <span
              className="h-3.5 w-px shrink-0"
              style={{ backgroundColor: 'var(--border-hairline)' }}
            />
          )}

          {/* Multi-Result Tab Strip (shown when 2+ tabs exist, a tab is pinned, or Multi-DB Compare is active) */}
          {showFullResultTabStrip && (
            <div className="flex items-center gap-1">
              {resultTabs.map((rt, idx) => {
                const isActive = activeResultEntry?.id === rt.id;
                const rtHasError =
                  rt.result?.messages.some((m) => m.level === 'error') ?? false;
                const chipLabel = formatResultTabChipLabel(rt, idx);
                return (
                  <div
                    key={rt.id}
                    className="group flex h-[26px] shrink-0 items-center gap-1 rounded-md px-2 text-[11.5px] transition-colors"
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
                      title={rt.title}
                      onClick={() => setActiveResultTab(activeTab.id, rt.id)}
                      className="flex items-center gap-1.5 font-medium"
                    >
                      {rt.isRunning ? (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                      ) : rt.multiDbComparison ? (
                        <GitCompareArrows
                          className="h-3 w-3 shrink-0"
                          style={{ color: 'var(--accent-text)' }}
                        />
                      ) : null}
                      <span className="max-w-32 truncate">{chipLabel}</span>
                    </button>

                    {resultTabs.length >= 2 && rt.id !== activeResultEntry?.id && (
                      <button
                        type="button"
                        aria-label={t.splitResultTabHint}
                        title={t.splitResultTabHint}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSplitResultTab(activeTab.id, rt.id);
                        }}
                        className={`rounded p-0.5 transition-opacity hover:bg-[var(--bg-hover)] ${
                          secondaryResultEntry?.id === rt.id
                            ? 'opacity-100'
                            : 'opacity-40 group-hover:opacity-100'
                        }`}
                        style={{
                          color:
                            secondaryResultEntry?.id === rt.id
                              ? 'var(--accent-text)'
                              : 'var(--text-muted)',
                        }}
                      >
                        <Columns2 className="h-2.5 w-2.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label={rt.pinned ? t.unpinResultTabHint : t.pinResultTabHint}
                      title={rt.pinned ? t.unpinResultTabHint : t.pinResultTabHint}
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePinResultTab(activeTab.id, rt.id);
                      }}
                      className={`rounded p-0.5 transition-opacity hover:bg-[var(--bg-hover)] ${
                        rt.pinned ? 'opacity-100' : 'opacity-45 group-hover:opacity-100'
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
                      className="rounded p-0.5 opacity-60 transition-opacity hover:bg-[var(--bg-hover)] hover:opacity-100"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1 text-xs font-mono-tabular">
          {activeResultIsRunning ? (
            <span className="mr-1">
              <LiveQueryTimer
                running={activeResultIsRunning}
                startedAt={activeResultEntry?.runStartedAt ?? activeTab.runStartedAt}
                label={language === 'id' ? 'Berjalan' : 'Running'}
              />
            </span>
          ) : (
            result &&
            density === 'wide' && (
              <span className="mr-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {result.totalElapsedMs} ms · {result.totalAffectedRows} {t.affectedLabel}
              </span>
            )
          )}
          <label
            title={t.autoRefreshLabel}
            className="flex h-[26px] items-center gap-1 rounded-md px-1.5 font-sans text-[11px] font-medium"
            style={{
              backgroundColor:
                autoRefreshSec > 0 ? 'var(--accent-soft)' : 'var(--bg-control)',
              border: `1px solid ${
                autoRefreshSec > 0
                  ? 'var(--btn-primary-border)'
                  : 'var(--border-hairline)'
              }`,
              color:
                autoRefreshSec > 0 ? 'var(--accent-text)' : 'var(--text-secondary)',
            }}
          >
            <RefreshCw
              className={`h-3 w-3 shrink-0 ${
                autoRefreshSec > 0 && activeResultIsRunning ? 'animate-spin' : ''
              }`}
            />
            <select
              aria-label={t.autoRefreshLabel}
              value={autoRefreshSec}
              onChange={(e) =>
                setAutoRefreshSec(Number(e.target.value) as 0 | 5 | 10 | 30)
              }
              className="cursor-pointer bg-transparent font-mono-tabular text-[11px] outline-none"
              style={{ color: 'inherit' }}
            >
              <option value={0} style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}>{t.autoRefreshOff}</option>
              <option value={5} style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}>5s</option>
              <option value={10} style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}>10s</option>
              <option value={30} style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}>30s</option>
            </select>
          </label>
          <button
            type="button"
            onClick={toggleInspectorDrawer}
            title={inspectorOpen ? t.hideInspectorBtn : t.recordInspectorBtn}
            aria-label={inspectorOpen ? t.hideInspectorBtn : t.recordInspectorBtn}
            className="flex h-[26px] items-center gap-1.5 rounded-md px-2 font-sans text-[11.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: inspectorOpen ? 'var(--accent-soft)' : 'var(--bg-control)',
              border: `1px solid ${
                inspectorOpen ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
              }`,
              color: inspectorOpen ? 'var(--accent-text)' : 'var(--text-secondary)',
            }}
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" />
            {density === 'wide' && (
              <span>{inspectorOpen ? t.hideInspectorBtn : t.recordInspectorBtn}</span>
            )}
          </button>

          {canSplitResults && (
            <button
              type="button"
              onClick={() =>
                setTabResultsLayoutMode(
                  activeTab.id,
                  isResultsSplitMode ? 'stacked' : 'split'
                )
              }
              title={
                isResultsSplitMode ? t.stackResultsBtn : t.splitResultsSideBySideBtn
              }
              aria-label={
                isResultsSplitMode ? t.stackResultsBtn : t.splitResultsSideBySideBtn
              }
              className="flex h-[26px] w-[26px] items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: isResultsSplitMode ? 'var(--accent-soft)' : 'var(--bg-control)',
                border: `1px solid ${
                  isResultsSplitMode ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
                }`,
                color: isResultsSplitMode ? 'var(--accent-text)' : 'var(--text-muted)',
              }}
            >
              {isResultsSplitMode ? (
                <Rows2 className="h-3.5 w-3.5" />
              ) : (
                <Columns2 className="h-3.5 w-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => toggleResultsMaximized(groupId)}
            title={resultsMaximized ? t.resRestoreBtn : t.resMaximizeBtn}
            aria-label={resultsMaximized ? t.resRestoreBtn : t.resMaximizeBtn}
            className="flex h-[26px] w-[26px] items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: resultsMaximized ? 'var(--accent-soft)' : 'var(--bg-control)',
              border: `1px solid ${
                resultsMaximized ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
              }`,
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
            className="flex h-[26px] w-[26px] items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-muted)',
            }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <LoadingProgressBar visible={isSelectedEntryRunning} />

      <div className="min-h-0 flex-1 overflow-y-auto">
        {isSelectedEntryRunning ? (
          <div className="flex flex-col">
            <div
              className="border-b px-3 py-1.5 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-panel)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <span>
                {language === 'id'
                  ? 'Menjalankan kueri & memuat data...'
                  : 'Executing query & loading data...'}
              </span>
            </div>
            <FullGridSkeleton
              columnCount={
                result?.resultSets?.[0]?.columns.length
                  ? Math.min(8, Math.max(3, result.resultSets[0].columns.length))
                  : 5
              }
              rowCount={6}
            />
          </div>
        ) : multiDbComparison ? (
          <MultiDbCompareView outcomes={multiDbComparison.outcomes} t={t} />
        ) : effectiveSubView === 'plan' &&
          (activeResultEntry?.explainPlan || activeTab.explainPlan) ? (
          <ExplainPlanView
            plan={(activeResultEntry?.explainPlan ?? activeTab.explainPlan)!}
            t={t}
          />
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
          ) : secondaryResultEntry ? (
            <div
              className={`dbvolt-rows-enter flex ${
                canRenderSideBySide ? 'h-full flex-row overflow-hidden' : 'flex-col'
              }`}
            >
              {/* Left / Primary Result Tab */}
              <div
                className={
                  canRenderSideBySide
                    ? 'flex min-w-0 flex-col overflow-y-auto overflow-x-hidden'
                    : 'flex min-w-0 flex-col'
                }
                style={
                  canRenderSideBySide
                    ? { width: `${Math.round(resultSplitRatio * 100)}%` }
                    : undefined
                }
              >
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
                    splitColumnMode={canRenderSideBySide}
                    resultsMaximized={resultsMaximized}
                    isUserResized={isUserResized}
                    rowLimit={activeTab.rowLimit}
                    isRunning={activeTab.isRunning}
                    onChangeRowLimit={(nextLimit) => {
                      void reRunResultTab(activeTab.id, activeResultEntry?.id ?? null, nextLimit);
                    }}
                    onLoadMore={makeLoadMoreHandler(activeResultEntry?.id, rs)}
                    onDismiss={() => dismissTabResultSet(activeTab.id, rs.index)}
                    t={t}
                  />
                ))}
              </div>

              {canRenderSideBySide && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize Side-by-Side Result Panes"
                  onMouseDown={startResultSplitResize}
                  onDoubleClick={() => setResultSplitRatio(0.5)}
                  className="relative z-10 -mx-0.5 w-1 shrink-0 cursor-col-resize transition-colors hover:bg-[var(--accent)]"
                  style={{ backgroundColor: 'var(--border-hairline)' }}
                />
              )}

              {/* Right / Secondary Compare Result Tab */}
              <div
                className={
                  canRenderSideBySide
                    ? 'flex min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden'
                    : 'flex min-w-0 flex-col border-t'
                }
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div
                  className="flex h-[28px] shrink-0 items-center justify-between gap-2 border-b px-2.5 text-[11px]"
                  style={{
                    backgroundColor: 'var(--bg-tabstrip)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
                      {t.secondaryResultLabel}:
                    </span>
                    <select
                      aria-label={t.secondaryResultLabel}
                      value={secondaryResultEntry.id}
                      onChange={(e) => toggleSplitResultTab(activeTab.id, e.target.value)}
                      className="max-w-44 truncate bg-transparent font-medium focus:outline-none"
                      style={{ color: 'var(--accent-text)' }}
                    >
                      {resultTabs
                        .filter((rt) => rt.id !== activeResultEntry?.id)
                        .map((rt, idx) => (
                          <option
                            key={rt.id}
                            value={rt.id}
                            style={{
                              backgroundColor: 'var(--bg-popover)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {formatResultTabChipLabel(rt, idx)}
                          </option>
                        ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    aria-label={t.closeSplitResultHint}
                    title={t.closeSplitResultHint}
                    onClick={() => setTabResultsLayoutMode(activeTab.id, 'stacked')}
                    className="rounded p-0.5 transition-colors hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>

                {secondaryResultEntry.isRunning ? (
                  <FullGridSkeleton rowCount={6} />
                ) : secondaryResultEntry.multiDbComparison ? (
                  <MultiDbCompareView
                    outcomes={secondaryResultEntry.multiDbComparison.outcomes}
                    t={t}
                  />
                ) : !secondaryResultEntry.result ||
                  secondaryResultEntry.result.resultSets.length === 0 ? (
                  <div className="p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {t.noTabularResults}
                  </div>
                ) : (
                  secondaryResultEntry.result.resultSets.map((rs) => (
                    <SmartResultGrid
                      key={`${secondaryResultEntry.id}-${rs.index}`}
                      tabId={activeTab.id}
                      resultTabId={secondaryResultEntry.id}
                      resultSet={rs}
                      fallbackSql={activeTab.sql}
                      connectionId={activeTab.connectionId}
                      database={activeTab.database}
                      dialect={activeDialect}
                      environment={activeConn?.environment}
                      connectionName={activeConn?.name}
                      hasOpenTransaction={activeTab.hasOpenTransaction}
                      totalGrids={secondaryResultEntry.result!.resultSets.length}
                      splitColumnMode={canRenderSideBySide}
                      resultsMaximized={resultsMaximized}
                      isUserResized={isUserResized}
                      rowLimit={activeTab.rowLimit}
                      isRunning={activeTab.isRunning || secondaryResultEntry.isRunning}
                      onChangeRowLimit={(nextLimit) => {
                        void reRunResultTab(activeTab.id, secondaryResultEntry.id, nextLimit);
                      }}
                      onLoadMore={makeLoadMoreHandler(secondaryResultEntry.id, rs)}
                      onDismiss={() => dismissTabResultSet(activeTab.id, rs.index)}
                      t={t}
                    />
                  ))
                )}
              </div>
            </div>
          ) : canRenderSideBySide && result.resultSets.length === 2 ? (
            <div className="dbvolt-rows-enter flex h-full flex-row overflow-hidden">
              <div
                className="flex min-w-0 flex-col overflow-hidden"
                style={{ width: `${Math.round(resultSplitRatio * 100)}%` }}
              >
                <SmartResultGrid
                  key={`${activeResultEntry?.id ?? 'default'}-${result.resultSets[0].index}`}
                  tabId={activeTab.id}
                  resultTabId={activeResultEntry?.id ?? null}
                  resultSet={result.resultSets[0]}
                  fallbackSql={activeTab.sql}
                  connectionId={activeTab.connectionId}
                  database={activeTab.database}
                  dialect={activeDialect}
                  environment={activeConn?.environment}
                  connectionName={activeConn?.name}
                  hasOpenTransaction={activeTab.hasOpenTransaction}
                  totalGrids={result.resultSets.length}
                  splitColumnMode
                  resultsMaximized={resultsMaximized}
                  isUserResized={isUserResized}
                  rowLimit={activeTab.rowLimit}
                  isRunning={activeTab.isRunning}
                  onChangeRowLimit={(nextLimit) => {
                    void reRunResultTab(activeTab.id, activeResultEntry?.id ?? null, nextLimit);
                  }}
                  onLoadMore={makeLoadMoreHandler(activeResultEntry?.id, result.resultSets[0])}
                  onDismiss={() => dismissTabResultSet(activeTab.id, result.resultSets[0].index)}
                  t={t}
                />
              </div>

              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize Side-by-Side Result Sets"
                onMouseDown={startResultSplitResize}
                onDoubleClick={() => setResultSplitRatio(0.5)}
                className="relative z-10 -mx-0.5 w-1 shrink-0 cursor-col-resize transition-colors hover:bg-[var(--accent)]"
                style={{ backgroundColor: 'var(--border-hairline)' }}
              />

              <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
                <SmartResultGrid
                  key={`${activeResultEntry?.id ?? 'default'}-${result.resultSets[1].index}`}
                  tabId={activeTab.id}
                  resultTabId={activeResultEntry?.id ?? null}
                  resultSet={result.resultSets[1]}
                  fallbackSql={activeTab.sql}
                  connectionId={activeTab.connectionId}
                  database={activeTab.database}
                  dialect={activeDialect}
                  environment={activeConn?.environment}
                  connectionName={activeConn?.name}
                  hasOpenTransaction={activeTab.hasOpenTransaction}
                  totalGrids={result.resultSets.length}
                  splitColumnMode
                  resultsMaximized={resultsMaximized}
                  isUserResized={isUserResized}
                  rowLimit={activeTab.rowLimit}
                  isRunning={activeTab.isRunning}
                  onChangeRowLimit={(nextLimit) => {
                    void reRunResultTab(activeTab.id, activeResultEntry?.id ?? null, nextLimit);
                  }}
                  onLoadMore={makeLoadMoreHandler(activeResultEntry?.id, result.resultSets[1])}
                  onDismiss={() => dismissTabResultSet(activeTab.id, result.resultSets[1].index)}
                  t={t}
                />
              </div>
            </div>
          ) : (
            <div
              className={
                canRenderSideBySide && result.resultSets.length > 2
                  ? 'dbvolt-rows-enter grid grid-cols-2 gap-px'
                  : 'dbvolt-rows-enter flex h-full flex-col'
              }
              style={
                canRenderSideBySide && result.resultSets.length > 2
                  ? { backgroundColor: 'var(--border-hairline)' }
                  : undefined
              }
            >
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
                  splitColumnMode={canRenderSideBySide && result.resultSets.length > 2}
                  resultsMaximized={resultsMaximized}
                  isUserResized={isUserResized}
                  rowLimit={activeTab.rowLimit}
                  isRunning={activeTab.isRunning}
                  onChangeRowLimit={(nextLimit) => {
                    void reRunResultTab(activeTab.id, activeResultEntry?.id ?? null, nextLimit);
                  }}
                  onLoadMore={makeLoadMoreHandler(activeResultEntry?.id, rs)}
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
