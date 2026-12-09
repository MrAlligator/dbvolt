import type {
  DbVoltApi,
  SavedQueryInput,
  SavedQueryItem,
} from '../../../shared/types';

const FALLBACK_STORAGE_KEY = 'dbvolt:saved-queries-fallback';

let memoryFallbackStore: SavedQueryItem[] = [];

function readFallbackItems(): SavedQueryItem[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(FALLBACK_STORAGE_KEY);
      if (raw) {
        return JSON.parse(raw) as SavedQueryItem[];
      }
    }
  } catch {
    // Headless test fallback
  }
  return memoryFallbackStore;
}

function writeFallbackItems(items: SavedQueryItem[]): void {
  memoryFallbackStore = items;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // Headless test fallback
  }
}

function clearFallbackItems(): void {
  memoryFallbackStore = [];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(FALLBACK_STORAGE_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

export async function listVaultQueriesWithFallback(
  api: DbVoltApi
): Promise<SavedQueryItem[]> {
  if (api.savedQueries?.list && api.savedQueries?.save) {
    // If any scripts were saved during HMR before preload restarted, sync them once into SQLite!
    const pendingFallback = readFallbackItems();
    if (pendingFallback.length > 0) {
      for (const item of pendingFallback) {
        await api.savedQueries.save({
          id: item.id,
          title: item.title,
          collection: item.collection,
          sql: item.sql,
          connectionId: item.connectionId,
          database: item.database,
          pinned: item.pinned,
        });
      }
      clearFallbackItems();
    }
    return api.savedQueries.list();
  }
  return [...readFallbackItems()].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export async function saveVaultQueryWithFallback(
  api: DbVoltApi,
  input: SavedQueryInput
): Promise<SavedQueryItem> {
  if (api.savedQueries?.save) {
    return api.savedQueries.save(input);
  }
  const items = [...readFallbackItems()];
  const now = new Date().toISOString();
  const id = input.id ?? `vq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const existingIdx = items.findIndex((i) => i.id === id);

  const saved: SavedQueryItem = {
    id,
    title: input.title.trim() || 'Untitled Query',
    collection: input.collection?.trim() || undefined,
    sql: input.sql,
    connectionId: input.connectionId ?? null,
    database: input.database ?? null,
    pinned:
      input.pinned !== undefined
        ? Boolean(input.pinned)
        : existingIdx >= 0
          ? items[existingIdx].pinned
          : false,
    createdAt: existingIdx >= 0 ? items[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    items[existingIdx] = saved;
  } else {
    items.unshift(saved);
  }
  writeFallbackItems(items);
  return saved;
}

export async function deleteVaultQueryWithFallback(
  api: DbVoltApi,
  id: string
): Promise<void> {
  if (api.savedQueries?.delete) {
    await api.savedQueries.delete(id);
    return;
  }
  const remaining = readFallbackItems().filter((i) => i.id !== id);
  writeFallbackItems(remaining);
}

export function inferSmartQueryTitle(currentTabTitle: string, sql: string): string {
  const cleanTab = currentTabTitle.replace(/\.sql$/i, '').trim();
  if (cleanTab && !/^Query\s+\d+$/i.test(cleanTab) && !/^new_(table|view|procedure|function)$/i.test(cleanTab)) {
    return cleanTab;
  }

  const stripQuotes = (raw: string): string =>
    raw.replace(/^[\["`]|[\]"`]$/g, '').trim();

  const ident = `(?:\\[[^\\]]+\\]|"[^"]+"|\`[^\`]+\`|[A-Za-z_][A-Za-z0-9_$]*)`;
  const fromMatch = new RegExp(
    `\\b(?:FROM|INTO|UPDATE|TABLE)\\s+(?:${ident}\\s*\\.\\s*)?(${ident})`,
    'i'
  ).exec(sql);
  if (fromMatch?.[1]) {
    return `${stripQuotes(fromMatch[1])}_query`;
  }

  const execMatch = new RegExp(
    `\\b(?:EXEC|EXECUTE|CALL)\\s+(?:${ident}\\s*\\.\\s*)?(${ident})`,
    'i'
  ).exec(sql);
  if (execMatch?.[1]) {
    return stripQuotes(execMatch[1]);
  }

  return cleanTab || 'Saved Query';
}

export function filterAndRankSavedQueries(
  items: SavedQueryItem[],
  opts: {
    search: string;
    collection: string;
    pinnedOnly: boolean;
  }
): SavedQueryItem[] {
  const q = opts.search.trim().toLowerCase();

  return [...items]
    .filter((item) => {
      if (opts.pinnedOnly && !item.pinned) return false;
      if (
        opts.collection &&
        opts.collection !== 'ALL' &&
        (item.collection ?? '') !== opts.collection
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.collection ?? '').toLowerCase().includes(q) ||
        (item.database ?? '').toLowerCase().includes(q) ||
        item.sql.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
}
