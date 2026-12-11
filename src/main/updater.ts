import { app, ipcMain, type BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import { IPC_CHANNELS } from '../shared/ipc-channels';
import type { AppUpdateStatus } from '../shared/types';

let initialized = false;

export function initAutoUpdater(getWindow: () => BrowserWindow | null): void {
  if (initialized) return;
  initialized = true;

  const currentVersion = app.getVersion();
  let status: AppUpdateStatus = {
    state: app.isPackaged ? 'idle' : 'dev',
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
    if (!app.isPackaged) {
      const devStatus: AppUpdateStatus = {
        state: 'dev',
        currentVersion,
        message: 'Auto-update is only active in packaged builds.',
      };
      broadcast(devStatus);
      return devStatus;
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

  ipcMain.handle(IPC_CHANNELS.UPDATER_INSTALL, () => {
    if (app.isPackaged && status.state === 'downloaded') {
      autoUpdater.quitAndInstall();
    }
  });

  if (!app.isPackaged) {
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    broadcast({ state: 'checking', currentVersion });
  });

  autoUpdater.on('update-available', (info) => {
    broadcast({
      state: 'available',
      currentVersion,
      availableVersion: info.version,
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
      progressPercent: Math.round(progress.percent),
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    broadcast({
      state: 'downloaded',
      currentVersion,
      availableVersion: info.version,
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
