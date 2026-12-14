import React, { useState } from 'react';
import { Check, Copy, Download, ExternalLink, RefreshCw } from 'lucide-react';
import type { AppUpdateStatus, UiLanguage, UpdateChannel } from '../../../../shared/types';
import type { TranslationDictionary } from '../../i18n/translations';

interface UpdatesSettingsSectionProps {
  t: TranslationDictionary;
  language: UiLanguage;
  updateStatus: AppUpdateStatus | null;
  setUpdateStatus: (next: AppUpdateStatus) => void;
  setUpdateModalOpen: (open: boolean) => void;
  updateChannel: UpdateChannel;
  setUpdateChannel: (channel: UpdateChannel) => void;
  autoDownloadUpdates: boolean;
  setAutoDownloadUpdates: (enabled: boolean) => void;
}

/**
 * Settings section for application updates, release channels, and runtime/about metadata.
 */
export function UpdatesSettingsSection({
  t,
  language,
  updateStatus,
  setUpdateStatus,
  setUpdateModalOpen,
  updateChannel,
  setUpdateChannel,
  autoDownloadUpdates,
  setAutoDownloadUpdates,
}: UpdatesSettingsSectionProps): React.JSX.Element {
  const [copiedSysInfo, setCopiedSysInfo] = useState(false);

  return (
    <div className="space-y-4">
      <div
        className="rounded-xl p-4"
        style={{
          backgroundColor: 'var(--bg-control)',
          border: '1px solid var(--border-hairline)',
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold">{t.updateStatusSection}</div>
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t.updateStatusDesc}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={
                updateStatus?.state === 'checking' || updateStatus?.state === 'downloading'
              }
              onClick={() =>
                void window.dbvolt?.updater?.check().then((s) => setUpdateStatus(s))
              }
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${updateStatus?.state === 'checking' ? 'animate-spin' : ''}`}
              />
              <span>
                {updateStatus?.state === 'checking'
                  ? language === 'id'
                    ? 'Memeriksa...'
                    : 'Checking...'
                  : t.updateCheckNowBtn}
              </span>
            </button>

            <button
              type="button"
              disabled={
                updateStatus?.state !== 'available' && updateStatus?.state !== 'downloaded'
              }
              onClick={() => setUpdateModalOpen(true)}
              className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t.updateInstallNowBtn}</span>
            </button>
          </div>
        </div>

        {/* Component Status Cards (2-column grid) */}
        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          <div
            className="flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold">DBVolt Studio</div>
              <div
                className="mt-0.5 truncate font-mono-tabular text-[11px]"
                style={{
                  color:
                    updateStatus?.state === 'available' ||
                    updateStatus?.state === 'downloaded'
                      ? 'var(--accent-text)'
                      : updateStatus?.state === 'error'
                        ? 'var(--status-err)'
                        : 'var(--text-muted)',
                }}
              >
                {updateStatus?.state === 'available'
                  ? `v${updateStatus.currentVersion} → v${updateStatus.availableVersion ?? ''}`
                  : updateStatus?.state === 'downloaded'
                    ? `v${updateStatus.availableVersion ?? ''} (${language === 'id' ? 'Siap instal' : 'Ready'})`
                    : updateStatus?.state === 'downloading'
                      ? `${language === 'id' ? 'Mengunduh' : 'Downloading'} ${updateStatus.progressPercent ?? 0}%`
                      : updateStatus?.state === 'not-available'
                        ? `v${updateStatus.currentVersion} · ${language === 'id' ? 'Versi terbaru' : 'Up to date'}`
                        : updateStatus?.state === 'dev'
                          ? `v${updateStatus.currentVersion} · Dev mode`
                          : updateStatus?.state === 'error'
                            ? language === 'id'
                              ? 'Gagal cek update'
                              : 'Check failed'
                            : `v${updateStatus?.currentVersion ?? '0.1.2'}`}
              </div>
            </div>
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px]">
              <span style={{ color: 'var(--text-muted)' }}>
                {t.updateAutoDownloadLabel}
              </span>
              <input
                type="checkbox"
                checked={autoDownloadUpdates}
                onChange={(e) => setAutoDownloadUpdates(e.target.checked)}
              />
            </label>
          </div>

          <div
            className="flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold">
                {language === 'id' ? 'Driver Database' : 'Database Drivers'}
              </div>
              <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                MSSQL · PostgreSQL · MySQL · SQLite
              </div>
            </div>
            <span
              className="shrink-0 rounded-md px-2 py-0.5 text-[10.5px] font-medium"
              style={{
                backgroundColor: 'var(--bg-control)',
                color: 'var(--status-ok)',
              }}
            >
              {language === 'id' ? 'Terpasang' : 'Bundled'}
            </span>
          </div>

          <div
            className="flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold">
                {language === 'id' ? 'Asisten AI & Diagnostik' : 'AI & Diagnostics'}
              </div>
              <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Terintegrasi (Multi-provider)'
                  : 'Built-in (Multi-provider)'}
              </div>
            </div>
            <span
              className="shrink-0 rounded-md px-2 py-0.5 text-[10.5px] font-medium"
              style={{
                backgroundColor: 'var(--bg-control)',
                color: 'var(--status-ok)',
              }}
            >
              {language === 'id' ? 'Siap' : 'Ready'}
            </span>
          </div>

          <div
            className="flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold">
                {language === 'id' ? 'Catatan Rilis' : 'Release Notes'}
              </div>
              <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {updateStatus?.availableVersion
                  ? `v${updateStatus.availableVersion}`
                  : language === 'id'
                    ? 'Sudah versi terbaru'
                    : 'No pending update'}
              </div>
            </div>
            {(updateStatus?.state === 'available' ||
              updateStatus?.state === 'downloaded') && (
              <button
                type="button"
                onClick={() => setUpdateModalOpen(true)}
                className="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-text)',
                }}
              >
                {language === 'id' ? 'Tinjau' : 'Review'}
              </button>
            )}
          </div>
        </div>

        {updateStatus?.state === 'error' && updateStatus.message && (
          <div
            className="mt-3 rounded-lg px-3 py-2 text-[11px]"
            style={{
              backgroundColor: 'rgba(248, 113, 113, 0.1)',
              color: 'var(--status-err)',
            }}
          >
            {updateStatus.message}
          </div>
        )}

        <div
          className="mt-3.5 border-t pt-3 text-[11px] leading-relaxed"
          style={{
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-muted)',
          }}
        >
          {t.updateSafetyNote}
        </div>
      </div>

      {/* Update Channel */}
      <div
        className="flex items-center justify-between gap-4 rounded-xl p-4"
        style={{
          backgroundColor: 'var(--bg-control)',
          border: '1px solid var(--border-hairline)',
        }}
      >
        <div className="min-w-0">
          <div className="text-xs font-semibold">{t.updateChannelSection}</div>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {t.updateChannelDesc}
          </div>
        </div>
        <select
          value={updateChannel}
          onChange={(e) => setUpdateChannel(e.target.value as UpdateChannel)}
          className="shrink-0 rounded-lg px-3 py-1.5 text-xs outline-none"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          <option value="stable">{t.updateChannelStable}</option>
          <option value="beta">{t.updateChannelBeta}</option>
        </select>
      </div>

      {/* Compact About DBVolt Card */}
      <div
        className="rounded-xl p-4"
        style={{
          backgroundColor: 'var(--bg-control)',
          border: '1px solid var(--border-hairline)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span>{t.aboutSectionTitle}</span>
              <span
                className="rounded px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-secondary)',
                }}
              >
                v{updateStatus?.currentVersion ?? '0.1.2'} · MIT
              </span>
            </div>
            <div
              className="mt-1 font-mono-tabular text-[11px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {window.dbvolt?.runtimeInfo
                ? `Electron ${window.dbvolt.runtimeInfo.electron} · Node ${window.dbvolt.runtimeInfo.node} · ${window.dbvolt.runtimeInfo.platform} (${window.dbvolt.runtimeInfo.arch})`
                : navigator.userAgent}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const rt = window.dbvolt?.runtimeInfo;
                const info = [
                  `DBVolt v${updateStatus?.currentVersion ?? '0.1.2'}`,
                  rt
                    ? `Electron: ${rt.electron} | Node: ${rt.node} | Chrome: ${rt.chrome} | OS: ${rt.platform} (${rt.arch})`
                    : `UserAgent: ${navigator.userAgent}`,
                  `Channel: ${updateChannel}`,
                ].join('\n');
                void navigator.clipboard.writeText(info);
                setCopiedSysInfo(true);
                window.setTimeout(() => setCopiedSysInfo(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--border-hairline)',
                color: copiedSysInfo ? 'var(--status-ok)' : 'var(--text-secondary)',
              }}
            >
              {copiedSysInfo ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copiedSysInfo ? t.aboutCopiedInfoMsg : t.aboutCopyInfoBtn}</span>
            </button>

            <a
              href="https://github.com/MrAlligator/dbvolt"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <span>GitHub</span>
              <ExternalLink className="h-3 w-3" />
            </a>

            <a
              href="https://github.com/MrAlligator/dbvolt/issues"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <span>Issues</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
