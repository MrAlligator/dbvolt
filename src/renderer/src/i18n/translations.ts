import type { UiLanguage } from '../../../shared/types';

export interface TranslationDictionary {
  // Topbar
  newConnection: string;
  newQuery: string;
  openScript: string;
  saveScript: string;
  saveScriptAs: string;
  moreActions: string;
  exportFirstCsv: string;
  exportFirstJson: string;
  toggleInspector: string;
  toggleSidebar: string;
  cycleTheme: string;
  openSettings: string;
  minimizeWindow: string;
  maximizeWindow: string;
  restoreWindow: string;
  closeWindow: string;

  // Settings Modal
  settingsTitle: string;
  settingsSubtitle: string;
  appearanceSection: string;
  themeMidnight: string;
  themeMidnightDesc: string;
  themeOcean: string;
  themeOceanDesc: string;
  themeDaylight: string;
  themeDaylightDesc: string;
  themeNord: string;
  themeNordDesc: string;
  themeMonokai: string;
  themeMonokaiDesc: string;
  themeWarmPaper: string;
  themeWarmPaperDesc: string;
  editorFontSection: string;
  editorFontDesc: string;
  editorTabSizeSection: string;
  editorTabSizeHint: string;
  editorWordWrapToggle: string;
  editorWordWrapHint: string;
  editorAutoCloseToggle: string;
  editorAutoCloseHint: string;
  gridNullDisplaySection: string;
  gridNullDisplayDesc: string;
  gridDensitySection: string;
  gridDensityCompact: string;
  gridDensityStandard: string;
  gridDensityComfortable: string;
  gridWordWrapDefaultToggle: string;
  gridWordWrapDefaultHint: string;
  safetyGuardToggle: string;
  safetyGuardHint: string;
  prefsPortabilitySection: string;
  prefsPortabilityDesc: string;
  exportPrefsBtn: string;
  importPrefsBtn: string;
  resetPrefsBtn: string;
  prefsExportedMsg: string;
  prefsImportedMsg: string;
  prefsImportErrorMsg: string;
  prefsResetMsg: string;
  updatesTab: string;
  updateStatusSection: string;
  updateStatusDesc: string;
  updateCheckNowBtn: string;
  updateInstallNowBtn: string;
  updateAutoDownloadLabel: string;
  updateChannelSection: string;
  updateChannelDesc: string;
  updateChannelStable: string;
  updateChannelBeta: string;
  updateSafetyNote: string;
  aboutSectionTitle: string;
  aboutCopyInfoBtn: string;
  aboutCopiedInfoMsg: string;
  restoreStartupToggle: string;
  restoreStartupHint: string;
  gridDateFormatSection: string;
  gridDateFormatDesc: string;
  gridDateRaw: string;
  gridDateIso: string;
  gridDateLocal: string;
  queryTimeoutSection: string;
  queryTimeoutDesc: string;
  queryTimeoutNone: string;
  editorBgSection: string;
  editorBgDesc: string;
  editorBgFollowTheme: string;
  editorBgCustomLabel: string;
  editorBgImagePickBtn: string;
  editorBgImageRemoveBtn: string;
  editorBgImageOpacityLabel: string;
  editorBgImageTooLargeMsg: string;
  editorBgImageReadErrorMsg: string;
  languageSection: string;
  languageDesc: string;
  fontSizeSection: string;
  fontSizeDesc: string;
  fontCompact: string;
  fontDefault: string;
  fontLarge: string;
  fontXLarge: string;
  shortcutZoom: string;
  shortcutsSection: string;
  shortcutRun: string;
  shortcutRunNewResult: string;
  shortcutNewTab: string;
  shortcutCloseTab: string;
  shortcutOpenSave: string;
  shortcutTogglePanels: string;
  runInNewResultTab: string;
  pinResultTabHint: string;
  unpinResultTabHint: string;
  closeResultTabHint: string;
  done: string;

  // Explorer
  connectionsHeader: string;
  collapseAll: string;
  refreshConnections: string;
  filterPlaceholder: string;
  toggleFilter: string;
  searchModeSimilar: string;
  searchModeSimilarHint: string;
  searchModeExact: string;
  searchModeExactHint: string;
  searchMatchCaseHint: string;
  clearSearchBtn: string;
  noConnectionsTitle: string;
  noConnectionsHint: string;
  addConnectionBtn: string;
  connecting: string;
  loadingSchemas: string;
  loadingObjects: string;
  noMatchingObjects: string;
  categoryTables: string;
  categoryViews: string;
  categoryProcedures: string;
  categoryFunctions: string;
  categoryTriggers: string;
  emptyCategory: string;
  treeDatabasesGroup: string;
  treeLinkedServersGroup: string;
  treeNoLinkedServers: string;
  treeDefaultCatalogLabel: string;
  ctxTestLinkedServer: string;
  ctxTestLinkedServerOk: string;
  ctxQueryViaOpenQuery: string;
  ctxInspectLinkedServer: string;
  ctxNewLinkedServerSql: string;
  ctxAddLinkedServerModal: string;
  ctxDropLinkedServer: string;
  ctxCopyFourPartName: string;
  ctxSelectTop100Linked: string;
  linkedModalTitle: string;
  linkedModalSubtitle: string;
  linkedAliasLabel: string;
  linkedAliasPlaceholder: string;
  linkedProviderLabel: string;
  linkedProviderInstalledBadge: string;
  linkedHostLabel: string;
  linkedHostPlaceholder: string;
  linkedDefaultCatalogLabel: string;
  linkedProviderStringLabel: string;
  linkedAuthModeLabel: string;
  linkedAuthRemoteCreds: string;
  linkedAuthSelfImpersonate: string;
  linkedAuthNoSecurity: string;
  linkedRemoteUserLabel: string;
  linkedRemotePassLabel: string;
  linkedEnableRpcCheck: string;
  linkedTestAfterCreateCheck: string;
  linkedCreateFdwExtCheck: string;
  linkedShowSqlPreview: string;
  linkedHideSqlPreview: string;
  linkedOpenInEditorBtn: string;
  linkedCreateBtn: string;
  linkedCreatingBtn: string;
  linkedCreatedToast: string;
  linkedCreatedTestWarnToast: string;
  treeAdministerGroup: string;
  treeSystemInfoGroup: string;
  treeSessionManager: string;
  treeLockManager: string;
  treeJobsEvents: string;
  treeServerProperties: string;
  treeEncodings: string;
  treeCollations: string;
  treeExtensionsPg: string;
  treeAvailableExtensionsPg: string;
  treeServerConfigsMssql: string;
  treeStorageEnginesMysql: string;
  treePluginsMysql: string;
  treeCompileOptionsSqlite: string;
  treeDatabaseOverview: string;
  diagFilterPlaceholder: string;
  selectTop1000: string;
  scriptAsCreate: string;
  scriptAsInsert: string;
  scriptAsSelect: string;
  openObjectDetails: string;
  editTableStructureMenu: string;
  ctxNewQueryHere: string;
  ctxUseInActiveTab: string;
  ctxCreateDatabase: string;
  ctxCreateDatabaseTitle: string;
  ctxCreateDatabaseNamePlaceholder: string;
  ctxNewTableSql: string;
  ctxNewViewSql: string;
  ctxNewProcedureSql: string;
  ctxNewFunctionSql: string;
  ctxCopyName: string;
  ctxRefreshNode: string;
  ctxConfirmDeleteConn: string;
  ctxPin: string;
  ctxUnpin: string;
  ctxPinnedSection: string;
  ctxDefaultBadge: string;
  ctxSetDefaultDb: string;
  ctxClearDefaultDb: string;
  ctxCopyPlainName: string;
  ctxCopyQuotedName: string;
  ctxCopyQualifiedName: string;
  ctxCopyAllColumns: string;
  ctxCopyConnInfo: string;
  ctxCopyConnUrl: string;
  ctxCopyHostDbJson: string;
  ctxBrowseObjects: string;
  ctxCreateSchema: string;
  ctxExecuteSqlFile: string;
  ctxSearchInTree: string;
  ctxExportDataDict: string;
  ctxExportDbStructure: string;
  ctxViewData: string;
  ctxViewDdl: string;
  ctxViewStructure: string;
  ctxRenameTable: string;
  ctxGenerateModel: string;
  ctxGenerateSqlMenu: string;
  ctxCopyGeneratedSqlMenu: string;
  ctxExportDataMenu: string;
  ctxExportSqlInsert: string;
  ctxExportStructureSql: string;
  ctxCloneTableEmpty: string;
  ctxCloneTableWithData: string;
  ctxMoreDangerMenu: string;
  ctxTruncateTable: string;
  ctxDropObject: string;
  ctxUseFullMenu: string;
  ctxExpandFolder: string;
  ctxCollapseFolder: string;
  ctxOpenDiagInQueryTab: string;
  ctxCopyDiagSql: string;
  ctxFilterByColumn: string;
  ctxDisconnect: string;
  ctxConfirmDisconnectTx: string;
  ctxMoveToGroup: string;
  ctxNewGroup: string;
  ctxNewGroupPromptTitle: string;
  ctxGroupPlaceholder: string;
  ctxRemoveFromGroup: string;
  ctxEnvironmentTag: string;
  ctxEnvNone: string;
  ctxEnvLocal: string;
  ctxEnvDev: string;
  ctxEnvStaging: string;
  ctxEnvProduction: string;
  locateActiveTab: string;
  catalogMatchesTitle: string;
  indexUnloadedDbsBtn: string;
  indexingCatalogProgress: string;
  exportingProgress: string;
  exportCompletedMsg: string;
  exportCappedWarningMsg: string;
  disconnectedMsg: string;
  connGroupLabel: string;
  connEnvironmentLabel: string;
  prodSqlPreviewWarning: string;

  // Query Vault (Built-in Internal SQL Storage)
  explorerNavTab: string;
  queryVaultNavTab: string;
  saveToVaultBtn: string;
  savedToVaultToast: string;
  saveToVaultModalTitle: string;
  editVaultItemTitle: string;
  vaultScriptNameLabel: string;
  vaultScriptNamePlaceholder: string;
  vaultCollectionLabel: string;
  vaultCollectionPlaceholder: string;
  vaultTargetContextLabel: string;
  vaultSearchPlaceholder: string;
  vaultFilterAll: string;
  vaultFilterPinned: string;
  vaultEmptyTitle: string;
  vaultEmptyHint: string;
  vaultSaveActiveBtn: string;
  vaultOpenInTab: string;
  vaultInsertIntoEditor: string;
  vaultRenameOrTag: string;
  vaultExportDiskSql: string;
  exportScriptToDiskMenu: string;
  saveCopyToVaultMenu: string;

  // Object Detail Tabs (DBX-style Data Grid, Structure Designer, Routine Editor & Preview Modal)
  objSectionData: string;
  objEditStructure: string;
  objColumnsPicker: string;
  objTableInfoDdl: string;
  objDefinition: string;
  objOpenInSqlTab: string;
  objColumnsCountUnit: string;
  objWherePlaceholder: string;
  objOrderByPlaceholder: string;
  objVirtualKey: string;
  objVirtualKeyHint: string;
  objRefresh: string;
  objAddRow: string;
  objDeleteRow: string;
  objSetNull: string;
  objDiscardChanges: string;
  objPreviewAndApply: string;
  objTotalRowsPrefix: string;
  objCountTotalRows: string;
  objCountingRows: string;
  objExportBtn: string;
  objExportCsv: string;
  objExportJson: string;
  objSelectAllCols: string;
  objResetCols: string;
  objSearchColumns: string;
  objNoPkBanner: string;
  objViewReadOnlyBanner: string;
  objDirtyReloadConfirm: string;
  objAddColumn: string;
  objColNameHeader: string;
  objColTypeHeader: string;
  objColLengthHeader: string;
  objColNullableHeader: string;
  objColPkHeader: string;
  objColDefaultHeader: string;
  objColCommentHeader: string;
  objColAdvancedHeader: string;
  objColKeyHeader: string;
  objColExtraHeader: string;
  objColActionsHeader: string;
  objInsertColBelow: string;
  objDuplicateCol: string;
  objDropColumn: string;
  objRestoreColumn: string;
  objAutoIncrementLabel: string;
  objStructTabDdl: string;
  objStructTabColumns: string;
  objStructTabIndexes: string;
  objStructTabForeignKeys: string;
  objDensityCompact: string;
  objDensityComfortable: string;
  objSearchColComment: string;
  objSqlPreviewPanel: string;
  objNoChanges: string;
  objApplyChangesBtn: string;
  objIndexNameHeader: string;
  objIndexColsHeader: string;
  objIndexTypeHeader: string;
  objIndexUniqueHeader: string;
  objFkNameHeader: string;
  objFkSourceColHeader: string;
  objFkTargetTableHeader: string;
  objFkTargetColHeader: string;
  objEditCommentTitle: string;
  objNewBadge: string;
  objModifiedBadge: string;
  objDropBadge: string;
  objSqliteAlterHint: string;
  objCopySql: string;
  objCopiedSql: string;
  objReloadDefinition: string;
  objPreviewTitle: string;
  objPreviewSubtitle: string;
  objMysqlDdlWarning: string;
  objExecuteChanges: string;
  objExecutingChanges: string;
  objChangesApplied: string;

  // Tabs & Uncommitted Transaction Dialog
  txOpenBadge: string;
  emptyWorkspaceTitle: string;
  emptyWorkspaceSubtitle: string;
  uncommittedTxTitle: string;
  uncommittedTxCloseBody: string;
  uncommittedTxSwitchBody: string;
  cancel: string;
  rollbackAndClose: string;
  rollbackAndSwitch: string;

  // SQL Editor Toolbar
  runQuery: string;
  runSelection: string;
  runCurrentQuery: string;
  runAllQueries: string;
  runThisStatementTooltip: string;
  closeResultsBtn: string;
  showResultsBtn: string;
  dismissResultSetTooltip: string;
  formatSqlBtn: string;
  formatStyleSection: string;
  formatStyleStandard: string;
  formatStyleStandardDesc: string;
  formatStyleCompact: string;
  formatStyleCompactDesc: string;
  formatStyleRiver: string;
  formatStyleRiverDesc: string;
  autoFormatSqlToggle: string;
  autoFormatSqlHint: string;
  autoAliasToggle: string;
  autoAliasHint: string;
  shortcutFormatSql: string;
  sqlIssueSingular: string;
  sqlIssuePlural: string;
  cancelQuery: string;
  selectConnectionPlaceholder: string;
  selectDatabasePlaceholder: string;
  rowLimitLabel: string;
  rowsUnit: string;
  noLimit: string;

