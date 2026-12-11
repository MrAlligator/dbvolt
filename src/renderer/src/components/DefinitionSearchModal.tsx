import React, { useEffect, useMemo, useState } from 'react';
import { Code2, FilePlus2, FileSearch, Loader2, Search, X } from 'lucide-react';
import { buildDefinitionSearchQuery } from '../../../shared/db-diagnostics';
import { useWorkspaceStore } from '../store/workspace-store';

interface DefinitionMatch {
  schema: string;
  name: string;
  objectType: string;
  definition: string;
}

export function DefinitionSearchModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.definitionSearchModal);
  const closeModal = useWorkspaceStore((s) => s.closeDefinitionSearchModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const language = useWorkspaceStore((s) => s.language);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const defaultConnId =
    modal.connectionId || activeTab?.connectionId || connections[0]?.id || '';
  const defaultConn = connections.find((c) => c.id === defaultConnId) ?? connections[0];

  const [connId, setConnId] = useState(defaultConnId);
  const [dbName, setDbName] = useState(
    modal.database || activeTab?.database || defaultConn?.database || ''
  );
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matches, setMatches] = useState<DefinitionMatch[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);

  const conn = connections.find((c) => c.id === connId) ?? null;
  const dbs = useMemo(() => {
    if (conn?.dialect === 'sqlite') return ['main'];
    return databasesByConn[connId] ?? [];
  }, [conn, databasesByConn, connId]);
  const effectiveDb = conn?.dialect === 'sqlite' ? 'main' : dbName;

  useEffect(() => {
    if (!modal.open || !connId) return;
    if (conn && conn.dialect !== 'sqlite' && !(databasesByConn[connId]?.length)) {
      void loadDatabases(connId).catch(() => undefined);
    }
  }, [modal.open, connId, conn, databasesByConn, loadDatabases]);

  useEffect(() => {
    if (!dbName && dbs.length > 0) setDbName(dbs[0]);
  }, [dbName, dbs]);

  if (!modal.open) return null;

  const runSearch = async (): Promise<void> => {
    if (!conn || !effectiveDb || !keyword.trim()) return;
    setLoading(true);
    setError(null);
    setMatches([]);
    setActiveIdx(0);
    try {
      const sql = buildDefinitionSearchQuery(conn.dialect, effectiveDb, keyword);
      const res = await window.dbvolt.query.execute({
        tabId: `def-search-${conn.id}`,
        connectionId: conn.id,
        database: effectiveDb,
        sql,
        rowLimit: 200,
      });
      const errMsg = res.messages.find((m) => m.level === 'error')?.text;
      if (errMsg) throw new Error(errMsg);

      const rs = res.resultSets[0];
      const rows = rs?.rows ?? [];
      const parsed: DefinitionMatch[] = rows.map((r) => ({
        schema: String(r[0] ?? ''),
        name: String(r[1] ?? ''),
        objectType: String(r[2] ?? 'OBJECT'),
        definition: String(r[3] ?? ''),
      }));
      setMatches(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const activeMatch = matches[activeIdx] ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Global SQL Definition Search"
      onClick={closeModal}
    >
      <div
        className="flex h-[84vh] w-[92vw] max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-tabstrip)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <FileSearch className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id'
                  ? 'Pencarian Global Definisi SQL (SP / View / Function / Trigger)'
                  : 'Global SQL Definition Search'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Cari kata kunci atau nama kolom/tabel di seluruh script Stored Procedure, View, Function, dan Trigger.'
                  : 'Search any keyword, column, or table name across Stored Procedures, Views, Functions, and Triggers.'}
              </p>
            </div>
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

        {/* Search Controls */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch();
          }}
          className="flex flex-wrap items-center gap-2 border-b px-5 py-2.5 text-xs"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <select
            value={connId}
            onChange={(e) => {
              setConnId(e.target.value);
              setDbName('');
            }}
            className="rounded-lg px-2 py-1.5 outline-none"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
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
            className="rounded-lg px-2 py-1.5 font-mono outline-none"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {dbs.map((db) => (
              <option key={db} value={db}>
                {db}
              </option>
            ))}
          </select>

          <div
            className="dbvolt-search-shell flex min-w-[220px] flex-1 items-center gap-1.5 rounded-xl px-2.5 py-1.5"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              autoFocus
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={
                language === 'id'
                  ? 'Cari kata kunci di definisi SQL (misal: MachineBrandID)...'
                  : 'Search keyword in SQL definitions...'
              }
              className="min-w-0 flex-1 bg-transparent font-mono text-xs outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !keyword.trim()}
            className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-45"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
            <span>{language === 'id' ? 'Cari' : 'Search'}</span>
          </button>
        </form>

        {error && (
          <div
            className="border-b px-5 py-2 text-xs"
            style={{
              backgroundColor: 'rgba(248, 113, 113, 0.12)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--status-err)',
            }}
          >
            {error}
          </div>
        )}

        {/* Split Results */}
        <div className="grid min-h-0 flex-1 grid-cols-[310px_1fr]">
          <div
            className="min-h-0 space-y-1 overflow-y-auto border-r p-2 text-xs"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            {matches.length === 0 ? (
              <div className="py-10 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {loading
                  ? language === 'id'
                    ? 'Mencari definisi...'
                    : 'Searching definitions...'
                  : language === 'id'
                    ? 'Belum ada hasil. Masukkan kata kunci lalu klik Cari.'
                    : 'No results yet. Enter a keyword and click Search.'}
              </div>
            ) : (
              matches.map((m, idx) => (
                <button
                  key={`${m.schema}.${m.name}-${idx}`}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: idx === activeIdx ? 'var(--accent-soft)' : undefined,
                    border:
                      idx === activeIdx
                        ? '1px solid var(--btn-primary-border)'
                        : '1px solid transparent',
                  }}
                >
                  <span className="flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
                    <Code2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                    <span className="truncate">
                      {m.schema}.{m.name}
                    </span>
                  </span>
                  <span
                    className="shrink-0 rounded px-1.5 py-0.2 text-[9.5px] font-semibold"
                    style={{ backgroundColor: 'var(--bg-control)', color: 'var(--text-muted)' }}
                  >
                    {m.objectType}
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="flex min-h-0 flex-col">
            {activeMatch ? (
              <>
                <div
                  className="flex items-center justify-between border-b px-3 py-2 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-tabstrip)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <span className="font-mono font-semibold">
                    {activeMatch.schema}.{activeMatch.name}{' '}
                    <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      ({activeMatch.objectType})
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      openNewTab({
                        title: `${activeMatch.name}.sql`,
                        connectionId: connId || null,
                        database: effectiveDb || null,
                        sql: activeMatch.definition,
                      });
                      closeModal();
                    }}
                    className="dbvolt-btn-primary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold"
                  >
                    <FilePlus2 className="h-3 w-3" />
                    <span>{language === 'id' ? 'Buka di Tab Editor' : 'Open in Editor'}</span>
                  </button>
                </div>
                <pre
                  className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed select-text"
                  style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
                >
                  <code>{activeMatch.definition}</code>
                </pre>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Pilih objek di sebelah kiri untuk melihat definisi SQL-nya.'
                  : 'Select an object on the left to inspect its SQL definition.'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
