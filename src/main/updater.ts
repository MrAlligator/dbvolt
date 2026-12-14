import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, ipcMain, type BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import { IPC_CHANNELS } from '../shared/ipc-channels';
import type { AppUpdateStatus, UpdateChannel } from '../shared/types';

let initialized = false;

function normalizeReleaseNotes(raw: unknown): string | undefined {
  if (!raw) return undefined;
  const cleanHtml = (html: string): string =>
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\n{3,}/g, '\n\n')
      .trim();

  if (typeof raw === 'string') {
    const out = cleanHtml(raw);
    return out || undefined;
  }
  if (Array.isArray(raw)) {
    const parts = raw
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return '';
        const note = (entry as { note?: unknown }).note;
        return typeof note === 'string' ? cleanHtml(note) : '';
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join('\n\n') : undefined;
  }
  return undefined;
}

export function initAutoUpdater(getWindow: () => BrowserWindow | null): void {
  if (initialized) return;
  initialized = true;

  const currentVersion = app.getVersion();
  const appUpdatePath = join(process.resourcesPath, 'app-update.yml');
  const hasAppUpdateFile =
    app.isPackaged &&
    !process.env['ELECTRON_RENDERER_URL'] &&
    existsSync(appUpdatePath);
  const hasPublishConfig =
    hasAppUpdateFile && /provider\s*:/i.test(readFileSync(appUpdatePath, 'utf8'));
  const updaterReady = hasAppUpdateFile && hasPublishConfig;

  let status: AppUpdateStatus = {
    state: updaterReady ? 'idle' : 'dev',
    currentVersion,
  };

  const broadcast = (next: AppUpdateStatus): void => {
    status = next;
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.UPDATER_STATUS, status);
    }
  };

  ipcMain.handle(IPC_CHANNELS.UPDATER_GET_STATE, () => status);

  ipcMain.handle(IPC_CHANNELS.UPDATER_CHECK, async () => {
    if (!hasAppUpdateFile) {
      const devStatus: AppUpdateStatus = {
        state: 'dev',
        currentVersion,
        message: 'Auto-update is only active in packaged builds.',
      };
      broadcast(devStatus);
      return devStatus;
    }

    if (!hasPublishConfig) {
      const unconfiguredStatus: AppUpdateStatus = {
        state: 'error',
        currentVersion,
        message: 'GitHub repository (publish owner/repo) was not configured when this installer was built.',
      };
      broadcast(unconfiguredStatus);
      return unconfiguredStatus;
    }

    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      broadcast({
        state: 'error',
        currentVersion,
        message: err instanceof Error ? err.message : String(err),
      });
    }
    return status;
  });

  ipcMain.handle(IPC_CHANNELS.UPDATER_DOWNLOAD, async () => {
    if (updaterReady && status.state === 'available') {
      try {
        await autoUpdater.downloadUpdate();
      } catch (err) {
        broadcast({
          state: 'error',
          currentVersion,
          availableVersion: status.availableVersion,
          releaseName: status.releaseName,
          releaseNotes: status.releaseNotes,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  });

  ipcMain.handle(IPC_CHANNELS.UPDATER_INSTALL, () => {
    if (updaterReady && status.state === 'downloaded') {
      autoUpdater.quitAndInstall();
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.UPDATER_SET_CONFIG,
    (_event, cfg?: { channel?: UpdateChannel; autoDownload?: boolean }) => {
      const isBeta = cfg?.channel === 'beta';
      autoUpdater.allowPrerelease = isBeta;
      autoUpdater.channel = isBeta ? 'beta' : 'latest';
      autoUpdater.autoDownload = Boolean(cfg?.autoDownload);
    }
  );

  if (!updaterReady) {
    return;
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;

  autoUpdater.on('checking-for-update', () => {
    broadcast({ state: 'checking', currentVersion });
  });

  autoUpdater.on('update-available', (info) => {
    broadcast({
      state: 'available',
      currentVersion,
      availableVersion: info.version,
      releaseName: typeof info.releaseName === 'string' ? info.releaseName : undefined,
      releaseNotes: normalizeReleaseNotes(info.releaseNotes),
    });
  });

  autoUpdater.on('update-not-available', () => {
    broadcast({ state: 'not-available', currentVersion });
  });

  autoUpdater.on('download-progress', (progress) => {
    broadcast({
      state: 'downloading',
      currentVersion,
      availableVersion: status.availableVersion,
      releaseName: status.releaseName,
      releaseNotes: status.releaseNotes,
      progressPercent: Math.round(progress.percent),
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    broadcast({
      state: 'downloaded',
      currentVersion,
      availableVersion: info.version,
      releaseName:
        typeof info.releaseName === 'string' ? info.releaseName : status.releaseName,
      releaseNotes: normalizeReleaseNotes(info.releaseNotes) ?? status.releaseNotes,
      progressPercent: 100,
    });
  });

  autoUpdater.on('error', (err) => {
    broadcast({
      state: 'error',
      currentVersion,
      message: err instanceof Error ? err.message : String(err),
    });
  });

  setTimeout(() => {
    void autoUpdater.checkForUpdates().catch(() => undefined);
  }, 5000);
}
