import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Database,
  FilePlus2,
  GitCompareArrows,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  buildCombinedSyncScript,
  compareSchemas,
  type SchemaDiffItem,
  type SchemaDiffResult,
  type SchemaDiffStatus,
} from '../../../shared/schema-diff';
import { useWorkspaceStore } from '../store/workspace-store';

function statusBadgeStyle(status: SchemaDiffStatus): {
  bg: string;
  color: string;
  label: string;
} {
  switch (status) {
    case 'create':
      return {
        bg: 'rgba(52, 211, 153, 0.16)',
        color: '#34d399',
        label: 'CREATE',
      };
    case 'alter':
      return {
        bg: 'rgba(251, 191, 36, 0.16)',
        color: '#fbbf24',
        label: 'ALTER',
      };
    case 'drop':
      return {
        bg: 'rgba(248, 113, 113, 0.16)',
        color: '#f87171',
        label: 'DROP',
      };
    case 'same':
      return {
        bg: 'var(--bg-control)',
        color: 'var(--text-muted)',
        label: 'SAME',
      };
  }
}

export function SchemaSyncModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.schemaSyncModal);
  const closeSchemaSyncModal = useWorkspaceStore((s) => s.closeSchemaSyncModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const language = useWorkspaceStore((s) => s.language);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const defaultSrcConnId =
    modal.sourceConnId || activeTab?.connectionId || connections[0]?.id || '';
  const defaultSrcConn = connections.find((c) => c.id === defaultSrcConnId) ?? connections[0];

  const [sourceConnId, setSourceConnId] = useState(defaultSrcConnId);
  const [sourceDb, setSourceDb] = useState(
    modal.sourceDb || activeTab?.database || defaultSrcConn?.database || ''
  );
  const [targetConnId, setTargetConnId] = useState(defaultSrcConnId);
  const [targetDb, setTargetDb] = useState('');

  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diffResult, setDiffResult] = useState<SchemaDiffResult | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [changesOnly, setChangesOnly] = useState(true);
  const [previewAll, setPreviewAll] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const sourceDbs = useMemo(() => {
    const conn = connections.find((c) => c.id === sourceConnId);
    if (conn?.dialect === 'sqlite') return ['main'];
    return databasesByConn[sourceConnId] ?? [];
  }, [connections, databasesByConn, sourceConnId]);

  const targetDbs = useMemo(() => {
    const conn = connections.find((c) => c.id === targetConnId);
    if (conn?.dialect === 'sqlite') return ['main'];
    return databasesByConn[targetConnId] ?? [];
  }, [connections, databasesByConn, targetConnId]);

  useEffect(() => {
    if (!modal.open) return;
    if (sourceConnId) {
      const conn = connections.find((c) => c.id === sourceConnId);
      if (conn && conn.dialect !== 'sqlite' && !(databasesByConn[sourceConnId]?.length)) {
        void loadDatabases(sourceConnId).catch(() => undefined);
      }
    }
    if (targetConnId) {
      const conn = connections.find((c) => c.id === targetConnId);
      if (conn && conn.dialect !== 'sqlite' && !(databasesByConn[targetConnId]?.length)) {
        void loadDatabases(targetConnId).catch(() => undefined);
      }
    }
  }, [modal.open, sourceConnId, targetConnId, connections, databasesByConn, loadDatabases]);

  useEffect(() => {
    if (!sourceDb && sourceDbs.length > 0) {
      setSourceDb(sourceDbs[0]);
    }
  }, [sourceDb, sourceDbs]);

  useEffect(() => {
    if (!targetDb && targetDbs.length > 0) {
      const alt = targetDbs.find((d) => d !== sourceDb);
      setTargetDb(alt ?? targetDbs[0]);
    }
  }, [targetDb, targetDbs, sourceDb]);

  if (!modal.open) return null;

  const targetConn = connections.find((c) => c.id === targetConnId) ?? null;

  const runCompare = async (): Promise<void> => {
    if (!sourceConnId || !targetConnId || !sourceDb || !targetDb) {
      setError(
        language === 'id'
          ? 'Pilih koneksi dan database Source maupun Target terlebih dahulu.'
          : 'Please select both Source and Target connections and databases.'
      );
      return;
    }
    setComparing(true);
    setError(null);
    try {
      const [srcBundle, tgtBundle] = await Promise.all([
        loadSchemaBundle(sourceConnId, sourceDb, true),
        loadSchemaBundle(targetConnId, targetDb, true),
      ]);
      if (!srcBundle || !tgtBundle) {
        throw new Error(
          language === 'id'
            ? 'Gagal memuat metadata skema Source atau Target. Pastikan koneksi aktif.'
            : 'Failed to load Source or Target schema metadata. Ensure connections are active.'
        );
      }
      const dialect = targetConn?.dialect ?? 'mssql';
      const result = compareSchemas(srcBundle, tgtBundle, dialect);
      setDiffResult(result);
      setSelectedIds(new Set(result.items.filter((i) => i.defaultChecked).map((i) => i.id)));
      setActiveItemId(result.items[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setComparing(false);
    }
  };

  const swapSides = (): void => {
    setSourceConnId(targetConnId);
    setSourceDb(targetDb);
    setTargetConnId(sourceConnId);
    setTargetDb(sourceDb);
    setDiffResult(null);
  };

  const visibleItems = useMemo(() => {
    if (!diffResult) return [];
    return changesOnly ? diffResult.items.filter((i) => i.status !== 'same') : diffResult.items;
  }, [diffResult, changesOnly]);

  const activeItem: SchemaDiffItem | null =
    visibleItems.find((i) => i.id === activeItemId) ?? visibleItems[0] ?? null;

  const sqlPreviewText = useMemo(() => {
    if (!diffResult) return '';
    if (previewAll) {
      return buildCombinedSyncScript(diffResult.items, selectedIds);
    }
    return activeItem?.sql || '-- No changes for this object.';
  }, [diffResult, previewAll, selectedIds, activeItem]);

  const toggleItemChecked = (id: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Structure Synchronization"
      onClick={closeSchemaSyncModal}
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
        {/* Modal Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{
            backgroundColor: 'var(--bg-tabstrip)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <GitCompareArrows className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id'
                  ? 'Sinkronisasi Struktur (Schema Diff)'
                  : 'Structure Synchronization (Schema Diff)'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Bandingkan skema Source -> Target dan generate script CREATE / ALTER secara otomatis.'
                  : 'Compare Source -> Target schema and generate CREATE / ALTER synchronization scripts.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeSchemaSyncModal}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Source & Target Picker Bar */}
        <div
          className="grid grid-cols-[1fr_auto_1fr_auto] items-end gap-2.5 border-b px-5 py-3 text-xs"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="space-y-1">
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-emerald-400">
              Source (Acuan)
            </div>
            <div className="flex gap-1.5">
              <select
                value={sourceConnId}
                onChange={(e) => {
                  setSourceConnId(e.target.value);
                  setSourceDb('');
                  setDiffResult(null);
                }}
                className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-xs outline-none"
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
                value={sourceDb}
                onChange={(e) => {
                  setSourceDb(e.target.value);
                  setDiffResult(null);
                }}
                className="min-w-0 flex-1 rounded-lg px-2 py-1.5 font-mono text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                {sourceDbs.length === 0 ? (
                  <option value={sourceDb}>{sourceDb || 'Select DB'}</option>
                ) : (
                  sourceDbs.map((db) => (
                    <option key={db} value={db}>
                      {db}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={swapSides}
            title={language === 'id' ? 'Tukar Source & Target' : 'Swap Source & Target'}
            className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
          </button>

          <div className="space-y-1">
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-amber-400">
              Target (Tujuan Update)
            </div>
            <div className="flex gap-1.5">
              <select
                value={targetConnId}
                onChange={(e) => {
                  setTargetConnId(e.target.value);
                  setTargetDb('');
                  setDiffResult(null);
                }}
                className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-xs outline-none"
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
                value={targetDb}
                onChange={(e) => {
                  setTargetDb(e.target.value);
                  setDiffResult(null);
                }}
                className="min-w-0 flex-1 rounded-lg px-2 py-1.5 font-mono text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                {targetDbs.length === 0 ? (
                  <option value={targetDb}>{targetDb || 'Select DB'}</option>
                ) : (
                  targetDbs.map((db) => (
                    <option key={db} value={db}>
                      {db}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <button
            type="button"
            disabled={comparing}
            onClick={() => void runCompare()}
            className="dbvolt-btn-primary inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold"
          >
            {comparing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>{language === 'id' ? 'Bandingkan' : 'Compare'}</span>
          </button>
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

        {/* Diff Body */}
        {!diffResult ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
            <Database className="h-9 w-9 opacity-30" style={{ color: 'var(--accent-text)' }} />
            <div className="text-xs font-medium">
              {language === 'id'
                ? 'Pilih Source & Target database lalu klik Bandingkan'
                : 'Select Source & Target databases and click Compare'}
            </div>
            <p className="max-w-md text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {language === 'id'
                ? 'DBVolt akan mendeteksi tabel baru, kolom yang ditambah/diubah/dihapus, serta membuatkan script ALTER/CREATE yang aman untuk direview.'
                : 'DBVolt detects new tables and added/modified/dropped columns, generating reviewable CREATE/ALTER scripts.'}
            </p>
          </div>
        ) : (
          <>
            {/* Summary & Filter Bar */}
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2 text-[11px]"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-400">
                  CREATE: {diffResult.summary.create}
                </span>
                <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-medium text-amber-400">
                  ALTER: {diffResult.summary.alter}
                </span>
                <span className="rounded-md bg-rose-500/15 px-2 py-0.5 font-medium text-rose-400">
                  DROP: {diffResult.summary.drop}
                </span>
                <span
                  className="rounded-md px-2 py-0.5"
                  style={{ backgroundColor: 'var(--bg-control)', color: 'var(--text-muted)' }}
                >
                  SAME: {diffResult.summary.same}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={changesOnly}
                    onChange={(e) => setChangesOnly(e.target.checked)}
                  />
                  <span>{language === 'id' ? 'Hanya yang berbeda' : 'Changes only'}</span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      new Set(
                        diffResult.items.filter((i) => i.status !== 'same').map((i) => i.id)
                      )
                    )
                  }
                  className="rounded px-2 py-0.5 hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--accent-text)' }}
                >
                  {language === 'id' ? 'Pilih Semua' : 'Select All'}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="rounded px-2 py-0.5 hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {language === 'id' ? 'Kosongkan' : 'Clear'}
                </button>
              </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-[290px_1fr]">
              {/* Left: Object List */}
              <div
                className="min-h-0 overflow-y-auto border-r p-2 space-y-1"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                {visibleItems.length === 0 ? (
                  <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    {language === 'id'
                      ? 'Struktur Source & Target sudah identik.'
                      : 'Source & Target schemas are identical.'}
                  </div>
                ) : (
                  visibleItems.map((item) => {
                    const badge = statusBadgeStyle(item.status);
                    const isActive = activeItem?.id === item.id;
                    return (
                      <div
                        key={item.id}
                        className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          backgroundColor: isActive ? 'var(--accent-soft)' : undefined,
                          border: isActive
                            ? '1px solid var(--btn-primary-border)'
                            : '1px solid transparent',
                        }}
                      >
                        {item.status !== 'same' ? (
                          <input
                            type="checkbox"
                            checked={selectedIds.has(item.id)}
                            onChange={() => toggleItemChecked(item.id)}
                          />
                        ) : (
                          <span className="w-3.5" />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setActiveItemId(item.id);
                            setPreviewAll(false);
                          }}
                          className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                        >
                          <span className="truncate font-mono text-[11.5px]">
                            {item.schema}.{item.name}
                          </span>
                          <span
                            className="shrink-0 rounded px-1.5 py-0.2 text-[9.5px] font-semibold"
                            style={{ backgroundColor: badge.bg, color: badge.color }}
                          >
                            {badge.label}
                          </span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Right: Column Diff + SQL Script Preview */}
              <div className="flex min-h-0 flex-col">
                {activeItem && (
                  <div
                    className="min-h-0 flex-1 overflow-y-auto border-b p-3"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold">
                        {activeItem.schema}.{activeItem.name}
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {activeItem.columnDiffs.length} columns
                      </span>
                    </div>
                    <table className="w-full border-collapse text-left text-[11px]">
                      <thead>
                        <tr
                          className="border-b"
                          style={{
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          <th className="py-1 pr-2 font-medium">Column</th>
                          <th className="py-1 pr-2 font-medium">Source</th>
                          <th className="py-1 pr-2 font-medium">Target</th>
                          <th className="py-1 font-medium">Diff</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeItem.columnDiffs.map((col) => {
                          const diffColor =
                            col.kind === 'add'
                              ? '#34d399'
                              : col.kind === 'modify'
                                ? '#fbbf24'
                                : col.kind === 'drop'
                                  ? '#f87171'
                                  : 'var(--text-muted)';
                          return (
                            <tr
                              key={col.name}
                              className="border-b"
                              style={{ borderColor: 'var(--border-hairline)' }}
                            >
                              <td className="py-1 pr-2 font-mono">{col.name}</td>
                              <td className="py-1 pr-2 font-mono">
                                {col.sourceType
                                  ? `${col.sourceType} ${col.sourceNullable === false ? 'NOT NULL' : 'NULL'}`
                                  : '—'}
                              </td>
                              <td className="py-1 pr-2 font-mono">
                                {col.targetType
                                  ? `${col.targetType} ${col.targetNullable === false ? 'NOT NULL' : 'NULL'}`
                                  : '—'}
                              </td>
                              <td
                                className="py-1 font-mono font-semibold uppercase"
                                style={{ color: diffColor }}
                              >
                                {col.kind}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* SQL Script Output */}
                <div className="flex h-[220px] shrink-0 flex-col">
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-tabstrip)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewAll(false)}
                        className="rounded-md px-2 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: !previewAll ? 'var(--accent-soft)' : 'var(--bg-control)',
                          color: !previewAll ? 'var(--accent-text)' : 'var(--text-secondary)',
                        }}
                      >
                        {language === 'id' ? 'SQL Objek Ini' : 'Selected Object'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewAll(true)}
                        className="rounded-md px-2 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: previewAll ? 'var(--accent-soft)' : 'var(--bg-control)',
                          color: previewAll ? 'var(--accent-text)' : 'var(--text-secondary)',
                        }}
                      >
                        {language === 'id'
                          ? `Semua Tercentang (${selectedIds.size})`
                          : `All Checked (${selectedIds.size})`}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard
                            .writeText(
                              previewAll
                                ? sqlPreviewText
                                : buildCombinedSyncScript(diffResult.items, selectedIds)
                            )
                            .then(() => {
                              setCopiedSql(true);
                              window.setTimeout(() => setCopiedSql(false), 1500);
                            });
                        }}
                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                        }}
                      >
                        {copiedSql ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedSql ? 'Copied' : 'Copy Script'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={selectedIds.size === 0}
                        onClick={() => {
                          const fullSql = buildCombinedSyncScript(diffResult.items, selectedIds);
                          openNewTab({
                            title: `sync_${sourceDb}_to_${targetDb}.sql`,
                            connectionId: targetConnId || null,
                            database: targetDb || null,
                            sql: fullSql,
                          });
                          closeSchemaSyncModal();
                        }}
                        className="dbvolt-btn-primary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold disabled:opacity-45"
                      >
                        <FilePlus2 className="h-3 w-3" />
                        <span>
                          {language === 'id'
                            ? 'Buka di Tab Query Target'
                            : 'Open in Target Query Tab'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <pre
                    className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed select-text"
                    style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
                  >
                    <code>{sqlPreviewText}</code>
                  </pre>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
