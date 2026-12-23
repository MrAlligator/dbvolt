export type DbDialect =
  | 'mssql'
  | 'postgres'
  | 'mysql'
  | 'sqlite'
  | 'oracle'
  | 'mongodb'
  | 'duckdb'
  | 'odbc'
  | 'clickhouse';

export type UiTheme = 'midnight' | 'ocean' | 'daylight' | 'nord' | 'monokai' | 'warm-paper';

export type UiLanguage = 'en' | 'id';

export type UiFontScale = 'compact' | 'default' | 'large' | 'xlarge';

export type EditorFontFamily = 'cascadia' | 'jetbrains' | 'fira' | 'system';

export type EditorTabSize = 2 | 4;

export type GridNullDisplay = 'null' | 'NULL_UPPER' | 'dash';

export type GridRowDensity = 'compact' | 'standard' | 'comfortable';

export type UpdateChannel = 'stable' | 'beta';

export type GridDateFormat = 'raw' | 'iso' | 'local';

export type QueryTimeoutOption = 0 | 15000 | 30000 | 60000 | 120000;

export type MssqlAuthType = 'sql' | 'windows' | 'ntlm';

export type ConnectionEnvironment = 'local' | 'dev' | 'staging' | 'production';

export type RowLimitOption = number | null;

export type ScriptKind = 'SELECT_TOP_1000' | 'CREATE' | 'INSERT' | 'SELECT';

export interface ConnectionProfile {
  id: string;
  name: string;
  dialect: DbDialect;
  host?: string;
  port?: number;
  database: string;
  username?: string;
  domain?: string;
  authType?: MssqlAuthType;
  ssl?: boolean;
  sslCaCert?: string;
  sslRejectUnauthorized?: boolean;
  sshEnabled?: boolean;
  sshHost?: string;
  sshPort?: number;
  sshUsername?: string;
  sshKeyPath?: string;
  sqlitePath?: string;
  readOnly?: boolean;
  hasPassword: boolean;
  color?: string;
  groupName?: string;
  environment?: ConnectionEnvironment;
  updatedAt: string;
}

export interface ConnectionInput extends Omit<ConnectionProfile, 'id' | 'hasPassword' | 'updatedAt'> {
  id?: string;
  password?: string;
  keepExistingPassword?: boolean;
  copyPasswordFromId?: string;
}

export interface ForeignKeyRef {
  constraintName: string;
  referencedSchema: string;
  referencedTable: string;
  referencedColumn: string;
}

export interface ColumnMeta {
  name: string;
  dataType: string;
  nullable?: boolean;
  isPrimaryKey?: boolean;
  defaultValue?: string | null;
  defaultConstraintName?: string;
  isAutoIncrement?: boolean;
  isComputed?: boolean;
  comment?: string;
  foreignKey?: ForeignKeyRef;
}

export interface ObjectDataFetchRequest {
  connectionId: string;
  database: string;
  schema: string;
  table: string;
  page: number;
  pageSize: number;
  whereClause?: string;
  orderByClause?: string;
  /** Use 'hex' when rows will be written elsewhere (dump, transfer) so binary data stays complete. */
  binaryMode?: 'preview' | 'hex';
}

export interface ObjectDataFetchResult {
  sql: string;
  columns: ColumnMeta[];
  rows: CellValue[][];
  elapsedMs: number;
}

export interface ObjectRowCountRequest {
  connectionId: string;
  database: string;
  schema: string;
  table: string;
  whereClause?: string;
}

export interface ApplyMutationsRequest {
  connectionId: string;
  database: string;
  statements: string[];
  transactional?: boolean;
}

export interface ApplyMutationsResult {
  affectedRows: number;
  elapsedMs: number;
}

export type CellValue = string | number | boolean | null;

export interface BatchResultSet {
  index: number;
  columns: ColumnMeta[];
  rows: CellValue[][];
  truncated: boolean;
  elapsedMs: number;
  executedSql?: string;
  sourceTable?: {
    schema: string;
    table: string;
  };
}

export interface QueryMessage {
  level: 'info' | 'notice' | 'warning' | 'error';
  text: string;
  line?: number;
  batchIndex?: number;
  timestamp: string;
}

export interface QueryExecutionRequest {
  tabId: string;
  connectionId: string;
  database?: string;
  sql: string;
  selectionStartLine?: number;
  rowLimit: RowLimitOption;
  queryTimeoutMs?: number;
}

export interface QueryExecutionResult {
  resultSets: BatchResultSet[];
  messages: QueryMessage[];
  totalAffectedRows: number;
  totalElapsedMs: number;
  hasOpenTransaction: boolean;
  activeDatabase?: string;
  cancelled?: boolean;
}

export interface SchemaObjectSummary {
  schema: string;
  name: string;
  kind: 'table' | 'view' | 'procedure' | 'function';
}

export interface SchemaBundleObject extends SchemaObjectSummary {
  columns: ColumnMeta[];
}

export interface DatabaseSchemaBundle {
  database: string;
  defaultSchema: string;
  objects: SchemaBundleObject[];
}

export interface OpenTabDraft {
  id: string;
  title: string;
  connectionId: string | null;
  database: string | null;
  sql: string;
  filePath: string | null;
  savedQueryId?: string | null;
  isDirty: boolean;
  orderIndex: number;
}

