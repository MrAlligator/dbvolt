import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Download,
  Filter,
  Info,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  formatResultSetCsv,
  formatResultSetJson,
} from '../../../shared/export-formatters';
import {
  buildDataMutationStatements,
  quoteIdent,
} from '../../../shared/sql-mutations';
import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  ConnectionProfile,
  UiLanguage,
  UiTheme,
} from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import {
  getWorkspaceStore,
  useWorkspaceStore,
  type ObjectTabTarget,
} from '../store/workspace-store';
import {
  applyObjectMutationsWithFallback,
  countObjectRowsWithFallback,
  fetchObjectDataWithFallback,
} from '../utils/object-data-client';
import {
  buildObjectCacheKey,
  getCachedObjectData,
  invalidateObjectViewCache,
  resolveSeedColumnsFromCatalog,
  setCachedObjectData,
} from '../utils/object-view-cache';
import { SqlPreviewModal } from './SqlPreviewModal';
import {
  DataGridSkeletonHeaderCells,
  DataGridSkeletonRows,
  LoadingProgressBar,
} from './TableSkeleton';

type ValueCategory = 'null' | 'date' | 'number' | 'boolean' | 'string';

function classifyColumnValue(val: CellValue, dataType: string): ValueCategory {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean') return 'boolean';
  const lower = dataType.toLowerCase();
  if (/^(bit|bool|boolean)\b/.test(lower)) return 'boolean';
  if (/(date|time|timestamp|year)/.test(lower)) return 'date';
  if (
    typeof val === 'number' ||
    /^(int|bigint|smallint|tinyint|decimal|numeric|float|double|real|money|smallmoney|serial|bigserial)\b/.test(
      lower
    )
  ) {
    return 'number';
  }
  return 'string';
}

function getValueTextColor(category: ValueCategory, isDark: boolean): string {
  switch (category) {
    case 'null':
      return 'var(--text-muted)';
    case 'date':
      return isDark ? '#c4b5fd' : '#6d28d9';
    case 'number':
      return isDark ? '#93c5fd' : '#0369a1';
    case 'boolean':
      return isDark ? '#67e8f9' : '#0e7490';
    case 'string':
      return isDark ? '#6ee7b7' : '#047857';
  }
}

function parseEditedInputValue(rawText: string, dataType: string): CellValue {
  const lower = dataType.toLowerCase();
  if (/^(bit|bool|boolean)\b/.test(lower)) {
    const t = rawText.trim().toLowerCase();
    if (t === '1' || t === 'true' || t === 'yes') return true;
    if (t === '0' || t === 'false' || t === 'no') return false;
  }
  if (
    /^(int|smallint|tinyint|integer|serial|float|double|real)\b/.test(lower) &&
    rawText.trim() !== ''
  ) {
    const num = Number(rawText.trim());
    if (Number.isFinite(num)) {
      return num;
    }
  }
  return rawText;
}

function triggerBrowserDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface DraftInsertRow {
  tempId: string;
  valuesByCol: Record<string, CellValue | undefined>;
}

export interface ObjectDataGridProps {
  connection: ConnectionProfile;
  target: ObjectTabTarget;
  language: UiLanguage;
  theme: UiTheme;
  hiddenColumns: Set<string>;
  onColumnsLoaded: (cols: ColumnMeta[]) => void;
  onDirtyChange: (dirty: boolean) => void;
}

