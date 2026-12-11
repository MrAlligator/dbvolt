import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FilePlus2,
  FileUp,
  Loader2,
  Play,
  Upload,
  X,
} from 'lucide-react';
import {
  buildImportInsertStatements,
  parseCsvImportText,
  parseJsonImportText,
  type ParsedImportDataset,
} from '../../../shared/data-import';
import { autoMapColumns, type ColumnMappingEntry } from '../../../shared/data-transfer';
import type { ColumnMeta, DatabaseSchemaBundle } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';
import { applyObjectMutationsWithFallback } from '../utils/object-data-client';

export function DataImportModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.dataImportModal);
  const closeModal = useWorkspaceStore((s) => s.closeDataImportModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const schemaBundles = useWorkspaceStore((s) => s.schemaBundles);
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
  const [tableKey, setTableKey] = useState(
    activeTab?.tabType === 'object' && activeTab.objectTarget
      ? `${activeTab.objectTarget.schema}.${activeTab.objectTarget.name}`
      : ''
  );

  const [fileName, setFileName] = useState<string>('');
  const [rawText, setRawText] = useState<string>('');
  const [formatMode, setFormatMode] = useState<'auto' | 'csv' | 'json'>('auto');
  const [csvDelim, setCsvDelim] = useState<'auto' | ',' | ';' | '\t'>('auto');
  const [mappings, setMappings] = useState<ColumnMappingEntry[]>([]);
  const [executing, setExecuting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const bundle: DatabaseSchemaBundle | null =
    connId && effectiveDb ? schemaBundles[`${connId}::${effectiveDb}`] ?? null : null;

  useEffect(() => {
    if (modal.open && connId && effectiveDb && !bundle) {
      void loadSchemaBundle(connId, effectiveDb).catch(() => undefined);
    }
  }, [modal.open, connId, effectiveDb, bundle, loadSchemaBundle]);

  const tables = useMemo(
    () => (bundle?.objects ?? []).filter((o) => o.kind === 'table'),
    [bundle]
  );

  useEffect(() => {
    if (!tableKey && tables.length > 0) {
      setTableKey(`${tables[0].schema}.${tables[0].name}`);
    }
  }, [tableKey, tables]);

  const targetObj = useMemo(
    () => tables.find((t) => `${t.schema}.${t.name}` === tableKey) ?? null,
    [tables, tableKey]
  );

  const parsedResult = useMemo<{ data: ParsedImportDataset; parseError: string | null }>(() => {
    if (!rawText.trim()) return { data: { headers: [], rows: [] }, parseError: null };
    try {
      const trimmed = rawText.trimStart();
      const isJson =
        formatMode === 'json' ||
        (formatMode === 'auto' &&
          (fileName.toLowerCase().endsWith('.json') || trimmed.startsWith('[')));
      const data = isJson
        ? parseJsonImportText(rawText)
        : parseCsvImportText(rawText, csvDelim === 'auto' ? undefined : csvDelim);
      return { data, parseError: null };
    } catch (err) {
      return {
        data: { headers: [], rows: [] },
        parseError: err instanceof Error ? err.message : String(err),
      };
    }
  }, [rawText, formatMode, csvDelim, fileName]);

  useEffect(() => {
    const srcCols: ColumnMeta[] = parsedResult.data.headers.map((h) => ({
      name: h,
      dataType: 'text',
    }));
    const tgtCols: ColumnMeta[] = targetObj?.columns ?? [];
    if (srcCols.length > 0 && tgtCols.length > 0) {
      setMappings(autoMapColumns(srcCols, tgtCols));
    } else {
      setMappings([]);
    }
  }, [parsedResult.data.headers, targetObj]);

  const statements = useMemo(() => {
    if (!conn || !targetObj || parsedResult.data.rows.length === 0) return [];
    return buildImportInsertStatements({
      dialect: conn.dialect,
      schema: targetObj.schema,
      table: targetObj.name,
      targetColumns: targetObj.columns ?? [],
      mappings,
      sourceHeaders: parsedResult.data.headers,
      sourceRows: parsedResult.data.rows,
      batchSize: 100,
    });
  }, [conn, targetObj, parsedResult.data, mappings]);

  if (!modal.open) return null;

  const handleFileChange = (file: File | undefined): void => {
    if (!file) return;
    setFileName(file.name);
    setStatus(null);
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.readAsText(file);
  };

  const handleImportNow = async (): Promise<void> => {
    if (!conn || !targetObj || statements.length === 0) return;
    setExecuting(true);
    setStatus(null);
    try {
      await applyObjectMutationsWithFallback(window.dbvolt, conn.dialect, {
        connectionId: conn.id,
        database: effectiveDb,
        statements,
        transactional: true,
      });
      setStatus({
        ok: true,
        text:
          language === 'id'
            ? `Berhasil mengimpor ${parsedResult.data.rows.length} baris ke ${targetObj.schema}.${targetObj.name}.`
            : `Successfully imported ${parsedResult.data.rows.length} row(s) into ${targetObj.schema}.${targetObj.name}.`,
      });
    } catch (err) {
      setStatus({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setExecuting(false);
    }
  };

  const activeMappingCount = mappings.filter((m) => m.enabled && m.targetCol).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Data Import Wizard"
      onClick={closeModal}
    >
      <div
        className="flex h-[86vh] w-[92vw] max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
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
            <FileUp className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id'
                  ? 'Data Import Wizard (CSV / JSON)'
                  : 'Data Import Wizard (CSV / JSON)'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Pilih file CSV atau JSON, petakan kolom ke tabel tujuan, preview data, lalu impor secara transaksional.'
                  : 'Select a CSV or JSON file, map columns to the target table, preview rows, and import transactionally.'}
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

        {/* Target & File Picker Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-2.5 border-b px-5 py-2.5 text-xs"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={connId}
              onChange={(e) => {
                setConnId(e.target.value);
                setDbName('');
                setTableKey('');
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
              onChange={(e) => {
                setDbName(e.target.value);
                setTableKey('');
              }}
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

            <select
              value={tableKey}
              onChange={(e) => setTableKey(e.target.value)}
              className="rounded-lg px-2 py-1.5 font-mono outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {tables.map((o) => (
                <option key={`${o.schema}.${o.name}`} value={`${o.schema}.${o.name}`}>
                  {o.schema}.{o.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.txt,.json"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{fileName ? fileName : language === 'id' ? 'Pilih File CSV / JSON' : 'Choose CSV / JSON'}</span>
            </button>

            <select
              value={formatMode}
              onChange={(e) => setFormatMode(e.target.value as 'auto' | 'csv' | 'json')}
              className="rounded-lg px-2 py-1.5 outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <option value="auto">Format: Auto</option>
              <option value="csv">CSV / TSV</option>
              <option value="json">JSON</option>
            </select>

            <select
              value={csvDelim}
              onChange={(e) => setCsvDelim(e.target.value as 'auto' | ',' | ';' | '\t')}
              className="rounded-lg px-2 py-1.5 font-mono outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <option value="auto">Delim: Auto</option>
              <option value=",">Comma (,)</option>
              <option value=";">Semicolon (;)</option>
              <option value="	">Tab (\t)</option>
            </select>
          </div>
        </div>

        {(parsedResult.parseError || status) && (
          <div
            className="flex items-center gap-2 border-b px-5 py-2 text-xs"
            style={{
              backgroundColor:
                parsedResult.parseError || !status?.ok
                  ? 'rgba(248, 113, 113, 0.12)'
                  : 'rgba(52, 211, 153, 0.12)',
              borderColor: 'var(--border-hairline)',
              color:
                parsedResult.parseError || !status?.ok ? 'var(--status-err)' : 'var(--status-ok)',
            }}
          >
            {parsedResult.parseError || !status?.ok ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{parsedResult.parseError || status?.text}</span>
          </div>
        )}

        {/* Body: Left Paste/Mapping, Right Row Preview */}
        <div className="grid min-h-0 flex-1 grid-cols-[320px_1fr]">
          {/* Left: Raw Input or Column Mapping */}
          <div
            className="flex min-h-0 flex-col border-r p-3 text-xs space-y-2.5"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="font-semibold">
                  {language === 'id' ? 'Data Sumber (Upload / Paste)' : 'Source Data (Upload / Paste)'}
                </span>
                {rawText && (
                  <button
                    type="button"
                    onClick={() => {
                      setRawText('');
                      setFileName('');
                    }}
                    className="text-[10.5px] hover:underline"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Clear
                  </button>
                )}
              </div>
              <textarea
                rows={4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={'id,name,active\n1,Alice,1\n2,Bob,0'}
                className="w-full resize-none rounded-lg p-2 font-mono text-[11px] outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                }}
              />
            </div>

            <div className="flex min-h-0 flex-1 flex-col">
              <div className="mb-1.5 font-semibold">
                {language === 'id' ? 'Mapping Kolom' : 'Column Mapping'} ({activeMappingCount}/
                {mappings.length})
              </div>
              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
                {mappings.length === 0 ? (
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {language === 'id'
                      ? 'Pilih file atau paste data CSV/JSON untuk memetakan kolom.'
                      : 'Choose a file or paste CSV/JSON data to map columns.'}
                  </div>
                ) : (
                  mappings.map((m, idx) => (
                    <div
                      key={m.sourceCol}
                      className="flex items-center gap-1.5 rounded-lg px-2 py-1"
                      style={{ backgroundColor: 'var(--bg-control)' }}
                    >
                      <input
                        type="checkbox"
                        checked={m.enabled}
                        onChange={(e) =>
                          setMappings((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x))
                          )
                        }
                      />
                      <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                        {m.sourceCol}
                      </span>
                      <span className="text-[10px] opacity-50">→</span>
                      <select
                        value={m.targetCol}
                        onChange={(e) =>
                          setMappings((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    targetCol: e.target.value,
                                    enabled: Boolean(e.target.value),
                                  }
                                : x
                            )
                          )
                        }
                        className="w-32 rounded px-1.5 py-0.5 font-mono text-[11px] outline-none"
                        style={{
                          backgroundColor: 'var(--bg-panel)',
                          border: '1px solid var(--border-hairline)',
                        }}
                      >
                        <option value="">-- skip --</option>
                        {(targetObj?.columns ?? []).map((tc) => (
                          <option key={tc.name} value={tc.name}>
                            {tc.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right: Data Preview + Actions */}
          <div className="flex min-h-0 flex-col">
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--bg-tabstrip)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <span className="font-mono text-[11px]" style={{ color: 'var(--accent-text)' }}>
                {parsedResult.data.rows.length > 0
                  ? `${parsedResult.data.rows.length} rows detected · ${statements.length} batch statement(s)`
                  : language === 'id'
                    ? 'Pratinjau 15 baris pertama akan muncul di sini'
                    : 'Preview of first 15 rows will appear here'}
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={statements.length === 0}
                  onClick={() => {
                    openNewTab({
                      title: `import_${targetObj?.name ?? 'data'}.sql`,
                      connectionId: connId || null,
                      database: effectiveDb || null,
                      sql: statements.join('\n\n'),
                    });
                    closeModal();
                  }}
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] hover:bg-[var(--bg-hover)] disabled:opacity-45"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  <FilePlus2 className="h-3 w-3" />
                  <span>{language === 'id' ? 'Buka SQL di Tab' : 'Open SQL in Tab'}</span>
                </button>

                <button
                  type="button"
                  disabled={executing || statements.length === 0}
                  onClick={() => void handleImportNow()}
                  className="dbvolt-btn-run inline-flex items-center gap-1 rounded-md px-3 py-1 text-[11px] font-semibold disabled:opacity-45"
                >
                  {executing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Play className="h-3 w-3" />
                  )}
                  <span>{language === 'id' ? 'Impor Sekarang' : 'Import Now'}</span>
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-auto">
              {parsedResult.data.rows.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  {language === 'id'
                    ? 'Belum ada data untuk dipratinjau.'
                    : 'No rows to preview yet.'}
                </div>
              ) : (
                <table className="w-max min-w-full border-collapse text-left text-[11.5px]">
                  <thead
                    className="sticky top-0"
                    style={{ backgroundColor: 'var(--bg-panel)' }}
                  >
                    <tr>
                      <th
                        className="border-b border-r px-2.5 py-1.5 font-mono text-[10.5px]"
                        style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
                      >
                        #
                      </th>
                      {parsedResult.data.headers.map((h) => (
                        <th
                          key={h}
                          className="border-b border-r px-2.5 py-1.5 font-mono font-semibold"
                          style={{ borderColor: 'var(--border-hairline)' }}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsedResult.data.rows.slice(0, 15).map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="border-b hover:bg-[var(--bg-hover)]"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        <td
                          className="border-r px-2.5 py-1 font-mono text-[10.5px]"
                          style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
                        >
                          {rIdx + 1}
                        </td>
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="max-w-56 truncate border-r px-2.5 py-1 font-mono"
                            style={{ borderColor: 'var(--border-hairline)' }}
                          >
                            {cell === null ? (
                              <span style={{ color: 'var(--text-muted)' }}>NULL</span>
                            ) : (
                              String(cell)
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