export interface SavedQueryItem {
  id: string;
  title: string;
  collection?: string;
  sql: string;
  connectionId: string | null;
  database: string | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SavedQueryInput {
  id?: string;
  title: string;
  collection?: string;
  sql: string;
  connectionId: string | null;
  database: string | null;
  pinned?: boolean;
}

export interface QueryHistoryInput {
  sql: string;
  connectionId: string | null;
  connectionName: string | null;
  database: string | null;
  dialect: DbDialect | null;
  durationMs: number;
  rowCount: number;
  status: 'ok' | 'error';
  errorMessage?: string | null;
}

export interface QueryHistoryItem extends QueryHistoryInput {
  id: string;
  executedAt: string;
}

export interface DbVoltApi {
  connections: {
    list(): Promise<ConnectionProfile[]>;
    save(input: ConnectionInput): Promise<ConnectionProfile>;
    delete(id: string): Promise<void>;
    disconnect?(id: string): Promise<void>;
    test(input: ConnectionInput): Promise<{ ok: true; serverVersion: string }>;
    pickSqliteFile(): Promise<string | null>;
    scanLocal?(): Promise<LocalDbaImportSource[]>;
    pickImportFile?(): Promise<{ filePath: string; content: string } | null>;
  };
  explorer: {
    listDatabases(connectionId: string): Promise<string[]>;
    listSchemas(connectionId: string, database: string): Promise<string[]>;
    listObjects(connectionId: string, database: string, schema: string): Promise<SchemaObjectSummary[]>;
    listColumns(connectionId: string, database: string, schema: string, table: string): Promise<ColumnMeta[]>;
    getSchemaBundle?(connectionId: string, database: string): Promise<DatabaseSchemaBundle>;
    scriptObject(args: {
      connectionId: string;
      database: string;
      schema: string;
      name: string;
      kind: SchemaObjectSummary['kind'];
      scriptKind: ScriptKind;
    }): Promise<string>;
    peekForeignKeyRow(args: {
      connectionId: string;
      database: string;
      schema: string;
      table: string;
      column: string;
      value: CellValue;
    }): Promise<BatchResultSet>;
    fetchObjectData?(req: ObjectDataFetchRequest): Promise<ObjectDataFetchResult>;
    countObjectRows?(req: ObjectRowCountRequest): Promise<number>;
    applyMutations?(req: ApplyMutationsRequest): Promise<ApplyMutationsResult>;
  };
  query: {
    execute(req: QueryExecutionRequest): Promise<QueryExecutionResult>;
    explain?(req: { connectionId: string; database?: string; sql: string }): Promise<import('./explain-plan').ExplainPlanResult>;
    cancel(tabId: string): Promise<void>;
    closeTabSession(tabId: string): Promise<void>;
  };
  tabs: {
    listDrafts(): Promise<OpenTabDraft[]>;
    saveDrafts(tabs: OpenTabDraft[]): Promise<void>;
  };
  savedQueries?: {
    list(): Promise<SavedQueryItem[]>;
    save(input: SavedQueryInput): Promise<SavedQueryItem>;
    delete(id: string): Promise<void>;
  };
  history?: {
    list(limit?: number): Promise<QueryHistoryItem[]>;
    add(input: QueryHistoryInput): Promise<QueryHistoryItem>;
    clear(): Promise<void>;
  };
  ai?: {
    getConfig(): Promise<import('./ai-assistant').AiSettingsConfig>;
    saveConfig(input: import('./ai-assistant').AiSettingsInput): Promise<import('./ai-assistant').AiSettingsConfig>;
    ask(req: import('./ai-assistant').AiAskRequest): Promise<import('./ai-assistant').AiAskResponse>;
    listModels?(req?: import('./ai-assistant').AiListModelsRequest): Promise<import('./ai-assistant').AiModelOption[]>;
  };
  files: {
    openSql(): Promise<{ filePath: string; content: string } | null>;
    saveSql(args: { filePath?: string | null; content: string }): Promise<string | null>;
  };
  windowControls?: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<boolean>;
    isMaximized(): Promise<boolean>;
    close(): Promise<void>;
    restart?(): Promise<void>;
    /** Blocks until answered. Older preload builds do not have it. */
    confirm?(message: string, cancelLabel: string): boolean;
  };
  updater?: {
    getState(): Promise<AppUpdateStatus>;
    check(): Promise<AppUpdateStatus>;
    download?(): Promise<void>;
    install(): Promise<void>;
    setConfig?(cfg: { channel: UpdateChannel; autoDownload: boolean }): Promise<void>;
    onStatus(cb: (status: AppUpdateStatus) => void): () => void;
  };
  runtimeInfo?: {
    electron: string;
    node: string;
    chrome: string;
    platform: string;
    arch: string;
  };
  backup?: {
    pickOutput(args: {
      defaultName: string;
      extension: string;
    }): Promise<string | null>;
    runNative(req: NativeBackupRequest): Promise<NativeBackupResult>;
    onLog(cb: (line: string) => void): () => void;
  };
}

export interface LocalDbaImportSource {
  sourceLabel: string;
  filePath: string;
  connections: import('./connection-import').ImportedConnectionDraft[];
}

export interface NativeBackupRequest {
  connectionId: string;
  database: string;
  outputPath: string;
  format?: 'plain' | 'custom';
  compression?: boolean;
  customCliPath?: string;
}

export interface NativeBackupResult {
  ok: boolean;
  outputPath: string;
  elapsedMs: number;
  commandPreview: string;
  message: string;
}

export type AppUpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'dev';

export interface AppUpdateStatus {
  state: AppUpdateState;
  currentVersion: string;
  availableVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  progressPercent?: number;
  message?: string;
}