  // Results & Messages
  resultsTab: string;
  messagesTab: string;
  affectedLabel: string;
  recordInspectorBtn: string;
  hideInspectorBtn: string;
  executingBatch: string;
  emptyResultsPrompt: string;
  noTabularResults: string;
  zeroRowsReturned: string;
  cappedAtLimit: string;
  noServerMessages: string;
  lineLabel: string;

  // Record Inspector & Foreign Key Peek
  recordInspectorTitle: string;
  rowLabel: string;
  filterColumnsPlaceholder: string;
  openInTab: string;
  loadingReferencedRow: string;
  noReferencedRow: string;

  // Connection Modal
  chooseEngineTitle: string;
  chooseEngineSubtitle: string;
  searchEnginePlaceholder: string;
  relationalCategory: string;
  tabConnection: string;
  tabTlsSsl: string;
  tabAdvanced: string;
  urlOptionalLabel: string;
  parseUrlTooltip: string;
  generatedUrlLabel: string;
  copyUrlTooltip: string;
  nameShortLabel: string;
  nameAutoPlaceholder: string;
  typeShortLabel: string;
  changeEngineTooltip: string;
  colorShortLabel: string;
  hostShortLabel: string;
  userShortLabel: string;
  databaseShortLabel: string;
  optionalPlaceholder: string;
  savePasswordCheck: string;
  showPasswordTooltip: string;
  hidePasswordTooltip: string;
  backBtn: string;
  testShortBtn: string;
  saveAndConnectBtn: string;
  tlsTabDescription: string;
  dpapiSecurityNote: string;
  editConnectionTitle: string;
  newConnectionTitle: string;
  databaseEngine: string;
  connectionName: string;
  sqliteFileLabel: string;
  browseFile: string;
  readOnlyMode: string;
  hostInstanceLabel: string;
  portLabel: string;
  defaultDatabaseLabel: string;
  authenticationLabel: string;
  authSqlLogin: string;
  authWindowsIntegrated: string;
  authNtlmDomain: string;
  usernameLabel: string;
  passwordLabel: string;
  encryptedDpapiHint: string;
  keepStoredPasswordPlaceholder: string;
  windowsDomainLabel: string;
  useSslTls: string;
  testConnection: string;
  testingConnection: string;
  connectedLabel: string;
  duplicateBtn: string;
  deleteBtn: string;
  saveConnectionBtn: string;
  savingConnection: string;
  sqlitePathRequired: string;
  unsavedBadge: string;
  unsavedTabCloseTitle: string;
  unsavedQueryCloseBody: string;
  unsavedObjectCloseBody: string;
  unsavedSectionSwitchTitle: string;
  unsavedSectionSwitchBody: string;
  unsavedAppExitTitle: string;
  unsavedAppExitBody: string;
  saveAndCloseBtn: string;
  discardAndCloseBtn: string;
  discardAndSwitchBtn: string;
  discardAndExitBtn: string;
  reviewChangesBtn: string;

  // Multi-Database Execution, Trial vs Live Comparator & Multi-Format Export
  multiDbRunBtn: string;
  shortcutMultiDbRun: string;
  multiDbPopoverTitle: string;
  multiDbPopoverSubtitle: string;
  multiDbSearchPlaceholder: string;
  multiDbMatchActiveDbBtn: string;
  multiDbClearSelectionBtn: string;
  multiDbSelectedCount: string;
  multiDbExecuteCompareBtn: string;
  multiDbExecuteSingleBtn: string;
  multiDbProdWriteWarning: string;
  multiDbWriteWarning: string;
  multiDbNoDbsLoaded: string;
  compareBaselineLabel: string;
  compareTargetLabel: string;
  compareSwapBtn: string;
  compareKeyColLabel: string;
  compareKeyAuto: string;
  compareFilterAllDiffs: string;
  compareFilterModified: string;
  compareFilterOnlyLeft: string;
  compareFilterOnlyRight: string;
  compareFilterIdentical: string;
  compareFilterAllRows: string;
  compareSchemaMismatchTitle: string;
  compareColOnlyIn: string;
  compareColTypeMismatch: string;
  compareNoDiffsFound: string;
  compareSyncInsertAToB: string;
  compareSyncInsertBToA: string;
  compareStatusHeader: string;
  compareStatusModified: string;
  compareStatusOnlyA: string;
  compareStatusOnlyB: string;
  compareStatusIdentical: string;
  exportMenuBtn: string;
  copyMenuBtn: string;
  copiedToast: string;
  exportFormatCsv: string;
  exportFormatExcel: string;
  exportFormatJson: string;
  exportFormatSqlInsert: string;
  exportFormatMarkdown: string;
  openSqlInsertInTab: string;

  // SQL Editor Right-Click Context Menu & Query Builder Copy
  editorCtxCountRows: string;
  editorCtxCut: string;
  editorCtxCopy: string;
  editorCtxPaste: string;
  editorCtxCopyAsCodeMenu: string;
  editorCtxCodeLaravel: string;
  editorCtxCodeCi3: string;
  editorCtxCodeCi4: string;
  editorCtxCodeKnex: string;
  editorCtxCodePdo: string;
  editorCtxCodePrisma: string;
  editorCtxCodeOneLine: string;
  editorCtxFormatSelection: string;
  editorCtxToggleComment: string;
  editorCtxUppercaseKeywords: string;
  editorCtxOpenSelectionInTab: string;
  editorCtxSaveSelectionToVault: string;
  editorCtxCopiedCodeToast: string;

  // Smart Result Grid, JOIN-Aware Editing, FK Lookup Picker & Cell Context Menu
  resQuickFilterPlaceholder: string;
  resShowingRows: string;
  resEditTargetLabel: string;
  resReadOnlyBadge: string;
  resReadOnlyGroupReason: string;
  resReadOnlyKeyMissingHint: string;
  resReadOnlyJoinRowNullKey: string;
  resAddRowSingleTableHint: string;
  resOpenPatchSqlBtn: string;
  resMaximizeBtn: string;
  resRestoreBtn: string;
  resPinColumn: string;
  resUnpinColumn: string;
  resEditCell: string;
  resFillSelectedCells: string;
  resFillPromptTitle: string;
  resViewFullValue: string;
  resPrettyJsonMode: string;
  resRawTextMode: string;
  resCopyCell: string;
  resCopyColumn: string;
  resCopyRowAsMenu: string;
  resFilterEquals: string;
  resFilterNotEquals: string;
  resClearFilter: string;
  resFkLookupPlaceholder: string;
  resFkLoading: string;
  resFkNoMatches: string;
  resAggCount: string;
  resAggNulls: string;
  resAggSum: string;
  resAggAvg: string;
  resAggMin: string;
  resAggMax: string;
  resOpenTxApplyNotice: string;
  resDirtyOverwriteConfirm: string;
  resGeneratedKeyLockHint: string;

  // Row Limit Custom + Split Editor & Split Results (Phase 5)
  defaultRowLimitSection: string;
  defaultRowLimitDesc: string;
  customRowLimitPlaceholder: string;
  applyRowLimitBtn: string;
  splitEditorRightBtn: string;
  closeSplitEditorBtn: string;
  moveTabRightMenu: string;
  moveTabLeftMenu: string;
  duplicateTabRightMenu: string;
  closeTabMenu: string;
  closeOthersInGroupMenu: string;
  splitResultsSideBySideBtn: string;
  stackResultsBtn: string;
  splitResultTabHint: string;
  closeSplitResultHint: string;
  secondaryResultLabel: string;

  // Phase 6: Safety Guard, TX Commit/Rollback, Find/Replace, History, Export Selected, Auto-Refresh, Word Wrap
  safeGuardTitle: string;
  safeGuardProdBanner: string;
  safeGuardBody: string;
  safeGuardExecuteBtn: string;
  safeGuardDeleteNoWhere: string;
  safeGuardUpdateNoWhere: string;
  safeGuardTruncate: string;
  safeGuardDrop: string;
  commitTxBtn: string;
  rollbackTxBtn: string;
  findInEditorTooltip: string;
  historyNavTab: string;
  historySearchPlaceholder: string;
  historyErrorsOnly: string;
  historyClearBtn: string;
  historyEmptyTitle: string;
  historyEmptyHint: string;
  historyOpenNewTab: string;
  historyInsertSql: string;
  exportScopeAll: string;
  exportScopeSelected: string;
  autoRefreshOff: string;
  autoRefreshLabel: string;
  wordWrapToggleBtn: string;
  showDiagramMenu: string;
  editorCtxOpenInBuilder: string;
  diagramTabPrefix: string;
  diagramConnectedOnly: string;
  diagramAllSchemaTables: string;
  diagramFitView: string;
  diagramResetLayout: string;
  diagramCopyMermaid: string;
  diagramExportSvg: string;
  diagramNoTablesTitle: string;
  diagramNoTablesHint: string;
  diagramOpenTable: string;
  diagramSearchPlaceholder: string;
  diagramSelectedColsOnly: string;
  diagramAllColumns: string;
  explainPlanBtn: string;
  explainTab: string;
  explainScanWarning: string;
  explainRawToggle: string;
  explainNoPlan: string;
  resultModeGrid: string;
  resultModeChart: string;
  resultModeSummary: string;
  chartNoNumericData: string;
  summaryTotalRows: string;
  summaryColumns: string;
  summaryCompleteness: string;
  summaryNullCells: string;
  objStructTabConstraints: string;
  objStructTabTriggers: string;
  objConstraintNameHeader: string;
  objConstraintTypeHeader: string;
  objConstraintDefHeader: string;
  objTriggerNameHeader: string;
  objTriggerStatusHeader: string;
  objTriggerDdlHeader: string;
  objPrimaryKeyBadge: string;
  objIndexBadge: string;
  rowCtxCopyCell: string;
  rowCtxCopyRowJson: string;
  rowCtxCopyRowInsert: string;
  rowCtxInspectRow: string;
  rowCtxFilterByCell: string;
  rowCtxEditCell: string;
  rowCtxSetNull: string;
  rowCtxDuplicateRow: string;
  rowCtxDeleteRow: string;
  rowCtxRestoreRow: string;
  colCtxCopyName: string;
  colCtxCopyAllNames: string;
  colCtxSortAsc: string;
  colCtxSortDesc: string;
  colCtxFreeze: string;
  colCtxUnfreeze: string;
  colCtxFilterNotNull: string;
  colCtxCopyScreenshot: string;
  colCtxSaveScreenshot: string;
  emptyCtxClearFilter: string;
  emptyCtxCopyTableName: string;
  emptyCtxCopySelectSql: string;
  emptyCtxOpenQueryTab: string;
  aiAssistantTitle: string;
  aiAskBtn: string;
  aiConfigureBtn: string;
  aiQuickExplain: string;
  aiQuickOptimize: string;
  aiQuickFixError: string;
  aiEmptyTitle: string;
  aiEmptyHint: string;
  aiReplaceSelection: string;
  aiThinking: string;
  aiPromptPlaceholder: string;
  aiSendBtn: string;
  aiSettingsSection: string;
  aiSettingsDesc: string;
  aiSaveConfigBtn: string;
  aiSavedToast: string;
  ctxAddToAi: string;
}

