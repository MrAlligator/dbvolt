import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Gauge, Loader2, RefreshCw, X } from 'lucide-react';
import { getAdvisorQueriesForDialect } from '../../../shared/db-advisor';
import type { BatchResultSet, DbDialect } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';
import { useDatabaseTargetPicker } from '../utils/use-database-target-picker';

export function DbAdvisorModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.dbAdvisorModal);
  const closeModal = useWorkspaceStore((s) => s.closeDbAdvisorModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const language = useWorkspaceStore((s) => s.language);

  const { connId, setConnId, setDbName, conn, dbs, effectiveDb } = useDatabaseTargetPicker({
    open: modal.open,
    initialConnectionId: modal.connectionId || undefined,
    initialDatabase: modal.database || undefined,
  });

  const [tab, setTab] = useState<'sizes' | 'indexes'>('sizes');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultSet, setResultSet] = useState<BatchResultSet | null>(null);

  const dialect: DbDialect = conn?.dialect ?? 'mssql';
  const pack = getAdvisorQueriesForDialect(dialect);

  const runAnalysis = async (nextTab = tab): Promise<void> => {
    if (!connId || !effectiveDb) return;
    const sql = nextTab === 'sizes' ? pack.tableSizesSql : pack.missingIndexesSql;
    if (!sql) {
      setResultSet(null);
      setError(pack.unsupportedReason ?? 'Unsupported dialect.');
      return;
    }

    setLoading(true);
    setError(null);
    const sessionId = `db-advisor-${Date.now()}`;
    try {
      const res = await window.dbvolt.query.execute({
        tabId: sessionId,
        connectionId: connId,
        database: effectiveDb,
        sql,
        rowLimit: 200,
      });
      setResultSet(res.resultSets?.[0] ?? null);
    } catch (err) {
      setResultSet(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      void window.dbvolt.query.closeTabSession(sessionId).catch(() => undefined);
    }
  };

  useEffect(() => {
    if (!modal.open || !connId || !effectiveDb) return;
    void runAnalysis(tab);
  }, [modal.open, connId, effectiveDb, tab]);

  if (!modal.open || typeof document === 'undefined') return null;

  const suggestedSqlColIdx =
    resultSet?.columns.findIndex((c) => c.name.toLowerCase() === 'suggested_sql') ?? -1;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Index Advisor & Table Size Analyzer"
      onClick={closeModal}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[84vh] w-[92vw] max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3"
          style={{ backgroundColor: 'var(--bg-tabstrip)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2.5">
            <Gauge className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id'
                  ? 'Index Advisor & Analisis Ukuran Tabel'
                  : 'Index Advisor & Table Size Analyzer'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Lihat tabel terbesar (data vs index) dan rekomendasi index yang hilang.'
                  : 'Inspect largest tables (data vs index size) and missing index recommendations.'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div
              className="flex shrink-0 rounded-lg p-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {(
                [
                  ['sizes', language === 'id' ? 'Ukuran Tabel' : 'Table Sizes'],
                  ['indexes', language === 'id' ? 'Index Advisor' : 'Missing Indexes'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className="whitespace-nowrap rounded-md px-2.5 py-1 font-medium"
                  style={{
                    backgroundColor: tab === id ? 'var(--accent-soft)' : 'transparent',
                    color: tab === id ? 'var(--accent-text)' : 'var(--text-muted)',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={closeModal}
              className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5 text-xs"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={connId}
              onChange={(e) => {
                setConnId(e.target.value);
                setDbName('');
              }}
              className="min-w-0 max-w-[240px] rounded-lg px-2.5 py-1.5 outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.dialect.toUpperCase()})
                </option>
              ))}
            </select>

            <select
              value={effectiveDb}
              onChange={(e) => setDbName(e.target.value)}
              className="min-w-0 max-w-[200px] rounded-lg px-2.5 py-1.5 font-mono outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {dbs.map((db) => (
                <option key={db} value={db}>
                  {db}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void runAnalysis(tab)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{language === 'id' ? 'Segarkan' : 'Refresh'}</span>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-4">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{language === 'id' ? 'Menganalisis database...' : 'Analyzing database...'}</span>
            </div>
          ) : error ? (
            <div
              className="rounded-xl p-4 text-xs"
              style={{
                backgroundColor: 'rgba(248, 113, 113, 0.1)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                color: 'var(--status-err)',
              }}
            >
              {error}
            </div>
          ) : !resultSet || resultSet.rows.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {language === 'id' ? 'Tidak ada temuan untuk ditampilkan.' : 'No recommendations or rows found.'}
            </div>
          ) : (
            <div className="overflow-auto rounded-xl border" style={{ borderColor: 'var(--border-hairline)' }}>
              <table className="w-full border-collapse text-left text-xs">
                <thead style={{ backgroundColor: 'var(--bg-elevated)' }}>
                  <tr>
                    {resultSet.columns.map((col, idx) => (
                      <th
                        key={`${col.name}-${idx}`}
                        className="whitespace-nowrap border-b border-r px-3 py-2 font-mono text-[11px] font-semibold"
                        style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                      >
                        {col.name}
                      </th>
                    ))}
                    {suggestedSqlColIdx >= 0 && (
                      <th
                        className="whitespace-nowrap border-b px-3 py-2 text-[11px] font-semibold"
                        style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                      >
                        Action
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {resultSet.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-[var(--bg-hover)]">
                      {row.map((val, cIdx) => (
                        <td
                          key={cIdx}
                          className="max-w-[320px] truncate border-b border-r px-3 py-1.5 font-mono text-[11.5px]"
                          style={{ borderColor: 'var(--border-hairline)' }}
                          title={val === null ? 'NULL' : String(val)}
                        >
                          {val === null ? (
                            <span className="italic opacity-55">null</span>
                          ) : (
                            String(val)
                          )}
                        </td>
                      ))}
                      {suggestedSqlColIdx >= 0 && (
                        <td className="border-b px-3 py-1.5" style={{ borderColor: 'var(--border-hairline)' }}>
                          {row[suggestedSqlColIdx] && (
                            <button
                              type="button"
                              onClick={() => {
                                openNewTab({
                                  title: 'create_index.sql',
                                  connectionId: connId,
                                  database: effectiveDb,
                                  sql: String(row[suggestedSqlColIdx]),
                                });
                                closeModal();
                              }}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                              style={{
                                backgroundColor: 'var(--bg-control)',
                                border: '1px solid var(--border-hairline)',
                                color: 'var(--accent-text)',
                              }}
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>Open SQL</span>
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
