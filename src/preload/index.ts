import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc-channels';
import type { AppUpdateStatus, DbVoltApi } from '../shared/types';

const api: DbVoltApi = {
  connections: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.CONNECTIONS_LIST),
    save: (input) => ipcRenderer.invoke(IPC_CHANNELS.CONNECTIONS_SAVE, input),
    delete: (id) => ipcRenderer.invoke(IPC_CHANNELS.CONNECTIONS_DELETE, id),
    disconnect: (id) => ipcRenderer.invoke(IPC_CHANNELS.CONNECTIONS_DISCONNECT, id),
    test: (input) => ipcRenderer.invoke(IPC_CHANNELS.CONNECTIONS_TEST, input),
    pickSqliteFile: () => ipcRenderer.invoke(IPC_CHANNELS.CONNECTIONS_PICK_SQLITE),
    scanLocal: () => ipcRenderer.invoke(IPC_CHANNELS.CONNECTIONS_SCAN_LOCAL),
    pickImportFile: () => ipcRenderer.invoke(IPC_CHANNELS.CONNECTIONS_PICK_IMPORT_FILE),
  },
  explorer: {
    listDatabases: (connectionId) =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_LIST_DATABASES, connectionId),
    listSchemas: (connectionId, database) =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_LIST_SCHEMAS, connectionId, database),
    listObjects: (connectionId, database, schema) =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_LIST_OBJECTS, connectionId, database, schema),
    listColumns: (connectionId, database, schema, table) =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_LIST_COLUMNS, connectionId, database, schema, table),
    getSchemaBundle: (connectionId, database) =>
      ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_GET_SCHEMA_BUNDLE, connectionId, database),
    scriptObject: (args) => ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_SCRIPT_OBJECT, args),
    peekForeignKeyRow: (args) => ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_PEEK_FK_ROW, args),
    fetchObjectData: (req) => ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_FETCH_OBJECT_DATA, req),
    countObjectRows: (req) => ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_COUNT_OBJECT_ROWS, req),
    applyMutations: (req) => ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_APPLY_MUTATIONS, req),
  },
  query: {
    execute: (req) => ipcRenderer.invoke(IPC_CHANNELS.QUERY_EXECUTE, req),
    explain: (req) => ipcRenderer.invoke(IPC_CHANNELS.QUERY_EXPLAIN, req),
    cancel: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.QUERY_CANCEL, tabId),
    closeTabSession: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.QUERY_CLOSE_TAB_SESSION, tabId),
  },
  tabs: {
    listDrafts: () => ipcRenderer.invoke(IPC_CHANNELS.TABS_LIST_DRAFTS),
    saveDrafts: (tabs) => ipcRenderer.invoke(IPC_CHANNELS.TABS_SAVE_DRAFTS, tabs),
  },
  savedQueries: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.SAVED_QUERIES_LIST),
    save: (input) => ipcRenderer.invoke(IPC_CHANNELS.SAVED_QUERIES_SAVE, input),
    delete: (id) => ipcRenderer.invoke(IPC_CHANNELS.SAVED_QUERIES_DELETE, id),
  },
  history: {
    list: (limit) => ipcRenderer.invoke(IPC_CHANNELS.QUERY_HISTORY_LIST, limit),
    add: (input) => ipcRenderer.invoke(IPC_CHANNELS.QUERY_HISTORY_ADD, input),
    clear: () => ipcRenderer.invoke(IPC_CHANNELS.QUERY_HISTORY_CLEAR),
  },
  ai: {
    getConfig: () => ipcRenderer.invoke(IPC_CHANNELS.AI_GET_CONFIG),
    saveConfig: (input) => ipcRenderer.invoke(IPC_CHANNELS.AI_SAVE_CONFIG, input),
    ask: (req) => ipcRenderer.invoke(IPC_CHANNELS.AI_ASK, req),
    listModels: (req) => ipcRenderer.invoke(IPC_CHANNELS.AI_LIST_MODELS, req),
  },
  files: {
    openSql: () => ipcRenderer.invoke(IPC_CHANNELS.FILES_OPEN_SQL),
    saveSql: (args) => ipcRenderer.invoke(IPC_CHANNELS.FILES_SAVE_SQL, args),
  },
  windowControls: {
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE),
    isMaximized: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_IS_MAXIMIZED),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    restart: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_RESTART),
    confirm: (message, cancelLabel) =>
      ipcRenderer.sendSync(IPC_CHANNELS.WINDOW_CONFIRM, message, cancelLabel) === true,
  },
  updater: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_GET_STATE),
    check: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_CHECK),
    download: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_DOWNLOAD),
    install: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_INSTALL),
    setConfig: (cfg) => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_SET_CONFIG, cfg),
    onStatus: (cb) => {
      const listener = (_event: Electron.IpcRendererEvent, next: AppUpdateStatus): void => {
        cb(next);
      };
      ipcRenderer.on(IPC_CHANNELS.UPDATER_STATUS, listener);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.UPDATER_STATUS, listener);
      };
    },
  },
  runtimeInfo: {
    electron: process.versions.electron ?? '-',
    node: process.versions.node ?? '-',
    chrome: process.versions.chrome ?? '-',
    platform: process.platform,
    arch: process.arch,
  },
  backup: {
    pickOutput: (args) => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_PICK_OUTPUT, args),
    runNative: (req) => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_RUN_NATIVE, req),
    onLog: (cb) => {
      const listener = (_event: Electron.IpcRendererEvent, line: string): void => {
        cb(line);
      };
      ipcRenderer.on(IPC_CHANNELS.BACKUP_LOG, listener);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.BACKUP_LOG, listener);
      };
    },
  },
};

contextBridge.exposeInMainWorld('dbvolt', api);
