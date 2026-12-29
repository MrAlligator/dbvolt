import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FilePlus2,
  Loader2,
  Play,
  RefreshCw,
  Repeat,
  X,
} from 'lucide-react';
import {
  autoMapColumns,
  buildSyncDiffStatements,
  buildTransferInsertStatements,
  type ColumnMappingEntry,
} from '../../../shared/data-transfer';
import type { CellValue, ColumnMeta } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';
import {
  applyObjectMutationsWithFallback,
  fetchObjectDataWithFallback,
} from '../utils/object-data-client';
import { useDatabaseTargetPicker } from '../utils/use-database-target-picker';

export function DataTransferModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.dataTransferModal);
  const closeModal = useWorkspaceStore((s) => s.closeDataTransferModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const language = useWorkspaceStore((s) => s.language);

  const [mode, setMode] = useState<'transfer' | 'sync'>('transfer');
  const srcPicker = useDatabaseTargetPicker({
    open: modal.open,
    initialConnectionId: modal.connectionId || undefined,
    initialDatabase: modal.database || undefined,
    autoLoadSchema: true,
  });
  const tgtPicker = useDatabaseTargetPicker({
    open: modal.open,
    initialConnectionId: modal.connectionId || undefined,
    initialDatabase: modal.database || undefined,
    autoLoadSchema: true,
  });

  const {
    connId: srcConnId,
    setConnId: setSrcConnId,
    setDbName: setSrcDb,
    conn: srcConn,
    dbs: srcDbs,
    effectiveDb: effectiveSrcDb,
    bundle: srcBundle,
  } = srcPicker;
  const {
    connId: tgtConnId,
    setConnId: setTgtConnId,
    setDbName: setTgtDb,
    conn: tgtConn,
    dbs: tgtDbs,
    effectiveDb: effectiveTgtDb,
    bundle: tgtBundle,
  } = tgtPicker;

  const [srcTableKey, setSrcTableKey] = useState('');
  const [whereClause, setWhereClause] = useState('');
  const [rowLimit, setRowLimit] = useState(500);
  const [tgtTableKey, setTgtTableKey] = useState('');

  const [mappings, setMappings] = useState<ColumnMappingEntry[]>([]);
  const [previewSql, setPreviewSql] = useState<string>('');
  const [previewStatements, setPreviewStatements] = useState<string[]>([]);
  const [summaryText, setSummaryText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const srcTables = useMemo(
    () => (srcBundle?.objects ?? []).filter((o) => o.kind === 'table' || o.kind === 'view'),
    [srcBundle]
  );
  const tgtTables = useMemo(
    () => (tgtBundle?.objects ?? []).filter((o) => o.kind === 'table'),
    [tgtBundle]
  );

  useEffect(() => {
    if (!srcTableKey && srcTables.length > 0) {
      setSrcTableKey(`${srcTables[0].schema}.${srcTables[0].name}`);
    }
  }, [srcTableKey, srcTables]);

  useEffect(() => {
    if (!tgtTableKey && tgtTables.length > 0) {
      const sameName = tgtTables.find((t) => `${t.schema}.${t.name}` === srcTableKey);
      const chosen = sameName ?? tgtTables[0];
      setTgtTableKey(`${chosen.schema}.${chosen.name}`);
    }
  }, [tgtTableKey, tgtTables, srcTableKey]);

  const srcObj = useMemo(
    () => srcTables.find((t) => `${t.schema}.${t.name}` === srcTableKey) ?? null,
    [srcTables, srcTableKey]
  );
  const tgtObj = useMemo(
    () => tgtTables.find((t) => `${t.schema}.${t.name}` === tgtTableKey) ?? null,
    [tgtTables, tgtTableKey]
  );

  useEffect(() => {
    const sc: ColumnMeta[] = srcObj?.columns ?? [];
    const tc: ColumnMeta[] = tgtObj?.columns ?? [];
    if (sc.length > 0 && tc.length > 0) {
      setMappings(autoMapColumns(sc, tc));
    } else {
      setMappings([]);
    }
    setPreviewStatements([]);
    setPreviewSql('');
    setSummaryText(null);
  }, [srcObj, tgtObj]);

  if (!modal.open) return null;

  const activeMappings = mappings.filter((m) => m.enabled && m.targetCol);

  const handleGenerate = async (): Promise<void> => {
    if (!srcConn || !tgtConn || !srcObj || !tgtObj || activeMappings.length === 0) {
      setStatus({
        ok: false,
        text:
          language === 'id'
            ? 'Pilih tabel Source, tabel Target, dan minimal 1 mapping kolom.'
            : 'Select Source table, Target table, and at least 1 column mapping.',
      });
      return;
    }

    setLoading(true);
    setStatus(null);
    try {
      const srcData = await fetchObjectDataWithFallback(window.dbvolt, srcConn.dialect, {
        connectionId: srcConn.id,
        database: effectiveSrcDb,
        schema: srcObj.schema,
        table: srcObj.name,
        page: 1,
        pageSize: rowLimit,
        whereClause: whereClause.trim() || undefined,
        binaryMode: 'hex',
      });
      const sourceLimitNote =
        srcData.rows.length >= rowLimit
          ? language === 'id'
            ? ` · PERINGATAN: dibatasi ${rowLimit} baris, sisa baris Source mungkin tidak ikut`
            : ` · WARNING: limited to ${rowLimit} rows, remaining Source rows may be left out`
          : '';

      const srcColIdx = new Map<string, number>();
      srcData.columns.forEach((c, idx) => srcColIdx.set(c.name.toLowerCase(), idx));

      const projectedSrcRows: CellValue[][] = srcData.rows.map((r) =>
        activeMappings.map((m) => {
          const idx = srcColIdx.get(m.sourceCol.toLowerCase());
          return idx !== undefined ? (r[idx] ?? null) : null;
        })
      );
      const targetCols = activeMappings.map((m) => m.targetCol);

      if (mode === 'transfer') {
        const stmts = buildTransferInsertStatements({
          targetDialect: tgtConn.dialect,
          targetSchema: tgtObj.schema,
          targetTable: tgtObj.name,
          targetColumns: targetCols,
          rows: projectedSrcRows,
          batchSize: 100,
        });
        setPreviewStatements(stmts);
        setPreviewSql(stmts.join('\n\n') || '-- 0 rows fetched from Source.');
        setSummaryText(
          language === 'id'
            ? `Siap transfer ${projectedSrcRows.length} baris ke ${tgtObj.schema}.${tgtObj.name}${sourceLimitNote}`
            : `Ready to transfer ${projectedSrcRows.length} row(s) to ${tgtObj.schema}.${tgtObj.name}${sourceLimitNote}`
        );
      } else {
        const pkCols = (tgtObj.columns ?? [])
          .filter((c) => c.isPrimaryKey)
          .map((c) => c.name);
        if (pkCols.length === 0) {
          throw new Error(
            language === 'id'
              ? `Tabel target ${tgtObj.name} tidak memiliki Primary Key untuk mode Data Sync.`
              : `Target table ${tgtObj.name} has no Primary Key for Data Sync mode.`
          );
        }

        const targetPageSize = Math.max(rowLimit, 2000);
        const tgtData = await fetchObjectDataWithFallback(window.dbvolt, tgtConn.dialect, {
          connectionId: tgtConn.id,
          database: effectiveTgtDb,
          schema: tgtObj.schema,
          table: tgtObj.name,
          page: 1,
          pageSize: targetPageSize,
          binaryMode: 'hex',
        });
        const targetTruncated = tgtData.rows.length >= targetPageSize;
        const tgtColIdx = new Map<string, number>();
        tgtData.columns.forEach((c, idx) => tgtColIdx.set(c.name.toLowerCase(), idx));
        const projectedTgtRows: CellValue[][] = tgtData.rows.map((r) =>
          activeMappings.map((m) => {
            const idx = tgtColIdx.get(m.targetCol.toLowerCase());
            return idx !== undefined ? (r[idx] ?? null) : null;
          })
        );

        const diff = buildSyncDiffStatements({
          targetDialect: tgtConn.dialect,
          targetSchema: tgtObj.schema,
          targetTable: tgtObj.name,
          pkColumns: pkCols,
          mappedColumns: targetCols,
          sourceRows: projectedSrcRows,
          targetRows: projectedTgtRows,
        });
        setPreviewStatements(diff.statements);
        setPreviewSql(
          diff.statements.join('\n\n') || '-- Source & Target data already in sync.'
        );
        const truncationNote = targetTruncated
          ? language === 'id'
            ? ` · PERINGATAN: Target mencapai batas ${targetPageSize} baris (data setelah halaman 1 bisa menghasilkan INSERT duplikat)`
            : ` · WARNING: Target reached ${targetPageSize}-row limit (rows beyond page 1 may produce duplicate INSERTs)`
          : '';
        setSummaryText(
          `INSERT: ${diff.summary.toInsert} · UPDATE: ${diff.summary.toUpdate} · Unchanged: ${diff.summary.unchanged}${sourceLimitNote}${truncationNote}`
        );
        if (targetTruncated) {
          setStatus({
            ok: false,
            text:
              language === 'id'
                ? `Target mengembalikan ${tgtData.rows.length} baris (batas ${targetPageSize}). Baris di luar halaman 1 tidak dibandingkan dan dapat memicu INSERT duplikat PK.`
                : `Target returned ${tgtData.rows.length} rows (limit ${targetPageSize}). Rows beyond page 1 were not compared and may emit duplicate-PK INSERTs.`,
          });
        }
      }
    } catch (err) {
      setStatus({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleExecuteNow = async (): Promise<void> => {
    if (!tgtConn || previewStatements.length === 0) return;
    setExecuting(true);
    setStatus(null);
    try {
      await applyObjectMutationsWithFallback(window.dbvolt, tgtConn.dialect, {
        connectionId: tgtConn.id,
        database: effectiveTgtDb,
        statements: previewStatements,
        transactional: true,
      });
      setStatus({
        ok: true,
        text:
          language === 'id'
            ? `Berhasil menjalankan ${previewStatements.length} statement ke ${tgtObj?.schema}.${tgtObj?.name}.`
            : `Executed ${previewStatements.length} statement(s) to ${tgtObj?.schema}.${tgtObj?.name}.`,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Data Transfer and Synchronization"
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
            <Repeat className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id'
                  ? 'Data Transfer & Data Synchronization'
                  : 'Data Transfer & Data Synchronization'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Salin data atau sinkronkan baris antar tabel/database berdasarkan Primary Key.'
                  : 'Copy rows or synchronize records across tables/databases by Primary Key.'}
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
                  ['transfer', 'Transfer'],
                  ['sync', 'Data Sync'],
                ] as const
              ).map(([mId, label]) => (
                <button
                  key={mId}
                  type="button"
                  onClick={() => setMode(mId)}
                  className="whitespace-nowrap rounded-md px-2.5 py-1 font-medium"
                  style={{
                    backgroundColor: mode === mId ? 'var(--accent-soft)' : 'transparent',
                    color: mode === mId ? 'var(--accent-text)' : 'var(--text-muted)',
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

        {/* Source & Target Selectors */}
        <div
          className="grid grid-cols-1 items-start gap-3 border-b px-5 py-3 text-xs lg:grid-cols-[1fr_auto_1fr]"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="min-w-0 space-y-1.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-emerald-400">
              Source
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={srcConnId}
                onChange={(e) => {
                  setSrcConnId(e.target.value);
                  setSrcDb('');
                  setSrcTableKey('');
                }}
                className="min-w-0 rounded-lg px-2 py-1.5 outline-none"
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
                value={effectiveSrcDb}
                onChange={(e) => {
                  setSrcDb(e.target.value);
                  setSrcTableKey('');
                }}
                className="rounded-lg px-2 py-1.5 font-mono outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                {srcDbs.map((db) => (
                  <option key={db} value={db}>
                    {db}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-[1fr_90px] gap-1.5">
              <select
                value={srcTableKey}
                onChange={(e) => setSrcTableKey(e.target.value)}
                className="rounded-lg px-2 py-1.5 font-mono outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                {srcTables.map((o) => (
                  <option key={`${o.schema}.${o.name}`} value={`${o.schema}.${o.name}`}>
                    {o.schema}.{o.name}
                  </option>
                ))}
              </select>
              <select
                value={rowLimit}
                onChange={(e) => setRowLimit(Number(e.target.value))}
                className="rounded-lg px-2 py-1.5 font-mono outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                {[100, 500, 1000, 2500].map((n) => (
                  <option key={n} value={n}>
                    {n} rows
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={whereClause}
              onChange={(e) => setWhereClause(e.target.value)}
              placeholder="Optional WHERE filter (e.g. is_active = 1)"
              className="w-full rounded-lg px-2.5 py-1 font-mono text-[11px] outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            />
          </div>

          <div className="flex h-full items-center pt-5">
            <ArrowRight className="h-4 w-4 opacity-50" />
          </div>

          <div className="space-y-1.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-amber-400">
              Target
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={tgtConnId}
                onChange={(e) => {
                  setTgtConnId(e.target.value);
                  setTgtDb('');
                  setTgtTableKey('');
                }}
                className="min-w-0 rounded-lg px-2 py-1.5 outline-none"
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
                value={effectiveTgtDb}
                onChange={(e) => {
                  setTgtDb(e.target.value);
                  setTgtTableKey('');
                }}
                className="rounded-lg px-2 py-1.5 font-mono outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                {tgtDbs.map((db) => (
                  <option key={db} value={db}>
                    {db}
                  </option>
                ))}
              </select>
            </div>
            <select
              value={tgtTableKey}
              onChange={(e) => setTgtTableKey(e.target.value)}
              className="w-full rounded-lg px-2 py-1.5 font-mono outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {tgtTables.map((o) => (
                <option key={`${o.schema}.${o.name}`} value={`${o.schema}.${o.name}`}>
                  {o.schema}.{o.name}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-end pt-0.5">
              <button
                type="button"
                disabled={loading || activeMappings.length === 0}
                onClick={() => void handleGenerate()}
                className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-45"
              >
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>
                  {language === 'id' ? 'Analisis & Preview SQL' : 'Analyze & Preview SQL'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {status && (
          <div
            className="flex items-center gap-2 border-b px-5 py-2 text-xs"
            style={{
              backgroundColor: status.ok
                ? 'rgba(52, 211, 153, 0.12)'
                : 'rgba(248, 113, 113, 0.12)',
              borderColor: 'var(--border-hairline)',
              color: status.ok ? 'var(--status-ok)' : 'var(--status-err)',
            }}
          >
            {status.ok ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{status.text}</span>
          </div>
        )}

        {/* Column Mapping + SQL Preview Split */}
        <div className="grid min-h-0 flex-1 grid-cols-[340px_1fr]">
          {/* Column Mapping */}
          <div
            className="min-h-0 overflow-y-auto border-r p-3 text-xs"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold">
                {language === 'id' ? 'Mapping Kolom' : 'Column Mapping'} ({activeMappings.length}/
                {mappings.length})
              </span>
            </div>
            <div className="space-y-1">
              {mappings.map((m, idx) => (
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
                    {(tgtObj?.columns ?? []).map((tc) => (
                      <option key={tc.name} value={tc.name}>
                        {tc.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Generated SQL & Execute */}
          <div className="flex min-h-0 flex-col">
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--bg-tabstrip)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <span className="font-mono text-[11px]" style={{ color: 'var(--accent-text)' }}>
                {summaryText ||
                  (language === 'id'
                    ? 'Klik Analisis & Preview SQL untuk melihat script transfer.'
                    : 'Click Analyze & Preview SQL to generate script.')}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={previewStatements.length === 0}
                  onClick={() => {
                    openNewTab({
                      title: `transfer_${tgtObj?.name ?? 'data'}.sql`,
                      connectionId: tgtConnId || null,
                      database: effectiveTgtDb || null,
                      sql: previewSql,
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
                  <span>{language === 'id' ? 'Buka di Tab Target' : 'Open in Target Tab'}</span>
                </button>

                <button
                  type="button"
                  disabled={executing || previewStatements.length === 0}
                  onClick={() => void handleExecuteNow()}
                  className="dbvolt-btn-run inline-flex items-center gap-1 rounded-md px-3 py-1 text-[11px] font-semibold disabled:opacity-45"
                >
                  {executing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Play className="h-3 w-3" />
                  )}
                  <span>{language === 'id' ? 'Jalankan Transfer' : 'Execute Transfer'}</span>
                </button>
              </div>
            </div>

            <pre
              className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed select-text"
              style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
            >
              <code>{previewSql || '-- Ready.'}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
