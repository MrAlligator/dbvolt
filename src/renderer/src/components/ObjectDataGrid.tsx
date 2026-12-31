import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart2,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Download,
  Edit3,
  FileCode2,
  Filter,
  Info,
  KeyRound,
  Link2,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import {
  formatResultSetSqlInsert,
  formatResultSetSqlUpdate,
} from '../../../shared/export-formatters';
import {
  formatSqlInClause,
  parseClipboardGridValues,
} from '../../../shared/result-grid-utils';
import { captureGridScreenshot } from '../utils/grid-screenshot';
import {
  MAX_OBJECT_PAGE_SIZE,
  OBJECT_PAGE_SIZE_PRESETS,
} from '../../../shared/row-limit';
import {
  buildDataMutationStatements,
  buildSelectRowsQuery,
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
import {
  formatGridDateValue,
  formatNullDisplayText,
  isDarkTheme as isDarkStudioTheme,
} from '../../../shared/ui-preferences';
import { getTranslations } from '../i18n/translations';
import {
  getWorkspaceStore,
  useWorkspaceStore,
  type ObjectTabTarget,
} from '../store/workspace-store';
import { confirmDialog } from '../utils/confirm-dialog';
import {
  applyObjectMutationsWithFallback,
  countObjectRowsWithFallback,
  fetchObjectDataWithFallback,
} from '../utils/object-data-client';
import { classifyToolbarDensity, useElementWidth } from '../utils/use-element-width';
import {
  buildObjectCacheKey,
  getCachedObjectData,
  invalidateObjectViewCache,
  resolveSeedColumnsFromCatalog,
  setCachedObjectData,
} from '../utils/object-view-cache';
import { ClauseSuggestInput } from './ClauseSuggestInput';
import { ResultExportMenu } from './ResultExportMenu';
import { ResultSummaryView } from './ResultSummaryView';
import { RowLimitControl } from './RowLimitControl';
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
  const isDark = isDarkStudioTheme(theme);
  const gridNullDisplay = useWorkspaceStore((s) => s.gridNullDisplay);
  const gridRowDensity = useWorkspaceStore((s) => s.gridRowDensity);
  const gridDateFormat = useWorkspaceStore((s) => s.gridDateFormat);
  const nullText = formatNullDisplayText(gridNullDisplay);
  const rowPadClass =
    gridRowDensity === 'compact'
      ? 'py-0.5'
      : gridRowDensity === 'comfortable'
        ? 'py-2'
        : 'py-1';
  const locale = language === 'id' ? 'id-ID' : 'en-US';
  const inspectGridRow = useWorkspaceStore((s) => s.inspectGridRow);
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const openForeignKeyPeek = useWorkspaceStore((s) => s.openForeignKeyPeek);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const openDiagramTab = useWorkspaceStore((s) => s.openDiagramTab);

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
  const [viewMode, setViewMode] = useState<'data' | 'profile'>('data');
  const [mutationStatus, setMutationStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const statusTimerRef = useRef<number | null>(null);

  const showMutationStatus = (status: { ok: boolean; text: string }): void => {
    setMutationStatus(status);
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    if (status.ok) {
      statusTimerRef.current = window.setTimeout(() => {
        setMutationStatus(null);
        statusTimerRef.current = null;
      }, 4500);
    }
  };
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
  const [cellAnchor, setCellAnchor] = useState<{ rIdx: number; vIdx: number } | null>(null);
  const [cellFocus, setCellFocus] = useState<{ rIdx: number; vIdx: number } | null>(null);
  const isDragSelectingRef = useRef(false);

  useEffect(() => {
    const onUp = (): void => {
      isDragSelectingRef.current = false;
    };
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, []);

  const cellSelBounds = useMemo(() => {
    if (!cellAnchor || !cellFocus) return null;
    return {
      minRow: Math.min(cellAnchor.rIdx, cellFocus.rIdx),
      maxRow: Math.max(cellAnchor.rIdx, cellFocus.rIdx),
      minCol: Math.min(cellAnchor.vIdx, cellFocus.vIdx),
      maxCol: Math.max(cellAnchor.vIdx, cellFocus.vIdx),
    };
  }, [cellAnchor, cellFocus]);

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

  const [rowCtxMenu, setRowCtxMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    rIdx: number;
    col: ColumnMeta;
    cellVal: CellValue;
  } | null>(null);

  const [colCtxMenu, setColCtxMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    col: ColumnMeta;
  } | null>(null);

  const [emptyCtxMenu, setEmptyCtxMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
  } | null>(null);

  const [frozenColumns, setFrozenColumns] = useState<string[]>([]);

  useEffect(() => {
    if (!rowCtxMenu?.open && !colCtxMenu?.open && !emptyCtxMenu?.open) return;
    const close = (): void => {
      setRowCtxMenu(null);
      setColCtxMenu(null);
      setEmptyCtxMenu(null);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [rowCtxMenu?.open, colCtxMenu?.open, emptyCtxMenu?.open]);

  // Virtual Key support for PK-less tables (like DBX's yellow Virtual Key pill)
  const [virtualKeyCols, setVirtualKeyCols] = useState<string[]>(
    () => initialCached?.virtualKeyCols ?? []
  );
  const [virtualKeyOpen, setVirtualKeyOpen] = useState(false);
  const [previewStatements, setPreviewStatements] = useState<string[] | null>(null);

  const filterBarRef = useRef<HTMLDivElement | null>(null);
  const vkMenuRef = useRef<HTMLDivElement | null>(null);
  const filterBarWidth = useElementWidth(filterBarRef, 960);
  const filterDensity = classifyToolbarDensity(filterBarWidth, {
    mediumBelow: 820,
    compactBelow: 600,
  });

  useEffect(() => {
    const onDocClick = (e: MouseEvent): void => {
      if (vkMenuRef.current && !vkMenuRef.current.contains(e.target as Node)) {
        setVirtualKeyOpen(false);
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
    return confirmDialog(t.objDirtyReloadConfirm, t.cancel);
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

  const visibleColumns = useMemo(() => {
    const base = columns.filter((c) => !hiddenColumns.has(c.name));
    if (frozenColumns.length === 0) return base;
    const frozenSet = new Set(frozenColumns);
    return [
      ...base.filter((c) => frozenSet.has(c.name)),
      ...base.filter((c) => !frozenSet.has(c.name)),
    ];
  }, [columns, hiddenColumns, frozenColumns]);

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
    const stmtCount = previewStatements.length;
    const t0 = performance.now();
    try {
      await applyObjectMutationsWithFallback(window.dbvolt, connection.dialect, {
        connectionId: connection.id,
        database: target.database,
        statements: previewStatements,
        transactional: true,
      });
      invalidateObjectViewCache(connection.id, target.database, target.schema, target.name);
      await fetchData({ resetTotalCount: true });
      const elapsed = Math.max(1, Math.round(performance.now() - t0));
      showMutationStatus({
        ok: true,
        text:
          language === 'id'
            ? `Eksekusi berhasil: ${stmtCount} perubahan diterapkan (${elapsed} ms).`
            : `Execution succeeded: ${stmtCount} change(s) applied (${elapsed} ms).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showMutationStatus({
        ok: false,
        text: language === 'id' ? `Eksekusi gagal: ${msg}` : `Execution failed: ${msg}`,
      });
      throw err;
    }
  };

  const exportableSliceResult = useMemo((): BatchResultSet => {
    const visIndices = visibleColumns.map((c) => colIndexByName.get(c.name) ?? 0);
    return {
      index: 0,
      columns: visibleColumns,
      rows: rows.map((r) => visIndices.map((i) => r[i] ?? null)),
      sourceTable: { schema: target.schema, table: target.name },
      truncated: false,
      elapsedMs,
    };
  }, [colIndexByName, elapsedMs, rows, target.name, target.schema, visibleColumns]);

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
        ref={filterBarRef}
        className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {/* WHERE Input */}
          <div className="flex min-w-28 flex-1 items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <span
              className="shrink-0 font-mono-tabular text-[11px] font-bold tracking-wide"
              style={{ color: 'var(--accent-text)' }}
            >
              WHERE
            </span>
            <ClauseSuggestInput
              kind="where"
              value={whereInput}
              onChange={setWhereInput}
              onSubmit={handleApplyFilterAndOrder}
              columns={columns}
              placeholder={t.objWherePlaceholder}
              ariaLabel="WHERE filter"
            />
          </div>

          <span
            className="h-4 w-px shrink-0"
            style={{ backgroundColor: 'var(--border-hairline)' }}
          />

          {/* ORDER BY Input */}
          <div className="flex min-w-24 flex-1 items-center gap-1.5">
            <ArrowUpDown className="h-3.5 w-3.5 shrink-0" style={{ color: '#fb923c' }} />
            <span
              className="shrink-0 font-mono-tabular text-[11px] font-bold tracking-wide"
              style={{ color: '#fb923c' }}
            >
              ORDER BY
            </span>
            <ClauseSuggestInput
              kind="orderBy"
              value={orderByInput}
              onChange={setOrderByInput}
              onSubmit={handleApplyFilterAndOrder}
              columns={columns}
              placeholder={t.objOrderByPlaceholder}
              ariaLabel="ORDER BY clause"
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
                aria-label={t.objAddRow}
                className="flex h-[26px] items-center gap-1 rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Plus className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />
                {filterDensity === 'wide' && <span>{t.objAddRow}</span>}
              </button>

              <button
                type="button"
                disabled={
                  selectedDraftId === null &&
                  (selectedRowIdx === null || !canEditExistingRows)
                }
                onClick={handleDeleteSelectedRow}
                title={t.objDeleteRow}
                aria-label={t.objDeleteRow}
                className="flex h-[26px] items-center gap-1 rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--status-err)',
                }}
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'data' ? 'profile' : 'data'))}
            title={language === 'id' ? 'Data Profiling (Statistik Kolom)' : 'Data Profiling (Column Stats)'}
            aria-label="Data Profiling"
            className="flex h-[26px] items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: viewMode === 'profile' ? 'var(--accent-soft)' : 'var(--bg-control)',
              border: `1px solid ${
                viewMode === 'profile' ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
              }`,
              color: viewMode === 'profile' ? 'var(--accent-text)' : 'var(--text-secondary)',
            }}
          >
            <BarChart2 className="h-3.5 w-3.5 shrink-0" />
            {filterDensity === 'wide' && <span>Profile</span>}
          </button>

          <button
            type="button"
            title={t.objRefresh}
            aria-label={t.objRefresh}
            onClick={() => {
              if (!confirmProceedIfDirty()) return;
              setAppliedWhere(whereInput);
              setAppliedOrderBy(orderByInput);
              void fetchData({
                nextWhere: whereInput,
                nextOrderBy: orderByInput,
              });
            }}
            className="flex h-[26px] items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
            {filterDensity !== 'compact' && <span>{t.objRefresh}</span>}
          </button>

          {isDirty && (
            <>
              <button
                type="button"
                title={t.objDiscardChanges}
                aria-label={t.objDiscardChanges}
                onClick={clearStagedEdits}
                className="flex h-[26px] items-center gap-1 rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RotateCcw className="h-3 w-3 shrink-0" />
                {filterDensity === 'wide' && <span>{t.objDiscardChanges}</span>}
              </button>

              <button
                type="button"
                title={`${t.objPreviewAndApply} (${pendingChangeCount})`}
                onClick={handleOpenPreview}
                className="dbvolt-btn-primary flex h-[26px] items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {filterDensity === 'compact'
                    ? pendingChangeCount
                    : `${t.objPreviewAndApply} (${pendingChangeCount})`}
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

      {mutationStatus && (
        <div
          className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
          style={{
            backgroundColor: mutationStatus.ok
              ? 'rgba(52, 211, 153, 0.12)'
              : 'rgba(248, 113, 113, 0.12)',
            borderColor: 'var(--border-hairline)',
            color: mutationStatus.ok ? 'var(--status-ok)' : 'var(--status-err)',
          }}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {mutationStatus.ok ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate font-medium">{mutationStatus.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setMutationStatus(null)}
            className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
          >
            <X className="h-3 w-3" />
          </button>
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

      {/* Main DBX-Style 2-Line Header Data Grid OR Data Profiling View */}
      {viewMode === 'profile' ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <ResultSummaryView
            resultSet={exportableSliceResult}
            t={t}
            onFilterValue={(val, colName) => {
              if (colName) {
                const expr = `${quoteIdent(connection.dialect, colName)} = '${val.replace(/'/g, "''")}'`;
                setWhereInput(expr);
                setAppliedWhere(expr);
                setPage(1);
              }
              setViewMode('data');
            }}
          />
        </div>
      ) : (
      <div
        tabIndex={0}
        onKeyDown={(e) => {
          if (editingCell) return;
          if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
            if (rows.length > 0 && visibleColumns.length > 0) {
              e.preventDefault();
              setCellAnchor({ rIdx: 0, vIdx: 0 });
              setCellFocus({
                rIdx: rows.length - 1,
                vIdx: visibleColumns.length - 1,
              });
            }
            return;
          }
          if (!cellSelBounds) return;
          if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C')) {
            e.preventDefault();
            const lines: string[] = [];
            for (let r = cellSelBounds.minRow; r <= cellSelBounds.maxRow; r++) {
              const row = rows[r];
              if (!row) continue;
              const patch = cellEdits[r];
              const cells: string[] = [];
              for (let c = cellSelBounds.minCol; c <= cellSelBounds.maxCol; c++) {
                const col = visibleColumns[c];
                if (!col) continue;
                const cIdx = colIndexByName.get(col.name) ?? 0;
                const val =
                  patch && Object.prototype.hasOwnProperty.call(patch, col.name)
                    ? patch[col.name]
                    : (row[cIdx] ?? null);
                cells.push(val === null || val === undefined ? '' : String(val).replace(/\t/g, ' '));
              }
              lines.push(cells.join('\t'));
            }
            void navigator.clipboard.writeText(lines.join('\n')).catch(() => undefined);
            return;
          }
          if ((e.ctrlKey || e.metaKey) && (e.key === 'v' || e.key === 'V')) {
            if (!canEditExistingRows || !navigator.clipboard?.readText) return;
            e.preventDefault();
            void navigator.clipboard
              .readText()
              .then((raw) => {
                const matrix = parseClipboardGridValues(raw);
                if (matrix.length === 0) return;

                const isSingleCopy = matrix.length === 1 && matrix[0].length === 1;
                const isSingleTarget =
                  cellSelBounds.minRow === cellSelBounds.maxRow &&
                  cellSelBounds.minCol === cellSelBounds.maxCol;

                const startRow = cellSelBounds.minRow;
                const endRow =
                  isSingleTarget && !isSingleCopy
                    ? Math.min(rows.length - 1, startRow + matrix.length - 1)
                    : cellSelBounds.maxRow;
                const startCol = cellSelBounds.minCol;
                const endCol =
                  isSingleTarget && !isSingleCopy
                    ? Math.min(visibleColumns.length - 1, startCol + matrix[0].length - 1)
                    : cellSelBounds.maxCol;

                let pastedCount = 0;
                setCellEdits((prev) => {
                  const next = { ...prev };
                  for (let r = startRow; r <= endRow; r++) {
                    if (deletedRowIndices.has(r) || !rows[r]) continue;
                    const rowCopy = { ...(next[r] ?? {}) };
                    for (let c = startCol; c <= endCol; c++) {
                      const col = visibleColumns[c];
                      if (!col || col.isComputed) continue;
                      const rawVal = isSingleCopy
                        ? matrix[0][0]
                        : matrix[(r - startRow) % matrix.length][(c - startCol) % matrix[0].length];
                      const parsed = parseEditedInputValue(rawVal, col.dataType);
                      const cIdx = colIndexByName.get(col.name) ?? 0;
                      const origVal = rows[r][cIdx] ?? null;
                      if (parsed === origVal) {
                        delete rowCopy[col.name];
                      } else {
                        rowCopy[col.name] = parsed;
                      }
                      pastedCount++;
                    }
                    if (Object.keys(rowCopy).length === 0) {
                      delete next[r];
                    } else {
                      next[r] = rowCopy;
                    }
                  }
                  return next;
                });

                if (pastedCount > 0) {
                  showMutationStatus({
                    ok: true,
                    text:
                      language === 'id'
                        ? `Menempelkan nilai ke ${pastedCount} sel (staged). Klik Preview & Apply untuk menyimpan.`
                        : `Pasted value into ${pastedCount} cell(s) (staged). Click Preview & Apply to save.`,
                  });
                }
              })
              .catch(() => undefined);
          }
        }}
        className="min-h-0 flex-1 overflow-auto focus:outline-none select-none"
        onContextMenu={(e) => {
          const el = e.target as HTMLElement | null;
          if (el && (el.closest('td[data-row-cell="true"]') || el.closest('th'))) {
            return;
          }
          e.preventDefault();
          setRowCtxMenu(null);
          setColCtxMenu(null);
          setEmptyCtxMenu({ open: true, x: e.clientX, y: e.clientY });
        }}
      >
        <table className="w-max min-w-full border-collapse text-left text-xs">
          <thead
            className="sticky top-0 z-10"
            style={{ backgroundColor: 'var(--bg-panel)' }}
          >
            <tr>
              <th
                onClick={(e) => {
                  if (rows.length > 0 && visibleColumns.length > 0) {
                    setCellAnchor({ rIdx: 0, vIdx: 0 });
                    setCellFocus({
                      rIdx: rows.length - 1,
                      vIdx: visibleColumns.length - 1,
                    });
                    (e.currentTarget.closest('[tabindex="0"]') as HTMLElement | null)?.focus();
                  }
                }}
                title={language === 'id' ? 'Pilih Semua (Ctrl+A)' : 'Select All (Ctrl+A)'}
                className="w-12 cursor-pointer border-b border-r px-2.5 py-1.5 text-center font-mono-tabular text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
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
                const isFrozen = frozenColumns.includes(col.name);

                return (
                  <th
                    key={col.name}
                    onClick={() => handleHeaderSort(col.name)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setRowCtxMenu(null);
                      setEmptyCtxMenu(null);
                      setColCtxMenu({ open: true, x: e.clientX, y: e.clientY, col });
                    }}
                    className="group min-w-36 max-w-80 cursor-pointer border-b border-r px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-hover)] select-none"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: isFrozen ? 'var(--bg-elevated)' : undefined,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 truncate font-semibold">
                        {isFrozen && (
                          <Pin
                            className="h-3 w-3 shrink-0"
                            style={{ color: '#38bdf8' }}
                          />
                        )}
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
            key={loading ? 'loading' : `loaded-${dataGeneration}`}
            className={`font-mono-tabular ${
              !loading && (rows.length > 0 || hasLoadedOnce) ? 'dbvolt-rows-enter' : ''
            }`}
          >
            {loading ? (
              <DataGridSkeletonRows
                columnCount={visibleColumns.length > 0 ? visibleColumns.length : 6}
                rowCount={12}
              />
            ) : (
              <>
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
                              onFocus={(e) => e.currentTarget.select()}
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
                            {nullText}
                          </span>
                        ) : (
                          <span className="block truncate">
                            {classifyColumnValue(val, col.dataType) === 'date'
                              ? formatGridDateValue(val, gridDateFormat, locale)
                              : String(val)}
                          </span>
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

                  {visibleColumns.map((col, vIdx) => {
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
                    const isCellSelected =
                      cellSelBounds !== null &&
                      rIdx >= cellSelBounds.minRow &&
                      rIdx <= cellSelBounds.maxRow &&
                      vIdx >= cellSelBounds.minCol &&
                      vIdx <= cellSelBounds.maxCol;

                    return (
                      <td
                        key={col.name}
                        data-row-cell="true"
                        onMouseDown={(e) => {
                          if (e.button !== 0 || isEditing) return;
                          if (e.shiftKey && cellAnchor) {
                            setCellFocus({ rIdx, vIdx });
                          } else {
                            setCellAnchor({ rIdx, vIdx });
                            setCellFocus({ rIdx, vIdx });
                            isDragSelectingRef.current = true;
                          }
                        }}
                        onMouseEnter={() => {
                          if (isDragSelectingRef.current) {
                            setCellFocus({ rIdx, vIdx });
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setColCtxMenu(null);
                          setEmptyCtxMenu(null);
                          setSelectedRowIdx(rIdx);
                          setSelectedDraftId(null);
                          setRowCtxMenu({
                            open: true,
                            x: e.clientX,
                            y: e.clientY,
                            rIdx,
                            col,
                            cellVal,
                          });
                        }}
                        onDoubleClick={() => {
                          if (!canEditExistingRows || col.isComputed || isDeleted) return;
                          setEditingCell({
                            kind: 'existing',
                            rowKey: rIdx,
                            colName: col.name,
                            text: cellVal === null ? '' : String(cellVal),
                          });
                        }}
                        className={`group/cell relative max-w-80 border-r px-2.5 ${rowPadClass} ${
                          isDeleted ? 'line-through opacity-55' : ''
                        }`}
                        style={{
                          borderColor: 'var(--border-hairline)',
                          backgroundColor:
                            hasEdit && !isDeleted
                              ? 'rgba(251, 191, 36, 0.14)'
                              : isCellSelected
                                ? 'var(--accent-soft)'
                                : undefined,
                          outline: isCellSelected ? '1px solid var(--accent-text)' : undefined,
                          outlineOffset: isCellSelected ? '-1px' : undefined,
                        }}
                      >
                        {isEditing ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              autoFocus
                              onFocus={(e) => e.currentTarget.select()}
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
                                {nullText}
                              </span>
                            ) : (
                              <span
                                className="truncate"
                                style={{ color: getValueTextColor(valCategory, isDark) }}
                              >
                                {valCategory === 'date'
                                  ? formatGridDateValue(cellVal, gridDateFormat, locale)
                                  : String(cellVal)}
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

            {rows.length === 0 && insertedRows.length === 0 && (
              <tr>
                <td
                  colSpan={Math.max(2, visibleColumns.length + 1)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setRowCtxMenu(null);
                    setColCtxMenu(null);
                    setEmptyCtxMenu({ open: true, x: e.clientX, y: e.clientY });
                  }}
                  className="px-4 py-10 text-center text-xs"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.zeroRowsReturned}
                </td>
              </tr>
            )}
              </>
            )}
          </tbody>
        </table>
      </div>
      )}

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
          {/* Page Size Selector (default 100, customizable) */}
          <RowLimitControl
            value={pageSize}
            presets={OBJECT_PAGE_SIZE_PRESETS}
            allowNoLimit={false}
            maxLimit={MAX_OBJECT_PAGE_SIZE}
            openUpward
            compact={filterDensity === 'compact'}
            rowsUnit={t.rowsUnit}
            noLimitLabel={t.noLimit}
            customPlaceholder={t.customRowLimitPlaceholder}
            applyLabel={t.applyRowLimitBtn}
            ariaLabel="Rows per page"
            onChange={(next) => {
              if (typeof next === 'number') {
                handlePageSizeChange(next);
              }
            }}
          />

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

          {/* 5-Format Copy & Export Menus */}
          <ResultExportMenu
            resultSet={exportableSliceResult}
            baseFilename={`${target.name}_p${page}`}
            dialect={connection.dialect}
            compact={filterDensity === 'compact'}
            tableName={
              connection.dialect === 'sqlite'
                ? target.name
                : `${target.schema}.${target.name}`
            }
            sheetName={target.name}
            openUpward
            t={t}
            onOpenSqlInTab={(sqlText) =>
              openNewTab({
                title: `insert_${target.name}.sql`,
                connectionId: connection.id,
                database: target.database,
                sql: sqlText,
              })
            }
          />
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

      {rowCtxMenu?.open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="menu"
            onMouseDown={(e) => e.stopPropagation()}
            className="dbvolt-pane-enter fixed z-[100] w-60 rounded-xl p-1.5 text-xs shadow-2xl"
            style={{
              left: `${Math.max(8, Math.min(rowCtxMenu.x, window.innerWidth - 248))}px`,
              top: `${Math.max(8, Math.min(rowCtxMenu.y, window.innerHeight - 320))}px`,
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
              color: 'var(--text-primary)',
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const text = rowCtxMenu.cellVal === null ? 'NULL' : String(rowCtxMenu.cellVal);
                void navigator.clipboard.writeText(text).catch(() => undefined);
                setRowCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <span className="truncate">{t.rowCtxCopyCell}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const colName = rowCtxMenu.col.name;
                const colIdx = colIndexByName.get(colName) ?? -1;
                const vals =
                  colIdx >= 0
                    ? rows.map((row, rIdx) => {
                        const patch = cellEdits[rIdx];
                        return patch &&
                          Object.prototype.hasOwnProperty.call(patch, colName)
                          ? patch[colName]
                          : (row[colIdx] ?? null);
                      })
                    : [rowCtxMenu.cellVal];
                const inClause = formatSqlInClause(vals, colName);
                void navigator.clipboard.writeText(inClause).catch(() => undefined);
                setRowCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Filter className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
              <span className="truncate">Copy as Query IN ({rowCtxMenu.col.name})</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const row = rows[rowCtxMenu.rIdx] ?? [];
                const rowPatch = cellEdits[rowCtxMenu.rIdx] ?? {};
                const obj: Record<string, CellValue> = {};
                columns.forEach((c, idx) => {
                  obj[c.name] = Object.prototype.hasOwnProperty.call(rowPatch, c.name)
                    ? rowPatch[c.name]
                    : row[idx] ?? null;
                });
                void navigator.clipboard
                  .writeText(JSON.stringify(obj, null, 2))
                  .catch(() => undefined);
                setRowCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: '#fbbf24' }} />
              <span className="truncate">{t.rowCtxCopyRowJson}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const row = rows[rowCtxMenu.rIdx] ?? [];
                const rowPatch = cellEdits[rowCtxMenu.rIdx] ?? {};
                const effectiveRow = columns.map((c, idx) =>
                  Object.prototype.hasOwnProperty.call(rowPatch, c.name)
                    ? rowPatch[c.name]
                    : row[idx] ?? null
                );
                const sql = formatResultSetSqlInsert(
                  {
                    index: 0,
                    columns,
                    rows: [effectiveRow],
                    truncated: false,
                    elapsedMs: 0,
                    sourceTable: { schema: target.schema, table: target.name },
                  },
                  {
                    dialect: connection.dialect,
                    tableName: `${target.schema}.${target.name}`,
                  }
                );
                void navigator.clipboard.writeText(sql).catch(() => undefined);
                setRowCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
              <span className="truncate">{t.rowCtxCopyRowInsert}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const targetRowIndices =
                  cellSelBounds && cellSelBounds.maxRow > cellSelBounds.minRow
                    ? Array.from(
                        { length: cellSelBounds.maxRow - cellSelBounds.minRow + 1 },
                        (_, idx) => cellSelBounds.minRow + idx
                      )
                    : [rowCtxMenu.rIdx];
                const effectiveRows = targetRowIndices.map((rIdx) => {
                  const row = rows[rIdx] ?? [];
                  const rowPatch = cellEdits[rIdx] ?? {};
                  return columns.map((c, idx) =>
                    Object.prototype.hasOwnProperty.call(rowPatch, c.name)
                      ? rowPatch[c.name]
                      : (row[idx] ?? null)
                  );
                });
                const sql = formatResultSetSqlUpdate(
                  {
                    index: 0,
                    columns,
                    rows: effectiveRows,
                    truncated: false,
                    elapsedMs: 0,
                    sourceTable: { schema: target.schema, table: target.name },
                  },
                  {
                    dialect: connection.dialect,
                    tableName:
                      connection.dialect === 'sqlite'
                        ? target.name
                        : `${target.schema}.${target.name}`,
                  }
                );
                void navigator.clipboard.writeText(sql).catch(() => undefined);
                setRowCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />
              <span className="truncate">
                {language === 'id' ? 'Salin sebagai SQL UPDATE' : 'Copy as SQL UPDATE'}
              </span>
            </button>

            <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const row = rows[rowCtxMenu.rIdx] ?? [];
                inspectGridRow({
                  columns,
                  row,
                  rowIndex: (page - 1) * pageSize + rowCtxMenu.rIdx + 1,
                  tableLabel: target.name,
                });
                setRowCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" style={{ color: '#38bdf8' }} />
              <span className="truncate">{t.rowCtxInspectRow}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const colQ = quoteIdent(connection.dialect, rowCtxMenu.col.name);
                const clause =
                  rowCtxMenu.cellVal === null
                    ? `${colQ} IS NULL`
                    : typeof rowCtxMenu.cellVal === 'number'
                      ? `${colQ} = ${rowCtxMenu.cellVal}`
                      : typeof rowCtxMenu.cellVal === 'boolean'
                        ? `${colQ} = ${rowCtxMenu.cellVal ? 1 : 0}`
                        : `${colQ} = '${String(rowCtxMenu.cellVal).replace(/'/g, "''")}'`;
                setWhereInput(clause);
                setAppliedWhere(clause);
                setPage(1);
                void fetchData({ nextPage: 1, nextWhere: clause, resetTotalCount: true });
                setRowCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Filter className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
              <span className="truncate">{t.rowCtxFilterByCell}</span>
            </button>

            {isTable && (
              <>
                <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

                {canEditExistingRows &&
                  !rowCtxMenu.col.isComputed &&
                  !deletedRowIndices.has(rowCtxMenu.rIdx) && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setEditingCell({
                            kind: 'existing',
                            rowKey: rowCtxMenu.rIdx,
                            colName: rowCtxMenu.col.name,
                            text: rowCtxMenu.cellVal === null ? '' : String(rowCtxMenu.cellVal),
                          });
                          setRowCtxMenu(null);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <Edit3 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{t.rowCtxEditCell}</span>
                      </button>

                      {rowCtxMenu.col.nullable !== false && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setCellEdits((prev) => ({
                              ...prev,
                              [rowCtxMenu.rIdx]: {
                                ...(prev[rowCtxMenu.rIdx] ?? {}),
                                [rowCtxMenu.col.name]: null,
                              },
                            }));
                            setRowCtxMenu(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                        >
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                          <span className="truncate">{t.rowCtxSetNull}</span>
                        </button>
                      )}
                    </>
                  )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const row = rows[rowCtxMenu.rIdx] ?? [];
                    const rowPatch = cellEdits[rowCtxMenu.rIdx] ?? {};
                    const valuesByCol: Record<string, CellValue | undefined> = {};
                    columns.forEach((c, idx) => {
                      if (c.isAutoIncrement || c.isComputed) return;
                      valuesByCol[c.name] = Object.prototype.hasOwnProperty.call(rowPatch, c.name)
                        ? rowPatch[c.name]
                        : row[idx] ?? null;
                    });
                    const tempId = `ins-${Date.now()}-${insertedRows.length + 1}`;
                    setInsertedRows((prev) => [{ tempId, valuesByCol }, ...prev]);
                    setSelectedDraftId(tempId);
                    setSelectedRowIdx(null);
                    setRowCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />
                  <span className="truncate">{t.rowCtxDuplicateRow}</span>
                </button>

                {canEditExistingRows && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const targetRIdx = rowCtxMenu.rIdx;
                      setDeletedRowIndices((prev) => {
                        const next = new Set(prev);
                        if (next.has(targetRIdx)) next.delete(targetRIdx);
                        else next.add(targetRIdx);
                        return next;
                      });
                      setRowCtxMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-400 transition-colors hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {deletedRowIndices.has(rowCtxMenu.rIdx)
                        ? t.rowCtxRestoreRow
                        : t.rowCtxDeleteRow}
                    </span>
                  </button>
                )}
              </>
            )}
          </div>,
          document.body
        )}

      {colCtxMenu?.open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="menu"
            onMouseDown={(e) => e.stopPropagation()}
            className="dbvolt-pane-enter fixed z-[100] w-64 rounded-xl p-1.5 text-xs shadow-2xl"
            style={{
              left: `${Math.max(8, Math.min(colCtxMenu.x, window.innerWidth - 264))}px`,
              top: `${Math.max(8, Math.min(colCtxMenu.y, window.innerHeight - 320))}px`,
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
              color: 'var(--text-primary)',
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void navigator.clipboard.writeText(colCtxMenu.col.name).catch(() => undefined);
                setColCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <span className="truncate">{t.colCtxCopyName}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void navigator.clipboard
                  .writeText(visibleColumns.map((c) => c.name).join(', '))
                  .catch(() => undefined);
                setColCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
              <span className="truncate">{t.colCtxCopyAllNames}</span>
            </button>

            <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const nextOrder = `${quoteIdent(connection.dialect, colCtxMenu.col.name)} ASC`;
                setOrderByInput(nextOrder);
                setAppliedOrderBy(nextOrder);
                setPage(1);
                void fetchData({ nextPage: 1, nextOrderBy: nextOrder });
                setColCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <ArrowUp className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
              <span className="truncate">{t.colCtxSortAsc}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const nextOrder = `${quoteIdent(connection.dialect, colCtxMenu.col.name)} DESC`;
                setOrderByInput(nextOrder);
                setAppliedOrderBy(nextOrder);
                setPage(1);
                void fetchData({ nextPage: 1, nextOrderBy: nextOrder });
                setColCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <ArrowDown className="h-3.5 w-3.5 shrink-0" style={{ color: '#fb923c' }} />
              <span className="truncate">{t.colCtxSortDesc}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const colName = colCtxMenu.col.name;
                setFrozenColumns((prev) =>
                  prev.includes(colName)
                    ? prev.filter((c) => c !== colName)
                    : [...prev, colName]
                );
                setColCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Pin className="h-3.5 w-3.5 shrink-0" style={{ color: '#38bdf8' }} />
              <span className="truncate">
                {frozenColumns.includes(colCtxMenu.col.name)
                  ? t.colCtxUnfreeze
                  : t.colCtxFreeze}
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const clause = `${quoteIdent(connection.dialect, colCtxMenu.col.name)} IS NOT NULL`;
                setWhereInput(clause);
                setAppliedWhere(clause);
                setPage(1);
                void fetchData({ nextPage: 1, nextWhere: clause, resetTotalCount: true });
                setColCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Filter className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.colCtxFilterNotNull}</span>
            </button>

            <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void captureGridScreenshot({
                  title: `${target.schema}.${target.name}`,
                  columns: visibleColumns,
                  rows,
                  isDark,
                  mode: 'clipboard',
                });
                setColCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Camera className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />
              <span className="truncate">{t.colCtxCopyScreenshot}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void captureGridScreenshot({
                  title: `${target.schema}.${target.name}`,
                  columns: visibleColumns,
                  rows,
                  isDark,
                  mode: 'download',
                });
                setColCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Download className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <span className="truncate">{t.colCtxSaveScreenshot}</span>
            </button>
          </div>,
          document.body
        )}

      {emptyCtxMenu?.open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="menu"
            onMouseDown={(e) => e.stopPropagation()}
            className="dbvolt-pane-enter fixed z-[100] w-60 rounded-xl p-1.5 text-xs shadow-2xl"
            style={{
              left: `${Math.max(8, Math.min(emptyCtxMenu.x, window.innerWidth - 248))}px`,
              top: `${Math.max(8, Math.min(emptyCtxMenu.y, window.innerHeight - 280))}px`,
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
              color: 'var(--text-primary)',
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void fetchData({ resetTotalCount: true });
                setEmptyCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
              <span className="truncate">{t.objRefresh}</span>
            </button>

            {isTable && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  handleAddRow();
                  setEmptyCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />
                <span className="truncate">{t.objAddRow}</span>
              </button>
            )}

            {(whereInput || orderByInput || appliedWhere || appliedOrderBy) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setWhereInput('');
                  setAppliedWhere('');
                  setOrderByInput('');
                  setAppliedOrderBy('');
                  setPage(1);
                  void fetchData({
                    nextPage: 1,
                    nextWhere: '',
                    nextOrderBy: '',
                    resetTotalCount: true,
                  });
                  setEmptyCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" style={{ color: '#fbbf24' }} />
                <span className="truncate">{t.emptyCtxClearFilter}</span>
              </button>
            )}

            <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void navigator.clipboard
                  .writeText(`${target.schema}.${target.name}`)
                  .catch(() => undefined);
                setEmptyCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <span className="truncate">{t.emptyCtxCopyTableName}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const sql = buildSelectRowsQuery(connection.dialect, target.schema, target.name);
                void navigator.clipboard.writeText(sql).catch(() => undefined);
                setEmptyCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
              <span className="truncate">{t.emptyCtxCopySelectSql}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const sql = buildSelectRowsQuery(connection.dialect, target.schema, target.name);
                openNewTab({
                  title: `${target.name}.sql`,
                  connectionId: connection.id,
                  database: target.database,
                  sql,
                });
                setEmptyCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: '#fbbf24' }} />
              <span className="truncate">{t.emptyCtxOpenQueryTab}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                openDiagramTab({
                  mode: 'table',
                  connectionId: connection.id,
                  database: target.database,
                  schema: target.schema,
                  table: target.name,
                });
                setEmptyCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Workflow className="h-3.5 w-3.5 shrink-0" style={{ color: '#38bdf8' }} />
              <span className="truncate">{t.showDiagramMenu}</span>
            </button>

            <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void captureGridScreenshot({
                  title: `${target.schema}.${target.name}`,
                  columns: visibleColumns,
                  rows,
                  isDark,
                  mode: 'download',
                });
                setEmptyCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Camera className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />
              <span className="truncate">{t.colCtxSaveScreenshot}</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}
