import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Database,
  ExternalLink,
  Loader2,
  Search,
  Square,
  Table2,
  X,
} from 'lucide-react';
import { qualifyObject, quoteIdent } from '../../../shared/sql-mutations';
import type { DbDialect, SchemaBundleObject } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';
import { useDatabaseTargetPicker } from '../utils/use-database-target-picker';

type MatchMode = 'contains' | 'exact';

interface TableSearchHit {
  schema: string;
  table: string;
  rowCount: number;
  matchedColumns: string[];
  querySql: string;
}

function isBinaryType(dataType: string): boolean {
  return /(bin|blob|bytea|image|raw|geometry|geography|xml)/i.test(dataType);
}

function buildTableSearchSql(
  dialect: DbDialect,
  obj: SchemaBundleObject,
  rawQuery: string,
  mode: MatchMode
): string | null {
  const cols = obj.columns.filter((c) => !isBinaryType(c.dataType || '')).slice(0, 40);
  if (cols.length === 0) return null;

  const escaped = rawQuery.replace(/'/g, "''");
  const likeEscaped = escaped
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');
  const mssqlLikeEscaped = likeEscaped.replace(/\[/g, '\\[');

  const predicates = cols.map((col) => {
    const qCol = quoteIdent(dialect, col.name);
    if (dialect === 'mssql') {
      const expr = `CAST(${qCol} AS NVARCHAR(MAX))`;
      return mode === 'exact'
        ? `${expr} = N'${escaped}'`
        : `${expr} LIKE N'%${mssqlLikeEscaped}%' ESCAPE '\\'`;
    }
    if (dialect === 'postgres' || dialect === 'duckdb') {
      const expr = `CAST(${qCol} AS TEXT)`;
      return mode === 'exact'
        ? `${expr} = '${escaped}'`
        : `${expr} ILIKE '%${likeEscaped}%' ESCAPE '\\'`;
    }
    if (dialect === 'mysql') {
      const expr = `CAST(${qCol} AS CHAR)`;
      return mode === 'exact'
        ? `${expr} = '${escaped}'`
        : `${expr} LIKE '%${likeEscaped}%' ESCAPE '\\\\'`;
    }
    const expr = `CAST(${qCol} AS TEXT)`;
    return mode === 'exact'
      ? `${expr} = '${escaped}'`
      : `${expr} LIKE '%${likeEscaped}%' ESCAPE '\\'`;
  });

  const qTable = qualifyObject(dialect, obj.schema, obj.name);
  const whereClause = predicates.join(' OR ');

  if (dialect === 'mssql') {
    return `SELECT TOP 10 * FROM ${qTable} WHERE ${whereClause};`;
  }
  return `SELECT * FROM ${qTable} WHERE ${whereClause} LIMIT 10;`;
}

export function GlobalDataSearchModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.globalDataSearchModal);
  const closeModal = useWorkspaceStore((s) => s.closeGlobalDataSearchModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const language = useWorkspaceStore((s) => s.language);

  const {
    connId,
    setConnId,
    setDbName,
    conn,
    dbs,
    effectiveDb,
    bundle,
  } = useDatabaseTargetPicker({
    open: modal.open,
    initialConnectionId: modal.connectionId || undefined,
    initialDatabase: modal.database || undefined,
  });

  const [searchValue, setSearchValue] = useState('');
  const [tableFilter, setTableFilter] = useState('');
  const [matchMode, setMatchMode] = useState<MatchMode>('contains');
  const [loadingSchema, setLoadingSchema] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; current: string }>({
    done: 0,
    total: 0,
    current: '',
  });
  const [hits, setHits] = useState<TableSearchHit[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const cancelRef = useRef(false);
  const activeSessionIdRef = useRef<string | null>(null);

  const dialect: DbDialect = conn?.dialect ?? 'mssql';
  const isUnsupportedDialect = dialect === 'mongodb';

  useEffect(() => {
    if (!modal.open || !connId || !effectiveDb || bundle) return;
    setLoadingSchema(true);
    void loadSchemaBundle(connId, effectiveDb)
      .catch(() => undefined)
      .finally(() => setLoadingSchema(false));
  }, [modal.open, connId, effectiveDb, bundle, loadSchemaBundle]);

  const targetTables = useMemo(() => {
    const tables = (bundle?.objects ?? []).filter((o) => o.kind === 'table');
    const tf = tableFilter.trim().toLowerCase();
    if (!tf) return tables;
    return tables.filter((t) => `${t.schema}.${t.name}`.toLowerCase().includes(tf));
  }, [bundle, tableFilter]);

  if (!modal.open || typeof document === 'undefined') return null;

  const handleSearch = async (e?: React.FormEvent): Promise<void> => {
    e?.preventDefault();
    const q = searchValue.trim();
    if (!q || !connId || !effectiveDb || targetTables.length === 0) return;

    cancelRef.current = false;
    setScanning(true);
    setHits([]);
    setErrorMsg(null);
    setProgress({ done: 0, total: targetTables.length, current: '' });

    const sessionTabId = `global-data-search-${Date.now()}`;
    activeSessionIdRef.current = sessionTabId;
    const qLower = q.toLowerCase();

    try {
      for (let i = 0; i < targetTables.length; i++) {
        if (cancelRef.current) break;
        const tbl = targetTables[i];
        setProgress({ done: i, total: targetTables.length, current: `${tbl.schema}.${tbl.name}` });

        const sql = buildTableSearchSql(dialect, tbl, q, matchMode);
        if (!sql) continue;

        try {
          const res = await window.dbvolt.query.execute({
            tabId: sessionTabId,
            connectionId: connId,
            database: effectiveDb,
            sql,
            rowLimit: 10,
          });
          const rs = res.resultSets?.[0];
          if (rs && rs.rows.length > 0) {
            const matchedColSet = new Set<string>();
            for (const row of rs.rows) {
              rs.columns.forEach((col, cIdx) => {
                const cell = row[cIdx];
                if (cell === null || cell === undefined) return;
                const str = String(cell);
                const isMatch =
                  matchMode === 'exact'
                    ? str.toLowerCase() === qLower
                    : str.toLowerCase().includes(qLower);
                if (isMatch) matchedColSet.add(col.name);
              });
            }
            setHits((prev) => [
              ...prev,
              {
                schema: tbl.schema,
                table: tbl.name,
                rowCount: rs.rows.length,
                matchedColumns: Array.from(matchedColSet),
                querySql: sql,
              },
            ]);
          }
        } catch {
          // Skip individual table errors (e.g. permissions or incompatible cast)
        }
      }
      setProgress((p) => ({ ...p, done: p.total, current: '' }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      activeSessionIdRef.current = null;
      setScanning(false);
      void window.dbvolt.query.closeTabSession(sessionTabId).catch(() => undefined);
    }
  };

  const handleStop = (): void => {
    cancelRef.current = true;
    if (activeSessionIdRef.current) {
      void window.dbvolt.query.cancel(activeSessionIdRef.current).catch(() => undefined);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Global Data Search"
      onClick={() => {
        if (!scanning) closeModal();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[82vh] w-[92vw] max-w-4xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{
            backgroundColor: 'var(--bg-tabstrip)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <Database className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id' ? 'Global Data Search (Cari di Semua Tabel)' : 'Global Data Search'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Cari nilai tertentu di seluruh tabel & kolom dalam database aktif.'
                  : 'Find a specific value across all tables and columns in a database.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              handleStop();
              closeModal();
            }}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Controls */}
        <form
          onSubmit={(e) => void handleSearch(e)}
          className="space-y-2.5 border-b p-4"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              value={connId}
              disabled={scanning}
              onChange={(e) => {
                setConnId(e.target.value);
                setDbName('');
                setHits([]);
              }}
              className="rounded-lg px-2.5 py-1.5 text-xs outline-none"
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
              disabled={scanning || dbs.length === 0}
              onChange={(e) => {
                setDbName(e.target.value);
                setHits([]);
              }}
              className="rounded-lg px-2.5 py-1.5 text-xs outline-none"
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

            <input
              type="text"
              disabled={scanning}
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              placeholder={
                language === 'id'
                  ? `Filter nama tabel (${targetTables.length} tabel)...`
                  : `Filter table names (${targetTables.length} tables)...`
              }
              className="rounded-lg px-2.5 py-1.5 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex min-w-[240px] flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                autoFocus
                disabled={scanning}
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
                placeholder={
                  language === 'id'
                    ? 'Masukkan teks atau angka yang dicari (misal JOD7412612-0086901)...'
                    : 'Enter value to search across tables...'
                }
                className="w-full bg-transparent text-xs outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>

            <select
              value={matchMode}
              disabled={scanning}
              onChange={(e) => setMatchMode(e.target.value as MatchMode)}
              className="rounded-lg px-2.5 py-1.5 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="contains">{language === 'id' ? 'Mengandung (LIKE)' : 'Contains (LIKE)'}</option>
              <option value="exact">{language === 'id' ? 'Persis (=)' : 'Exact (=)'}</option>
            </select>

            {scanning ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--btn-danger-bg)',
                  border: '1px solid var(--btn-danger-border)',
                  color: 'var(--btn-danger-fg)',
                }}
              >
                <Square className="h-3 w-3 fill-current" />
                <span>{language === 'id' ? 'Hentikan' : 'Stop'}</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={
                  isUnsupportedDialect ||
                  !searchValue.trim() ||
                  loadingSchema ||
                  targetTables.length === 0
                }
                className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-45"
              >
                {loadingSchema ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                <span>{language === 'id' ? 'Cari Data' : 'Search Data'}</span>
              </button>
            )}
          </div>

          {(scanning || progress.total > 0) && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <span className="truncate">
                  {scanning
                    ? `${language === 'id' ? 'Memindai' : 'Scanning'} ${progress.current}...`
                    : `${language === 'id' ? 'Selesai memindai' : 'Scanned'} ${progress.done}/${progress.total} ${language === 'id' ? 'tabel' : 'tables'} · ${hits.length} ${language === 'id' ? 'tabel cocok' : 'matching tables'}`}
                </span>
                <span className="font-mono-tabular">
                  {progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0}%
                </span>
              </div>
              <div
                className="h-1.5 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--bg-control)' }}
              >
                <div
                  className="h-full transition-all duration-150"
                  style={{
                    width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0}%`,
                    backgroundColor: 'var(--accent)',
                  }}
                />
              </div>
            </div>
          )}

          {isUnsupportedDialect && (
            <div className="text-xs" style={{ color: 'var(--status-warn)' }}>
              {language === 'id'
                ? 'Global Data Search saat ini hanya mendukung database SQL (belum mendukung MongoDB).'
                : 'Global Data Search currently supports SQL databases only (MongoDB is not supported yet).'}
            </div>
          )}

          {errorMsg && (
            <div className="text-xs" style={{ color: 'var(--status-err)' }}>
              {errorMsg}
            </div>
          )}
        </form>

        {/* Results */}
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
          {hits.length === 0 ? (
            <div
              className="flex h-full items-center justify-center text-xs"
              style={{ color: 'var(--text-muted)' }}
            >
              {scanning
                ? language === 'id'
                  ? 'Mencari kecocokan di tabel...'
                  : 'Searching tables...'
                : language === 'id'
                  ? 'Masukkan nilai lalu klik Cari Data untuk memindai seluruh tabel.'
                  : 'Enter a value and click Search Data to scan tables.'}
            </div>
          ) : (
            hits.map((hit) => (
              <div
                key={`${hit.schema}.${hit.table}`}
                className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Table2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                    <span className="truncate font-mono text-xs font-semibold">
                      {hit.schema}.{hit.table}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 font-mono-tabular text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent-text)',
                      }}
                    >
                      {hit.rowCount >= 10 ? '10+' : hit.rowCount}{' '}
                      {language === 'id' ? 'baris' : 'rows'}
                    </span>
                  </div>
                  {hit.matchedColumns.length > 0 && (
                    <p
                      className="mt-1 truncate font-mono text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {language === 'id' ? 'Kolom cocok:' : 'Matched columns:'}{' '}
                      {hit.matchedColumns.join(', ')}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    openNewTab({
                      title: `search_${hit.table}.sql`,
                      connectionId: connId,
                      database: effectiveDb,
                      sql: hit.querySql,
                    });
                    closeModal();
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--accent-text)',
                  }}
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>{language === 'id' ? 'Buka Query' : 'Open Query'}</span>
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
