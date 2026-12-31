import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type {
  LinkedObjectSummary,
  LinkedServerInfo,
} from '../../../shared/linked-servers';
import {
  fetchLinkedCatalogs,
  fetchLinkedObjects,
  fetchLinkedServers,
} from '../utils/linked-servers-client';
import type { DiagnosticKind } from '../../../shared/db-diagnostics';
import {
  normalizeExplainResult,
  type ExplainPlanResult,
} from '../../../shared/explain-plan';
import {
  DEFAULT_QUERY_ROW_LIMIT,
  normalizeRowLimit,
} from '../../../shared/row-limit';
import type {
  MultiDbTargetOutcome,
  MultiDbTargetSpec,
} from '../../../shared/result-diff';
import { formatSql, type SqlFormatStyle } from '../../../shared/sql-formatter';
import {
  extractSqlStatementsWithRanges,
  findStatementAtOffset,
} from '../../../shared/sql-statements';
import {
  detectDangerousSqlStatements,
  type DangerousSqlFinding,
} from '../../../shared/sql-safety';
import {
  DEFAULT_UI_PREFERENCES,
  UI_FONT_SCALES,
  UI_THEMES,
  getEditorFontStack,
  normalizeEditorBgColor,
  normalizeEditorBgImage,
  normalizeEditorBgImageOpacity,
  normalizeUiPreferences,
  type UiPreferencesPayload,
} from '../../../shared/ui-preferences';
import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  ConnectionEnvironment,
  ConnectionInput,
  ConnectionProfile,
  DatabaseSchemaBundle,
  DbVoltApi,
  EditorFontFamily,
  EditorTabSize,
  ForeignKeyRef,
  GridDateFormat,
  GridNullDisplay,
  GridRowDensity,
  OpenTabDraft,
  QueryExecutionResult,
  QueryHistoryInput,
  QueryHistoryItem,
  QueryTimeoutOption,
  RowLimitOption,
  SavedQueryItem,
  SchemaObjectSummary,
  ScriptKind,
  UiFontScale,
  UiLanguage,
  UiTheme,
  UpdateChannel,
} from '../../../shared/types';
import {
  deleteVaultQueryWithFallback,
  inferSmartQueryTitle,
  listVaultQueriesWithFallback,
  saveVaultQueryWithFallback,
} from '../utils/saved-queries-client';
import { getTranslations } from '../i18n/translations';
import { confirmDialog } from '../utils/confirm-dialog';
import { invalidateObjectViewCache } from '../utils/object-view-cache';
import {
  buildResultGridCacheKey,
  clearResultGridStatesForPrefix,
  countStagedMutationsInState,
  getResultGridState,
  hasDirtyResultGridForTab,
} from '../utils/result-grid-state-cache';

const SYSTEM_DATABASES_BY_DIALECT: Record<
  ConnectionProfile['dialect'],
  ReadonlySet<string>
> = {
  mssql: new Set(['master', 'tempdb', 'model', 'msdb']),
  postgres: new Set(['template0', 'template1']),
  mysql: new Set(['information_schema', 'mysql', 'performance_schema', 'sys']),
  sqlite: new Set(),
  oracle: new Set(['SYS', 'SYSTEM', 'OUTLN', 'DBSNMP', 'XDB', 'CTXSYS']),
  mongodb: new Set(['admin', 'local', 'config']),
  duckdb: new Set(['system', 'temp']),
  odbc: new Set(),
  clickhouse: new Set(['system', 'INFORMATION_SCHEMA', 'information_schema']),
};

export function pickPreferredDatabaseForConnection(
  dialect: ConnectionProfile['dialect'] | undefined,
  configuredDb: string | null | undefined,
  availableDbs?: string[]
): string | null {
  if (!dialect) {
    return configuredDb?.trim() || null;
  }
  if (dialect === 'sqlite') {
    return 'main';
  }
  const trimmed = configuredDb?.trim() || '';
  if (trimmed) {
    if (availableDbs && availableDbs.length > 0) {
      const exact = availableDbs.find((d) => d.toLowerCase() === trimmed.toLowerCase());
      if (exact) {
        return exact;
      }
    } else {
      return trimmed;
    }
  }
  if (availableDbs && availableDbs.length > 0) {
    const sysSet = SYSTEM_DATABASES_BY_DIALECT[dialect];
    const preferredUserDb = availableDbs.find((d) => !sysSet.has(d.toLowerCase()));
    return preferredUserDb ?? availableDbs[0];
  }
  return null;
}

export type SidebarMode = 'explorer' | 'vault' | 'history';

export type EditorGroupId = 'left' | 'right';

export type ObjectDetailSection = 'data' | 'structure' | 'ddl' | 'columns' | 'definition';

export interface ObjectTabTarget {
  connectionId: string;
  database: string;
  schema: string;
  name: string;
  objectKind: SchemaObjectSummary['kind'];
  activeSection: ObjectDetailSection;
}

export interface DiagnosticTabTarget {
  connectionId: string;
  database: string;
  kind: DiagnosticKind;
}

export interface QueryResultTabItem {
  id: string;
  seq: number;
  title: string;
  pinned: boolean;
  isRunning: boolean;
  runStartedAt?: number;
  activeSubView: 'results' | 'messages' | 'plan';
  result: QueryExecutionResult | null;
  explainPlan?: ExplainPlanResult | null;
  lastRunRequest?: {
    sql: string;
    selectionStartLine: number;
    title?: string;
    connectionId?: string | null;
    database?: string | null;
  };
  multiDbComparison?: {
    outcomes: MultiDbTargetOutcome[];
    sqlSnippet: string;
  };
}

export interface DiagramTabTarget {
  mode: 'table' | 'schema' | 'query';
  connectionId: string | null;
  database: string | null;
  schema?: string | null;
  table?: string | null;
  sql?: string;
}

export interface WorkspaceTab {
  id: string;
  groupId?: EditorGroupId;
  tabType?: 'query' | 'object' | 'diagnostic' | 'diagram';
  objectTarget?: ObjectTabTarget;
  diagnosticTarget?: DiagnosticTabTarget;
  diagramTarget?: DiagramTabTarget;
  title: string;
  connectionId: string | null;
  database: string | null;
  sql: string;
  filePath: string | null;
  savedQueryId?: string | null;
  isDirty: boolean;
  rowLimit: RowLimitOption;
  selection: { from: number; to: number } | null;
  cursorOffset?: number;
  isRunning: boolean;
  runStartedAt?: number;
  hasOpenTransaction: boolean;
  result: QueryExecutionResult | null;
  resultTabs?: QueryResultTabItem[];
  activeResultTabId?: string | null;
  nextResultSeq?: number;
  resultsHidden?: boolean;
  resultsLayoutMode?: 'stacked' | 'split';
  splitSecondaryResultTabId?: string | null;
  activeSubView: 'results' | 'messages' | 'plan';
  explainPlan?: ExplainPlanResult | null;
  jumpToLine: { line: number; nonce: number } | null;
}

let appExitConfirmed = false;
export function markAppExitConfirmed(): void {
  appExitConfirmed = true;
}
export function isAppExitConfirmed(): boolean {
  return appExitConfirmed;
}

export function hasUnsavedTabChanges(tab: WorkspaceTab): boolean {
  if (tab.tabType === 'object') {
    return Boolean(tab.isDirty);
  }
  if (!tab.tabType || tab.tabType === 'query') {
    if (hasDirtyResultGridForTab(tab.id)) {
      return true;
    }
    return Boolean(
      tab.isDirty &&
        (tab.sql.trim().length > 0 || Boolean(tab.filePath) || Boolean(tab.savedQueryId))
    );
  }
  return false;
}

export interface InspectedRowState {
  columns: ColumnMeta[];
  row: CellValue[];
  rowIndex: number;
  tableLabel?: string;
}

export interface ForeignKeyPeekState {
  connectionId: string;
  database: string;
  fk: ForeignKeyRef;
  value: CellValue;
  anchor: { x: number; y: number };
  loading: boolean;
  error: string | null;
  result: BatchResultSet | null;
}

export interface VisualQuerySource {
  tabId: string;
  from: number;
  sql: string;
}

export interface WorkspaceState {
  theme: UiTheme;
  language: UiLanguage;
  fontScale: UiFontScale;
  sqlFormatStyle: SqlFormatStyle;
  autoFormatSql: boolean;
  autoAliasTables: boolean;
  editorFontFamily: EditorFontFamily;
  editorTabSize: EditorTabSize;
  editorWordWrap: boolean;
  editorAutoCloseBrackets: boolean;
  defaultRowLimit: RowLimitOption;
  gridNullDisplay: GridNullDisplay;
  gridRowDensity: GridRowDensity;
  gridWordWrapDefault: boolean;
  confirmDangerousSql: boolean;
  updateChannel: UpdateChannel;
  autoDownloadUpdates: boolean;
  queryTimeoutMs: QueryTimeoutOption;
  restoreWorkspaceOnStartup: boolean;
  gridDateFormat: GridDateFormat;
  editorBgColor: string;
  editorBgImage: string;
  editorBgImageOpacity: number;
  sidebarCollapsed: boolean;
  sidebarMode: SidebarMode;
  aiSidebarOpen: boolean;
  aiAttachedContext: {
    sql?: string;
    label?: string;
    tableRefs?: string[];
    database?: string | null;
  } | null;
  settingsOpen: boolean;
  updateModalOpen: boolean;
  importConnectionsModalOpen: boolean;
  schemaSyncModal: {
    open: boolean;
    sourceConnId?: string;
    sourceDb?: string;
  };
  dataDictionaryModal: {
    open: boolean;
    connectionId?: string;
    database?: string;
  };
  visualQueryBuilderModal: {
    open: boolean;
    connectionId?: string;
    database?: string;
    /** Statement to load into the builder, and where it sits so it can be replaced */
    source?: VisualQuerySource;
  };
  dataTransferModal: {
    open: boolean;
    connectionId?: string;
    database?: string;
  };
  dataImportModal: {
    open: boolean;
    connectionId?: string;
    database?: string;
  };
  backupRestoreModal: {
    open: boolean;
    connectionId?: string;
    database?: string;
  };
  definitionSearchModal: {
    open: boolean;
    connectionId?: string;
    database?: string;
  };
  globalDataSearchModal: {
    open: boolean;
    connectionId?: string;
    database?: string;
  };
  dbAdvisorModal: {
    open: boolean;
    connectionId?: string;
    database?: string;
  };
  mockDataModal: {
    open: boolean;
    connectionId?: string;
    database?: string;
    tableKey?: string;
  };
  userPermissionsModal: {
    open: boolean;
    connectionId?: string;
    database?: string;
  };
  workspaceBundleModalOpen: boolean;
  commandPaletteOpen: boolean;
  initialized: boolean;
  connections: ConnectionProfile[];
  savedQueries: SavedQueryItem[];
  queryHistory: QueryHistoryItem[];
  lastVaultSaveFlash: number;
  vaultSaveModal: {
    open: boolean;
    tabId: string | null;
    editingItem: SavedQueryItem | null;
    suggestedTitle: string;
    initialCollection: string;
  };
  connectionModal: {
    open: boolean;
    editing: ConnectionProfile | null;
    presetGroup?: string;
  };

  databasesByConn: Record<string, string[]>;
  schemasByDb: Record<string, string[]>;
  objectsBySchema: Record<string, SchemaObjectSummary[]>;
  columnsByTable: Record<string, ColumnMeta[]>;
  schemaBundles: Record<string, DatabaseSchemaBundle>;
  schemaBundleLoading: Record<string, boolean>;
  linkedServersByConn: Record<string, LinkedServerInfo[]>;
  linkedCatalogsByKey: Record<string, string[]>;
  linkedObjectsByKey: Record<string, LinkedObjectSummary[]>;
  explorerLoading: Record<string, boolean>;
  explorerErrors: Record<string, string>;
  disconnectedConnectionIds: Record<string, boolean>;

  tabs: WorkspaceTab[];
  activeTabId: string | null;
  splitGroupOpen: boolean;
  activeGroupId: EditorGroupId;
  activeTabByGroup: Record<EditorGroupId, string | null>;
  groupSplitRatio: number;
  resultsMaximizedByGroup: Record<EditorGroupId, boolean>;
  pendingTxCloseTabId: string | null;
  pendingUnsavedCloseTabId: string | null;
  pendingCloseAfterVaultSaveTabId: string | null;
  pendingAppCloseConfirm: boolean;
  pendingTxTargetChange: {
    tabId: string;
    connectionId: string | null;
    database: string | null;
  } | null;
  pendingDangerousRun: {
    tabId: string;
    sql: string;
    selectionStartLine: number;
    findings: DangerousSqlFinding[];
    connectionName: string;
    database: string | null;
    environment?: ConnectionEnvironment;
    opts?: {
      mode?: 'smart' | 'all';
      explicitRange?: { from: number; to: number };
      cursorOffset?: number;
      inNewResultTab?: boolean;
      overrideSql?: string;
      overrideTitle?: string;
      overrideStartLine?: number;
      overrideConnectionId?: string | null;
      overrideDatabase?: string | null;
      skipDirtyConfirm?: boolean;
    };
  } | null;

  inspectedRow: InspectedRowState | null;
  inspectorOpen: boolean;
  resultsMaximized: boolean;
  fkPeek: ForeignKeyPeekState | null;

  bootstrap(): Promise<void>;
  setTheme(theme: UiTheme): void;
  cycleTheme(): void;
  setLanguage(language: UiLanguage): void;
  setFontScale(scale: UiFontScale): void;
  zoomInFont(): void;
  zoomOutFont(): void;
  resetFontScale(): void;
  setSqlFormatStyle(style: SqlFormatStyle): void;
  setAutoFormatSql(enabled: boolean): void;
  setAutoAliasTables(enabled: boolean): void;
  setEditorFontFamily(family: EditorFontFamily): void;
  setEditorTabSize(size: EditorTabSize): void;
  setEditorWordWrap(enabled: boolean): void;
  setEditorAutoCloseBrackets(enabled: boolean): void;
  setDefaultRowLimit(limit: RowLimitOption): void;
  setGridNullDisplay(mode: GridNullDisplay): void;
  setGridRowDensity(density: GridRowDensity): void;
  setGridWordWrapDefault(enabled: boolean): void;
  setConfirmDangerousSql(enabled: boolean): void;
  setUpdateChannel(channel: UpdateChannel): void;
  setAutoDownloadUpdates(enabled: boolean): void;
  setQueryTimeoutMs(timeoutMs: QueryTimeoutOption): void;
  setRestoreWorkspaceOnStartup(enabled: boolean): void;
  setGridDateFormat(format: GridDateFormat): void;
  setEditorBgColor(color: string): void;
  setEditorBgImage(dataUrl: string): boolean;
  setEditorBgImageOpacity(opacity: number): void;
  exportUiPreferencesJson(): string;
  importUiPreferencesJson(rawJson: string): { ok: boolean; error?: string };
  resetUiPreferences(): void;
  formatActiveTabSql(): void;
  toggleSidebar(): void;
  setSidebarMode(mode: SidebarMode): void;
  setAiSidebarOpen(open: boolean): void;
  toggleAiSidebar(): void;
  openAiWithContext(ctx: {
    sql?: string;
    label?: string;
    tableRefs?: string[];
    database?: string | null;
  }): void;
  clearAiAttachedContext(): void;
  setSettingsOpen(open: boolean): void;
  setUpdateModalOpen(open: boolean): void;
  setImportConnectionsModalOpen(open: boolean): void;
  openSchemaSyncModal(opts?: { sourceConnId?: string; sourceDb?: string }): void;
  closeSchemaSyncModal(): void;
  openDataDictionaryModal(opts?: { connectionId?: string; database?: string }): void;
  closeDataDictionaryModal(): void;
  openVisualQueryBuilderModal(opts?: {
    connectionId?: string;
    database?: string;
    source?: VisualQuerySource;
  }): void;
  closeVisualQueryBuilderModal(): void;
  openDataTransferModal(opts?: { connectionId?: string; database?: string }): void;
  closeDataTransferModal(): void;
  openDataImportModal(opts?: { connectionId?: string; database?: string }): void;
  closeDataImportModal(): void;
  openBackupRestoreModal(opts?: { connectionId?: string; database?: string }): void;
  closeBackupRestoreModal(): void;
  openDefinitionSearchModal(opts?: { connectionId?: string; database?: string }): void;
  closeDefinitionSearchModal(): void;
  openGlobalDataSearchModal(opts?: { connectionId?: string; database?: string }): void;
  closeGlobalDataSearchModal(): void;
  openDbAdvisorModal(opts?: { connectionId?: string; database?: string }): void;
  closeDbAdvisorModal(): void;
  openMockDataModal(opts?: { connectionId?: string; database?: string; tableKey?: string }): void;
  closeMockDataModal(): void;
  openUserPermissionsModal(opts?: { connectionId?: string; database?: string }): void;
  closeUserPermissionsModal(): void;
  openWorkspaceBundleModal(): void;
  closeWorkspaceBundleModal(): void;
  setCommandPaletteOpen(open: boolean): void;
  toggleInspectorDrawer(): void;
  openConnectionModal(editing?: ConnectionProfile | null, presetGroup?: string): void;
  closeConnectionModal(): void;
  saveConnection(input: ConnectionInput): Promise<ConnectionProfile>;
  setConnectionDefaultDatabase(id: string, database: string): Promise<void>;
  updateConnectionMeta(
    id: string,
    patch: {
      database?: string;
      groupName?: string | null;
      environment?: ConnectionEnvironment | null;
    }
  ): Promise<void>;
  disconnectConnection(id: string): Promise<void>;
  duplicateConnection(id: string): Promise<ConnectionProfile | null>;
  deleteConnection(id: string): Promise<void>;

  loadDatabases(connectionId: string, force?: boolean): Promise<string[]>;
  loadSchemas(connectionId: string, database: string, force?: boolean): Promise<string[]>;
  loadObjects(
    connectionId: string,
    database: string,
    schema: string,
    force?: boolean
  ): Promise<SchemaObjectSummary[]>;
  loadColumns(
    connectionId: string,
    database: string,
    schema: string,
    table: string,
    force?: boolean
  ): Promise<ColumnMeta[]>;
  loadSchemaBundle(
    connectionId: string,
    database: string,
    force?: boolean,
    opts?: { throwOnError?: boolean }
  ): Promise<DatabaseSchemaBundle | null>;
  loadLinkedServers(
    connectionId: string,
    database: string,
    force?: boolean
  ): Promise<LinkedServerInfo[]>;
  loadLinkedCatalogs(
    connectionId: string,
    database: string,
    serverName: string,
    force?: boolean
  ): Promise<string[]>;
  loadLinkedObjects(
    connectionId: string,
    database: string,
    serverName: string,
    catalog: string,
    force?: boolean
  ): Promise<LinkedObjectSummary[]>;

