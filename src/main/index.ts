import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, nativeImage, session, shell } from 'electron';
import {
  APP_DISPLAY_NAME,
  applyAppIdentity,
  resolveWindowIconPath,
} from './branding';
import { SessionManager } from './db/session-manager';
import { IPC_CHANNELS } from '../shared/ipc-channels';
import { registerIpcHandlers } from './ipc';
import { createElectronCredentialVault } from './security/credential-vault';
import { ConfigStore } from './store/config-store';
import { initAutoUpdater } from './updater';

let mainWindow: BrowserWindow | null = null;
let store: ConfigStore | null = null;
let sessions: SessionManager | null = null;
let allowForceClose = false;

applyAppIdentity(app);

function createMainWindow(): BrowserWindow {
  const iconPath = resolveWindowIconPath({
    baseDir: __dirname,
    resourcesPath: process.resourcesPath,
  });
  const parsedIcon = iconPath ? nativeImage.createFromPath(iconPath) : null;
  const windowIcon = parsedIcon && !parsedIcon.isEmpty() ? parsedIcon : iconPath;

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 640,
    minHeight: 450,
    title: APP_DISPLAY_NAME,
    icon: windowIcon,
    frame: false,
    backgroundColor: '#16171d',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (parsedIcon && !parsedIcon.isEmpty()) {
    win.setIcon(parsedIcon);
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        void shell.openExternal(url);
      }
    } catch {
      // Ignore malformed external URL
    }
    return { action: 'deny' };
  });

  const allowedFileHref = pathToFileURL(join(__dirname, '../renderer/index.html')).href.toLowerCase();
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL'];
    if (devUrl) {
      try {
        if (new URL(url).origin === new URL(devUrl).origin) {
          return;
        }
      } catch {
        // Fall through to block invalid URL
      }
    }
    if (url.toLowerCase().split('#')[0].split('?')[0] === allowedFileHref) {
      return;
    }
    event.preventDefault();
  });

  win.on('close', (event) => {
    if (allowForceClose || !sessions) {
      return;
    }
    const openTxTabs = sessions.getOpenTransactionTabIds();
    if (openTxTabs.length === 0) {
      return;
    }

    event.preventDefault();
    void (async () => {
      const choice = await dialog.showMessageBox(win, {
        type: 'warning',
        buttons: ['Rollback & Exit', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        title: 'Uncommitted Database Transaction',
        message: `${openTxTabs.length} query tab(s) still have an uncommitted transaction.`,
        detail:
          'Closing DBVolt will automatically ROLLBACK those open transactions so database locks are released.',
      });
      if (choice.response === 0) {
        allowForceClose = true;
        await sessions?.disposeAll();
        win.close();
      }
    })();
  });

  const devRendererUrl = process.env['ELECTRON_RENDERER_URL'];
  if (devRendererUrl) {
    void win.loadURL(devRendererUrl);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'));
  }

  return win;
}

