import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FilePlus2,
  FolderOpen,
  HardDriveDownload,
  Loader2,
  Play,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import {
  buildDatabaseDumpHeader,
  buildNativeBackupPlan,
  buildTableDumpSql,
  defaultNativeBackupExtension,
  splitRestoreSqlBatches,
  supportsNativeBackup,
  type NativeBackupFormat,
} from '../../../shared/db-backup';
import type { CellValue } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';
import {
  applyObjectMutationsWithFallback,
  fetchObjectDataWithFallback,
} from '../utils/object-data-client';
import { useDatabaseTargetPicker } from '../utils/use-database-target-picker';

const ALL_ROWS = 0;
const UNLIMITED_PAGE_SIZE = 2_000_000_000;

export function BackupRestoreModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.backupRestoreModal);
  const closeModal = useWorkspaceStore((s) => s.closeBackupRestoreModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const language = useWorkspaceStore((s) => s.language);

  const [selectedMode, setMode] = useState<'backup' | 'restore' | 'native'>('backup');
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
    autoLoadSchema: true,
  });

  // Backup state
  const [selectedTables, setSelectedTables] = useState<Set<string>>(new Set());
  const [includeSchema, setIncludeSchema] = useState(true);
  const [includeData, setIncludeData] = useState(true);
  const [dropIfExists, setDropIfExists] = useState(false);
  const [rowLimitPerTable, setRowLimitPerTable] = useState(ALL_ROWS);
  const [dumpOutput, setDumpOutput] = useState('');
  const [progressText, setProgressText] = useState<string | null>(null);

  // Restore state
  const [restoreFileName, setRestoreFileName] = useState('');
  const [restoreSql, setRestoreSql] = useState('');
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  // Native CLI / Engine Backup state
  const [nativeFormat, setNativeFormat] = useState<NativeBackupFormat>('custom');
  const [nativeCompression, setNativeCompression] = useState(true);
  const [nativeOutputPath, setNativeOutputPath] = useState('');
  const [nativeCliPath, setNativeCliPath] = useState('');
  const [nativeLogs, setNativeLogs] = useState<string[]>([]);

  const [running, setRunning] = useState(false);
  const nativeSupported = !conn || supportsNativeBackup(conn.dialect);
  const mode = selectedMode === 'native' && !nativeSupported ? 'backup' : selectedMode;
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const backupApi = window.dbvolt?.backup;
    if (!modal.open || !backupApi) return;
    return backupApi.onLog((line) => {
      setNativeLogs((prev) => [...prev.slice(-200), line]);
    });
  }, [modal.open]);

  const tables = useMemo(
    () => (bundle?.objects ?? []).filter((o) => o.kind === 'table'),
    [bundle]
  );

  useEffect(() => {
    if (tables.length > 0 && selectedTables.size === 0) {
      setSelectedTables(new Set(tables.map((t) => `${t.schema}.${t.name}`)));
    }
  }, [tables, selectedTables.size]);

  const restoreBatches = useMemo(() => {
    if (!restoreSql.trim() || !conn) return [];
    return splitRestoreSqlBatches(restoreSql, conn.dialect);
  }, [restoreSql, conn]);

  if (!modal.open) return null;

  const handleGenerateDump = async (): Promise<void> => {
    if (!conn || !effectiveDb || selectedTables.size === 0) return;
    if (!includeSchema && !includeData) {
      setStatus({
        ok: false,
        text:
          language === 'id'
            ? 'Pilih minimal Schema atau Data untuk di-dump.'
            : 'Select at least Schema or Data to dump.',
      });
      return;
    }

    setRunning(true);
    setStatus(null);
    setDumpOutput('');

    try {
      const targetList = tables.filter((t) => selectedTables.has(`${t.schema}.${t.name}`));
      const chunks: string[] = [
        buildDatabaseDumpHeader({
          database: effectiveDb,
          dialect: conn.dialect,
          includeSchema,
          includeData,
        }),
      ];

      const truncatedTables: string[] = [];
      for (let i = 0; i < targetList.length; i++) {
        const tbl = targetList[i];
        setProgressText(
          `${i + 1}/${targetList.length}: ${tbl.schema}.${tbl.name}...`
        );
        let rows: CellValue[][] = [];
        if (includeData) {
          const data = await fetchObjectDataWithFallback(window.dbvolt, conn.dialect, {
            connectionId: conn.id,
            database: effectiveDb,
            schema: tbl.schema,
            table: tbl.name,
            page: 1,
            // One extra row tells us whether the limit cut the table short
            pageSize:
              rowLimitPerTable === ALL_ROWS ? UNLIMITED_PAGE_SIZE : rowLimitPerTable + 1,
            binaryMode: 'hex',
          });
          rows = data.rows;
          if (rowLimitPerTable !== ALL_ROWS && rows.length > rowLimitPerTable) {
            rows = rows.slice(0, rowLimitPerTable);
            truncatedTables.push(`${tbl.schema}.${tbl.name}`);
            chunks.push(
              `-- WARNING: ${tbl.schema}.${tbl.name} has more rows; only the first ${rowLimitPerTable} are included.`
            );
          }
        }
        chunks.push(
          buildTableDumpSql({
            dialect: conn.dialect,
            obj: tbl,
            rows,
            includeSchema,
            includeData,
            dropIfExists,
            batchSize: 100,
          })
        );
      }

      const combined = chunks.join('\n\n');
      setDumpOutput(combined);
      setProgressText(null);
      if (truncatedTables.length > 0) {
        const names = truncatedTables.join(', ');
        setStatus({
          ok: false,
          text:
            language === 'id'
              ? `Dump TIDAK lengkap: ${names} melebihi ${rowLimitPerTable} baris. Pilih "Semua" untuk menyertakan semua baris.`
              : `Dump is INCOMPLETE: ${names} exceed ${rowLimitPerTable} rows. Choose "All" to include every row.`,
        });
        return;
      }
      setStatus({
        ok: true,
        text:
          language === 'id'
            ? `Dump selesai: ${targetList.length} tabel berhasil dibuat.`
            : `Dump complete: ${targetList.length} table(s) exported.`,
      });
    } catch (err) {
      setProgressText(null);
      setStatus({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRunning(false);
    }
  };

  const handleDownloadDump = (): void => {
    if (!dumpOutput) return;
    const blob = new Blob([dumpOutput], { type: 'application/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dump_${effectiveDb || 'db'}_${new Date().toISOString().slice(0, 10)}.sql`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handlePickNativeOutput = async (): Promise<void> => {
    if (!conn || !effectiveDb) return;
    const ext = defaultNativeBackupExtension(conn.dialect, nativeFormat);
    const defaultName = `${effectiveDb}_${new Date().toISOString().slice(0, 10)}`;
    const picked = await window.dbvolt?.backup?.pickOutput({ defaultName, extension: ext });
    if (picked) {
      setNativeOutputPath(picked);
    }
  };

  const handleRunNativeBackup = async (): Promise<void> => {
    if (!conn || !effectiveDb) return;
    const backupApi = window.dbvolt?.backup;
    if (!backupApi) {
      setStatus({
        ok: false,
        text: 'Native backup API is unavailable in this environment.',
      });
      return;
    }
    if (!nativeOutputPath.trim()) {
      setStatus({
        ok: false,
        text:
          language === 'id'
            ? 'Tentukan path file output backup terlebih dahulu.'
            : 'Please specify a target backup output path first.',
      });
      return;
    }

    setRunning(true);
    setStatus(null);
    setNativeLogs([]);
    setProgressText(
      language === 'id' ? 'Menjalankan native backup...' : 'Running native backup...'
    );
    try {
      const res = await backupApi.runNative({
        connectionId: conn.id,
        database: effectiveDb,
        outputPath: nativeOutputPath.trim(),
        format: nativeFormat,
        compression: nativeCompression,
        customCliPath: nativeCliPath.trim() || undefined,
      });
      setStatus({ ok: res.ok, text: res.message });
    } catch (err) {
      setStatus({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setProgressText(null);
      setRunning(false);
    }
  };

  const nativePreview = useMemo(() => {
    if (!conn || !effectiveDb || !supportsNativeBackup(conn.dialect)) return '';
    const ext = defaultNativeBackupExtension(conn.dialect, nativeFormat);
    const sampleOut =
      nativeOutputPath.trim() ||
      (conn.dialect === 'mssql'
        ? `C:\\Backups\\${effectiveDb}.${ext}`
        : `./${effectiveDb}.${ext}`);
    return buildNativeBackupPlan({
      profile: conn,
      database: effectiveDb,
      outputPath: sampleOut,
      format: nativeFormat,
      compression: nativeCompression,
      customCliPath: nativeCliPath.trim() || undefined,
    }).commandPreview;
  }, [conn, effectiveDb, nativeOutputPath, nativeFormat, nativeCompression, nativeCliPath]);

  const handleRestoreExecute = async (): Promise<void> => {
    if (!conn || !effectiveDb || restoreBatches.length === 0) return;
    if (conn.readOnly) {
      setStatus({
        ok: false,
        text:
          language === 'id'
            ? `Koneksi "${conn.name}" berstatus Read-Only — Restore diblokir.`
            : `Connection "${conn.name}" is Read-Only — Restore blocked.`,
      });
      return;
    }

    setRunning(true);
    setStatus(null);
    try {
      setProgressText(`Executing ${restoreBatches.length} statement(s)...`);
      await applyObjectMutationsWithFallback(window.dbvolt, conn.dialect, {
        connectionId: conn.id,
        database: effectiveDb,
        statements: restoreBatches,
        transactional: true,
      });
      setProgressText(null);
      setStatus({
        ok: true,
        text:
          language === 'id'
            ? `Restore berhasil: ${restoreBatches.length} statement dieksekusi ke ${effectiveDb}.`
            : `Restore succeeded: ${restoreBatches.length} statement(s) executed into ${effectiveDb}.`,
      });
    } catch (err) {
      setProgressText(null);
      setStatus({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Backup Dump and Restore"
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
            <HardDriveDownload className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id' ? 'Backup / SQL Dump & Restore' : 'Backup / SQL Dump & Restore'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Ekspor skema + data tabel ke file .sql atau jalankan restore file .sql secara transaksional.'
                  : 'Export schema + table data to a .sql dump or restore a .sql script transactionally.'}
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
                  ['backup', 'Backup (.sql)'],
                  ['restore', 'Restore'],
                  ['native', 'Native CLI'],
                ] as const
              ).map(([mId, label]) => (
                <button
                  key={mId}
                  type="button"
                  disabled={mId === 'native' && !nativeSupported}
                  title={
                    mId === 'native' && !nativeSupported
                      ? language === 'id'
                        ? 'Hanya untuk SQL Server, PostgreSQL, MySQL, dan SQLite. Pakai Backup / Dump.'
                        : 'Only for SQL Server, PostgreSQL, MySQL and SQLite. Use Backup / Dump instead.'
                      : undefined
                  }
                  onClick={() => {
                    setMode(mId);
                    setStatus(null);
                  }}
                  className="whitespace-nowrap rounded-md px-2.5 py-1 font-medium disabled:cursor-not-allowed disabled:opacity-45"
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

        {/* Target Connection + Database Bar */}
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
                setSelectedTables(new Set());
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
                setSelectedTables(new Set());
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
          </div>

          {progressText && (
            <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--accent-text)' }}>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{progressText}</span>
            </div>
          )}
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

        {/* Mode Content */}
        {mode === 'native' ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-5 text-xs">
            <div
              className="rounded-xl p-3.5 space-y-3"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                  <span>
                    {conn?.dialect === 'postgres'
                      ? 'PostgreSQL Native Backup (pg_dump)'
                      : conn?.dialect === 'mysql'
                        ? 'MySQL / MariaDB Native Backup (mysqldump)'
                        : conn?.dialect === 'mssql'
                          ? 'SQL Server Native Engine Backup (BACKUP DATABASE)'
                          : 'SQLite Hot Backup (VACUUM INTO)'}
                  </span>
                </div>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {language === 'id'
                    ? 'Cocok untuk database besar (ratusan MB – GB)'
                    : 'Recommended for large databases (100s MB – GB)'}
                </span>
              </div>

              <div className="grid gap-3 md:grid-cols-[1fr_auto] items-end">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {conn?.dialect === 'mssql'
                      ? language === 'id'
                        ? 'Path File .bak di Server SQL Server'
                        : 'Target .bak Path on SQL Server Host'
                      : language === 'id'
                        ? 'Lokasi File Output Backup'
                        : 'Output Backup File Path'}
                  </span>
                  <input
                    type="text"
                    value={nativeOutputPath}
                    onChange={(e) => setNativeOutputPath(e.target.value)}
                    placeholder={
                      conn?.dialect === 'mssql'
                        ? `C:\\Backups\\${effectiveDb || 'database'}.bak`
                        : `D:\\Backups\\${effectiveDb || 'database'}.${conn ? defaultNativeBackupExtension(conn.dialect, nativeFormat) : 'sql'}`
                    }
                    className="w-full rounded-lg px-2.5 py-1.5 font-mono text-xs outline-none"
                    style={{
                      backgroundColor: 'var(--bg-panel)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  />
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handlePickNativeOutput()}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
                    style={{
                      backgroundColor: 'var(--bg-panel)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>{language === 'id' ? 'Pilih Lokasi' : 'Browse...'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={running || !conn || !effectiveDb}
                    onClick={() => void handleRunNativeBackup()}
                    className="dbvolt-btn-run inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-45"
                  >
                    {running ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    <span>{language === 'id' ? 'Jalankan Backup' : 'Run Native Backup'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                {conn?.dialect === 'postgres' && (
                  <label className="flex items-center gap-2">
                    <span style={{ color: 'var(--text-muted)' }}>Format:</span>
                    <select
                      value={nativeFormat}
                      onChange={(e) => setNativeFormat(e.target.value as NativeBackupFormat)}
                      className="rounded-lg px-2 py-1 font-mono text-[11px] outline-none"
                      style={{
                        backgroundColor: 'var(--bg-panel)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <option value="custom">Custom Archive (.dump)</option>
                      <option value="plain">Plain SQL (.sql)</option>
                    </select>
                  </label>
                )}

                {(conn?.dialect === 'postgres' || conn?.dialect === 'mssql') && (
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={nativeCompression}
                      onChange={(e) => setNativeCompression(e.target.checked)}
                    />
                    <span>{language === 'id' ? 'Aktifkan Kompresi' : 'Enable Compression'}</span>
                  </label>
                )}

                {(conn?.dialect === 'postgres' || conn?.dialect === 'mysql') && (
                  <label className="flex min-w-[260px] flex-1 items-center gap-2">
                    <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
                      {conn.dialect === 'postgres' ? 'pg_dump path (opsional):' : 'mysqldump path (opsional):'}
                    </span>
                    <input
                      type="text"
                      value={nativeCliPath}
                      onChange={(e) => setNativeCliPath(e.target.value)}
                      placeholder={
                        conn.dialect === 'postgres'
                          ? 'pg_dump (default PATH)'
                          : 'mysqldump (default PATH)'
                      }
                      className="min-w-0 flex-1 rounded-lg px-2 py-1 font-mono text-[11px] outline-none"
                      style={{
                        backgroundColor: 'var(--bg-panel)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    />
                  </label>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                {language === 'id' ? 'Pratinjau Perintah' : 'Command Preview'}
              </div>
              <pre
                className="overflow-x-auto rounded-lg p-2.5 font-mono text-[11px]"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {nativePreview}
              </pre>
            </div>

            <div className="flex min-h-0 flex-1 flex-col space-y-1">
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                {language === 'id' ? 'Log Eksekusi' : 'Execution Log'}
              </div>
              <pre
                className="min-h-0 flex-1 overflow-auto rounded-lg p-3 font-mono text-[11px] leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                {nativeLogs.length > 0
                  ? nativeLogs.join('\n')
                  : language === 'id'
                    ? '-- Log output pg_dump / mysqldump / BACKUP DATABASE akan muncul di sini.'
                    : '-- Output from pg_dump / mysqldump / BACKUP DATABASE will stream here.'}
              </pre>
            </div>
          </div>
        ) : mode === 'backup' ? (
          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)] lg:grid-cols-[290px_minmax(0,1fr)]">
            {/* Left: Table Checklist + Dump Options */}
            <div
              className="flex min-h-0 flex-col border-r p-3 text-xs space-y-3"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div className="space-y-1.5">
                <div className="font-semibold">
                  {language === 'id' ? 'Opsi Dump' : 'Dump Options'}
                </div>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeSchema}
                    onChange={(e) => setIncludeSchema(e.target.checked)}
                  />
                  <span>Include Schema (CREATE TABLE)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeData}
                    onChange={(e) => setIncludeData(e.target.checked)}
                  />
                  <span>Include Data (INSERT INTO)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={dropIfExists}
                    onChange={(e) => setDropIfExists(e.target.checked)}
                  />
                  <span>Add DROP TABLE IF EXISTS</span>
                </label>
                <div className="flex items-center justify-between pt-1">
                  <span style={{ color: 'var(--text-muted)' }}>Max rows / table:</span>
                  <select
                    value={rowLimitPerTable}
                    onChange={(e) => setRowLimitPerTable(Number(e.target.value))}
                    className="rounded px-2 py-0.5 font-mono text-[11px] outline-none"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <option value={ALL_ROWS}>{language === 'id' ? 'Semua' : 'All'}</option>
                    {[500, 1000, 2500, 5000].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex min-h-0 flex-1 flex-col">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-semibold">
                    Tables ({selectedTables.size}/{tables.length})
                  </span>
                  <div className="flex gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedTables(new Set(tables.map((t) => `${t.schema}.${t.name}`)))
                      }
                      style={{ color: 'var(--accent-text)' }}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedTables(new Set())}
                      style={{ color: 'var(--text-muted)' }}
                    >
                      None
                    </button>
                  </div>
                </div>
                <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
                  {tables.map((t) => {
                    const key = `${t.schema}.${t.name}`;
                    return (
                      <label
                        key={key}
                        className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-[var(--bg-hover)]"
                      >
                        <input
                          type="checkbox"
                          checked={selectedTables.has(key)}
                          onChange={() =>
                            setSelectedTables((prev) => {
                              const next = new Set(prev);
                              if (next.has(key)) next.delete(key);
                              else next.add(key);
                              return next;
                            })
                          }
                        />
                        <span className="truncate font-mono text-[11px]">{key}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right: Generate & Download */}
            <div className="flex min-h-0 flex-col">
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--bg-tabstrip)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <button
                  type="button"
                  disabled={running || selectedTables.size === 0}
                  onClick={() => void handleGenerateDump()}
                  className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-45"
                >
                  {running ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <HardDriveDownload className="h-3.5 w-3.5" />
                  )}
                  <span>{language === 'id' ? 'Buat SQL Dump' : 'Generate SQL Dump'}</span>
                </button>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!dumpOutput}
                    onClick={() => {
                      openNewTab({
                        title: `dump_${effectiveDb || 'db'}.sql`,
                        connectionId: connId || null,
                        database: effectiveDb || null,
                        sql: dumpOutput,
                      });
                      closeModal();
                    }}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] hover:bg-[var(--bg-hover)] disabled:opacity-45"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <FilePlus2 className="h-3 w-3 shrink-0" />
                    <span>{language === 'id' ? 'Buka di Tab' : 'Open in Tab'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!dumpOutput}
                    onClick={handleDownloadDump}
                    className="dbvolt-btn-run inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-3 py-1 text-[11px] font-semibold disabled:opacity-45"
                  >
                    <Download className="h-3 w-3 shrink-0" />
                    <span>Download .sql</span>
                  </button>
                </div>
              </div>

              <pre
                className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed select-text"
                style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
              >
                <code>
                  {dumpOutput ||
                    (language === 'id'
                      ? '-- Pilih tabel di sebelah kiri lalu klik "Buat SQL Dump".'
                      : '-- Select tables on the left and click "Generate SQL Dump".')}
                </code>
              </pre>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5 text-xs"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div className="flex items-center gap-2">
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept=".sql,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setRestoreFileName(file.name);
                    setStatus(null);
                    const reader = new FileReader();
                    reader.onload = () => {
                      setRestoreSql(typeof reader.result === 'string' ? reader.result : '');
                    };
                    reader.readAsText(file);
                  }}
                />
                <button
                  type="button"
                  onClick={() => restoreInputRef.current?.click()}
                  className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>
                    {restoreFileName
                      ? restoreFileName
                      : language === 'id'
                        ? 'Pilih File .sql'
                        : 'Choose .sql File'}
                  </span>
                </button>
                <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {restoreBatches.length} statement(s) detected
                </span>
              </div>

              <button
                type="button"
                disabled={running || restoreBatches.length === 0}
                onClick={() => void handleRestoreExecute()}
                className="dbvolt-btn-run inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-45"
              >
                {running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span>{language === 'id' ? 'Jalankan Restore' : 'Execute Restore'}</span>
              </button>
            </div>

            <textarea
              value={restoreSql}
              onChange={(e) => setRestoreSql(e.target.value)}
              placeholder="-- Paste or load a .sql dump script to restore into the target database..."
              className="min-h-0 flex-1 resize-none p-4 font-mono text-xs leading-relaxed outline-none"
              style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
