import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  TerminalSquare,
  X,
} from 'lucide-react';
import {
  formatResultSetCsv,
  formatResultSetJson,
} from '../../../shared/export-formatters';
import type { BatchResultSet, CellValue } from '../../../shared/types';
import { getTranslations, type TranslationDictionary } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import { FullGridSkeleton, LoadingProgressBar } from './TableSkeleton';

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

interface SingleStackedGridProps {
  resultSet: BatchResultSet;
  connectionId: string | null;
  database: string | null;
  totalGrids: number;
  onDismiss: () => void;
  t: TranslationDictionary;
}

const columnHelper = createColumnHelper<CellValue[]>();

function SingleStackedGrid({
  resultSet,
  connectionId,
  database,
  totalGrids,
  onDismiss,
  t,
}: SingleStackedGridProps): React.JSX.Element {
  const inspectGridRow = useWorkspaceStore((s) => s.inspectGridRow);
  const openForeignKeyPeek = useWorkspaceStore((s) => s.openForeignKeyPeek);
  const fontScale = useWorkspaceStore((s) => s.fontScale);

  const [collapsed, setCollapsed] = useState(false);
  const [selectedRowIdx, setSelectedRowIdx] = useState<number | null>(null);
  const [copiedKind, setCopiedKind] = useState<'csv' | 'json' | null>(null);

  const scrollParentRef = useRef<HTMLDivElement | null>(null);

  const columns = useMemo(
    () =>
      resultSet.columns.map((colMeta, colIdx) =>
        columnHelper.accessor((row) => row[colIdx] ?? null, {
          id: `col_${colIdx}`,
          header: () => (
            <div className="flex items-center justify-between gap-1.5 truncate">
              <span className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
                {colMeta.name}
              </span>
              <span
                className="shrink-0 text-[10px] font-normal lowercase"
                style={{ color: 'var(--text-muted)' }}
              >
                {colMeta.dataType}
              </span>
            </div>
          ),
          cell: (info) => {
            const val = info.getValue();
            if (val === null) {
              return (
                <span
                  className="text-[11px] italic opacity-60"
                  style={{ color: 'var(--text-muted)' }}
                >
                  null
                </span>
              );
            }
            const text = String(val);
            const effectiveDb = database || resultSet.sourceTable?.schema || '';
            if (colMeta.foreignKey && connectionId && effectiveDb) {
              const fk = colMeta.foreignKey;
              return (
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate">{text}</span>
                  <button
                    type="button"
                    aria-label={`Jump to ${fk.referencedTable}.${fk.referencedColumn} = ${text}`}
                    title={`${fk.referencedSchema}.${fk.referencedTable} (${fk.referencedColumn})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      void openForeignKeyPeek({
                        connectionId,
                        database: effectiveDb,
                        fk,
                        value: val,
                        anchor: { x: rect.left, y: rect.bottom + 6 },
                      });
                    }}
                    className="shrink-0 rounded-md p-0.5 transition-colors hover:bg-[var(--bg-active)]"
                    style={{ color: 'var(--fk-link)' }}
                  >
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              );
            }
            return <span className="block truncate">{text}</span>;
          },
        })
      ),
    [resultSet.columns, resultSet.sourceTable?.schema, connectionId, database, openForeignKeyPeek]
  );

  const table = useReactTable({
    data: resultSet.rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const tableRows = table.getRowModel().rows;

  const rowHeight =
    fontScale === 'xlarge' ? 38 : fontScale === 'large' ? 35 : fontScale === 'compact' ? 29 : 32;

  const rowVirtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => rowHeight,
    overscan: 15,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowHeight, rowVirtualizer]);

  const handleCopy = async (kind: 'csv' | 'json'): Promise<void> => {
    const content =
      kind === 'csv' ? formatResultSetCsv(resultSet) : formatResultSetJson(resultSet);
    await navigator.clipboard.writeText(content);
    setCopiedKind(kind);
    setTimeout(() => setCopiedKind(null), 1500);
  };

  const labelTable = resultSet.sourceTable
    ? `${resultSet.sourceTable.schema}.${resultSet.sourceTable.table}`
    : `${t.resultsTab} #${resultSet.index + 1}`;

  const gridMaxHeight = totalGrids > 1 ? '280px' : '100%';
  const totalMinWidth = Math.max(resultSet.columns.length * 176 + 56, 480);

  return (
    <div
      className="flex flex-col border-b"
      style={{
        borderColor: 'var(--border-hairline)',
        flex: totalGrids === 1 && !collapsed ? '1 1 0%' : '0 0 auto',
        minHeight: totalGrids === 1 && !collapsed ? 0 : undefined,
      }}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="flex items-center gap-1.5 text-xs font-medium"
        >
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          )}
          <span className="font-semibold">{labelTable}</span>
          <span
            className="font-mono-tabular text-[11.5px]"
            style={{ color: 'var(--text-muted)' }}
          >
            {resultSet.rows.length.toLocaleString()} {t.rowsUnit} · {resultSet.elapsedMs} ms
          </span>
          {resultSet.truncated && (
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: 'rgba(251, 191, 36, 0.14)',
                color: 'var(--status-warn)',
              }}
            >
              {t.cappedAtLimit}
            </span>
          )}
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleCopy('csv')}
            className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {copiedKind === 'csv' ? (
              <Check className="h-3 w-3" style={{ color: 'var(--status-ok)' }} />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            CSV
          </button>
          <button
            type="button"
            onClick={() => void handleCopy('json')}
            className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {copiedKind === 'json' ? (
              <Check className="h-3 w-3" style={{ color: 'var(--status-ok)' }} />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            JSON
          </button>
          <button
            type="button"
            onClick={() =>
              triggerDownload(
                `result-${resultSet.index + 1}.csv`,
                formatResultSetCsv(resultSet),
                'text/csv;charset=utf-8'
              )
            }
            aria-label={`Export ${labelTable} as CSV`}
            className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Download className="h-3 w-3" />
            .csv
          </button>
          <button
            type="button"
            onClick={() =>
              triggerDownload(
                `result-${resultSet.index + 1}.json`,
                formatResultSetJson(resultSet),
                'application/json;charset=utf-8'
              )
            }
            aria-label={`Export ${labelTable} as JSON`}
            className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Download className="h-3 w-3" />
            .json
          </button>

          {totalGrids > 1 && (
            <button
              type="button"
              onClick={onDismiss}
              title={t.dismissResultSetTooltip}
              aria-label={t.dismissResultSetTooltip}
              className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div
          ref={scrollParentRef}
          className="overflow-auto font-mono-tabular"
          style={{
            maxHeight: gridMaxHeight,
            flex: totalGrids === 1 ? '1 1 0%' : undefined,
          }}
        >
          <div style={{ minWidth: `${totalMinWidth}px` }}>
            <div
              className="sticky top-0 z-10 flex border-b text-xs"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <div
                className="w-14 shrink-0 border-r px-2.5 py-1.5 text-right text-[11px]"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                #
              </div>
              {table.getHeaderGroups()[0]?.headers.map((header) => (
                <div
                  key={header.id}
                  className="w-44 shrink-0 border-r px-2.5 py-1.5 text-left"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  {flexRender(header.column.columnDef.header, header.getContext())}
                </div>
              ))}
            </div>

            {tableRows.length === 0 ? (
              <div className="px-4 py-5 text-xs" style={{ color: 'var(--text-muted)' }}>
                {t.zeroRowsReturned}
              </div>
            ) : (
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  position: 'relative',
                }}
              >
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const row = tableRows[virtualRow.index];
                  const isSelected = selectedRowIdx === virtualRow.index;
                  return (
                    <div
                      key={row.id}
                      role="row"
                      tabIndex={0}
                      onClick={() => {
                        setSelectedRowIdx(virtualRow.index);
                        inspectGridRow({
                          columns: resultSet.columns,
                          row: resultSet.rows[virtualRow.index],
                          rowIndex: virtualRow.index + 1,
                          tableLabel: labelTable,
                        });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedRowIdx(virtualRow.index);
                          inspectGridRow({
                            columns: resultSet.columns,
                            row: resultSet.rows[virtualRow.index],
                            rowIndex: virtualRow.index + 1,
                            tableLabel: labelTable,
                          });
                        }
                      }}
                      className="flex cursor-pointer items-center border-b text-xs transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: isSelected ? 'var(--accent-soft)' : undefined,
                      }}
                    >
                      <div
                        className="w-14 shrink-0 border-r px-2.5 text-right text-[11px]"
                        style={{
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {virtualRow.index + 1}
                      </div>
                      {row.getVisibleCells().map((cell) => (
                        <div
                          key={cell.id}
                          className="w-44 shrink-0 border-r px-2.5"
                          style={{ borderColor: 'var(--border-hairline)' }}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function StackedResultsPane(): React.JSX.Element {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const language = useWorkspaceStore((s) => s.language);

  const setTabSubView = useWorkspaceStore((s) => s.setTabSubView);
  const setTabResultsHidden = useWorkspaceStore((s) => s.setTabResultsHidden);
  const dismissTabResultSet = useWorkspaceStore((s) => s.dismissTabResultSet);
  const jumpEditorToLine = useWorkspaceStore((s) => s.jumpEditorToLine);
  const toggleInspectorDrawer = useWorkspaceStore((s) => s.toggleInspectorDrawer);

  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;

  if (!activeTab) {
    return <div className="flex-1" />;
  }

  const result = activeTab.result;
  const errorCount = result?.messages.filter((m) => m.level === 'error').length ?? 0;

  return (
    <section
      className="flex h-full flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)' }}
      aria-label="Query Results and Messages"
    >
      <div
        className="flex items-center justify-between border-b px-3 py-1.5"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        {/* Soft segmented pill switcher */}
        <div
          className="flex items-center gap-1 rounded-lg p-0.5"
          style={{ backgroundColor: 'var(--bg-control)' }}
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab.activeSubView === 'results'}
            onClick={() => setTabSubView(activeTab.id, 'results')}
            className="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
            style={{
              backgroundColor:
                activeTab.activeSubView === 'results' ? 'var(--bg-popover)' : 'transparent',
              color:
                activeTab.activeSubView === 'results'
                  ? 'var(--text-primary)'
                  : 'var(--text-muted)',
            }}
          >
            {t.resultsTab} {result ? `(${result.resultSets.length})` : ''}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab.activeSubView === 'messages'}
            onClick={() => setTabSubView(activeTab.id, 'messages')}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
            style={{
              backgroundColor:
                activeTab.activeSubView === 'messages' ? 'var(--bg-popover)' : 'transparent',
              color:
                errorCount > 0
                  ? 'var(--status-err)'
                  : activeTab.activeSubView === 'messages'
                    ? 'var(--text-primary)'
                    : 'var(--text-muted)',
            }}
          >
            {t.messagesTab} {result ? `(${result.messages.length})` : ''}
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono-tabular">
          {result && (
            <span style={{ color: 'var(--text-muted)' }}>
              {result.totalElapsedMs} ms · {result.totalAffectedRows} {t.affectedLabel}
            </span>
          )}
          <button
            type="button"
            onClick={toggleInspectorDrawer}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-sans text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: inspectorOpen ? 'var(--accent-soft)' : undefined,
              color: inspectorOpen ? 'var(--accent-text)' : 'var(--text-secondary)',
            }}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>{inspectorOpen ? t.hideInspectorBtn : t.recordInspectorBtn}</span>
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

      <LoadingProgressBar visible={Boolean(activeTab.isRunning)} />

      <div className="min-h-0 flex-1 overflow-y-auto">
        {activeTab.isRunning ? (
          <FullGridSkeleton
            columnCount={
              result?.resultSets?.[0]?.columns.length
                ? Math.min(8, Math.max(3, result.resultSets[0].columns.length))
                : 5
            }
            rowCount={8}
          />
        ) : !result ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs">
            <TerminalSquare className="h-6 w-6 opacity-40" style={{ color: 'var(--text-muted)' }} />
            <span style={{ color: 'var(--text-muted)' }}>{t.emptyResultsPrompt}</span>
          </div>
        ) : activeTab.activeSubView === 'results' ? (
          result.resultSets.length === 0 ? (
            <div className="p-5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {t.noTabularResults}
            </div>
          ) : (
            <div className="dbvolt-rows-enter flex h-full flex-col">
              {result.resultSets.map((rs) => (
                <SingleStackedGrid
                  key={`${result.totalElapsedMs}-${rs.index}`}
                  resultSet={rs}
                  connectionId={activeTab.connectionId}
                  database={activeTab.database}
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
