import React, { useEffect, useState } from 'react';
import { Download, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import type { AppUpdateStatus } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';

export function UpdateModal(): React.JSX.Element | null {
  const open = useWorkspaceStore((s) => s.updateModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setUpdateModalOpen);
  const language = useWorkspaceStore((s) => s.language);

  const [status, setStatus] = useState<AppUpdateStatus | null>(null);

  useEffect(() => {
    if (!open) return;
    const updater = window.dbvolt?.updater;
    if (!updater) return;
    void updater.getState().then((s) => setStatus(s)).catch(() => undefined);
    return updater.onStatus((next) => setStatus(next));
  }, [open]);

  if (!open) return null;

  const isAvailable = status?.state === 'available';
  const isDownloading = status?.state === 'downloading';
  const isDownloaded = status?.state === 'downloaded';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="DBVolt Update"
      onClick={() => setOpen(false)}
    >
      <div
        className="flex max-h-[82vh] w-[92vw] max-w-lg flex-col overflow-hidden rounded-2xl shadow-2xl"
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
            <span
              className="flex h-8 w-8 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--accent-soft)',
                border: '1px solid var(--btn-primary-border)',
              }}
            >
              <Sparkles className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            </span>
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id' ? 'Pembaruan DBVolt Tersedia' : 'DBVolt Update Available'}
              </h2>
              <p className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                v{status?.currentVersion ?? '0.1.1'} →{' '}
                <span style={{ color: 'var(--accent-text)' }}>
                  v{status?.availableVersion ?? 'latest'}
                </span>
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

        {/* Release Notes */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5 text-xs">
          <div className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {language === 'id'
              ? 'Yang Baru di Versi Ini:'
              : "What's New in This Release:"}
          </div>

          <div
            className="whitespace-pre-wrap rounded-xl p-3.5 text-[11.5px] leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-app)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            {status?.releaseNotes
              ? status.releaseNotes
              : language === 'id'
                ? 'Rilis pembaruan stabilitas, perbaikan bug, dan peningkatan fitur terbaru dari GitHub Releases.'
                : 'Stability improvements, bug fixes, and new features from GitHub Releases.'}
          </div>

          {isDownloading && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                <span>{language === 'id' ? 'Mengunduh installer...' : 'Downloading update...'}</span>
                <span className="font-mono font-semibold">{status?.progressPercent ?? 0}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-control)' }}>
                <div
                  className="h-full rounded-full transition-all duration-200"
                  style={{
                    width: `${status?.progressPercent ?? 0}%`,
                    backgroundColor: 'var(--accent)',
                  }}
                />
              </div>
            </div>
          )}

          {status?.state === 'error' && status.message && (
            <div
              className="rounded-xl px-3 py-2 text-[11px]"
              style={{
                backgroundColor: 'rgba(248, 113, 113, 0.12)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                color: 'var(--status-err)',
              }}
            >
              {status.message}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-end gap-2 border-t px-5 py-3"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            {language === 'id' ? 'Nanti Saja' : 'Later'}
          </button>

          {isDownloaded ? (
            <button
              type="button"
              onClick={() => void window.dbvolt?.updater?.install()}
              className="dbvolt-btn-run inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{language === 'id' ? 'Restart & Pasang' : 'Restart & Install'}</span>
            </button>
          ) : isDownloading ? (
            <button
              type="button"
              disabled
              className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold opacity-60"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{status?.progressPercent ?? 0}%</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!isAvailable}
              onClick={() => void window.dbvolt?.updater?.download?.()}
              className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{language === 'id' ? 'Unduh Update' : 'Download Update'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
