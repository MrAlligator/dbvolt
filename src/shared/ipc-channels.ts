export const IPC_CHANNELS = {
  CONNECTIONS_LIST: 'connections:list',
  CONNECTIONS_SAVE: 'connections:save',
  CONNECTIONS_DELETE: 'connections:delete',
  CONNECTIONS_DISCONNECT: 'connections:disconnect',
  CONNECTIONS_TEST: 'connections:test',
  CONNECTIONS_PICK_SQLITE: 'connections:pickSqlite',
  CONNECTIONS_SCAN_LOCAL: 'connections:scanLocal',
  CONNECTIONS_PICK_IMPORT_FILE: 'connections:pickImportFile',

  EXPLORER_LIST_DATABASES: 'explorer:listDatabases',
  EXPLORER_LIST_SCHEMAS: 'explorer:listSchemas',
  EXPLORER_LIST_OBJECTS: 'explorer:listObjects',
  EXPLORER_LIST_COLUMNS: 'explorer:listColumns',
  EXPLORER_GET_SCHEMA_BUNDLE: 'explorer:getSchemaBundle',
  EXPLORER_SCRIPT_OBJECT: 'explorer:scriptObject',
  EXPLORER_PEEK_FK_ROW: 'explorer:peekForeignKeyRow',
  EXPLORER_FETCH_OBJECT_DATA: 'explorer:fetchObjectData',
  EXPLORER_COUNT_OBJECT_ROWS: 'explorer:countObjectRows',
  EXPLORER_APPLY_MUTATIONS: 'explorer:applyMutations',

  QUERY_EXECUTE: 'query:execute',
  QUERY_EXPLAIN: 'query:explain',
  QUERY_CANCEL: 'query:cancel',
  QUERY_CLOSE_TAB_SESSION: 'query:closeTabSession',

  TABS_LIST_DRAFTS: 'tabs:listDrafts',
  TABS_SAVE_DRAFTS: 'tabs:saveDrafts',

  SAVED_QUERIES_LIST: 'savedQueries:list',
  SAVED_QUERIES_SAVE: 'savedQueries:save',
  SAVED_QUERIES_DELETE: 'savedQueries:delete',

  QUERY_HISTORY_LIST: 'queryHistory:list',
  QUERY_HISTORY_ADD: 'queryHistory:add',
  QUERY_HISTORY_CLEAR: 'queryHistory:clear',

  FILES_OPEN_SQL: 'files:openSql',
  FILES_SAVE_SQL: 'files:saveSql',

  AI_GET_CONFIG: 'ai:getConfig',
  AI_SAVE_CONFIG: 'ai:saveConfig',
  AI_ASK: 'ai:ask',
  AI_LIST_MODELS: 'ai:listModels',

  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_TOGGLE_MAXIMIZE: 'window:toggleMaximize',
  WINDOW_IS_MAXIMIZED: 'window:isMaximized',
  WINDOW_CLOSE: 'window:close',
  WINDOW_RESTART: 'window:restart',
  WINDOW_CONFIRM: 'window:confirm',

  UPDATER_CHECK: 'updater:check',
  UPDATER_DOWNLOAD: 'updater:download',
  UPDATER_INSTALL: 'updater:install',
  UPDATER_GET_STATE: 'updater:getState',
  UPDATER_SET_CONFIG: 'updater:setConfig',
  UPDATER_STATUS: 'updater:status',

  BACKUP_PICK_OUTPUT: 'backup:pickOutput',
  BACKUP_RUN_NATIVE: 'backup:runNative',
  BACKUP_LOG: 'backup:log',
} as const;
