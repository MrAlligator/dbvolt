import React, { useEffect, useMemo, useState } from 'react';
import { BookText, Check, Copy, Download, Loader2, RefreshCw, X } from 'lucide-react';
import {
  buildDataDictionaryHtml,
  buildDataDictionaryMarkdown,
} from '../../../shared/data-dictionary';
import type { DatabaseSchemaBundle } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';

export function DataDictionaryModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.dataDictionaryModal);
  const closeModal = useWorkspaceStore((s) => s.closeDataDictionaryModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const schemaBundles = useWorkspaceStore((s) => s.schemaBundles);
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
  const [format, setFormat] = useState<'html' | 'markdown'>('html');
  const [includeViews, setIncludeViews] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const conn = connections.find((c) => c.id === connId) ?? null;
  const dbs = useMemo(() => {
    if (conn?.dialect === 'sqlite') return ['main'];
    return databasesByConn[connId] ?? [];
  }, [conn, databasesByConn, connId]);

  useEffect(() => {
    if (!modal.open || !connId) return;
    if (conn && conn.dialect !== 'sqlite' && !(databasesByConn[connId]?.length)) {
      void loadDatabases(connId).catch(() => undefined);
    }
  }, [modal.open, connId, conn, databasesByConn, loadDatabases]);

  useEffect(() => {
    if (!dbName && dbs.length > 0) {
      setDbName(dbs[0]);
    }
  }, [dbName, dbs]);

  const effectiveDb = conn?.dialect === 'sqlite' ? 'main' : dbName;
  const bundle: DatabaseSchemaBundle | null =
    connId && effectiveDb ? schemaBundles[`${connId}::${effectiveDb}`] ?? null : null;

  const generateBundle = async (forceRefresh = false): Promise<void> => {
    if (!connId || !effectiveDb) return;
    setLoading(true);
    setError(null);
    try {
      const res = await loadSchemaBundle(connId, effectiveDb, forceRefresh);
      if (!res) {
        throw new Error(
          language === 'id'
            ? 'Gagal memuat metadata skema database.'
            : 'Failed to load database schema metadata.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (modal.open && connId && effectiveDb && !bundle) {
      void generateBundle(false);
    }
  }, [modal.open, connId, effectiveDb, bundle]);

  const outputText = useMemo(() => {
    if (!bundle) return '';
    return format === 'html'
      ? buildDataDictionaryHtml(bundle, {
          dialect: conn?.dialect,
          includeViews,
        })
      : buildDataDictionaryMarkdown(bundle, {
          dialect: conn?.dialect,
          includeViews,
        });
  }, [bundle, format, conn?.dialect, includeViews]);

  if (!modal.open) return null;

  const handleDownload = (): void => {
    if (!outputText) return;
    const ext = format === 'html' ? 'html' : 'md';
    const mime = format === 'html' ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8';
    const blob = new Blob([outputText], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `data-dictionary_${effectiveDb || 'db'}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Data Dictionary"
      onClick={closeModal}
    >
      <div
        className="flex h-[84vh] w-[90vw] max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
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
            <BookText className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id' ? 'Data Dictionary (Dokumentasi Skema)' : 'Data Dictionary'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Generate & ekspor dokumentasi tabel, kolom, tipe data, PK, dan Foreign Key ke HTML atau Markdown.'
                  : 'Generate & export tables, columns, data types, PK, and Foreign Key docs to HTML or Markdown.'}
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

        {/* Toolbar */}
        <div
          className="flex flex-wrap items-center justify-between gap-2.5 border-b px-5 py-2.5 text-xs"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={connId}
              onChange={(e) => {
                setConnId(e.target.value);
                setDbName('');
              }}
              className="rounded-lg px-2 py-1.5 text-xs outline-none"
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
              className="rounded-lg px-2 py-1.5 font-mono text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {dbs.length === 0 ? (
                <option value={effectiveDb}>{effectiveDb || 'Select DB'}</option>
              ) : (
                dbs.map((db) => (
                  <option key={db} value={db}>
                    {db}
                  </option>
                ))
              )}
            </select>

            <label className="inline-flex cursor-pointer items-center gap-1.5 px-1">
              <input
                type="checkbox"
                checked={includeViews}
                onChange={(e) => setIncludeViews(e.target.checked)}
              />
              <span>{language === 'id' ? 'Sertakan Views' : 'Include Views'}</span>
            </label>

            <button
              type="button"
              disabled={loading}
              onClick={() => void generateBundle(true)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>{language === 'id' ? 'Muat Ulang' : 'Refresh'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex rounded-lg p-0.5"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {(['html', 'markdown'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className="rounded-md px-2.5 py-1 text-[11px] font-medium uppercase"
                  style={{
                    backgroundColor: format === fmt ? 'var(--accent-soft)' : 'transparent',
                    color: format === fmt ? 'var(--accent-text)' : 'var(--text-muted)',
                  }}
                >
                  {fmt === 'html' ? 'HTML' : 'Markdown'}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={!outputText}
              onClick={() => {
                void navigator.clipboard.writeText(outputText).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                });
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-45"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              disabled={!outputText}
              onClick={handleDownload}
              className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{format === 'html' ? 'Download .html' : 'Download .md'}</span>
            </button>
          </div>
        </div>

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

        {/* Preview Area */}
        <div className="min-h-0 flex-1 overflow-hidden">
          {loading && !bundle ? (
            <div className="flex h-full items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{language === 'id' ? 'Memuat skema database...' : 'Loading database schema...'}</span>
            </div>
          ) : !bundle ? (
            <div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {language === 'id' ? 'Pilih database untuk melihat Data Dictionary.' : 'Select a database to view its Data Dictionary.'}
            </div>
          ) : format === 'html' ? (
            <iframe
              title="Data Dictionary HTML Preview"
              srcDoc={outputText}
              sandbox=""
              className="h-full w-full border-0 bg-[#0f172a]"
            />
          ) : (
            <pre
              className="h-full overflow-auto p-4 font-mono text-[11.5px] leading-relaxed select-text"
              style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
            >
              <code>{outputText}</code>
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
