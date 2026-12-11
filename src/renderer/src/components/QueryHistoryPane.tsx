import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CornerDownLeft,
  FilePlus2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return new Date(ts).toLocaleDateString();
}

export const QueryHistoryPane: React.FC = () => {
  const language = useWorkspaceStore((s) => s.language);
  const queryHistory = useWorkspaceStore((s) => s.queryHistory);
  const clearQueryHistory = useWorkspaceStore((s) => s.clearQueryHistory);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const insertSqlIntoActiveTab = useWorkspaceStore((s) => s.insertSqlIntoActiveTab);

  const [search, setSearch] = useState('');
  const [errorsOnly, setErrorsOnly] = useState(false);

  const t = getTranslations(language);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queryHistory.filter((item) => {
      if (errorsOnly && item.status !== 'error') return false;
      if (!q) return true;
      return (
        item.sql.toLowerCase().includes(q) ||
        (item.connectionName ?? '').toLowerCase().includes(q) ||
        (item.database ?? '').toLowerCase().includes(q) ||
        (item.errorMessage ?? '').toLowerCase().includes(q)
      );
    });
  }, [queryHistory, search, errorsOnly]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Search + filter bar */}
      <div
        className="flex flex-col gap-1.5 px-2.5 py-2"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div
          className="flex items-center gap-1.5 rounded-lg px-2 py-1"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.historySearchPlaceholder}
            className="min-w-0 flex-1 bg-transparent text-[11.5px] outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="rounded p-0.5 hover:bg-white/10"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setErrorsOnly((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition-colors"
            style={{
              backgroundColor: errorsOnly
                ? 'rgba(244, 63, 94, 0.16)'
                : 'var(--bg-control)',
              color: errorsOnly ? '#fb7185' : 'var(--text-secondary)',
              border: `1px solid ${
                errorsOnly ? 'rgba(244, 63, 94, 0.45)' : 'var(--border-hairline)'
              }`,
            }}
          >
            <AlertCircle className="h-3 w-3" />
            <span>{t.historyErrorsOnly}</span>
          </button>

          {queryHistory.length > 0 && (
            <button
              type="button"
              onClick={() => void clearQueryHistory()}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition-colors hover:bg-rose-500/15"
              style={{
                color: 'var(--text-muted)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <Trash2 className="h-3 w-3" />
              <span>{t.historyClearBtn}</span>
            </button>
          )}
        </div>
      </div>

      {/* History list */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 space-y-1.5">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <Clock
              className="mb-2 h-6 w-6 opacity-40"
              style={{ color: 'var(--text-muted)' }}
            />
            <div
              className="text-[12px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t.historyEmptyTitle}
            </div>
            <p
              className="mt-1 text-[11px] leading-relaxed"
              style={{ color: 'var(--text-muted)' }}
            >
              {t.historyEmptyHint}
            </p>
          </div>
        ) : (
          filtered.map((item) => {
            const isErr = item.status === 'error';
            return (
              <div
                key={item.id}
                className="group rounded-lg p-2 transition-colors"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: `1px solid ${
                    isErr ? 'rgba(244, 63, 94, 0.35)' : 'var(--border-hairline)'
                  }`,
                }}
              >
                <div className="mb-1 flex items-center justify-between gap-1.5 text-[10.5px]">
                  <div className="flex min-w-0 items-center gap-1.5">
                    {isErr ? (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    )}
                    <span
                      className="truncate font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                      title={`${item.connectionName ?? 'Disconnected'}${item.database ? ` / ${item.database}` : ''}`}
                    >
                      {item.connectionName ?? 'Disconnected'}
                      {item.database ? ` · ${item.database}` : ''}
                    </span>
                  </div>
                  <span
                    className="shrink-0 font-mono-tabular"
                    style={{ color: 'var(--text-muted)' }}
                    title={item.executedAt}
                  >
                    {formatRelativeTime(item.executedAt)}
                  </span>
                </div>

                <pre
                  className="line-clamp-3 overflow-hidden whitespace-pre-wrap break-words rounded px-1.5 py-1 font-mono text-[11px] leading-snug"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {item.sql}
                </pre>

                {isErr && item.errorMessage && (
                  <div className="mt-1 line-clamp-2 text-[10.5px] text-rose-400">
                    {item.errorMessage}
                  </div>
                )}

                <div className="mt-1.5 flex items-center justify-between gap-1.5 text-[10.5px]">
                  <span
                    className="font-mono-tabular"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {item.durationMs} ms · {item.rowCount} rows
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => insertSqlIntoActiveTab(item.sql)}
                      title={t.historyInsertSql}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-white/10"
                      style={{
                        color: 'var(--text-secondary)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <CornerDownLeft className="h-3 w-3" />
                      <span>{t.historyInsertSql}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openNewTab({
                          connectionId: item.connectionId,
                          database: item.database,
                          sql: item.sql,
                        })
                      }
                      title={t.historyOpenNewTab}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-white/10"
                      style={{
                        color: 'var(--accent-text)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <FilePlus2 className="h-3 w-3" />
                      <span>{t.historyOpenNewTab}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
