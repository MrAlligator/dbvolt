import React, { useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  MoreHorizontal,
  Search,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import type { DbDialect, SavedQueryItem } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import {
  DBVOLT_DRAG_META_MIME,
  DBVOLT_DRAG_SQL_MIME,
  type DragMetaPayload,
} from '../utils/explorer-actions';
import { filterAndRankSavedQueries } from '../utils/saved-queries-client';
import { ExplorerContextMenu, type ExplorerMenuEntry } from './ExplorerContextMenu';

const DIALECT_DOT: Record<DbDialect, string> = {
  mssql: '#60a5fa',
  postgres: '#818cf8',
  mysql: '#38bdf8',
  sqlite: '#34d399',
};

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function summarizeSqlPreview(sql: string): string {
  const collapsed = sql
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('--'))
    .slice(0, 2)
    .join('\n');
  return collapsed || sql.trim().slice(0, 120) || '-- Empty query';
}

export function QueryVaultPane(): React.JSX.Element {
  const savedQueries = useWorkspaceStore((s) => s.savedQueries);
  const connections = useWorkspaceStore((s) => s.connections);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const language = useWorkspaceStore((s) => s.language);

  const openSavedQueryInTab = useWorkspaceStore((s) => s.openSavedQueryInTab);
  const openSaveToVaultModal = useWorkspaceStore((s) => s.openSaveToVaultModal);
  const openEditVaultItemModal = useWorkspaceStore((s) => s.openEditVaultItemModal);
  const togglePinSavedQuery = useWorkspaceStore((s) => s.togglePinSavedQuery);
  const duplicateSavedQuery = useWorkspaceStore((s) => s.duplicateSavedQuery);
  const deleteSavedQuery = useWorkspaceStore((s) => s.deleteSavedQuery);

  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const activeQueryTab =
    activeTab && (!activeTab.tabType || activeTab.tabType === 'query')
      ? activeTab
      : null;

  const [search, setSearch] = useState('');
  const [selectedCollection, setSelectedCollection] = useState<string>('ALL');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [cardMenu, setCardMenu] = useState<{
    x: number;
    y: number;
    item: SavedQueryItem;
  } | null>(null);

  useEffect(() => {
    if (!cardMenu) return;
    const close = (): void => setCardMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [cardMenu]);

  const collections = useMemo(() => {
    const set = new Set<string>();
    for (const q of savedQueries) {
      if (q.collection?.trim()) {
        set.add(q.collection.trim());
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [savedQueries]);

  const filteredItems = useMemo(
    () =>
      filterAndRankSavedQueries(savedQueries, {
        search,
        collection: selectedCollection,
        pinnedOnly,
      }),
    [savedQueries, search, selectedCollection, pinnedOnly]
  );

  const handleExportItemToDisk = async (item: SavedQueryItem): Promise<void> => {
    const safeFile = `${item.title.replace(/[<>:"/\\|?*]+/g, '_').trim() || 'query'}.sql`;
    if (window.dbvolt?.files?.saveSql) {
      await window.dbvolt.files.saveSql({
        filePath: null,
        content: item.sql,
      });
      return;
    }
    const blob = new Blob([item.sql], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeFile;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const buildCardMenuEntries = (item: SavedQueryItem): ExplorerMenuEntry[] => [
    {
      kind: 'item',
      id: 'open-vault-tab',
      label: t.vaultOpenInTab,
      icon: <ExternalLink className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
      bold: true,
      onSelect: () => {
        openSavedQueryInTab(item.id);
      },
    },
    {
      kind: 'item',
      id: 'pin-vault-item',
      label: item.pinned ? t.ctxUnpin : t.ctxPin,
      icon: (
        <Star
          className="h-3.5 w-3.5"
          style={{ color: '#fbbf24' }}
          fill={item.pinned ? '#fbbf24' : 'none'}
        />
      ),
      onSelect: () => void togglePinSavedQuery(item.id),
    },
    {
      kind: 'item',
      id: 'edit-vault-meta',
      label: t.vaultRenameOrTag,
      icon: <Edit3 className="h-3.5 w-3.5" />,
      onSelect: () => openEditVaultItemModal(item),
    },
    {
      kind: 'item',
      id: 'dup-vault-item',
      label: t.duplicateBtn,
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => void duplicateSavedQuery(item.id),
    },
    { kind: 'separator' },
    {
      kind: 'item',
      id: 'export-vault-disk',
      label: t.vaultExportDiskSql,
      icon: <Download className="h-3.5 w-3.5" />,
      onSelect: () => void handleExportItemToDisk(item),
    },
    { kind: 'separator' },
    {
      kind: 'item',
      id: 'del-vault-item',
      label: t.deleteBtn,
      icon: <Trash2 className="h-3.5 w-3.5" />,
      danger: true,
      onSelect: () => void deleteSavedQuery(item.id),
    },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Search + Quick Save Active Tab Bar */}
      <div
        className="space-y-2 border-b px-2.5 py-2"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.vaultSearchPlaceholder}
              aria-label={t.vaultSearchPlaceholder}
              className="w-full rounded-lg py-1.5 pr-2.5 pl-7 text-xs focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {activeQueryTab && (
            <button
              type="button"
              onClick={() => openSaveToVaultModal(activeQueryTab.id)}
              title={`${t.vaultSaveActiveBtn} (Ctrl+S)`}
              aria-label={t.vaultSaveActiveBtn}
              className="flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Collection & Pinned Filter Pills */}
        {savedQueries.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => {
                setSelectedCollection('ALL');
                setPinnedOnly(false);
              }}
              className="shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium transition-colors"
              style={{
                backgroundColor:
                  selectedCollection === 'ALL' && !pinnedOnly
                    ? 'var(--accent-soft)'
                    : 'var(--bg-hover)',
                color:
                  selectedCollection === 'ALL' && !pinnedOnly
                    ? 'var(--accent-text)'
                    : 'var(--text-secondary)',
              }}
            >
              {t.vaultFilterAll} ({savedQueries.length})
            </button>

            <button
              type="button"
              onClick={() => setPinnedOnly((v) => !v)}
              className="flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium transition-colors"
              style={{
                backgroundColor: pinnedOnly ? 'rgba(251, 191, 36, 0.16)' : 'var(--bg-hover)',
                color: pinnedOnly ? '#fbbf24' : 'var(--text-secondary)',
              }}
            >
              <Star className="h-2.5 w-2.5" fill={pinnedOnly ? '#fbbf24' : 'none'} />
              <span>{t.vaultFilterPinned}</span>
            </button>

            {collections.map((col) => {
              const active = selectedCollection === col;
              return (
                <button
                  key={col}
                  type="button"
                  onClick={() => setSelectedCollection(active ? 'ALL' : col)}
                  className="shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-hover)',
                    color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                  }}
                >
                  {col}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Vault Snippet Cards List */}
      <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
        {savedQueries.length === 0 ? (
          <div className="flex flex-col items-center px-3 py-10 text-center">
            <div
              className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-text)',
              }}
            >
              <Sparkles className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold">{t.vaultEmptyTitle}</p>
            <p
              className="mt-1 text-[11.5px] leading-relaxed"
              style={{ color: 'var(--text-muted)' }}
            >
              {t.vaultEmptyHint}
            </p>
            {activeQueryTab && (
              <button
                type="button"
                onClick={() => openSaveToVaultModal(activeQueryTab.id)}
                className="mt-4 flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>{t.vaultSaveActiveBtn}</span>
              </button>
            )}
          </div>
        ) : filteredItems.length === 0 ? (
          <div
            className="px-3 py-8 text-center text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            {t.noMatchingObjects}
          </div>
        ) : (
          filteredItems.map((item) => {
            const conn = connections.find((c) => c.id === item.connectionId) ?? null;
            const isOpenActive = activeTab?.savedQueryId === item.id;
            const dotColor = conn ? conn.color || DIALECT_DOT[conn.dialect] : '#94a3b8';

            const dragPayload: DragMetaPayload = {
              connectionId: item.connectionId ?? connections[0]?.id ?? '',
              database: item.database ?? '',
              sql: item.sql,
              fullQuerySql: item.sql,
            };

            return (
              <div
                key={item.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'copy';
                  e.dataTransfer.setData(DBVOLT_DRAG_SQL_MIME, item.sql);
                  e.dataTransfer.setData(DBVOLT_DRAG_META_MIME, JSON.stringify(dragPayload));
                  e.dataTransfer.setData('text/plain', item.sql);
                }}
                onClick={() => openSavedQueryInTab(item.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setCardMenu({ x: e.clientX, y: e.clientY, item });
                }}
                className="group cursor-pointer rounded-xl p-2.5 transition-all hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: isOpenActive ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  border: `1px solid ${
                    isOpenActive ? 'var(--accent)' : 'var(--border-hairline)'
                  }`,
                }}
              >
                {/* Card Header: Title + Star + Menu */}
                <div className="flex items-start justify-between gap-1.5">
                  <span
                    className="truncate text-xs font-semibold"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {item.title}
                  </span>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void togglePinSavedQuery(item.id);
                      }}
                      aria-label={item.pinned ? t.ctxUnpin : t.ctxPin}
                      className={`rounded p-1 transition-opacity hover:bg-[var(--bg-active)] ${
                        item.pinned ? 'opacity-100' : 'opacity-0 group-hover:opacity-80'
                      }`}
                    >
                      <Star
                        className="h-3 w-3"
                        style={{ color: '#fbbf24' }}
                        fill={item.pinned ? '#fbbf24' : 'none'}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        setCardMenu({ x: rect.right, y: rect.bottom, item });
                      }}
                      aria-label={`Actions for ${item.title}`}
                      className="rounded p-1 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--bg-active)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Metadata Badges: Connection/Database + Collection + Date */}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                  {conn && (
                    <span
                      className="inline-flex max-w-40 items-center gap-1 truncate rounded-md px-1.5 py-0.5 font-medium"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: dotColor }}
                      />
                      <span className="truncate">
                        {item.database ? `${conn.name} · ${item.database}` : conn.name}
                      </span>
                    </span>
                  )}

                  {item.collection && (
                    <span
                      className="rounded-md px-1.5 py-0.5 font-medium"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent-text)',
                      }}
                    >
                      {item.collection}
                    </span>
                  )}

                  <span className="ml-auto font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                    {formatShortDate(item.updatedAt)}
                  </span>
                </div>

                {/* 2-Line SQL Code Preview Box */}
                <pre
                  className="mt-2 line-clamp-2 overflow-hidden rounded-lg px-2 py-1.5 font-mono-tabular text-[10.5px] leading-snug whitespace-pre-wrap"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {summarizeSqlPreview(item.sql)}
                </pre>
              </div>
            );
          })
        )}
      </div>

      {cardMenu && (
        <ExplorerContextMenu
          x={cardMenu.x}
          y={cardMenu.y}
          entries={buildCardMenuEntries(cardMenu.item)}
          fullMenu
          fullMenuLabel={t.ctxUseFullMenu}
          onToggleFullMenu={() => undefined}
          onClose={() => setCardMenu(null)}
        />
      )}
    </div>
  );
}
