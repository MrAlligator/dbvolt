import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Download, KeyRound, Lock, Upload, X } from 'lucide-react';
import {
  decryptWorkspaceBundle,
  encryptWorkspaceBundle,
  type EncryptedWorkspaceBundle,
} from '../../../shared/workspace-bundle';
import { getWorkspaceStore, useWorkspaceStore } from '../store/workspace-store';

export function WorkspaceBundleModal(): React.JSX.Element | null {
  const open = useWorkspaceStore((s) => s.workspaceBundleModalOpen);
  const closeModal = useWorkspaceStore((s) => s.closeWorkspaceBundleModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const savedQueries = useWorkspaceStore((s) => s.savedQueries);
  const saveConnection = useWorkspaceStore((s) => s.saveConnection);
  const language = useWorkspaceStore((s) => s.language);

  const [mode, setMode] = useState<'export' | 'import'>('export');
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [bundleFileText, setBundleFileText] = useState('');
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open || typeof document === 'undefined') return null;

  const handleExport = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (passphrase.length < 4) {
      setStatus({
        ok: false,
        text: language === 'id' ? 'Passphrase minimal 4 karakter.' : 'Passphrase must be at least 4 characters.',
      });
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setStatus({
        ok: false,
        text: language === 'id' ? 'Konfirmasi passphrase tidak cocok.' : 'Passphrases do not match.',
      });
      return;
    }

    setBusy(true);
    setStatus(null);
    try {
      const payload = {
        format: 'dbvolt-workspace-v1' as const,
        exportedAt: new Date().toISOString(),
        connections: connections.map(({ id: _id, hasPassword: _hp, updatedAt: _ua, ...rest }) => rest),
        savedQueries: savedQueries.map(({ id: _id, updatedAt: _ua, ...rest }) => rest),
      };
      const encrypted = await encryptWorkspaceBundle(payload, passphrase);
      const blob = new Blob([JSON.stringify(encrypted, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dbvolt-workspace-${new Date().toISOString().slice(0, 10)}.dbvolt-bundle`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus({
        ok: true,
        text:
          language === 'id'
            ? `Berhasil mengekspor ${connections.length} koneksi & ${savedQueries.length} Query Vault (AES-256-GCM).`
            : `Exported ${connections.length} connections & ${savedQueries.length} saved queries (AES-256-GCM).`,
      });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!bundleFileText.trim()) {
      setStatus({
        ok: false,
        text: language === 'id' ? 'Pilih file .dbvolt-bundle terlebih dahulu.' : 'Choose a .dbvolt-bundle file first.',
      });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const parsed = JSON.parse(bundleFileText) as EncryptedWorkspaceBundle;
      const decrypted = await decryptWorkspaceBundle(parsed, passphrase);

      let importedConns = 0;
      const existingNames = new Set(connections.map((c) => c.name.toLowerCase()));
      for (const c of decrypted.connections) {
        if (existingNames.has(c.name.toLowerCase())) continue;
        await saveConnection(c);
        importedConns += 1;
      }

      let importedQueries = 0;
      const existingTitles = new Set(savedQueries.map((q) => q.title.toLowerCase()));
      const sqApi = window.dbvolt?.savedQueries;
      if (sqApi) {
        for (const q of decrypted.savedQueries) {
          if (existingTitles.has(q.title.toLowerCase())) continue;
          await sqApi.save({
            title: q.title,
            sql: q.sql,
            collection: q.collection,
            connectionId: q.connectionId ?? null,
            database: q.database ?? null,
            pinned: Boolean(q.pinned),
          });
          importedQueries += 1;
        }
        const refreshed = await sqApi.list();
        getWorkspaceStore().setState({ savedQueries: refreshed });
      }

      setStatus({
        ok: true,
        text:
          language === 'id'
            ? `Berhasil mengimpor ${importedConns} koneksi baru & ${importedQueries} Query Vault.`
            : `Imported ${importedConns} new connections & ${importedQueries} saved queries.`,
      });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Encrypted Workspace Export and Import"
      onClick={closeModal}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ backgroundColor: 'var(--bg-tabstrip)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2.5">
            <Lock className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id' ? 'Workspace Bundle Terenkripsi' : 'Encrypted Workspace Bundle'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Ekspor / impor koneksi & Query Vault dengan enkripsi AES-256-GCM.'
                  : 'Export / import connections & Query Vault with AES-256-GCM encryption.'}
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

        <div className="border-b px-5 py-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
          <div
            className="inline-flex rounded-lg p-0.5 text-xs"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {(
              [
                ['export', language === 'id' ? 'Ekspor Bundle' : 'Export Bundle'],
                ['import', language === 'id' ? 'Impor Bundle' : 'Import Bundle'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMode(id);
                  setStatus(null);
                }}
                className="whitespace-nowrap rounded-md px-3 py-1 font-medium"
                style={{
                  backgroundColor: mode === id ? 'var(--accent-soft)' : 'transparent',
                  color: mode === id ? 'var(--accent-text)' : 'var(--text-muted)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => void (mode === 'export' ? handleExport(e) : handleImport(e))}
          className="space-y-3.5 p-5 text-xs"
        >
          {mode === 'export' ? (
            <>
              <div
                className="rounded-xl px-3.5 py-2.5 text-[11.5px]"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {language === 'id'
                  ? `Akan mengekspor ${connections.length} profil koneksi (tanpa password plaintext) dan ${savedQueries.length} Query Vault.`
                  : `Will export ${connections.length} connection profiles (without plaintext passwords) and ${savedQueries.length} saved queries.`}
              </div>

              <div className="space-y-1">
                <label className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Passphrase
                </label>
                <div className="flex items-center gap-2 rounded-lg px-2.5 py-1.5" style={{ backgroundColor: 'var(--bg-control)', border: '1px solid var(--border-subtle)' }}>
                  <KeyRound className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="Min. 4 characters..."
                    className="w-full bg-transparent outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {language === 'id' ? 'Konfirmasi Passphrase' : 'Confirm Passphrase'}
                </label>
                <input
                  type="password"
                  required
                  value={confirmPassphrase}
                  onChange={(e) => setConfirmPassphrase(e.target.value)}
                  placeholder="Repeat passphrase..."
                  className="w-full rounded-lg px-2.5 py-1.5 outline-none"
                  style={{ backgroundColor: 'var(--bg-control)', border: '1px solid var(--border-subtle)' }}
                />
              </div>
            </>
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".dbvolt-bundle,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setFileName(file.name);
                  void file.text().then((txt) => setBundleFileText(txt));
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-4 font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--accent-text)' }}
              >
                <Upload className="h-4 w-4" />
                <span>
                  {fileName ||
                    (language === 'id' ? 'Pilih file .dbvolt-bundle' : 'Select .dbvolt-bundle file')}
                </span>
              </button>

              <div className="space-y-1">
                <label className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Passphrase
                </label>
                <input
                  type="password"
                  required
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Enter bundle passphrase..."
                  className="w-full rounded-lg px-2.5 py-1.5 outline-none"
                  style={{ backgroundColor: 'var(--bg-control)', border: '1px solid var(--border-subtle)' }}
                />
              </div>
            </>
          )}

          {status && (
            <div
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-[11.5px]"
              style={{
                backgroundColor: status.ok ? 'rgba(52, 211, 153, 0.12)' : 'rgba(248, 113, 113, 0.12)',
                color: status.ok ? 'var(--status-ok)' : 'var(--status-err)',
              }}
            >
              {status.ok && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
              <span>{status.text}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={closeModal}
              className="rounded-lg px-3 py-1.5 transition-colors hover:bg-[var(--bg-hover)]"
              style={{ border: '1px solid var(--border-hairline)', color: 'var(--text-secondary)' }}
            >
              {language === 'id' ? 'Tutup' : 'Close'}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 font-semibold disabled:opacity-45"
            >
              {mode === 'export' ? <Download className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}
              <span>
                {mode === 'export'
                  ? language === 'id'
                    ? 'Enkripsi & Unduh'
                    : 'Encrypt & Download'
                  : language === 'id'
                    ? 'Dekripsi & Impor'
                    : 'Decrypt & Import'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