export const TRANSLATIONS: Record<UiLanguage, TranslationDictionary> = {
  en: {
    newConnection: 'New Connection',
    newQuery: 'New Query',
    openScript: 'Open Script',
    saveScript: 'Save',
    saveScriptAs: 'Save Script As...',
    moreActions: 'More',
    exportFirstCsv: 'Export Active Grid (.csv)',
    exportFirstJson: 'Export Active Grid (.json)',
    toggleInspector: 'Toggle Record Inspector',
    toggleSidebar: 'Toggle Explorer Sidebar',
    cycleTheme: 'Switch Studio Theme',
    openSettings: 'Settings (Theme & Language)',
    minimizeWindow: 'Minimize',
    maximizeWindow: 'Maximize',
    restoreWindow: 'Restore',
    closeWindow: 'Close',

    settingsTitle: 'Studio Preferences',
    settingsSubtitle: 'Customize your workspace theme and interface language.',
    appearanceSection: 'Theme',
    themeMidnight: 'Midnight Slate',
    themeMidnightDesc: 'Soft charcoal surfaces with calm indigo highlights',
    themeOcean: 'Ocean Graphite',
    themeOceanDesc: 'Deep navy slate with crisp cyan accents',
    themeDaylight: 'Daylight Soft',
    themeDaylightDesc: 'Clean warm light surfaces with high readability',
    themeNord: 'Nord Frost',
    themeNordDesc: 'Arctic slate palette with crisp frost cyan accents',
    themeMonokai: 'Monokai Amber',
    themeMonokaiDesc: 'Warm charcoal editor tones with golden highlights',
    themeWarmPaper: 'Warm Paper',
    themeWarmPaperDesc: 'Soft cream daylight paper with gentle amber contrast',
    editorFontSection: 'Editor Font Family',
    editorFontDesc: 'Monospace typeface applied across SQL scripts and definition views.',
    editorTabSizeSection: 'Tab / Indent Size',
    editorTabSizeHint: 'Number of spaces inserted when pressing Tab.',
    editorWordWrapToggle: 'Word wrap in SQL Editor',
    editorWordWrapHint: 'Wrap long SQL lines instead of scrolling horizontally.',
    editorAutoCloseToggle: 'Auto-close quotes & brackets',
    editorAutoCloseHint: 'Automatically insert matching pairs for quotes, (), [], and {}.',
    gridNullDisplaySection: 'NULL Value Display',
    gridNullDisplayDesc: 'Choose how SQL NULL cells appear in result grids.',
    gridDensitySection: 'Row Density',
    gridDensityCompact: 'Compact',
    gridDensityStandard: 'Standard',
    gridDensityComfortable: 'Comfortable',
    gridWordWrapDefaultToggle: 'Wrap cell text by default',
    gridWordWrapDefaultHint: 'Automatically enable text wrapping when opening new result grids.',
    safetyGuardToggle: 'Safety Guard for destructive SQL',
    safetyGuardHint: 'Ask for confirmation before running DROP, TRUNCATE, or DELETE/UPDATE without WHERE.',
    prefsPortabilitySection: 'Preferences Backup & Reset',
    prefsPortabilityDesc: 'Export or import your studio preferences as JSON, or restore defaults.',
    exportPrefsBtn: 'Export JSON',
    importPrefsBtn: 'Import JSON',
    resetPrefsBtn: 'Reset Defaults',
    prefsExportedMsg: 'Preferences downloaded as JSON.',
    prefsImportedMsg: 'Preferences imported and applied.',
    prefsImportErrorMsg: 'Failed to import preferences JSON.',
    prefsResetMsg: 'Preferences restored to defaults.',
    updatesTab: 'Updates',
    updateStatusSection: 'Update status',
    updateStatusDesc: 'Review DBVolt version status, bundled components, and download preferences.',
    updateCheckNowBtn: 'Check now',
    updateInstallNowBtn: 'Update / View',
    updateAutoDownloadLabel: 'Auto-download',
    updateChannelSection: 'Update channel',
    updateChannelDesc: 'Stable is recommended. Beta receives pre-release builds earlier and may be less stable.',
    updateChannelStable: 'Stable (recommended)',
    updateChannelBeta: 'Beta (pre-release)',
    updateSafetyNote: 'Updates are fetched from official GitHub Releases. Running queries or uncommitted transactions will not be interrupted until you choose to restart.',
    aboutSectionTitle: 'About DBVolt',
    aboutCopyInfoBtn: 'Copy System Info',
    aboutCopiedInfoMsg: 'Copied!',
    restoreStartupToggle: 'Restore previous tabs on startup',
    restoreStartupHint: 'Automatically reopen unsaved or saved query drafts from your last session.',
    gridDateFormatSection: 'Date / Timestamp Display',
    gridDateFormatDesc: 'Choose how date and timestamp values are formatted in result grids.',
    gridDateRaw: 'Raw (DB)',
    gridDateIso: 'ISO (YYYY-MM-DD HH:mm:ss)',
    gridDateLocal: 'Local',
    queryTimeoutSection: 'Default Query Timeout',
    queryTimeoutDesc: 'Cancel queries that run longer than the selected duration.',
    queryTimeoutNone: 'No limit',
    editorBgSection: 'Editor Background',
    editorBgDesc: 'Override the SQL editor canvas background or follow your active studio theme.',
    editorBgFollowTheme: 'Follow Theme',
    editorBgCustomLabel: 'Custom',
    editorBgImagePickBtn: 'Choose Image...',
    editorBgImageRemoveBtn: 'Remove Image',
    editorBgImageOpacityLabel: 'Image Opacity',
    editorBgImageTooLargeMsg: 'Image is too large (max 1.5 MB).',
    editorBgImageReadErrorMsg: 'Failed to read or save the selected image.',
    languageSection: 'Interface Language',
    languageDesc: 'Applies immediately across menus, toolbars, and dialogs.',
    fontSizeSection: 'Font Size',
    fontSizeDesc: 'Scales interface text, SQL editor code, and result grids.',
    fontCompact: 'Compact',
    fontDefault: 'Default',
    fontLarge: 'Large',
    fontXLarge: 'Extra Large',
    shortcutZoom: 'Zoom font in / out / reset',
    shortcutsSection: 'Keyboard Shortcuts',
    shortcutRun: 'Execute query or selection',
    shortcutRunNewResult: 'Run in new result tab',
    shortcutNewTab: 'New query tab',
    shortcutCloseTab: 'Close active query tab',
    shortcutOpenSave: 'Open / Save to Vault / Export .sql',
    shortcutTogglePanels: 'Toggle Sidebar / Results panel',
    runInNewResultTab: 'New Result Tab',
    pinResultTabHint: 'Pin result tab (protect from F5 overwrite)',
    unpinResultTabHint: 'Unpin result tab',
    closeResultTabHint: 'Close result tab',
    done: 'Done',

    connectionsHeader: 'Connections',
    collapseAll: 'Collapse All',
    refreshConnections: 'Refresh All',
    filterPlaceholder: 'Search tables, views, routines...',
    toggleFilter: 'Search Objects',
    searchModeSimilar: 'Similar',
    searchModeSimilarHint: 'Match similar letter content & names (e.g. users and user_access)',
    searchModeExact: 'Exact',
    searchModeExactHint: 'Match exact object name only (e.g. users only)',
    searchMatchCaseHint: 'Match uppercase / lowercase (Aa)',
    clearSearchBtn: 'Clear search',
    noConnectionsTitle: 'No connections yet',
    noConnectionsHint: 'Connect SQL Server, PostgreSQL, MySQL, or SQLite to explore schemas.',
    addConnectionBtn: 'New Connection',
    connecting: 'Connecting...',
    loadingSchemas: 'Loading schemas...',
    loadingObjects: 'Loading objects...',
    noMatchingObjects: 'No matching objects',
    categoryTables: 'Tables',
    categoryViews: 'Views',
    categoryProcedures: 'Procedures',
    categoryFunctions: 'Functions',
    categoryTriggers: 'Triggers',
    emptyCategory: 'No objects',
    treeDatabasesGroup: 'Databases',
    treeLinkedServersGroup: 'Linked Servers',
    treeNoLinkedServers: 'No linked servers',
    treeDefaultCatalogLabel: 'Default Catalog',
    ctxTestLinkedServer: 'Test Linked Server',
    ctxTestLinkedServerOk: 'Linked server connection verified',
    ctxQueryViaOpenQuery: 'Query via OPENQUERY',
    ctxInspectLinkedServer: 'Inspect Server & Logins',
    ctxNewLinkedServerSql: 'New Linked Server (SQL Template)',
    ctxAddLinkedServerModal: 'Add Linked Server...',
    ctxDropLinkedServer: 'Drop Linked Server...',
    ctxCopyFourPartName: 'Copy 4-Part Name',
    ctxSelectTop100Linked: 'Select Top 100 Rows',
    linkedModalTitle: 'Add Linked Server',
    linkedModalSubtitle: 'Configure remote server link, provider, and login credentials.',
    linkedAliasLabel: 'Linked Server Alias',
    linkedAliasPlaceholder: 'e.g. MMMTRIAL or ERP_REMOTE',
    linkedProviderLabel: 'Provider / Driver',
    linkedProviderInstalledBadge: 'Installed',
    linkedHostLabel: 'Remote Host / Data Source',
    linkedHostPlaceholder: 'e.g. 192.168.1.50 or SERVER\\INSTANCE',
    linkedDefaultCatalogLabel: 'Default Catalog / Database',
    linkedProviderStringLabel: 'Provider String (Optional)',
    linkedAuthModeLabel: 'Remote Login Mapping',
    linkedAuthRemoteCreds: 'Use Remote Username & Password',
    linkedAuthSelfImpersonate: 'Use Current Login Security Context (Impersonate)',
    linkedAuthNoSecurity: 'Connect Without Security Context',
    linkedRemoteUserLabel: 'Remote Username',
    linkedRemotePassLabel: 'Remote Password',
    linkedEnableRpcCheck: 'Enable RPC & RPC Out (allow remote stored procedures)',
    linkedTestAfterCreateCheck: 'Verify connection immediately after creating',
    linkedCreateFdwExtCheck: 'Ensure postgres_fdw extension exists (CREATE EXTENSION IF NOT EXISTS)',
    linkedShowSqlPreview: 'Preview Generated SQL',
    linkedHideSqlPreview: 'Hide SQL Preview',
    linkedOpenInEditorBtn: 'Open in Query Tab',
    linkedCreateBtn: 'Create Linked Server',
    linkedCreatingBtn: 'Creating...',
    linkedCreatedToast: 'Linked server created',
    linkedCreatedTestWarnToast: 'Created, but test returned warning',
    treeAdministerGroup: 'Administer',
    treeSystemInfoGroup: 'System Info',
    treeSessionManager: 'Session Manager',
    treeLockManager: 'Lock Manager',
    treeJobsEvents: 'Jobs & Events',
    treeServerProperties: 'Server Properties',
    treeEncodings: 'Encodings',
    treeCollations: 'Collations',
    treeExtensionsPg: 'Database Extensions',
    treeAvailableExtensionsPg: 'Available Extensions',
    treeServerConfigsMssql: 'Server Configurations',
    treeStorageEnginesMysql: 'Storage Engines',
    treePluginsMysql: 'Installed Plugins',
    treeCompileOptionsSqlite: 'Compile Options',
    treeDatabaseOverview: 'Database Overview & Size',
    diagFilterPlaceholder: 'Filter diagnostic rows...',
    selectTop1000: 'Select Top 1000 Rows',
    scriptAsCreate: 'Script as CREATE',
    scriptAsInsert: 'Script as INSERT',
    scriptAsSelect: 'Script as SELECT',
    openObjectDetails: 'Open Object Details',
    editTableStructureMenu: 'Edit Table Structure',
    ctxNewQueryHere: 'New Query',
    ctxUseInActiveTab: 'Set as Active Tab Database',
    ctxCreateDatabase: 'Create Database...',
    ctxCreateDatabaseTitle: 'Create New Database',
    ctxCreateDatabaseNamePlaceholder: 'e.g. reporting_db',
    ctxNewTableSql: 'New Table (SQL)',
    ctxNewViewSql: 'New View (SQL)',
    ctxNewProcedureSql: 'New Procedure (SQL)',
    ctxNewFunctionSql: 'New Function (SQL)',
    ctxCopyName: 'Copy Name',
    ctxRefreshNode: 'Refresh',
    ctxConfirmDeleteConn: 'Delete this saved connection profile?',
    ctxPin: 'Pin to Top',
    ctxUnpin: 'Unpin',
    ctxPinnedSection: 'Pinned',
    ctxDefaultBadge: 'Default',
    ctxSetDefaultDb: 'Set as Default Database',
    ctxClearDefaultDb: 'Clear Default Database',
    ctxCopyPlainName: 'Plain Name',
    ctxCopyQuotedName: 'Quoted Name',
    ctxCopyQualifiedName: 'Qualified Name',
    ctxCopyAllColumns: 'Column Names List',
    ctxCopyConnInfo: 'Copy Connection Info',
    ctxCopyConnUrl: 'Connection URL',
    ctxCopyHostDbJson: 'Host & Database (JSON)',
    ctxBrowseObjects: 'Browse Objects & Size',
    ctxCreateSchema: 'Create Schema...',
    ctxExecuteSqlFile: 'Execute SQL File...',
    ctxSearchInTree: 'Search / Filter Objects',
    ctxExportDataDict: 'Export Data Dictionary (.md)',
    ctxExportDbStructure: 'Export DDL Script (.sql)',
    ctxViewData: 'View Data',
    ctxViewDdl: 'View DDL',
    ctxViewStructure: 'View Columns',
    ctxRenameTable: 'Rename Table...',
    ctxGenerateModel: 'Generate Model',
    ctxGenerateSqlMenu: 'Generate SQL',
    ctxCopyGeneratedSqlMenu: 'Copy Generated SQL',
    ctxExportDataMenu: 'Export Data',
    ctxExportSqlInsert: 'SQL INSERT Statements (.sql)',
    ctxExportStructureSql: 'Export Structure (.sql)',
    ctxCloneTableEmpty: 'Clone as New Table (Structure)...',
    ctxCloneTableWithData: 'Copy Table (Structure + Data)...',
    ctxMoreDangerMenu: 'More',
    ctxTruncateTable: 'Truncate Table...',
    ctxDropObject: 'Drop',
    ctxUseFullMenu: 'Use full menu',
    ctxExpandFolder: 'Expand Section',
    ctxCollapseFolder: 'Collapse Section',
    ctxOpenDiagInQueryTab: 'Open SQL in Query Tab',
    ctxCopyDiagSql: 'Copy Diagnostic SQL',
    ctxFilterByColumn: 'Query Filtered by Column',
    ctxDisconnect: 'Disconnect',
    ctxConfirmDisconnectTx:
      'Open tabs on this connection hold an uncommitted transaction or unsaved edits. Disconnect anyway and roll back active transactions?',
    ctxMoveToGroup: 'Move to Group',
    ctxNewGroup: 'New Group...',
    ctxNewGroupPromptTitle: 'Move Connection to Group',
    ctxGroupPlaceholder: 'e.g. Production, Staging, Local',
    ctxRemoveFromGroup: 'Remove from Group',
    ctxEnvironmentTag: 'Environment Tag',
    ctxEnvNone: 'None',
    ctxEnvLocal: 'Local',
    ctxEnvDev: 'Development',
    ctxEnvStaging: 'Staging',
    ctxEnvProduction: 'Production',
    locateActiveTab: 'Locate Active Tab in Explorer',
    catalogMatchesTitle: 'Catalog Matches',
    indexUnloadedDbsBtn: 'Index unloaded databases',
    indexingCatalogProgress: 'Indexing catalog',
    exportingProgress: 'Exporting',
    exportCompletedMsg: 'Export saved',
    exportCappedWarningMsg: 'Export reached the 50,000-row safety limit; additional rows were omitted.',
    disconnectedMsg: 'Connection closed',
    connGroupLabel: 'Folder Group',
    connEnvironmentLabel: 'Environment',
    prodSqlPreviewWarning:
      'PRODUCTION SERVER: Verify every statement carefully before executing on',

    explorerNavTab: 'Explorer',
    queryVaultNavTab: 'Vault',
    saveToVaultBtn: 'Save to Vault',
    savedToVaultToast: 'Saved',
    saveToVaultModalTitle: 'Save Query to Vault',
    editVaultItemTitle: 'Edit Saved Query',
    vaultScriptNameLabel: 'Query Title',
    vaultScriptNamePlaceholder: 'e.g. Monthly Sales Reconciliation',
    vaultCollectionLabel: 'Collection / Tag (optional)',
    vaultCollectionPlaceholder: 'e.g. Reporting, Finance, DBA',
    vaultTargetContextLabel: 'Bound Target',
    vaultSearchPlaceholder: 'Search saved queries or SQL code...',
    vaultFilterAll: 'All',
    vaultFilterPinned: 'Pinned',
    vaultEmptyTitle: 'Your Query Vault is empty',
    vaultEmptyHint:
      'Press Ctrl+S on any query tab to save scripts directly inside DBVolt without choosing folders on disk.',
    vaultSaveActiveBtn: 'Save Active Query',
    vaultOpenInTab: 'Open in Tab',
    vaultInsertIntoEditor: 'Insert SQL at Cursor',
    vaultRenameOrTag: 'Rename / Collection...',
    vaultExportDiskSql: 'Export as .sql File...',
    exportScriptToDiskMenu: 'Export / Save to Disk (.sql)...',
    saveCopyToVaultMenu: 'Save to Query Vault...',

    objSectionData: 'Data',
    objEditStructure: 'Edit Structure',
    objColumnsPicker: 'Columns',
    objTableInfoDdl: 'Table Info',
    objDefinition: 'Definition',
    objOpenInSqlTab: 'Open Query',
    objColumnsCountUnit: 'Columns',
    objWherePlaceholder: "e.g. status = 'active' AND id > 10",
    objOrderByPlaceholder: 'e.g. id DESC',
    objVirtualKey: 'Virtual Key',
    objVirtualKeyHint: 'Select columns to uniquely identify rows when no Primary Key exists.',
    objRefresh: 'Refresh',
    objAddRow: 'Add Row',
    objDeleteRow: 'Delete Row',
    objSetNull: 'Set NULL',
    objDiscardChanges: 'Discard',
    objPreviewAndApply: 'Preview & Apply',
    objTotalRowsPrefix: 'Total',
    objCountTotalRows: 'count total rows',
    objCountingRows: 'counting...',
    objExportBtn: 'Export',
    objExportCsv: 'Export Current Page (.csv)',
    objExportJson: 'Export Current Page (.json)',
    objSelectAllCols: 'Show All',
    objResetCols: 'Reset',
    objSearchColumns: 'Search columns...',
    objNoPkBanner:
      'Table has no Primary Key. Pick Virtual Key columns above to enable row updates and deletes.',
    objViewReadOnlyBanner:
      'View data is read-only. Switch to Definition to edit and save this view.',
    objDirtyReloadConfirm:
      'You have unapplied row edits. Discard pending changes and reload data?',
    objAddColumn: 'Add Column',
    objColNameHeader: 'Column',
    objColTypeHeader: 'Type',
    objColLengthHeader: 'Length',
    objColNullableHeader: 'Nullable',
    objColPkHeader: 'Primary Key',
    objColDefaultHeader: 'Default',
    objColCommentHeader: 'Comment',
    objColAdvancedHeader: 'Advanced',
    objColKeyHeader: 'Key',
    objColExtraHeader: 'Attributes',
    objColActionsHeader: 'Actions',
    objInsertColBelow: 'Insert column below',
    objDuplicateCol: 'Duplicate column',
    objDropColumn: 'Drop column',
    objRestoreColumn: 'Restore column',
    objAutoIncrementLabel: 'Auto Increment',
    objStructTabDdl: 'DDL',
    objStructTabColumns: 'Columns',
    objStructTabIndexes: 'Indexes',
    objStructTabForeignKeys: 'Foreign Keys',
    objDensityCompact: 'Compact',
    objDensityComfortable: 'Comfortable',
    objSearchColComment: 'Search column / comment...',
    objSqlPreviewPanel: 'SQL Preview',
    objNoChanges: 'No changes',
    objApplyChangesBtn: 'Apply Changes',
    objIndexNameHeader: 'Index Name',
    objIndexColsHeader: 'Columns',
    objIndexTypeHeader: 'Type',
    objIndexUniqueHeader: 'Constraint',
    objFkNameHeader: 'Constraint Name',
    objFkSourceColHeader: 'Column',
    objFkTargetTableHeader: 'Referenced Table',
    objFkTargetColHeader: 'Referenced Column',
    objEditCommentTitle: 'Edit Column Comment',
    objNewBadge: 'NEW',
    objModifiedBadge: 'MODIFIED',
    objDropBadge: 'DROP',
    objSqliteAlterHint:
      'SQLite supports adding, renaming, and dropping columns. Changing existing column types or nullability in-place is disabled.',
    objCopySql: 'Copy SQL',
    objCopiedSql: 'Copied',
    objReloadDefinition: 'Reload Server DDL',
    objPreviewTitle: 'Preview SQL Changes',
    objPreviewSubtitle:
      'Review the exact SQL statements below before executing them on the database.',
    objMysqlDdlWarning:
      'MySQL executes DDL statements with implicit auto-commit. If CREATE fails after DROP, MySQL cannot roll back the DROP automatically.',
    objExecuteChanges: 'Execute Changes',
    objExecutingChanges: 'Executing...',
    objChangesApplied: 'Changes applied',

    txOpenBadge: 'TX OPEN',
    emptyWorkspaceTitle: 'No query tabs open',
    emptyWorkspaceSubtitle:
      'Create a new query, open a .sql script, or double-click a table in Explorer.',
    uncommittedTxTitle: 'Uncommitted Transaction',
    uncommittedTxCloseBody:
      'This tab still holds an open transaction (BEGIN TRAN without COMMIT). Closing it will automatically execute ROLLBACK to release server locks.',
    uncommittedTxSwitchBody:
      'Switching connection or database on this tab will automatically execute ROLLBACK on its active transaction.',
    cancel: 'Cancel',
    rollbackAndClose: 'Rollback & Close',
    rollbackAndSwitch: 'Rollback & Switch',

    runQuery: 'Run',
    runSelection: 'Run Selection',
    runCurrentQuery: 'Run Current',
    runAllQueries: 'Run All',
    runThisStatementTooltip: 'Execute this SQL statement',
    closeResultsBtn: 'Close Results Panel',
    showResultsBtn: 'Show Results',
    dismissResultSetTooltip: 'Dismiss this result set',
    formatSqlBtn: 'Format',
    formatStyleSection: 'SQL Formatting Style',
    formatStyleStandard: 'Standard Clean',
    formatStyleStandardDesc: 'Stacked columns, indented ON / AND clauses',
    formatStyleCompact: 'Compact Inline',
    formatStyleCompactDesc: 'Each major clause kept on one concise line',
    formatStyleRiver: 'Aligned River',
    formatStyleRiverDesc: 'Right-aligned SELECT / FROM / WHERE river column',
    autoFormatSqlToggle: 'Auto-Format SQL',
    autoFormatSqlHint: 'Automatically format on semicolon (;), paste, and Run',
    autoAliasToggle: 'Auto Table Alias',
    autoAliasHint: 'Expand FROM / JOIN completions with smart alias (users → users u)',
    shortcutFormatSql: 'Format SQL script or selection',
    sqlIssueSingular: 'issue',
    sqlIssuePlural: 'issues',
    cancelQuery: 'Cancel',
    selectConnectionPlaceholder: 'No Connection',
    selectDatabasePlaceholder: 'Database',
    rowLimitLabel: 'Limit',
    rowsUnit: 'rows',
    noLimit: 'No Limit',

    resultsTab: 'Results',
    messagesTab: 'Messages',
    affectedLabel: 'affected',
    recordInspectorBtn: 'Inspector',
    hideInspectorBtn: 'Hide Inspector',
    executingBatch: 'Executing SQL batch...',
    emptyResultsPrompt:
      'Press F5 or Ctrl+Enter to execute SQL, or double-click a table in Explorer.',
    noTabularResults: 'Command completed with no tabular result sets. See Messages for details.',
    zeroRowsReturned: 'Query returned 0 rows.',
    cappedAtLimit: 'Row limit reached',
    noServerMessages: 'No server messages recorded.',
    lineLabel: 'Line',

    recordInspectorTitle: 'Record Inspector',
    rowLabel: 'Row',
    filterColumnsPlaceholder: 'Filter columns...',
    openInTab: 'Open Tab',
    loadingReferencedRow: 'Loading referenced row...',
    noReferencedRow: 'No matching parent row found.',

    chooseEngineTitle: 'Select Database Engine',
    chooseEngineSubtitle: 'Choose a database type first to configure its connection parameters.',
    searchEnginePlaceholder: 'Search database engine...',
    relationalCategory: 'Relational Databases',
    tabConnection: 'Connection',
    tabTlsSsl: 'TLS / SSL',
    tabAdvanced: 'Advanced',
    urlOptionalLabel: 'URL (optional)',
    parseUrlTooltip: 'Parse URL into fields',
    generatedUrlLabel: 'Generated Connection URL',
    copyUrlTooltip: 'Copy Connection URL',
    nameShortLabel: 'Name',
    nameAutoPlaceholder: 'Connection name, auto-generated if empty',
    typeShortLabel: 'Type',
    changeEngineTooltip: 'Change database engine',
    colorShortLabel: 'Color',
    hostShortLabel: 'Host',
    userShortLabel: 'User',
    databaseShortLabel: 'Database',
    optionalPlaceholder: 'Optional',
    savePasswordCheck: 'Save password',
    showPasswordTooltip: 'Show password',
    hidePasswordTooltip: 'Hide password',
    backBtn: 'Back',
    testShortBtn: 'Test',
    saveAndConnectBtn: 'Save & Connect',
    tlsTabDescription:
      'Encrypt traffic between DBVolt and the database server. Local development self-signed certificates remain accepted.',
    dpapiSecurityNote:
      'Saved passwords are encrypted locally with Windows DPAPI (safeStorage) and never stored in plaintext.',
    editConnectionTitle: 'Edit Connection',
    newConnectionTitle: 'New Connection',
    databaseEngine: 'Database Engine',
    connectionName: 'Connection Name',
    sqliteFileLabel: 'SQLite Database File',
    browseFile: 'Browse...',
    readOnlyMode: 'Open in read-only mode',
    hostInstanceLabel: 'Host / Server Instance',
    portLabel: 'Port',
    defaultDatabaseLabel: 'Default Database',
    authenticationLabel: 'Authentication',
    authSqlLogin: 'SQL Server Login',
    authWindowsIntegrated: 'Windows Authentication (Integrated ODBC)',
    authNtlmDomain: 'Windows NTLM (Domain + Credentials)',
    usernameLabel: 'Username',
    passwordLabel: 'Password',
    encryptedDpapiHint: '(DPAPI Encrypted)',
    keepStoredPasswordPlaceholder: 'Leave blank to keep stored password',
    windowsDomainLabel: 'Windows Domain',
    useSslTls: 'Use encrypted SSL / TLS connection',
    testConnection: 'Test Connection',
    testingConnection: 'Testing...',
    connectedLabel: 'Connected',
    duplicateBtn: 'Duplicate',
    deleteBtn: 'Delete',
    saveConnectionBtn: 'Save Connection',
    savingConnection: 'Saving...',
    sqlitePathRequired: 'Please select or enter a SQLite database file path.',
    unsavedBadge: 'Unsaved',
    unsavedTabCloseTitle: 'Unsaved Changes',
    unsavedQueryCloseBody:
      'This SQL query has unsaved edits. Would you like to save your changes before closing or discard them?',
    unsavedObjectCloseBody:
      'This object has unapplied data, structure, or DDL changes. Review and apply them first, or discard and close?',
    unsavedSectionSwitchTitle: 'Unapplied Changes in Current View',
    unsavedSectionSwitchBody:
      'Switching views will discard your unapplied edits in this section. Continue and discard?',
    unsavedAppExitTitle: 'Unsaved Changes Before Exiting',
    unsavedAppExitBody:
      'The following tabs still have unsaved edits or active uncommitted transactions:',
    saveAndCloseBtn: 'Save & Close',
    discardAndCloseBtn: 'Discard & Close',
    discardAndSwitchBtn: 'Discard & Switch',
    discardAndExitBtn: 'Discard & Exit',
    reviewChangesBtn: 'Review Changes',

    multiDbRunBtn: 'Run Across Databases (Compare)',
    shortcutMultiDbRun: 'Run & compare across multiple databases',
    multiDbPopoverTitle: 'Multi-Database Execution & Compare',
    multiDbPopoverSubtitle:
      'Select 2 or more databases (e.g. Trial & Live) to execute in parallel and compare results.',
    multiDbSearchPlaceholder: 'Filter connections or databases...',
    multiDbMatchActiveDbBtn: 'Match active DB name across servers',
    multiDbClearSelectionBtn: 'Reset',
    multiDbSelectedCount: 'targets selected',
    multiDbExecuteCompareBtn: 'Run & Compare',
    multiDbExecuteSingleBtn: 'Run Target',
    multiDbProdWriteWarning:
      'Write/DDL statement detected with a PRODUCTION database selected. Verify targets carefully before running.',
    multiDbWriteWarning:
      'Write/DDL statement detected: this query will execute on every checked database.',
    multiDbNoDbsLoaded: 'Loading databases...',
    compareBaselineLabel: 'Baseline (A)',
    compareTargetLabel: 'Compare To (B)',
    compareSwapBtn: 'Swap A ↔ B',
    compareKeyColLabel: 'Row Key',
    compareKeyAuto: 'Auto',
    compareFilterAllDiffs: 'Differences',
    compareFilterModified: 'Modified',
    compareFilterOnlyLeft: 'Only in A',
    compareFilterOnlyRight: 'Only in B',
    compareFilterIdentical: 'Identical',
    compareFilterAllRows: 'All Rows',
    compareSchemaMismatchTitle: 'Schema / Column Differences',
    compareColOnlyIn: 'Only in',
    compareColTypeMismatch: 'Type differs',
    compareNoDiffsFound: 'Both databases returned identical rows and column structure.',
    compareSyncInsertAToB: 'SQL INSERT Missing → B',
    compareSyncInsertBToA: 'SQL INSERT Missing → A',
    compareStatusHeader: 'Diff',
    compareStatusModified: 'MODIFIED',
    compareStatusOnlyA: 'ONLY A',
    compareStatusOnlyB: 'ONLY B',
    compareStatusIdentical: 'SAME',
    exportMenuBtn: 'Export',
    copyMenuBtn: 'Copy',
    copiedToast: 'Copied',
    exportFormatCsv: 'CSV (UTF-8 Excel) (.csv)',
    exportFormatExcel: 'Excel Workbook (.xls)',
    exportFormatJson: 'JSON Array (.json)',
    exportFormatSqlInsert: 'SQL INSERT Script (.sql)',
    exportFormatMarkdown: 'Markdown Table (.md)',
    openSqlInsertInTab: 'Open SQL INSERT in Query Tab',

    editorCtxCountRows: 'Count Rows (SELECT COUNT(*))',
    editorCtxCut: 'Cut',
    editorCtxCopy: 'Copy SQL',
    editorCtxPaste: 'Paste',
    editorCtxCopyAsCodeMenu: 'Copy as Query Builder / Code',
    editorCtxCodeLaravel: 'Laravel Query Builder (DB::table)',
    editorCtxCodeCi3: 'CodeIgniter 3 ($this->db)',
    editorCtxCodeCi4: 'CodeIgniter 4 ($db->table)',
    editorCtxCodeKnex: 'Knex.js / TypeScript (db())',
    editorCtxCodePdo: 'PHP PDO Prepared ($pdo->prepare)',
    editorCtxCodePrisma: 'Prisma Raw ($queryRaw)',
    editorCtxCodeOneLine: 'Single-Line Compact SQL',
    editorCtxFormatSelection: 'Format Selection',
    editorCtxToggleComment: 'Toggle Comment (--)',
    editorCtxUppercaseKeywords: 'Uppercase SQL Keywords',
    editorCtxOpenSelectionInTab: 'Open Selection in New Tab',
    editorCtxSaveSelectionToVault: 'Save Selection to Query Vault...',
    editorCtxCopiedCodeToast: 'Copied to clipboard',

    resQuickFilterPlaceholder: 'Search in results...',
    resShowingRows: 'of',
    resEditTargetLabel: 'Edit Target',
    resReadOnlyBadge: 'Read-Only',
    resReadOnlyGroupReason: 'Aggregate, DISTINCT, UNION, or derived queries are read-only.',
    resReadOnlyKeyMissingHint:
      'Include the Primary Key in SELECT or pick Virtual Key columns to enable editing.',
    resReadOnlyJoinRowNullKey: 'Unmatched outer-join row (NULL key) is read-only.',
    resAddRowSingleTableHint: 'Add Row is available on single-table SELECT results.',
    resOpenPatchSqlBtn: 'Open Patch SQL',
    resMaximizeBtn: 'Maximize Results Panel',
    resRestoreBtn: 'Restore Split View',
    resPinColumn: 'Pin Column Left',
    resUnpinColumn: 'Unpin Column',
    resEditCell: 'Edit Cell',
    resFillSelectedCells: 'Fill Selected Cells...',
    resFillPromptTitle: 'Enter value to fill across selected cells (type NULL for SQL NULL):',
    resViewFullValue: 'View Full Value / JSON...',
    resPrettyJsonMode: 'Pretty JSON',
    resRawTextMode: 'Raw Text',
    resCopyCell: 'Copy Cell Value',
    resCopyColumn: 'Copy Column Values',
    resCopyRowAsMenu: 'Copy Row As',
    resFilterEquals: 'Filter by Value',
    resFilterNotEquals: 'Exclude Value',
    resClearFilter: 'Clear Quick Filter',
    resFkLookupPlaceholder: 'Search parent rows...',
    resFkLoading: 'Loading referenced options...',
    resFkNoMatches: 'No matching parent rows.',
    resAggCount: 'Selected',
    resAggNulls: 'Nulls',
    resAggSum: 'Sum',
    resAggAvg: 'Avg',
    resAggMin: 'Min',
    resAggMax: 'Max',
    resOpenTxApplyNotice:
      'Active tab holds an uncommitted transaction: statements will run inside your open transaction until you COMMIT or ROLLBACK.',
    resDirtyOverwriteConfirm:
      'You have unapplied edits in the result grid. Discard staged result edits and continue?',
    resGeneratedKeyLockHint: 'Applied insert (re-run F5 to refresh server-generated ID)',

    defaultRowLimitSection: 'Default Query Row Limit',
    defaultRowLimitDesc: 'Initial row limit for new query tabs (default 100, customizable anytime).',
    customRowLimitPlaceholder: 'Custom rows...',
    applyRowLimitBtn: 'Apply',
    splitEditorRightBtn: 'Split Editor Right (Ctrl+Alt+\\)',
    closeSplitEditorBtn: 'Merge Split Editor',
    moveTabRightMenu: 'Move to Right Group',
    moveTabLeftMenu: 'Move to Left Group',
    duplicateTabRightMenu: 'Open Copy in Right Group',
    closeTabMenu: 'Close Tab',
    closeOthersInGroupMenu: 'Close Other Tabs in Group',
    splitResultsSideBySideBtn: 'Side-by-Side Results',
    stackResultsBtn: 'Stacked Results',
    splitResultTabHint: 'Compare side-by-side',
    closeSplitResultHint: 'Close side-by-side result',
    secondaryResultLabel: 'Compare Result',

    safeGuardTitle: 'Potentially Destructive SQL Detected',
    safeGuardProdBanner: 'PRODUCTION CONNECTION: Double-check every statement before proceeding.',
    safeGuardBody: 'The following statement(s) can permanently modify or drop data without a WHERE filter:',
    safeGuardExecuteBtn: 'Execute Anyway',
    safeGuardDeleteNoWhere: 'DELETE without WHERE',
    safeGuardUpdateNoWhere: 'UPDATE without WHERE',
    safeGuardTruncate: 'TRUNCATE TABLE',
    safeGuardDrop: 'DROP object / database',
    commitTxBtn: 'Commit',
    rollbackTxBtn: 'Rollback',
    findInEditorTooltip: 'Find & Replace (Ctrl+F / Ctrl+H)',
    historyNavTab: 'History',
    historySearchPlaceholder: 'Search executed SQL, DB, or error...',
    historyErrorsOnly: 'Errors only',
    historyClearBtn: 'Clear',
    historyEmptyTitle: 'No query history yet',
    historyEmptyHint: 'Executed queries will appear here automatically.',
    historyOpenNewTab: 'Open in New Tab',
    historyInsertSql: 'Insert into Active Editor',
    exportScopeAll: 'All rows',
    exportScopeSelected: 'Selected rows',
    autoRefreshOff: 'Off',
    autoRefreshLabel: 'Auto-refresh',
    wordWrapToggleBtn: 'Wrap cell text',
    showDiagramMenu: 'Show Diagram',
    editorCtxOpenInBuilder: 'Edit in Visual Query Builder',
    diagramTabPrefix: 'Diagram',
    diagramConnectedOnly: 'Connected',
    diagramAllSchemaTables: 'All Tables',
    diagramFitView: 'Fit View',
    diagramResetLayout: 'Reset Layout',
    diagramCopyMermaid: 'Copy Mermaid',
    diagramExportSvg: 'Export SVG',
    diagramNoTablesTitle: 'No tables found for diagram',
    diagramNoTablesHint: 'Select a table/schema or a SQL query with FROM / JOIN clauses to visualize relationships.',
    diagramOpenTable: 'Open table',
    diagramSearchPlaceholder: 'Filter tables...',
    diagramSelectedColsOnly: 'Selected cols',
    diagramAllColumns: 'All cols',
    explainPlanBtn: 'Explain',
    explainTab: 'Explain Plan',
    explainScanWarning: 'Full Scan',
    explainRawToggle: 'Raw Plan',
    explainNoPlan: 'No execution plan steps returned.',
    resultModeGrid: 'Grid',
    resultModeChart: 'Chart',
    resultModeSummary: 'Summary',
    chartNoNumericData: 'Select a numeric Y column or switch aggregation to Count.',
    summaryTotalRows: 'Total Rows',
    summaryColumns: 'Columns',
    summaryCompleteness: 'Completeness',
    summaryNullCells: 'Null Cells',
    objStructTabConstraints: 'Constraints',
    objStructTabTriggers: 'Triggers',
    objConstraintNameHeader: 'Constraint Name',
    objConstraintTypeHeader: 'Type',
    objConstraintDefHeader: 'Column / Definition',
    objTriggerNameHeader: 'Trigger Name',
    objTriggerStatusHeader: 'Status',
    objTriggerDdlHeader: 'Definition',
    objPrimaryKeyBadge: 'Primary Key',
    objIndexBadge: 'Index',
    rowCtxCopyCell: 'Copy Cell Value',
    rowCtxCopyRowJson: 'Copy Row as JSON',
    rowCtxCopyRowInsert: 'Copy Row as SQL INSERT',
    rowCtxInspectRow: 'Inspect Row',
    rowCtxFilterByCell: 'Filter by Cell Value',
    rowCtxEditCell: 'Edit Cell',
    rowCtxSetNull: 'Set Cell to NULL',
    rowCtxDuplicateRow: 'Duplicate Row as Draft',
    rowCtxDeleteRow: 'Mark Row for Delete',
    rowCtxRestoreRow: 'Restore Row',
    colCtxCopyName: 'Copy Column Name',
    colCtxCopyAllNames: 'Copy All Column Names',
    colCtxSortAsc: 'Sort Ascending (ASC)',
    colCtxSortDesc: 'Sort Descending (DESC)',
    colCtxFreeze: 'Freeze Column (Pin Left)',
    colCtxUnfreeze: 'Unfreeze Column',
    colCtxFilterNotNull: 'Filter: IS NOT NULL',
    colCtxCopyScreenshot: 'Copy Grid Screenshot (PNG)',
    colCtxSaveScreenshot: 'Save Grid Screenshot (.png)',
    emptyCtxClearFilter: 'Clear WHERE / ORDER BY',
    emptyCtxCopyTableName: 'Copy Table Name',
    emptyCtxCopySelectSql: 'Copy SELECT Query',
    emptyCtxOpenQueryTab: 'Open in New Query Tab',
    aiAssistantTitle: 'AI SQL Assistant',
    aiAskBtn: 'Ask AI',
    aiConfigureBtn: 'Configure AI',
    aiQuickExplain: 'Explain Query',
    aiQuickOptimize: 'Optimize Query',
    aiQuickFixError: 'Fix Error',
    aiEmptyTitle: 'Ask anything about your SQL or schema',
    aiEmptyHint: 'Only table and column metadata is shared with your configured AI provider; row data is never sent.',
    aiReplaceSelection: 'Replace Selection',
    aiThinking: 'Thinking...',
    aiPromptPlaceholder: 'Describe the SQL query you need (Enter to send)...',
    aiSendBtn: 'Send',
    aiSettingsSection: 'AI Assistant',
    aiSettingsDesc: 'Connect OpenAI, Gemini, Anthropic Claude, or a local Ollama server. API keys are encrypted locally.',
    aiSaveConfigBtn: 'Save AI Settings',
    aiSavedToast: 'Saved',
    ctxAddToAi: 'Add to AI',
  },

  id: {
    newConnection: 'Koneksi Baru',
    newQuery: 'Kueri Baru',
    openScript: 'Buka Skrip',
    saveScript: 'Simpan',
    saveScriptAs: 'Simpan Skrip Sebagai...',
    moreActions: 'Lainnya',
    exportFirstCsv: 'Ekspor Tabel Aktif (.csv)',
    exportFirstJson: 'Ekspor Tabel Aktif (.json)',
    toggleInspector: 'Panel Inspektor Baris',
    toggleSidebar: 'Sembunyikan / Tampilkan Explorer',
    cycleTheme: 'Ganti Tema Studio',
    openSettings: 'Pengaturan (Tema & Bahasa)',
    minimizeWindow: 'Minimalkan',
    maximizeWindow: 'Perbesar',
    restoreWindow: 'Pulihkan',
    closeWindow: 'Tutup',

    settingsTitle: 'Pengaturan Studio',
    settingsSubtitle: 'Sesuaikan tema tampilan dan bahasa antarmuka aplikasi.',
    appearanceSection: 'Tema Tampilan',
    themeMidnight: 'Midnight Slate',
    themeMidnightDesc: 'Permukaan gelap lembut dengan aksen indigo kalem',
    themeOcean: 'Ocean Graphite',
    themeOceanDesc: 'Nuansa biru-abu gelap dengan aksen sian tajam',
    themeDaylight: 'Daylight Soft',
    themeDaylightDesc: 'Tampilan terang bersih dengan kontras baca nyaman',
    themeNord: 'Nord Frost',
    themeNordDesc: 'Palet slate dingin dengan aksen sian kutub yang lembut',
    themeMonokai: 'Monokai Amber',
    themeMonokaiDesc: 'Nuansa charcoal hangat dengan sorotan emas tajam',
    themeWarmPaper: 'Warm Paper',
    themeWarmPaperDesc: 'Kertas terang bernuansa krem hangat yang ramah di mata',
    editorFontSection: 'Jenis Font Editor',
    editorFontDesc: 'Font monospace yang diterapkan pada editor SQL.',
    editorTabSizeSection: 'Ukuran Tab / Indentasi',
    editorTabSizeHint: 'Jumlah spasi saat menekan tombol Tab.',
    editorWordWrapToggle: 'Word wrap di SQL Editor',
    editorWordWrapHint: 'Bungkus baris SQL yang panjang agar tidak perlu scroll ke samping.',
    editorAutoCloseToggle: 'Tutup otomatis kutip & kurung',
    editorAutoCloseHint: 'Otomatis menambahkan pasangan untuk tanda kutip, (), [], dan {}.',
    gridNullDisplaySection: 'Tampilan Nilai NULL',
    gridNullDisplayDesc: 'Pilih cara menampilkan sel bernilai NULL di tabel hasil.',
    gridDensitySection: 'Kepadatan Baris Tabel',
    gridDensityCompact: 'Rapat',
    gridDensityStandard: 'Standar',
    gridDensityComfortable: 'Lega',
    gridWordWrapDefaultToggle: 'Bungkus teks sel secara bawaan',
    gridWordWrapDefaultHint: 'Aktifkan word wrap otomatis setiap membuka hasil kueri baru.',
    safetyGuardToggle: 'Safety Guard kueri berisiko',
    safetyGuardHint: 'Minta konfirmasi sebelum menjalankan DROP, TRUNCATE, atau DELETE/UPDATE tanpa WHERE.',
    prefsPortabilitySection: 'Backup & Reset Preferensi',
    prefsPortabilityDesc: 'Ekspor atau impor pengaturan studio sebagai JSON, atau kembalikan ke bawaan.',
    exportPrefsBtn: 'Ekspor JSON',
    importPrefsBtn: 'Impor JSON',
    resetPrefsBtn: 'Reset Bawaan',
    prefsExportedMsg: 'Preferensi berhasil diunduh sebagai JSON.',
    prefsImportedMsg: 'Preferensi berhasil diimpor dan diterapkan.',
    prefsImportErrorMsg: 'Gagal mengimpor file JSON preferensi.',
    prefsResetMsg: 'Preferensi dikembalikan ke pengaturan bawaan.',
    updatesTab: 'Pembaruan',
    updateStatusSection: 'Status pembaruan',
    updateStatusDesc: 'Tinjau status pembaruan DBVolt dan komponen bawaan serta pilih cara mengunduhnya.',
    updateCheckNowBtn: 'Periksa sekarang',
    updateInstallNowBtn: 'Perbarui / Lihat',
    updateAutoDownloadLabel: 'Pembaruan otomatis',
    updateChannelSection: 'Saluran pembaruan',
    updateChannelDesc: 'Stabil direkomendasikan. Beta menerima build pra-rilis lebih awal dan mungkin kurang stabil.',
    updateChannelStable: 'Stabil (disarankan)',
    updateChannelBeta: 'Beta (pra-rilis)',
    updateSafetyNote: 'Pembaruan diambil dari GitHub Releases resmi. Query yang sedang berjalan atau transaksi aktif tidak akan terganggu sampai Anda memilih restart.',
    aboutSectionTitle: 'Tentang DBVolt',
    aboutCopyInfoBtn: 'Salin Info Sistem',
    aboutCopiedInfoMsg: 'Tersalin!',
    restoreStartupToggle: 'Pulihkan tab terakhir saat startup',
    restoreStartupHint: 'Otomatis membuka kembali draf atau tab kueri dari sesi sebelumnya saat aplikasi dibuka.',
    gridDateFormatSection: 'Format Tanggal / Timestamp',
    gridDateFormatDesc: 'Pilih cara menampilkan kolom bertipe tanggal atau waktu di tabel hasil.',
    gridDateRaw: 'Asli (DB)',
    gridDateIso: 'ISO (YYYY-MM-DD HH:mm:ss)',
    gridDateLocal: 'Lokal',
    queryTimeoutSection: 'Timeout Kueri Bawaan',
    queryTimeoutDesc: 'Batalkan eksekusi kueri secara otomatis jika melebihi batas waktu ini.',
    queryTimeoutNone: 'Tanpa batas',
    editorBgSection: 'Background SQL Editor',
    editorBgDesc: 'Ubah warna latar belakang editor SQL atau ikuti tema studio yang aktif.',
    editorBgFollowTheme: 'Ikuti Tema',
    editorBgCustomLabel: 'Kustom',
    editorBgImagePickBtn: 'Pilih Gambar...',
    editorBgImageRemoveBtn: 'Hapus Gambar',
    editorBgImageOpacityLabel: 'Transparansi Gambar',
    editorBgImageTooLargeMsg: 'Ukuran gambar terlalu besar (maks 1.5 MB).',
    editorBgImageReadErrorMsg: 'Gagal membaca atau menyimpan gambar yang dipilih.',
    languageSection: 'Bahasa Antarmuka',
    languageDesc: 'Langsung diterapkan ke seluruh menu, toolbar, dan dialog.',
    fontSizeSection: 'Ukuran Font',
    fontSizeDesc: 'Mengatur ukuran teks menu, kode SQL editor, dan tabel hasil.',
    fontCompact: 'Ringkas',
    fontDefault: 'Standar',
    fontLarge: 'Besar',
    fontXLarge: 'Ekstra Besar',
    shortcutZoom: 'Perbesar / perkecil / reset font',
    shortcutsSection: 'Pintasan Keyboard',
    shortcutRun: 'Jalankan kueri atau blok teks',
    shortcutRunNewResult: 'Jalankan di tab hasil baru',
    shortcutNewTab: 'Buka tab kueri baru',
    shortcutCloseTab: 'Tutup tab kueri aktif',
    shortcutOpenSave: 'Buka / Simpan ke Vault / Simpan .sql',
    shortcutTogglePanels: 'Sembunyikan Sidebar / Panel Hasil',
    runInNewResultTab: 'Tab Hasil Baru',
    pinResultTabHint: 'Sematkan tab hasil (tidak tertimpa F5)',
    unpinResultTabHint: 'Lepas sematan tab hasil',
    closeResultTabHint: 'Tutup tab hasil',
    done: 'Selesai',

    connectionsHeader: 'Koneksi',
    collapseAll: 'Tutup Semua Pohon',
    refreshConnections: 'Muat Ulang',
    filterPlaceholder: 'Cari tabel, view, prosedur...',
    toggleFilter: 'Cari Objek',
    searchModeSimilar: 'Mirip',
    searchModeSimilarHint: 'Cocokkan kemiripan kandungan huruf (mis. users dan user_access)',
    searchModeExact: 'Sama Persis',
    searchModeExactHint: 'Hanya tampilkan nama yang sama persis (mis. users saja)',
    searchMatchCaseHint: 'Bedakan huruf besar / kecil (Aa)',
    clearSearchBtn: 'Hapus pencarian',
    noConnectionsTitle: 'Belum ada koneksi',
    noConnectionsHint: 'Hubungkan SQL Server, PostgreSQL, MySQL, atau SQLite untuk mulai bekerja.',
    addConnectionBtn: 'Koneksi Baru',
    connecting: 'Menghubungkan...',
    loadingSchemas: 'Memuat skema...',
    loadingObjects: 'Memuat objek...',
    noMatchingObjects: 'Tidak ada objek yang cocok',
    categoryTables: 'Tabel',
    categoryViews: 'View',
    categoryProcedures: 'Prosedur',
    categoryFunctions: 'Fungsi',
    categoryTriggers: 'Trigger',
    emptyCategory: 'Kosong',
    treeDatabasesGroup: 'Database',
    treeLinkedServersGroup: 'Server Tertaut',
    treeNoLinkedServers: 'Tidak ada server tertaut',
    treeDefaultCatalogLabel: 'Katalog Bawaan',
    ctxTestLinkedServer: 'Uji Koneksi Server Tertaut',
    ctxTestLinkedServerOk: 'Koneksi server tertaut berhasil diverifikasi',
    ctxQueryViaOpenQuery: 'Kueri via OPENQUERY',
    ctxInspectLinkedServer: 'Lihat Properti & Login Tertaut',
    ctxNewLinkedServerSql: 'Tambah Server Tertaut (Templat SQL)',
    ctxAddLinkedServerModal: 'Tambah Server Tertaut...',
    ctxDropLinkedServer: 'Hapus Server Tertaut...',
    ctxCopyFourPartName: 'Salin Nama 4-Bagian',
    ctxSelectTop100Linked: 'Pilih 100 Baris Teratas',
    linkedModalTitle: 'Tambah Server Tertaut',
    linkedModalSubtitle: 'Atur koneksi server remote, provider, dan kredensial login.',
    linkedAliasLabel: 'Nama Alias Server Tertaut',
    linkedAliasPlaceholder: 'mis. MMMTRIAL atau ERP_REMOTE',
    linkedProviderLabel: 'Provider / Driver',
    linkedProviderInstalledBadge: 'Terpasang',
    linkedHostLabel: 'Host Remote / Data Source',
    linkedHostPlaceholder: 'mis. 192.168.1.50 atau SERVER\\INSTANCE',
    linkedDefaultCatalogLabel: 'Database / Katalog Bawaan',
    linkedProviderStringLabel: 'Provider String (Opsional)',
    linkedAuthModeLabel: 'Pemetaan Login Remote',
    linkedAuthRemoteCreds: 'Gunakan Username & Password Remote',
    linkedAuthSelfImpersonate: 'Gunakan Konteks Login Saat Ini (Impersonasi)',
    linkedAuthNoSecurity: 'Tanpa Konteks Keamanan',
    linkedRemoteUserLabel: 'Username Remote',
    linkedRemotePassLabel: 'Password Remote',
    linkedEnableRpcCheck: 'Aktifkan RPC & RPC Out (izinkan eksekusi stored procedure remote)',
    linkedTestAfterCreateCheck: 'Uji koneksi otomatis setelah dibuat',
    linkedCreateFdwExtCheck: 'Pastikan ekstensi postgres_fdw aktif (CREATE EXTENSION IF NOT EXISTS)',
    linkedShowSqlPreview: 'Pratinjau SQL',
    linkedHideSqlPreview: 'Sembunyikan Pratinjau SQL',
    linkedOpenInEditorBtn: 'Buka di Tab Kueri',
    linkedCreateBtn: 'Simpan Server Tertaut',
    linkedCreatingBtn: 'Menyimpan...',
    linkedCreatedToast: 'Server tertaut berhasil ditambahkan',
    linkedCreatedTestWarnToast: 'Server dibuat, namun uji koneksi memberi peringatan',
    treeAdministerGroup: 'Administrasi',
    treeSystemInfoGroup: 'Info Sistem',
    treeSessionManager: 'Manajer Sesi',
    treeLockManager: 'Manajer Kunci (Lock)',
    treeJobsEvents: 'Jobs & Penjadwal',
    treeServerProperties: 'Properti Server',
    treeEncodings: 'Encoding & Charset',
    treeCollations: 'Kolasi (Collations)',
    treeExtensionsPg: 'Ekstensi Database',
    treeAvailableExtensionsPg: 'Ekstensi Tersedia',
    treeServerConfigsMssql: 'Konfigurasi Server',
    treeStorageEnginesMysql: 'Storage Engine',
    treePluginsMysql: 'Plugin Terpasang',
    treeCompileOptionsSqlite: 'Opsi Kompilasi',
    treeDatabaseOverview: 'Ringkasan & Ukuran Database',
    diagFilterPlaceholder: 'Saring baris diagnostik...',
    selectTop1000: 'Tampilkan 1000 Baris Teratas',
    scriptAsCreate: 'Buat Skrip CREATE',
    scriptAsInsert: 'Buat Skrip INSERT',
    scriptAsSelect: 'Buat Skrip SELECT',
    openObjectDetails: 'Buka Detail Objek',
    editTableStructureMenu: 'Edit Struktur Tabel',
    ctxNewQueryHere: 'Kueri Baru',
    ctxUseInActiveTab: 'Pakai di Tab Kueri Aktif',
    ctxCreateDatabase: 'Buat Database Baru...',
    ctxCreateDatabaseTitle: 'Buat Database Baru',
    ctxCreateDatabaseNamePlaceholder: 'mis. reporting_db',
    ctxNewTableSql: 'Buat Tabel Baru (SQL)',
    ctxNewViewSql: 'Buat View Baru (SQL)',
    ctxNewProcedureSql: 'Buat Prosedur Baru (SQL)',
    ctxNewFunctionSql: 'Buat Fungsi Baru (SQL)',
    ctxCopyName: 'Salin Nama',
    ctxRefreshNode: 'Segarkan',
    ctxConfirmDeleteConn: 'Hapus profil koneksi tersimpan ini?',
    ctxPin: 'Sematkan',
    ctxUnpin: 'Lepas Sematan',
    ctxPinnedSection: 'Disematkan',
    ctxDefaultBadge: 'Default',
    ctxSetDefaultDb: 'Jadikan Database Default',
    ctxClearDefaultDb: 'Hapus Database Default',
    ctxCopyPlainName: 'Nama Saja',
    ctxCopyQuotedName: 'Nama Ber-kutip',
    ctxCopyQualifiedName: 'Nama Lengkap (Skema.Objek)',
    ctxCopyAllColumns: 'Daftar Semua Kolom',
    ctxCopyConnInfo: 'Salin Info Koneksi',
    ctxCopyConnUrl: 'URL Koneksi',
    ctxCopyHostDbJson: 'Host & Database (JSON)',
    ctxBrowseObjects: 'Jelajahi Objek & Ukuran',
    ctxCreateSchema: 'Buat Skema...',
    ctxExecuteSqlFile: 'Eksekusi File SQL...',
    ctxSearchInTree: 'Cari / Filter Objek',
    ctxExportDataDict: 'Ekspor Kamus Data (.md)',
    ctxExportDbStructure: 'Ekspor Struktur DDL (.sql)',
    ctxViewData: 'Lihat Data',
    ctxViewDdl: 'Lihat DDL',
    ctxViewStructure: 'Lihat Kolom',
    ctxRenameTable: 'Ganti Nama...',
    ctxGenerateModel: 'Generate Model',
    ctxGenerateSqlMenu: 'Hasilkan SQL',
    ctxCopyGeneratedSqlMenu: 'Salin SQL',
    ctxExportDataMenu: 'Ekspor Data',
    ctxExportSqlInsert: 'Skrip SQL INSERT (.sql)',
    ctxExportStructureSql: 'Ekspor Struktur (.sql)',
    ctxCloneTableEmpty: 'Klon sebagai Tabel Baru...',
    ctxCloneTableWithData: 'Salin Tabel (Beserta Data)...',
    ctxMoreDangerMenu: 'Lainnya',
    ctxTruncateTable: 'Kosongkan Tabel (TRUNCATE)...',
    ctxDropObject: 'Hapus (DROP)',
    ctxUseFullMenu: 'Gunakan menu lengkap',
    ctxExpandFolder: 'Buka Folder',
    ctxCollapseFolder: 'Tutup Folder',
    ctxOpenDiagInQueryTab: 'Buka SQL di Tab Kueri',
    ctxCopyDiagSql: 'Salin SQL Diagnostik',
    ctxFilterByColumn: 'Kueri Filter Kolom Ini',
    ctxDisconnect: 'Putuskan Koneksi (Disconnect)',
    ctxConfirmDisconnectTx:
      'Masih ada tab dengan transaksi terbuka atau perubahan struktur yang belum disimpan pada koneksi ini. Tetap putuskan koneksi dan jalankan ROLLBACK?',
    ctxMoveToGroup: 'Pindahkan ke Grup',
    ctxNewGroup: 'Buat Grup Baru...',
    ctxNewGroupPromptTitle: 'Pindahkan Koneksi ke Grup',
    ctxGroupPlaceholder: 'mis. Production, Staging, Local',
    ctxRemoveFromGroup: 'Keluarkan dari Grup',
    ctxEnvironmentTag: 'Label Lingkungan',
    ctxEnvNone: 'Tanpa Label',
    ctxEnvLocal: 'Local',
    ctxEnvDev: 'Development',
    ctxEnvStaging: 'Staging',
    ctxEnvProduction: 'Production',
    locateActiveTab: 'Sorot Posisi Tab Aktif di Explorer',
    catalogMatchesTitle: 'Hasil Katalog (Tabel & Kolom)',
    indexUnloadedDbsBtn: 'Pindai database belum dimuat',
    indexingCatalogProgress: 'Memindai katalog',
    exportingProgress: 'Mengekspor',
    exportCompletedMsg: 'Ekspor selesai',
    exportCappedWarningMsg:
      'Ekspor mencapai batas aman 50.000 baris; baris selebihnya tidak disertakan.',
    disconnectedMsg: 'Koneksi ditutup',
    connGroupLabel: 'Grup Folder',
    connEnvironmentLabel: 'Lingkungan',
    prodSqlPreviewWarning:
      'SERVER PRODUCTION: Periksa setiap baris perintah SQL dengan teliti sebelum dijalankan pada',

    explorerNavTab: 'Explorer',
    queryVaultNavTab: 'Vault',
    saveToVaultBtn: 'Simpan ke Vault',
    savedToVaultToast: 'Tersimpan',
    saveToVaultModalTitle: 'Simpan Kueri ke Vault Internal',
    editVaultItemTitle: 'Ubah Kueri Tersimpan',
    vaultScriptNameLabel: 'Judul Kueri',
    vaultScriptNamePlaceholder: 'mis. Rekonsiliasi Penjualan Bulanan',
    vaultCollectionLabel: 'Koleksi / Kategori (opsional)',
    vaultCollectionPlaceholder: 'mis. Laporan, Keuangan, DBA',
    vaultTargetContextLabel: 'Target Koneksi',
    vaultSearchPlaceholder: 'Cari judul kueri atau isi kode SQL...',
    vaultFilterAll: 'Semua',
    vaultFilterPinned: 'Disematkan',
    vaultEmptyTitle: 'Query Vault masih kosong',
    vaultEmptyHint:
      'Tekan Ctrl+S pada tab kueri mana saja untuk menyimpan skrip langsung di dalam DBVolt tanpa perlu memilih folder Windows.',
    vaultSaveActiveBtn: 'Simpan Kueri Aktif',
    vaultOpenInTab: 'Buka di Tab',
    vaultInsertIntoEditor: 'Sisipkan SQL ke Editor',
    vaultRenameOrTag: 'Ubah Judul / Koleksi...',
    vaultExportDiskSql: 'Ekspor ke File .sql Luar...',
    exportScriptToDiskMenu: 'Ekspor / Simpan File ke Disk (.sql)...',
    saveCopyToVaultMenu: 'Simpan ke Query Vault...',

    objSectionData: 'Data',
    objEditStructure: 'Edit Struktur',
    objColumnsPicker: 'Kolom',
    objTableInfoDdl: 'Info Tabel',
    objDefinition: 'Definisi SQL',
    objOpenInSqlTab: 'Buka Kueri',
    objColumnsCountUnit: 'Kolom',
    objWherePlaceholder: "mis. status = 'aktif' AND id > 10",
    objOrderByPlaceholder: 'mis. id DESC',
    objVirtualKey: 'Virtual Key',
    objVirtualKeyHint:
      'Pilih kolom pembeda baris unik bila tabel tidak memiliki Primary Key.',
    objRefresh: 'Segarkan',
    objAddRow: 'Tambah Baris',
    objDeleteRow: 'Hapus Baris',
    objSetNull: 'Set NULL',
    objDiscardChanges: 'Batalkan',
    objPreviewAndApply: 'Pratinjau & Simpan',
    objTotalRowsPrefix: 'Total',
    objCountTotalRows: 'hitung total baris',
    objCountingRows: 'menghitung...',
    objExportBtn: 'Ekspor',
    objExportCsv: 'Ekspor Halaman Ini (.csv)',
    objExportJson: 'Ekspor Halaman Ini (.json)',
    objSelectAllCols: 'Tampilkan Semua',
    objResetCols: 'Reset',
    objSearchColumns: 'Cari kolom...',
    objNoPkBanner:
      'Tabel tidak memiliki Primary Key. Pilih kolom Virtual Key di atas untuk mengaktifkan ubah & hapus baris.',
    objViewReadOnlyBanner:
      'Data View bersifat baca-saja. Buka Definisi SQL untuk mengubah dan menyimpan ulang View ini.',
    objDirtyReloadConfirm:
      'Masih ada perubahan baris yang belum disimpan. Buang perubahan dan muat ulang data?',
    objAddColumn: 'Tambah Kolom',
    objColNameHeader: 'Kolom',
    objColTypeHeader: 'Tipe',
    objColLengthHeader: 'Panjang',
    objColNullableHeader: 'Nullable',
    objColPkHeader: 'Kunci Utama',
    objColDefaultHeader: 'Default',
    objColCommentHeader: 'Komentar',
    objColAdvancedHeader: 'Lanjutan',
    objColKeyHeader: 'Kunci',
    objColExtraHeader: 'Atribut',
    objColActionsHeader: 'Aksi',
    objInsertColBelow: 'Sisipkan kolom di bawah',
    objDuplicateCol: 'Duplikat kolom',
    objDropColumn: 'Hapus kolom',
    objRestoreColumn: 'Batalkan hapus',
    objAutoIncrementLabel: 'Auto Increment',
    objStructTabDdl: 'DDL',
    objStructTabColumns: 'Kolom',
    objStructTabIndexes: 'Indeks',
    objStructTabForeignKeys: 'Kunci Asing',
    objDensityCompact: 'Ringkas',
    objDensityComfortable: 'Lega',
    objSearchColComment: 'Cari kolom/komentar...',
    objSqlPreviewPanel: 'Pratinjau SQL',
    objNoChanges: 'Tidak ada perubahan',
    objApplyChangesBtn: 'Terapkan Perubahan',
    objIndexNameHeader: 'Nama Indeks',
    objIndexColsHeader: 'Kolom',
    objIndexTypeHeader: 'Tipe',
    objIndexUniqueHeader: 'Sifat',
    objFkNameHeader: 'Nama Constraint',
    objFkSourceColHeader: 'Kolom Asal',
    objFkTargetTableHeader: 'Tabel Referensi',
    objFkTargetColHeader: 'Kolom Referensi',
    objEditCommentTitle: 'Edit Komentar Kolom',
    objNewBadge: 'BARU',
    objModifiedBadge: 'DIUBAH',
    objDropBadge: 'HAPUS',
    objSqliteAlterHint:
      'SQLite mendukung tambah, ganti nama, dan hapus kolom. Mengubah tipe atau nullable kolom lama secara langsung tidak didukung SQLite.',
    objCopySql: 'Salin SQL',
    objCopiedSql: 'Tersalin',
    objReloadDefinition: 'Muat Ulang dari Server',
    objPreviewTitle: 'Pratinjau Perubahan SQL',
    objPreviewSubtitle:
      'Periksa skrip SQL di bawah ini sebelum dijalankan ke server database.',
    objMysqlDdlWarning:
      'MySQL menjalankan perintah DDL secara auto-commit. Bila perintah CREATE gagal setelah DROP, MySQL tidak bisa melakukan rollback otomatis.',
    objExecuteChanges: 'Jalankan Perubahan',
    objExecutingChanges: 'Menjalankan...',
    objChangesApplied: 'Perubahan tersimpan',

    txOpenBadge: 'TX AKTIF',
    emptyWorkspaceTitle: 'Belum ada tab kueri terbuka',
    emptyWorkspaceSubtitle:
      'Buat kueri baru, buka file .sql, atau klik ganda tabel di Explorer.',
    uncommittedTxTitle: 'Transaksi Belum Di-Commit',
    uncommittedTxCloseBody:
      'Tab ini masih menahan transaksi terbuka (BEGIN TRAN tanpa COMMIT). Menutup tab akan menjalankan ROLLBACK otomatis agar kunci tabel dilepas.',
    uncommittedTxSwitchBody:
      'Mengganti koneksi atau database pada tab ini akan menjalankan ROLLBACK otomatis pada transaksi yang sedang terbuka.',
    cancel: 'Batal',
    rollbackAndClose: 'Rollback & Tutup',
    rollbackAndSwitch: 'Rollback & Ganti',

    runQuery: 'Jalankan',
    runSelection: 'Jalankan Seleksi',
    runCurrentQuery: 'Jalankan Kueri Ini',
    runAllQueries: 'Jalankan Semua',
    runThisStatementTooltip: 'Jalankan pernyataan SQL ini',
    closeResultsBtn: 'Tutup Panel Hasil',
    showResultsBtn: 'Tampilkan Hasil',
    dismissResultSetTooltip: 'Tutup tabel hasil ini',
    formatSqlBtn: 'Format',
    formatStyleSection: 'Gaya Format SQL',
    formatStyleStandard: 'Standar Rapi',
    formatStyleStandardDesc: 'Kolom tersusun rapi ke bawah dengan indentasi ON / AND',
    formatStyleCompact: 'Ringkas Satu Baris',
    formatStyleCompactDesc: 'Setiap klausa utama diringkas dalam satu baris',
    formatStyleRiver: 'Rata Kanan (River)',
    formatStyleRiverDesc: 'Kata kunci SELECT / FROM / WHERE sejajar vertikal',
    autoFormatSqlToggle: 'Format Otomatis (Auto-Format)',
    autoFormatSqlHint: 'Otomatis merapikan saat ketik titik koma (;), tempel, atau Jalankan',
    autoAliasToggle: 'Auto-Alias Tabel',
    autoAliasHint: 'Sisipkan alias otomatis pada FROM / JOIN (users → users u)',
    shortcutFormatSql: 'Format skrip SQL atau seleksi',
    sqlIssueSingular: 'error',
    sqlIssuePlural: 'error',
    cancelQuery: 'Hentikan',
    selectConnectionPlaceholder: 'Pilih Koneksi',
    selectDatabasePlaceholder: 'Database',
    rowLimitLabel: 'Batas',
    rowsUnit: 'baris',
    noLimit: 'Tanpa Batas',

    resultsTab: 'Hasil',
    messagesTab: 'Pesan',
    affectedLabel: 'terpengaruh',
    recordInspectorBtn: 'Inspektor',
    hideInspectorBtn: 'Tutup Inspektor',
    executingBatch: 'Menjalankan batch SQL...',
    emptyResultsPrompt:
      'Tekan F5 atau Ctrl+Enter untuk menjalankan SQL, atau klik ganda tabel di Explorer.',
    noTabularResults: 'Perintah selesai tanpa output tabel. Lihat tab Pesan untuk detail.',
    zeroRowsReturned: 'Kueri menghasilkan 0 baris.',
    cappedAtLimit: 'Dibatasi sesuai limit baris',
    noServerMessages: 'Tidak ada pesan server.',
    lineLabel: 'Baris',

    recordInspectorTitle: 'Inspektor Baris',
    rowLabel: 'Baris',
    filterColumnsPlaceholder: 'Saring kolom...',
    openInTab: 'Buka Tab',
    loadingReferencedRow: 'Memuat baris referensi...',
    noReferencedRow: 'Baris induk tidak ditemukan.',

    chooseEngineTitle: 'Pilih Mesin Database',
    chooseEngineSubtitle: 'Pilih jenis database terlebih dahulu sebelum mengisi detail koneksi.',
    searchEnginePlaceholder: 'Cari mesin database...',
    relationalCategory: 'Database Relasional',
    tabConnection: 'Koneksi',
    tabTlsSsl: 'TLS / SSL',
    tabAdvanced: 'Lanjutan',
    urlOptionalLabel: 'URL (opsional)',
    parseUrlTooltip: 'Isi kolom otomatis dari URL',
    generatedUrlLabel: 'URL Koneksi yang Dihasilkan',
    copyUrlTooltip: 'Salin URL Koneksi',
    nameShortLabel: 'Nama',
    nameAutoPlaceholder: 'Nama koneksi, dibuat otomatis jika kosong',
    typeShortLabel: 'Tipe',
    changeEngineTooltip: 'Ganti mesin database',
    colorShortLabel: 'Warna',
    hostShortLabel: 'Host',
    userShortLabel: 'Pengguna',
    databaseShortLabel: 'Database',
    optionalPlaceholder: 'Opsional',
    savePasswordCheck: 'Simpan kata sandi',
    showPasswordTooltip: 'Tampilkan kata sandi',
    hidePasswordTooltip: 'Sembunyikan kata sandi',
    backBtn: 'Sebelumnya',
    testShortBtn: 'Uji',
    saveAndConnectBtn: 'Simpan & Hubungkan',
    tlsTabDescription:
      'Enkripsi lalu lintas data antara DBVolt dan server database. Sertifikat self-signed pengembangan lokal tetap didukung.',
    dpapiSecurityNote:
      'Kata sandi yang disimpan dienkripsi secara lokal memakai Windows DPAPI (safeStorage) dan tidak pernah ditulis dalam teks biasa.',
    editConnectionTitle: 'Ubah Koneksi',
    newConnectionTitle: 'Koneksi Baru',
    databaseEngine: 'Mesin Database',
    connectionName: 'Nama Koneksi',
    sqliteFileLabel: 'File Database SQLite',
    browseFile: 'Pilih File...',
    readOnlyMode: 'Buka dalam mode baca-saja (read-only)',
    hostInstanceLabel: 'Host / Instance Server',
    portLabel: 'Port',
    defaultDatabaseLabel: 'Database Bawaan',
    authenticationLabel: 'Autentikasi',
    authSqlLogin: 'Login SQL Server',
    authWindowsIntegrated: 'Windows Authentication (ODBC Terintegrasi)',
    authNtlmDomain: 'Windows NTLM (Domain + Kredensial)',
    usernameLabel: 'Nama Pengguna',
    passwordLabel: 'Kata Sandi',
    encryptedDpapiHint: '(Terenkripsi DPAPI)',
    keepStoredPasswordPlaceholder: 'Kosongkan untuk tetap memakai sandi tersimpan',
    windowsDomainLabel: 'Domain Windows',
    useSslTls: 'Gunakan koneksi terenkripsi SSL / TLS',
    testConnection: 'Uji Koneksi',
    testingConnection: 'Menguji...',
    connectedLabel: 'Terhubung',
    duplicateBtn: 'Duplikasi',
    deleteBtn: 'Hapus',
    saveConnectionBtn: 'Simpan Koneksi',
    savingConnection: 'Menyimpan...',
    sqlitePathRequired: 'Silakan pilih atau isi lokasi file database SQLite.',
    unsavedBadge: 'Belum Tersimpan',
    unsavedTabCloseTitle: 'Perubahan Belum Tersimpan',
    unsavedQueryCloseBody:
      'Kueri SQL ini memiliki perubahan yang belum disimpan. Simpan terlebih dahulu atau buang perubahan?',
    unsavedObjectCloseBody:
      'Objek ini memiliki perubahan data, struktur, atau DDL yang belum diterapkan ke database. Tinjau perubahan terlebih dahulu atau buang dan tutup?',
    unsavedSectionSwitchTitle: 'Ada Perubahan yang Belum Diterapkan',
    unsavedSectionSwitchBody:
      'Berpindah tampilan akan membuang perubahan yang belum diterapkan pada bagian ini. Lanjutkan dan buang perubahan?',
    unsavedAppExitTitle: 'Ada Perubahan Belum Tersimpan',
    unsavedAppExitBody:
      'Tab berikut masih memiliki perubahan yang belum disimpan atau transaksi aktif:',
    saveAndCloseBtn: 'Simpan & Tutup',
    discardAndCloseBtn: 'Buang & Tutup',
    discardAndSwitchBtn: 'Buang & Pindah',
    discardAndExitBtn: 'Buang & Keluar',
    reviewChangesBtn: 'Tinjau Perubahan',

    multiDbRunBtn: 'Jalankan Multi-Database (Bandingkan)',
    shortcutMultiDbRun: 'Jalankan & bandingkan di beberapa database',
    multiDbPopoverTitle: 'Eksekusi & Pembanding Multi-Database',
    multiDbPopoverSubtitle:
      'Pilih 2 atau lebih database (mis. Trial & Live) untuk dieksekusi paralel sekaligus dibandingkan.',
    multiDbSearchPlaceholder: 'Cari koneksi atau nama database...',
    multiDbMatchActiveDbBtn: 'Pilih nama DB sama di semua koneksi',
    multiDbClearSelectionBtn: 'Reset',
    multiDbSelectedCount: 'target dipilih',
    multiDbExecuteCompareBtn: 'Jalankan & Bandingkan',
    multiDbExecuteSingleBtn: 'Jalankan Target',
    multiDbProdWriteWarning:
      'Perintah ubah data/DDL terdeteksi dengan target PRODUCTION terpilih. Periksa kembali sebelum dijalankan.',
    multiDbWriteWarning:
      'Perintah ubah data/DDL terdeteksi: kueri ini akan dijalankan di semua database yang dicentang.',
    multiDbNoDbsLoaded: 'Memuat daftar database...',
    compareBaselineLabel: 'Acuan / Trial (A)',
    compareTargetLabel: 'Pembanding / Live (B)',
    compareSwapBtn: 'Tukar A ↔ B',
    compareKeyColLabel: 'Kunci Baris',
    compareKeyAuto: 'Otomatis',
    compareFilterAllDiffs: 'Perbedaan',
    compareFilterModified: 'Berubah',
    compareFilterOnlyLeft: 'Hanya di A',
    compareFilterOnlyRight: 'Hanya di B',
    compareFilterIdentical: 'Sama Persis',
    compareFilterAllRows: 'Semua Baris',
    compareSchemaMismatchTitle: 'Perbedaan Struktur Kolom',
    compareColOnlyIn: 'Hanya ada di',
    compareColTypeMismatch: 'Tipe berbeda',
    compareNoDiffsFound: 'Kedua database menghasilkan baris dan struktur kolom yang sama persis.',
    compareSyncInsertAToB: 'SQL INSERT Kurang → B',
    compareSyncInsertBToA: 'SQL INSERT Kurang → A',
    compareStatusHeader: 'Status',
    compareStatusModified: 'BERUBAH',
    compareStatusOnlyA: 'HANYA A',
    compareStatusOnlyB: 'HANYA B',
    compareStatusIdentical: 'SAMA',
    exportMenuBtn: 'Ekspor',
    copyMenuBtn: 'Salin',
    copiedToast: 'Tersalin',
    exportFormatCsv: 'CSV (UTF-8 Excel) (.csv)',
    exportFormatExcel: 'Excel Workbook (.xls)',
    exportFormatJson: 'JSON Array (.json)',
    exportFormatSqlInsert: 'Skrip SQL INSERT (.sql)',
    exportFormatMarkdown: 'Tabel Markdown (.md)',
    openSqlInsertInTab: 'Buka SQL INSERT di Tab Kueri',

    editorCtxCountRows: 'Hitung Jumlah Baris (SELECT COUNT(*))',
    editorCtxCut: 'Potong (Cut)',
    editorCtxCopy: 'Salin SQL',
    editorCtxPaste: 'Tempel (Paste)',
    editorCtxCopyAsCodeMenu: 'Salin ke Query Builder / Kode',
    editorCtxCodeLaravel: 'Laravel Query Builder (DB::table)',
    editorCtxCodeCi3: 'CodeIgniter 3 ($this->db)',
    editorCtxCodeCi4: 'CodeIgniter 4 ($db->table)',
    editorCtxCodeKnex: 'Knex.js / TypeScript (db())',
    editorCtxCodePdo: 'PHP PDO Prepared ($pdo->prepare)',
    editorCtxCodePrisma: 'Prisma Raw ($queryRaw)',
    editorCtxCodeOneLine: 'SQL Satu Baris (Ringkas)',
    editorCtxFormatSelection: 'Format Blok Seleksi',
    editorCtxToggleComment: 'Komentar Baris (--)',
    editorCtxUppercaseKeywords: 'Kapitalkan Kata Kunci SQL',
    editorCtxOpenSelectionInTab: 'Buka Seleksi di Tab Baru',
    editorCtxSaveSelectionToVault: 'Simpan Seleksi ke Query Vault...',
    editorCtxCopiedCodeToast: 'Kode disalin ke clipboard',

    resQuickFilterPlaceholder: 'Cari di hasil tabel...',
    resShowingRows: 'dari',
    resEditTargetLabel: 'Target Edit',
    resReadOnlyBadge: 'Baca-Saja',
    resReadOnlyGroupReason: 'Hasil kueri agregat, DISTINCT, UNION, atau subquery bersifat baca-saja.',
    resReadOnlyKeyMissingHint:
      'Sertakan Primary Key pada SELECT atau pilih Virtual Key agar sel bisa diedit.',
    resReadOnlyJoinRowNullKey: 'Baris outer-join tanpa pasangan (kunci NULL) dikunci baca-saja.',
    resAddRowSingleTableHint: 'Tambah Baris tersedia pada hasil SELECT 1 tabel.',
    resOpenPatchSqlBtn: 'Buka Patch SQL',
    resMaximizeBtn: 'Perbesar Panel Hasil',
    resRestoreBtn: 'Kembalikan Tampilan Split',
    resPinColumn: 'Sematkan Kolom di Kiri',
    resUnpinColumn: 'Lepas Sematan Kolom',
    resEditCell: 'Ubah Nilai Sel',
    resFillSelectedCells: 'Isi Massal Sel Terpilih...',
    resFillPromptTitle: 'Masukkan nilai baru untuk semua sel terpilih (ketik NULL untuk SQL NULL):',
    resViewFullValue: 'Lihat Isi Lengkap / JSON...',
    resPrettyJsonMode: 'Format JSON',
    resRawTextMode: 'Teks Asli',
    resCopyCell: 'Salin Nilai Sel',
    resCopyColumn: 'Salin Seluruh Kolom',
    resCopyRowAsMenu: 'Salin Baris Sebagai',
    resFilterEquals: 'Saring Nilai Ini',
    resFilterNotEquals: 'Kecualikan Nilai Ini',
    resClearFilter: 'Hapus Filter Cepat',
    resFkLookupPlaceholder: 'Cari data referensi...',
    resFkLoading: 'Memuat pilihan referensi...',
    resFkNoMatches: 'Tidak ada data referensi yang cocok.',
    resAggCount: 'Terpilih',
    resAggNulls: 'Null',
    resAggSum: 'Total',
    resAggAvg: 'Rata-rata',
    resAggMin: 'Min',
    resAggMax: 'Maks',
    resOpenTxApplyNotice:
      'Tab aktif sedang menahan transaksi terbuka: perubahan akan dijalankan di dalam transaksi tersebut hingga kamu menjalankan COMMIT atau ROLLBACK.',
    resDirtyOverwriteConfirm:
      'Masih ada perubahan sel di tabel hasil yang belum diterapkan. Buang perubahan dan lanjutkan?',
    resGeneratedKeyLockHint: 'Baris baru tersimpan (jalankan ulang F5 untuk memuat ID otomatis)',

    defaultRowLimitSection: 'Limit Data Kueri Bawaan',
    defaultRowLimitDesc: 'Batas baris awal untuk tab kueri baru (bawaan 100, bisa diubah kapan saja).',
    customRowLimitPlaceholder: 'Angka kustom...',
    applyRowLimitBtn: 'Terapkan',
    splitEditorRightBtn: 'Split Editor ke Kanan (Ctrl+Alt+\\)',
    closeSplitEditorBtn: 'Gabungkan Split Editor',
    moveTabRightMenu: 'Pindahkan ke Grup Kanan',
    moveTabLeftMenu: 'Pindahkan ke Grup Kiri',
    duplicateTabRightMenu: 'Buka Salinan di Grup Kanan',
    closeTabMenu: 'Tutup Tab',
    closeOthersInGroupMenu: 'Tutup Tab Lain di Grup Ini',
    splitResultsSideBySideBtn: 'Jejerkan Hasil (Kiri | Kanan)',
    stackResultsBtn: 'Tumpuk Hasil (Atas | Bawah)',
    splitResultTabHint: 'Bandingkan bersebelahan',
    closeSplitResultHint: 'Tutup panel hasil sebelah',
    secondaryResultLabel: 'Hasil Pembanding',

    safeGuardTitle: 'Peringatan Kueri Berisiko Tinggi',
    safeGuardProdBanner: 'KONEKSI PRODUCTION: Periksa ulang setiap perintah sebelum melanjutkan.',
    safeGuardBody: 'Perintah berikut dapat menghapus atau mengubah seluruh data tanpa filter WHERE:',
    safeGuardExecuteBtn: 'Tetap Jalankan',
    safeGuardDeleteNoWhere: 'DELETE tanpa WHERE',
    safeGuardUpdateNoWhere: 'UPDATE tanpa WHERE',
    safeGuardTruncate: 'TRUNCATE TABLE',
    safeGuardDrop: 'DROP objek / database',
    commitTxBtn: 'Commit',
    rollbackTxBtn: 'Rollback',
    findInEditorTooltip: 'Cari & Ganti (Ctrl+F / Ctrl+H)',
    historyNavTab: 'Riwayat',
    historySearchPlaceholder: 'Cari SQL, DB, atau pesan error...',
    historyErrorsOnly: 'Error saja',
    historyClearBtn: 'Bersihkan',
    historyEmptyTitle: 'Belum ada riwayat eksekusi',
    historyEmptyHint: 'Setiap kueri yang dijalankan akan tercatat otomatis di sini.',
    historyOpenNewTab: 'Buka di Tab Baru',
    historyInsertSql: 'Sisipkan ke Editor Aktif',
    exportScopeAll: 'Semua baris',
    exportScopeSelected: 'Baris terpilih',
    autoRefreshOff: 'Mati',
    autoRefreshLabel: 'Segarkan otomatis',
    wordWrapToggleBtn: 'Bungkus teks sel',
    showDiagramMenu: 'Lihat Diagram',
    editorCtxOpenInBuilder: 'Ubah di Visual Query Builder',
    diagramTabPrefix: 'Diagram',
    diagramConnectedOnly: 'Terhubung',
    diagramAllSchemaTables: 'Semua Tabel',
    diagramFitView: 'Pas Layar',
    diagramResetLayout: 'Reset Tata Letak',
    diagramCopyMermaid: 'Salin Mermaid',
    diagramExportSvg: 'Ekspor SVG',
    diagramNoTablesTitle: 'Tidak ada tabel untuk diagram',
    diagramNoTablesHint: 'Pilih tabel/skema atau kueri SQL dengan klausa FROM / JOIN untuk menampilkan relasi.',
    diagramOpenTable: 'Buka tabel',
    diagramSearchPlaceholder: 'Cari tabel...',
    diagramSelectedColsOnly: 'Kolom dipilih',
    diagramAllColumns: 'Semua kolom',
    explainPlanBtn: 'Explain',
    explainTab: 'Explain Plan',
    explainScanWarning: 'Full Scan',
    explainRawToggle: 'Plan Mentah',
    explainNoPlan: 'Tidak ada langkah execution plan yang dikembalikan.',
    resultModeGrid: 'Tabel',
    resultModeChart: 'Grafik',
    resultModeSummary: 'Ringkasan',
    chartNoNumericData: 'Pilih kolom Y numerik atau ubah agregasi ke Count.',
    summaryTotalRows: 'Total Baris',
    summaryColumns: 'Kolom',
    summaryCompleteness: 'Kelengkapan',
    summaryNullCells: 'Sel NULL',
    objStructTabConstraints: 'Constraints',
    objStructTabTriggers: 'Triggers',
    objConstraintNameHeader: 'Nama Constraint',
    objConstraintTypeHeader: 'Tipe',
    objConstraintDefHeader: 'Kolom / Definisi',
    objTriggerNameHeader: 'Nama Trigger',
    objTriggerStatusHeader: 'Status',
    objTriggerDdlHeader: 'Definisi',
    objPrimaryKeyBadge: 'Primary Key',
    objIndexBadge: 'Index',
    rowCtxCopyCell: 'Salin Nilai Sel',
    rowCtxCopyRowJson: 'Salin Baris sebagai JSON',
    rowCtxCopyRowInsert: 'Salin Baris sebagai SQL INSERT',
    rowCtxInspectRow: 'Inspeksi Baris',
    rowCtxFilterByCell: 'Filter Berdasarkan Sel Ini',
    rowCtxEditCell: 'Edit Sel',
    rowCtxSetNull: 'Set Sel ke NULL',
    rowCtxDuplicateRow: 'Duplikat Baris ke Draft',
    rowCtxDeleteRow: 'Tandai Hapus Baris',
    rowCtxRestoreRow: 'Batalkan Hapus Baris',
    colCtxCopyName: 'Salin Nama Kolom',
    colCtxCopyAllNames: 'Salin Semua Nama Kolom',
    colCtxSortAsc: 'Urutkan Naik (ASC)',
    colCtxSortDesc: 'Urutkan Turun (DESC)',
    colCtxFreeze: 'Bekukan Kolom (Pin Kiri)',
    colCtxUnfreeze: 'Lepas Bekukan Kolom',
    colCtxFilterNotNull: 'Filter: IS NOT NULL',
    colCtxCopyScreenshot: 'Salin Screenshot Tabel (PNG)',
    colCtxSaveScreenshot: 'Simpan Screenshot (.png)',
    emptyCtxClearFilter: 'Hapus Filter WHERE / ORDER BY',
    emptyCtxCopyTableName: 'Salin Nama Tabel',
    emptyCtxCopySelectSql: 'Salin Query SELECT',
    emptyCtxOpenQueryTab: 'Buka di Tab Query Baru',
    aiAssistantTitle: 'Asisten SQL AI',
    aiAskBtn: 'Tanya AI',
    aiConfigureBtn: 'Atur AI',
    aiQuickExplain: 'Jelaskan Query',
    aiQuickOptimize: 'Optimalkan Query',
    aiQuickFixError: 'Perbaiki Error',
    aiEmptyTitle: 'Tanyakan apa saja soal SQL atau skema database',
    aiEmptyHint: 'Hanya metadata tabel & kolom yang dikirim ke penyedia AI Anda; isi baris data tidak pernah dikirim.',
    aiReplaceSelection: 'Ganti Teks Terpilih',
    aiThinking: 'Sedang berpikir...',
    aiPromptPlaceholder: 'Tulis kebutuhan query SQL Anda (Enter untuk kirim)...',
    aiSendBtn: 'Kirim',
    aiSettingsSection: 'Asisten AI',
    aiSettingsDesc: 'Sambungkan OpenAI, Gemini, Anthropic Claude, atau Ollama lokal. API key terenkripsi lokal.',
    aiSaveConfigBtn: 'Simpan Pengaturan AI',
    aiSavedToast: 'Tersimpan',
    ctxAddToAi: 'Tambahkan ke AI',
  },
};

export function getTranslations(lang: UiLanguage): TranslationDictionary {
  return TRANSLATIONS[lang] ?? TRANSLATIONS.en;
}