  openNewTab(
    init?: Partial<
      Pick<WorkspaceTab, 'title' | 'connectionId' | 'database' | 'sql' | 'filePath' | 'savedQueryId'>
    > & { groupId?: EditorGroupId }
  ): string;
  openObjectTab(
    target: Omit<ObjectTabTarget, 'activeSection'> & { activeSection?: ObjectDetailSection }
  ): string;
  openDiagnosticTab(args: {
    connectionId: string;
    database: string;
    kind: DiagnosticKind;
    title: string;
  }): string;
  openDiagramTab(args: DiagramTabTarget & { title?: string }): string;
  setObjectTabSection(tabId: string, section: ObjectDetailSection): void;
  setObjectTabDirty(tabId: string, isDirty: boolean): void;
  setActiveTab(tabId: string): void;
  setActiveGroup(groupId: EditorGroupId): void;
  setGroupSplitRatio(ratio: number): void;
  splitEditorRight(sourceTabId?: string): void;
  moveTabToGroup(tabId: string, targetGroupId: EditorGroupId): void;
  duplicateQueryTabToRight(tabId: string): void;
  closeSplitGroup(): void;
  updateTabSql(tabId: string, sql: string): void;
  updateTabSelection(
    tabId: string,
    selection: { from: number; to: number } | null,
    cursorOffset?: number
  ): void;
  updateTabTarget(
    tabId: string,
    connectionId: string | null,
    database?: string | null,
    opts?: { forceRollback?: boolean }
  ): Promise<{ changed: boolean; requiresTransactionConfirm?: boolean }>;
  confirmPendingTxTargetChange(): Promise<void>;
  updateTabRowLimit(tabId: string, rowLimit: RowLimitOption): void;
  setTabSubView(tabId: string, view: 'results' | 'messages' | 'plan'): void;
  setTabResultsHidden(tabId: string, hidden: boolean): void;
  dismissTabResultSet(tabId: string, resultSetIndex: number): void;
  setActiveResultTab(tabId: string, resultTabId: string): void;
  setTabResultsLayoutMode(tabId: string, mode: 'stacked' | 'split'): void;
  toggleSplitResultTab(tabId: string, targetResultTabId?: string | null): void;
  togglePinResultTab(tabId: string, resultTabId: string): void;
  closeResultTab(tabId: string, resultTabId: string): void;
  toggleResultsMaximized(groupId?: EditorGroupId): void;
  patchTabResultSet(
    tabId: string,
    resultTabId: string | null,
    resultSetIndex: number,
    updater: (prev: BatchResultSet) => BatchResultSet
  ): void;
  jumpEditorToLine(tabId: string, line: number): void;

  runActiveQuery(opts?: {
    mode?: 'smart' | 'all';
    explicitRange?: { from: number; to: number };
    cursorOffset?: number;
    inNewResultTab?: boolean;
    overrideSql?: string;
    overrideTitle?: string;
    bypassSafetyGuard?: boolean;
  }): Promise<void>;
  runTabQuery(
    tabId: string,
    opts?: {
      mode?: 'smart' | 'all';
      explicitRange?: { from: number; to: number };
      cursorOffset?: number;
      inNewResultTab?: boolean;
      overrideSql?: string;
      overrideTitle?: string;
      overrideStartLine?: number;
      overrideConnectionId?: string | null;
      overrideDatabase?: string | null;
      skipDirtyConfirm?: boolean;
      bypassSafetyGuard?: boolean;
    }
  ): Promise<void>;
  confirmPendingDangerousRun(): Promise<void>;
  dismissPendingDangerousRun(): void;
  explainTabQuery(tabId: string, opts?: { explicitSql?: string }): Promise<void>;
  clearQueryHistory(): Promise<void>;
  insertSqlIntoActiveTab(sql: string): void;
  /** Returns false when the statement is no longer where it was. */
  replaceSqlInTab(source: VisualQuerySource, sql: string): boolean;
  reRunResultTab(
    tabId: string,
    resultTabId?: string | null,
    nextRowLimit?: RowLimitOption
  ): Promise<void>;
  loadMoreResultRows(
    tabId: string,
    resultTabId?: string | null,
    resultSetIndex?: number
  ): Promise<void>;
  cancelTabQuery(tabId: string): Promise<void>;
  runMultiTargetQuery(opts: {
    targets: MultiDbTargetSpec[];
    mode?: 'smart' | 'all';
    explicitRange?: { from: number; to: number };
    cursorOffset?: number;
    overrideSql?: string;
  }): Promise<void>;
  runMultiTargetQueryForTab(
    tabId: string,
    opts: {
      targets: MultiDbTargetSpec[];
      mode?: 'smart' | 'all';
      explicitRange?: { from: number; to: number };
      cursorOffset?: number;
      overrideSql?: string;
    }
  ): Promise<void>;
  cancelActiveQuery(): Promise<void>;
  closeTab(
    tabId: string,
    opts?: { forceRollback?: boolean; forceDiscard?: boolean }
  ): Promise<{
    closed: boolean;
    requiresTransactionConfirm?: boolean;
    requiresUnsavedConfirm?: boolean;
  }>;
  saveAndCloseTab(tabId: string): Promise<void>;
  dismissPendingTxClose(): void;
  dismissUnsavedClose(): void;
  requestAppClose(): boolean;
  dismissAppCloseConfirm(): void;

  openSqlFromDisk(): Promise<void>;
  saveActiveSqlToDisk(saveAs?: boolean): Promise<void>;
  triggerPrimarySave(targetTabId?: string): Promise<void>;
  openSaveToVaultModal(tabId?: string): void;
  openEditVaultItemModal(item: SavedQueryItem): void;
  closeVaultSaveModal(): void;
  confirmSaveToVault(args: { title: string; collection?: string }): Promise<SavedQueryItem | null>;
  openSavedQueryInTab(savedId: string): string | null;
  togglePinSavedQuery(savedId: string): Promise<void>;
  duplicateSavedQuery(savedId: string): Promise<SavedQueryItem | null>;
  deleteSavedQuery(savedId: string): Promise<void>;
  runExplorerObjectScript(args: {
    connectionId: string;
    database: string;
    schema: string;
    name: string;
    kind: SchemaObjectSummary['kind'];
    scriptKind: ScriptKind;
    autoExecute?: boolean;
  }): Promise<void>;

  inspectGridRow(info: InspectedRowState, opts?: { openDrawer?: boolean }): void;
  closeInspector(): void;

  openForeignKeyPeek(args: {
    connectionId: string;
    database: string;
    fk: ForeignKeyRef;
    value: CellValue;
    anchor: { x: number; y: number };
  }): Promise<void>;
  closeForeignKeyPeek(): void;
  openForeignKeyInNewTab(): Promise<void>;
}

let tabSeq = 1;
function nextTabId(): string {
  return `tab-${Date.now()}-${tabSeq++}`;
}

let resultTabUniqueSeq = 1;
function nextResultTabId(): string {
  return `restab-${Date.now()}-${resultTabUniqueSeq++}`;
}

