import { createPortal } from 'react-dom';
import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Braces,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Columns3,
  ExternalLink,
  FileCode2,
  Filter,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Table2,
  Trash2,
  WrapText,
  X,
} from 'lucide-react';
import {
  formatResultSetCsv,
  formatResultSetJson,
  formatResultSetMarkdown,
  formatResultSetSqlInsert,
  formatResultSetSqlUpdate,
  sliceResultSetByRowRange,
} from '../../../shared/export-formatters';
import {
  analyzeEditableQueryTargets,
  compileResultGridMutations,
  computeRowPkSignature,
} from '../../../shared/result-edit-mapper';
import {
  classifyResultCellValue,
  computeAutoColumnWidths,
  computeFullFitColumnWidth,
  computeResultViewportHeight,
  computeSelectionAggregates,
  filterAndSortResultRows,
  formatCompactDataType,
  formatSqlInClause,
  getColumnTypeColor,
  NULL_FILTER_KEY,
  parseClipboardGridValues,
  toCellFilterKey,
  type ResultSortState,
  type ResultValueCategory,
} from '../../../shared/result-grid-utils';
import {
  formatGridDateValue,
  formatNullDisplayText,
  getGridBaseRowHeight,
  isDarkTheme as isDarkStudioTheme,
} from '../../../shared/ui-preferences';
import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  ConnectionEnvironment,
  DbDialect,
  RowLimitOption,
} from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import { applyObjectMutationsWithFallback } from '../utils/object-data-client';
import {
  buildResultGridCacheKey,
  getResultGridState,
  isRowLockedGeneratedKey,
  markRowLockedGeneratedKey,
  setResultGridState,
  type StagedResultInsertRow,
  type StagedTargetUpdateEntry,
} from '../utils/result-grid-state-cache';
import { classifyToolbarDensity, useElementWidth } from '../utils/use-element-width';
import { CellValueViewerModal } from './CellValueViewerModal';
import { FkLookupPopover } from './FkLookupPopover';
import { ResultCellContextMenu, type RowCopyFormat } from './ResultCellContextMenu';
import { ResultExportMenu } from './ResultExportMenu';
import { ResultChartView } from './ResultChartView';
import { ResultRecordView } from './ResultRecordView';
import { ResultSummaryView } from './ResultSummaryView';
import { ResultTextView } from './ResultTextView';
import { RowLimitControl } from './RowLimitControl';
import { SqlPreviewModal } from './SqlPreviewModal';

const GUTTER_WIDTH = 52;

function findCaseInsensitiveKey<T>(
  record: Record<string, T>,
  targetCol: string
): string | undefined {
  if (Object.prototype.hasOwnProperty.call(record, targetCol)) {
    return targetCol;
  }
  const lower = targetCol.toLowerCase();
  return Object.keys(record).find((k) => k.toLowerCase() === lower);
}

function parseInputToCellValue(rawText: string, dataType: string): CellValue {
  const dt = (dataType || '').toLowerCase();
  const trimmed = rawText.trim();
  if (/^(?:bit|bool|boolean)\b/.test(dt)) {
    if (/^(1|true|yes|y)$/i.test(trimmed)) return true;
    if (/^(0|false|no|n)$/i.test(trimmed)) return false;
  }
  if (
    /^(?:int|int2|int4|smallint|tinyint|mediumint|integer|float|float4|float8|double|real)\b/.test(
      dt
    ) &&
    /^-?\d+(?:\.\d+)?$/.test(trimmed) &&
    trimmed.length <= 15
  ) {
    const n = Number(trimmed);
    if (Number.isFinite(n)) return n;
  }
  return rawText;
}

