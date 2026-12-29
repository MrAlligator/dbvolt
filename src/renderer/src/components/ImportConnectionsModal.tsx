import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  DatabaseZap,
  FolderOpen,
  HardDrive,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import {
  parseExternalConnections,
  type ImportedConnectionDraft,
} from '../../../shared/connection-import';
import type { LocalDbaImportSource } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';

export function ImportConnectionsModal(): React.JSX.Element | null {
  const open = useWorkspaceStore((s) => s.importConnectionsModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setImportConnectionsModalOpen);
  const existingConnections = useWorkspaceStore((s) => s.connections);
  const saveConnection = useWorkspaceStore((s) => s.saveConnection);
  const language = useWorkspaceStore((s) => s.language);

  const [scanning, setScanning] = useState(false);
  const [localSources, setLocalSources] = useState<LocalDbaImportSource[]>([]);
  const [rawText, setRawText] = useState('');
  const [pickedFileName, setPickedFileName] = useState('');
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [importing, setImporting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const runLocalScan = async (): Promise<void> => {
    const scanFn = window.dbvolt?.connections?.scanLocal;
    if (!scanFn) return;
    setScanning(true);
    setStatus(null);
    try {
      const found = await scanFn();
      setLocalSources(found);
      if (found.length === 0) {
        setStatus({
          ok: false,
          text:
            language === 'id'
              ? 'Tidak ditemukan konfigurasi DBeaver / VS Code / DBX lokal otomatis. Kamu bisa pilih file atau tempel teks konfigurasi di bawah.'
              : 'No local DBeaver / VS Code / DBX config found automatically. Pick a file or paste config text below.',
        });
      }
    } catch (err) {
      setStatus({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setStatus(null);
    void runLocalScan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const parsedFromText = useMemo(() => parseExternalConnections(rawText), [rawText]);

  const candidates = useMemo<ImportedConnectionDraft[]>(() => {
    const combined: ImportedConnectionDraft[] = [];
    for (const src of localSources) {
      combined.push(...src.connections);
    }
    combined.push(...parsedFromText);
    return combined;
  }, [localSources, parsedFromText]);

  useEffect(() => {
    setSelectedIndices(new Set(candidates.map((_, idx) => idx)));
  }, [candidates]);

  if (!open) return null;

  const existingNames = new Set(existingConnections.map((c) => c.name.trim().toLowerCase()));

  const handlePickFile = async (): Promise<void> => {
    const pickFn = window.dbvolt?.connections?.pickImportFile;
    if (!pickFn) return;
    const picked = await pickFn();
    if (!picked) return;
    setPickedFileName(picked.filePath.split(/[/\\]/).pop() ?? picked.filePath);
    setRawText(picked.content);
    setStatus(null);
  };

  const handleImport = async (): Promise<void> => {
    const toImport = candidates.filter((_, idx) => selectedIndices.has(idx));
    if (toImport.length === 0) return;

    setImporting(true);
    setStatus(null);
    let importedCount = 0;
    try {
      for (const item of toImport) {
        await saveConnection({
          name: item.name,
          dialect: item.dialect,
          host: item.host,
          port: item.port,
          database: item.database,
          username: item.username,
          password: item.password,
          authType: item.authType,
          ssl: item.ssl,
          readOnly: item.readOnly,
          sqlitePath: item.sqlitePath,
          groupName: item.groupName,
          environment: item.environment,
        });
        importedCount++;
      }
      setStatus({
        ok: true,
        text:
          language === 'id'
            ? `Berhasil mengimpor ${importedCount} koneksi ke DBVolt. (Jika ada koneksi tanpa password tersimpan, isi password-nya saat mengedit koneksi.)`
            : `Successfully imported ${importedCount} connection(s) into DBVolt.`,
      });
    } catch (err) {
      setStatus({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Import Connections"
      onClick={() => setOpen(false)}
    >
      <div
        className="flex h-[84vh] w-[92vw] max-w-4xl flex-col overflow-hidden rounded-2xl shadow-2xl"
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
            <DatabaseZap className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id'
                  ? 'Impor Koneksi (DBeaver / DBX / Navicat / VS Code / URL)'
                  : 'Import Connections (DBeaver / DBX / Navicat / VS Code / URL)'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Muat profil koneksi secara otomatis dari aplikasi DBA lokal, file ekspor (.json / .ncx), atau tempel Connection URL.'
                  : 'Load connection profiles from local DBA apps, exported config files (.json / .ncx), or pasted URLs.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Actions Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5 text-xs"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={scanning}
              onClick={() => void runLocalScan()}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
              <span>
                {language === 'id' ? 'Pindai DBeaver / VS Code Lokal' : 'Scan Local DBeaver / VS Code'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handlePickFile()}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>
                {pickedFileName
                  ? pickedFileName
                  : language === 'id'
                    ? 'Pilih File (.json / .ncx / .txt)'
                    : 'Choose File (.json / .ncx / .txt)'}
              </span>
            </button>
          </div>

          <button
            type="button"
            disabled={importing || selectedIndices.size === 0}
            onClick={() => void handleImport()}
            className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-45"
          >
            {importing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>
              {language === 'id'
                ? `Impor ${selectedIndices.size} Koneksi`
                : `Import ${selectedIndices.size} Connection(s)`}
            </span>
          </button>
        </div>

        {status && (
          <div
            className="flex items-center gap-2 border-b px-5 py-2 text-xs"
            style={{
              backgroundColor: status.ok
                ? 'rgba(52, 211, 153, 0.12)'
                : 'rgba(251, 191, 36, 0.12)',
              borderColor: 'var(--border-hairline)',
              color: status.ok ? 'var(--status-ok)' : 'var(--status-warn)',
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

        {/* Body: Left Paste Box, Right Preview List */}
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)]">
          <div
            className="flex min-h-0 flex-col border-b max-md:max-h-[140px] md:border-r md:border-b-0"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div
              className="flex items-center justify-between border-b px-4 py-2 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-panel)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-muted)',
              }}
            >
              <span>
                {language === 'id'
                  ? 'Tempel JSON DBeaver / DBX, XML .ncx, atau Connection URL'
                  : 'Paste DBeaver / DBX JSON, Navicat .ncx, or Connection URLs'}
              </span>
              {rawText && (
                <button
                  type="button"
                  onClick={() => {
                    setRawText('');
                    setPickedFileName('');
                  }}
                  className="hover:underline"
                  style={{ color: 'var(--accent-text)' }}
                >
                  Clear
                </button>
              )}
            </div>
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`Contoh:\n- Isi file data-sources.json (DBeaver)\n- Export JSON dari DBX / VS Code settings.json\n- Navicat .ncx XML\n- postgresql://user:pass@localhost:5432/mydb\n- Server=localhost,1433;Database=orion;User Id=sa;Password=...;`}
              className="min-h-0 flex-1 resize-none p-3.5 font-mono text-[11px] leading-relaxed outline-none"
              style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
            />
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            <div
              className="flex items-center justify-between border-b px-4 py-2 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-panel)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <span className="font-semibold">
                {language === 'id' ? 'Koneksi Terdeteksi' : 'Detected Connections'} ({candidates.length})
              </span>
              {candidates.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIndices((prev) =>
                      prev.size === candidates.length
                        ? new Set()
                        : new Set(candidates.map((_, i) => i))
                    )
                  }
                  className="hover:underline"
                  style={{ color: 'var(--accent-text)' }}
                >
                  {selectedIndices.size === candidates.length
                    ? language === 'id'
                      ? 'Hapus Pilihan'
                      : 'Deselect All'
                    : language === 'id'
                      ? 'Pilih Semua'
                      : 'Select All'}
                </button>
              )}
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3 text-xs">
              {localSources.map((src) => (
                <div
                  key={src.filePath}
                  className="mb-2 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10.5px]"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <HardDrive className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                  <span className="truncate font-medium">
                    {src.sourceLabel} ({src.connections.length}) — {src.filePath}
                  </span>
                </div>
              ))}

              {candidates.length === 0 ? (
                <div className="py-12 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {language === 'id'
                    ? 'Belum ada koneksi yang terdeteksi. Klik "Pilih File" atau tempel konfigurasi di sebelah kiri.'
                    : 'No connections detected yet. Click "Choose File" or paste configuration on the left.'}
                </div>
              ) : (
                candidates.map((item, idx) => {
                  const checked = selectedIndices.has(idx);
                  const isDup = existingNames.has(item.name.trim().toLowerCase());
                  return (
                    <label
                      key={`${item.name}-${idx}`}
                      className="flex cursor-pointer items-start gap-2.5 rounded-xl p-2.5 transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-control)',
                        border: `1px solid ${
                          checked ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
                        }`,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedIndices((prev) => {
                            const next = new Set(prev);
                            if (next.has(idx)) next.delete(idx);
                            else next.add(idx);
                            return next;
                          })
                        }
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-semibold">{item.name}</span>
                          <span
                            className="rounded px-1.5 py-0.2 font-mono text-[9.5px] font-semibold uppercase"
                            style={{
                              backgroundColor: 'var(--bg-panel)',
                              border: '1px solid var(--border-hairline)',
                              color: 'var(--accent-text)',
                            }}
                          >
                            {item.dialect}
                          </span>
                          <span
                            className="rounded px-1.5 py-0.2 text-[9.5px]"
                            style={{
                              backgroundColor: 'var(--bg-panel)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {item.sourceTool}
                          </span>
                          {isDup && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.2 text-[9.5px] text-amber-400">
                              {language === 'id' ? 'Nama sudah ada' : 'Name exists'}
                            </span>
                          )}
                        </div>
                        <div
                          className="mt-0.5 truncate font-mono text-[10.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {item.dialect === 'sqlite'
                            ? item.sqlitePath
                            : `${item.host || '127.0.0.1'}:${item.port ?? ''} / ${item.database || '(default)'}${item.username ? ` · ${item.username}` : ''}`}
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