function inferResultTabTitle(seq: number, sqlSnippet: string): string {
  const cleaned = sqlSnippet
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--.*$/gm, ' ')
    .trim();
  const match = cleaned.match(
    /\b(?:FROM|JOIN|UPDATE|INTO)\s+((?:\[[^\]]+\]|"[^"]+"|`[^`]+`|[A-Za-z0-9_#$]+)(?:\s*\.\s*(?:\[[^\]]+\]|"[^"]+"|`[^`]+`|[A-Za-z0-9_#$]+))*)/i
  );
  if (match?.[1]) {
    const parts = match[1].split('.').map((p) =>
      p
        .trim()
        .replace(/^\[|\]$/g, '')
        .replace(/^"|"$/g, '')
        .replace(/^`|`$/g, '')
    );
    const bare = parts[parts.length - 1];
    if (bare && bare.length <= 28) {
      return `Result ${seq} · ${bare}`;
    }
  }
  return `Result ${seq}`;
}

function normalizeSqlEol(sql: string): string {
  return sql.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function fileNameFromPath(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || 'query.sql';
}

function createBlankTab(
  connections: ConnectionProfile[],
  init?: Partial<
    Pick<
      WorkspaceTab,
      'title' | 'connectionId' | 'database' | 'sql' | 'filePath' | 'savedQueryId' | 'rowLimit' | 'groupId'
    >
  >,
  indexHint = 1,
  defaultRowLimit: RowLimitOption = DEFAULT_QUERY_ROW_LIMIT
): WorkspaceTab {
  const fallbackConn = connections[0] ?? null;
  const connId = init?.connectionId !== undefined ? init.connectionId : fallbackConn?.id ?? null;
  const connObj = connections.find((c) => c.id === connId) ?? null;
  const db =
    init?.database !== undefined ? init.database : connObj?.database ?? null;

  return {
    id: nextTabId(),
    groupId: init?.groupId ?? 'left',
    tabType: 'query',
    title: init?.title ?? `Query ${indexHint}`,
    connectionId: connId,
    database: db,
    sql: init?.sql ?? '',
    filePath: init?.filePath ?? null,
    savedQueryId: init?.savedQueryId ?? null,
    isDirty: false,
    rowLimit: init?.rowLimit !== undefined ? init.rowLimit : defaultRowLimit,
    selection: null,
    isRunning: false,
    hasOpenTransaction: false,
    result: null,
    activeSubView: 'results',
    jumpToLine: null,
  };
}

const UI_PREFS_STORAGE_KEY = 'dbvolt:ui-preferences';

type SavedUiPreferences = UiPreferencesPayload;

function readSavedUiPreferences(): SavedUiPreferences {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
      if (raw) {
        return normalizeUiPreferences(JSON.parse(raw));
      }
    }
  } catch {
    // Ignore unavailable localStorage in headless test environments
  }
  return { ...DEFAULT_UI_PREFERENCES };
}

function saveUiPreferences(prefs: SavedUiPreferences): boolean {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    }
    return true;
  } catch {
    return false;
  }
}

function applyDocumentTheme(theme: UiTheme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
}

function applyDocumentFontScale(scale: UiFontScale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.fontScale = scale;
  }
}

function applyDocumentEditorFontFamily(family: EditorFontFamily): void {
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--font-editor-family', getEditorFontStack(family));
  }
}

function applyDocumentEditorBgColor(color: string): void {
  if (typeof document !== 'undefined') {
    if (color) {
      document.documentElement.style.setProperty('--bg-editor-custom', color);
    } else {
      document.documentElement.style.removeProperty('--bg-editor-custom');
    }
  }
}

function applyDocumentEditorBgImage(dataUrl: string, opacity: number): void {
  if (typeof document !== 'undefined') {
    if (dataUrl) {
      document.documentElement.style.setProperty('--bg-editor-image', `url("${dataUrl}")`);
      document.documentElement.style.setProperty('--bg-editor-image-opacity', String(opacity));
    } else {
      document.documentElement.style.removeProperty('--bg-editor-image');
      document.documentElement.style.removeProperty('--bg-editor-image-opacity');
    }
  }
}

function reconcileGroups(
  rawTabs: WorkspaceTab[],
  prev: {
    activeGroupId: EditorGroupId;
    activeTabByGroup: Record<EditorGroupId, string | null>;
    resultsMaximizedByGroup: Record<EditorGroupId, boolean>;
  },
  opts?: {
    preferredGroupId?: EditorGroupId;
    preferredTabId?: string | null;
    keepEmptyRightOpen?: boolean;
  }
): {
  tabs: WorkspaceTab[];
  splitGroupOpen: boolean;
  activeGroupId: EditorGroupId;
  activeTabByGroup: Record<EditorGroupId, string | null>;
  activeTabId: string | null;
  resultsMaximizedByGroup: Record<EditorGroupId, boolean>;
  resultsMaximized: boolean;
} {
  let tabs = rawTabs.map((t) => ({ ...t, groupId: (t.groupId ?? 'left') as EditorGroupId }));
  let leftTabs = tabs.filter((t) => t.groupId === 'left');
  let rightTabs = tabs.filter((t) => t.groupId === 'right');

  // Never leave left group empty while right group holds tabs
  if (leftTabs.length === 0 && rightTabs.length > 0) {
    tabs = tabs.map((t) => ({ ...t, groupId: 'left' as EditorGroupId }));
    leftTabs = tabs;
    rightTabs = [];
  }

  const splitGroupOpen =
    rightTabs.length > 0 || Boolean(opts?.keepEmptyRightOpen && leftTabs.length > 0);
  const activeGroupId: EditorGroupId = splitGroupOpen
    ? opts?.preferredGroupId ?? prev.activeGroupId
    : 'left';

  const pickActiveFor = (
    groupTabs: WorkspaceTab[],
    prevId: string | null,
    preferredId?: string | null
  ): string | null => {
    if (preferredId && groupTabs.some((t) => t.id === preferredId)) {
      return preferredId;
    }
    if (prevId && groupTabs.some((t) => t.id === prevId)) {
      return prevId;
    }
    return groupTabs[groupTabs.length - 1]?.id ?? null;
  };

  const leftActive = pickActiveFor(
    leftTabs,
    prev.activeTabByGroup.left,
    opts?.preferredGroupId === 'left' || !opts?.preferredGroupId ? opts?.preferredTabId : undefined
  );
  const rightActive = splitGroupOpen
    ? pickActiveFor(
        rightTabs,
        prev.activeTabByGroup.right,
        opts?.preferredGroupId === 'right' || !opts?.preferredGroupId
          ? opts?.preferredTabId
          : undefined
      )
    : null;

  const activeTabByGroup: Record<EditorGroupId, string | null> = {
    left: leftActive,
    right: rightActive,
  };
  const resultsMaximizedByGroup: Record<EditorGroupId, boolean> = splitGroupOpen
    ? prev.resultsMaximizedByGroup
    : { left: prev.resultsMaximizedByGroup.left, right: false };

  const activeTabId = activeTabByGroup[activeGroupId] ?? leftActive ?? rightActive ?? null;
  const resultsMaximized = resultsMaximizedByGroup[activeGroupId] ?? false;

  return {
    tabs,
    splitGroupOpen,
    activeGroupId,
    activeTabByGroup,
    activeTabId,
    resultsMaximizedByGroup,
    resultsMaximized,
  };
}

export function createWorkspaceStore(injectedApi?: DbVoltApi): StoreApi<WorkspaceState> {
  const getApi = (): DbVoltApi => {
    if (injectedApi) return injectedApi;
    return window.dbvolt;
  };

  let draftTimer: ReturnType<typeof setTimeout> | null = null;
  const inFlightSchemaBundles = new Map<string, Promise<DatabaseSchemaBundle | null>>();
  const inFlightDatabases = new Map<string, Promise<string[]>>();
  const inFlightLinkedServers = new Map<string, Promise<LinkedServerInfo[]>>();
  const inFlightLinkedCatalogs = new Map<string, Promise<string[]>>();
  const inFlightLinkedObjects = new Map<string, Promise<LinkedObjectSummary[]>>();

  const closedModalsState = () => ({
    settingsOpen: false,
    updateModalOpen: false,
    importConnectionsModalOpen: false,
    commandPaletteOpen: false,
    connectionModal: { open: false, editing: null, presetGroup: undefined },
    vaultSaveModal: {
      open: false,
      tabId: null,
      editingItem: null,
      suggestedTitle: '',
      initialCollection: '',
    },
    schemaSyncModal: { open: false },
    dataDictionaryModal: { open: false },
    visualQueryBuilderModal: { open: false },
    dataTransferModal: { open: false },
    dataImportModal: { open: false },
    backupRestoreModal: { open: false },
    definitionSearchModal: { open: false },
    globalDataSearchModal: { open: false },
    dbAdvisorModal: { open: false },
    mockDataModal: { open: false },
    userPermissionsModal: { open: false },
    workspaceBundleModalOpen: false,
  });

  const persistDrafts = (tabs: WorkspaceTab[], immediate = false): void => {
    const write = (): void => {
      const queryTabs = tabs.filter((t) => !t.tabType || t.tabType === 'query');
      const drafts: OpenTabDraft[] = queryTabs.map((t, idx) => ({
        id: t.id,
        title: t.title,
        connectionId: t.connectionId,
        database: t.database,
        sql: t.sql,
        filePath: t.filePath,
        savedQueryId: t.savedQueryId ?? null,
        isDirty: t.isDirty,
        orderIndex: idx,
      }));
      void getApi().tabs.saveDrafts(drafts).catch(() => undefined);
    };

    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    if (immediate) {
      write();
    } else {
      draftTimer = setTimeout(write, 350);
    }
  };

  const initialPrefs: SavedUiPreferences = injectedApi
    ? { ...DEFAULT_UI_PREFERENCES }
    : readSavedUiPreferences();
  if (!injectedApi) {
    applyDocumentTheme(initialPrefs.theme);
    applyDocumentFontScale(initialPrefs.fontScale);
    applyDocumentEditorFontFamily(initialPrefs.editorFontFamily);
    applyDocumentEditorBgColor(initialPrefs.editorBgColor);
    applyDocumentEditorBgImage(initialPrefs.editorBgImage, initialPrefs.editorBgImageOpacity);
  }

  const persistCurrentUiPrefs = (patch: Partial<SavedUiPreferences>): boolean => {
    const s = getSnapshot();
    return saveUiPreferences({
      theme: patch.theme ?? s.theme,
      language: patch.language ?? s.language,
      fontScale: patch.fontScale ?? s.fontScale,
      sqlFormatStyle: patch.sqlFormatStyle ?? s.sqlFormatStyle,
      autoFormatSql: patch.autoFormatSql ?? s.autoFormatSql,
      autoAliasTables: patch.autoAliasTables ?? s.autoAliasTables,
      editorFontFamily: patch.editorFontFamily ?? s.editorFontFamily,
      editorTabSize: patch.editorTabSize ?? s.editorTabSize,
      editorWordWrap: patch.editorWordWrap ?? s.editorWordWrap,
      editorAutoCloseBrackets: patch.editorAutoCloseBrackets ?? s.editorAutoCloseBrackets,
      defaultRowLimit:
        patch.defaultRowLimit !== undefined ? patch.defaultRowLimit : s.defaultRowLimit,
      gridNullDisplay: patch.gridNullDisplay ?? s.gridNullDisplay,
      gridRowDensity: patch.gridRowDensity ?? s.gridRowDensity,
      gridWordWrapDefault: patch.gridWordWrapDefault ?? s.gridWordWrapDefault,
      confirmDangerousSql: patch.confirmDangerousSql ?? s.confirmDangerousSql,
      updateChannel: patch.updateChannel ?? s.updateChannel,
      autoDownloadUpdates: patch.autoDownloadUpdates ?? s.autoDownloadUpdates,
      queryTimeoutMs: patch.queryTimeoutMs !== undefined ? patch.queryTimeoutMs : s.queryTimeoutMs,
      restoreWorkspaceOnStartup:
        patch.restoreWorkspaceOnStartup ?? s.restoreWorkspaceOnStartup,
      gridDateFormat: patch.gridDateFormat ?? s.gridDateFormat,
      editorBgColor: patch.editorBgColor !== undefined ? patch.editorBgColor : s.editorBgColor,
      editorBgImage: patch.editorBgImage !== undefined ? patch.editorBgImage : s.editorBgImage,
      editorBgImageOpacity:
        patch.editorBgImageOpacity !== undefined
          ? patch.editorBgImageOpacity
          : s.editorBgImageOpacity,
    });
  };

  let getSnapshot!: () => WorkspaceState;

  return createStore<WorkspaceState>((set, get) => {
    getSnapshot = get;
    return {
    theme: initialPrefs.theme,
    language: initialPrefs.language,
    fontScale: initialPrefs.fontScale,
    sqlFormatStyle: initialPrefs.sqlFormatStyle,
    autoFormatSql: initialPrefs.autoFormatSql,
    autoAliasTables: initialPrefs.autoAliasTables,
    editorFontFamily: initialPrefs.editorFontFamily,
    editorTabSize: initialPrefs.editorTabSize,
    editorWordWrap: initialPrefs.editorWordWrap,
    editorAutoCloseBrackets: initialPrefs.editorAutoCloseBrackets,
    defaultRowLimit: initialPrefs.defaultRowLimit,
    gridNullDisplay: initialPrefs.gridNullDisplay,
    gridRowDensity: initialPrefs.gridRowDensity,
    gridWordWrapDefault: initialPrefs.gridWordWrapDefault,
    confirmDangerousSql: initialPrefs.confirmDangerousSql,
    updateChannel: initialPrefs.updateChannel,
    autoDownloadUpdates: initialPrefs.autoDownloadUpdates,
    queryTimeoutMs: initialPrefs.queryTimeoutMs,
    restoreWorkspaceOnStartup: initialPrefs.restoreWorkspaceOnStartup,
    gridDateFormat: initialPrefs.gridDateFormat,
    editorBgColor: initialPrefs.editorBgColor,
    editorBgImage: initialPrefs.editorBgImage,
    editorBgImageOpacity: initialPrefs.editorBgImageOpacity,
    sidebarCollapsed: false,
    sidebarMode: 'explorer',
    aiSidebarOpen: false,
    aiAttachedContext: null,
    settingsOpen: false,
    updateModalOpen: false,
    importConnectionsModalOpen: false,
    schemaSyncModal: { open: false },
    dataDictionaryModal: { open: false },
    visualQueryBuilderModal: { open: false },
    dataTransferModal: { open: false },
    dataImportModal: { open: false },
    backupRestoreModal: { open: false },
    definitionSearchModal: { open: false },
    globalDataSearchModal: { open: false },
    dbAdvisorModal: { open: false },
    mockDataModal: { open: false },
    userPermissionsModal: { open: false },
    workspaceBundleModalOpen: false,
    commandPaletteOpen: false,
    initialized: false,
    connections: [],
    savedQueries: [],
    queryHistory: [],
    lastVaultSaveFlash: 0,
    vaultSaveModal: {
      open: false,
      tabId: null,
      editingItem: null,
      suggestedTitle: '',
      initialCollection: '',
    },
    connectionModal: { open: false, editing: null },

    databasesByConn: {},
    schemasByDb: {},
    objectsBySchema: {},
    columnsByTable: {},
    schemaBundles: {},
    schemaBundleLoading: {},
    linkedServersByConn: {},
    linkedCatalogsByKey: {},
    linkedObjectsByKey: {},
    explorerLoading: {},
    explorerErrors: {},
    disconnectedConnectionIds: {},

    tabs: [],
    activeTabId: null,
    splitGroupOpen: false,
    activeGroupId: 'left',
    activeTabByGroup: { left: null, right: null },
    groupSplitRatio: 0.5,
    resultsMaximizedByGroup: { left: false, right: false },
    pendingTxCloseTabId: null,
    pendingUnsavedCloseTabId: null,
    pendingCloseAfterVaultSaveTabId: null,
    pendingAppCloseConfirm: false,
    pendingTxTargetChange: null,
    pendingDangerousRun: null,

    inspectedRow: null,
    inspectorOpen: false,
    resultsMaximized: false,
    fkPeek: null,

    async bootstrap(): Promise<void> {
      const api = getApi();
      const [connections, drafts, savedQueries, queryHistory] = await Promise.all([
        api.connections.list(),
        api.tabs.listDrafts(),
        listVaultQueriesWithFallback(api),
        api.history ? api.history.list(300).catch(() => [] as QueryHistoryItem[]) : Promise.resolve([] as QueryHistoryItem[]),
      ]);

      const meaningfulDrafts = get().restoreWorkspaceOnStartup
        ? drafts.filter(
            (d) =>
              d.sql.trim().length > 0 ||
              Boolean(d.filePath) ||
              Boolean(d.savedQueryId) ||
              d.isDirty
          )
        : [];

      let tabs: WorkspaceTab[];
      if (meaningfulDrafts.length > 0) {
        tabs = meaningfulDrafts.map((d) => {
          const hasValidConn = Boolean(
            d.connectionId && connections.some((c) => c.id === d.connectionId)
          );
          const hasValidVaultId = Boolean(
            d.savedQueryId && savedQueries.some((q) => q.id === d.savedQueryId)
          );
          return {
            id: d.id,
            tabType: 'query' as const,
            title: d.title,
            connectionId: hasValidConn ? d.connectionId : connections[0]?.id ?? null,
            database: hasValidConn
              ? d.database
              : connections[0]?.database ?? null,
            sql: normalizeSqlEol(d.sql),
            filePath: d.filePath,
            savedQueryId: hasValidVaultId ? d.savedQueryId : null,
            isDirty: d.isDirty,
            rowLimit: initialPrefs.defaultRowLimit,
            selection: null,
            isRunning: false,
            hasOpenTransaction: false,
            result: null,
            activeSubView: 'results',
            jumpToLine: null,
          };
        });
      } else {
        tabs = [];
      }

      const firstId = tabs[0]?.id ?? null;
      set({
        initialized: true,
        connections,
        savedQueries,
        queryHistory,
        tabs,
        activeTabId: firstId,
        splitGroupOpen: false,
        activeGroupId: 'left',
        activeTabByGroup: { left: firstId, right: null },
        resultsMaximizedByGroup: { left: false, right: false },
        resultsMaximized: false,
      });
    },

    setTheme(theme: UiTheme): void {
      applyDocumentTheme(theme);
      persistCurrentUiPrefs({ theme });
      set({ theme });
    },

    cycleTheme(): void {
      const idx = UI_THEMES.indexOf(get().theme);
      const next = UI_THEMES[(idx + 1) % UI_THEMES.length];
      get().setTheme(next);
    },

    setLanguage(language: UiLanguage): void {
      persistCurrentUiPrefs({ language });
      set({ language });
    },

    setFontScale(fontScale: UiFontScale): void {
      applyDocumentFontScale(fontScale);
      persistCurrentUiPrefs({ fontScale });
      set({ fontScale });
    },

    zoomInFont(): void {
      const idx = UI_FONT_SCALES.indexOf(get().fontScale);
      const next = UI_FONT_SCALES[Math.min(UI_FONT_SCALES.length - 1, idx + 1)];
      get().setFontScale(next);
    },

    zoomOutFont(): void {
      const idx = UI_FONT_SCALES.indexOf(get().fontScale);
      const next = UI_FONT_SCALES[Math.max(0, idx - 1)];
      get().setFontScale(next);
    },

    resetFontScale(): void {
      get().setFontScale('default');
    },

    setSqlFormatStyle(sqlFormatStyle: SqlFormatStyle): void {
      persistCurrentUiPrefs({ sqlFormatStyle });
      set({ sqlFormatStyle });
    },

    setAutoFormatSql(autoFormatSql: boolean): void {
      persistCurrentUiPrefs({ autoFormatSql });
      set({ autoFormatSql });
    },

    setAutoAliasTables(autoAliasTables: boolean): void {
      persistCurrentUiPrefs({ autoAliasTables });
      set({ autoAliasTables });
    },

    setEditorFontFamily(editorFontFamily: EditorFontFamily): void {
      applyDocumentEditorFontFamily(editorFontFamily);
      persistCurrentUiPrefs({ editorFontFamily });
      set({ editorFontFamily });
    },

    setEditorTabSize(editorTabSize: EditorTabSize): void {
      persistCurrentUiPrefs({ editorTabSize });
      set({ editorTabSize });
    },

    setEditorWordWrap(editorWordWrap: boolean): void {
      persistCurrentUiPrefs({ editorWordWrap });
      set({ editorWordWrap });
    },

    setEditorAutoCloseBrackets(editorAutoCloseBrackets: boolean): void {
      persistCurrentUiPrefs({ editorAutoCloseBrackets });
      set({ editorAutoCloseBrackets });
    },

    setDefaultRowLimit(limit: RowLimitOption): void {
      const normalized = normalizeRowLimit(limit, DEFAULT_QUERY_ROW_LIMIT);
      persistCurrentUiPrefs({ defaultRowLimit: normalized });
      set({ defaultRowLimit: normalized });
    },

    setGridNullDisplay(gridNullDisplay: GridNullDisplay): void {
      persistCurrentUiPrefs({ gridNullDisplay });
      set({ gridNullDisplay });
    },

    setGridRowDensity(gridRowDensity: GridRowDensity): void {
      persistCurrentUiPrefs({ gridRowDensity });
      set({ gridRowDensity });
    },

    setGridWordWrapDefault(gridWordWrapDefault: boolean): void {
      persistCurrentUiPrefs({ gridWordWrapDefault });
      set({ gridWordWrapDefault });
    },

    setConfirmDangerousSql(confirmDangerousSql: boolean): void {
      persistCurrentUiPrefs({ confirmDangerousSql });
      set({ confirmDangerousSql });
    },

    setUpdateChannel(updateChannel: UpdateChannel): void {
      persistCurrentUiPrefs({ updateChannel });
      set({ updateChannel });
      void window?.dbvolt?.updater?.setConfig?.({
        channel: updateChannel,
        autoDownload: get().autoDownloadUpdates,
      });
    },

    setAutoDownloadUpdates(autoDownloadUpdates: boolean): void {
      persistCurrentUiPrefs({ autoDownloadUpdates });
      set({ autoDownloadUpdates });
      void window?.dbvolt?.updater?.setConfig?.({
        channel: get().updateChannel,
        autoDownload: autoDownloadUpdates,
      });
    },

    setQueryTimeoutMs(queryTimeoutMs: QueryTimeoutOption): void {
      persistCurrentUiPrefs({ queryTimeoutMs });
      set({ queryTimeoutMs });
    },

    setRestoreWorkspaceOnStartup(restoreWorkspaceOnStartup: boolean): void {
      persistCurrentUiPrefs({ restoreWorkspaceOnStartup });
      set({ restoreWorkspaceOnStartup });
    },

    setGridDateFormat(gridDateFormat: GridDateFormat): void {
      persistCurrentUiPrefs({ gridDateFormat });
      set({ gridDateFormat });
    },

    setEditorBgColor(color: string): void {
      const normalized = normalizeEditorBgColor(color);
      applyDocumentEditorBgColor(normalized);
      persistCurrentUiPrefs({ editorBgColor: normalized });
      set({ editorBgColor: normalized });
    },

    setEditorBgImage(dataUrl: string): boolean {
      const normalized = normalizeEditorBgImage(dataUrl);
      const saved = persistCurrentUiPrefs({ editorBgImage: normalized });
      if (!saved && normalized) {
        return false;
      }
      applyDocumentEditorBgImage(normalized, get().editorBgImageOpacity);
      set({ editorBgImage: normalized });
      return true;
    },

    setEditorBgImageOpacity(opacity: number): void {
      const clamped = normalizeEditorBgImageOpacity(opacity);
      applyDocumentEditorBgImage(get().editorBgImage, clamped);
      persistCurrentUiPrefs({ editorBgImageOpacity: clamped });
      set({ editorBgImageOpacity: clamped });
    },

    exportUiPreferencesJson(): string {
      const s = get();
      const payload: UiPreferencesPayload = {
        theme: s.theme,
        language: s.language,
        fontScale: s.fontScale,
        sqlFormatStyle: s.sqlFormatStyle,
        autoFormatSql: s.autoFormatSql,
        autoAliasTables: s.autoAliasTables,
        editorFontFamily: s.editorFontFamily,
        editorTabSize: s.editorTabSize,
        editorWordWrap: s.editorWordWrap,
        editorAutoCloseBrackets: s.editorAutoCloseBrackets,
        defaultRowLimit: s.defaultRowLimit,
        gridNullDisplay: s.gridNullDisplay,
        gridRowDensity: s.gridRowDensity,
        gridWordWrapDefault: s.gridWordWrapDefault,
        confirmDangerousSql: s.confirmDangerousSql,
        updateChannel: s.updateChannel,
        autoDownloadUpdates: s.autoDownloadUpdates,
        queryTimeoutMs: s.queryTimeoutMs,
        restoreWorkspaceOnStartup: s.restoreWorkspaceOnStartup,
        gridDateFormat: s.gridDateFormat,
        editorBgColor: s.editorBgColor,
        editorBgImage: s.editorBgImage,
        editorBgImageOpacity: s.editorBgImageOpacity,
      };
      return JSON.stringify(payload, null, 2);
    },

    importUiPreferencesJson(rawJson: string): { ok: boolean; error?: string } {
      try {
        const parsed = JSON.parse(rawJson);
        const normalized = normalizeUiPreferences(parsed);
        applyDocumentTheme(normalized.theme);
        applyDocumentFontScale(normalized.fontScale);
        applyDocumentEditorFontFamily(normalized.editorFontFamily);
        applyDocumentEditorBgColor(normalized.editorBgColor);
        applyDocumentEditorBgImage(normalized.editorBgImage, normalized.editorBgImageOpacity);
        saveUiPreferences(normalized);
        set({ ...normalized });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Invalid JSON preferences',
        };
      }
    },

    resetUiPreferences(): void {
      const defaults = { ...DEFAULT_UI_PREFERENCES };
      applyDocumentTheme(defaults.theme);
      applyDocumentFontScale(defaults.fontScale);
      applyDocumentEditorFontFamily(defaults.editorFontFamily);
      applyDocumentEditorBgColor(defaults.editorBgColor);
      applyDocumentEditorBgImage(defaults.editorBgImage, defaults.editorBgImageOpacity);
      saveUiPreferences(defaults);
      set({ ...defaults });
    },

    formatActiveTabSql(): void {
      const state = get();
      const tab = state.tabs.find((t) => t.id === state.activeTabId);
      if (!tab || (tab.tabType && tab.tabType !== 'query') || !tab.sql.trim()) {
        return;
      }
      const conn = state.connections.find((c) => c.id === tab.connectionId);
      const dialect = conn?.dialect ?? 'mssql';

      if (tab.selection && tab.selection.to > tab.selection.from) {
        const selectedText = tab.sql.slice(tab.selection.from, tab.selection.to);
        if (selectedText.trim()) {
          const formattedSlice = formatSql(selectedText, {
            style: state.sqlFormatStyle,
            dialect,
            tabSize: state.editorTabSize,
          });
          const nextSql =
            tab.sql.slice(0, tab.selection.from) +
            formattedSlice +
            tab.sql.slice(tab.selection.to);
          if (nextSql !== tab.sql) {
            state.updateTabSql(tab.id, nextSql);
          }
          return;
        }
      }

      const formatted = formatSql(tab.sql, {
        style: state.sqlFormatStyle,
        dialect,
        tabSize: state.editorTabSize,
      });
      if (formatted !== tab.sql) {
        state.updateTabSql(tab.id, formatted);
      }
    },

    toggleSidebar(): void {
      set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed }));
    },

    setSidebarMode(mode: SidebarMode): void {
      set({ sidebarMode: mode, sidebarCollapsed: false });
    },

    setAiSidebarOpen(open: boolean): void {
      set({ aiSidebarOpen: open });
    },

    toggleAiSidebar(): void {
      set((s) => ({ aiSidebarOpen: !s.aiSidebarOpen }));
    },

    openAiWithContext(ctx): void {
      set((s) => {
        const prev = s.aiAttachedContext;
        const mergedTables = [
          ...(prev?.tableRefs ?? []),
          ...(ctx.tableRefs ?? []),
        ].filter((v, idx, arr) => arr.indexOf(v) === idx);
        return {
          aiSidebarOpen: true,
          aiAttachedContext: {
            sql: ctx.sql !== undefined ? ctx.sql : prev?.sql,
            label: ctx.label !== undefined ? ctx.label : prev?.label,
            tableRefs: mergedTables,
            database: ctx.database !== undefined ? ctx.database : prev?.database,
          },
        };
      });
    },

    clearAiAttachedContext(): void {
      set({ aiAttachedContext: null });
    },

    setSettingsOpen(open: boolean): void {
      set(open ? { ...closedModalsState(), settingsOpen: true } : { settingsOpen: false });
    },

    setUpdateModalOpen(open: boolean): void {
      set(open ? { ...closedModalsState(), updateModalOpen: true } : { updateModalOpen: false });
    },

    setImportConnectionsModalOpen(open: boolean): void {
      set(
        open
          ? { ...closedModalsState(), importConnectionsModalOpen: true }
          : { importConnectionsModalOpen: false }
      );
    },

    openSchemaSyncModal(opts): void {
      set({
        ...closedModalsState(),
        schemaSyncModal: {
          open: true,
          sourceConnId: opts?.sourceConnId,
          sourceDb: opts?.sourceDb,
        },
      });
    },

    closeSchemaSyncModal(): void {
      set({ schemaSyncModal: { open: false } });
    },

    openDataDictionaryModal(opts): void {
      set({
        ...closedModalsState(),
        dataDictionaryModal: {
          open: true,
          connectionId: opts?.connectionId,
          database: opts?.database,
        },
      });
    },

    closeDataDictionaryModal(): void {
      set({ dataDictionaryModal: { open: false } });
    },

    openVisualQueryBuilderModal(opts): void {
      set({
        ...closedModalsState(),
        visualQueryBuilderModal: {
          open: true,
          connectionId: opts?.connectionId,
          database: opts?.database,
          source: opts?.source,
        },
      });
    },

    closeVisualQueryBuilderModal(): void {
      set({ visualQueryBuilderModal: { open: false } });
    },

    openDataTransferModal(opts): void {
      set({
        ...closedModalsState(),
        dataTransferModal: {
          open: true,
          connectionId: opts?.connectionId,
          database: opts?.database,
        },
      });
    },

    closeDataTransferModal(): void {
      set({ dataTransferModal: { open: false } });
    },

    openDataImportModal(opts): void {
      set({
        ...closedModalsState(),
        dataImportModal: {
          open: true,
          connectionId: opts?.connectionId,
          database: opts?.database,
        },
      });
    },

    closeDataImportModal(): void {
      set({ dataImportModal: { open: false } });
    },

    openBackupRestoreModal(opts): void {
      set({
        ...closedModalsState(),
        backupRestoreModal: {
          open: true,
          connectionId: opts?.connectionId,
          database: opts?.database,
        },
      });
    },

    closeBackupRestoreModal(): void {
      set({ backupRestoreModal: { open: false } });
    },

    openDefinitionSearchModal(opts): void {
      set({
        ...closedModalsState(),
        definitionSearchModal: {
          open: true,
          connectionId: opts?.connectionId,
          database: opts?.database,
        },
      });
    },

    closeDefinitionSearchModal(): void {
      set({ definitionSearchModal: { open: false } });
    },

    openGlobalDataSearchModal(opts): void {
      set({
        ...closedModalsState(),
        globalDataSearchModal: {
          open: true,
          connectionId: opts?.connectionId,
          database: opts?.database,
        },
      });
    },

    closeGlobalDataSearchModal(): void {
      set({ globalDataSearchModal: { open: false } });
    },

    openDbAdvisorModal(opts): void {
      set({
        ...closedModalsState(),
        dbAdvisorModal: {
          open: true,
          connectionId: opts?.connectionId,
          database: opts?.database,
        },
      });
    },

    closeDbAdvisorModal(): void {
      set({ dbAdvisorModal: { open: false } });
    },

    openMockDataModal(opts): void {
      set({
        ...closedModalsState(),
        mockDataModal: {
          open: true,
          connectionId: opts?.connectionId,
          database: opts?.database,
          tableKey: opts?.tableKey,
        },
      });
    },

    closeMockDataModal(): void {
      set({ mockDataModal: { open: false } });
    },

    openUserPermissionsModal(opts): void {
      set({
        ...closedModalsState(),
        userPermissionsModal: {
          open: true,
          connectionId: opts?.connectionId,
          database: opts?.database,
        },
      });
    },

    closeUserPermissionsModal(): void {
      set({ userPermissionsModal: { open: false } });
    },

    openWorkspaceBundleModal(): void {
      set({
        ...closedModalsState(),
        workspaceBundleModalOpen: true,
      });
    },

    closeWorkspaceBundleModal(): void {
      set({ workspaceBundleModalOpen: false });
    },

    setCommandPaletteOpen(open: boolean): void {
      set(open ? { ...closedModalsState(), commandPaletteOpen: true } : { commandPaletteOpen: false });
    },

    toggleInspectorDrawer(): void {
      set((s) => ({ inspectorOpen: !s.inspectorOpen }));
    },

    openConnectionModal(editing = null, presetGroup): void {
      set({ ...closedModalsState(), connectionModal: { open: true, editing, presetGroup } });
    },

    closeConnectionModal(): void {
      set({ connectionModal: { open: false, editing: null, presetGroup: undefined } });
    },

    async saveConnection(input: ConnectionInput): Promise<ConnectionProfile> {
      const isEditingExisting = Boolean(input.id);
      const saved = await getApi().connections.save(input);
      const connections = await getApi().connections.list();

      set((state) => {
        const dropPrefix = `${saved.id}::`;
        const filterMap = <T>(rec: Record<string, T>): Record<string, T> =>
          Object.fromEntries(Object.entries(rec).filter(([k]) => !k.startsWith(dropPrefix)));

        const nextDisconnected = { ...state.disconnectedConnectionIds };
        delete nextDisconnected[saved.id];

        return {
          connections,
          connectionModal: { open: false, editing: null },
          disconnectedConnectionIds: nextDisconnected,
          schemasByDb: isEditingExisting ? filterMap(state.schemasByDb) : state.schemasByDb,
          objectsBySchema: isEditingExisting ? filterMap(state.objectsBySchema) : state.objectsBySchema,
          columnsByTable: isEditingExisting ? filterMap(state.columnsByTable) : state.columnsByTable,
          schemaBundles: isEditingExisting ? filterMap(state.schemaBundles) : state.schemaBundles,
          linkedCatalogsByKey: isEditingExisting
            ? filterMap(state.linkedCatalogsByKey)
            : state.linkedCatalogsByKey,
          linkedObjectsByKey: isEditingExisting
            ? filterMap(state.linkedObjectsByKey)
            : state.linkedObjectsByKey,
          tabs: state.tabs.map((t) => {
            if (t.connectionId === null) {
              return { ...t, connectionId: saved.id, database: saved.database };
            }
            if (isEditingExisting && t.connectionId === saved.id) {
              return { ...t, hasOpenTransaction: false };
            }
            return t;
          }),
        };
      });
      void get().loadDatabases(saved.id, true);
      return saved;
    },

    async setConnectionDefaultDatabase(id: string, database: string): Promise<void> {
      await get().updateConnectionMeta(id, { database });
    },

    async updateConnectionMeta(
      id: string,
      patch: {
        database?: string;
        groupName?: string | null;
        environment?: ConnectionEnvironment | null;
      }
    ): Promise<void> {
      const source = get().connections.find((c) => c.id === id);
      if (!source) return;
      const nextGroup =
        patch.groupName !== undefined
          ? patch.groupName?.trim() || undefined
          : source.groupName;
      const nextEnv =
        patch.environment !== undefined
          ? patch.environment || undefined
          : source.environment;
      const nextDb = patch.database !== undefined ? patch.database : source.database;

      const saved = await getApi().connections.save({
        id: source.id,
        name: source.name,
        dialect: source.dialect,
        host: source.host,
        port: source.port,
        database: nextDb,
        username: source.username,
        domain: source.domain,
        authType: source.authType,
        ssl: source.ssl,
        sqlitePath: source.sqlitePath,
        readOnly: source.readOnly,
        color: source.color,
        groupName: nextGroup,
        environment: nextEnv,
        keepExistingPassword: source.hasPassword,
      });
      const dbChanged = patch.database !== undefined && patch.database !== source.database;
      const connections = await getApi().connections.list();
      set((s) => ({
        connections:
          connections.length > 0
            ? connections
            : s.connections.map((c) => (c.id === saved.id ? saved : c)),
        tabs: dbChanged
          ? s.tabs.map((t) =>
              t.connectionId === saved.id ? { ...t, hasOpenTransaction: false } : t
            )
          : s.tabs,
      }));
    },

    async disconnectConnection(id: string): Promise<void> {
      const api = getApi();
      const matchingQueryTabs = get().tabs.filter(
        (t) => t.connectionId === id && (!t.tabType || t.tabType === 'query')
      );

      if (api.connections.disconnect) {
        await api.connections.disconnect(id);
      } else {
        for (const tab of matchingQueryTabs) {
          try {
            await api.query.closeTabSession(tab.id);
          } catch {
            // Ignore dead session teardown error
          }
        }
      }

      set((state) => {
        const dropPrefix = `${id}::`;
        const filterPrefix = <T>(rec: Record<string, T>): Record<string, T> =>
          Object.fromEntries(Object.entries(rec).filter(([k]) => !k.startsWith(dropPrefix)));

        const nextDbs = { ...state.databasesByConn };
        delete nextDbs[id];

        const nextLinkedServers = { ...state.linkedServersByConn };
        delete nextLinkedServers[id];

        const nextErrors = { ...state.explorerErrors };
        delete nextErrors[`db:${id}`];
        invalidateObjectViewCache(id);

        return {
          disconnectedConnectionIds: { ...state.disconnectedConnectionIds, [id]: true },
          databasesByConn: nextDbs,
          schemasByDb: filterPrefix(state.schemasByDb),
          objectsBySchema: filterPrefix(state.objectsBySchema),
          columnsByTable: filterPrefix(state.columnsByTable),
          schemaBundles: filterPrefix(state.schemaBundles),
          linkedServersByConn: nextLinkedServers,
          linkedCatalogsByKey: filterPrefix(state.linkedCatalogsByKey),
          linkedObjectsByKey: filterPrefix(state.linkedObjectsByKey),
          explorerErrors: nextErrors,
          tabs: state.tabs.map((t) =>
            t.connectionId === id ? { ...t, hasOpenTransaction: false } : t
          ),
        };
      });
    },

    async duplicateConnection(id: string): Promise<ConnectionProfile | null> {
      const source = get().connections.find((c) => c.id === id);
      if (!source) return null;
      return get().saveConnection({
        id: undefined,
        name: `${source.name} (Copy)`,
        dialect: source.dialect,
        host: source.host,
        port: source.port,
        database: source.database,
        username: source.username,
        domain: source.domain,
        authType: source.authType,
        ssl: source.ssl,
        sqlitePath: source.sqlitePath,
        readOnly: source.readOnly,
        color: source.color,
        groupName: source.groupName,
        environment: source.environment,
        copyPasswordFromId: source.hasPassword ? source.id : undefined,
      });
    },

    async deleteConnection(id: string): Promise<void> {
      await getApi().connections.delete(id);
      const connections = await getApi().connections.list();
      set((state) => ({
        connections,
        tabs: state.tabs.map((t) =>
          t.connectionId === id
            ? {
                ...t,
                connectionId: connections[0]?.id ?? null,
                database: connections[0]?.database ?? null,
                hasOpenTransaction: false,
              }
            : t
        ),
      }));
    },

    async loadDatabases(connectionId: string, force = false): Promise<string[]> {
      const cached = get().databasesByConn[connectionId];
      if (cached && !force) return cached;

      if (!force) {
        const inFlight = inFlightDatabases.get(connectionId);
        if (inFlight) return inFlight;
      }

      const key = `db:${connectionId}`;
      set((s) => {
        const nextDisc = { ...s.disconnectedConnectionIds };
        delete nextDisc[connectionId];
        return {
          disconnectedConnectionIds: nextDisc,
          explorerLoading: { ...s.explorerLoading, [key]: true },
          explorerErrors: { ...s.explorerErrors, [key]: '' },
        };
      });
      const promise = (async (): Promise<string[]> => {
        try {
          const dbs = await getApi().explorer.listDatabases(connectionId);
          set((s) => ({
            databasesByConn: { ...s.databasesByConn, [connectionId]: dbs },
            explorerLoading: { ...s.explorerLoading, [key]: false },
          }));
          return dbs;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          set((s) => ({
            explorerLoading: { ...s.explorerLoading, [key]: false },
            explorerErrors: { ...s.explorerErrors, [key]: msg },
          }));
          return [];
        } finally {
          inFlightDatabases.delete(connectionId);
        }
      })();
      inFlightDatabases.set(connectionId, promise);
      return promise;
    },

    async loadSchemas(connectionId: string, database: string, force = false): Promise<string[]> {
      const cacheKey = `${connectionId}::${database}`;
      const cached = get().schemasByDb[cacheKey];
      if (cached && !force) return cached;

      const loadKey = `sch:${cacheKey}`;
      set((s) => ({
        explorerLoading: { ...s.explorerLoading, [loadKey]: true },
        explorerErrors: { ...s.explorerErrors, [loadKey]: '' },
      }));
      try {
        const schemas = await getApi().explorer.listSchemas(connectionId, database);
        set((s) => ({
          schemasByDb: { ...s.schemasByDb, [cacheKey]: schemas },
          explorerLoading: { ...s.explorerLoading, [loadKey]: false },
        }));
        return schemas;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set((s) => ({
          explorerLoading: { ...s.explorerLoading, [loadKey]: false },
          explorerErrors: { ...s.explorerErrors, [loadKey]: msg },
        }));
        return [];
      }
    },

    async loadObjects(
      connectionId: string,
      database: string,
      schema: string,
      force = false
    ): Promise<SchemaObjectSummary[]> {
      const cacheKey = `${connectionId}::${database}::${schema}`;
      const cached = get().objectsBySchema[cacheKey];
      if (cached && !force) return cached;

      const loadKey = `obj:${cacheKey}`;
      set((s) => ({
        explorerLoading: { ...s.explorerLoading, [loadKey]: true },
        explorerErrors: { ...s.explorerErrors, [loadKey]: '' },
      }));
      try {
        const objects = await getApi().explorer.listObjects(connectionId, database, schema);
        set((s) => ({
          objectsBySchema: { ...s.objectsBySchema, [cacheKey]: objects },
          explorerLoading: { ...s.explorerLoading, [loadKey]: false },
        }));
        return objects;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set((s) => ({
          explorerLoading: { ...s.explorerLoading, [loadKey]: false },
          explorerErrors: { ...s.explorerErrors, [loadKey]: msg },
        }));
        return [];
      }
    },

    async loadColumns(
      connectionId: string,
      database: string,
      schema: string,
      table: string,
      force = false
    ): Promise<ColumnMeta[]> {
      const cacheKey = `${connectionId}::${database}::${schema}::${table}`;
      const cached = get().columnsByTable[cacheKey];
      if (cached && !force) return cached;

      const loadKey = `col:${cacheKey}`;
      set((s) => ({ explorerLoading: { ...s.explorerLoading, [loadKey]: true } }));
      try {
        const cols = await getApi().explorer.listColumns(connectionId, database, schema, table);
        set((s) => ({
          columnsByTable: { ...s.columnsByTable, [cacheKey]: cols },
          explorerLoading: { ...s.explorerLoading, [loadKey]: false },
        }));
        return cols;
      } catch {
        set((s) => ({ explorerLoading: { ...s.explorerLoading, [loadKey]: false } }));
        return [];
      }
    },

    async loadSchemaBundle(
      connectionId: string,
      database: string,
      force = false,
      opts?: { throwOnError?: boolean }
    ): Promise<DatabaseSchemaBundle | null> {
      const api = getApi();
      const fetchBundle = api.explorer.getSchemaBundle;
      if (!fetchBundle) {
        return null;
      }
      const cacheKey = `${connectionId}::${database}`;
      const existing = get().schemaBundles[cacheKey];
      if (existing && !force) {
        return existing;
      }
      const inFlight = inFlightSchemaBundles.get(cacheKey);
      if (inFlight && !force) {
        return inFlight;
      }

      const errKey = `bundle:${cacheKey}`;
      set((s) => ({
        schemaBundleLoading: { ...s.schemaBundleLoading, [cacheKey]: true },
        explorerErrors: { ...s.explorerErrors, [errKey]: '' },
      }));

      const promise = (async (): Promise<DatabaseSchemaBundle | null> => {
        try {
          const bundle = await fetchBundle(connectionId, database);
          set((s) => ({
            schemaBundles: { ...s.schemaBundles, [cacheKey]: bundle },
            schemaBundleLoading: { ...s.schemaBundleLoading, [cacheKey]: false },
            explorerErrors: { ...s.explorerErrors, [errKey]: '' },
          }));
          return bundle;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          set((s) => ({
            schemaBundleLoading: { ...s.schemaBundleLoading, [cacheKey]: false },
            explorerErrors: { ...s.explorerErrors, [errKey]: msg },
          }));
          if (opts?.throwOnError) {
            throw err;
          }
          return null;
        } finally {
          inFlightSchemaBundles.delete(cacheKey);
        }
      })();

      inFlightSchemaBundles.set(cacheKey, promise);
      return promise;
    },

    async loadLinkedServers(
      connectionId: string,
      database: string,
      force = false
    ): Promise<LinkedServerInfo[]> {
      const cached = get().linkedServersByConn[connectionId];
      if (cached && !force) return cached;
      if (!force) {
        const inFlight = inFlightLinkedServers.get(connectionId);
        if (inFlight) return inFlight;
      }
      const conn = get().connections.find((c) => c.id === connectionId);
      if (!conn || get().disconnectedConnectionIds[connectionId]) return [];

      const promise = (async (): Promise<LinkedServerInfo[]> => {
        try {
          const list = await fetchLinkedServers(getApi(), connectionId, conn.dialect, database);
          set((s) => ({
            linkedServersByConn: { ...s.linkedServersByConn, [connectionId]: list },
          }));
          return list;
        } catch (err) {
          if (force) throw err;
          return [];
        } finally {
          inFlightLinkedServers.delete(connectionId);
        }
      })();
      inFlightLinkedServers.set(connectionId, promise);
      return promise;
    },

    async loadLinkedCatalogs(
      connectionId: string,
      database: string,
      serverName: string,
      force = false
    ): Promise<string[]> {
      const cacheKey = `${connectionId}::${serverName}`;
      const cached = get().linkedCatalogsByKey[cacheKey];
      if (cached && !force) return cached;
      if (!force) {
        const inFlight = inFlightLinkedCatalogs.get(cacheKey);
        if (inFlight) return inFlight;
      }
      const conn = get().connections.find((c) => c.id === connectionId);
      if (!conn || get().disconnectedConnectionIds[connectionId]) return [];

      const promise = (async (): Promise<string[]> => {
        try {
          const list = await fetchLinkedCatalogs(
            getApi(),
            connectionId,
            conn.dialect,
            database,
            serverName
          );
          set((s) => ({
            linkedCatalogsByKey: { ...s.linkedCatalogsByKey, [cacheKey]: list },
          }));
          return list;
        } finally {
          inFlightLinkedCatalogs.delete(cacheKey);
        }
      })();
      inFlightLinkedCatalogs.set(cacheKey, promise);
      return promise;
    },

    async loadLinkedObjects(
      connectionId: string,
      database: string,
      serverName: string,
      catalog: string,
      force = false
    ): Promise<LinkedObjectSummary[]> {
      const cacheKey = `${connectionId}::${serverName}::${catalog}`;
      const cached = get().linkedObjectsByKey[cacheKey];
      if (cached && !force) return cached;
      if (!force) {
        const inFlight = inFlightLinkedObjects.get(cacheKey);
        if (inFlight) return inFlight;
      }
      const conn = get().connections.find((c) => c.id === connectionId);
      if (!conn || get().disconnectedConnectionIds[connectionId]) return [];

      const promise = (async (): Promise<LinkedObjectSummary[]> => {
        try {
          const list = await fetchLinkedObjects(
            getApi(),
            connectionId,
            conn.dialect,
            database,
            serverName,
            catalog
          );
          set((s) => ({
            linkedObjectsByKey: { ...s.linkedObjectsByKey, [cacheKey]: list },
          }));
          return list;
        } finally {
          inFlightLinkedObjects.delete(cacheKey);
        }
      })();
      inFlightLinkedObjects.set(cacheKey, promise);
      return promise;
    },

    openNewTab(init): string {
      const state = get();
      const targetGroup: EditorGroupId =
        init?.groupId ?? (state.splitGroupOpen ? state.activeGroupId : 'left');
      const groupActiveId = state.activeTabByGroup[targetGroup] ?? state.activeTabId;
      const active = state.tabs.find((t) => t.id === groupActiveId);
      const tab = createBlankTab(
        state.connections,
        {
          groupId: targetGroup,
          connectionId: init?.connectionId ?? active?.connectionId ?? state.connections[0]?.id ?? null,
          database: init?.database ?? active?.database ?? state.connections[0]?.database ?? null,
          title: init?.title,
          sql: init?.sql,
          filePath: init?.filePath,
          savedQueryId: init?.savedQueryId,
        },
        state.tabs.length + 1,
        state.defaultRowLimit
      );
      const reconciled = reconcileGroups([...state.tabs, tab], state, {
        preferredGroupId: targetGroup,
        preferredTabId: tab.id,
      });
      set(reconciled);
      persistDrafts(reconciled.tabs);
      return tab.id;
    },

    openObjectTab(target): string {
      const state = get();
      const defaultSection: ObjectDetailSection =
        target.objectKind === 'procedure' || target.objectKind === 'function'
          ? 'definition'
          : 'data';

      const existing = state.tabs.find(
        (t) =>
          t.tabType === 'object' &&
          t.objectTarget &&
          t.objectTarget.connectionId === target.connectionId &&
          t.objectTarget.database === target.database &&
          t.objectTarget.schema === target.schema &&
          t.objectTarget.objectKind === target.objectKind &&
          t.objectTarget.name === target.name
      );

      if (existing) {
        const nextTabs = target.activeSection
          ? state.tabs.map((t) =>
              t.id === existing.id && t.objectTarget
                ? {
                    ...t,
                    objectTarget: {
                      ...t.objectTarget,
                      activeSection: target.activeSection!,
                    },
                  }
                : t
            )
          : state.tabs;
        const existingGroup: EditorGroupId = existing.groupId ?? 'left';
        const reconciled = reconcileGroups(nextTabs, state, {
          preferredGroupId: existingGroup,
          preferredTabId: existing.id,
        });
        set({ ...reconciled, fkPeek: null });
        return existing.id;
      }

      const targetGroup: EditorGroupId = state.splitGroupOpen ? state.activeGroupId : 'left';
      const tab: WorkspaceTab = {
        id: nextTabId(),
        groupId: targetGroup,
        tabType: 'object',
        objectTarget: {
          connectionId: target.connectionId,
          database: target.database,
          schema: target.schema,
          name: target.name,
          objectKind: target.objectKind,
          activeSection: target.activeSection ?? defaultSection,
        },
        title: target.name,
        connectionId: target.connectionId,
        database: target.database,
        sql: '',
        filePath: null,
        isDirty: false,
        rowLimit: 1000,
        selection: null,
        isRunning: false,
        hasOpenTransaction: false,
        result: null,
        activeSubView: 'results',
        jumpToLine: null,
      };

      const reconciled = reconcileGroups([...state.tabs, tab], state, {
        preferredGroupId: targetGroup,
        preferredTabId: tab.id,
      });
      set({ ...reconciled, fkPeek: null });
      return tab.id;
    },

    setObjectTabSection(tabId: string, section: ObjectDetailSection): void {
      const current = get().tabs.find((t) => t.id === tabId);
      if (!current?.objectTarget || current.objectTarget.activeSection === section) {
        return;
      }
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId && t.objectTarget
            ? { ...t, objectTarget: { ...t.objectTarget, activeSection: section } }
            : t
        ),
      }));
    },

    setObjectTabDirty(tabId: string, isDirty: boolean): void {
      const current = get().tabs.find((t) => t.id === tabId);
      if (!current || current.isDirty === isDirty) {
        return;
      }
      set((s) => ({
        tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, isDirty } : t)),
      }));
    },

    openDiagnosticTab(args): string {
      const state = get();
      const existing = state.tabs.find(
        (t) =>
          t.tabType === 'diagnostic' &&
          t.diagnosticTarget &&
          t.diagnosticTarget.connectionId === args.connectionId &&
          t.diagnosticTarget.database === args.database &&
          t.diagnosticTarget.kind === args.kind
      );

      if (existing) {
        const existingGroup: EditorGroupId = existing.groupId ?? 'left';
        const reconciled = reconcileGroups(state.tabs, state, {
          preferredGroupId: existingGroup,
          preferredTabId: existing.id,
        });
        set({ ...reconciled, fkPeek: null });
        return existing.id;
      }

      const targetGroup: EditorGroupId = state.splitGroupOpen ? state.activeGroupId : 'left';
      const tab: WorkspaceTab = {
        id: nextTabId(),
        groupId: targetGroup,
        tabType: 'diagnostic',
        diagnosticTarget: {
          connectionId: args.connectionId,
          database: args.database,
          kind: args.kind,
        },
        title: args.title,
        connectionId: args.connectionId,
        database: args.database || null,
        sql: '',
        filePath: null,
        isDirty: false,
        rowLimit: 1000,
        selection: null,
        isRunning: false,
        hasOpenTransaction: false,
        result: null,
        activeSubView: 'results',
        jumpToLine: null,
      };

      const reconciled = reconcileGroups([...state.tabs, tab], state, {
        preferredGroupId: targetGroup,
        preferredTabId: tab.id,
      });
      set({ ...reconciled, fkPeek: null });
      return tab.id;
    },

    openDiagramTab(args): string {
      const state = get();
      const normalizedSql = (args.sql ?? '').trim();
      const existing = state.tabs.find((t) => {
        if (t.tabType !== 'diagram' || !t.diagramTarget) return false;
        if (
          t.diagramTarget.mode !== args.mode ||
          t.diagramTarget.connectionId !== args.connectionId ||
          t.diagramTarget.database !== args.database
        ) {
          return false;
        }
        if (args.mode === 'query') {
          return (t.diagramTarget.sql ?? '').trim() === normalizedSql;
        }
        return (
          (t.diagramTarget.schema ?? '') === (args.schema ?? '') &&
          (t.diagramTarget.table ?? '') === (args.table ?? '')
        );
      });
      if (existing) {
        const existingGroup: EditorGroupId = existing.groupId ?? 'left';
        const reconciled = reconcileGroups(state.tabs, state, {
          preferredGroupId: existingGroup,
          preferredTabId: existing.id,
        });
        set({ ...reconciled, fkPeek: null });
        return existing.id;
      }

      const targetGroup: EditorGroupId = state.splitGroupOpen ? state.activeGroupId : 'left';
      const defaultTitle =
        args.title ||
        (args.mode === 'table' && args.table
          ? `Diagram: ${args.table}`
          : args.mode === 'schema'
            ? `Diagram: ${args.schema || args.database || 'Schema'}`
            : 'Diagram: Query');

      const tab: WorkspaceTab = {
        id: nextTabId(),
        groupId: targetGroup,
        tabType: 'diagram',
        diagramTarget: {
          mode: args.mode,
          connectionId: args.connectionId,
          database: args.database,
          schema: args.schema ?? null,
          table: args.table ?? null,
          sql: args.sql,
        },
        title: defaultTitle,
        connectionId: args.connectionId,
        database: args.database,
        sql: '',
        filePath: null,
        isDirty: false,
        rowLimit: 1000,
        selection: null,
        isRunning: false,
        hasOpenTransaction: false,
        result: null,
        activeSubView: 'results',
        jumpToLine: null,
      };

      const reconciled = reconcileGroups([...state.tabs, tab], state, {
        preferredGroupId: targetGroup,
        preferredTabId: tab.id,
      });
      set({ ...reconciled, fkPeek: null });
      return tab.id;
    },

    setActiveTab(tabId: string): void {
      const state = get();
      const target = state.tabs.find((t) => t.id === tabId);
      if (!target) return;
      const targetGroup: EditorGroupId = target.groupId ?? 'left';
      const reconciled = reconcileGroups(state.tabs, state, {
        preferredGroupId: targetGroup,
        preferredTabId: tabId,
      });
      set({ ...reconciled, fkPeek: null });
    },

    setActiveGroup(groupId: EditorGroupId): void {
      const state = get();
      if (!state.splitGroupOpen && groupId === 'right') return;
      const groupTabs = state.tabs.filter((t) => (t.groupId ?? 'left') === groupId);
      const preferredTab = state.activeTabByGroup[groupId] ?? groupTabs[0]?.id ?? null;
      const reconciled = reconcileGroups(state.tabs, state, {
        preferredGroupId: groupId,
        preferredTabId: preferredTab,
      });
      set(reconciled);
    },

    setGroupSplitRatio(ratio: number): void {
      set({ groupSplitRatio: Math.max(0.25, Math.min(0.75, ratio)) });
    },

    splitEditorRight(sourceTabId?: string): void {
      const state = get();
      const targetId = sourceTabId ?? state.activeTabId;
      const sourceTab = targetId ? state.tabs.find((t) => t.id === targetId) ?? null : null;
      const leftTabs = state.tabs.filter((t) => (t.groupId ?? 'left') === 'left');

      // Case 1: Split not open yet and left has 2+ tabs -> move the chosen tab right cleanly
      if (!state.splitGroupOpen && sourceTab && leftTabs.length >= 2) {
        const nextTabs = state.tabs.map((t) =>
          t.id === sourceTab.id ? { ...t, groupId: 'right' as EditorGroupId } : t
        );
        const remainingLeft = nextTabs.filter((t) => (t.groupId ?? 'left') === 'left');
        const nextLeftActive =
          state.activeTabByGroup.left && state.activeTabByGroup.left !== sourceTab.id
            ? state.activeTabByGroup.left
            : remainingLeft[remainingLeft.length - 1]?.id ?? null;
        const reconciled = reconcileGroups(
          nextTabs,
          {
            ...state,
            activeTabByGroup: { left: nextLeftActive, right: sourceTab.id },
          },
          { preferredGroupId: 'right', preferredTabId: sourceTab.id }
        );
        set(reconciled);
        return;
      }

      // Case 2: Split already open and sourceTab is in left & left has 2+ tabs -> move it right
      if (
        state.splitGroupOpen &&
        sourceTab &&
        (sourceTab.groupId ?? 'left') === 'left' &&
        leftTabs.length >= 2
      ) {
        get().moveTabToGroup(sourceTab.id, 'right');
        return;
      }

      // Case 3: Open a fresh companion query tab in 'right' inheriting connection/database
      const newTab = createBlankTab(
        state.connections,
        {
          groupId: 'right',
          connectionId: sourceTab?.connectionId ?? state.connections[0]?.id ?? null,
          database: sourceTab?.database ?? state.connections[0]?.database ?? null,
        },
        state.tabs.length + 1,
        state.defaultRowLimit
      );
      const reconciled = reconcileGroups([...state.tabs, newTab], state, {
        preferredGroupId: 'right',
        preferredTabId: newTab.id,
      });
      set(reconciled);
      persistDrafts(reconciled.tabs);
    },

    moveTabToGroup(tabId: string, targetGroupId: EditorGroupId): void {
      const state = get();
      const target = state.tabs.find((t) => t.id === tabId);
      if (!target || (target.groupId ?? 'left') === targetGroupId) return;
      const nextTabs = state.tabs.map((t) =>
        t.id === tabId ? { ...t, groupId: targetGroupId } : t
      );
      const reconciled = reconcileGroups(nextTabs, state, {
        preferredGroupId: targetGroupId,
        preferredTabId: tabId,
      });
      set(reconciled);
    },

    duplicateQueryTabToRight(tabId: string): void {
      const state = get();
      const source = state.tabs.find((t) => t.id === tabId);
      if (!source || (source.tabType && source.tabType !== 'query')) return;
      const copyTab = createBlankTab(
        state.connections,
        {
          groupId: 'right',
          title: `${source.title.replace(/\.sql$/i, '')} (Copy)`,
          connectionId: source.connectionId,
          database: source.database,
          sql: source.sql,
          rowLimit: source.rowLimit,
        },
        state.tabs.length + 1,
        state.defaultRowLimit
      );
      const reconciled = reconcileGroups([...state.tabs, copyTab], state, {
        preferredGroupId: 'right',
        preferredTabId: copyTab.id,
      });
      set(reconciled);
      persistDrafts(reconciled.tabs);
    },

    closeSplitGroup(): void {
      const state = get();
      if (!state.splitGroupOpen) return;
      const mergedTabs = state.tabs.map((t) => ({ ...t, groupId: 'left' as EditorGroupId }));
      const preferredId = state.activeTabId ?? state.activeTabByGroup.left;
      const reconciled = reconcileGroups(mergedTabs, state, {
        preferredGroupId: 'left',
        preferredTabId: preferredId,
      });
      set(reconciled);
    },

    updateTabSql(tabId: string, sql: string): void {
      const nextTabs = get().tabs.map((t) =>
        t.id === tabId ? { ...t, sql, isDirty: true } : t
      );
      set({ tabs: nextTabs });
      persistDrafts(nextTabs);
    },

    updateTabSelection(
      tabId: string,
      selection: { from: number; to: number } | null,
      cursorOffset?: number
    ): void {
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId
            ? {
                ...t,
                selection,
                ...(cursorOffset !== undefined ? { cursorOffset } : {}),
              }
            : t
        ),
      }));
    },

    async updateTabTarget(
      tabId: string,
      connectionId: string | null,
      database?: string | null,
      opts?: { forceRollback?: boolean }
    ): Promise<{ changed: boolean; requiresTransactionConfirm?: boolean }> {
      const state = get();
      const tab = state.tabs.find((t) => t.id === tabId);
      if (!tab) return { changed: false };

      const conn = state.connections.find((c) => c.id === connectionId) ?? null;
      const cachedDbs = conn ? state.databasesByConn[conn.id] : undefined;
      const resolvedDb =
        database !== undefined
          ? database
          : conn
            ? pickPreferredDatabaseForConnection(conn.dialect, conn.database, cachedDbs)
            : null;
      const wasDisconnected = Boolean(
        connectionId && state.disconnectedConnectionIds[connectionId]
      );

      if (
        tab.connectionId === connectionId &&
        tab.database === resolvedDb &&
        !wasDisconnected
      ) {
        return { changed: true };
      }

      if (tab.hasOpenTransaction && !opts?.forceRollback) {
        set({
          pendingTxTargetChange: {
            tabId,
            connectionId,
            database: resolvedDb,
          },
        });
        return { changed: false, requiresTransactionConfirm: true };
      }

      if (tab.hasOpenTransaction || tab.connectionId !== connectionId) {
        try {
          await getApi().query.closeTabSession(tabId);
        } catch {
          // Ignore teardown errors when switching target on dead socket
        }
      }

      const nextDisconnected = { ... get().disconnectedConnectionIds };
      if (connectionId) {
        delete nextDisconnected[connectionId];
      }

      const nextTabs = get().tabs.map((t) =>
        t.id === tabId
          ? { ...t, connectionId, database: resolvedDb, hasOpenTransaction: false }
          : t
      );
      set({
        tabs: nextTabs,
        pendingTxTargetChange: null,
        disconnectedConnectionIds: nextDisconnected,
      });
      persistDrafts(nextTabs);

      // Proactively hydrate databases & target schemaBundle so live SQL diagnostics update immediately
      if (conn) {
        void (async () => {
          let targetDb = resolvedDb;
          if (conn.dialect !== 'sqlite') {
            const dbs = await get().loadDatabases(conn.id);
            if (database === undefined && dbs.length > 0) {
              const preferred = pickPreferredDatabaseForConnection(
                conn.dialect,
                conn.database,
                dbs
              );
              if (preferred && preferred !== targetDb) {
                targetDb = preferred;
                const latestTabs = get().tabs;
                const liveTab = latestTabs.find((t) => t.id === tabId);
                if (
                  liveTab &&
                  liveTab.connectionId === conn.id &&
                  (!liveTab.database || liveTab.database === resolvedDb)
                ) {
                  const updatedTabs = latestTabs.map((t) =>
                    t.id === tabId ? { ...t, database: preferred } : t
                  );
                  set({ tabs: updatedTabs });
                  persistDrafts(updatedTabs);
                }
              }
            }
          }
          if (targetDb) {
            await get().loadSchemaBundle(conn.id, targetDb);
          }
        })();
      }

      return { changed: true };
    },

    async confirmPendingTxTargetChange(): Promise<void> {
      const pending = get().pendingTxTargetChange;
      if (!pending) return;
      await get().updateTabTarget(pending.tabId, pending.connectionId, pending.database, {
        forceRollback: true,
      });
    },

    updateTabRowLimit(tabId: string, rowLimit: RowLimitOption): void {
      const normalized = normalizeRowLimit(rowLimit, get().defaultRowLimit);
      set((s) => ({
        tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, rowLimit: normalized } : t)),
      }));
    },

    setTabSubView(tabId: string, view: 'results' | 'messages' | 'plan'): void {
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== tabId) return t;
          const nextResultTabs = t.resultTabs?.map((rt) =>
            rt.id === t.activeResultTabId ? { ...rt, activeSubView: view } : rt
          );
          return {
            ...t,
            activeSubView: view,
            resultsHidden: false,
            ...(nextResultTabs ? { resultTabs: nextResultTabs } : {}),
          };
        }),
      }));
    },

    setTabResultsHidden(tabId: string, hidden: boolean): void {
      set((s) => {
        const target = s.tabs.find((t) => t.id === tabId);
        const grp: EditorGroupId = target?.groupId ?? 'left';
        const nextMaxByGroup = hidden
          ? { ...s.resultsMaximizedByGroup, [grp]: false }
          : s.resultsMaximizedByGroup;
        return {
          resultsMaximizedByGroup: nextMaxByGroup,
          resultsMaximized: nextMaxByGroup[s.activeGroupId] ?? false,
          tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, resultsHidden: hidden } : t)),
        };
      });
    },

    dismissTabResultSet(tabId: string, resultSetIndex: number): void {
      const stateSnapshot = get();
      const targetTab = stateSnapshot.tabs.find((t) => t.id === tabId);
      if (!targetTab || !targetTab.result) return;

      const activeRtId = targetTab.activeResultTabId ?? null;
      const gridKeyA = buildResultGridCacheKey(tabId, activeRtId, resultSetIndex);
      const gridKeyB = buildResultGridCacheKey(tabId, null, resultSetIndex);
      const isGridDirty =
        countStagedMutationsInState(getResultGridState(gridKeyA)) > 0 ||
        countStagedMutationsInState(getResultGridState(gridKeyB)) > 0;
      if (
        isGridDirty &&
        !confirmDialog(
          getTranslations(stateSnapshot.language).resDirtyOverwriteConfirm,
          getTranslations(stateSnapshot.language).cancel
        )
      ) {
        return;
      }
      clearResultGridStatesForPrefix(gridKeyA);
      clearResultGridStatesForPrefix(gridKeyB);

      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== tabId || !t.result) return t;
          const remaining = t.result.resultSets.filter((rs) => rs.index !== resultSetIndex);
          const shouldHide =
            remaining.length === 0 &&
            !t.result.messages.some((m) => m.level === 'error');
          const updatedRes: QueryExecutionResult = {
            ...t.result,
            resultSets: remaining,
          };
          const nextResultTabs = t.resultTabs?.map((rt) =>
            rt.id === t.activeResultTabId ? { ...rt, result: updatedRes } : rt
          );
          return {
            ...t,
            resultsHidden: shouldHide && (t.resultTabs?.length ?? 1) <= 1 ? true : t.resultsHidden,
            result: updatedRes,
            ...(nextResultTabs ? { resultTabs: nextResultTabs } : {}),
          };
        }),
      }));
    },

    setActiveResultTab(tabId: string, resultTabId: string): void {
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== tabId || !t.resultTabs) return t;
          const chosen = t.resultTabs.find((rt) => rt.id === resultTabId);
          if (!chosen) return t;
          const nextSecondary =
            t.splitSecondaryResultTabId === chosen.id
              ? t.resultTabs.find((rt) => rt.id !== chosen.id)?.id ?? null
              : t.splitSecondaryResultTabId ?? null;
          return {
            ...t,
            activeResultTabId: chosen.id,
            result: chosen.result,
            activeSubView: chosen.activeSubView,
            resultsHidden: false,
            splitSecondaryResultTabId: nextSecondary,
          };
        }),
      }));
    },

    setTabResultsLayoutMode(tabId: string, mode: 'stacked' | 'split'): void {
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== tabId) return t;
          if (mode === 'stacked') {
            return {
              ...t,
              resultsLayoutMode: 'stacked',
              splitSecondaryResultTabId: null,
            };
          }
          const rts = t.resultTabs ?? [];
          const activeRt =
            rts.find((rt) => rt.id === t.activeResultTabId) ?? rts[rts.length - 1] ?? null;
          const activeSetCount = activeRt?.result?.resultSets.length ?? t.result?.resultSets.length ?? 0;
          // If current result already has 2+ result sets, split those result sets side-by-side;
          // otherwise pair with another ResultTab when 2+ result tabs exist
          const autoSecondaryId =
            activeSetCount >= 2
              ? null
              : t.splitSecondaryResultTabId &&
                  t.splitSecondaryResultTabId !== activeRt?.id &&
                  rts.some((rt) => rt.id === t.splitSecondaryResultTabId)
                ? t.splitSecondaryResultTabId
                : rts.find((rt) => rt.id !== activeRt?.id)?.id ?? null;
          return {
            ...t,
            resultsLayoutMode: 'split',
            splitSecondaryResultTabId: autoSecondaryId,
          };
        }),
      }));
    },

    toggleSplitResultTab(tabId: string, targetResultTabId?: string | null): void {
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== tabId) return t;
          const rts = t.resultTabs ?? [];
          const activeId = t.activeResultTabId ?? rts[rts.length - 1]?.id ?? null;
          const candidateId =
            targetResultTabId && targetResultTabId !== activeId && rts.some((rt) => rt.id === targetResultTabId)
              ? targetResultTabId
              : rts.find((rt) => rt.id !== activeId)?.id ?? null;
          if (!candidateId) {
            return {
              ...t,
              resultsLayoutMode: 'stacked',
              splitSecondaryResultTabId: null,
            };
          }
          if (
            t.resultsLayoutMode === 'split' &&
            t.splitSecondaryResultTabId === candidateId
          ) {
            return {
              ...t,
              resultsLayoutMode: 'stacked',
              splitSecondaryResultTabId: null,
            };
          }
          return {
            ...t,
            resultsLayoutMode: 'split',
            splitSecondaryResultTabId: candidateId,
          };
        }),
      }));
    },

    togglePinResultTab(tabId: string, resultTabId: string): void {
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== tabId || !t.resultTabs) return t;
          return {
            ...t,
            resultTabs: t.resultTabs.map((rt) =>
              rt.id === resultTabId ? { ...rt, pinned: !rt.pinned } : rt
            ),
          };
        }),
      }));
    },

    closeResultTab(tabId: string, resultTabId: string): void {
      clearResultGridStatesForPrefix(`${tabId}::${resultTabId}::`);
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== tabId || !t.resultTabs) return t;
          const idx = t.resultTabs.findIndex((rt) => rt.id === resultTabId);
          if (idx === -1) return t;
          const remaining = t.resultTabs.filter((rt) => rt.id !== resultTabId);
          if (remaining.length === 0) {
            return {
              ...t,
              resultTabs: [],
              activeResultTabId: null,
              result: null,
              resultsHidden: true,
              resultsLayoutMode: 'stacked',
              splitSecondaryResultTabId: null,
            };
          }
          const nextActive =
            t.activeResultTabId === resultTabId
              ? remaining[Math.min(idx, remaining.length - 1)]
              : remaining.find((rt) => rt.id === t.activeResultTabId) ?? remaining[remaining.length - 1];
          const nextSecondary =
            t.splitSecondaryResultTabId === resultTabId ||
            t.splitSecondaryResultTabId === nextActive.id
              ? null
              : t.splitSecondaryResultTabId ?? null;
          return {
            ...t,
            resultTabs: remaining,
            activeResultTabId: nextActive.id,
            result: nextActive.result,
            activeSubView: nextActive.activeSubView,
            splitSecondaryResultTabId: nextSecondary,
            resultsLayoutMode:
              t.resultsLayoutMode === 'split' &&
              !nextSecondary &&
              (nextActive.result?.resultSets.length ?? 0) < 2
                ? 'stacked'
                : t.resultsLayoutMode,
          };
        }),
      }));
    },

    toggleResultsMaximized(groupId?: EditorGroupId): void {
      set((s) => {
        const grp = groupId ?? s.activeGroupId;
        const nextByGroup = {
          ...s.resultsMaximizedByGroup,
          [grp]: !s.resultsMaximizedByGroup[grp],
        };
        return {
          resultsMaximizedByGroup: nextByGroup,
          resultsMaximized: nextByGroup[s.activeGroupId] ?? false,
        };
      });
    },

    patchTabResultSet(
      tabId: string,
      resultTabId: string | null,
      resultSetIndex: number,
      updater: (prev: BatchResultSet) => BatchResultSet
    ): void {
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== tabId) return t;
          const patchExecResult = (
            execRes: QueryExecutionResult | null
          ): QueryExecutionResult | null => {
            if (!execRes) return execRes;
            return {
              ...execRes,
              resultSets: execRes.resultSets.map((rs) =>
                rs.index === resultSetIndex ? updater(rs) : rs
              ),
            };
          };

          const targetRtId = resultTabId ?? t.activeResultTabId ?? null;
          const nextResultTabs = t.resultTabs
            ? t.resultTabs.map((rt) =>
                rt.id === targetRtId
                  ? { ...rt, result: patchExecResult(rt.result) }
                  : rt
              )
            : t.resultTabs;

          const shouldPatchTopLevel =
            !t.resultTabs || t.resultTabs.length === 0 || targetRtId === t.activeResultTabId;

          return {
            ...t,
            resultTabs: nextResultTabs,
            result: shouldPatchTopLevel ? patchExecResult(t.result) : t.result,
          };
        }),
      }));
    },

    jumpEditorToLine(tabId: string, line: number): void {
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId
            ? { ...t, jumpToLine: { line, nonce: (t.jumpToLine?.nonce ?? 0) + 1 } }
            : t
        ),
      }));
    },

    async runActiveQuery(opts): Promise<void> {
      const targetId = get().activeTabId;
      if (!targetId) return;
      await get().runTabQuery(targetId, opts);
    },

    async runTabQuery(tabId, opts): Promise<void> {
      const state = get();
      const tab = state.tabs.find((t) => t.id === tabId);
      if (!tab || tab.isRunning || !tab.connectionId) {
        return;
      }

      const mode = opts?.mode ?? 'smart';
      const conn = state.connections.find((c) => c.id === tab.connectionId);
      let sqlToRun = tab.sql;
      let selectionStartLine = 1;

      const explicitRange =
        opts?.explicitRange && opts.explicitRange.to > opts.explicitRange.from
          ? opts.explicitRange
          : mode !== 'all' && tab.selection && tab.selection.to > tab.selection.from
            ? tab.selection
            : null;

      if (opts?.overrideSql && opts.overrideSql.trim().length > 0) {
        sqlToRun = opts.overrideSql;
        if (opts.overrideStartLine && opts.overrideStartLine >= 1) {
          selectionStartLine = opts.overrideStartLine;
        }
      } else if (explicitRange) {
        const slice = tab.sql.slice(explicitRange.from, explicitRange.to);
        if (slice.trim().length > 0) {
          sqlToRun = slice;
          selectionStartLine = tab.sql.slice(0, explicitRange.from).split('\n').length;
        }
      } else if (mode === 'smart') {
        const effectiveCursor = opts?.cursorOffset ?? tab.cursorOffset;
        if (effectiveCursor !== undefined) {
          const stmts = extractSqlStatementsWithRanges(tab.sql, conn?.dialect ?? 'mssql');
          if (stmts.length > 1) {
            const hit = findStatementAtOffset(stmts, effectiveCursor, tab.sql);
            if (hit && hit.sql.trim().length > 0) {
              sqlToRun = hit.sql;
              selectionStartLine = hit.startLine;
            }
          }
        }
      }

      if (!sqlToRun.trim()) {
        return;
      }

      if (state.confirmDangerousSql && !opts?.bypassSafetyGuard) {
        const targetConn = state.connections.find(
          (c) =>
            c.id ===
            (opts?.overrideConnectionId !== undefined
              ? opts.overrideConnectionId
              : tab.connectionId)
        );
        const findings = detectDangerousSqlStatements(
          sqlToRun,
          targetConn?.dialect ?? 'mssql'
        );
        if (findings.length > 0) {
          set({
            pendingDangerousRun: {
              tabId: tab.id,
              sql: sqlToRun,
              selectionStartLine,
              findings,
              connectionName: targetConn?.name ?? 'Database',
              database:
                opts?.overrideDatabase !== undefined ? opts.overrideDatabase : tab.database,
              environment: targetConn?.environment,
              opts,
            },
          });
          return;
        }
      }

      const existingResultTabs: QueryResultTabItem[] =
        tab.resultTabs && tab.resultTabs.length > 0
          ? tab.resultTabs
          : tab.result
            ? [
                {
                  id: nextResultTabId(),
                  seq: 1,
                  title: 'Result 1',
                  pinned: false,
                  isRunning: false,
                  activeSubView: tab.activeSubView,
                  result: tab.result,
                },
              ]
            : [];

      const activeEntry =
        existingResultTabs.find((rt) => rt.id === tab.activeResultTabId) ??
        existingResultTabs[existingResultTabs.length - 1] ??
        null;

      const shouldCreateNewResultTab =
        Boolean(opts?.inNewResultTab) || !activeEntry || activeEntry.pinned;

      const nextSeq = shouldCreateNewResultTab
        ? Math.max(tab.nextResultSeq ?? 1, existingResultTabs.reduce((m, r) => Math.max(m, r.seq), 0) + 1)
        : activeEntry.seq;
      const targetResultTabId = shouldCreateNewResultTab ? nextResultTabId() : activeEntry.id;
      const targetConnId =
        opts?.overrideConnectionId !== undefined ? opts.overrideConnectionId : tab.connectionId;
      const targetDatabase =
        opts?.overrideDatabase !== undefined ? opts.overrideDatabase : tab.database;
      const isCrossTargetRun =
        Boolean(targetConnId) &&
        (targetConnId !== tab.connectionId ||
          (targetDatabase ?? '') !== (tab.database ?? ''));

      if (!shouldCreateNewResultTab) {
        const hasStagedEdits =
          hasDirtyResultGridForTab(tab.id, targetResultTabId) ||
          hasDirtyResultGridForTab(tab.id, 'default');
        if (
          !opts?.skipDirtyConfirm &&
          hasStagedEdits &&
          !confirmDialog(
            getTranslations(state.language).resDirtyOverwriteConfirm,
            getTranslations(state.language).cancel
          )
        ) {
          return;
        }
        clearResultGridStatesForPrefix(`${tab.id}::${targetResultTabId}::`);
        clearResultGridStatesForPrefix(`${tab.id}::default::`);
      }
      const targetTitle = opts?.overrideTitle || inferResultTabTitle(nextSeq, sqlToRun);

      const runStartedAt = Date.now();
      const stagedResultTabs: QueryResultTabItem[] = shouldCreateNewResultTab
        ? [
            ...existingResultTabs,
            {
              id: targetResultTabId,
              seq: nextSeq,
              title: targetTitle,
              pinned: false,
              isRunning: true,
              runStartedAt,
              activeSubView: 'results',
              result: null,
              lastRunRequest: {
                sql: sqlToRun,
                selectionStartLine,
                title: opts?.overrideTitle,
                connectionId: targetConnId,
                database: targetDatabase,
              },
            },
          ]
        : existingResultTabs.map((rt) =>
            rt.id === targetResultTabId
              ? {
                  ...rt,
                  title: targetTitle,
                  isRunning: true,
                  runStartedAt,
                  lastRunRequest: {
                    sql: sqlToRun,
                    selectionStartLine,
                    title: opts?.overrideTitle,
                    connectionId: targetConnId,
                    database: targetDatabase,
                  },
                }
              : rt
          );

      set((s) => {
        const nextDisc = { ...s.disconnectedConnectionIds };
        if (tab.connectionId) {
          delete nextDisc[tab.connectionId];
        }
        return {
          disconnectedConnectionIds: nextDisc,
          fkPeek: null,
          tabs: s.tabs.map((t) =>
            t.id === tab.id
              ? {
                  ...t,
                  isRunning: true,
                  runStartedAt,
                  resultsHidden: false,
                  resultTabs: stagedResultTabs,
                  activeResultTabId: targetResultTabId,
                  nextResultSeq: shouldCreateNewResultTab
                    ? nextSeq + 1
                    : Math.max(t.nextResultSeq ?? 2, nextSeq + 1),
                  result: shouldCreateNewResultTab ? null : t.result,
                }
              : t
          ),
        };
      });

      const execTabId = isCrossTargetRun
        ? `${tab.id}::rerun::${Date.now()}`
        : tab.id;
      const targetConnProfile =
        state.connections.find((c) => c.id === (targetConnId ?? tab.connectionId)) ?? null;
      const recordHistory = async (entryInput: QueryHistoryInput): Promise<void> => {
        try {
          const api = getApi();
          const savedItem: QueryHistoryItem = api.history
            ? await api.history.add(entryInput)
            : {
                ...entryInput,
                id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                executedAt: new Date().toISOString(),
              };
          set((s) => ({
            queryHistory: [savedItem, ...s.queryHistory].slice(0, 300),
          }));
        } catch {
          // Non-fatal: history logging must not interrupt query result delivery
        }
      };
      try {
        const res = await getApi().query.execute({
          tabId: execTabId,
          connectionId: targetConnId ?? tab.connectionId,
          database: targetDatabase ?? undefined,
          sql: sqlToRun,
          selectionStartLine,
          rowLimit: tab.rowLimit,
          queryTimeoutMs: get().queryTimeoutMs,
        });

        const hasErrors = res.messages.some((m) => m.level === 'error');
        const nextView: 'results' | 'messages' =
          hasErrors || res.resultSets.length === 0 ? 'messages' : 'results';

        set((s) => ({
          tabs: s.tabs.map((t) => {
            if (t.id !== tab.id) return t;
            const updatedResultTabs = (t.resultTabs ?? []).map((rt) =>
              rt.id === targetResultTabId
                ? { ...rt, isRunning: false, result: res, activeSubView: nextView }
                : rt
            );
            const isStillActiveResultTab =
              !t.activeResultTabId || t.activeResultTabId === targetResultTabId;
            return {
              ...t,
              isRunning: false,
              resultsHidden: false,
              resultTabs: updatedResultTabs,
              hasOpenTransaction: isCrossTargetRun
                ? t.hasOpenTransaction
                : res.hasOpenTransaction,
              database: isCrossTargetRun ? t.database : res.activeDatabase ?? t.database,
              ...(isStillActiveResultTab
                ? { result: res, activeSubView: nextView }
                : {}),
            };
          }),
        }));

        const totalRows = res.resultSets.reduce((sum, rs) => sum + rs.rows.length, 0);
        const firstErr = res.messages.find((m) => m.level === 'error')?.text ?? null;
        await recordHistory({
          sql: sqlToRun,
          connectionId: targetConnProfile?.id ?? targetConnId ?? tab.connectionId ?? null,
          connectionName: targetConnProfile?.name ?? null,
          database: res.activeDatabase ?? targetDatabase ?? tab.database ?? null,
          dialect: targetConnProfile?.dialect ?? null,
          durationMs: res.totalElapsedMs,
          rowCount: totalRows > 0 ? totalRows : res.totalAffectedRows,
          status: hasErrors ? 'error' : 'ok',
          errorMessage: firstErr,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const errResult: QueryExecutionResult = {
          resultSets: [],
          messages: [
            {
              level: 'error',
              text: msg,
              timestamp: new Date().toISOString(),
            },
          ],
          totalAffectedRows: 0,
          totalElapsedMs: 0,
          hasOpenTransaction: tab.hasOpenTransaction,
        };
        set((s) => ({
          tabs: s.tabs.map((t) => {
            if (t.id !== tab.id) return t;
            const updatedResultTabs = (t.resultTabs ?? []).map((rt) =>
              rt.id === targetResultTabId
                ? { ...rt, isRunning: false, result: errResult, activeSubView: 'messages' as const }
                : rt
            );
            const isStillActiveResultTab =
              !t.activeResultTabId || t.activeResultTabId === targetResultTabId;
            return {
              ...t,
              isRunning: false,
              resultsHidden: false,
              resultTabs: updatedResultTabs,
              ...(isStillActiveResultTab
                ? { activeSubView: 'messages', result: errResult }
                : {}),
            };
          }),
        }));
        await recordHistory({
          sql: sqlToRun,
          connectionId: targetConnProfile?.id ?? targetConnId ?? tab.connectionId ?? null,
          connectionName: targetConnProfile?.name ?? null,
          database: targetDatabase ?? tab.database ?? null,
          dialect: targetConnProfile?.dialect ?? null,
          durationMs: 0,
          rowCount: 0,
          status: 'error',
          errorMessage: msg,
        });
      } finally {
        if (isCrossTargetRun) {
          void getApi().query.closeTabSession(execTabId).catch(() => undefined);
        }
      }
    },

    async reRunResultTab(
      tabId: string,
      resultTabId?: string | null,
      nextRowLimit?: RowLimitOption
    ): Promise<void> {
      const state = get();
      const tab = state.tabs.find((t) => t.id === tabId);
      if (!tab || tab.isRunning) {
        return;
      }
      const targetRtId = resultTabId ?? tab.activeResultTabId ?? null;
      const entry =
        tab.resultTabs?.find((rt) => rt.id === targetRtId) ??
        tab.resultTabs?.[tab.resultTabs.length - 1] ??
        null;
      const fallbackSql =
        entry?.lastRunRequest?.sql ??
        entry?.result?.resultSets?.[0]?.executedSql ??
        tab.result?.resultSets?.[0]?.executedSql ??
        tab.sql;

      if (!fallbackSql || !fallbackSql.trim()) {
        return;
      }
      const effectiveConnId = entry?.lastRunRequest?.connectionId ?? tab.connectionId;
      if (!effectiveConnId) {
        return;
      }

      // Single atomic dirty confirmation before mutating rowLimit or unpinning
      const hasStagedEdits =
        (targetRtId ? hasDirtyResultGridForTab(tabId, targetRtId) : false) ||
        hasDirtyResultGridForTab(tabId, 'default');
      if (
        hasStagedEdits &&
        !confirmDialog(
          getTranslations(state.language).resDirtyOverwriteConfirm,
          getTranslations(state.language).cancel
        )
      ) {
        return;
      }
      if (targetRtId) {
        clearResultGridStatesForPrefix(`${tabId}::${targetRtId}::`);
      }
      clearResultGridStatesForPrefix(`${tabId}::default::`);

      if (nextRowLimit !== undefined) {
        get().updateTabRowLimit(tabId, nextRowLimit);
      }
      if (targetRtId && tab.activeResultTabId !== targetRtId) {
        get().setActiveResultTab(tabId, targetRtId);
      }
      if (entry?.pinned) {
        get().togglePinResultTab(tabId, entry.id);
      }

      await get().runTabQuery(tabId, {
        overrideSql: fallbackSql,
        overrideTitle: entry?.lastRunRequest?.title,
        overrideStartLine: entry?.lastRunRequest?.selectionStartLine,
        overrideConnectionId: entry?.lastRunRequest?.connectionId,
        overrideDatabase: entry?.lastRunRequest?.database,
        skipDirtyConfirm: true,
      });
    },

    async loadMoreResultRows(
      tabId: string,
      resultTabId?: string | null,
      resultSetIndex = 0
    ): Promise<void> {
      const state = get();
      const tab = state.tabs.find((t) => t.id === tabId);
      if (!tab || tab.isRunning) return;

      const targetRtId = resultTabId ?? tab.activeResultTabId ?? null;
      const entry =
        tab.resultTabs?.find((rt) => rt.id === targetRtId) ??
        tab.resultTabs?.[tab.resultTabs.length - 1] ??
        null;
      const currentResult = entry?.result ?? tab.result;
      const currentSet = currentResult?.resultSets?.[resultSetIndex];
      const step = tab.rowLimit;
      if (!currentSet || !currentSet.truncated || !step || step <= 0) return;

      const sqlToRun =
        entry?.lastRunRequest?.sql ??
        currentSet.executedSql ??
        tab.sql;
      if (!sqlToRun || !sqlToRun.trim()) return;

      const targetConnId = entry?.lastRunRequest?.connectionId ?? tab.connectionId;
      if (!targetConnId) return;
      const targetDatabase =
        entry?.lastRunRequest?.database !== undefined
          ? entry.lastRunRequest.database
          : tab.database;
      const selectionStartLine = entry?.lastRunRequest?.selectionStartLine ?? 1;
      const nextLimit = currentSet.rows.length + step;
      const isCrossTargetRun =
        Boolean(entry?.lastRunRequest?.connectionId && entry.lastRunRequest.connectionId !== tab.connectionId) ||
        Boolean(
          entry?.lastRunRequest?.database !== undefined &&
            entry.lastRunRequest.database !== tab.database
        );
      const execTabId = isCrossTargetRun ? `${tab.id}::loadmore::${Date.now()}` : tab.id;

      try {
        const res = await getApi().query.execute({
          tabId: execTabId,
          connectionId: targetConnId,
          database: targetDatabase ?? undefined,
          sql: sqlToRun,
          selectionStartLine,
          rowLimit: nextLimit,
          queryTimeoutMs: get().queryTimeoutMs,
        });

        set((s) => ({
          tabs: s.tabs.map((t) => {
            if (t.id !== tab.id) return t;
            const updatedResultTabs = (t.resultTabs ?? []).map((rt) =>
              rt.id === (entry?.id ?? targetRtId)
                ? { ...rt, result: res }
                : rt
            );
            const isStillActiveResultTab =
              !t.activeResultTabId || t.activeResultTabId === (entry?.id ?? targetRtId);
            return {
              ...t,
              resultTabs: updatedResultTabs,
              hasOpenTransaction: isCrossTargetRun
                ? t.hasOpenTransaction
                : res.hasOpenTransaction,
              ...(isStillActiveResultTab ? { result: res } : {}),
            };
          }),
        }));
      } catch (err) {
        const errorText = err instanceof Error ? err.message : String(err);
        const errorMessage = {
          level: 'error' as const,
          text: errorText,
          timestamp: new Date().toISOString(),
        };
        set((s) => ({
          tabs: s.tabs.map((t) => {
            if (t.id !== tab.id) return t;
            const updatedResultTabs = (t.resultTabs ?? []).map((rt) =>
              rt.id === (entry?.id ?? targetRtId) && rt.result
                ? {
                    ...rt,
                    result: {
                      ...rt.result,
                      messages: [...rt.result.messages, errorMessage],
                    },
                  }
                : rt
            );
            const isStillActiveResultTab =
              !t.activeResultTabId || t.activeResultTabId === (entry?.id ?? targetRtId);
            return {
              ...t,
              resultTabs: updatedResultTabs,
              ...(isStillActiveResultTab && t.result
                ? {
                    result: {
                      ...t.result,
                      messages: [...t.result.messages, errorMessage],
                    },
                  }
                : {}),
            };
          }),
        }));
      } finally {
        if (isCrossTargetRun) {
          void getApi().query.closeTabSession(execTabId).catch(() => undefined);
        }
      }
    },

    async confirmPendingDangerousRun(): Promise<void> {
      const pending = get().pendingDangerousRun;
      if (!pending) return;
      set({ pendingDangerousRun: null });
      await get().runTabQuery(pending.tabId, {
        ...pending.opts,
        overrideSql: pending.sql,
        overrideStartLine: pending.selectionStartLine,
        bypassSafetyGuard: true,
      });
    },

    dismissPendingDangerousRun(): void {
      set({ pendingDangerousRun: null });
    },

    async explainTabQuery(tabId: string, opts?: { explicitSql?: string }): Promise<void> {
      const state = get();
      const tab = state.tabs.find((t) => t.id === tabId);
      if (!tab || !tab.connectionId || tab.isRunning) return;

      let sqlToExplain = opts?.explicitSql?.trim() ?? '';
      if (!sqlToExplain) {
        if (tab.selection && tab.selection.to > tab.selection.from) {
          sqlToExplain = tab.sql.slice(tab.selection.from, tab.selection.to).trim();
        } else {
          const conn = state.connections.find((c) => c.id === tab.connectionId);
          const stmts = extractSqlStatementsWithRanges(tab.sql, conn?.dialect ?? 'mssql');
          const hit = findStatementAtOffset(
            stmts,
            tab.cursorOffset ?? tab.selection?.from ?? 0,
            tab.sql
          );
          sqlToExplain = hit?.sql.trim() || tab.sql.trim();
        }
      }
      if (!sqlToExplain) return;

      const rtId = nextResultTabId();
      const existingResultTabs = tab.resultTabs ?? [];
      const nextSeq = Math.max(
        tab.nextResultSeq ?? 1,
        existingResultTabs.reduce((m, r) => Math.max(m, r.seq), 0) + 1
      );
      const runStartedAt = Date.now();
      const stagedTab: QueryResultTabItem = {
        id: rtId,
        seq: nextSeq,
        title: `Plan #${nextSeq}`,
        pinned: false,
        isRunning: true,
        runStartedAt,
        activeSubView: 'plan',
        result: null,
        explainPlan: null,
      };

      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId
            ? {
                ...t,
                isRunning: true,
                runStartedAt,
                resultsHidden: false,
                resultTabs: [...existingResultTabs, stagedTab],
                activeResultTabId: rtId,
                nextResultSeq: nextSeq + 1,
                activeSubView: 'plan',
              }
            : t
        ),
      }));

      try {
        const api = getApi();
        let plan: ExplainPlanResult;
        if (api.query.explain) {
          plan = await api.query.explain({
            connectionId: tab.connectionId,
            database: tab.database ?? undefined,
            sql: sqlToExplain,
          });
        } else {
          // HMR / legacy preload fallback via ephemeral query session
          const conn = state.connections.find((c) => c.id === tab.connectionId);
          const dialect = conn?.dialect ?? 'mssql';
          const cleanSql = sqlToExplain.trim().replace(/;\s*$/, '');
          const tempTabId = `${tabId}::explain::${Date.now()}`;
          try {
            if (dialect === 'mssql') {
              await api.query.execute({
                tabId: tempTabId,
                connectionId: tab.connectionId,
                database: tab.database ?? undefined,
                sql: 'SET SHOWPLAN_XML ON;',
                rowLimit: 100,
              });
              const out = await api.query.execute({
                tabId: tempTabId,
                connectionId: tab.connectionId,
                database: tab.database ?? undefined,
                sql: cleanSql,
                rowLimit: 100,
              });
              const errMsg = out.messages.find((m) => m.level === 'error');
              if (errMsg) throw new Error(errMsg.text);
              const xmlRaw = String(out.resultSets[0]?.rows[0]?.[0] ?? '');
              plan = normalizeExplainResult('mssql', xmlRaw, out.totalElapsedMs);
            } else if (dialect === 'postgres') {
              const out = await api.query.execute({
                tabId: tempTabId,
                connectionId: tab.connectionId,
                database: tab.database ?? undefined,
                sql: `EXPLAIN (FORMAT JSON) ${cleanSql}`,
                rowLimit: 100,
              });
              const errMsg = out.messages.find((m) => m.level === 'error');
              if (errMsg) throw new Error(errMsg.text);
              const rawCell = out.resultSets[0]?.rows[0]?.[0];
              const jsonText =
                typeof rawCell === 'string' ? rawCell : JSON.stringify(rawCell ?? []);
              plan = normalizeExplainResult('postgres', jsonText, out.totalElapsedMs);
            } else {
              const prefix = dialect === 'sqlite' ? 'EXPLAIN QUERY PLAN' : 'EXPLAIN';
              const out = await api.query.execute({
                tabId: tempTabId,
                connectionId: tab.connectionId,
                database: tab.database ?? undefined,
                sql: `${prefix} ${cleanSql}`,
                rowLimit: 500,
              });
              const errMsg = out.messages.find((m) => m.level === 'error');
              if (errMsg) throw new Error(errMsg.text);
              const rs = out.resultSets[0];
              plan = normalizeExplainResult(
                dialect,
                {
                  columns: rs?.columns.map((c) => c.name) ?? [],
                  rows: rs?.rows ?? [],
                },
                out.totalElapsedMs
              );
            }
          } finally {
            void api.query.closeTabSession(tempTabId).catch(() => undefined);
          }
        }
        set((s) => ({
          tabs: s.tabs.map((t) => {
            if (t.id !== tabId) return t;
            const nextRts = (t.resultTabs ?? []).map((rt) =>
              rt.id === rtId
                ? { ...rt, isRunning: false, explainPlan: plan, activeSubView: 'plan' as const }
                : rt
            );
            return {
              ...t,
              isRunning: false,
              explainPlan: plan,
              activeSubView: 'plan',
              resultTabs: nextRts,
            };
          }),
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const errRes: QueryExecutionResult = {
          resultSets: [],
          messages: [{ level: 'error', text: msg, timestamp: new Date().toISOString() }],
          totalAffectedRows: 0,
          totalElapsedMs: 0,
          hasOpenTransaction: tab.hasOpenTransaction,
        };
        set((s) => ({
          tabs: s.tabs.map((t) => {
            if (t.id !== tabId) return t;
            const nextRts = (t.resultTabs ?? []).map((rt) =>
              rt.id === rtId
                ? { ...rt, isRunning: false, result: errRes, activeSubView: 'messages' as const }
                : rt
            );
            return {
              ...t,
              isRunning: false,
              result: errRes,
              activeSubView: 'messages',
              resultTabs: nextRts,
            };
          }),
        }));
      }
    },

    async cancelTabQuery(tabId: string): Promise<void> {
      const tab = get().tabs.find((t) => t.id === tabId);
      if (!tab || !tab.isRunning) return;
      await getApi().query.cancel(tab.id);
    },

    async runMultiTargetQuery(opts): Promise<void> {
      const targetId = get().activeTabId;
      if (!targetId) return;
      await get().runMultiTargetQueryForTab(targetId, opts);
    },

    async runMultiTargetQueryForTab(tabId, opts): Promise<void> {
      const state = get();
      const tab = state.tabs.find((t) => t.id === tabId);
      if (!tab || tab.isRunning || opts.targets.length === 0) {
        return;
      }

      const mode = opts.mode ?? 'smart';
      const primaryConn =
        state.connections.find((c) => c.id === (tab.connectionId ?? opts.targets[0].connectionId)) ??
        null;
      let sqlToRun = tab.sql;
      let selectionStartLine = 1;

      const explicitRange =
        opts.explicitRange && opts.explicitRange.to > opts.explicitRange.from
          ? opts.explicitRange
          : mode !== 'all' && tab.selection && tab.selection.to > tab.selection.from
            ? tab.selection
            : null;

      if (opts?.overrideSql && opts.overrideSql.trim().length > 0) {
        sqlToRun = opts.overrideSql;
      } else if (explicitRange) {
        const slice = tab.sql.slice(explicitRange.from, explicitRange.to);
        if (slice.trim().length > 0) {
          sqlToRun = slice;
          selectionStartLine = tab.sql.slice(0, explicitRange.from).split('\n').length;
        }
      } else if (mode === 'smart') {
        const effectiveCursor = opts.cursorOffset ?? tab.cursorOffset;
        if (effectiveCursor !== undefined) {
          const stmts = extractSqlStatementsWithRanges(
            tab.sql,
            primaryConn?.dialect ?? 'mssql'
          );
          if (stmts.length > 1) {
            const hit = findStatementAtOffset(stmts, effectiveCursor, tab.sql);
            if (hit && hit.sql.trim().length > 0) {
              sqlToRun = hit.sql;
              selectionStartLine = hit.startLine;
            }
          }
        }
      }

      if (!sqlToRun.trim()) {
        return;
      }

      const uniqueTargets: MultiDbTargetSpec[] = [];
      const seenKeys = new Set<string>();
      for (const item of opts.targets) {
        const k = `${item.connectionId}::${item.database}`;
        if (!seenKeys.has(k)) {
          seenKeys.add(k);
          uniqueTargets.push(item);
        }
      }

      const existingResultTabs = tab.resultTabs ?? [];
      let seqCursor = Math.max(
        tab.nextResultSeq ?? 1,
        existingResultTabs.reduce((m, r) => Math.max(m, r.seq), 0) + 1
      );

      const distinctConnCount = new Set(uniqueTargets.map((u) => u.connectionId)).size;
      const targetTabSpecs = uniqueTargets.map((u) => {
        const conn = state.connections.find((c) => c.id === u.connectionId);
        const label =
          distinctConnCount > 1
            ? `${conn?.name ?? u.connectionId} / ${u.database}`
            : u.database || conn?.name || 'DB';
        return {
          spec: u,
          conn,
          label,
          resultTabId: nextResultTabId(),
          seq: seqCursor++,
        };
      });

      const compareTabId = uniqueTargets.length >= 2 ? nextResultTabId() : null;
      const compareSeq = compareTabId ? seqCursor++ : seqCursor;

      const runStartedAt = Date.now();
      const placeholderTabs: QueryResultTabItem[] = [
        ...existingResultTabs,
        ...targetTabSpecs.map((ts) => ({
          id: ts.resultTabId,
          seq: ts.seq,
          title: ts.label,
          pinned: false,
          isRunning: true,
          runStartedAt,
          activeSubView: 'results' as const,
          result: null,
          lastRunRequest: {
            sql: sqlToRun,
            selectionStartLine,
            title: ts.label,
            connectionId: ts.spec.connectionId,
            database: ts.spec.database,
          },
        })),
        ...(compareTabId
          ? [
              {
                id: compareTabId,
                seq: compareSeq,
                title: `Compare (${uniqueTargets.length} DB)`,
                pinned: false,
                isRunning: true,
                runStartedAt,
                activeSubView: 'results' as const,
                result: null,
              },
            ]
          : []),
      ];

      const activeFocusResultId = compareTabId ?? targetTabSpecs[0].resultTabId;

      set((s) => {
        const nextDisc = { ...s.disconnectedConnectionIds };
        for (const u of uniqueTargets) {
          delete nextDisc[u.connectionId];
        }
        return {
          disconnectedConnectionIds: nextDisc,
          fkPeek: null,
          tabs: s.tabs.map((t) =>
            t.id === tab.id
              ? {
                  ...t,
                  isRunning: true,
                  runStartedAt,
                  resultsHidden: false,
                  resultTabs: placeholderTabs,
                  activeResultTabId: activeFocusResultId,
                  nextResultSeq: seqCursor,
                }
              : t
          ),
        };
      });

      const api = getApi();
      const outcomes: MultiDbTargetOutcome[] = await Promise.all(
        targetTabSpecs.map(async (ts, idx): Promise<MultiDbTargetOutcome> => {
          const ephemeralTabId = `${tab.id}::multidb::${idx}::${Date.now()}`;
          try {
            const res = await api.query.execute({
              tabId: ephemeralTabId,
              connectionId: ts.spec.connectionId,
              database: ts.spec.database || undefined,
              sql: sqlToRun,
              selectionStartLine,
              rowLimit: tab.rowLimit,
              queryTimeoutMs: get().queryTimeoutMs,
            });
            const errMsg = res.messages.find((m) => m.level === 'error');
            const hasErrors = Boolean(errMsg);
            const subView: 'results' | 'messages' =
              hasErrors || res.resultSets.length === 0 ? 'messages' : 'results';

            set((s) => ({
              tabs: s.tabs.map((t) => {
                if (t.id !== tab.id) return t;
                return {
                  ...t,
                  resultTabs: (t.resultTabs ?? []).map((rt) =>
                    rt.id === ts.resultTabId
                      ? { ...rt, isRunning: false, result: res, activeSubView: subView }
                      : rt
                  ),
                };
              }),
            }));

            return {
              targetKey: `${ts.spec.connectionId}::${ts.spec.database}`,
              label: ts.label,
              connectionId: ts.spec.connectionId,
              connectionName: ts.conn?.name ?? ts.spec.connectionId,
              database: ts.spec.database,
              dialect: ts.conn?.dialect ?? 'mssql',
              environment: ts.conn?.environment,
              elapsedMs: res.totalElapsedMs,
              affectedRows: res.totalAffectedRows,
              resultSet: res.resultSets[0] ?? null,
              error: errMsg?.text,
            };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const errResult: QueryExecutionResult = {
              resultSets: [],
              messages: [
                {
                  level: 'error',
                  text: msg,
                  timestamp: new Date().toISOString(),
                },
              ],
              totalAffectedRows: 0,
              totalElapsedMs: 0,
              hasOpenTransaction: false,
            };

            set((s) => ({
              tabs: s.tabs.map((t) => {
                if (t.id !== tab.id) return t;
                return {
                  ...t,
                  resultTabs: (t.resultTabs ?? []).map((rt) =>
                    rt.id === ts.resultTabId
                      ? {
                          ...rt,
                          isRunning: false,
                          result: errResult,
                          activeSubView: 'messages' as const,
                        }
                      : rt
                  ),
                };
              }),
            }));

            return {
              targetKey: `${ts.spec.connectionId}::${ts.spec.database}`,
              label: ts.label,
              connectionId: ts.spec.connectionId,
              connectionName: ts.conn?.name ?? ts.spec.connectionId,
              database: ts.spec.database,
              dialect: ts.conn?.dialect ?? 'mssql',
              environment: ts.conn?.environment,
              elapsedMs: 0,
              affectedRows: 0,
              resultSet: null,
              error: msg,
            };
          } finally {
            try {
              await api.query.closeTabSession(ephemeralTabId);
            } catch {
              // Ignore teardown error
            }
          }
        })
      );

      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== tab.id) return t;
          const nextResultTabs = (t.resultTabs ?? []).map((rt) =>
            rt.id === compareTabId
              ? {
                  ...rt,
                  isRunning: false,
                  multiDbComparison: {
                    outcomes,
                    sqlSnippet: sqlToRun,
                  },
                }
              : rt
          );
          const firstFinished =
            nextResultTabs.find((rt) => rt.id === targetTabSpecs[0].resultTabId)?.result ??
            t.result;
          return {
            ...t,
            isRunning: false,
            resultsHidden: false,
            resultTabs: nextResultTabs,
            result: firstFinished,
          };
        }),
      }));
    },

    async cancelActiveQuery(): Promise<void> {
      const tab = get().tabs.find((t) => t.id === get().activeTabId);
      if (!tab || !tab.isRunning) return;
      await getApi().query.cancel(tab.id);
    },

    async closeTab(
      tabId: string,
      opts?: { forceRollback?: boolean; forceDiscard?: boolean }
    ): Promise<{
      closed: boolean;
      requiresTransactionConfirm?: boolean;
      requiresUnsavedConfirm?: boolean;
    }> {
      const tab = get().tabs.find((t) => t.id === tabId);
      if (!tab) return { closed: true };

      if (tab.hasOpenTransaction && !opts?.forceRollback) {
        set({ pendingTxCloseTabId: tabId });
        return { closed: false, requiresTransactionConfirm: true };
      }

      if (hasUnsavedTabChanges(tab) && !opts?.forceDiscard && !opts?.forceRollback) {
        set({ pendingUnsavedCloseTabId: tabId });
        return { closed: false, requiresUnsavedConfirm: true };
      }

      if (!tab.tabType || tab.tabType === 'query') {
        clearResultGridStatesForPrefix(`${tabId}::`);
        try {
          await getApi().query.closeTabSession(tabId);
        } catch {
          // Ignore session teardown failure on dead socket so tab still closes cleanly
        }
      }

      const remaining = get().tabs.filter((t) => t.id !== tabId);
      const state = get();
      const reconciled = reconcileGroups(remaining, state);

      set((s) => ({
        ...reconciled,
        pendingTxCloseTabId: s.pendingTxCloseTabId === tabId ? null : s.pendingTxCloseTabId,
        pendingUnsavedCloseTabId:
          s.pendingUnsavedCloseTabId === tabId ? null : s.pendingUnsavedCloseTabId,
        pendingCloseAfterVaultSaveTabId:
          s.pendingCloseAfterVaultSaveTabId === tabId
            ? null
            : s.pendingCloseAfterVaultSaveTabId,
      }));
      persistDrafts(reconciled.tabs, true);
      return { closed: true };
    },

    async saveAndCloseTab(tabId: string): Promise<void> {
      const state = get();
      const tab = state.tabs.find((t) => t.id === tabId);
      if (!tab) return;

      get().setActiveTab(tabId);
      set({ pendingUnsavedCloseTabId: null });

      if (!tab.tabType || tab.tabType === 'query') {
        if (tab.savedQueryId || tab.filePath) {
          await get().triggerPrimarySave();
          const refreshedTab = get().tabs.find((t) => t.id === tabId);
          if (refreshedTab && !refreshedTab.isDirty && !hasDirtyResultGridForTab(tabId)) {
            await get().closeTab(tabId, { forceDiscard: true });
          }
          return;
        }
        set({ pendingCloseAfterVaultSaveTabId: tabId });
        get().openSaveToVaultModal(tabId);
      }
    },

    dismissPendingTxClose(): void {
      set({
        pendingTxCloseTabId: null,
        pendingTxTargetChange: null,
        pendingUnsavedCloseTabId: null,
      });
    },

    dismissUnsavedClose(): void {
      set({
        pendingUnsavedCloseTabId: null,
        pendingCloseAfterVaultSaveTabId: null,
      });
    },

    requestAppClose(): boolean {
      const hasBlockingWork = get().tabs.some(
        (t) => hasUnsavedTabChanges(t) || Boolean(t.hasOpenTransaction)
      );
      if (hasBlockingWork) {
        set({ pendingAppCloseConfirm: true });
        return false;
      }
      return true;
    },

    dismissAppCloseConfirm(): void {
      set({ pendingAppCloseConfirm: false });
    },

    async openSqlFromDisk(): Promise<void> {
      const opened = await getApi().files.openSql();
      if (!opened) return;
      get().openNewTab({
        title: fileNameFromPath(opened.filePath),
        sql: normalizeSqlEol(opened.content),
        filePath: opened.filePath,
      });
    },

    async saveActiveSqlToDisk(saveAs = false): Promise<void> {
      const state = get();
      const tab = state.tabs.find((t) => t.id === state.activeTabId);
      if (!tab || (tab.tabType && tab.tabType !== 'query')) return;

      const savedPath = await getApi().files.saveSql({
        filePath: saveAs ? null : tab.filePath,
        content: tab.sql,
      });
      if (!savedPath) return;

      const nextTabs = state.tabs.map((t) =>
        t.id === tab.id
          ? {
              ...t,
              filePath: savedPath,
              title: tab.savedQueryId ? t.title : fileNameFromPath(savedPath),
              isDirty: false,
            }
          : t
      );
      set({ tabs: nextTabs });
      persistDrafts(nextTabs, true);
    },

    async triggerPrimarySave(targetTabId?: string): Promise<void> {
      const state = get();
      const resolvedTabId = targetTabId ?? state.activeTabId;
      const tab = state.tabs.find((t) => t.id === resolvedTabId);
      if (!tab || (tab.tabType && tab.tabType !== 'query')) return;

      const safeConnectionId =
        tab.connectionId && state.connections.some((c) => c.id === tab.connectionId)
          ? tab.connectionId
          : null;

      // 1. If already saved in DBVolt's internal Query Vault -> instant silent update!
      if (tab.savedQueryId) {
        const existing = state.savedQueries.find((q) => q.id === tab.savedQueryId);
        const saved = await saveVaultQueryWithFallback(getApi(), {
          id: tab.savedQueryId,
          title: existing?.title ?? tab.title.replace(/\.sql$/i, ''),
          collection: existing?.collection,
          sql: tab.sql,
          connectionId: safeConnectionId,
          database: tab.database,
          pinned: existing?.pinned,
        });
        const refreshed = await listVaultQueriesWithFallback(getApi());
        const nextTabs = get().tabs.map((t) =>
          t.id === tab.id
            ? { ...t, savedQueryId: saved.id, title: saved.title, isDirty: false }
            : t
        );
        set({
          savedQueries: refreshed,
          tabs: nextTabs,
          lastVaultSaveFlash: Date.now(),
        });
        persistDrafts(nextTabs, true);
        return;
      }

      // 2. If opened from an external disk .sql file -> update that file in place
      if (tab.filePath) {
        if (tab.id !== state.activeTabId) {
          set({ activeTabId: tab.id });
        }
        await get().saveActiveSqlToDisk(false);
        return;
      }

      // 3. New draft -> open sleek internal Save to Query Vault modal (NO OS folder picker!)
      get().openSaveToVaultModal(tab.id);
    },

    openSaveToVaultModal(tabId): void {
      const state = get();
      const targetId = tabId ?? state.activeTabId;
      const tab = state.tabs.find((t) => t.id === targetId);
      if (!tab || (tab.tabType && tab.tabType !== 'query')) return;
      const existing = tab.savedQueryId
        ? state.savedQueries.find((q) => q.id === tab.savedQueryId) ?? null
        : null;
      set({
        ...closedModalsState(),
        vaultSaveModal: {
          open: true,
          tabId: tab.id,
          editingItem: existing,
          suggestedTitle: existing?.title ?? inferSmartQueryTitle(tab.title, tab.sql),
          initialCollection: existing?.collection ?? '',
        },
      });
    },

    openEditVaultItemModal(item: SavedQueryItem): void {
      set({
        vaultSaveModal: {
          open: true,
          tabId: null,
          editingItem: item,
          suggestedTitle: item.title,
          initialCollection: item.collection ?? '',
        },
      });
    },

    closeVaultSaveModal(): void {
      set({
        pendingCloseAfterVaultSaveTabId: null,
        vaultSaveModal: {
          open: false,
          tabId: null,
          editingItem: null,
          suggestedTitle: '',
          initialCollection: '',
        },
      });
    },

    async confirmSaveToVault(args: {
      title: string;
      collection?: string;
    }): Promise<SavedQueryItem | null> {
      const state = get();
      const { tabId, editingItem } = state.vaultSaveModal;
      const cleanTitle = args.title.trim();
      if (!cleanTitle) return null;

      if (tabId) {
        const tab = state.tabs.find((t) => t.id === tabId);
        if (!tab) return null;
        const safeConnectionId =
          tab.connectionId && state.connections.some((c) => c.id === tab.connectionId)
            ? tab.connectionId
            : null;
        const saved = await saveVaultQueryWithFallback(getApi(), {
          id: editingItem?.id ?? tab.savedQueryId ?? undefined,
          title: cleanTitle,
          collection: args.collection?.trim() || undefined,
          sql: tab.sql,
          connectionId: safeConnectionId,
          database: tab.database,
          pinned: editingItem?.pinned,
        });
        const refreshed = await listVaultQueriesWithFallback(getApi());
        const nextTabs = get().tabs.map((t) =>
          t.id === tab.id
            ? {
                ...t,
                savedQueryId: saved.id,
                title: saved.title,
                isDirty: false,
              }
            : t
        );
        const shouldAutoClose = get().pendingCloseAfterVaultSaveTabId === tab.id;
        set({
          savedQueries: refreshed,
          tabs: nextTabs,
          lastVaultSaveFlash: Date.now(),
          pendingCloseAfterVaultSaveTabId: null,
          vaultSaveModal: {
            open: false,
            tabId: null,
            editingItem: null,
            suggestedTitle: '',
            initialCollection: '',
          },
        });
        persistDrafts(nextTabs, true);
        if (shouldAutoClose && !hasDirtyResultGridForTab(tab.id)) {
          await get().closeTab(tab.id, { forceDiscard: true });
        }
        return saved;
      }

      if (editingItem) {
        const saved = await saveVaultQueryWithFallback(getApi(), {
          id: editingItem.id,
          title: cleanTitle,
          collection: args.collection?.trim() || undefined,
          sql: editingItem.sql,
          connectionId: editingItem.connectionId,
          database: editingItem.database,
          pinned: editingItem.pinned,
        });
        const refreshed = await listVaultQueriesWithFallback(getApi());
        const nextTabs = get().tabs.map((t) =>
          t.savedQueryId === saved.id ? { ...t, title: saved.title } : t
        );
        set({
          savedQueries: refreshed,
          tabs: nextTabs,
          vaultSaveModal: {
            open: false,
            tabId: null,
            editingItem: null,
            suggestedTitle: '',
            initialCollection: '',
          },
        });
        persistDrafts(nextTabs, true);
        return saved;
      }

      return null;
    },

    openSavedQueryInTab(savedId: string): string | null {
      const state = get();
      const item = state.savedQueries.find((q) => q.id === savedId);
      if (!item) return null;

      const alreadyOpen = state.tabs.find((t) => t.savedQueryId === savedId);
      if (alreadyOpen) {
        get().setActiveTab(alreadyOpen.id);
        return alreadyOpen.id;
      }

      const validConnId =
        item.connectionId && state.connections.some((c) => c.id === item.connectionId)
          ? item.connectionId
          : state.connections[0]?.id ?? null;

      return get().openNewTab({
        title: item.title,
        sql: normalizeSqlEol(item.sql),
        connectionId: validConnId,
        database: item.database,
        savedQueryId: item.id,
      });
    },

    async togglePinSavedQuery(savedId: string): Promise<void> {
      const item = get().savedQueries.find((q) => q.id === savedId);
      if (!item) return;
      await saveVaultQueryWithFallback(getApi(), {
        id: item.id,
        title: item.title,
        collection: item.collection,
        sql: item.sql,
        connectionId: item.connectionId,
        database: item.database,
        pinned: !item.pinned,
      });
      const refreshed = await listVaultQueriesWithFallback(getApi());
      set({ savedQueries: refreshed });
    },

    async duplicateSavedQuery(savedId: string): Promise<SavedQueryItem | null> {
      const item = get().savedQueries.find((q) => q.id === savedId);
      if (!item) return null;
      const saved = await saveVaultQueryWithFallback(getApi(), {
        title: `${item.title} (Copy)`,
        collection: item.collection,
        sql: item.sql,
        connectionId: item.connectionId,
        database: item.database,
        pinned: false,
      });
      const refreshed = await listVaultQueriesWithFallback(getApi());
      set({ savedQueries: refreshed });
      return saved;
    },

    async deleteSavedQuery(savedId: string): Promise<void> {
      await deleteVaultQueryWithFallback(getApi(), savedId);
      const refreshed = await listVaultQueriesWithFallback(getApi());
      const nextTabs = get().tabs.map((t) =>
        t.savedQueryId === savedId ? { ...t, savedQueryId: null } : t
      );
      set({ savedQueries: refreshed, tabs: nextTabs });
      persistDrafts(nextTabs, true);
    },

    async runExplorerObjectScript(args): Promise<void> {
      const sql = await getApi().explorer.scriptObject({
        connectionId: args.connectionId,
        database: args.database,
        schema: args.schema,
        name: args.name,
        kind: args.kind,
        scriptKind: args.scriptKind,
      });
      const tabId = get().openNewTab({
        title: `${args.name}.sql`,
        connectionId: args.connectionId,
        database: args.database,
        sql,
      });
      set({ activeTabId: tabId });
      if (args.autoExecute) {
        await get().runActiveQuery();
      }
    },

    inspectGridRow(info: InspectedRowState, opts?: { openDrawer?: boolean }): void {
      set((s) => ({
        inspectedRow: info,
        inspectorOpen: opts?.openDrawer ? true : s.inspectorOpen,
      }));
    },

    closeInspector(): void {
      set({ inspectorOpen: false });
    },

    async openForeignKeyPeek(args): Promise<void> {
      set({
        fkPeek: {
          connectionId: args.connectionId,
          database: args.database,
          fk: args.fk,
          value: args.value,
          anchor: args.anchor,
          loading: true,
          error: null,
          result: null,
        },
      });
      try {
        const result = await getApi().explorer.peekForeignKeyRow({
          connectionId: args.connectionId,
          database: args.database,
          schema: args.fk.referencedSchema,
          table: args.fk.referencedTable,
          column: args.fk.referencedColumn,
          value: args.value,
        });
        set((s) =>
          s.fkPeek
            ? {
                fkPeek: {
                  ...s.fkPeek,
                  loading: false,
                  result,
                },
              }
            : {}
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        set((s) =>
          s.fkPeek
            ? {
                fkPeek: {
                  ...s.fkPeek,
                  loading: false,
                  error: msg,
                },
              }
            : {}
        );
      }
    },

    closeForeignKeyPeek(): void {
      set({ fkPeek: null });
    },

    async openForeignKeyInNewTab(): Promise<void> {
      const peek = get().fkPeek;
      if (!peek) return;
      const conn = get().connections.find((c) => c.id === peek.connectionId);
      const dialect = conn?.dialect ?? 'postgres';
      const quote = (id: string): string => {
        if (dialect === 'mssql') return `[${id.replace(/\]/g, ']]')}]`;
        if (dialect === 'mysql') return `\`${id.replace(/`/g, '``')}\``;
        return `"${id.replace(/"/g, '""')}"`;
      };
      const tableRef =
        dialect === 'sqlite'
          ? quote(peek.fk.referencedTable)
          : `${quote(peek.fk.referencedSchema)}.${quote(peek.fk.referencedTable)}`;
      const formattedVal =
        typeof peek.value === 'number'
          ? String(peek.value)
          : `'${String(peek.value ?? '').replace(/'/g, "''")}'`;
      const sql = `SELECT *\nFROM ${tableRef}\nWHERE ${quote(peek.fk.referencedColumn)} = ${formattedVal};`;

      set({ fkPeek: null });
      const newId = get().openNewTab({
        title: `${peek.fk.referencedTable} (${String(peek.value)})`,
        connectionId: peek.connectionId,
        database: peek.database,
        sql,
      });
      set({ activeTabId: newId });
      await get().runActiveQuery();
    },

    async clearQueryHistory(): Promise<void> {
      const api = getApi();
      if (api.history) {
        await api.history.clear();
      }
      set({ queryHistory: [] });
    },

    replaceSqlInTab(source: VisualQuerySource, sql: string): boolean {
      const tab = get().tabs.find((t) => t.id === source.tabId);
      const end = source.from + source.sql.length;
      if (!tab || tab.sql.slice(source.from, end) !== source.sql) return false;
      const rest = tab.sql.slice(end);
      const next = /^\s*;/.test(rest) ? sql.replace(/;\s*$/, '') : sql;
      get().updateTabSql(tab.id, tab.sql.slice(0, source.from) + next + rest);
      return true;
    },

    insertSqlIntoActiveTab(sql: string): void {
      const state = get();
      const activeId = state.activeTabId;
      const activeTab = state.tabs.find(
        (t) => t.id === activeId && t.tabType === 'query'
      );
      if (!activeTab) {
        state.openNewTab({ sql });
        return;
      }
      const nextSql = activeTab.sql.trim()
        ? `${activeTab.sql.replace(/\s+$/, '')}\n\n${sql}`
        : sql;
      state.updateTabSql(activeTab.id, nextSql);
    },
  };
  });
}

let singletonStore: StoreApi<WorkspaceState> | null = null;

export function getWorkspaceStore(): StoreApi<WorkspaceState> {
  if (!singletonStore) {
    singletonStore = createWorkspaceStore();
  }
  return singletonStore;
}

export function useWorkspaceStore<T>(selector: (state: WorkspaceState) => T): T {
  return useStore(getWorkspaceStore(), selector);
}
