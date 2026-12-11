import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Info,
  OctagonX,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  buildKillSessionSql,
  findSessionIdColumnIndex,
} from '../../../shared/db-diagnostics';
import {
  formatResultSetCsv,
  formatResultSetJson,
} from '../../../shared/export-formatters';
import type { BatchResultSet } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore, type WorkspaceTab } from '../store/workspace-store';
import { fetchDiagnosticResultWithFallback } from '../utils/object-data-client';
import {
  getCachedDiagnosticView,
  setCachedDiagnosticView,
} from '../utils/object-view-cache';
import { FullGridSkeleton, LoadingProgressBar } from './TableSkeleton';

function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SystemDiagnosticPane({ tab }: { tab: WorkspaceTab }): React.JSX.Element {
  const connections = useWorkspaceStore((s) => s.connections);
  const language = useWorkspaceStore((s) => s.language);
  const inspectGridRow = useWorkspaceStore((s) => s.inspectGridRow);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);

  const t = getTranslations(language);
  const target = tab.diagnosticTarget;
  const conn = connections.find((c) => c.id === target?.connectionId) ?? null;
  const diagCacheKey = target
    ? `${target.connectionId}::${target.database}::${target.kind}`
    : tab.id;
  const initialDiag = getCachedDiagnosticView(diagCacheKey);

  const [resultSet, setResultSet] = useState<BatchResultSet | null>(
    () => initialDiag?.resultSet ?? null
  );
  const [executedSql, setExecutedSql] = useState(() => initialDiag?.executedSql ?? '');
  const [elapsedMs, setElapsedMs] = useState(() => initialDiag?.elapsedMs ?? 0);
  const [loading, setLoading] = useState<boolean>(() => !initialDiag);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);
  const [pendingKill, setPendingKill] = useState<{ sessionId: string; sql: string } | null>(null);
  const [killing, setKilling] = useState(false);
  const [killStatus, setKillStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const loadDiagnostics = async (): Promise<void> => {
    if (!conn || !target) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchDiagnosticResultWithFallback(window.dbvolt, conn.dialect, {
        connectionId: conn.id,
        database: target.database,
        kind: target.kind,
      });
      setExecutedSql(res.sql);
      setResultSet(res.resultSet);
      setElapsedMs(res.elapsedMs);
      setCachedDiagnosticView(diagCacheKey, {
        resultSet: res.resultSet,
        executedSql: res.sql,
        elapsedMs: res.elapsedMs,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSearch('');
    if (getCachedDiagnosticView(diagCacheKey)) {
      return;
    }
    void loadDiagnostics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagCacheKey]);

  const columns = resultSet?.columns ?? [];
  const allRows = resultSet?.rows ?? [];

  const sessionIdColIdx = useMemo(() => {
    if (target?.kind !== 'sessions' && target?.kind !== 'locks') return -1;
    if (!conn) return -1;
    return findSessionIdColumnIndex(conn.dialect, columns);
  }, [target?.kind, conn, columns]);

  const handleConfirmKill = async (): Promise<void> => {
    if (!conn || !target || !pendingKill) return;
    if (conn.readOnly) {
      setKillStatus({
        ok: false,
        text:
          language === 'id'
            ? `Koneksi "${conn.name}" berstatus Read-Only — tidak dapat menghentikan session.`
            : `Connection "${conn.name}" is Read-Only — cannot terminate sessions.`,
      });
      setPendingKill(null);
      return;
    }
    setKilling(true);
    setKillStatus(null);
    try {
      const res = await window.dbvolt.query.execute({
        tabId: tab.id,
        connectionId: conn.id,
        database: target.database,
        sql: pendingKill.sql,
        rowLimit: 10,
      });
      const errMsg = res.messages.find((m) => m.level === 'error')?.text;
      if (errMsg) {
        throw new Error(errMsg);
      }
      setKillStatus({
        ok: true,
        text:
          language === 'id'
            ? `Session #${pendingKill.sessionId} berhasil dihentikan (${pendingKill.sql}).`
            : `Session #${pendingKill.sessionId} terminated (${pendingKill.sql}).`,
      });
      setPendingKill(null);
      await loadDiagnostics();
    } catch (err) {
      setKillStatus({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setKilling(false);
    }
  };

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter((row) =>
      row.some((cell) => cell !== null && String(cell).toLowerCase().includes(q))
    );
  }, [allRows, search]);

  if (!conn || !target) {
    return <div className="flex-1" />;
  }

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

  const handleExport = (fmt: 'csv' | 'json'): void => {
    if (!resultSet) return;
    const exportSlice: BatchResultSet = {
      ...resultSet,
      rows: filteredRows,
    };
    if (fmt === 'csv') {
      downloadText(
        `${target.kind}.csv`,
        formatResultSetCsv(exportSlice),
        'text/csv;charset=utf-8'
      );
    } else {
      downloadText(
        `${target.kind}.json`,
        formatResultSetJson(exportSlice),
        'application/json;charset=utf-8'
      );
    }
  };

  return (
    <section
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)' }}
      aria-label="Database Diagnostic View"
    >
      {/* Top Breadcrumb & Controls */}
      <div
        className="flex h-9 shrink-0 items-center justify-between gap-3 border-b px-3 select-none"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5 text-xs">
          <span className="truncate" style={{ color: 'var(--text-muted)' }}>
            {conn.name}
          </span>
          {target.database && (
            <>
              <span style={{ color: 'var(--text-muted)' }}>/</span>
              <span
                className="truncate font-mono-tabular"
                style={{ color: 'var(--text-secondary)' }}
              >
                {target.database}
              </span>
            </>
          )}
          <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
          <span className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
            {tab.title}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div
            className="flex h-7 w-48 items-center gap-1.5 rounded-md px-2"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.diagFilterPlaceholder}
              className="min-w-0 flex-1 bg-transparent text-xs focus:outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>

          <button
            type="button"
            onClick={() => void loadDiagnostics()}
            className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t.objRefresh}</span>
          </button>

          <button
            type="button"
            title={t.objOpenInSqlTab}
            onClick={() =>
              openNewTab({
                title: `${target.kind}.sql`,
                connectionId: conn.id,
                database: target.database || conn.database || null,
                sql: executedSql,
              })
            }
            className="flex h-7 items-center gap-1 rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div
          className="border-b px-3 py-2 text-xs"
          style={{
            backgroundColor: 'rgba(248, 113, 113, 0.12)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--status-err)',
          }}
        >
          {error}
        </div>
      )}

      {/* Kill Session Confirmation & Status Banners */}
      {pendingKill && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs"
          style={{
            backgroundColor: 'rgba(248, 113, 113, 0.14)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>
              {language === 'id'
                ? `Hentikan Session #${pendingKill.sessionId}?`
                : `Terminate Session #${pendingKill.sessionId}?`}{' '}
              <code className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[11px]">
                {pendingKill.sql}
              </code>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={killing}
              onClick={() => setPendingKill(null)}
              className="rounded px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              disabled={killing}
              onClick={() => void handleConfirmKill()}
              className="inline-flex items-center gap-1 rounded bg-rose-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-600 disabled:opacity-50"
            >
              <OctagonX className="h-3 w-3" />
              <span>{killing ? 'Killing...' : 'Kill Session'}</span>
            </button>
          </div>
        </div>
      )}

      {killStatus && (
        <div
          className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
          style={{
            backgroundColor: killStatus.ok
              ? 'rgba(52, 211, 153, 0.12)'
              : 'rgba(248, 113, 113, 0.12)',
            borderColor: 'var(--border-hairline)',
            color: killStatus.ok ? 'var(--status-ok)' : 'var(--status-err)',
          }}
        >
          <span className="flex items-center gap-1.5">
            {killStatus.ok ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{killStatus.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setKillStatus(null)}
            className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      <LoadingProgressBar visible={loading} />

      {/* Special vertical key-value card layout when Server Properties returns 1 single row */}
      {loading ? (
        <FullGridSkeleton
          columnCount={columns.length > 0 ? Math.min(8, Math.max(3, columns.length)) : 6}
          rowCount={10}
        />
      ) : target.kind === 'serverProperties' && allRows.length === 1 && columns.length > 1 ? (
        <div className="min-h-0 flex-1 overflow-auto p-4">
          <div className="grid max-w-4xl grid-cols-1 gap-3 sm:grid-cols-2">
            {columns.map((col, idx) => (
              <div
                key={col.name}
                className="rounded-xl p-3.5"
                style={{
                  backgroundColor: 'var(--bg-panel)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <div
                  className="text-[11px] font-medium uppercase tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {col.name.replace(/_/g, ' ')}
                </div>
                <div
                  className="mt-1 break-words font-mono-tabular text-xs font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {allRows[0][idx] === null ? 'NULL' : String(allRows[0][idx])}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-max min-w-full border-collapse text-left text-xs">
            <thead
              className="sticky top-0 z-10"
              style={{ backgroundColor: 'var(--bg-panel)' }}
            >
              <tr>
                <th
                  className="w-12 border-b border-r px-2.5 py-2 text-center font-mono-tabular text-[11px] font-medium"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-muted)',
                  }}
                >
                  #
                </th>
                {sessionIdColIdx >= 0 && (
                  <th
                    className="w-20 border-b border-r px-2.5 py-2 text-center text-[11px] font-semibold"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    Action
                  </th>
                )}
                {columns.map((col) => (
                  <th
                    key={col.name}
                    className="min-w-32 max-w-96 border-b border-r px-2.5 py-2 font-semibold"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {col.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="font-mono-tabular">
              {filteredRows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  onClick={() =>
                    inspectGridRow({
                      columns,
                      row,
                      rowIndex: rIdx + 1,
                      tableLabel: tab.title,
                    })
                  }
                  className="cursor-pointer border-b transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <td
                    className="border-r px-2.5 py-1.5 text-center text-[11px]"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {rIdx + 1}
                  </td>
                  {sessionIdColIdx >= 0 && (() => {
                    const rawSid = row[sessionIdColIdx];
                    const killSql = buildKillSessionSql(conn.dialect, rawSid);
                    return (
                      <td
                        className="border-r px-2 py-1 text-center"
                        style={{ borderColor: 'var(--border-hairline)' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {killSql ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingKill({ sessionId: String(rawSid), sql: killSql })
                            }
                            title={killSql}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-rose-400 transition-colors hover:bg-rose-500/15"
                          >
                            <OctagonX className="h-3 w-3" />
                            <span>Kill</span>
                          </button>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>—</span>
                        )}
                      </td>
                    );
                  })()}
                  {columns.map((col, cIdx) => {
                    const val = row[cIdx] ?? null;
                    return (
                      <td
                        key={`${col.name}-${cIdx}`}
                        className="group/cell max-w-96 border-r px-2.5 py-1.5"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          {val === null ? (
                            <span className="italic" style={{ color: 'var(--text-muted)' }}>
                              NULL
                            </span>
                          ) : (
                            <span className="truncate">{String(val)}</span>
                          )}
                          <Info
                            className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover/cell:opacity-70"
                            style={{ color: 'var(--text-muted)' }}
                          />
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
              {!loading && filteredRows.length === 0 && (
                <tr>
                  <td
                    colSpan={Math.max(2, columns.length + 1)}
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
      )}

      {/* Footer Status Bar */}
      <div
        className="flex h-8 shrink-0 items-center justify-between gap-3 border-t px-3 text-[11.5px]"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-secondary)',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
          <span className="shrink-0 font-mono-tabular">
            {t.objTotalRowsPrefix}{' '}
            <strong style={{ color: 'var(--text-primary)' }}>{filteredRows.length}</strong>{' '}
            {t.rowsUnit}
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
                {executedSql.replace(/\s+/g, ' ')}
              </span>
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="shrink-0 rounded p-0.5 hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
                title={t.objCopySql}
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

        {resultSet && filteredRows.length > 0 && (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleExport('csv')}
              className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]"
              style={{
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <Download className="h-3 w-3" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => handleExport('json')}
              className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]"
              style={{
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <Download className="h-3 w-3" />
              JSON
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
