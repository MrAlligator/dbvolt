import type { ResultSortState } from '../../../shared/result-grid-utils';
import type { CellValue } from '../../../shared/types';

export interface StagedTargetUpdateEntry {
  keyValues: Record<string, CellValue>;
  changesByDbCol: Record<string, CellValue>;
}

export interface StagedResultInsertRow {
  tempId: string;
  valuesByDbCol: Record<string, CellValue | undefined>;
}

export interface ResultGridPersistedState {
  columnWidths: Record<number, number>;
  pinnedColIndices: number[];
  hiddenColIndices: number[];
  sort: ResultSortState;
  quickFilter: string;
  selectedTargetId: string | null;
  virtualKeyColsByTarget: Record<string, string[]>;
  stagedUpdatesByTarget: Record<string, Record<string, StagedTargetUpdateEntry>>;
  stagedDeletesByTarget: Record<string, Record<string, Record<string, CellValue>>>;
  stagedInserts: StagedResultInsertRow[];
  lockedInsertedRowIndices?: number[];
  scrollTop?: number;
  scrollLeft?: number;
  showColumnFilters?: boolean;
  columnFilters?: Record<number, string>;
  columnChecklistFilters?: Record<number, string[]>;
}

const MAX_RESULT_GRID_CACHE_ENTRIES = 60;
const gridCache = new Map<string, ResultGridPersistedState>();
const lockedGeneratedRowRefs = new WeakSet<CellValue[]>();

export function markRowLockedGeneratedKey(row: CellValue[]): void {
  lockedGeneratedRowRefs.add(row);
}

export function isRowLockedGeneratedKey(row: CellValue[] | undefined): boolean {
  return row ? lockedGeneratedRowRefs.has(row) : false;
}

export function buildResultGridCacheKey(
  tabId: string,
  resultTabId: string | null | undefined,
  resultSetIndex: number
): string {
  return `${tabId}::${resultTabId || 'default'}::${resultSetIndex}`;
}

export function getResultGridState(key: string): ResultGridPersistedState | undefined {
  const hit = gridCache.get(key);
  if (hit) {
    gridCache.delete(key);
    gridCache.set(key, hit);
  }
  return hit;
}

export function setResultGridState(key: string, state: ResultGridPersistedState): void {
  if (gridCache.has(key)) {
    gridCache.delete(key);
  }
  gridCache.set(key, state);
  while (gridCache.size > MAX_RESULT_GRID_CACHE_ENTRIES) {
    const oldest = gridCache.keys().next().value;
    if (oldest === undefined) break;
    gridCache.delete(oldest);
  }
}

export function clearResultGridStatesForPrefix(prefix: string): void {
  if (!prefix) {
    gridCache.clear();
    return;
  }
  for (const key of [...gridCache.keys()]) {
    if (key.startsWith(prefix)) {
      gridCache.delete(key);
    }
  }
}

export function countStagedMutationsInState(
  state: ResultGridPersistedState | undefined
): number {
  if (!state) return 0;
  let total = state.stagedInserts.length;
  for (const [targetId, bySig] of Object.entries(state.stagedUpdatesByTarget)) {
    const delMap = state.stagedDeletesByTarget[targetId] ?? {};
    for (const [sig, entry] of Object.entries(bySig)) {
      if (!delMap[sig] && Object.keys(entry.changesByDbCol).length > 0) {
        total++;
      }
    }
  }
  for (const delMap of Object.values(state.stagedDeletesByTarget)) {
    total += Object.keys(delMap).length;
  }
  return total;
}

export function hasDirtyResultGridForTab(tabId: string, resultTabId?: string): boolean {
  const prefix = resultTabId ? `${tabId}::${resultTabId}::` : `${tabId}::`;
  for (const [key, state] of gridCache.entries()) {
    if (key.startsWith(prefix) && countStagedMutationsInState(state) > 0) {
      return true;
    }
  }
  return false;
}