void app.whenReady().then(() => {
  const configPath = join(app.getPath('userData'), 'config.sqlite');
  store = new ConfigStore(configPath, createElectronCredentialVault());
  sessions = new SessionManager(store);

  registerIpcHandlers(ipcMain, {
    store,
    sessions,
    async pickSqliteFile(): Promise<string | null> {
      const parent = mainWindow ?? BrowserWindow.getFocusedWindow();
      const res = parent
        ? await dialog.showOpenDialog(parent, {
            title: 'Select SQLite Database File',
            properties: ['openFile'],
            filters: [
              { name: 'SQLite Database', extensions: ['sqlite', 'sqlite3', 'db', 'db3'] },
              { name: 'All Files', extensions: ['*'] },
            ],
          })
        : await dialog.showOpenDialog({
            title: 'Select SQLite Database File',
            properties: ['openFile'],
          });
      if (res.canceled || res.filePaths.length === 0) {
        return null;
      }
      return res.filePaths[0];
    },
    async pickImportConnectionsFile(): Promise<{ filePath: string; content: string } | null> {
      const parent = mainWindow ?? BrowserWindow.getFocusedWindow();
      const opts: Electron.OpenDialogOptions = {
        title: 'Import Connections (DBeaver / DBX / Navicat / URL)',
        properties: ['openFile'],
        filters: [
          {
            name: 'Connection Configs',
            extensions: ['json', 'ncx', 'txt', 'env'],
          },
          { name: 'All Files', extensions: ['*'] },
        ],
      };
      const res = parent
        ? await dialog.showOpenDialog(parent, opts)
        : await dialog.showOpenDialog(opts);
      if (res.canceled || res.filePaths.length === 0) {
        return null;
      }
      const filePath = res.filePaths[0];
      const content = await readFile(filePath, 'utf8');
      return { filePath, content };
    },
    async openSqlFile(): Promise<{ filePath: string; content: string } | null> {
      const parent = mainWindow ?? BrowserWindow.getFocusedWindow();
      const opts: Electron.OpenDialogOptions = {
        title: 'Open SQL Script',
        properties: ['openFile'],
        filters: [
          { name: 'SQL Scripts', extensions: ['sql'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      };
      const res = parent
        ? await dialog.showOpenDialog(parent, opts)
        : await dialog.showOpenDialog(opts);
      if (res.canceled || res.filePaths.length === 0) {
        return null;
      }
      const filePath = res.filePaths[0];
      const content = await readFile(filePath, 'utf8');
      return { filePath, content };
    },
    async saveSqlFile(args: { filePath?: string | null; content: string }): Promise<string | null> {
      let targetPath = args.filePath ?? null;
      if (!targetPath) {
        const parent = mainWindow ?? BrowserWindow.getFocusedWindow();
        const opts: Electron.SaveDialogOptions = {
          title: 'Save SQL Script',
          defaultPath: 'query.sql',
          filters: [
            { name: 'SQL Scripts', extensions: ['sql'] },
            { name: 'All Files', extensions: ['*'] },
          ],
        };
        const res = parent
          ? await dialog.showSaveDialog(parent, opts)
          : await dialog.showSaveDialog(opts);
        if (res.canceled || !res.filePath) {
          return null;
        }
        targetPath = res.filePath;
      }
      await writeFile(targetPath, args.content, 'utf8');
      return targetPath;
    },
    async pickBackupOutputFile(args: {
      defaultName: string;
      extension: string;
    }): Promise<string | null> {
      const parent = mainWindow ?? BrowserWindow.getFocusedWindow();
      const ext = args.extension.replace(/^\./, '') || 'sql';
      const opts: Electron.SaveDialogOptions = {
        title: 'Select Backup Output File',
        defaultPath: `${args.defaultName}.${ext}`,
        filters: [
          { name: `Backup (*.${ext})`, extensions: [ext] },
          { name: 'All Files', extensions: ['*'] },
        ],
      };
      const res = parent
        ? await dialog.showSaveDialog(parent, opts)
        : await dialog.showSaveDialog(opts);
      if (res.canceled || !res.filePath) {
        return null;
      }
      return res.filePath;
    },
    windowControls: {
      minimize() {
        mainWindow?.minimize();
      },
      toggleMaximize() {
        if (!mainWindow) return false;
        if (mainWindow.isMaximized()) {
          mainWindow.unmaximize();
          return false;
        }
        mainWindow.maximize();
        return true;
      },
      isMaximized() {
        return mainWindow?.isMaximized() ?? false;
      },
      close() {
        mainWindow?.close();
      },
      async restart() {
        allowForceClose = true;
        try {
          await sessions?.disposeAll();
        } finally {
          session.defaultSession.flushStorageData();
          store?.close();
        }
        app.relaunch();
        app.exit(0);
      },
    },
  });

  // The renderer waits for returnValue, while queries in this process keep running
  ipcMain.on(IPC_CHANNELS.WINDOW_CONFIRM, (event, message: unknown, cancelLabel: unknown) => {
    const options: Electron.MessageBoxOptions = {
      type: 'question',
      title: APP_DISPLAY_NAME,
      message: String(message),
      buttons: ['OK', String(cancelLabel || 'Cancel')],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    };
    const parent = BrowserWindow.fromWebContents(event.sender);
    void (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options)).then(
      (res) => {
        event.returnValue = res.response === 0;
      },
      () => {
        event.returnValue = false;
      }
    );
  });

  mainWindow = createMainWindow();
  initAutoUpdater(() => mainWindow);
});

app.on('window-all-closed', () => {
  void (async () => {
    try {
      await sessions?.disposeAll();
    } finally {
      session.defaultSession.flushStorageData();
      store?.close();
      app.quit();
    }
  })();
});