function getValueColor(cat: ResultValueCategory, isDark: boolean): string {
  switch (cat) {
    case 'null':
      return 'var(--text-muted)';
    case 'number':
      return isDark ? '#7dd3c0' : '#0f6b50';
    case 'boolean':
      return isDark ? '#a8b5f8' : '#3f48ad';
    case 'date':
      return isDark ? '#e6c47a' : '#92570e';
    case 'json':
      return isDark ? '#86c7ed' : '#0369a1';
    case 'string':
      return 'var(--text-primary)';
  }
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const lower = text.toLowerCase();
  const qLower = q.toLowerCase();
  const idx = lower.indexOf(qLower);
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark
        className="rounded px-0.5"
        style={{
          backgroundColor: 'rgba(251, 191, 36, 0.28)',
          color: 'inherit',
        }}
      >
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

interface GridEditingState {
  kind: 'existing' | 'insert';
  origRowIdx?: number;
  pkSig?: string;
  keyValues?: Record<string, CellValue>;
  tempId?: string;
  colIdx: number;
  dbColName: string;
  text: string;
  anchorRect: DOMRect | null;
}

interface VirtualRowHandlers {
  getColWidth: (colIdx: number) => number;
  getEffectiveCellValue: (
    origRowIdx: number,
    colIdx: number
  ) => { val: CellValue; isEdited: boolean; origVal: CellValue };
  onGutterClick: (displayRowIdx: number, origRowIdx: number) => void;
  onGutterContextMenu: (e: React.MouseEvent, displayRowIdx: number, origRowIdx: number) => void;
  onCellMouseDown: (
    e: React.MouseEvent,
    displayRowIdx: number,
    visColPos: number,
    origRowIdx: number
  ) => void;
  onCellMouseEnter: (e: React.MouseEvent, displayRowIdx: number, visColPos: number) => void;
  onCellDoubleClick: (
    e: React.MouseEvent<HTMLDivElement>,
    origRowIdx: number,
    colIdx: number,
    val: CellValue,
    isLongOrMultiline: boolean,
    colMeta: ColumnMeta
  ) => void;
  onCellContextMenu: (
    e: React.MouseEvent,
    displayRowIdx: number,
    visColPos: number,
    origRowIdx: number,
    colIdx: number
  ) => void;
  onViewFullValue: (colMeta: ColumnMeta, val: CellValue) => void;
  onOpenFkPeek: (
    e: React.MouseEvent<HTMLButtonElement>,
    fk: NonNullable<ColumnMeta['foreignKey']>,
    val: CellValue
  ) => void;
  setEditingState: React.Dispatch<React.SetStateAction<GridEditingState | null>>;
  commitActiveEdit: (overrideValue?: CellValue) => void;
}

interface MemoizedVirtualRowProps {
  displayRowIdx: number;
  origRowIdx: number;
  virtualStart: number;
  virtualSize: number;
  isDeleted: boolean;
  isRowFocused: boolean;
  isGeneratedLocked: boolean;
  hasSigInfo: boolean;
  isOuterJoinedTarget: boolean;
  activeTargetId: string | null;
  editAnalysisColumns: Array<{ targetId?: string | null } | undefined>;
  isDark: boolean;
  wordWrap: boolean;
  selectionMinCol: number | null;
  selectionMaxCol: number | null;
  focusedVisColPos: number | null;
  editingState: GridEditingState | null;
  orderedVisibleColIndices: number[];
  enrichedColumns: ColumnMeta[];
  pinnedLeftOffsets: Map<number, number>;
  deferredFilter: string;
  gridDateFormat: Parameters<typeof formatGridDateValue>[1];
  language: string;
  nullText: string;
  canFkPeek: boolean;
  generatedKeyLockHint: string;
  readOnlyJoinRowNullKeyHint: string;
  resViewFullValueLabel: string;
  rowData: CellValue[];
  getColWidth: (colIdx: number) => number;
  rowChangesKey: unknown;
  handlersRef: React.RefObject<VirtualRowHandlers>;
}

const MemoizedVirtualRow = React.memo(function MemoizedVirtualRow({
  displayRowIdx,
  origRowIdx,
  virtualStart,
  virtualSize,
  isDeleted,
  isRowFocused,
  isGeneratedLocked,
  hasSigInfo,
  isOuterJoinedTarget,
  activeTargetId,
  editAnalysisColumns,
  isDark,
  wordWrap,
  selectionMinCol,
  selectionMaxCol,
  focusedVisColPos,
  editingState,
  orderedVisibleColIndices,
  enrichedColumns,
  pinnedLeftOffsets,
  deferredFilter,
  gridDateFormat,
  language,
  nullText,
  canFkPeek,
  generatedKeyLockHint,
  readOnlyJoinRowNullKeyHint,
  resViewFullValueLabel,
  rowData,
  getColWidth,
  handlersRef,
}: MemoizedVirtualRowProps): React.JSX.Element {
  const isZebra = displayRowIdx % 2 === 1;
  const baseRowBg = isDeleted
    ? 'rgba(226, 108, 132, 0.12)'
    : isRowFocused
      ? isDark
        ? 'rgba(91, 107, 224, 0.08)'
        : 'rgba(75, 85, 196, 0.05)'
      : isZebra
        ? isDark
          ? 'rgba(255, 255, 255, 0.018)'
          : 'rgba(15, 23, 42, 0.02)'
        : 'var(--bg-app)';

  const h = handlersRef.current;

  return (
    <div
      role="row"
      title={isGeneratedLocked ? generatedKeyLockHint : undefined}
      className="flex items-center border-b text-xs hover:bg-[var(--bg-hover)]"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: `${virtualSize}px`,
        transform: `translateY(${virtualStart}px)`,
        borderColor: 'var(--border-hairline)',
        backgroundColor: baseRowBg,
      }}
    >
      {/* Sticky Left Row Number Gutter */}
      <div
        onClick={() => h.onGutterClick(displayRowIdx, origRowIdx)}
        onContextMenu={(e) => h.onGutterContextMenu(e, displayRowIdx, origRowIdx)}
        className="sticky left-0 z-10 flex h-full shrink-0 cursor-pointer items-center justify-end border-r px-2.5 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
        style={{
          width: `${GUTTER_WIDTH}px`,
          backgroundColor: isRowFocused ? 'var(--bg-elevated)' : 'var(--bg-panel)',
          borderColor: 'var(--border-subtle)',
          color: isDeleted ? 'var(--status-err)' : 'var(--text-muted)',
        }}
      >
        {origRowIdx + 1}
      </div>

      {orderedVisibleColIndices.map((colIdx, visColPos) => {
        const colMeta = enrichedColumns[colIdx];
        const colWidth = getColWidth(colIdx);
        const pinnedLeft = pinnedLeftOffsets.get(colIdx);
        const isPinned = pinnedLeft !== undefined;
        const { val, isEdited, origVal } = h.getEffectiveCellValue(origRowIdx, colIdx);
        void rowData;
        const cat = classifyResultCellValue(val, colMeta.dataType);
        const isNum = cat === 'number';
        const isJson = cat === 'json';

        const inRange = Boolean(
          selectionMinCol !== null &&
            selectionMaxCol !== null &&
            visColPos >= selectionMinCol &&
            visColPos <= selectionMaxCol
        );
        const isPrimaryFocus = focusedVisColPos === visColPos;
        const isEditing = editingState?.colIdx === colIdx;

        const cellBg = isEdited
          ? 'rgba(251, 191, 36, 0.14)'
          : inRange
            ? 'var(--accent-soft)'
            : isPinned
              ? 'var(--bg-panel)'
              : undefined;

        const rawTextStr = val === null || val === undefined ? '' : String(val);
        const textStr =
          val !== null && val !== undefined && cat === 'date'
            ? formatGridDateValue(
                val,
                gridDateFormat,
                language === 'id' ? 'id-ID' : 'en-US'
              )
            : rawTextStr;
        const isLongOrMultiline =
          isJson || textStr.length > 80 || textStr.includes('\n');

        return (
          <div
            key={`c-${colIdx}`}
            role="gridcell"
            onMouseDown={(e) => h.onCellMouseDown(e, displayRowIdx, visColPos, origRowIdx)}
            onMouseEnter={(e) => h.onCellMouseEnter(e, displayRowIdx, visColPos)}
            onDoubleClick={(e) =>
              h.onCellDoubleClick(e, origRowIdx, colIdx, val, isLongOrMultiline, colMeta)
            }
            onContextMenu={(e) =>
              h.onCellContextMenu(e, displayRowIdx, visColPos, origRowIdx, colIdx)
            }
            title={
              isEdited
                ? `${origVal ?? 'NULL'} -> ${val ?? 'NULL'}`
                : !hasSigInfo &&
                    activeTargetId &&
                    editAnalysisColumns[colIdx]?.targetId === activeTargetId &&
                    isOuterJoinedTarget
                  ? readOnlyJoinRowNullKeyHint
                  : undefined
            }
            className={`group/cell flex h-full shrink-0 items-center border-r px-2.5 ${
              isDeleted ? 'line-through opacity-55' : ''
            }`}
            style={{
              width: `${colWidth}px`,
              position: isPinned ? 'sticky' : 'relative',
              left: isPinned ? `${pinnedLeft}px` : undefined,
              zIndex: isPinned ? 12 : undefined,
              borderColor: isPinned
                ? 'var(--border-strong)'
                : 'var(--border-hairline)',
              backgroundColor: cellBg,
              boxShadow: isPrimaryFocus
                ? 'inset 0 0 0 1.5px var(--btn-primary-border)'
                : undefined,
            }}
          >
            {isEditing && editingState ? (
              <div
                data-dbvolt-cell-editor="true"
                ref={(el) => {
                  if (el && !editingState.anchorRect) {
                    const rect = el.getBoundingClientRect();
                    h.setEditingState((prev) =>
                      prev && !prev.anchorRect ? { ...prev, anchorRect: rect } : prev
                    );
                  }
                }}
                className="flex w-full items-center gap-1"
              >
                <input
                  type="text"
                  autoFocus
                  onFocus={(e) => e.currentTarget.select()}
                  value={editingState.text}
                  onChange={(e) =>
                    h.setEditingState({
                      ...editingState,
                      text: e.target.value,
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      h.commitActiveEdit();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      h.setEditingState(null);
                    }
                  }}
                  onBlur={(e) => {
                    if (
                      (e.relatedTarget as HTMLElement | null)?.closest?.(
                        '[data-dbvolt-fk-popover="true"]'
                      )
                    ) {
                      return;
                    }
                    h.commitActiveEdit();
                  }}
                  className="min-w-0 flex-1 rounded px-1.5 py-0.5 text-xs focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--btn-primary-border)',
                    color: 'var(--text-primary)',
                  }}
                />
                {colMeta.nullable !== false && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      h.commitActiveEdit(null);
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
              <div
                className={`flex w-full min-w-0 items-center gap-1 ${
                  isNum && !colMeta.foreignKey
                    ? 'justify-end text-right'
                    : 'justify-between'
                }`}
              >
                {isEdited ? (
                  <div className="flex min-w-0 items-center gap-1 truncate">
                    <span
                      className="truncate text-[11px] line-through opacity-70"
                      style={{ color: 'var(--status-warn)' }}
                    >
                      {origVal === null ? nullText : String(origVal)}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>→</span>
                    <span
                      className="truncate font-semibold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {val === null ? nullText : String(val)}
                    </span>
                  </div>
                ) : val === null ? (
                  <span
                    className="rounded px-1 text-[10.5px] italic opacity-60"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {nullText}
                  </span>
                ) : (
                  <span
                    className={
                      wordWrap
                        ? 'whitespace-pre-wrap break-words line-clamp-3 leading-snug'
                        : 'truncate'
                    }
                    style={{ color: getValueColor(cat, isDark) }}
                  >
                    {renderHighlightedText(
                      wordWrap ? textStr : textStr.replace(/\r?\n/g, ' ↵ '),
                      deferredFilter
                    )}
                  </span>
                )}

                {/* Right Cell Micro-Actions (FK Jump / Pretty JSON & Long Text Viewer) */}
                {(colMeta.foreignKey || isLongOrMultiline) && val !== null && (
                  <span className="flex shrink-0 items-center gap-0.5">
                    {isLongOrMultiline && (
                      <button
                        type="button"
                        title={resViewFullValueLabel}
                        onClick={(e) => {
                          e.stopPropagation();
                          h.onViewFullValue(colMeta, val);
                        }}
                        className="rounded p-0.5 opacity-0 transition-opacity group-hover/cell:opacity-85 hover:!opacity-100 hover:bg-[var(--bg-active)]"
                        style={{ color: 'var(--accent-text)' }}
                      >
                        <Braces className="h-3 w-3" />
                      </button>
                    )}
                    {colMeta.foreignKey && canFkPeek && (
                      <button
                        type="button"
                        aria-label={`Jump to ${colMeta.foreignKey.referencedTable}.${colMeta.foreignKey.referencedColumn} = ${textStr}`}
                        title={`${colMeta.foreignKey.referencedSchema}.${colMeta.foreignKey.referencedTable} (${colMeta.foreignKey.referencedColumn})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          h.onOpenFkPeek(e, colMeta.foreignKey!, val);
                        }}
                        className="rounded p-0.5 opacity-75 transition-opacity hover:bg-[var(--bg-active)] hover:opacity-100"
                        style={{ color: 'var(--fk-link)' }}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});

export interface SmartResultGridProps {
  tabId: string;
  resultTabId: string | null;
  resultSet: BatchResultSet;
  fallbackSql: string;
  connectionId: string | null;
  database: string | null;
  dialect: DbDialect;
  environment?: ConnectionEnvironment;
  connectionName?: string;
  hasOpenTransaction: boolean;
  totalGrids: number;
  splitColumnMode?: boolean;
  resultsMaximized?: boolean;
  isUserResized?: boolean;
  rowLimit?: RowLimitOption;
  isRunning?: boolean;
  onChangeRowLimit?: (next: RowLimitOption) => void;
  onLoadMore?: () => Promise<void> | void;
  onDismiss: () => void;
  t: TranslationDictionary;
}

interface CellCoord {
  displayRowIdx: number;
  visColPos: number;
}

export function SmartResultGrid({
  tabId,
  resultTabId,
  resultSet,
  fallbackSql,
  connectionId,
  database,
  dialect,
  environment,
  connectionName,
  hasOpenTransaction,
  totalGrids,
  splitColumnMode = false,
  resultsMaximized = false,
  isUserResized = false,
  rowLimit,
  isRunning = false,
  onChangeRowLimit,
  onLoadMore,
  onDismiss,
  t,
}: SmartResultGridProps): React.JSX.Element {
  const theme = useWorkspaceStore((s) => s.theme);
  const language = useWorkspaceStore((s) => s.language);
  const fontScale = useWorkspaceStore((s) => s.fontScale);
  const gridNullDisplay = useWorkspaceStore((s) => s.gridNullDisplay);
  const gridRowDensity = useWorkspaceStore((s) => s.gridRowDensity);
  const gridWordWrapDefault = useWorkspaceStore((s) => s.gridWordWrapDefault);
  const gridDateFormat = useWorkspaceStore((s) => s.gridDateFormat);
  const columnsByTable = useWorkspaceStore((s) => s.columnsByTable);
  const schemaBundles = useWorkspaceStore((s) => s.schemaBundles);

  const loadColumns = useWorkspaceStore((s) => s.loadColumns);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const schemaBundleLoading = useWorkspaceStore((s) => s.schemaBundleLoading);
  const inspectGridRow = useWorkspaceStore((s) => s.inspectGridRow);
  const openForeignKeyPeek = useWorkspaceStore((s) => s.openForeignKeyPeek);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const patchTabResultSet = useWorkspaceStore((s) => s.patchTabResultSet);

  const isDark = isDarkStudioTheme(theme);
  const nullText = formatNullDisplayText(gridNullDisplay);
  const cacheKey = buildResultGridCacheKey(tabId, resultTabId, resultSet.index);
  const initialCached = useRef(getResultGridState(cacheKey)).current;

  const [collapsed, setCollapsed] = useState(false);
  const [quickFilter, setQuickFilter] = useState(() => initialCached?.quickFilter ?? '');
  const deferredFilter = useDeferredValue(quickFilter);
  const [showColumnFilters, setShowColumnFilters] = useState(
    () => initialCached?.showColumnFilters ?? false
  );
  const [columnFilters, setColumnFilters] = useState<Record<number, string>>(
    () => initialCached?.columnFilters ?? {}
  );
  const [columnChecklistFilters, setColumnChecklistFilters] = useState<Record<number, string[]>>(
    () => initialCached?.columnChecklistFilters ?? {}
  );
  const [checklistPopup, setChecklistPopup] = useState<{
    colIdx: number;
    x: number;
    y: number;
  } | null>(null);
  const [checklistSearch, setChecklistSearch] = useState('');
  const [checklistDraft, setChecklistDraft] = useState<Set<string>>(new Set());
  const checklistPopupRef = useRef<HTMLDivElement | null>(null);
  const deferredColumnFilters = useDeferredValue(columnFilters);
  const activeColumnFilterCount = useMemo(() => {
    const textKeys = Object.keys(columnFilters).filter((k) => columnFilters[Number(k)]?.trim());
    const setKeys = Object.keys(columnChecklistFilters);
    return new Set([...textKeys, ...setKeys]).size;
  }, [columnChecklistFilters, columnFilters]);
  const [sort, setSort] = useState<ResultSortState>(() => initialCached?.sort ?? null);

  const autoWidths = useMemo(
    () => computeAutoColumnWidths(resultSet.columns, resultSet.rows),
    [resultSet.columns, resultSet.rows]
  );

  const [customWidths, setCustomWidths] = useState<Record<number, number>>(
    () => initialCached?.columnWidths ?? {}
  );
  const [pinnedColIndices, setPinnedColIndices] = useState<number[]>(
    () => initialCached?.pinnedColIndices ?? []
  );
  const [hiddenColIndices, setHiddenColIndices] = useState<number[]>(
    () => initialCached?.hiddenColIndices ?? []
  );
  const [colHeaderCtxMenu, setColHeaderCtxMenu] = useState<{
    x: number;
    y: number;
    colIdx: number;
  } | null>(null);
  const [rowGutterCtxMenu, setRowGutterCtxMenu] = useState<{
    x: number;
    y: number;
    displayRowIdx: number;
    origRowIdx: number;
  } | null>(null);

  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(
    () => initialCached?.selectedTargetId ?? null
  );
  const [virtualKeyColsByTarget, setVirtualKeyColsByTarget] = useState<
    Record<string, string[]>
  >(() => initialCached?.virtualKeyColsByTarget ?? {});
  const [stagedUpdatesByTarget, setStagedUpdatesByTarget] = useState<
    Record<string, Record<string, StagedTargetUpdateEntry>>
  >(() => initialCached?.stagedUpdatesByTarget ?? {});
  const [stagedDeletesByTarget, setStagedDeletesByTarget] = useState<
    Record<string, Record<string, Record<string, CellValue>>>
  >(() => initialCached?.stagedDeletesByTarget ?? {});
  const [stagedInserts, setStagedInserts] = useState<StagedResultInsertRow[]>(
    () => initialCached?.stagedInserts ?? []
  );

  // Selection & inline editing state
  const [anchorCell, setAnchorCell] = useState<CellCoord | null>(null);
  const [focusCell, setFocusCell] = useState<CellCoord | null>(null);
  const [isDraggingSelect, setIsDraggingSelect] = useState(false);
  const [selectedDraftTempId, setSelectedDraftTempId] = useState<string | null>(null);

  const [editingState, setEditingState] = useState<GridEditingState | null>(null);

  const [colPickerOpen, setColPickerOpen] = useState(false);
  const [vkOpen, setVkOpen] = useState(false);
  const [previewStatements, setPreviewStatements] = useState<string[] | null>(null);
  const [gridError, setGridError] = useState<string | null>(null);
  const [mutationStatus, setMutationStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const statusTimerRef = useRef<number | null>(null);

  const showMutationStatus = useCallback((status: { ok: boolean; text: string }) => {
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
  }, []);

  const [cellCtxMenu, setCellCtxMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    origRowIdx: number;
    displayRowIdx: number;
    colIdx: number;
  } | null>(null);

  const [viewerCell, setViewerCell] = useState<{
    columnName: string;
    dataType: string;
    value: CellValue;
  } | null>(null);

  const [fillModal, setFillModal] = useState<{
    colIdx: number;
    dbColName: string;
    targetCells: Array<{ sig: string; keyValues: Record<string, CellValue>; origVal: CellValue }>;
    valueText: string;
  } | null>(null);

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const toolbarWidth = useElementWidth(toolbarRef, 960);
  const toolbarDensity = classifyToolbarDensity(toolbarWidth, {
    mediumBelow: 1220,
    compactBelow: 880,
  });

  const scrollParentRef = useRef<HTMLDivElement | null>(null);
  const scrollPosRef = useRef<{ top: number; left: number }>({
    top: initialCached?.scrollTop ?? 0,
    left: initialCached?.scrollLeft ?? 0,
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const lastAutoLoadRowsRef = useRef<number>(-1);

  useEffect(() => {
    lastAutoLoadRowsRef.current = -1;
  }, [resultSet]);

  const triggerLoadMore = useCallback(() => {
    if (!onLoadMore || loadingMore || isRunning || !resultSet.truncated || !rowLimit) {
      return;
    }
    setLoadingMore(true);
    void Promise.resolve(onLoadMore())
      .catch(() => {
        lastAutoLoadRowsRef.current = -1;
      })
      .finally(() => {
        setLoadingMore(false);
      });
  }, [onLoadMore, loadingMore, isRunning, resultSet.truncated, rowLimit]);
  const viewportWidth = useElementWidth(scrollParentRef, 720, !collapsed);
  const colPickerRef = useRef<HTMLDivElement | null>(null);
  const vkRef = useRef<HTMLDivElement | null>(null);

  // Sync persisted state to cache so tab switches (`Open Patch SQL`) never lose staged work
  useEffect(() => {
    setResultGridState(cacheKey, {
      columnWidths: customWidths,
      pinnedColIndices,
      hiddenColIndices,
      sort,
      quickFilter,
      selectedTargetId,
      virtualKeyColsByTarget,
      stagedUpdatesByTarget,
      stagedDeletesByTarget,
      stagedInserts,
      scrollTop: scrollPosRef.current.top,
      scrollLeft: scrollPosRef.current.left,
      showColumnFilters,
      columnFilters,
      columnChecklistFilters,
    });
  }, [
    cacheKey,
    columnChecklistFilters,
    columnFilters,
    customWidths,
    hiddenColIndices,
    pinnedColIndices,
    quickFilter,
    selectedTargetId,
    showColumnFilters,
    sort,
    stagedDeletesByTarget,
    stagedInserts,
    stagedUpdatesByTarget,
    virtualKeyColsByTarget,
  ]);

  useEffect(() => {
    const savedTop = initialCached?.scrollTop ?? 0;
    const savedLeft = initialCached?.scrollLeft ?? 0;
    if (savedTop > 0 || savedLeft > 0) {
      requestAnimationFrame(() => {
        const el = scrollParentRef.current;
        if (el) {
          el.scrollTop = savedTop;
          el.scrollLeft = savedLeft;
        }
      });
    }
    return () => {
      const existing = getResultGridState(cacheKey);
      if (existing) {
        setResultGridState(cacheKey, {
          ...existing,
          scrollTop: scrollPosRef.current.top,
          scrollLeft: scrollPosRef.current.left,
        });
      }
    };
  }, [cacheKey, initialCached?.scrollLeft, initialCached?.scrollTop]);

  useEffect(() => {
    const onWindowMouseUp = (): void => setIsDraggingSelect(false);
    window.addEventListener('mouseup', onWindowMouseUp);
    window.addEventListener('blur', onWindowMouseUp);
    return () => {
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('blur', onWindowMouseUp);
    };
  }, []);

  useEffect(() => {
    if (!colPickerOpen && !vkOpen) return;
    const onDown = (e: MouseEvent): void => {
      if (colPickerRef.current && !colPickerRef.current.contains(e.target as Node)) {
        setColPickerOpen(false);
      }
      if (vkRef.current && !vkRef.current.contains(e.target as Node)) {
        setVkOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [colPickerOpen, vkOpen]);

  const effectiveSql = resultSet.executedSql || fallbackSql || '';
  const effectiveDb =
    database || (dialect === 'sqlite' ? 'main' : resultSet.sourceTable?.schema || '');

  // Pre-discover candidate FROM/JOIN targets so we can fetch missing catalog column metadata
  const preliminaryAnalysis = useMemo(
    () =>
      analyzeEditableQueryTargets({
        sql: effectiveSql,
        dialect,
        activeDatabase: effectiveDb,
        resultColumns: resultSet.columns,
      }),
    [dialect, effectiveDb, effectiveSql, resultSet.columns]
  );

  useEffect(() => {
    if (!connectionId || preliminaryAnalysis.targets.length === 0) return;
    for (const tgt of preliminaryAnalysis.targets) {
      const dbName = tgt.database || effectiveDb;
      if (!dbName) continue;
      const tblKey = `${connectionId}::${dbName}::${tgt.schema}::${tgt.table}`;
      if (!columnsByTable[tblKey]) {
        void loadColumns(connectionId, dbName, tgt.schema, tgt.table);
      }
      const bundleKey = `${connectionId}::${dbName}`;
      if (!schemaBundles[bundleKey] && !schemaBundleLoading[bundleKey]) {
        void loadSchemaBundle(connectionId, dbName);
      }
    }
  }, [
    columnsByTable,
    connectionId,
    effectiveDb,
    loadColumns,
    loadSchemaBundle,
    preliminaryAnalysis.targets,
    schemaBundleLoading,
    schemaBundles,
  ]);

  const { catalogByTargetId, viewTargetIds } = useMemo(() => {
    const byTarget: Record<string, ColumnMeta[]> = {};
    const views = new Set<string>();
    if (!connectionId) return { catalogByTargetId: byTarget, viewTargetIds: views };

    for (const tgt of preliminaryAnalysis.targets) {
      const dbName = tgt.database || effectiveDb;
      const tblKey = `${connectionId}::${dbName}::${tgt.schema}::${tgt.table}`;
      const loaded = columnsByTable[tblKey];
      if (loaded && loaded.length > 0) {
        byTarget[tgt.id] = loaded;
      }
      const bundle = schemaBundles[`${connectionId}::${dbName}`];
      if (bundle) {
        const objHit = bundle.objects.find(
          (o) =>
            o.name.toLowerCase() === tgt.table.toLowerCase() &&
            (dialect === 'sqlite' || o.schema.toLowerCase() === tgt.schema.toLowerCase())
        );
        if (objHit?.kind === 'view') {
          views.add(tgt.id);
        } else if (!byTarget[tgt.id] && objHit && objHit.columns.length > 0) {
          byTarget[tgt.id] = objHit.columns;
        }
      }
    }
    return { catalogByTargetId: byTarget, viewTargetIds: views };
  }, [
    columnsByTable,
    connectionId,
    dialect,
    effectiveDb,
    preliminaryAnalysis.targets,
    schemaBundles,
  ]);

  const editAnalysis = useMemo(
    () =>
      analyzeEditableQueryTargets({
        sql: effectiveSql,
        dialect,
        activeDatabase: effectiveDb,
        resultColumns: resultSet.columns,
        catalogColumnsByTargetId: catalogByTargetId,
        viewTargetIds,
      }),
    [catalogByTargetId, dialect, effectiveDb, effectiveSql, resultSet.columns, viewTargetIds]
  );

  const editableTargets = useMemo(
    () => editAnalysis.targets.filter((tgt) => !tgt.readOnlyReason),
    [editAnalysis.targets]
  );

  const activeTarget = useMemo(() => {
    if (editableTargets.length === 0) return null;
    if (selectedTargetId) {
      const hit = editableTargets.find((tgt) => tgt.id === selectedTargetId);
      if (hit) return hit;
    }
    return editableTargets[0];
  }, [editableTargets, selectedTargetId]);

  // Enrich result columns with catalog PK / FK / nullable / computed metadata from their mapped table!
  const enrichedColumns = useMemo((): ColumnMeta[] => {
    return resultSet.columns.map((rc, colIdx) => {
      const lin = editAnalysis.columns[colIdx];
      if (!lin?.targetId || !lin.dbColumnName) return rc;
      const catCols = catalogByTargetId[lin.targetId];
      const catHit = catCols?.find(
        (c) => c.name.toLowerCase() === lin.dbColumnName!.toLowerCase()
      );
      if (!catHit) return rc;
      return {
        ...rc,
        nullable: rc.nullable ?? catHit.nullable,
        isPrimaryKey: catHit.isPrimaryKey ?? rc.isPrimaryKey,
        isAutoIncrement: catHit.isAutoIncrement ?? rc.isAutoIncrement,
        isComputed: catHit.isComputed ?? rc.isComputed,
        defaultValue: catHit.defaultValue ?? rc.defaultValue,
        foreignKey: rc.foreignKey ?? catHit.foreignKey,
      };
    });
  }, [catalogByTargetId, editAnalysis.columns, resultSet.columns]);

  // Determine key columns for activeTarget (formal PK projected in SELECT, or user Virtual Key)
  const activeTargetProjectedCols = useMemo(() => {
    if (!activeTarget) return [];
    return editAnalysis.columns
      .filter((cl) => cl.targetId === activeTarget.id && Boolean(cl.dbColumnName))
      .map((cl) => ({
        colIdx: cl.colIdx,
        dbColName: cl.dbColumnName!,
        meta: enrichedColumns[cl.colIdx],
      }));
  }, [activeTarget, editAnalysis.columns, enrichedColumns]);

  const activeTargetCatalogCols = activeTarget
    ? catalogByTargetId[activeTarget.id] ?? []
    : [];

  const formalProjectedPkDbCols = useMemo(() => {
    if (!activeTarget) return [];
    const catPks = activeTargetCatalogCols
      .filter((c) => c.isPrimaryKey)
      .map((c) => c.name);
    if (catPks.length > 0) {
      // Every composite PK column of the table must be projected in SELECT!
      const allProjected = catPks.every((pk) =>
        activeTargetProjectedCols.some(
          (p) => p.dbColName.toLowerCase() === pk.toLowerCase()
        )
      );
      return allProjected ? catPks : [];
    }
    return activeTargetProjectedCols
      .filter((p) => p.meta?.isPrimaryKey)
      .map((p) => p.dbColName);
  }, [activeTarget, activeTargetCatalogCols, activeTargetProjectedCols]);

  const activeVirtualKeyCols = activeTarget
    ? virtualKeyColsByTarget[activeTarget.id] ?? []
    : [];
  const formalPkMode = formalProjectedPkDbCols.length > 0;
  const effectiveKeyDbCols = formalPkMode ? formalProjectedPkDbCols : activeVirtualKeyCols;
  const canMutateTargetRows = Boolean(
    connectionId && activeTarget && effectiveKeyDbCols.length > 0
  );
  const isSingleTableQuery = editAnalysis.targets.length === 1 && Boolean(activeTarget);

  // Ordered visible columns: pinned first, then unpinned
  const hiddenSet = useMemo(() => new Set(hiddenColIndices), [hiddenColIndices]);
  const pinnedSet = useMemo(() => new Set(pinnedColIndices), [pinnedColIndices]);

  const orderedVisibleColIndices = useMemo(() => {
    const allVisible = enrichedColumns
      .map((_, idx) => idx)
      .filter((idx) => !hiddenSet.has(idx));
    const pinned = pinnedColIndices.filter((idx) => !hiddenSet.has(idx) && idx < enrichedColumns.length);
    const unpinned = allVisible.filter((idx) => !pinnedSet.has(idx));
    return [...pinned, ...unpinned];
  }, [enrichedColumns, hiddenSet, pinnedColIndices, pinnedSet]);

  const getColWidth = useCallback(
    (colIdx: number): number => customWidths[colIdx] ?? autoWidths[colIdx] ?? 140,
    [autoWidths, customWidths]
  );

  const pinnedLeftOffsets = useMemo(() => {
    const map = new Map<number, number>();
    let offset = GUTTER_WIDTH;
    for (const colIdx of orderedVisibleColIndices) {
      if (!pinnedSet.has(colIdx)) break;
      map.set(colIdx, offset);
      offset += getColWidth(colIdx);
    }
    return map;
  }, [getColWidth, orderedVisibleColIndices, pinnedSet]);

  const filteredRowIndices = useMemo(
    () =>
      filterAndSortResultRows(
        resultSet.rows,
        orderedVisibleColIndices,
        enrichedColumns,
        deferredFilter,
        sort,
        deferredColumnFilters,
        columnChecklistFilters
      ),
    [
      columnChecklistFilters,
      deferredColumnFilters,
      deferredFilter,
      enrichedColumns,
      orderedVisibleColIndices,
      resultSet.rows,
      sort,
    ]
  );

  const pkSigByOrigRow = useMemo(() => {
    const map = new Map<number, { signature: string; keyValues: Record<string, CellValue> }>();
    if (!activeTarget || effectiveKeyDbCols.length === 0) return map;
    for (let rIdx = 0; rIdx < resultSet.rows.length; rIdx++) {
      if (isRowLockedGeneratedKey(resultSet.rows[rIdx])) continue;
      const sig = computeRowPkSignature({
        row: resultSet.rows[rIdx],
        targetId: activeTarget.id,
        keyDbColumns: effectiveKeyDbCols,
        formalPkMode,
        columnsLineage: editAnalysis.columns,
      });
      if (sig) map.set(rIdx, sig);
    }
    return map;
  }, [
    activeTarget,
    editAnalysis.columns,
    effectiveKeyDbCols,
    formalPkMode,
    resultSet.rows,
  ]);

  const activeTargetUpdates = activeTarget
    ? stagedUpdatesByTarget[activeTarget.id] ?? {}
    : {};
  const activeTargetDeletes = activeTarget
    ? stagedDeletesByTarget[activeTarget.id] ?? {}
    : {};

  const getEffectiveCellValue = useCallback(
    (origRowIdx: number, colIdx: number): { val: CellValue; isEdited: boolean; origVal: CellValue } => {
      const origVal = resultSet.rows[origRowIdx]?.[colIdx] ?? null;
      if (!activeTarget) return { val: origVal, isEdited: false, origVal };
      const lin = editAnalysis.columns[colIdx];
      if (!lin || lin.targetId !== activeTarget.id || !lin.dbColumnName) {
        return { val: origVal, isEdited: false, origVal };
      }
      const sigInfo = pkSigByOrigRow.get(origRowIdx);
      if (!sigInfo) return { val: origVal, isEdited: false, origVal };
      const upd = activeTargetUpdates[sigInfo.signature];
      if (upd) {
        const matchedKey = findCaseInsensitiveKey(upd.changesByDbCol, lin.dbColumnName);
        if (matchedKey !== undefined) {
          return {
            val: upd.changesByDbCol[matchedKey],
            isEdited: true,
            origVal,
          };
        }
      }
      return { val: origVal, isEdited: false, origVal };
    },
    [activeTarget, activeTargetUpdates, editAnalysis.columns, pkSigByOrigRow, resultSet.rows]
  );

  const pendingTargetChangeCount = useMemo(() => {
    const updCount = Object.entries(activeTargetUpdates).filter(
      ([sig, entry]) =>
        !activeTargetDeletes[sig] && Object.keys(entry.changesByDbCol).length > 0
    ).length;
    const delCount = Object.keys(activeTargetDeletes).length;
    const insCount = isSingleTableQuery ? stagedInserts.length : 0;
    return updCount + delCount + insCount;
  }, [activeTargetDeletes, activeTargetUpdates, isSingleTableQuery, stagedInserts.length]);

  const [wordWrap, setWordWrap] = useState(gridWordWrapDefault);
  const [viewMode, setViewMode] = useState<'grid' | 'record' | 'text' | 'chart' | 'summary'>('grid');

  useEffect(() => {
    setWordWrap(gridWordWrapDefault);
  }, [gridWordWrapDefault]);

  const baseRowHeight = getGridBaseRowHeight(fontScale, gridRowDensity);
  const rowHeight = wordWrap ? baseRowHeight * 2 + 12 : baseRowHeight;

  const rowVirtualizer = useVirtualizer({
    count: filteredRowIndices.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => rowHeight,
    overscan: 6,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowHeight, rowVirtualizer]);

  // Normalized rectangular cell selection bounds
  const selectionBounds = useMemo(() => {
    if (!anchorCell || !focusCell) return null;
    const minRow = Math.min(anchorCell.displayRowIdx, focusCell.displayRowIdx);
    const maxRow = Math.max(anchorCell.displayRowIdx, focusCell.displayRowIdx);
    const minCol = Math.min(anchorCell.visColPos, focusCell.visColPos);
    const maxCol = Math.max(anchorCell.visColPos, focusCell.visColPos);
    return { minRow, maxRow, minCol, maxCol };
  }, [anchorCell, focusCell]);

  const selectedAggregates = useMemo(() => {
    if (!selectionBounds) return null;
    const cellCount =
      (selectionBounds.maxRow - selectionBounds.minRow + 1) *
      (selectionBounds.maxCol - selectionBounds.minCol + 1);
    if (cellCount < 2 || cellCount > 25000) return null;

    const vals: CellValue[] = [];
    for (let r = selectionBounds.minRow; r <= selectionBounds.maxRow; r++) {
      const origIdx = filteredRowIndices[r];
      if (origIdx === undefined) continue;
      for (let c = selectionBounds.minCol; c <= selectionBounds.maxCol; c++) {
        const colIdx = orderedVisibleColIndices[c];
        if (colIdx === undefined) continue;
        vals.push(getEffectiveCellValue(origIdx, colIdx).val);
      }
    }
    return computeSelectionAggregates(vals);
  }, [
    filteredRowIndices,
    getEffectiveCellValue,
    orderedVisibleColIndices,
    selectionBounds,
  ]);

  const isCellEditable = useCallback(
    (origRowIdx: number, colIdx: number): boolean => {
      if (!canMutateTargetRows || !activeTarget) return false;
      if (isRowLockedGeneratedKey(resultSet.rows[origRowIdx])) return false;
      const sigInfo = pkSigByOrigRow.get(origRowIdx);
      if (!sigInfo || activeTargetDeletes[sigInfo.signature]) return false;
      const lin = editAnalysis.columns[colIdx];
      if (!lin || lin.targetId !== activeTarget.id || !lin.dbColumnName || lin.readOnlyReason) {
        return false;
      }
      if (enrichedColumns[colIdx]?.isComputed) return false;
      return true;
    },
    [
      activeTarget,
      activeTargetDeletes,
      canMutateTargetRows,
      editAnalysis.columns,
      enrichedColumns,
      pkSigByOrigRow,
      resultSet.rows,
    ]
  );

  const stageSingleCellUpdate = useCallback(
    (
      targetId: string,
      sigInfo: { signature: string; keyValues: Record<string, CellValue> },
      dbColName: string,
      origVal: CellValue,
      nextVal: CellValue
    ) => {
      setStagedUpdatesByTarget((prev) => {
        const bySig = { ...(prev[targetId] ?? {}) };
        const curEntry = bySig[sigInfo.signature] ?? {
          keyValues: sigInfo.keyValues,
          changesByDbCol: {},
        };
        const nextChanges = { ...curEntry.changesByDbCol };
        const existingKey = findCaseInsensitiveKey(nextChanges, dbColName);
        if (existingKey && existingKey !== dbColName) {
          delete nextChanges[existingKey];
        }
        if (nextVal === origVal) {
          delete nextChanges[dbColName];
        } else {
          nextChanges[dbColName] = nextVal;
        }
        if (Object.keys(nextChanges).length === 0) {
          delete bySig[sigInfo.signature];
        } else {
          bySig[sigInfo.signature] = {
            keyValues: sigInfo.keyValues,
            changesByDbCol: nextChanges,
          };
        }
        return { ...prev, [targetId]: bySig };
      });
    },
    []
  );

  const commitActiveEdit = useCallback(
    (overrideVal?: CellValue) => {
      if (!editingState || !activeTarget) {
        setEditingState(null);
        return;
      }
      const colMeta = enrichedColumns[editingState.colIdx];
      const nextVal =
        overrideVal !== undefined
          ? overrideVal
          : parseInputToCellValue(editingState.text, colMeta?.dataType ?? '');

      if (editingState.kind === 'insert' && editingState.tempId) {
        const tempId = editingState.tempId;
        setStagedInserts((prev) =>
          prev.map((ins) =>
            ins.tempId === tempId
              ? {
                  ...ins,
                  valuesByDbCol: {
                    ...ins.valuesByDbCol,
                    [editingState.dbColName]: nextVal,
                  },
                }
              : ins
          )
        );
      } else if (
        editingState.kind === 'existing' &&
        editingState.origRowIdx !== undefined &&
        editingState.pkSig &&
        editingState.keyValues
      ) {
        const origVal = resultSet.rows[editingState.origRowIdx]?.[editingState.colIdx] ?? null;
        stageSingleCellUpdate(
          activeTarget.id,
          { signature: editingState.pkSig, keyValues: editingState.keyValues },
          editingState.dbColName,
          origVal,
          nextVal
        );
      }
      setEditingState(null);
    },
    [activeTarget, editingState, enrichedColumns, resultSet.rows, stageSingleCellUpdate]
  );

  const startEditingExistingCell = useCallback(
    (origRowIdx: number, colIdx: number, anchorEl?: HTMLElement | null) => {
      if (!isCellEditable(origRowIdx, colIdx) || !activeTarget) return;
      const sigInfo = pkSigByOrigRow.get(origRowIdx);
      const lin = editAnalysis.columns[colIdx];
      if (!sigInfo || !lin?.dbColumnName) return;
      const current = getEffectiveCellValue(origRowIdx, colIdx).val;
      setEditingState({
        kind: 'existing',
        origRowIdx,
        pkSig: sigInfo.signature,
        keyValues: sigInfo.keyValues,
        colIdx,
        dbColName: lin.dbColumnName,
        text: current === null ? '' : String(current),
        anchorRect: anchorEl ? anchorEl.getBoundingClientRect() : null,
      });
    },
    [
      activeTarget,
      editAnalysis.columns,
      getEffectiveCellValue,
      isCellEditable,
      pkSigByOrigRow,
    ]
  );

  const rowHandlersRef = useRef<VirtualRowHandlers>(null as unknown as VirtualRowHandlers);
  rowHandlersRef.current = {
    getColWidth,
    getEffectiveCellValue,
    onGutterClick: (displayRowIdx, origRowIdx) => {
      setSelectedDraftTempId(null);
      setAnchorCell({ displayRowIdx, visColPos: 0 });
      setFocusCell({
        displayRowIdx,
        visColPos: Math.max(0, orderedVisibleColIndices.length - 1),
      });
      inspectGridRow({
        columns: enrichedColumns,
        row: resultSet.rows[origRowIdx],
        rowIndex: origRowIdx + 1,
        tableLabel: labelTable,
      });
    },
    onGutterContextMenu: (e, displayRowIdx, origRowIdx) => {
      e.preventDefault();
      e.stopPropagation();
      setSelectedDraftTempId(null);
      const alreadyInMultiRow =
        selectionBounds !== null &&
        selectionBounds.maxRow > selectionBounds.minRow &&
        displayRowIdx >= selectionBounds.minRow &&
        displayRowIdx <= selectionBounds.maxRow;
      if (!alreadyInMultiRow) {
        setAnchorCell({ displayRowIdx, visColPos: 0 });
        setFocusCell({
          displayRowIdx,
          visColPos: Math.max(0, orderedVisibleColIndices.length - 1),
        });
      }
      setRowGutterCtxMenu({ x: e.clientX, y: e.clientY, displayRowIdx, origRowIdx });
    },
    onCellMouseDown: (e, displayRowIdx, visColPos, origRowIdx) => {
      if (e.button !== 0 || editingState) return;
      setSelectedDraftTempId(null);
      const coord = { displayRowIdx, visColPos };
      if (e.shiftKey && anchorCell) {
        setFocusCell(coord);
      } else {
        setAnchorCell(coord);
        setFocusCell(coord);
        setIsDraggingSelect(true);
      }
      inspectGridRow({
        columns: enrichedColumns,
        row: resultSet.rows[origRowIdx],
        rowIndex: origRowIdx + 1,
        tableLabel: labelTable,
      });
    },
    onCellMouseEnter: (e, displayRowIdx, visColPos) => {
      if (!isDraggingSelect) return;
      if ((e.buttons & 1) === 0) {
        setIsDraggingSelect(false);
        return;
      }
      setFocusCell({ displayRowIdx, visColPos });
    },
    onCellDoubleClick: (e, origRowIdx, colIdx, val, isLongOrMultiline, colMeta) => {
      if (isCellEditable(origRowIdx, colIdx)) {
        startEditingExistingCell(origRowIdx, colIdx, e.currentTarget);
      } else if (isLongOrMultiline) {
        setViewerCell({
          columnName: colMeta.name,
          dataType: colMeta.dataType,
          value: val,
        });
      }
    },
    onCellContextMenu: (e, displayRowIdx, visColPos, origRowIdx, colIdx) => {
      e.preventDefault();
      const coord = { displayRowIdx, visColPos };
      const inRange = Boolean(
        selectionBounds &&
          displayRowIdx >= selectionBounds.minRow &&
          displayRowIdx <= selectionBounds.maxRow &&
          visColPos >= selectionBounds.minCol &&
          visColPos <= selectionBounds.maxCol
      );
      if (!inRange) {
        setAnchorCell(coord);
        setFocusCell(coord);
      }
      setCellCtxMenu({
        open: true,
        x: e.clientX,
        y: e.clientY,
        origRowIdx,
        displayRowIdx,
        colIdx,
      });
    },
    onViewFullValue: (colMeta, val) => {
      setViewerCell({
        columnName: colMeta.name,
        dataType: colMeta.dataType,
        value: val,
      });
    },
    onOpenFkPeek: (e, fk, val) => {
      if (!connectionId || !effectiveDb) return;
      const rect = e.currentTarget.getBoundingClientRect();
      void openForeignKeyPeek({
        connectionId,
        database: activeTarget?.database || effectiveDb,
        fk,
        value: val,
        anchor: { x: rect.left, y: rect.bottom + 6 },
      });
    },
    setEditingState,
    commitActiveEdit,
  };

  const handleHeaderResizeStart = (e: React.MouseEvent, colIdx: number): void => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = getColWidth(colIdx);

    const onMove = (ev: MouseEvent): void => {
      const nextW = Math.max(56, Math.min(680, startW + (ev.clientX - startX)));
      setCustomWidths((prev) => ({ ...prev, [colIdx]: nextW }));
    };
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleHeaderResizeAutoFit = (e: React.MouseEvent, colIdx: number): void => {
    e.preventDefault();
    e.stopPropagation();
    const fit = computeFullFitColumnWidth(enrichedColumns[colIdx], resultSet.rows, colIdx);
    setCustomWidths((prev) => ({ ...prev, [colIdx]: fit }));
  };

  const handleToggleSort = (colIdx: number): void => {
    setSort((prev) => {
      if (!prev || prev.colIdx !== colIdx) return { colIdx, dir: 'asc' };
      if (prev.dir === 'asc') return { colIdx, dir: 'desc' };
      return null;
    });
  };

  const handleTogglePinColumn = (colIdx: number): void => {
    setPinnedColIndices((prev) =>
      prev.includes(colIdx) ? prev.filter((c) => c !== colIdx) : [...prev, colIdx]
    );
  };

  const handleAddRow = (): void => {
    if (!isSingleTableQuery || !activeTarget) return;
    const tempId = `rins-${Date.now()}-${stagedInserts.length + 1}`;
    setStagedInserts((prev) => [{ tempId, valuesByDbCol: {} }, ...prev]);
    setSelectedDraftTempId(tempId);
    const firstEditable = orderedVisibleColIndices.find((cIdx) => {
      const col = enrichedColumns[cIdx];
      const lin = editAnalysis.columns[cIdx];
      return (
        lin?.targetId === activeTarget.id &&
        Boolean(lin.dbColumnName) &&
        !col?.isAutoIncrement &&
        !col?.isComputed
      );
    });
    if (firstEditable !== undefined) {
      const dbColName = editAnalysis.columns[firstEditable].dbColumnName!;
      setEditingState({
        kind: 'insert',
        tempId,
        colIdx: firstEditable,
        dbColName,
        text: '',
        anchorRect: null,
      });
    }
  };

  const handleDuplicateRow = (origRowIdx: number): void => {
    if (!isSingleTableQuery || !activeTarget) return;
    const valuesByDbCol: Record<string, CellValue> = {};
    enrichedColumns.forEach((col, cIdx) => {
      const lin = editAnalysis.columns[cIdx];
      if (
        lin?.targetId !== activeTarget.id ||
        !lin.dbColumnName ||
        col.isAutoIncrement ||
        col.isComputed
      ) {
        return;
      }
      valuesByDbCol[lin.dbColumnName] = getEffectiveCellValue(origRowIdx, cIdx).val;
    });
    const tempId = `rins-${Date.now()}-${stagedInserts.length + 1}`;
    setStagedInserts((prev) => [{ tempId, valuesByDbCol }, ...prev]);
    setSelectedDraftTempId(tempId);
    scrollParentRef.current?.scrollTo({ top: 0 });
  };

  const handleToggleDeleteSelectedRow = (): void => {
    if (selectedDraftTempId) {
      setStagedInserts((prev) => prev.filter((r) => r.tempId !== selectedDraftTempId));
      setSelectedDraftTempId(null);
      return;
    }
    if (!focusCell || !activeTarget || !canMutateTargetRows) return;
    const origRowIdx = filteredRowIndices[focusCell.displayRowIdx];
    if (origRowIdx === undefined || isRowLockedGeneratedKey(resultSet.rows[origRowIdx])) return;
    const sigInfo = pkSigByOrigRow.get(origRowIdx);
    if (!sigInfo) return;

    setStagedDeletesByTarget((prev) => {
      const cur = { ...(prev[activeTarget.id] ?? {}) };
      if (cur[sigInfo.signature]) {
        delete cur[sigInfo.signature];
      } else {
        cur[sigInfo.signature] = sigInfo.keyValues;
      }
      return { ...prev, [activeTarget.id]: cur };
    });
  };

  const handleDiscardTargetChanges = (): void => {
    if (!activeTarget) return;
    setStagedUpdatesByTarget((prev) => {
      const next = { ...prev };
      delete next[activeTarget.id];
      return next;
    });
    setStagedDeletesByTarget((prev) => {
      const next = { ...prev };
      delete next[activeTarget.id];
      return next;
    });
    if (isSingleTableQuery) {
      setStagedInserts([]);
    }
    setEditingState(null);
    setGridError(null);
  };

  const compileCurrentStatements = useCallback((): string[] => {
    if (!activeTarget) return [];
    return compileResultGridMutations({
      dialect,
      activeDatabase: effectiveDb,
      target: activeTarget,
      targetCatalogColumns: activeTargetCatalogCols,
      keyDbColumns: effectiveKeyDbCols,
      formalPkMode,
      stagedUpdatesBySignature: activeTargetUpdates,
      stagedDeleteSignatures: activeTargetDeletes,
      stagedInserts: isSingleTableQuery ? [...stagedInserts].reverse() : [],
    });
  }, [
    activeTarget,
    activeTargetCatalogCols,
    activeTargetDeletes,
    activeTargetUpdates,
    dialect,
    effectiveDb,
    effectiveKeyDbCols,
    formalPkMode,
    isSingleTableQuery,
    stagedInserts,
  ]);

  const handleOpenPortablePatchSql = (): void => {
    try {
      const stmts = compileCurrentStatements();
      if (stmts.length === 0 || !activeTarget) return;
      const header = `-- Portable SQL Patch for ${activeTarget.schema}.${activeTarget.table} (${stmts.length} statements)\n`;
      openNewTab({
        title: `patch_${activeTarget.table}.sql`,
        connectionId,
        database: activeTarget.database || database,
        sql: `${header}${stmts.join('\n')}\n`,
      });
    } catch (err) {
      setGridError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenPreviewApply = (): void => {
    try {
      const stmts = compileCurrentStatements();
      if (stmts.length === 0) return;
      setGridError(null);
      setPreviewStatements(stmts);
    } catch (err) {
      setGridError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmExecuteMutations = async (): Promise<void> => {
    if (!previewStatements || previewStatements.length === 0 || !connectionId || !activeTarget) {
      return;
    }
    const targetDb = activeTarget.database || effectiveDb;
    const stmtCount = previewStatements.length;
    const t0 = performance.now();

    try {
      if (hasOpenTransaction) {
        if (
          dialect === 'postgres' &&
          activeTarget.database &&
          database &&
          activeTarget.database.toLowerCase() !== database.toLowerCase()
        ) {
          throw new Error(
            `Cannot apply cross-database changes to "${activeTarget.database}" inside an open PostgreSQL transaction on "${database}".`
          );
        }
        // [Builder Call 2] Execute inside active tab's pinned session (passing tab's own database so SessionManager never rolls back or runs unintended USE)
        const res = await window.dbvolt.query.execute({
          tabId,
          connectionId,
          database: database || undefined,
          sql: previewStatements.join('\n'),
          rowLimit: null,
        });
        const err = res.messages.find((m) => m.level === 'error');
        if (err) {
          throw new Error(err.text);
        }
      } else {
        await applyObjectMutationsWithFallback(window.dbvolt, dialect, {
          connectionId,
          database: targetDb,
          statements: previewStatements,
          transactional: true,
        });
      }

      // [Builder Call 3] Patch BatchResultSet.rows in-memory so scroll/widths/filter stay intact!
      const targetSnap = activeTarget;
      const updatesSnap = activeTargetUpdates;
      const deletesSnap = activeTargetDeletes;
      const insertsSnap = isSingleTableQuery ? [...stagedInserts].reverse() : [];

      patchTabResultSet(tabId, resultTabId, resultSet.index, (prevRs) => {
        const nextRows: CellValue[][] = [];

        for (let rIdx = 0; rIdx < prevRs.rows.length; rIdx++) {
          const origRowRef = prevRs.rows[rIdx];
          const wasLockedGen = isRowLockedGeneratedKey(origRowRef);
          const rowCopy = [...origRowRef];
          if (wasLockedGen) {
            markRowLockedGeneratedKey(rowCopy);
            nextRows.push(rowCopy);
            continue;
          }

          const sigInfo = computeRowPkSignature({
            row: rowCopy,
            targetId: targetSnap.id,
            keyDbColumns: effectiveKeyDbCols,
            formalPkMode,
            columnsLineage: editAnalysis.columns,
          });

          if (sigInfo && deletesSnap[sigInfo.signature]) {
            if (isSingleTableQuery || targetSnap.isPrimaryFrom || !targetSnap.isOuterJoined) {
              // Remove deleted base or INNER JOINed row
              continue;
            }
            // Outer-joined secondary target deleted: null out its projected columns
            for (const cl of editAnalysis.columns) {
              if (cl.targetId === targetSnap.id) {
                rowCopy[cl.colIdx] = null;
              }
            }
            nextRows.push(rowCopy);
            continue;
          }

          if (sigInfo && updatesSnap[sigInfo.signature]) {
            const patchMap = updatesSnap[sigInfo.signature].changesByDbCol;
            for (const cl of editAnalysis.columns) {
              if (cl.targetId === targetSnap.id && cl.dbColumnName) {
                const matchedKey = findCaseInsensitiveKey(patchMap, cl.dbColumnName);
                if (matchedKey !== undefined) {
                  rowCopy[cl.colIdx] = patchMap[matchedKey];
                }
              }
            }
          }
          nextRows.push(rowCopy);
        }

        for (const ins of insertsSnap) {
          let missingGeneratedKey = false;
          const newRow: CellValue[] = prevRs.columns.map((_, cIdx) => {
            const lin = editAnalysis.columns[cIdx];
            const colMeta = enrichedColumns[cIdx];
            if (!lin?.dbColumnName) return null;
            const matchedKey = findCaseInsensitiveKey(ins.valuesByDbCol, lin.dbColumnName);
            const explicit = matchedKey !== undefined ? ins.valuesByDbCol[matchedKey] : undefined;
            if (explicit !== undefined) return explicit;
            if (colMeta?.isPrimaryKey || colMeta?.isAutoIncrement) {
              missingGeneratedKey = true;
            }
            return null;
          });
          if (missingGeneratedKey) {
            markRowLockedGeneratedKey(newRow);
          }
          nextRows.push(newRow);
        }

        return {
          ...prevRs,
          rows: nextRows,
        };
      });

      handleDiscardTargetChanges();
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

  const copySelectionToClipboard = useCallback(async () => {
    if (!selectionBounds) return;
    const lines: string[] = [];
    for (let r = selectionBounds.minRow; r <= selectionBounds.maxRow; r++) {
      const origIdx = filteredRowIndices[r];
      if (origIdx === undefined) continue;
      const cells: string[] = [];
      for (let c = selectionBounds.minCol; c <= selectionBounds.maxCol; c++) {
        const colIdx = orderedVisibleColIndices[c];
        if (colIdx === undefined) continue;
        const val = getEffectiveCellValue(origIdx, colIdx).val;
        cells.push(val === null || val === undefined ? '' : String(val).replace(/\t/g, ' '));
      }
      lines.push(cells.join('\t'));
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
    } catch {
      // Ignore clipboard failure
    }
  }, [
    filteredRowIndices,
    getEffectiveCellValue,
    orderedVisibleColIndices,
    selectionBounds,
  ]);

  const pasteClipboardIntoSelection = useCallback(async () => {
    if (!selectionBounds || !activeTarget || !navigator.clipboard?.readText) return;
    try {
      const raw = await navigator.clipboard.readText();
      const matrix = parseClipboardGridValues(raw);
      if (matrix.length === 0) return;

      const isSingleCellCopy = matrix.length === 1 && matrix[0].length === 1;
      const isSingleTargetCell =
        selectionBounds.minRow === selectionBounds.maxRow &&
        selectionBounds.minCol === selectionBounds.maxCol;

      const startRow = selectionBounds.minRow;
      const endRow = isSingleTargetCell && !isSingleCellCopy
        ? Math.min(filteredRowIndices.length - 1, startRow + matrix.length - 1)
        : selectionBounds.maxRow;
      const startCol = selectionBounds.minCol;
      const endCol = isSingleTargetCell && !isSingleCellCopy
        ? Math.min(orderedVisibleColIndices.length - 1, startCol + matrix[0].length - 1)
        : selectionBounds.maxCol;

      let pastedCount = 0;
      for (let r = startRow; r <= endRow; r++) {
        const origIdx = filteredRowIndices[r];
        if (origIdx === undefined) continue;
        const sigInfo = pkSigByOrigRow.get(origIdx);
        if (!sigInfo) continue;

        for (let c = startCol; c <= endCol; c++) {
          const colIdx = orderedVisibleColIndices[c];
          if (colIdx === undefined || !isCellEditable(origIdx, colIdx)) continue;
          const lin = editAnalysis.columns[colIdx];
          if (!lin?.dbColumnName) continue;

          const rawVal = isSingleCellCopy
            ? matrix[0][0]
            : matrix[(r - startRow) % matrix.length][(c - startCol) % matrix[0].length];
          const colMeta = enrichedColumns[colIdx];
          const nextVal = parseInputToCellValue(rawVal, colMeta?.dataType ?? '');
          const origVal = resultSet.rows[origIdx]?.[colIdx] ?? null;

          stageSingleCellUpdate(
            activeTarget.id,
            { signature: sigInfo.signature, keyValues: sigInfo.keyValues },
            lin.dbColumnName,
            origVal,
            nextVal
          );
          pastedCount++;
        }
      }

      if (pastedCount > 0) {
        showMutationStatus({
          ok: true,
          text:
            language === 'id'
              ? `Menempelkan nilai ke ${pastedCount} sel (staged). Klik Preview & Apply untuk menyimpan.`
              : `Pasted value into ${pastedCount} cell(s) (staged). Click Preview & Apply to save.`,
        });
      }
    } catch {
      // Ignore clipboard read denial
    }
  }, [
    activeTarget,
    editAnalysis.columns,
    enrichedColumns,
    filteredRowIndices,
    isCellEditable,
    language,
    orderedVisibleColIndices,
    pkSigByOrigRow,
    resultSet.rows,
    selectionBounds,
    showMutationStatus,
    stageSingleCellUpdate,
  ]);

  const exportSliceResultSet = useMemo((): BatchResultSet => {
    const visCols = orderedVisibleColIndices.map((idx) => enrichedColumns[idx]);
    const visRows = filteredRowIndices.map((origIdx) =>
      orderedVisibleColIndices.map((colIdx) => getEffectiveCellValue(origIdx, colIdx).val)
    );
    return {
      index: resultSet.index,
      columns: visCols,
      rows: visRows,
      sourceTable: activeTarget
        ? { schema: activeTarget.schema, table: activeTarget.table }
        : resultSet.sourceTable,
      truncated: resultSet.truncated,
      elapsedMs: resultSet.elapsedMs,
    };
  }, [
    activeTarget,
    enrichedColumns,
    filteredRowIndices,
    getEffectiveCellValue,
    orderedVisibleColIndices,
    resultSet.elapsedMs,
    resultSet.index,
    resultSet.sourceTable,
    resultSet.truncated,
  ]);

  const selectedRowSliceResultSet = useMemo((): BatchResultSet | null => {
    if (!selectionBounds) return null;
    return sliceResultSetByRowRange(
      exportSliceResultSet,
      selectionBounds.minRow,
      selectionBounds.maxRow
    );
  }, [exportSliceResultSet, selectionBounds]);

  // Same-column multi-selection count for Batch Fill (`Fill Selected Cells...`)
  const sameColEditableTargets = useMemo(() => {
    if (
      !cellCtxMenu ||
      !selectionBounds ||
      !activeTarget ||
      !canMutateTargetRows ||
      selectionBounds.minCol !== selectionBounds.maxCol
    ) {
      return [];
    }
    const colIdx = orderedVisibleColIndices[selectionBounds.minCol];
    if (colIdx === undefined || colIdx !== cellCtxMenu.colIdx) return [];
    const lin = editAnalysis.columns[colIdx];
    if (!lin || lin.targetId !== activeTarget.id || !lin.dbColumnName || lin.readOnlyReason) {
      return [];
    }

    const targets: Array<{
      sig: string;
      keyValues: Record<string, CellValue>;
      origVal: CellValue;
    }> = [];
    const seenSigs = new Set<string>();
    for (let r = selectionBounds.minRow; r <= selectionBounds.maxRow; r++) {
      const origIdx = filteredRowIndices[r];
      if (origIdx === undefined || !isCellEditable(origIdx, colIdx)) continue;
      const sigInfo = pkSigByOrigRow.get(origIdx);
      if (!sigInfo || seenSigs.has(sigInfo.signature)) continue;
      seenSigs.add(sigInfo.signature);
      targets.push({
        sig: sigInfo.signature,
        keyValues: sigInfo.keyValues,
        origVal: resultSet.rows[origIdx]?.[colIdx] ?? null,
      });
    }
    return targets;
  }, [
    activeTarget,
    canMutateTargetRows,
    cellCtxMenu,
    editAnalysis.columns,
    filteredRowIndices,
    isCellEditable,
    orderedVisibleColIndices,
    pkSigByOrigRow,
    resultSet.rows,
    selectionBounds,
  ]);

  const labelTable = activeTarget
    ? `${activeTarget.schema}.${activeTarget.table}`
    : resultSet.sourceTable
      ? `${resultSet.sourceTable.schema}.${resultSet.sourceTable.table}`
      : `${t.resultsTab} #${resultSet.index + 1}`;

  const exportBaseName = activeTarget
    ? activeTarget.table
    : resultSet.sourceTable
      ? resultSet.sourceTable.table
      : `result_${resultSet.index + 1}`;

  const totalTableWidth = useMemo(
    () =>
      GUTTER_WIDTH +
      orderedVisibleColIndices.reduce((acc, idx) => acc + getColWidth(idx), 0),
    [getColWidth, orderedVisibleColIndices]
  );

  const isFreeHeight = resultsMaximized || isUserResized;
  const totalDisplayRows =
    filteredRowIndices.length + (isSingleTableQuery ? stagedInserts.length : 0);
  const { viewportHeightPx } = useMemo(
    () =>
      computeResultViewportHeight({
        rowCount: totalDisplayRows,
        fontScale,
        hasHorizontalOverflow: totalTableWidth > viewportWidth,
      }),
    [fontScale, totalDisplayRows, totalTableWidth, viewportWidth]
  );
  const activeEditingColMeta = editingState ? enrichedColumns[editingState.colIdx] : null;

  return (
    <div
      className={`flex flex-col ${splitColumnMode ? '' : 'border-b'}`}
      style={{
        borderColor: 'var(--border-hairline)',
        flex:
          isFreeHeight && (totalGrids === 1 || splitColumnMode) && !collapsed
            ? '1 1 0%'
            : '0 0 auto',
        minHeight:
          isFreeHeight && (totalGrids === 1 || splitColumnMode) && !collapsed ? 0 : undefined,
      }}
    >
      {/* 1. Neat Single-Rail Result Grid Action Toolbar */}
      <div
        ref={toolbarRef}
        className="flex min-h-[34px] flex-nowrap items-center justify-between gap-2 border-b px-2.5 py-1"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        {/* Left Identity Cluster: Collapse + Table Icon + Table Name + Metric Pill */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            title={labelTable}
            className="flex h-[26px] min-w-0 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
          >
            {collapsed ? (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            )}
            <Table2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <span
              className="truncate font-semibold"
              style={{
                color: 'var(--text-primary)',
                maxWidth: toolbarDensity === 'compact' ? '96px' : '200px',
              }}
            >
              {labelTable}
            </span>
          </button>

          <span
            className="flex h-[22px] shrink-0 items-center rounded px-1.5 font-mono-tabular text-[10.5px]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-muted)',
            }}
          >
            {deferredFilter.trim() || activeColumnFilterCount > 0
              ? `${filteredRowIndices.length.toLocaleString()} ${t.resShowingRows} ${resultSet.rows.length.toLocaleString()}`
              : resultSet.rows.length.toLocaleString()}{' '}
            {t.rowsUnit}
            {toolbarDensity !== 'compact' ? ` · ${resultSet.elapsedMs} ms` : ''}
          </span>

          <div
            className="flex h-[24px] shrink-0 items-center gap-0.5 rounded-md p-0.5 text-[10.5px] font-medium"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {(
              [
                { id: 'grid', label: t.resultModeGrid },
                { id: 'record', label: 'Record' },
                { id: 'text', label: 'Text' },
                { id: 'chart', label: t.resultModeChart },
                { id: 'summary', label: t.resultModeSummary },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className="rounded px-1.5 py-0.5 transition-colors"
                style={{
                  backgroundColor:
                    viewMode === m.id ? 'var(--tab-active-bg)' : 'transparent',
                  color:
                    viewMode === m.id ? 'var(--accent-text)' : 'var(--text-muted)',
                }}
              >
                {m.label}
              </button>
            ))}
          </div>

          {resultSet.truncated && toolbarDensity !== 'compact' && (
            <span
              title={t.cappedAtLimit}
              className="flex h-[22px] shrink-0 items-center rounded-full px-2 text-[10px] font-medium"
              style={{
                backgroundColor: 'rgba(251, 191, 36, 0.14)',
                border: '1px solid rgba(251, 191, 36, 0.26)',
                color: 'var(--status-warn)',
              }}
            >
              {toolbarDensity === 'wide' ? t.cappedAtLimit : 'Limit'}
            </span>
          )}

          {onChangeRowLimit && rowLimit !== undefined && (
            <RowLimitControl
              value={rowLimit}
              disabled={isRunning}
              compact={toolbarDensity !== 'wide'}
              align="left"
              labelPrefix={toolbarDensity === 'wide' ? t.rowLimitLabel : undefined}
              rowsUnit={t.rowsUnit}
              noLimitLabel={t.noLimit}
              customPlaceholder={t.customRowLimitPlaceholder}
              applyLabel={t.applyRowLimitBtn}
              ariaLabel={t.rowLimitLabel}
              onChange={(next) => {
                onChangeRowLimit(next);
              }}
            />
          )}

          {resultSet.truncated && rowLimit && onLoadMore && (
            <button
              type="button"
              disabled={loadingMore || isRunning}
              onClick={triggerLoadMore}
              title={
                language === 'id'
                  ? `Muat +${rowLimit} baris berikutnya`
                  : `Load +${rowLimit} more rows`
              }
              className="inline-flex h-[24px] shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
              style={{
                backgroundColor: 'var(--accent-soft)',
                border: '1px solid var(--btn-primary-border)',
                color: 'var(--accent-text)',
              }}
            >
              {loadingMore && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>
                {loadingMore
                  ? language === 'id'
                    ? 'Memuat...'
                    : 'Loading...'
                  : `+${rowLimit}`}
              </span>
            </button>
          )}
        </div>

        {/* Right Unified Control Cluster: Quick Filter | Edit Controls | Columns & Export */}
        {!collapsed && (
          <div className="ml-auto flex shrink-0 flex-nowrap items-center gap-1.5">
            {resultSet.columns.length > 0 && (
              <button
                type="button"
                onClick={() => setShowColumnFilters((prev) => !prev)}
                title={
                  language === 'id'
                    ? 'Filter per kolom (=, !=, >, <, !)'
                    : 'Filter per column (=, !=, >, <, !)'
                }
                aria-label={language === 'id' ? 'Filter per kolom' : 'Per-column filter'}
                className="inline-flex h-[26px] shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor:
                    showColumnFilters || activeColumnFilterCount > 0
                      ? 'var(--accent-soft)'
                      : 'var(--bg-control)',
                  border: `1px solid ${
                    showColumnFilters || activeColumnFilterCount > 0
                      ? 'var(--btn-primary-border)'
                      : 'var(--border-hairline)'
                  }`,
                  color:
                    showColumnFilters || activeColumnFilterCount > 0
                      ? 'var(--accent-text)'
                      : 'var(--text-secondary)',
                }}
              >
                <Filter className="h-3 w-3 shrink-0" />
                {activeColumnFilterCount > 0 && (
                  <span className="font-mono text-[10px]">{activeColumnFilterCount}</span>
                )}
              </button>
            )}
            {resultSet.columns.length > 0 && (
              <div
                className="flex h-[26px] min-w-[88px] shrink-0 items-center gap-1.5 rounded-md px-2 transition-[width] duration-150"
                style={{
                  width:
                    toolbarDensity === 'wide'
                      ? '188px'
                      : toolbarDensity === 'medium'
                        ? '132px'
                        : '96px',
                  backgroundColor: 'var(--bg-control)',
                  border: `1px solid ${
                    quickFilter ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
                  }`,
                }}
              >
                <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={quickFilter}
                  onChange={(e) => setQuickFilter(e.target.value)}
                  placeholder={t.resQuickFilterPlaceholder}
                  aria-label={t.resQuickFilterPlaceholder}
                  className="min-w-0 flex-1 bg-transparent text-[11.5px] focus:outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
                {quickFilter && (
                  <button
                    type="button"
                    aria-label={t.resClearFilter}
                    title={t.resClearFilter}
                    onClick={() => setQuickFilter('')}
                    className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            )}

            {resultSet.columns.length > 0 && (
              <span
                aria-hidden="true"
                className="h-3.5 w-px shrink-0"
                style={{ backgroundColor: 'var(--border-hairline)' }}
              />
            )}

            {editableTargets.length > 0 ? (
              <>
                {editableTargets.length > 1 && activeTarget && (
                  <div
                    className="flex h-[26px] shrink-0 items-center gap-1 rounded-md px-2 text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    {toolbarDensity === 'wide' && (
                      <span style={{ color: 'var(--text-muted)' }}>{t.resEditTargetLabel}:</span>
                    )}
                    <select
                      aria-label={t.resEditTargetLabel}
                      title={t.resEditTargetLabel}
                      value={activeTarget.id}
                      onChange={(e) => {
                        setEditingState(null);
                        setSelectedTargetId(e.target.value);
                      }}
                      className="max-w-[132px] truncate bg-transparent font-mono-tabular text-[11px] font-semibold focus:outline-none"
                      style={{ color: 'var(--accent-text)' }}
                    >
                      {editableTargets.map((tgt) => (
                        <option
                          key={tgt.id}
                          value={tgt.id}
                          style={{
                            backgroundColor: 'var(--bg-popover)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {tgt.table}
                          {tgt.alias ? ` (${tgt.alias})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {activeTarget && formalProjectedPkDbCols.length === 0 && (
                  <div ref={vkRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setVkOpen((v) => !v)}
                      title={t.resReadOnlyKeyMissingHint}
                      aria-label={t.objVirtualKey}
                      className="flex h-[26px] items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:opacity-90"
                      style={{
                        backgroundColor: 'rgba(251, 191, 36, 0.13)',
                        border: '1px solid rgba(251, 191, 36, 0.28)',
                        color: 'var(--status-warn)',
                      }}
                    >
                      <KeyRound className="h-3 w-3 shrink-0" />
                      {toolbarDensity !== 'compact' ? (
                        <span>
                          {t.objVirtualKey}
                          {activeVirtualKeyCols.length > 0
                            ? ` (${activeVirtualKeyCols.length})`
                            : ''}
                        </span>
                      ) : activeVirtualKeyCols.length > 0 ? (
                        <span className="font-mono-tabular text-[10.5px]">
                          {activeVirtualKeyCols.length}
                        </span>
                      ) : null}
                    </button>

                    {vkOpen && (
                      <div
                        className="absolute top-full right-0 z-40 mt-1.5 w-60 rounded-xl p-2 shadow-2xl"
                        style={{
                          backgroundColor: 'var(--bg-popover)',
                          border: '1px solid var(--border-popover)',
                        }}
                      >
                        <p
                          className="mb-1.5 px-1 text-[10.5px] leading-snug"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {t.objVirtualKeyHint}
                        </p>
                        <div className="max-h-48 space-y-0.5 overflow-y-auto">
                          {activeTargetProjectedCols.map((pc) => {
                            const checked = activeVirtualKeyCols.includes(pc.dbColName);
                            return (
                              <label
                                key={pc.dbColName}
                                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-[var(--bg-hover)]"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setVirtualKeyColsByTarget((prev) => {
                                      const cur = prev[activeTarget.id] ?? [];
                                      const next = checked
                                        ? cur.filter((n) => n !== pc.dbColName)
                                        : [...cur, pc.dbColName];
                                      return { ...prev, [activeTarget.id]: next };
                                    })
                                  }
                                />
                                <span className="truncate font-mono-tabular">
                                  {pc.dbColName}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  disabled={!isSingleTableQuery}
                  onClick={handleAddRow}
                  aria-label={t.objAddRow}
                  title={isSingleTableQuery ? t.objAddRow : t.resAddRowSingleTableHint}
                  className="flex h-[26px] shrink-0 items-center justify-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Plus className="h-3 w-3 shrink-0" style={{ color: 'var(--btn-run-fg)' }} />
                  {toolbarDensity === 'wide' && <span>{t.objAddRow}</span>}
                </button>

                {canMutateTargetRows && (
                  <button
                    type="button"
                    disabled={!focusCell && !selectedDraftTempId}
                    onClick={handleToggleDeleteSelectedRow}
                    aria-label={t.objDeleteRow}
                    title={t.objDeleteRow}
                    className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-md text-[11px] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--btn-danger-fg)',
                    }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </>
            ) : editAnalysis.targets.some((tgt) => tgt.readOnlyReason === 'view') ||
              (editAnalysis.queryReadOnlyReason &&
                editAnalysis.queryReadOnlyReason !== 'non_select') ? (
              <span
                title={
                  editAnalysis.targets.some((tgt) => tgt.readOnlyReason === 'view')
                    ? t.objViewReadOnlyBanner
                    : t.resReadOnlyGroupReason
                }
                className="flex h-[26px] shrink-0 items-center gap-1 rounded-md px-2 text-[10.5px]"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                <Lock className="h-2.5 w-2.5 shrink-0" />
                {toolbarDensity !== 'compact' && <span>{t.resReadOnlyBadge}</span>}
              </span>
            ) : null}

            {/* Staged Mutations Actions: Discard + Open Patch SQL (Trial->Live!) + Preview & Apply */}
            {pendingTargetChangeCount > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleDiscardTargetChanges}
                  aria-label={t.objDiscardChanges}
                  title={t.objDiscardChanges}
                  className="flex h-[26px] shrink-0 items-center justify-center gap-1 rounded-md px-2 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <RotateCcw className="h-3 w-3 shrink-0" />
                  {toolbarDensity === 'wide' && <span>{t.objDiscardChanges}</span>}
                </button>

                <button
                  type="button"
                  onClick={handleOpenPortablePatchSql}
                  aria-label={t.resOpenPatchSqlBtn}
                  title={t.resOpenPatchSqlBtn}
                  className="flex h-[26px] shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--btn-primary-border)',
                    color: 'var(--accent-text)',
                  }}
                >
                  <FileCode2 className="h-3 w-3 shrink-0" />
                  <span>{toolbarDensity === 'compact' ? 'SQL' : t.resOpenPatchSqlBtn}</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenPreviewApply}
                  aria-label={`${t.objPreviewAndApply} (${pendingTargetChangeCount})`}
                  title={`${t.objPreviewAndApply} (${pendingTargetChangeCount})`}
                  className="dbvolt-btn-run flex h-[26px] shrink-0 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold"
                >
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span>
                    {toolbarDensity === 'compact'
                      ? pendingTargetChangeCount
                      : `${t.objPreviewAndApply} (${pendingTargetChangeCount})`}
                  </span>
                </button>
              </>
            )}

            {(editableTargets.length > 0 || pendingTargetChangeCount > 0) && (
              <span
                aria-hidden="true"
                className="h-3.5 w-px shrink-0"
                style={{ backgroundColor: 'var(--border-hairline)' }}
              />
            )}

            {/* Column Visibility Picker */}
            {enrichedColumns.length > 1 && (
              <div ref={colPickerRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setColPickerOpen((v) => !v)}
                  aria-label={t.objColumnsPicker}
                  title={t.objColumnsPicker}
                  className="flex h-[26px] items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: colPickerOpen ? 'var(--bg-hover)' : 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                    color:
                      hiddenColIndices.length > 0
                        ? 'var(--accent-text)'
                        : 'var(--text-secondary)',
                  }}
                >
                  <Columns3 className="h-3 w-3 shrink-0" />
                  {toolbarDensity === 'wide' && <span>{t.objColumnsPicker}</span>}
                  {hiddenColIndices.length > 0 && (
                    <span className="font-mono-tabular text-[10.5px]">
                      ({orderedVisibleColIndices.length}/{enrichedColumns.length})
                    </span>
                  )}
                </button>

                {colPickerOpen && (
                  <div
                    className="absolute top-full right-0 z-40 mt-1.5 w-56 rounded-xl p-2 shadow-2xl"
                    style={{
                      backgroundColor: 'var(--bg-popover)',
                      border: '1px solid var(--border-popover)',
                    }}
                  >
                    <div className="mb-1.5 flex items-center justify-between px-1 text-[11px]">
                      <span className="font-semibold">{t.objColumnsPicker}</span>
                      {hiddenColIndices.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setHiddenColIndices([])}
                          className="text-[10.5px] hover:underline"
                          style={{ color: 'var(--accent-text)' }}
                        >
                          {t.objSelectAllCols}
                        </button>
                      )}
                    </div>
                    <div className="max-h-52 space-y-0.5 overflow-y-auto">
                      {enrichedColumns.map((col, idx) => {
                        const visible = !hiddenSet.has(idx);
                        return (
                          <label
                            key={`${col.name}-${idx}`}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-[var(--bg-hover)]"
                          >
                            <input
                              type="checkbox"
                              checked={visible}
                              disabled={visible && orderedVisibleColIndices.length <= 1}
                              onChange={() =>
                                setHiddenColIndices((prev) =>
                                  visible
                                    ? [...prev, idx]
                                    : prev.filter((item) => item !== idx)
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

            <button
              type="button"
              onClick={() => setWordWrap((v) => !v)}
              aria-label={t.wordWrapToggleBtn}
              title={t.wordWrapToggleBtn}
              aria-pressed={wordWrap}
              className="flex h-[26px] items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: wordWrap ? 'var(--accent-soft)' : 'var(--bg-control)',
                border: `1px solid ${
                  wordWrap ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
                }`,
                color: wordWrap ? 'var(--accent-text)' : 'var(--text-secondary)',
              }}
            >
              <WrapText className="h-3 w-3 shrink-0" />
              {toolbarDensity === 'wide' && <span>{t.wordWrapToggleBtn}</span>}
            </button>

            <ResultExportMenu
              resultSet={exportSliceResultSet}
              selectedResultSet={selectedRowSliceResultSet}
              baseFilename={exportBaseName}
              dialect={dialect}
              compact={toolbarDensity !== 'wide'}
              tableName={
                activeTarget
                  ? `${activeTarget.schema}.${activeTarget.table}`
                  : resultSet.sourceTable
                    ? `${resultSet.sourceTable.schema}.${resultSet.sourceTable.table}`
                    : undefined
              }
              sheetName={exportBaseName}
              t={t}
              onOpenSqlInTab={(sqlText) =>
                openNewTab({
                  title: `insert_${exportBaseName}.sql`,
                  connectionId,
                  database,
                  sql: sqlText,
                })
              }
            />

            {totalGrids > 1 && (
              <button
                type="button"
                onClick={onDismiss}
                title={t.dismissResultSetTooltip}
                aria-label={t.dismissResultSetTooltip}
                className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {mutationStatus && !collapsed && (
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

      {gridError && !collapsed && (
        <div
          className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
          style={{
            backgroundColor: 'rgba(226, 108, 132, 0.12)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--status-err)',
          }}
        >
          <span className="truncate">{gridError}</span>
          <button
            type="button"
            onClick={() => setGridError(null)}
            className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* 2. Chart / Summary / Record / Virtualized Grid Viewport */}
      {!collapsed && viewMode === 'record' && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <ResultRecordView
            resultSet={exportSliceResultSet}
            dialect={dialect}
            language={language}
            nullText={nullText}
            initialRowIndex={focusCell?.displayRowIdx ?? 0}
          />
        </div>
      )}

      {!collapsed && viewMode === 'text' && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <ResultTextView
            resultSet={exportSliceResultSet}
            language={language}
            nullText={nullText}
          />
        </div>
      )}

      {!collapsed && viewMode === 'chart' && (
        <div className="min-h-0 flex-1 overflow-auto">
          <ResultChartView resultSet={exportSliceResultSet} t={t} />
        </div>
      )}

      {!collapsed && viewMode === 'summary' && (
        <div className="min-h-0 flex-1 overflow-auto">
          <ResultSummaryView
            resultSet={exportSliceResultSet}
            t={t}
            onFilterValue={(val) => {
              setQuickFilter(val);
              setViewMode('grid');
            }}
          />
        </div>
      )}

      {/* 2. Virtualized Grid Viewport */}
      {!collapsed && viewMode === 'grid' && (
        <div
          ref={scrollParentRef}
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            scrollPosRef.current = { top: el.scrollTop, left: el.scrollLeft };
            if (!onLoadMore || loadingMore || isRunning || !resultSet.truncated || !rowLimit) {
              return;
            }
            if (el.scrollHeight <= el.clientHeight) return;
            if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
              if (lastAutoLoadRowsRef.current !== resultSet.rows.length) {
                lastAutoLoadRowsRef.current = resultSet.rows.length;
                triggerLoadMore();
              }
            }
          }}
          onKeyDown={(e) => {
            if (editingState) return;
            if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
              if (filteredRowIndices.length > 0 && orderedVisibleColIndices.length > 0) {
                e.preventDefault();
                setAnchorCell({ displayRowIdx: 0, visColPos: 0 });
                setFocusCell({
                  displayRowIdx: filteredRowIndices.length - 1,
                  visColPos: orderedVisibleColIndices.length - 1,
                });
              }
              return;
            }
            if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C')) {
              if (selectionBounds) {
                e.preventDefault();
                void copySelectionToClipboard();
              }
              return;
            }
            if ((e.ctrlKey || e.metaKey) && (e.key === 'v' || e.key === 'V')) {
              if (selectionBounds) {
                e.preventDefault();
                void pasteClipboardIntoSelection();
              }
              return;
            }
            if (e.key === 'Enter' && focusCell) {
              const origIdx = filteredRowIndices[focusCell.displayRowIdx];
              const colIdx = orderedVisibleColIndices[focusCell.visColPos];
              if (origIdx !== undefined && colIdx !== undefined && isCellEditable(origIdx, colIdx)) {
                e.preventDefault();
                startEditingExistingCell(origIdx, colIdx);
              }
              return;
            }
            if (
              focusCell &&
              ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
            ) {
              e.preventDefault();
              const nextRow = Math.max(
                0,
                Math.min(
                  filteredRowIndices.length - 1,
                  focusCell.displayRowIdx +
                    (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0)
                )
              );
              const nextCol = Math.max(
                0,
                Math.min(
                  orderedVisibleColIndices.length - 1,
                  focusCell.visColPos +
                    (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0)
                )
              );
              const nextCoord = { displayRowIdx: nextRow, visColPos: nextCol };
              setFocusCell(nextCoord);
              if (!e.shiftKey) setAnchorCell(nextCoord);
              rowVirtualizer.scrollToIndex(nextRow, { align: 'auto' });
            }
          }}
          className="overflow-auto font-mono-tabular focus:outline-none select-none"
          style={
            isFreeHeight
              ? {
                  maxHeight: totalGrids > 1 ? '340px' : '100%',
                  flex: totalGrids === 1 ? '1 1 0%' : undefined,
                }
              : {
                  height: `${viewportHeightPx}px`,
                  maxHeight: `${viewportHeightPx}px`,
                }
          }
        >
          <div style={{ width: `${totalTableWidth}px`, minWidth: '100%' }}>
            {/* Sticky Column Header & Optional Per-Column Filter Row */}
            <div
              className="sticky top-0 z-20 flex flex-col border-b text-xs"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex">
              <button
                type="button"
                onClick={() => {
                  if (filteredRowIndices.length > 0 && orderedVisibleColIndices.length > 0) {
                    setAnchorCell({ displayRowIdx: 0, visColPos: 0 });
                    setFocusCell({
                      displayRowIdx: filteredRowIndices.length - 1,
                      visColPos: orderedVisibleColIndices.length - 1,
                    });
                    scrollParentRef.current?.focus();
                  }
                }}
                title={language === 'id' ? 'Pilih Semua (Ctrl+A)' : 'Select All (Ctrl+A)'}
                aria-label={language === 'id' ? 'Pilih Semua' : 'Select All'}
                className="sticky left-0 z-30 flex shrink-0 items-center justify-end border-r px-2.5 py-1.5 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  width: `${GUTTER_WIDTH}px`,
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                #
              </button>

              {orderedVisibleColIndices.map((colIdx) => {
                const colMeta = enrichedColumns[colIdx];
                const lin = editAnalysis.columns[colIdx];
                const colWidth = getColWidth(colIdx);
                const pinnedLeft = pinnedLeftOffsets.get(colIdx);
                const isPinned = pinnedLeft !== undefined;
                const isSorted = sort?.colIdx === colIdx;
                const compactType = formatCompactDataType(colMeta.dataType);
                const isLockedNonTarget = Boolean(
                  activeTarget &&
                    (lin?.targetId !== activeTarget.id || lin?.readOnlyReason || colMeta.isComputed)
                );

                return (
                  <div
                    key={`hdr-${colIdx}`}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setColHeaderCtxMenu({ x: e.clientX, y: e.clientY, colIdx });
                    }}
                    className="group/hdr relative flex shrink-0 items-center justify-between gap-1 border-r px-2.5 py-1.5"
                    style={{
                      width: `${colWidth}px`,
                      position: isPinned ? 'sticky' : 'relative',
                      left: isPinned ? `${pinnedLeft}px` : undefined,
                      zIndex: isPinned ? 25 : undefined,
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: isPinned ? 'var(--border-strong)' : 'var(--border-hairline)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleSort(colIdx)}
                      title={`${colMeta.name} (${colMeta.dataType || 'unknown'})${
                        lin?.dbColumnName && lin.dbColumnName !== colMeta.name
                          ? ` -> ${lin.dbColumnName}`
                          : ''
                      }`}
                      className="flex min-w-0 flex-1 flex-col items-start justify-center gap-0.5 text-left"
                    >
                      <span className="flex w-full min-w-0 items-center justify-between gap-1">
                        <span className="flex min-w-0 items-center gap-1">
                          {isPinned && (
                            <Pin className="h-2.5 w-2.5 shrink-0" style={{ color: '#fbbf24' }} />
                          )}
                          {colMeta.isPrimaryKey && (
                            <KeyRound
                              className="h-3 w-3 shrink-0"
                              style={{ color: '#fbbf24' }}
                            />
                          )}
                          {colMeta.foreignKey && (
                            <Link2
                              className="h-3 w-3 shrink-0"
                              style={{ color: 'var(--fk-link)' }}
                            />
                          )}
                          {isLockedNonTarget && editableTargets.length > 0 && (
                            <Lock
                              className="h-2.5 w-2.5 shrink-0 opacity-60"
                              style={{ color: 'var(--text-muted)' }}
                            />
                          )}
                          <span
                            className="truncate font-semibold leading-tight"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {colMeta.name}
                          </span>
                        </span>

                        {isSorted &&
                          (sort?.dir === 'asc' ? (
                            <ArrowUp
                              className="h-3 w-3 shrink-0"
                              style={{ color: 'var(--accent-text)' }}
                            />
                          ) : (
                            <ArrowDown
                              className="h-3 w-3 shrink-0"
                              style={{ color: 'var(--accent-text)' }}
                            />
                          ))}
                      </span>

                      {compactType && (
                        <span
                          className="max-w-full truncate font-mono text-[10px] font-medium leading-none"
                          style={{ color: getColumnTypeColor(colMeta.dataType, isDark) }}
                        >
                          {compactType}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const existing = columnChecklistFilters[colIdx];
                        if (existing) {
                          setChecklistDraft(new Set(existing));
                        } else {
                          const allKeys = new Set<string>();
                          for (const r of resultSet.rows) {
                            allKeys.add(toCellFilterKey(r[colIdx]));
                          }
                          setChecklistDraft(allKeys);
                        }
                        setChecklistSearch('');
                        setChecklistPopup({
                          colIdx,
                          x: Math.min(rect.left, Math.max(12, window.innerWidth - 310)),
                          y: Math.min(rect.bottom + 4, Math.max(12, window.innerHeight - 380)),
                        });
                      }}
                      title={
                        language === 'id'
                          ? `Filter nilai '${colMeta.name}'`
                          : `Filter values for '${colMeta.name}'`
                      }
                      aria-label={`Filter ${colMeta.name}`}
                      className={`mr-1 shrink-0 rounded p-0.5 transition-opacity hover:bg-[var(--bg-hover)] ${
                        columnChecklistFilters[colIdx]
                          ? 'opacity-100'
                          : 'opacity-0 group-hover/hdr:opacity-75 hover:!opacity-100'
                      }`}
                      style={{
                        color: columnChecklistFilters[colIdx]
                          ? 'var(--accent-text)'
                          : 'var(--text-muted)',
                      }}
                    >
                      <Filter className="h-2.5 w-2.5" />
                    </button>

                    {/* Drag-to-resize & Double-click Auto-fit Divider */}
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      onMouseDown={(e) => handleHeaderResizeStart(e, colIdx)}
                      onDoubleClick={(e) => handleHeaderResizeAutoFit(e, colIdx)}
                      className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize transition-colors hover:bg-[var(--accent)]"
                    />
                  </div>
                );
              })}
              </div>

              {showColumnFilters && (
                <div
                  className="flex border-t"
                  style={{
                    backgroundColor: 'var(--bg-panel)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div
                    className="sticky left-0 z-30 flex h-[28px] shrink-0 items-center justify-center border-r px-1"
                    style={{
                      width: `${GUTTER_WIDTH}px`,
                      backgroundColor: 'var(--bg-panel)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {activeColumnFilterCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setColumnFilters({});
                          setColumnChecklistFilters({});
                        }}
                        title={t.resClearFilter}
                        aria-label={t.resClearFilter}
                        className="rounded p-0.5 transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--status-err)' }}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    ) : (
                      <Filter className="h-3 w-3 opacity-40" style={{ color: 'var(--text-muted)' }} />
                    )}
                  </div>

                  {orderedVisibleColIndices.map((colIdx) => {
                    const colWidth = getColWidth(colIdx);
                    const pinnedLeft = pinnedLeftOffsets.get(colIdx);
                    const isPinned = pinnedLeft !== undefined;
                    const val = columnFilters[colIdx] ?? '';

                    return (
                      <div
                        key={`flt-${colIdx}`}
                        className="flex h-[28px] shrink-0 items-center gap-1 border-r px-1.5"
                        style={{
                          width: `${colWidth}px`,
                          position: isPinned ? 'sticky' : 'relative',
                          left: isPinned ? `${pinnedLeft}px` : undefined,
                          zIndex: isPinned ? 25 : undefined,
                          backgroundColor: val.trim() ? 'var(--accent-soft)' : 'var(--bg-panel)',
                          borderColor: isPinned
                            ? 'var(--border-strong)'
                            : 'var(--border-hairline)',
                        }}
                      >
                        <input
                          type="text"
                          value={val}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setColumnFilters((prev) => {
                              if (!nextVal) {
                                const copy = { ...prev };
                                delete copy[colIdx];
                                return copy;
                              }
                              return { ...prev, [colIdx]: nextVal };
                            });
                          }}
                          placeholder={language === 'id' ? 'Filter...' : 'Filter...'}
                          aria-label={`Filter ${enrichedColumns[colIdx]?.name ?? ''}`}
                          className="min-w-0 flex-1 bg-transparent font-mono text-[10.5px] focus:outline-none"
                          style={{ color: 'var(--text-primary)' }}
                        />
                        {val && (
                          <button
                            type="button"
                            onClick={() =>
                              setColumnFilters((prev) => {
                                const copy = { ...prev };
                                delete copy[colIdx];
                                return copy;
                              })
                            }
                            aria-label={t.resClearFilter}
                            className="shrink-0 rounded p-0.5 hover:bg-[var(--bg-hover)]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Staged Draft Insert Rows (Single-Table Mode) */}
            {isSingleTableQuery &&
              activeTarget &&
              stagedInserts.map((draft) => {
                const isDraftSelected = selectedDraftTempId === draft.tempId;
                return (
                  <div
                    key={draft.tempId}
                    onClick={() => {
                      setSelectedDraftTempId(draft.tempId);
                      setFocusCell(null);
                      setAnchorCell(null);
                    }}
                    className="flex items-center border-b text-xs"
                    style={{
                      height: `${rowHeight}px`,
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: isDraftSelected
                        ? 'rgba(48, 158, 124, 0.16)'
                        : 'rgba(48, 158, 124, 0.08)',
                    }}
                  >
                    <div
                      className="sticky left-0 z-10 flex h-full shrink-0 items-center justify-end border-r px-2 text-[10px] font-bold"
                      style={{
                        width: `${GUTTER_WIDTH}px`,
                        backgroundColor: 'var(--bg-panel)',
                        borderColor: 'var(--border-hairline)',
                        color: 'var(--btn-run-fg)',
                      }}
                    >
                      +{t.objNewBadge}
                    </div>

                    {orderedVisibleColIndices.map((colIdx) => {
                      const colMeta = enrichedColumns[colIdx];
                      const lin = editAnalysis.columns[colIdx];
                      const dbCol = lin?.dbColumnName ?? colMeta.name;
                      const colWidth = getColWidth(colIdx);
                      const pinnedLeft = pinnedLeftOffsets.get(colIdx);
                      const isPinned = pinnedLeft !== undefined;
                      const matchedKey = findCaseInsensitiveKey(draft.valuesByDbCol, dbCol);
                      const hasVal =
                        matchedKey !== undefined && draft.valuesByDbCol[matchedKey] !== undefined;
                      const val = matchedKey !== undefined ? draft.valuesByDbCol[matchedKey] ?? null : null;
                      const isEditing =
                        editingState?.kind === 'insert' &&
                        editingState.tempId === draft.tempId &&
                        editingState.colIdx === colIdx;

                      return (
                        <div
                          key={`${draft.tempId}-${colIdx}`}
                          onDoubleClick={(e) => {
                            if (colMeta.isComputed) return;
                            setEditingState({
                              kind: 'insert',
                              tempId: draft.tempId,
                              colIdx,
                              dbColName: dbCol,
                              text: !hasVal || val === null ? '' : String(val),
                              anchorRect: e.currentTarget.getBoundingClientRect(),
                            });
                          }}
                          className="flex h-full shrink-0 items-center border-r px-2.5"
                          style={{
                            width: `${colWidth}px`,
                            position: isPinned ? 'sticky' : 'relative',
                            left: isPinned ? `${pinnedLeft}px` : undefined,
                            zIndex: isPinned ? 12 : undefined,
                            backgroundColor: isPinned ? 'var(--bg-panel)' : undefined,
                            borderColor: isPinned
                              ? 'var(--border-strong)'
                              : 'var(--border-hairline)',
                          }}
                        >
                          {isEditing ? (
                            <div
                              data-dbvolt-cell-editor="true"
                              ref={(el) => {
                                if (el && !editingState.anchorRect) {
                                  const rect = el.getBoundingClientRect();
                                  setEditingState((prev) =>
                                    prev && !prev.anchorRect
                                      ? { ...prev, anchorRect: rect }
                                      : prev
                                  );
                                }
                              }}
                              className="flex w-full items-center gap-1"
                            >
                              <input
                                type="text"
                                autoFocus
                                onFocus={(e) => e.currentTarget.select()}
                                value={editingState.text}
                                onChange={(e) =>
                                  setEditingState({ ...editingState, text: e.target.value })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitActiveEdit();
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setEditingState(null);
                                  }
                                }}
                                onBlur={(e) => {
                                  if (
                                    (e.relatedTarget as HTMLElement | null)?.closest?.(
                                      '[data-dbvolt-fk-popover="true"]'
                                    )
                                  ) {
                                    return;
                                  }
                                  commitActiveEdit();
                                }}
                                className="min-w-0 flex-1 rounded px-1.5 py-0.5 text-xs focus:outline-none"
                                style={{
                                  backgroundColor: 'var(--bg-control)',
                                  border: '1px solid var(--btn-primary-border)',
                                  color: 'var(--text-primary)',
                                }}
                              />
                              {colMeta.nullable !== false && (
                                <button
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    commitActiveEdit(null);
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
                          ) : !hasVal ? (
                            <span
                              className="truncate text-[11px] italic opacity-55"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {colMeta.isAutoIncrement ? '<auto>' : 'NULL'}
                            </span>
                          ) : val === null ? (
                            <span
                              className="text-[11px] italic opacity-60"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              null
                            </span>
                          ) : (
                            <span className="truncate">{String(val)}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}

            {/* Virtualized Rows */}
            {filteredRowIndices.length === 0 && stagedInserts.length === 0 ? (
              <div className="px-4 py-6 font-sans text-xs" style={{ color: 'var(--text-muted)' }}>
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
                  const displayRowIdx = virtualRow.index;
                  const origRowIdx = filteredRowIndices[displayRowIdx];
                  const sigInfo = pkSigByOrigRow.get(origRowIdx);
                  const isDeleted = Boolean(
                    sigInfo && activeTargetDeletes[sigInfo.signature]
                  );
                  const isRowFocused = focusCell?.displayRowIdx === displayRowIdx;
                  const isGeneratedLocked = isRowLockedGeneratedKey(
                    resultSet.rows[origRowIdx]
                  );
                  const rowInSelection = Boolean(
                    selectionBounds &&
                      displayRowIdx >= selectionBounds.minRow &&
                      displayRowIdx <= selectionBounds.maxRow
                  );
                  const rowEditingState =
                    editingState?.kind === 'existing' &&
                    editingState.origRowIdx === origRowIdx
                      ? editingState
                      : null;

                  return (
                    <MemoizedVirtualRow
                      key={`r-${origRowIdx}`}
                      displayRowIdx={displayRowIdx}
                      origRowIdx={origRowIdx}
                      virtualStart={virtualRow.start}
                      virtualSize={virtualRow.size}
                      isDeleted={isDeleted}
                      isRowFocused={isRowFocused}
                      isGeneratedLocked={isGeneratedLocked}
                      hasSigInfo={Boolean(sigInfo)}
                      isOuterJoinedTarget={Boolean(activeTarget?.isOuterJoined)}
                      activeTargetId={activeTarget?.id ?? null}
                      editAnalysisColumns={editAnalysis.columns}
                      isDark={isDark}
                      wordWrap={wordWrap}
                      selectionMinCol={rowInSelection ? selectionBounds!.minCol : null}
                      selectionMaxCol={rowInSelection ? selectionBounds!.maxCol : null}
                      focusedVisColPos={isRowFocused ? (focusCell?.visColPos ?? null) : null}
                      editingState={rowEditingState}
                      orderedVisibleColIndices={orderedVisibleColIndices}
                      enrichedColumns={enrichedColumns}
                      pinnedLeftOffsets={pinnedLeftOffsets}
                      deferredFilter={deferredFilter}
                      gridDateFormat={gridDateFormat}
                      language={language}
                      nullText={nullText}
                      canFkPeek={Boolean(connectionId && effectiveDb)}
                      generatedKeyLockHint={t.resGeneratedKeyLockHint}
                      readOnlyJoinRowNullKeyHint={t.resReadOnlyJoinRowNullKey}
                      resViewFullValueLabel={t.resViewFullValue}
                      rowData={resultSet.rows[origRowIdx]}
                      getColWidth={getColWidth}
                      rowChangesKey={sigInfo ? activeTargetUpdates[sigInfo.signature] : undefined}
                      handlersRef={rowHandlersRef}
                    />
                  );
                })}
              </div>
            )}
            {loadingMore && rowLimit && (
              <div
                className="flex items-center justify-center gap-1.5 border-t py-2 text-[11px]"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-panel)',
                  color: 'var(--accent-text)',
                }}
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>
                  {language === 'id'
                    ? `Memuat +${rowLimit} baris berikutnya...`
                    : `Loading +${rowLimit} more rows...`}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Excel-Style Selection Aggregate & Position Footer */}
      {!collapsed && (selectedAggregates || focusCell) && (
        <div
          className="dbvolt-no-scrollbar flex h-[26px] shrink-0 items-center justify-between gap-3 overflow-x-auto border-t px-3 font-mono-tabular text-[11px] whitespace-nowrap"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-muted)',
          }}
        >
          <div className="flex shrink-0 items-center gap-2">
            {focusCell && (
              <span>
                {t.rowLabel} {focusCell.displayRowIdx + 1} / {filteredRowIndices.length} ·{' '}
                {enrichedColumns[orderedVisibleColIndices[focusCell.visColPos]]?.name}
              </span>
            )}
          </div>

          {selectedAggregates && (
            <div className="flex shrink-0 items-center gap-3">
              <span>
                {t.resAggCount}:{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {selectedAggregates.count.toLocaleString()}
                </strong>
              </span>
              {selectedAggregates.nullCount > 0 && (
                <span>
                  {t.resAggNulls}:{' '}
                  <strong style={{ color: 'var(--text-secondary)' }}>
                    {selectedAggregates.nullCount.toLocaleString()}
                  </strong>
                </span>
              )}
              {selectedAggregates.numericCount > 0 && selectedAggregates.sum !== null && (
                <>
                  <span>
                    {t.resAggSum}:{' '}
                    <strong style={{ color: 'var(--btn-run-fg)' }}>
                      {selectedAggregates.sum.toLocaleString()}
                    </strong>
                  </span>
                  <span>
                    {t.resAggAvg}:{' '}
                    <strong style={{ color: 'var(--accent-text)' }}>
                      {selectedAggregates.avg?.toLocaleString()}
                    </strong>
                  </span>
                  <span>
                    {t.resAggMin}:{' '}
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {selectedAggregates.min?.toLocaleString()}
                    </strong>
                  </span>
                  <span>
                    {t.resAggMax}:{' '}
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {selectedAggregates.max?.toLocaleString()}
                    </strong>
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Portaled Live Foreign Key Lookup Picker */}
      {editingState &&
        activeEditingColMeta?.foreignKey &&
        connectionId &&
        (activeTarget?.database || effectiveDb) && (
          <FkLookupPopover
            open={true}
            anchorRect={editingState.anchorRect}
            connectionId={connectionId}
            database={activeTarget?.database || effectiveDb}
            dialect={dialect}
            fk={activeEditingColMeta.foreignKey}
            currentText={editingState.text}
            t={t}
            onSelectValue={(valStr) => {
              const parsed = parseInputToCellValue(valStr, activeEditingColMeta.dataType);
              commitActiveEdit(parsed);
            }}
            onClose={() => setEditingState(null)}
          />
        )}

      {/* Portaled Right-Click Cell Context Menu */}
      {cellCtxMenu && (
        <ResultCellContextMenu
          open={cellCtxMenu.open}
          x={cellCtxMenu.x}
          y={cellCtxMenu.y}
          cellValue={getEffectiveCellValue(cellCtxMenu.origRowIdx, cellCtxMenu.colIdx).val}
          columnName={enrichedColumns[cellCtxMenu.colIdx]?.name ?? ''}
          canEditCell={isCellEditable(cellCtxMenu.origRowIdx, cellCtxMenu.colIdx)}
          canSetNull={enrichedColumns[cellCtxMenu.colIdx]?.nullable !== false}
          canDuplicateRow={isSingleTableQuery && Boolean(activeTarget)}
          onDuplicateRow={() => handleDuplicateRow(cellCtxMenu.origRowIdx)}
          multiSameColCount={sameColEditableTargets.length}
          isPinned={pinnedSet.has(cellCtxMenu.colIdx)}
          hasActiveFilter={quickFilter.trim().length > 0}
          t={t}
          onClose={() => setCellCtxMenu(null)}
          onEdit={() => startEditingExistingCell(cellCtxMenu.origRowIdx, cellCtxMenu.colIdx)}
          onSetNull={() => {
            if (!activeTarget) return;
            const sigInfo = pkSigByOrigRow.get(cellCtxMenu.origRowIdx);
            const lin = editAnalysis.columns[cellCtxMenu.colIdx];
            if (!sigInfo || !lin?.dbColumnName) return;
            const origVal = resultSet.rows[cellCtxMenu.origRowIdx]?.[cellCtxMenu.colIdx] ?? null;
            stageSingleCellUpdate(activeTarget.id, sigInfo, lin.dbColumnName, origVal, null);
          }}
          onFillSelected={() => {
            const lin = editAnalysis.columns[cellCtxMenu.colIdx];
            if (!lin?.dbColumnName || sameColEditableTargets.length < 2) return;
            const curVal = getEffectiveCellValue(cellCtxMenu.origRowIdx, cellCtxMenu.colIdx).val;
            setFillModal({
              colIdx: cellCtxMenu.colIdx,
              dbColName: lin.dbColumnName,
              targetCells: sameColEditableTargets,
              valueText: curVal === null ? '' : String(curVal),
            });
          }}
          onViewFull={() => {
            const colMeta = enrichedColumns[cellCtxMenu.colIdx];
            setViewerCell({
              columnName: colMeta?.name ?? 'Value',
              dataType: colMeta?.dataType ?? '',
              value: getEffectiveCellValue(cellCtxMenu.origRowIdx, cellCtxMenu.colIdx).val,
            });
          }}
          onCopyCell={() => {
            const v = getEffectiveCellValue(cellCtxMenu.origRowIdx, cellCtxMenu.colIdx).val;
            void navigator.clipboard
              .writeText(v === null || v === undefined ? '' : String(v))
              .catch(() => undefined);
          }}
          onCopyColumn={() => {
            const vals = filteredRowIndices.map((origIdx) => {
              const v = getEffectiveCellValue(origIdx, cellCtxMenu.colIdx).val;
              return v === null || v === undefined ? '' : String(v);
            });
            void navigator.clipboard.writeText(vals.join('\n')).catch(() => undefined);
          }}
          onCopyAsIn={() => {
            const colName = enrichedColumns[cellCtxMenu.colIdx]?.name;
            const useSelectedRows =
              selectionBounds !== null && selectionBounds.maxRow > selectionBounds.minRow;
            const targetRowIndices = useSelectedRows
              ? filteredRowIndices.slice(selectionBounds.minRow, selectionBounds.maxRow + 1)
              : filteredRowIndices;
            const vals = targetRowIndices.map(
              (origIdx) => getEffectiveCellValue(origIdx, cellCtxMenu.colIdx).val
            );
            const inClause = formatSqlInClause(vals, colName);
            void navigator.clipboard.writeText(inClause).catch(() => undefined);
          }}
          onCopyRowAs={(format: RowCopyFormat) => {
            const targetOrigRowIndices =
              selectionBounds && selectionBounds.maxRow > selectionBounds.minRow
                ? filteredRowIndices.slice(selectionBounds.minRow, selectionBounds.maxRow + 1)
                : [cellCtxMenu.origRowIdx];
            const singleRowSet: BatchResultSet = {
              index: 0,
              columns: orderedVisibleColIndices.map((i) => enrichedColumns[i]),
              rows: targetOrigRowIndices.map((rIdx) =>
                orderedVisibleColIndices.map((i) => getEffectiveCellValue(rIdx, i).val)
              ),
              sourceTable: activeTarget
                ? { schema: activeTarget.schema, table: activeTarget.table }
                : resultSet.sourceTable,
              truncated: false,
              elapsedMs: 0,
            };
            const text =
              format === 'json'
                ? formatResultSetJson(singleRowSet)
                : format === 'csv'
                  ? formatResultSetCsv(singleRowSet)
                  : format === 'sql'
                    ? formatResultSetSqlInsert(singleRowSet, { dialect })
                    : format === 'sql_update'
                      ? formatResultSetSqlUpdate(singleRowSet, {
                          dialect,
                          primaryKeyColumns: effectiveKeyDbCols,
                        })
                      : formatResultSetMarkdown(singleRowSet);
            void navigator.clipboard.writeText(text).catch(() => undefined);
          }}
          onFilterEquals={() => {
            const colName = enrichedColumns[cellCtxMenu.colIdx]?.name ?? '';
            const v = getEffectiveCellValue(cellCtxMenu.origRowIdx, cellCtxMenu.colIdx).val;
            const valText = v === null ? 'null' : String(v);
            setQuickFilter(colName ? `${colName}=${valText}` : valText);
          }}
          onFilterNotEquals={() => {
            const colName = enrichedColumns[cellCtxMenu.colIdx]?.name ?? '';
            const v = getEffectiveCellValue(cellCtxMenu.origRowIdx, cellCtxMenu.colIdx).val;
            const valText = v === null ? 'null' : String(v);
            setQuickFilter(colName ? `${colName}!=${valText}` : `!${valText}`);
          }}
          onClearFilter={() => setQuickFilter('')}
          onTogglePin={() => handleTogglePinColumn(cellCtxMenu.colIdx)}
        />
      )}

      {/* Batch Fill Selected Cells Modal */}
      {fillModal && activeTarget && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setFillModal(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const isNullKeyword = fillModal.valueText.trim().toUpperCase() === 'NULL';
              const nextVal = isNullKeyword
                ? null
                : parseInputToCellValue(
                    fillModal.valueText,
                    enrichedColumns[fillModal.colIdx]?.dataType ?? ''
                  );
              for (const item of fillModal.targetCells) {
                stageSingleCellUpdate(
                  activeTarget.id,
                  { signature: item.sig, keyValues: item.keyValues },
                  fillModal.dbColName,
                  item.origVal,
                  nextVal
                );
              }
              setFillModal(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl p-4 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="text-xs font-semibold">
              {t.resFillSelectedCells} ({fillModal.dbColName} · {fillModal.targetCells.length})
            </div>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t.resFillPromptTitle}
            </p>
            <input
              type="text"
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              value={fillModal.valueText}
              onChange={(e) => setFillModal({ ...fillModal, valueText: e.target.value })}
              className="mt-2.5 w-full rounded-xl px-3 py-1.5 font-mono-tabular text-xs focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <div className="mt-3.5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFillModal(null)}
                className="rounded-lg px-3 py-1.5 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="dbvolt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold"
              >
                {t.done}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* Pretty JSON / Long Text Viewer Modal */}
      <CellValueViewerModal
        open={viewerCell !== null}
        columnName={viewerCell?.columnName ?? ''}
        dataType={viewerCell?.dataType ?? ''}
        value={viewerCell?.value ?? null}
        t={t}
        onClose={() => setViewerCell(null)}
      />

      {/* SQL Preview & Apply Modal */}
      <SqlPreviewModal
        open={previewStatements !== null}
        statements={previewStatements ?? []}
        language={language}
        openTransactionNotice={hasOpenTransaction}
        environment={environment}
        connectionName={connectionName}
        onClose={() => setPreviewStatements(null)}
        onOpenInQueryTab={(sqlText) =>
          openNewTab({
            title: `patch_${activeTarget?.table ?? 'result'}.sql`,
            connectionId,
            database: activeTarget?.database || database,
            sql: sqlText,
          })
        }
        onConfirmExecute={handleConfirmExecuteMutations}
      />

      {checklistPopup && (() => {
        const colIdx = checklistPopup.colIdx;
        const colMeta = enrichedColumns[colIdx];
        if (!colMeta) return null;

        const counts = new Map<string, { label: string; isNull: boolean; count: number }>();
        for (const row of resultSet.rows) {
          const raw = row[colIdx];
          const key = toCellFilterKey(raw);
          const prev = counts.get(key);
          if (prev) {
            prev.count += 1;
          } else {
            counts.set(key, {
              label: key === NULL_FILTER_KEY ? nullText : String(raw),
              isNull: key === NULL_FILTER_KEY,
              count: 1,
            });
          }
        }
        const q = checklistSearch.trim().toLowerCase();
        const entries = Array.from(counts.entries())
          .filter(([, info]) => !q || info.label.toLowerCase().includes(q))
          .sort((a, b) => a[1].label.localeCompare(b[1].label))
          .slice(0, 500);
        const allVisibleSelected =
          entries.length > 0 && entries.every(([k]) => checklistDraft.has(k));

        return createPortal(
          <div
            className="fixed inset-0 z-[9999]"
            onMouseDown={(e) => {
              if (
                checklistPopupRef.current &&
                !checklistPopupRef.current.contains(e.target as Node)
              ) {
                setChecklistPopup(null);
              }
            }}
          >
            <div
              ref={checklistPopupRef}
              className="fixed flex w-[296px] flex-col overflow-hidden rounded-xl border shadow-2xl"
              style={{
                left: `${checklistPopup.x}px`,
                top: `${checklistPopup.y}px`,
                maxHeight: '360px',
                backgroundColor: 'var(--bg-popover)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <div
                className="flex items-center justify-between border-b px-3 py-2 text-xs font-semibold"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <span className="truncate">
                  {language === 'id'
                    ? `Nilai Lokal Untuk '${colMeta.name}'`
                    : `Local Values for '${colMeta.name}'`}
                </span>
                <button
                  type="button"
                  onClick={() => setChecklistPopup(null)}
                  className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="border-b p-2" style={{ borderColor: 'var(--border-hairline)' }}>
                <div
                  className="flex items-center gap-1.5 rounded-md border px-2 py-1"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    autoFocus
                    value={checklistSearch}
                    onChange={(e) => setChecklistSearch(e.target.value)}
                    placeholder={language === 'id' ? 'Cari nilai...' : 'Search values...'}
                    className="min-w-0 flex-1 bg-transparent text-[11.5px] focus:outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                </div>
              </div>

              <div
                className="flex items-center justify-between border-b px-3 py-1.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--bg-panel)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={(e) => {
                      const next = new Set(checklistDraft);
                      for (const [k] of entries) {
                        if (e.target.checked) next.add(k);
                        else next.delete(k);
                      }
                      setChecklistDraft(next);
                    }}
                  />
                  <span>{language === 'id' ? 'Nilai' : 'Value'}</span>
                </label>
                <span>{language === 'id' ? 'Jumlah' : 'Count'}</span>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto py-1">
                {entries.length === 0 ? (
                  <div
                    className="py-6 text-center text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {language === 'id' ? 'Tidak ada nilai cocok.' : 'No matching values.'}
                  </div>
                ) : (
                  entries.map(([key, info]) => {
                    const checked = checklistDraft.has(key);
                    return (
                      <label
                        key={key}
                        className="flex cursor-pointer items-center justify-between gap-2 px-3 py-1 text-[11.5px] hover:bg-[var(--bg-hover)]"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = new Set(checklistDraft);
                              if (e.target.checked) next.add(key);
                              else next.delete(key);
                              setChecklistDraft(next);
                            }}
                          />
                          <span
                            className={`truncate font-mono ${info.isNull ? 'italic opacity-65' : ''}`}
                          >
                            {info.label}
                          </span>
                        </span>
                        <span
                          className="shrink-0 font-mono text-[10.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {info.count}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              <div
                className="flex items-center justify-between gap-2 border-t px-3 py-2"
                style={{
                  backgroundColor: 'var(--bg-panel)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setColumnChecklistFilters((prev) => {
                      const copy = { ...prev };
                      delete copy[colIdx];
                      return copy;
                    });
                    setChecklistPopup(null);
                  }}
                  className="text-[11px] font-medium hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {language === 'id' ? 'Bersihkan Filter' : 'Clear Filter'}
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setChecklistPopup(null)}
                    className="rounded-md border px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {language === 'id' ? 'Batal' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (checklistDraft.size === counts.size) {
                        setColumnChecklistFilters((prev) => {
                          const copy = { ...prev };
                          delete copy[colIdx];
                          return copy;
                        });
                      } else {
                        setColumnChecklistFilters((prev) => ({
                          ...prev,
                          [colIdx]: Array.from(checklistDraft),
                        }));
                      }
                      setChecklistPopup(null);
                    }}
                    className="dbvolt-btn-primary rounded-md px-2.5 py-1 text-[11px] font-medium"
                  >
                    {language === 'id' ? 'Terapkan Filter' : 'Apply Filter'}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {colHeaderCtxMenu && (() => {
        const colMeta = enrichedColumns[colHeaderCtxMenu.colIdx];
        if (!colMeta) return null;
        const cIdx = colHeaderCtxMenu.colIdx;
        const isPinnedCol = pinnedColIndices.includes(cIdx);
        return createPortal(
          <div
            className="fixed inset-0 z-[9998]"
            onClick={() => setColHeaderCtxMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setColHeaderCtxMenu(null);
            }}
          >
            <div
              role="menu"
              onClick={(e) => e.stopPropagation()}
              className="fixed z-[9999] w-56 rounded-xl py-1.5 shadow-2xl"
              style={{
                left: `${Math.max(8, Math.min(colHeaderCtxMenu.x, window.innerWidth - 236))}px`,
                top: `${Math.max(8, Math.min(colHeaderCtxMenu.y, window.innerHeight - 280))}px`,
                backgroundColor: 'var(--bg-popover)',
                border: '1px solid var(--border-popover)',
                color: 'var(--text-primary)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(colMeta.name).catch(() => undefined);
                  setColHeaderCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>{language === 'id' ? 'Salin Nama Kolom' : 'Copy Column Name'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(`${colMeta.name} (${colMeta.dataType || 'unknown'})`)
                    .catch(() => undefined);
                  setColHeaderCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>{language === 'id' ? 'Salin Metadata Kolom' : 'Copy Column Metadata'}</span>
              </button>

              <div className="my-1 border-t" style={{ borderColor: 'var(--border-hairline)' }} />

              <button
                type="button"
                onClick={() => {
                  setSort({ colIdx: cIdx, dir: 'asc' });
                  setColHeaderCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <ArrowUp className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>{language === 'id' ? 'Urutkan Naik (A–Z)' : 'Sort Ascending (A–Z)'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSort({ colIdx: cIdx, dir: 'desc' });
                  setColHeaderCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <ArrowDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>{language === 'id' ? 'Urutkan Turun (Z–A)' : 'Sort Descending (Z–A)'}</span>
              </button>

              <div className="my-1 border-t" style={{ borderColor: 'var(--border-hairline)' }} />

              <button
                type="button"
                onClick={() => {
                  handleTogglePinColumn(cIdx);
                  setColHeaderCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Pin className="h-3.5 w-3.5 shrink-0" style={{ color: isPinnedCol ? '#fbbf24' : 'var(--text-muted)' }} />
                <span>
                  {isPinnedCol
                    ? language === 'id'
                      ? 'Lepas Beku Kolom'
                      : 'Unfreeze Column'
                    : language === 'id'
                      ? 'Bekukan Kolom Ini'
                      : 'Freeze Column'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setHiddenColIndices((prev) => (prev.includes(cIdx) ? prev : [...prev, cIdx]));
                  setColHeaderCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <EyeOff className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>{language === 'id' ? 'Sembunyikan Kolom Ini' : 'Hide Column'}</span>
              </button>
              {hiddenColIndices.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setHiddenColIndices([]);
                    setColHeaderCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <Eye className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <span>
                    {language === 'id'
                      ? `Tampilkan Semua Kolom (${hiddenColIndices.length})`
                      : `Show All Columns (${hiddenColIndices.length})`}
                  </span>
                </button>
              )}
            </div>
          </div>,
          document.body
        );
      })()}

      {rowGutterCtxMenu && (() => {
        const { origRowIdx } = rowGutterCtxMenu;
        const targetOrigRowIndices =
          selectionBounds && selectionBounds.maxRow > selectionBounds.minRow
            ? filteredRowIndices.slice(selectionBounds.minRow, selectionBounds.maxRow + 1)
            : [origRowIdx];
        const rowCountLabel =
          targetOrigRowIndices.length > 1
            ? ` (${targetOrigRowIndices.length} ${language === 'id' ? 'baris' : 'rows'})`
            : ` #${origRowIdx + 1}`;
        const copyRowsAs = (format: RowCopyFormat): void => {
          const sliceSet: BatchResultSet = {
            index: 0,
            columns: orderedVisibleColIndices.map((i) => enrichedColumns[i]),
            rows: targetOrigRowIndices.map((rIdx) =>
              orderedVisibleColIndices.map((i) => getEffectiveCellValue(rIdx, i).val)
            ),
            sourceTable: activeTarget
              ? { schema: activeTarget.schema, table: activeTarget.table }
              : resultSet.sourceTable,
            truncated: false,
            elapsedMs: 0,
          };
          const text =
            format === 'json'
              ? formatResultSetJson(sliceSet)
              : format === 'csv'
                ? formatResultSetCsv(sliceSet)
                : format === 'sql'
                  ? formatResultSetSqlInsert(sliceSet, { dialect })
                  : format === 'sql_update'
                    ? formatResultSetSqlUpdate(sliceSet, {
                        dialect,
                        primaryKeyColumns: effectiveKeyDbCols,
                      })
                    : formatResultSetMarkdown(sliceSet);
          void navigator.clipboard.writeText(text).catch(() => undefined);
          setRowGutterCtxMenu(null);
        };
        const sigInfo = pkSigByOrigRow.get(origRowIdx);
        const isRowMarkedDelete = Boolean(sigInfo && activeTargetDeletes[sigInfo.signature]);
        const canDeleteThisRow = Boolean(
          activeTarget &&
            canMutateTargetRows &&
            sigInfo &&
            !isRowLockedGeneratedKey(resultSet.rows[origRowIdx])
        );

        return createPortal(
          <div
            className="fixed inset-0 z-[9998]"
            onClick={() => setRowGutterCtxMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setRowGutterCtxMenu(null);
            }}
          >
            <div
              role="menu"
              onClick={(e) => e.stopPropagation()}
              className="fixed z-[9999] w-60 rounded-xl py-1.5 shadow-2xl"
              style={{
                left: `${Math.max(8, Math.min(rowGutterCtxMenu.x, window.innerWidth - 250))}px`,
                top: `${Math.max(8, Math.min(rowGutterCtxMenu.y, window.innerHeight - 320))}px`,
                backgroundColor: 'var(--bg-popover)',
                border: '1px solid var(--border-popover)',
                color: 'var(--text-primary)',
              }}
            >
              <div
                className="px-3 py-1 font-mono text-[10.5px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--text-muted)' }}
              >
                {language === 'id' ? 'Aksi Baris' : 'Row Actions'}
                {rowCountLabel}
              </div>

              <button
                type="button"
                onClick={() => {
                  inspectGridRow({
                    columns: enrichedColumns,
                    row: resultSet.rows[origRowIdx],
                    rowIndex: origRowIdx + 1,
                    tableLabel: labelTable,
                  });
                  setViewMode('record');
                  setRowGutterCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Eye className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                <span>{language === 'id' ? 'Lihat di Record View' : 'Open in Record View'}</span>
              </button>

              <div className="my-1 border-t" style={{ borderColor: 'var(--border-hairline)' }} />

              <button
                type="button"
                onClick={() => copyRowsAs('json')}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>{language === 'id' ? 'Salin sebagai JSON' : 'Copy as JSON'}</span>
              </button>
              <button
                type="button"
                onClick={() => copyRowsAs('sql')}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>{language === 'id' ? 'Salin sebagai SQL INSERT' : 'Copy as SQL INSERT'}</span>
              </button>
              <button
                type="button"
                onClick={() => copyRowsAs('sql_update')}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>{language === 'id' ? 'Salin sebagai SQL UPDATE' : 'Copy as SQL UPDATE'}</span>
              </button>
              <button
                type="button"
                onClick={() => copyRowsAs('csv')}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>{language === 'id' ? 'Salin sebagai CSV' : 'Copy as CSV'}</span>
              </button>
              <button
                type="button"
                onClick={() => copyRowsAs('markdown')}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span>{language === 'id' ? 'Salin sebagai Markdown' : 'Copy as Markdown'}</span>
              </button>

              {(isSingleTableQuery || canDeleteThisRow) && (
                <div className="my-1 border-t" style={{ borderColor: 'var(--border-hairline)' }} />
              )}

              {isSingleTableQuery && activeTarget && (
                <button
                  type="button"
                  onClick={() => {
                    handleDuplicateRow(origRowIdx);
                    setRowGutterCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />
                  <span>{t.rowCtxDuplicateRow}</span>
                </button>
              )}

              {canDeleteThisRow && activeTarget && sigInfo && (
                <button
                  type="button"
                  onClick={() => {
                    setStagedDeletesByTarget((prev) => {
                      const cur = { ...(prev[activeTarget.id] ?? {}) };
                      if (cur[sigInfo.signature]) {
                        delete cur[sigInfo.signature];
                      } else {
                        cur[sigInfo.signature] = sigInfo.keyValues;
                      }
                      return { ...prev, [activeTarget.id]: cur };
                    });
                    setRowGutterCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ color: isRowMarkedDelete ? 'var(--status-ok)' : 'var(--status-err)' }}
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {isRowMarkedDelete
                      ? language === 'id'
                        ? 'Batal Hapus Baris'
                        : 'Undo Delete Row'
                      : language === 'id'
                        ? 'Hapus Baris Ini'
                        : 'Delete Row'}
                  </span>
                </button>
              )}
            </div>
          </div>,
          document.body
        );
      })()}
    </div>
  );
}