export function ObjectDataGrid({
  connection,
  target,
  language,
  theme,
  hiddenColumns,
  onColumnsLoaded,
  onDirtyChange,
}: ObjectDataGridProps): React.JSX.Element {
  const t = getTranslations(language);
  const isDark = theme !== 'daylight';
  const inspectGridRow = useWorkspaceStore((s) => s.inspectGridRow);
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const openForeignKeyPeek = useWorkspaceStore((s) => s.openForeignKeyPeek);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);

  const objectCacheKey = buildObjectCacheKey(
    connection.id,
    target.database,
    target.schema,
    target.name
  );
  const initialSnapshotRef = useRef(getCachedObjectData(objectCacheKey));
  const initialCached = initialSnapshotRef.current;

  const [columns, setColumns] = useState<ColumnMeta[]>(() => {
    if (initialCached) return initialCached.columns;
    const s = getWorkspaceStore().getState();
    return resolveSeedColumnsFromCatalog({
      connectionId: connection.id,
      database: target.database,
      schema: target.schema,
      name: target.name,
      columnsByTable: s.columnsByTable,
      schemaBundles: s.schemaBundles,
    });
  });
  const [rows, setRows] = useState<CellValue[][]>(() => initialCached?.rows ?? []);
  const [executedSql, setExecutedSql] = useState(() => initialCached?.executedSql ?? '');
  const [elapsedMs, setElapsedMs] = useState(() => initialCached?.elapsedMs ?? 0);
  const [loading, setLoading] = useState<boolean>(() => !initialCached);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(() => Boolean(initialCached));
  const [dataGeneration, setDataGeneration] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [whereInput, setWhereInput] = useState(() => initialCached?.whereInput ?? '');
  const [appliedWhere, setAppliedWhere] = useState(() => initialCached?.appliedWhere ?? '');
  const [orderByInput, setOrderByInput] = useState(() => initialCached?.orderByInput ?? '');
  const [appliedOrderBy, setAppliedOrderBy] = useState(
    () => initialCached?.appliedOrderBy ?? ''
  );
  const [page, setPage] = useState(() => initialCached?.page ?? 1);
  const [pageSize, setPageSize] = useState<number>(() => initialCached?.pageSize ?? 100);

  const [totalRowCount, setTotalRowCount] = useState<number | null>(
    () => initialCached?.totalRowCount ?? null
  );
  const [countingRows, setCountingRows] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const [selectedRowIdx, setSelectedRowIdx] = useState<number | null>(null);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);

  // Staged row edits on existing rows: rowIdx -> { colName -> newVal }
  const [cellEdits, setCellEdits] = useState<Record<number, Record<string, CellValue>>>({});
  const [deletedRowIndices, setDeletedRowIndices] = useState<Set<number>>(new Set());
  const [insertedRows, setInsertedRows] = useState<DraftInsertRow[]>([]);

  // Active inline editor cell
  const [editingCell, setEditingCell] = useState<{
    kind: 'existing' | 'insert';
    rowKey: number | string;
    colName: string;
    text: string;
  } | null>(null);

  // Virtual Key support for PK-less tables (like DBX's yellow Virtual Key pill)
  const [virtualKeyCols, setVirtualKeyCols] = useState<string[]>(
    () => initialCached?.virtualKeyCols ?? []
  );
  const [virtualKeyOpen, setVirtualKeyOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [previewStatements, setPreviewStatements] = useState<string[] | null>(null);

  const vkMenuRef = useRef<HTMLDivElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent): void => {
      if (vkMenuRef.current && !vkMenuRef.current.contains(e.target as Node)) {
        setVirtualKeyOpen(false);
      }
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, []);

  const formalPkCols = useMemo(
    () => columns.filter((c) => c.isPrimaryKey).map((c) => c.name),
    [columns]
  );
  const effectiveKeyCols = formalPkCols.length > 0 ? formalPkCols : virtualKeyCols;
  const isTable = target.objectKind === 'table';
  const canEditExistingRows = isTable && effectiveKeyCols.length > 0;

  const pendingChangeCount = useMemo(() => {
    const editedRowCount = Object.keys(cellEdits).filter(
      (k) => !deletedRowIndices.has(Number(k)) && Object.keys(cellEdits[Number(k)] ?? {}).length > 0
    ).length;
    return editedRowCount + deletedRowIndices.size + insertedRows.length;
  }, [cellEdits, deletedRowIndices, insertedRows]);

  const isDirty = pendingChangeCount > 0;
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;

  useEffect(() => {
    onDirtyChangeRef.current(isDirty);
  }, [isDirty]);

  const clearStagedEdits = (): void => {
    setCellEdits({});
    setDeletedRowIndices(new Set());
    setInsertedRows([]);
    setEditingCell(null);
  };

  const confirmProceedIfDirty = (): boolean => {
    if (!isDirty) return true;
    return window.confirm(t.objDirtyReloadConfirm);
  };

  const fetchData = async (opts?: {
    nextPage?: number;
    nextPageSize?: number;
    nextWhere?: string;
    nextOrderBy?: string;
    resetTotalCount?: boolean;
  }): Promise<void> => {
    const targetPage = opts?.nextPage ?? page;
    const targetPageSize = opts?.nextPageSize ?? pageSize;
    const targetWhere = opts?.nextWhere !== undefined ? opts.nextWhere : appliedWhere;
    const targetOrder = opts?.nextOrderBy !== undefined ? opts.nextOrderBy : appliedOrderBy;

    setLoading(true);
    setError(null);
    if (opts?.resetTotalCount) {
      setTotalRowCount(null);
    }

    try {
      const res = await fetchObjectDataWithFallback(window.dbvolt, connection.dialect, {
        connectionId: connection.id,
        database: target.database,
        schema: target.schema,
        table: target.name,
        page: targetPage,
        pageSize: targetPageSize,
        whereClause: targetWhere,
        orderByClause: targetOrder,
      });
      setColumns(res.columns);
      setRows(res.rows);
      setExecutedSql(res.sql);
      setElapsedMs(res.elapsedMs);
      setHasLoadedOnce(true);
      setDataGeneration((g) => g + 1);
      setSelectedRowIdx(null);
      setSelectedDraftId(null);
      clearStagedEdits();
      onColumnsLoaded(res.columns);
      setCachedObjectData(objectCacheKey, {
        columns: res.columns,
        rows: res.rows,
        executedSql: res.sql,
        elapsedMs: res.elapsedMs,
        whereInput: opts?.nextWhere !== undefined ? opts.nextWhere : whereInput,
        appliedWhere: targetWhere,
        orderByInput: opts?.nextOrderBy !== undefined ? opts.nextOrderBy : orderByInput,
        appliedOrderBy: targetOrder,
        page: targetPage,
        pageSize: targetPageSize,
        totalRowCount: opts?.resetTotalCount ? null : totalRowCount,
        virtualKeyCols,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setHasLoadedOnce(true);
    } finally {
      setLoading(false);
    }
  };

  // Load on initial mount only when uncached; if cached, restore instantly with zero network flash!
  useEffect(() => {
    const cached = getCachedObjectData(objectCacheKey);
    if (cached) {
      onColumnsLoaded(cached.columns);
      return;
    }
    void fetchData({
      nextPage: 1,
      nextWhere: '',
      nextOrderBy: '',
      resetTotalCount: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [objectCacheKey]);

  const colIndexByName = useMemo(() => {
    const m = new Map<string, number>();
    columns.forEach((c, idx) => m.set(c.name, idx));
    return m;
  }, [columns]);

  const visibleColumns = useMemo(
    () => columns.filter((c) => !hiddenColumns.has(c.name)),
    [columns, hiddenColumns]
  );

  const handleApplyFilterAndOrder = (): void => {
    if (!confirmProceedIfDirty()) return;
    const whereChanged = whereInput.trim() !== appliedWhere.trim();
    setAppliedWhere(whereInput);
    setAppliedOrderBy(orderByInput);
    setPage(1);
    void fetchData({
      nextPage: 1,
      nextWhere: whereInput,
      nextOrderBy: orderByInput,
      resetTotalCount: whereChanged,
    });
  };

  const handleHeaderSort = (colName: string): void => {
    if (!confirmProceedIfDirty()) return;
    const quoted = quoteIdent(connection.dialect, colName);
    const trimmed = appliedOrderBy.trim();
    const ascPattern = `${quoted} ASC`;
    const descPattern = `${quoted} DESC`;

    let nextOrder = ascPattern;
    if (trimmed.toLowerCase() === ascPattern.toLowerCase()) {
      nextOrder = descPattern;
    } else if (trimmed.toLowerCase() === descPattern.toLowerCase()) {
      nextOrder = '';
    }

    setOrderByInput(nextOrder);
    setAppliedOrderBy(nextOrder);
    setPage(1);
    void fetchData({
      nextPage: 1,
      nextOrderBy: nextOrder,
    });
  };

  const detectColumnSortDir = (colName: string): 'asc' | 'desc' | null => {
    const trimmed = appliedOrderBy.trim().toLowerCase();
    if (!trimmed) return null;
    const quoted = quoteIdent(connection.dialect, colName).toLowerCase();
    const bare = colName.toLowerCase();
    if (trimmed === `${quoted} asc` || trimmed === `${bare} asc` || trimmed === quoted || trimmed === bare) {
      return 'asc';
    }
    if (trimmed === `${quoted} desc` || trimmed === `${bare} desc`) {
      return 'desc';
    }
    return null;
  };

  const handleCountTotalRows = async (): Promise<void> => {
    setCountingRows(true);
    try {
      const cnt = await countObjectRowsWithFallback(window.dbvolt, connection.dialect, {
        connectionId: connection.id,
        database: target.database,
        schema: target.schema,
        table: target.name,
        whereClause: appliedWhere,
      });
      setTotalRowCount(cnt);
      const existing = getCachedObjectData(objectCacheKey);
      if (existing) {
        setCachedObjectData(objectCacheKey, { ...existing, totalRowCount: cnt });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCountingRows(false);
    }
  };

  const handlePageChange = (nextPage: number): void => {
    const clamped = Math.max(1, nextPage);
    if (clamped === page) return;
    if (!confirmProceedIfDirty()) return;
    setPage(clamped);
    void fetchData({ nextPage: clamped });
  };

  const handlePageSizeChange = (nextSize: number): void => {
    if (!confirmProceedIfDirty()) return;
    setPageSize(nextSize);
    setPage(1);
    void fetchData({ nextPage: 1, nextPageSize: nextSize });
  };

  const handleAddRow = (): void => {
    if (!isTable) return;
    const tempId = `ins-${Date.now()}-${insertedRows.length + 1}`;
    setInsertedRows((prev) => [{ tempId, valuesByCol: {} }, ...prev]);
    setSelectedDraftId(tempId);
    setSelectedRowIdx(null);
    const firstEditable = visibleColumns.find((c) => !c.isAutoIncrement && !c.isComputed);
    if (firstEditable) {
      setEditingCell({
        kind: 'insert',
        rowKey: tempId,
        colName: firstEditable.name,
        text: '',
      });
    }
  };

  const handleDeleteSelectedRow = (): void => {
    if (!isTable) return;
    if (selectedDraftId) {
      setInsertedRows((prev) => prev.filter((r) => r.tempId !== selectedDraftId));
      setSelectedDraftId(null);
      return;
    }
    if (selectedRowIdx !== null && canEditExistingRows) {
      setDeletedRowIndices((prev) => {
        const next = new Set(prev);
        if (next.has(selectedRowIdx)) {
          next.delete(selectedRowIdx);
        } else {
          next.add(selectedRowIdx);
        }
        return next;
      });
    }
  };

  const commitEditingCell = (overrideValue?: CellValue): void => {
    if (!editingCell) return;
    const colMeta = columns.find((c) => c.name === editingCell.colName);
    if (!colMeta) {
      setEditingCell(null);
      return;
    }

    const nextVal =
      overrideValue !== undefined
        ? overrideValue
        : parseEditedInputValue(editingCell.text, colMeta.dataType);

    if (editingCell.kind === 'insert') {
      const draftId = String(editingCell.rowKey);
      setInsertedRows((prev) =>
        prev.map((row) =>
          row.tempId === draftId
            ? {
                ...row,
                valuesByCol: {
                  ...row.valuesByCol,
                  [colMeta.name]: nextVal,
                },
              }
            : row
        )
      );
    } else {
      const rowIdx = Number(editingCell.rowKey);
      const colIdx = colIndexByName.get(colMeta.name) ?? -1;
      const origVal = colIdx >= 0 ? rows[rowIdx]?.[colIdx] ?? null : null;

      setCellEdits((prev) => {
        const rowPatch = { ...(prev[rowIdx] ?? {}) };
        if (nextVal === origVal) {
          delete rowPatch[colMeta.name];
        } else {
          rowPatch[colMeta.name] = nextVal;
        }
        const next = { ...prev };
        if (Object.keys(rowPatch).length === 0) {
          delete next[rowIdx];
        } else {
          next[rowIdx] = rowPatch;
        }
        return next;
      });
    }

    setEditingCell(null);
  };

  const handleOpenPreview = (): void => {
    try {
      const deletes = [...deletedRowIndices].map((rIdx) => {
        const keyValues: Record<string, CellValue> = {};
        for (const kCol of effectiveKeyCols) {
          const cIdx = colIndexByName.get(kCol) ?? -1;
          keyValues[kCol] = cIdx >= 0 ? rows[rIdx]?.[cIdx] ?? null : null;
        }
        return { keyValues };
      });

      const updates = Object.entries(cellEdits)
        .filter(([k, patch]) => !deletedRowIndices.has(Number(k)) && Object.keys(patch).length > 0)
        .map(([k, patch]) => {
          const rIdx = Number(k);
          const keyValues: Record<string, CellValue> = {};
          for (const kCol of effectiveKeyCols) {
            const cIdx = colIndexByName.get(kCol) ?? -1;
            keyValues[kCol] = cIdx >= 0 ? rows[rIdx]?.[cIdx] ?? null : null;
          }
          return { keyValues, changesByCol: patch };
        });

      const inserts = [...insertedRows].reverse().map((ins) => ({
        valuesByCol: ins.valuesByCol,
      }));

      const statements = buildDataMutationStatements({
        dialect: connection.dialect,
        schema: target.schema,
        table: target.name,
        columns,
        virtualKeyColumns: virtualKeyCols,
        inserts,
        updates,
        deletes,
      });
      setPreviewStatements(statements);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExecuteMutations = async (): Promise<void> => {
    if (!previewStatements || previewStatements.length === 0) return;
    await applyObjectMutationsWithFallback(window.dbvolt, connection.dialect, {
      connectionId: connection.id,
      database: target.database,
      statements: previewStatements,
      transactional: true,
    });
    invalidateObjectViewCache(connection.id, target.database, target.schema, target.name);
    await fetchData({ resetTotalCount: true });
  };

  const handleExport = (format: 'csv' | 'json'): void => {
    setExportOpen(false);
    const visIndices = visibleColumns.map((c) => colIndexByName.get(c.name) ?? 0);
    const sliceResult: BatchResultSet = {
      index: 0,
      columns: visibleColumns,
      rows: rows.map((r) => visIndices.map((i) => r[i] ?? null)),
      truncated: false,
      elapsedMs,
    };
    if (format === 'csv') {
      triggerBrowserDownload(
        `${target.name}_p${page}.csv`,
        formatResultSetCsv(sliceResult),
        'text/csv;charset=utf-8'
      );
    } else {
      triggerBrowserDownload(
        `${target.name}_p${page}.json`,
        formatResultSetJson(sliceResult),
        'application/json;charset=utf-8'
      );
    }
  };

  const handleCopySql = async (): Promise<void> => {
    if (!executedSql) return;
    try {
      await navigator.clipboard.writeText(executedSql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1400);
    } catch {
      // Ignore clipboard failure
    }
  };

  const maxPage =
    totalRowCount !== null ? Math.max(1, Math.ceil(totalRowCount / pageSize)) : null;
  const hasNextPage =
    maxPage !== null ? page < maxPage : rows.length >= pageSize;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)' }}
    >
      {/* DBX-style Split WHERE & ORDER BY Filter Bar + Virtual Key & Refresh */}
      <div
        className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {/* WHERE Input */}
          <div className="flex min-w-44 flex-1 items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <span
              className="shrink-0 font-mono-tabular text-[11px] font-bold tracking-wide"
              style={{ color: 'var(--accent-text)' }}
            >
              WHERE
            </span>
            <input
              type="text"
              value={whereInput}
              onChange={(e) => setWhereInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleApplyFilterAndOrder();
              }}
              placeholder={t.objWherePlaceholder}
              aria-label="WHERE filter"
              className="min-w-0 flex-1 rounded-md bg-transparent px-1.5 py-0.5 font-mono-tabular text-xs focus:bg-[var(--bg-control)] focus:outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>

          <span
            className="h-4 w-px shrink-0"
            style={{ backgroundColor: 'var(--border-hairline)' }}
          />

          {/* ORDER BY Input */}
          <div className="flex min-w-36 flex-1 items-center gap-1.5">
            <ArrowUpDown className="h-3.5 w-3.5 shrink-0" style={{ color: '#fb923c' }} />
            <span
              className="shrink-0 font-mono-tabular text-[11px] font-bold tracking-wide"
              style={{ color: '#fb923c' }}
            >
              ORDER BY
            </span>
            <input
              type="text"
              value={orderByInput}
              onChange={(e) => setOrderByInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleApplyFilterAndOrder();
              }}
              placeholder={t.objOrderByPlaceholder}
              aria-label="ORDER BY clause"
              className="min-w-0 flex-1 rounded-md bg-transparent px-1.5 py-0.5 font-mono-tabular text-xs focus:bg-[var(--bg-control)] focus:outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>
        </div>

        {/* Right Filter-Bar Actions: Virtual Key, +Row, Delete Row, Refresh, Dirty Apply */}
        <div className="flex shrink-0 items-center gap-1.5">
          {isTable && formalPkCols.length === 0 && (
            <div ref={vkMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setVirtualKeyOpen((v) => !v)}
                className="flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors hover:opacity-90"
                style={{
                  backgroundColor: 'rgba(251, 191, 36, 0.14)',
                  border: '1px solid rgba(251, 191, 36, 0.28)',
                  color: '#fbbf24',
                }}
                title={t.objVirtualKeyHint}
              >
                <KeyRound className="h-3 w-3" />
                <span>
                  {t.objVirtualKey}
                  {virtualKeyCols.length > 0 ? ` (${virtualKeyCols.length})` : ''}
                </span>
              </button>

              {virtualKeyOpen && (
                <div
                  className="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-xl p-2 shadow-2xl"
                  style={{
                    backgroundColor: 'var(--bg-popover)',
                    border: '1px solid var(--border-popover)',
                  }}
                >
                  <p
                    className="mb-1.5 px-1 text-[11px] leading-snug"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t.objVirtualKeyHint}
                  </p>
                  <div className="max-h-52 space-y-0.5 overflow-y-auto">
                    {columns.map((col) => {
                      const checked = virtualKeyCols.includes(col.name);
                      return (
                        <label
                          key={col.name}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-[var(--bg-hover)]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setVirtualKeyCols((prev) =>
                                checked
                                  ? prev.filter((n) => n !== col.name)
                                  : [...prev, col.name]
                              )
                            }
                          />
                          <span className="truncate font-mono-tabular">{col.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {isTable && (
            <>
              <button
                type="button"
                onClick={handleAddRow}
                title={t.objAddRow}
                className="flex h-7 items-center gap-1 rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />
                <span className="hidden xl:inline">{t.objAddRow}</span>
              </button>

              <button
                type="button"
                disabled={
                  selectedDraftId === null &&
                  (selectedRowIdx === null || !canEditExistingRows)
                }
                onClick={handleDeleteSelectedRow}
                title={t.objDeleteRow}
                className="flex h-7 items-center gap-1 rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
                style={{
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--status-err)',
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              if (!confirmProceedIfDirty()) return;
              setAppliedWhere(whereInput);
              setAppliedOrderBy(orderByInput);
              void fetchData({
                nextWhere: whereInput,
                nextOrderBy: orderByInput,
              });
            }}
            className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t.objRefresh}</span>
          </button>

          {isDirty && (
            <>
              <button
                type="button"
                onClick={clearStagedEdits}
                className="flex h-7 items-center gap-1 rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RotateCcw className="h-3 w-3" />
                <span>{t.objDiscardChanges}</span>
              </button>

              <button
                type="button"
                onClick={handleOpenPreview}
                className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {t.objPreviewAndApply} ({pendingChangeCount})
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Contextual Keyless / View Notice */}
      {isTable && columns.length > 0 && effectiveKeyCols.length === 0 && (
        <div
          className="flex items-center gap-2 border-b px-3 py-1 text-[11.5px]"
          style={{
            backgroundColor: 'rgba(251, 191, 36, 0.08)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <KeyRound className="h-3 w-3 shrink-0" style={{ color: '#fbbf24' }} />
          <span>{t.objNoPkBanner}</span>
        </div>
      )}

      {!isTable && (
        <div
          className="flex items-center gap-2 border-b px-3 py-1 text-[11.5px]"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-muted)',
          }}
        >
          <Info className="h-3 w-3 shrink-0" style={{ color: 'var(--accent-text)' }} />
          <span>{t.objViewReadOnlyBanner}</span>
        </div>
      )}

      {error && (
        <div
          className="border-b px-3 py-1.5 text-xs"
          style={{
            backgroundColor: 'rgba(248, 113, 113, 0.12)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--status-err)',
          }}
        >
          {error}
        </div>
      )}

      {/* Smooth Top Indeterminate Progress Bar during Refresh / Filter / Sort / Page Change */}
      <LoadingProgressBar visible={loading} />

      {/* Main DBX-Style 2-Line Header Data Grid */}
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-max min-w-full border-collapse text-left text-xs">
          <thead
            className="sticky top-0 z-10"
            style={{ backgroundColor: 'var(--bg-panel)' }}
          >
            <tr>
              <th
                className="w-12 border-b border-r px-2.5 py-1.5 text-center font-mono-tabular text-[11px] font-medium"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                #
              </th>

              {loading && visibleColumns.length === 0 ? (
                <DataGridSkeletonHeaderCells count={6} />
              ) : (
                visibleColumns.map((col) => {
                const sortDir = detectColumnSortDir(col.name);
                const isKey = effectiveKeyCols.includes(col.name);

                return (
                  <th
                    key={col.name}
                    onClick={() => handleHeaderSort(col.name)}
                    className="group min-w-36 max-w-80 cursor-pointer border-b border-r px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-hover)] select-none"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 truncate font-semibold">
                        {isKey && (
                          <KeyRound
                            className="h-3 w-3 shrink-0"
                            style={{ color: '#fbbf24' }}
                          />
                        )}
                        {col.foreignKey && (
                          <Link2
                            className="h-3 w-3 shrink-0"
                            style={{ color: 'var(--fk-link)' }}
                          />
                        )}
                        <span
                          className="truncate"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {col.name}
                        </span>
                      </span>

                      <span className="shrink-0">
                        {sortDir === 'asc' ? (
                          <ArrowUp
                            className="h-3 w-3"
                            style={{ color: 'var(--accent-text)' }}
                          />
                        ) : sortDir === 'desc' ? (
                          <ArrowDown
                            className="h-3 w-3"
                            style={{ color: '#fb923c' }}
                          />
                        ) : (
                          <ArrowUpDown
                            className="h-3 w-3 opacity-35 transition-opacity group-hover:opacity-80"
                            style={{ color: 'var(--text-muted)' }}
                          />
                        )}
                      </span>
                    </div>

                    <div
                      className="mt-0.5 truncate font-mono-tabular text-[10.5px] font-normal"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {col.dataType}
                    </div>
                  </th>
                );
              })
              )}
            </tr>
          </thead>

          <tbody
            key={dataGeneration}
            className={`font-mono-tabular transition-opacity duration-150 ${
              loading && rows.length > 0
                ? 'opacity-55'
                : !loading && rows.length > 0
                  ? 'dbvolt-rows-enter'
                  : ''
            }`}
          >
            {loading && !hasLoadedOnce && rows.length === 0 && insertedRows.length === 0 && (
              <DataGridSkeletonRows
                columnCount={visibleColumns.length > 0 ? visibleColumns.length : 6}
                rowCount={12}
              />
            )}

            {/* Newly Added Draft Rows at Top */}
            {insertedRows.map((draft) => {
              const isSelected = selectedDraftId === draft.tempId;
              return (
                <tr
                  key={draft.tempId}
                  onClick={() => {
                    setSelectedDraftId(draft.tempId);
                    setSelectedRowIdx(null);
                  }}
                  className="border-b transition-colors"
                  style={{
                    backgroundColor: isSelected
                      ? 'rgba(52, 211, 153, 0.18)'
                      : 'rgba(52, 211, 153, 0.09)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <td
                    className="border-r px-2 py-1 text-center text-[9.5px] font-bold"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: '#34d399',
                    }}
                  >
                    {t.objNewBadge}
                  </td>

                  {visibleColumns.map((col) => {
                    const isEditing =
                      editingCell?.kind === 'insert' &&
                      editingCell.rowKey === draft.tempId &&
                      editingCell.colName === col.name;
                    const val = draft.valuesByCol[col.name];
                    const hasExplicitVal = val !== undefined;

                    return (
                      <td
                        key={col.name}
                        onDoubleClick={() => {
                          if (col.isComputed) return;
                          setEditingCell({
                            kind: 'insert',
                            rowKey: draft.tempId,
                            colName: col.name,
                            text: val === null || val === undefined ? '' : String(val),
                          });
                        }}
                        className="max-w-80 border-r px-2.5 py-1"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        {isEditing ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              autoFocus
                              value={editingCell.text}
                              onChange={(e) =>
                                setEditingCell({ ...editingCell, text: e.target.value })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitEditingCell();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditingCell(null);
                                }
                              }}
                              onBlur={() => commitEditingCell()}
                              className="min-w-0 flex-1 rounded px-1.5 py-0.5 text-xs focus:outline-none"
                              style={{
                                backgroundColor: 'var(--bg-control)',
                                border: '1px solid var(--accent)',
                                color: 'var(--text-primary)',
                              }}
                            />
                            {col.nullable !== false && (
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  commitEditingCell(null);
                                }}
                                className="rounded px-1 py-0.5 text-[9.5px] font-semibold"
                                style={{
                                  backgroundColor: 'var(--bg-hover)',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                NULL
                              </button>
                            )}
                          </div>
                        ) : !hasExplicitVal ? (
                          <span className="italic opacity-55" style={{ color: 'var(--text-muted)' }}>
                            {col.isAutoIncrement
                              ? '<auto>'
                              : col.defaultValue
                                ? `default: ${col.defaultValue}`
                                : 'NULL'}
                          </span>
                        ) : val === null ? (
                          <span className="italic" style={{ color: 'var(--text-muted)' }}>
                            NULL
                          </span>
                        ) : (
                          <span className="block truncate">{String(val)}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}

            {/* Loaded Database Rows */}
            {rows.map((row, rIdx) => {
              const rowNumber = (page - 1) * pageSize + rIdx + 1;
              const isSelected = selectedRowIdx === rIdx;
              const isDeleted = deletedRowIndices.has(rIdx);
              const rowPatch = cellEdits[rIdx];

              return (
                <tr
                  key={rIdx}
                  onClick={() => {
                    setSelectedRowIdx(rIdx);
                    setSelectedDraftId(null);
                    if (inspectorOpen) {
                      inspectGridRow({
                        columns,
                        row,
                        rowIndex: rowNumber,
                        tableLabel: target.name,
                      });
                    }
                  }}
                  className="border-b transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: isDeleted
                      ? 'rgba(248, 113, 113, 0.12)'
                      : isSelected
                        ? 'var(--accent-soft)'
                        : undefined,
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <td
                    className="border-r px-2.5 py-1 text-center text-[11px]"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: isDeleted ? 'var(--status-err)' : 'var(--text-muted)',
                    }}
                  >
                    {rowNumber}
                  </td>

                  {visibleColumns.map((col) => {
                    const cIdx = colIndexByName.get(col.name) ?? 0;
                    const hasEdit =
                      rowPatch !== undefined &&
                      Object.prototype.hasOwnProperty.call(rowPatch, col.name);
                    const cellVal = hasEdit ? rowPatch[col.name] : row[cIdx] ?? null;
                    const valCategory = classifyColumnValue(cellVal, col.dataType);
                    const isEditing =
                      editingCell?.kind === 'existing' &&
                      editingCell.rowKey === rIdx &&
                      editingCell.colName === col.name;

                    return (
                      <td
                        key={col.name}
                        onDoubleClick={() => {
                          if (!canEditExistingRows || col.isComputed || isDeleted) return;
                          setEditingCell({
                            kind: 'existing',
                            rowKey: rIdx,
                            colName: col.name,
                            text: cellVal === null ? '' : String(cellVal),
                          });
                        }}
                        className={`group/cell relative max-w-80 border-r px-2.5 py-1 ${
                          isDeleted ? 'line-through opacity-55' : ''
                        }`}
                        style={{
                          borderColor: 'var(--border-hairline)',
                          backgroundColor:
                            hasEdit && !isDeleted
                              ? 'rgba(251, 191, 36, 0.14)'
                              : undefined,
                        }}
                      >
                        {isEditing ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              autoFocus
                              value={editingCell.text}
                              onChange={(e) =>
                                setEditingCell({ ...editingCell, text: e.target.value })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitEditingCell();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditingCell(null);
                                }
                              }}
                              onBlur={() => commitEditingCell()}
                              className="min-w-0 flex-1 rounded px-1.5 py-0.5 text-xs focus:outline-none"
                              style={{
                                backgroundColor: 'var(--bg-control)',
                                border: '1px solid var(--accent)',
                                color: 'var(--text-primary)',
                              }}
                            />
                            {col.nullable !== false && (
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  commitEditingCell(null);
                                }}
                                className="rounded px-1 py-0.5 text-[9.5px] font-semibold"
                                style={{
                                  backgroundColor: 'var(--bg-hover)',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                NULL
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-1.5">
                            {cellVal === null ? (
                              <span
                                className="italic"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                NULL
                              </span>
                            ) : (
                              <span
                                className="truncate"
                                style={{ color: getValueTextColor(valCategory, isDark) }}
                              >
                                {String(cellVal)}
                              </span>
                            )}

                            <span className="flex shrink-0 items-center gap-1">
                              {col.foreignKey && cellVal !== null && (
                                <button
                                  type="button"
                                  title={`${col.foreignKey.referencedTable}.${col.foreignKey.referencedColumn}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    void openForeignKeyPeek({
                                      connectionId: connection.id,
                                      database: target.database,
                                      fk: col.foreignKey!,
                                      value: cellVal,
                                      anchor: { x: rect.left, y: rect.bottom + 4 },
                                    });
                                  }}
                                  className="rounded p-0.5 opacity-70 transition-opacity hover:bg-[var(--bg-active)] hover:opacity-100"
                                  style={{ color: 'var(--fk-link)' }}
                                >
                                  <Link2 className="h-3 w-3" />
                                </button>
                              )}

                              <button
                                type="button"
                                title={t.recordInspectorTitle}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedRowIdx(rIdx);
                                  inspectGridRow(
                                    {
                                      columns,
                                      row,
                                      rowIndex: rowNumber,
                                      tableLabel: target.name,
                                    },
                                    { openDrawer: true }
                                  );
                                }}
                                className="rounded p-0.5 opacity-0 transition-opacity group-hover/cell:opacity-80 hover:!opacity-100 hover:bg-[var(--bg-active)]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <Info className="h-3 w-3" />
                              </button>
                            </span>
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}

            {!loading && rows.length === 0 && insertedRows.length === 0 && (
              <tr>
                <td
                  colSpan={Math.max(2, visibleColumns.length + 1)}
                  className="px-4 py-10 text-center text-xs"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.zeroRowsReturned}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* DBX-Style Bottom Status, Total Count, Active SQL Copy, Pagination & Export Footer */}
      <div
        className="flex min-h-8 shrink-0 flex-wrap items-center justify-between gap-3 border-t px-3 py-1 text-[11.5px]"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-secondary)',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
          <span className="shrink-0 font-mono-tabular">
            {t.objTotalRowsPrefix}{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              {totalRowCount !== null
                ? totalRowCount.toLocaleString()
                : rows.length.toLocaleString()}
            </strong>{' '}
            {t.rowsUnit}{' '}
            {totalRowCount === null && (
              <button
                type="button"
                disabled={countingRows}
                onClick={() => void handleCountTotalRows()}
                className="underline decoration-dotted underline-offset-2 transition-colors hover:text-[var(--accent-text)]"
                style={{ color: 'var(--text-muted)' }}
              >
                ({countingRows ? t.objCountingRows : t.objCountTotalRows})
              </button>
            )}
          </span>

          <span className="shrink-0 font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
            {visibleColumns.length === columns.length
              ? `${columns.length} ${t.objColumnsCountUnit.toLowerCase()}`
              : `${visibleColumns.length}/${columns.length} ${t.objColumnsCountUnit.toLowerCase()}`}
          </span>

          <span className="shrink-0 font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
            {elapsedMs} ms
          </span>

          {executedSql && (
            <div className="hidden min-w-0 flex-1 items-center gap-1.5 md:flex">
              <span
                className="truncate font-mono-tabular text-[11px]"
                style={{ color: 'var(--text-muted)' }}
                title={executedSql}
              >
                {executedSql}
              </span>
              <button
                type="button"
                onClick={() => void handleCopySql()}
                title={t.objCopySql}
                className="shrink-0 rounded p-0.5 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                style={{ color: 'var(--text-muted)' }}
              >
                {copiedSql ? (
                  <Check className="h-3 w-3" style={{ color: 'var(--status-ok)' }} />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/* Page Size Selector */}
          <select
            aria-label="Rows per page"
            value={pageSize}
            onChange={(e) => handlePageSizeChange(Number(e.target.value))}
            className="rounded-md px-1.5 py-0.5 font-mono-tabular text-[11.5px] focus:outline-none"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            {[100, 200, 500, 1000].map((sz) => (
              <option key={sz} value={sz}>
                {sz} {t.rowsUnit}
              </option>
            ))}
          </select>

          {/* Pagination Controls: « ‹ [ 1 ] › » */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => handlePageChange(1)}
              aria-label="First page"
              className="rounded p-1 transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
            >
              <ChevronsLeft className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => handlePageChange(page - 1)}
              aria-label="Previous page"
              className="rounded p-1 transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>

            <span
              className="min-w-8 rounded px-2 py-0.5 text-center font-mono-tabular text-xs font-medium"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {page}
              {maxPage ? ` / ${maxPage}` : ''}
            </span>

            <button
              type="button"
              disabled={!hasNextPage || loading}
              onClick={() => handlePageChange(page + 1)}
              aria-label="Next page"
              className="rounded p-1 transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={maxPage === null || page >= maxPage || loading}
              onClick={() => {
                if (maxPage !== null) handlePageChange(maxPage);
              }}
              aria-label="Last page"
              className="rounded p-1 transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
            >
              <ChevronsRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Export Dropdown */}
          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setExportOpen((v) => !v)}
              className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <Download className="h-3 w-3" />
              <span>{t.objExportBtn}</span>
            </button>

            {exportOpen && (
              <div
                className="absolute bottom-full right-0 z-40 mb-1.5 min-w-52 rounded-xl p-1.5 shadow-2xl"
                style={{
                  backgroundColor: 'var(--bg-popover)',
                  border: '1px solid var(--border-popover)',
                }}
              >
                <button
                  type="button"
                  onClick={() => handleExport('csv')}
                  className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                >
                  {t.objExportCsv}
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('json')}
                  className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                >
                  {t.objExportJson}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <SqlPreviewModal
        open={previewStatements !== null}
        statements={previewStatements ?? []}
        language={language}
        environment={connection.environment}
        connectionName={connection.name}
        onClose={() => setPreviewStatements(null)}
        onOpenInQueryTab={(sqlText) =>
          openNewTab({
            title: `edit_${target.name}.sql`,
            connectionId: connection.id,
            database: target.database,
            sql: sqlText,
          })
        }
        onConfirmExecute={handleExecuteMutations}
      />
    </div>
  );
}
