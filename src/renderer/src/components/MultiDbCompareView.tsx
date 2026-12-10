import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  Database,
  FileCode2,
  KeyRound,
  Layers,
} from 'lucide-react';
import { formatResultSetSqlInsert } from '../../../shared/export-formatters';
import {
  buildDiffExportResultSet,
  buildMissingRowsResultSet,
  compareMultiDbResults,
  type MultiDbTargetOutcome,
  type RowDiffStatus,
} from '../../../shared/result-diff';
import type { CellValue } from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import { ResultExportMenu } from './ResultExportMenu';

type DiffFilterMode = 'diffs' | 'all' | RowDiffStatus;

function renderCellVal(val: CellValue | undefined): React.ReactNode {
  if (val === null || val === undefined) {
    return (
      <span className="text-[11px] italic opacity-55" style={{ color: 'var(--text-muted)' }}>
        null
      </span>
    );
  }
  return <span>{String(val)}</span>;
}

export interface MultiDbCompareViewProps {
  outcomes: MultiDbTargetOutcome[];
  t: TranslationDictionary;
}

export function MultiDbCompareView({
  outcomes,
  t,
}: MultiDbCompareViewProps): React.JSX.Element {
  const fontScale = useWorkspaceStore((s) => s.fontScale);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const inspectGridRow = useWorkspaceStore((s) => s.inspectGridRow);

  const [leftIdx, setLeftIdx] = useState(0);
  const [rightIdx, setRightIdx] = useState(() => (outcomes.length > 1 ? 1 : 0));
  const [explicitKeyCol, setExplicitKeyCol] = useState<string>('__auto__');
  const [filterMode, setFilterMode] = useState<DiffFilterMode>('diffs');
  const [selectedRowIdx, setSelectedRowIdx] = useState<number | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLeftIdx(0);
    setRightIdx(outcomes.length > 1 ? 1 : 0);
    setExplicitKeyCol('__auto__');
    setSelectedRowIdx(null);
  }, [outcomes]);

  const safeLeft = outcomes[leftIdx] ?? outcomes[0];
  const safeRight = outcomes[rightIdx] ?? outcomes[1] ?? outcomes[0];

  const report = useMemo(() => {
    if (!safeLeft || !safeRight) return null;
    const keys = explicitKeyCol !== '__auto__' ? [explicitKeyCol] : undefined;
    return compareMultiDbResults(safeLeft, safeRight, keys);
  }, [explicitKeyCol, safeLeft, safeRight]);

  const totalDiffCount = report
    ? report.counts.modified + report.counts.onlyLeft + report.counts.onlyRight
    : 0;

  // When both DBs are 100% identical, auto-show All Rows so the grid isn't blank
  useEffect(() => {
    if (!report) return;
    if (totalDiffCount === 0 && report.counts.total > 0 && filterMode === 'diffs') {
      setFilterMode('all');
    } else if (totalDiffCount > 0 && filterMode === 'all' && selectedRowIdx === null) {
      setFilterMode('diffs');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report?.left.targetKey, report?.right.targetKey, totalDiffCount]);

  const filteredRows = useMemo(() => {
    if (!report) return [];
    if (filterMode === 'all') return report.rows;
    if (filterMode === 'diffs') return report.rows.filter((r) => r.status !== 'identical');
    return report.rows.filter((r) => r.status === filterMode);
  }, [filterMode, report]);

  const exportableDiffSet = useMemo(() => {
    if (!report) {
      return { index: 0, columns: [], rows: [], truncated: false, elapsedMs: 0 };
    }
    return buildDiffExportResultSet(report, filterMode);
  }, [filterMode, report]);

  const rowHeight =
    fontScale === 'xlarge' ? 38 : fontScale === 'large' ? 35 : fontScale === 'compact' ? 29 : 32;

  const rowVirtualizer = useVirtualizer({
    count: filteredRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 15,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowHeight, rowVirtualizer]);

  if (!report || outcomes.length === 0) {
    return <div className="p-4 text-xs" style={{ color: 'var(--text-muted)' }} />;
  }

  const handleSwapSides = (): void => {
    setLeftIdx(rightIdx);
    setRightIdx(leftIdx);
    setSelectedRowIdx(null);
  };

  const handleOpenSyncInsertTab = (side: 'only_left' | 'only_right'): void => {
    const missingSet = buildMissingRowsResultSet(report, side);
    const dest = side === 'only_left' ? report.right : report.left;
    const src = side === 'only_left' ? report.left : report.right;
    const inferredTable = missingSet.sourceTable
      ? `${missingSet.sourceTable.schema}.${missingSet.sourceTable.table}`
      : 'target_table';
    const sqlBody = formatResultSetSqlInsert(missingSet, {
      dialect: dest.dialect,
      tableName: inferredTable,
    });
    const headerComment = `-- Sync ${missingSet.rows.length} missing rows from [${src.label}] -> [${dest.label}]\n`;
    openNewTab({
      title: `sync_${dest.database}.sql`,
      connectionId: dest.connectionId,
      database: dest.database,
      sql: `${headerComment}${sqlBody}\n`,
    });
  };

  const schemaOnlyLeftSet = new Set(
    report.schemaDiffs.filter((d) => d.kind === 'only_left').map((d) => d.column.toLowerCase())
  );
  const schemaOnlyRightSet = new Set(
    report.schemaDiffs.filter((d) => d.kind === 'only_right').map((d) => d.column.toLowerCase())
  );

  const totalMinWidth = Math.max(report.unifiedColumns.length * 196 + 156, 560);

  const filterPills: Array<{
    id: DiffFilterMode;
    label: string;
    count: number;
    tint?: string;
  }> = [
    {
      id: 'diffs',
      label: t.compareFilterAllDiffs,
      count: totalDiffCount,
      tint: totalDiffCount > 0 ? '#fbbf24' : undefined,
    },
    {
      id: 'modified',
      label: t.compareFilterModified,
      count: report.counts.modified,
      tint: '#fbbf24',
    },
    {
      id: 'only_left',
      label: `${t.compareFilterOnlyLeft} (${report.left.database})`,
      count: report.counts.onlyLeft,
      tint: '#8ce2c4',
    },
    {
      id: 'only_right',
      label: `${t.compareFilterOnlyRight} (${report.right.database})`,
      count: report.counts.onlyRight,
      tint: '#86c7ed',
    },
    {
      id: 'identical',
      label: t.compareFilterIdentical,
      count: report.counts.identical,
    },
    {
      id: 'all',
      label: t.compareFilterAllRows,
      count: report.counts.total,
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* 1. Target Summary Strip */}
      <div
        className="flex flex-wrap items-center gap-1.5 border-b px-3 py-1.5"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        {outcomes.map((out, idx) => {
          const isA = idx === leftIdx;
          const isB = idx === rightIdx;
          return (
            <div
              key={out.targetKey}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px]"
              style={{
                backgroundColor: isA || isB ? 'var(--bg-elevated)' : 'var(--bg-control)',
                border: `1px solid ${
                  out.error
                    ? 'rgba(226, 108, 132, 0.38)'
                    : isA || isB
                      ? 'var(--btn-primary-border)'
                      : 'var(--border-hairline)'
                }`,
              }}
            >
              {(isA || isB) && (
                <span
                  className="rounded px-1 py-0.2 font-mono-tabular text-[9.5px] font-bold"
                  style={{
                    backgroundColor: isA
                      ? 'rgba(74, 194, 155, 0.17)'
                      : 'rgba(104, 171, 216, 0.18)',
                    color: isA ? '#8ce2c4' : '#86c7ed',
                  }}
                >
                  {isA ? 'A' : 'B'}
                </span>
              )}
              <Database className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {out.label}
              </span>
              {out.environment === 'production' && (
                <span
                  className="rounded px-1 py-0.2 font-mono-tabular text-[9px] font-bold"
                  style={{
                    backgroundColor: 'rgba(226, 108, 132, 0.16)',
                    color: '#f4b8c4',
                  }}
                >
                  PROD
                </span>
              )}
              {out.error ? (
                <span
                  className="flex items-center gap-1 font-mono-tabular"
                  style={{ color: 'var(--status-err)' }}
                  title={out.error}
                >
                  <AlertCircle className="h-3 w-3" />
                  <span className="max-w-44 truncate">{out.error}</span>
                </span>
              ) : (
                <span className="font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                  {(out.resultSet?.rows.length ?? 0).toLocaleString()} {t.rowsUnit} · {out.elapsedMs} ms
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* 2. Pair Controls, Key Column Selector, Filter Pills & Export/Sync Actions */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          backgroundColor: 'var(--bg-app)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {outcomes.length > 2 && (
            <div className="mr-1 flex items-center gap-1 text-[11px]">
              <span style={{ color: 'var(--text-muted)' }}>A:</span>
              <select
                aria-label={t.compareBaselineLabel}
                value={leftIdx}
                onChange={(e) => setLeftIdx(Number(e.target.value))}
                className="rounded-md px-1.5 py-0.5 font-mono-tabular text-[11px] focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                {outcomes.map((o, i) => (
                  <option key={o.targetKey} value={i}>
                    {o.label}
                  </option>
                ))}
              </select>
              <span style={{ color: 'var(--text-muted)' }}>vs B:</span>
              <select
                aria-label={t.compareTargetLabel}
                value={rightIdx}
                onChange={(e) => setRightIdx(Number(e.target.value))}
                className="rounded-md px-1.5 py-0.5 font-mono-tabular text-[11px] focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                {outcomes.map((o, i) => (
                  <option key={o.targetKey} value={i}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={handleSwapSides}
            title={t.compareSwapBtn}
            className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ArrowLeftRight className="h-3 w-3" />
            <span>{t.compareSwapBtn}</span>
          </button>

          {/* Match Key Picker */}
          {report.commonColumnNames.length > 0 && (
            <div
              className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <KeyRound className="h-3 w-3" style={{ color: 'var(--accent-text)' }} />
              <span style={{ color: 'var(--text-muted)' }}>{t.compareKeyColLabel}:</span>
              <select
                aria-label={t.compareKeyColLabel}
                value={explicitKeyCol}
                onChange={(e) => setExplicitKeyCol(e.target.value)}
                className="bg-transparent font-mono-tabular text-[11px] focus:outline-none"
                style={{ color: 'var(--text-primary)' }}
              >
                <option
                  value="__auto__"
                  style={{ backgroundColor: 'var(--bg-popover)', color: 'var(--text-primary)' }}
                >
                  {t.compareKeyAuto} ({report.keyColumns.slice(0, 2).join(', ')}
                  {report.keyColumns.length > 2 ? '…' : ''})
                </option>
                {report.commonColumnNames.map((col) => (
                  <option
                    key={col}
                    value={col}
                    style={{ backgroundColor: 'var(--bg-popover)', color: 'var(--text-primary)' }}
                  >
                    {col}
                  </option>
                ))}
              </select>
            </div>
          )}

          <span
            className="mx-0.5 h-3.5 w-px"
            style={{ backgroundColor: 'var(--border-hairline)' }}
          />

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-1">
            {filterPills.map((pill) => {
              const active = filterMode === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setFilterMode(pill.id)}
                  className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--btn-primary-bg)' : 'var(--bg-control)',
                    border: `1px solid ${
                      active ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
                    }`,
                    color: active ? 'var(--btn-primary-fg)' : 'var(--text-secondary)',
                  }}
                >
                  <span>{pill.label}</span>
                  <span
                    className="font-mono-tabular text-[10.5px]"
                    style={{ color: pill.tint && pill.count > 0 ? pill.tint : 'var(--text-muted)' }}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: 1-Click SQL INSERT Sync & 5-Format Diff Export */}
        <div className="flex flex-wrap items-center gap-1.5">
          {report.counts.onlyLeft > 0 && (
            <button
              type="button"
              onClick={() => handleOpenSyncInsertTab('only_left')}
              className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'rgba(48, 158, 124, 0.14)',
                border: '1px solid rgba(74, 194, 155, 0.3)',
                color: 'var(--btn-run-fg)',
              }}
              title={`${t.compareSyncInsertAToB} (${report.counts.onlyLeft})`}
            >
              <FileCode2 className="h-3 w-3" />
              <span>
                {t.compareSyncInsertAToB} ({report.counts.onlyLeft})
              </span>
            </button>
          )}

          {report.counts.onlyRight > 0 && (
            <button
              type="button"
              onClick={() => handleOpenSyncInsertTab('only_right')}
              className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--accent-text)',
              }}
              title={`${t.compareSyncInsertBToA} (${report.counts.onlyRight})`}
            >
              <FileCode2 className="h-3 w-3" />
              <span>
                {t.compareSyncInsertBToA} ({report.counts.onlyRight})
              </span>
            </button>
          )}

          <ResultExportMenu
            resultSet={exportableDiffSet}
            baseFilename={`compare_${report.left.database}_vs_${report.right.database}`}
            sheetName="Comparison"
            hideSqlInsert
            t={t}
          />
        </div>
      </div>

      {/* 3. Schema Differences Banner (when Trial vs Live have mismatched columns/types) */}
      {report.schemaDiffs.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-2 border-b px-3 py-1.5 text-[11px]"
          style={{
            backgroundColor: 'rgba(251, 191, 36, 0.08)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <span className="flex items-center gap-1 font-semibold" style={{ color: 'var(--status-warn)' }}>
            <Layers className="h-3.5 w-3.5" />
            {t.compareSchemaMismatchTitle} ({report.schemaDiffs.length}):
          </span>
          {report.schemaDiffs.map((sd) => (
            <span
              key={`${sd.kind}:${sd.column}`}
              className="rounded-md px-2 py-0.5 font-mono-tabular text-[10.5px]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <strong>{sd.column}</strong>{' '}
              <span style={{ color: 'var(--text-muted)' }}>
                {sd.kind === 'only_left'
                  ? `(${t.compareColOnlyIn} A: ${sd.leftType})`
                  : sd.kind === 'only_right'
                    ? `(${t.compareColOnlyIn} B: ${sd.rightType})`
                    : `(${t.compareColTypeMismatch}: ${sd.leftType} ≠ ${sd.rightType})`}
              </span>
            </span>
          ))}
        </div>
      )}

      {/* 4. Virtualized Comparison Grid */}
      {totalDiffCount === 0 && report.schemaDiffs.length === 0 && report.counts.total === 0 ? (
        <div className="flex flex-1 items-center justify-center gap-2 p-6 text-xs">
          <CheckCircle2 className="h-4 w-4" style={{ color: 'var(--status-ok)' }} />
          <span style={{ color: 'var(--text-secondary)' }}>{t.compareNoDiffsFound}</span>
        </div>
      ) : (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto font-mono-tabular">
          {totalDiffCount === 0 && report.schemaDiffs.length === 0 && (
            <div
              className="flex items-center gap-1.5 border-b px-3 py-1.5 font-sans text-xs"
              style={{
                backgroundColor: 'rgba(48, 158, 124, 0.1)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--btn-run-fg)',
              }}
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t.compareNoDiffsFound}</span>
            </div>
          )}

          <div style={{ minWidth: `${totalMinWidth}px` }}>
            {/* Sticky Header */}
            <div
              className="sticky top-0 z-10 flex border-b text-xs"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <div
                className="w-12 shrink-0 border-r px-2 py-1.5 text-right text-[11px]"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                #
              </div>
              <div
                className="w-26 shrink-0 border-r px-2.5 py-1.5 text-left font-sans text-[11px] font-semibold"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t.compareStatusHeader}
              </div>
              {report.unifiedColumns.map((col) => {
                const lower = col.name.toLowerCase();
                const onlyA = schemaOnlyLeftSet.has(lower);
                const onlyB = schemaOnlyRightSet.has(lower);
                const isKey = report.keyColumns.some((k) => k.toLowerCase() === lower);
                return (
                  <div
                    key={col.name}
                    className="flex w-48 shrink-0 items-center justify-between gap-1 border-r px-2.5 py-1.5 text-left"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <span
                      className="flex items-center gap-1 truncate font-semibold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {isKey && (
                        <KeyRound
                          className="h-2.5 w-2.5 shrink-0"
                          style={{ color: 'var(--accent-text)' }}
                        />
                      )}
                      <span className="truncate">{col.name}</span>
                    </span>
                    {onlyA || onlyB ? (
                      <span
                        className="shrink-0 rounded px-1 text-[9.5px] font-bold"
                        style={{
                          backgroundColor: onlyA
                            ? 'rgba(74, 194, 155, 0.16)'
                            : 'rgba(104, 171, 216, 0.16)',
                          color: onlyA ? '#8ce2c4' : '#86c7ed',
                        }}
                      >
                        {onlyA ? 'A' : 'B'}
                      </span>
                    ) : (
                      <span
                        className="shrink-0 text-[10px] lowercase"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {col.dataType}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {filteredRows.length === 0 ? (
              <div className="px-4 py-5 font-sans text-xs" style={{ color: 'var(--text-muted)' }}>
                {t.compareNoDiffsFound}
              </div>
            ) : (
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  position: 'relative',
                }}
              >
                {rowVirtualizer.getVirtualItems().map((vRow) => {
                  const entry = filteredRows[vRow.index];
                  const isSelected = selectedRowIdx === vRow.index;
                  const changedLower = new Set(
                    entry.changedColumns.map((c) => c.toLowerCase())
                  );

                  const rowBg = isSelected
                    ? 'var(--accent-soft)'
                    : entry.status === 'modified'
                      ? 'rgba(251, 191, 36, 0.055)'
                      : entry.status === 'only_left'
                        ? 'rgba(74, 194, 155, 0.055)'
                        : entry.status === 'only_right'
                          ? 'rgba(104, 171, 216, 0.06)'
                          : undefined;

                  const badgeInfo =
                    entry.status === 'modified'
                      ? {
                          label: t.compareStatusModified,
                          bg: 'rgba(251, 191, 36, 0.16)',
                          fg: 'var(--status-warn)',
                        }
                      : entry.status === 'only_left'
                        ? {
                            label: t.compareStatusOnlyA,
                            bg: 'rgba(74, 194, 155, 0.17)',
                            fg: 'var(--btn-run-fg)',
                          }
                        : entry.status === 'only_right'
                          ? {
                              label: t.compareStatusOnlyB,
                              bg: 'rgba(104, 171, 216, 0.18)',
                              fg: 'var(--accent-text)',
                            }
                          : {
                              label: t.compareStatusIdentical,
                              bg: 'var(--bg-control)',
                              fg: 'var(--text-muted)',
                            };

                  return (
                    <div
                      key={`${entry.status}-${vRow.index}`}
                      role="row"
                      tabIndex={0}
                      onClick={() => {
                        setSelectedRowIdx(vRow.index);
                        const flatRow = exportableDiffSet.rows[vRow.index];
                        if (flatRow) {
                          inspectGridRow({
                            columns: exportableDiffSet.columns,
                            row: flatRow,
                            rowIndex: vRow.index + 1,
                            tableLabel: `${report.left.database} ↔ ${report.right.database}`,
                          });
                        }
                      }}
                      className="flex cursor-pointer items-center border-b text-xs transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${vRow.size}px`,
                        transform: `translateY(${vRow.start}px)`,
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: rowBg,
                      }}
                    >
                      <div
                        className="w-12 shrink-0 border-r px-2 text-right text-[11px]"
                        style={{
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {vRow.index + 1}
                      </div>

                      <div
                        className="w-26 shrink-0 border-r px-2.5"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        <span
                          className="inline-block rounded px-1.5 py-0.2 font-sans text-[10px] font-bold"
                          style={{
                            backgroundColor: badgeInfo.bg,
                            color: badgeInfo.fg,
                          }}
                        >
                          {badgeInfo.label}
                        </span>
                      </div>

                      {report.unifiedColumns.map((col) => {
                        const lower = col.name.toLowerCase();
                        const lKey =
                          Object.keys(entry.leftValuesByCol).find(
                            (k) => k.toLowerCase() === lower
                          ) ?? col.name;
                        const rKey =
                          Object.keys(entry.rightValuesByCol).find(
                            (k) => k.toLowerCase() === lower
                          ) ?? col.name;
                        const lv = entry.leftValuesByCol[lKey];
                        const rv = entry.rightValuesByCol[rKey];
                        const isChangedCell =
                          entry.status === 'modified' && changedLower.has(lower);

                        return (
                          <div
                            key={col.name}
                            className="w-48 shrink-0 truncate border-r px-2.5"
                            style={{
                              borderColor: 'var(--border-hairline)',
                              backgroundColor: isChangedCell
                                ? 'rgba(251, 191, 36, 0.13)'
                                : undefined,
                            }}
                            title={
                              isChangedCell
                                ? `A (${report.left.database}): ${lv ?? 'NULL'}\nB (${report.right.database}): ${rv ?? 'NULL'}`
                                : undefined
                            }
                          >
                            {isChangedCell ? (
                              <div className="flex items-center gap-1 truncate">
                                <span
                                  className="truncate line-through opacity-75"
                                  style={{ color: 'var(--status-warn)' }}
                                >
                                  {renderCellVal(lv)}
                                </span>
                                <span style={{ color: 'var(--text-muted)' }}>→</span>
                                <span
                                  className="truncate font-semibold"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  {renderCellVal(rv)}
                                </span>
                              </div>
                            ) : entry.status === 'only_left' ? (
                              <div className="truncate">{renderCellVal(lv)}</div>
                            ) : entry.status === 'only_right' ? (
                              <div className="truncate">{renderCellVal(rv)}</div>
                            ) : (
                              <div className="truncate">{renderCellVal(lv ?? rv)}</div>
                            )}
                          </div>
                        );
                      })}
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
