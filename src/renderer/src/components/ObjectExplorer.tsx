import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightCircle,
  BookOpen,
  Braces,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsLeft,
  Clock,
  Code2,
  Columns3,
  Copy,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCode2,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  FolderTree,
  HardDrive,
  Info,
  KeyRound,
  Layers,
  Link2,
  ListFilter,
  Lock,
  MoreHorizontal,
  Pin,
  PinOff,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Server,
  Settings2,
  SlidersHorizontal,
  Table2,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { buildConnectionUrl } from '../../../shared/connection-url';
import {
  buildDiagnosticQuery,
  formatConnectionSubtitle,
  getAdministerItemsForDialect,
  getSystemInfoItemsForDialect,
  type DiagnosticKind,
} from '../../../shared/db-diagnostics';
import {
  formatResultSetCsv,
  formatResultSetJson,
} from '../../../shared/export-formatters';
import { qualifyObject, quoteIdent } from '../../../shared/sql-mutations';
import type {
  BatchResultSet,
  ColumnMeta,
  ConnectionProfile,
  DbDialect,
  SchemaObjectSummary,
} from '../../../shared/types';
import { getTranslations, type TranslationDictionary } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import {
  buildCloneTableStatement,
  buildDdlActionStatement,
  buildMarkdownDataDictionary,
  buildRenameTableStatement,
  buildTableCrudScript,
  formatRowsAsSqlInserts,
  generateCodeModel,
  type CodeModelTarget,
  type TableCrudMode,
} from '../utils/explorer-actions';
import {
  applyObjectMutationsWithFallback,
  fetchObjectDataWithFallback,
  fetchSchemaTriggersWithFallback,
  fetchTableIndexesWithFallback,
  type SchemaTriggerInfo,
  type TableIndexInfo,
} from '../utils/object-data-client';
import {
  ExplorerContextMenu,
  type ExplorerMenuEntry,
} from './ExplorerContextMenu';
import {
  buildCreateDatabaseStatement,
  buildNewObjectTemplateSql,
  dialectUsesSchemas,
  groupSchemaObjectsByCategory,
  type ExplorerCategoryKind,
} from './explorer-tree';
import { SqlPreviewModal } from './SqlPreviewModal';

type ExplorerContextTarget =
  | { nodeType: 'connection'; x: number; y: number; connection: ConnectionProfile }
  | { nodeType: 'databasesGroup'; x: number; y: number; connection: ConnectionProfile; groupKey: string }
  | { nodeType: 'database'; x: number; y: number; connection: ConnectionProfile; database: string }
  | { nodeType: 'schema'; x: number; y: number; connection: ConnectionProfile; database: string; schema: string }
  | {
      nodeType: 'category';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      category: ExplorerCategoryKind | 'trigger';
      nodeKey: string;
    }
  | {
      nodeType: 'object';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      object: SchemaObjectSummary;
    }
  | {
      nodeType: 'triggerItem';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      trigger: SchemaTriggerInfo;
    }
  | {
      nodeType: 'tableSubGroup';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      table: string;
      subKind: 'columns' | 'indexes' | 'foreignKeys';
      nodeKey: string;
    }
  | {
      nodeType: 'columnItem';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      table: string;
      column: ColumnMeta;
    }
  | {
      nodeType: 'indexItem';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      table: string;
      index: TableIndexInfo;
    }
  | {
      nodeType: 'fkItem';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      table: string;
      column: ColumnMeta;
    }
  | {
      nodeType: 'adminGroup';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      groupKey: string;
    }
  | {
      nodeType: 'sysGroup';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      groupKey: string;
    }
  | {
      nodeType: 'diagnosticItem';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      diagKind: DiagnosticKind;
    };

interface PromptModalState {
  title: string;
  placeholder: string;
  initialValue: string;
  onSubmitName: (value: string) => void;
}

interface PendingSqlPreviewState {
  connection: ConnectionProfile;
  database: string;
  statements: string[];
  transactional: boolean;
  nonTransactionalWarning?: boolean;
  onSuccess?: () => Promise<void> | void;
}

const EXPANDED_STORAGE_KEY = 'dbvolt:explorer-expanded';
const PINNED_STORAGE_KEY = 'dbvolt:explorer-pinned';
const FULL_MENU_STORAGE_KEY = 'dbvolt:explorer-full-menu';

function loadStoredJson<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw) as T;
    }
  } catch {
    // Ignore storage error
  }
  return fallback;
}

function saveStoredJson(key: string, val: unknown): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(val));
    }
  } catch {
    // Ignore storage error
  }
}

function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const DIALECT_DOT: Record<ConnectionProfile['dialect'], string> = {
  mssql: '#60a5fa',
  postgres: '#818cf8',
  mysql: '#38bdf8',
  sqlite: '#34d399',
};

const DIALECT_SHORT_TAG: Record<DbDialect, string> = {
  mssql: 'MS',
  postgres: 'PG',
  mysql: 'MY',
  sqlite: 'SL',
};

const CATEGORY_COLOR: Record<ExplorerCategoryKind, string> = {
  table: '#60a5fa',
  view: '#c084fc',
  procedure: '#fbbf24',
  function: '#34d399',
};

function renderObjectKindIcon(kind: ExplorerCategoryKind): React.JSX.Element {
  const color = CATEGORY_COLOR[kind];
  switch (kind) {
    case 'table':
      return <Table2 className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
    case 'view':
      return <Eye className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
    case 'procedure':
      return <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
    case 'function':
      return <Braces className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
  }
}

function getCategoryLabel(kind: ExplorerCategoryKind, t: TranslationDictionary): string {
  switch (kind) {
    case 'table':
      return t.categoryTables;
    case 'view':
      return t.categoryViews;
    case 'procedure':
      return t.categoryProcedures;
    case 'function':
      return t.categoryFunctions;
  }
}

function getNewTemplateMenuLabel(kind: ExplorerCategoryKind, t: TranslationDictionary): string {
  switch (kind) {
    case 'table':
      return t.ctxNewTableSql;
    case 'view':
      return t.ctxNewViewSql;
    case 'procedure':
      return t.ctxNewProcedureSql;
    case 'function':
      return t.ctxNewFunctionSql;
  }
}

function getDiagnosticNodeLabel(
  dialect: DbDialect,
  kind: DiagnosticKind,
  t: TranslationDictionary
): string {
  switch (kind) {
    case 'databaseOverview':
      return t.treeDatabaseOverview;
    case 'sessions':
      return t.treeSessionManager;
    case 'locks':
      return t.treeLockManager;
    case 'jobs':
      return t.treeJobsEvents;
    case 'serverProperties':
      return t.treeServerProperties;
    case 'encodings':
      return t.treeEncodings;
    case 'collations':
      return t.treeCollations;
    case 'extensions':
      if (dialect === 'postgres') return t.treeExtensionsPg;
      if (dialect === 'mssql') return t.treeServerConfigsMssql;
      if (dialect === 'mysql') return t.treeStorageEnginesMysql;
      return t.treeCompileOptionsSqlite;
    case 'availableExtensions':
      if (dialect === 'postgres') return t.treeAvailableExtensionsPg;
      return t.treePluginsMysql;
  }
}

function renderDiagnosticNodeIcon(kind: DiagnosticKind): React.JSX.Element {
  switch (kind) {
    case 'databaseOverview':
      return <HardDrive className="h-3.5 w-3.5 shrink-0" style={{ color: '#60a5fa' }} />;
    case 'sessions':
      return <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: '#38bdf8' }} />;
    case 'locks':
      return <Lock className="h-3.5 w-3.5 shrink-0" style={{ color: '#fbbf24' }} />;
    case 'jobs':
      return <Clock className="h-3.5 w-3.5 shrink-0" style={{ color: '#a78bfa' }} />;
    case 'serverProperties':
      return <Server className="h-3.5 w-3.5 shrink-0" style={{ color: '#60a5fa' }} />;
    case 'encodings':
    case 'collations':
      return <Layers className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />;
    case 'extensions':
    case 'availableExtensions':
      return <Puzzle className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />;
  }
}

export function ObjectExplorer(): React.JSX.Element {
  const connections = useWorkspaceStore((s) => s.connections);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const language = useWorkspaceStore((s) => s.language);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const schemasByDb = useWorkspaceStore((s) => s.schemasByDb);
  const objectsBySchema = useWorkspaceStore((s) => s.objectsBySchema);
  const columnsByTable = useWorkspaceStore((s) => s.columnsByTable);
  const explorerLoading = useWorkspaceStore((s) => s.explorerLoading);
  const explorerErrors = useWorkspaceStore((s) => s.explorerErrors);

  const openConnectionModal = useWorkspaceStore((s) => s.openConnectionModal);
  const setConnectionDefaultDatabase = useWorkspaceStore(
    (s) => s.setConnectionDefaultDatabase
  );
  const duplicateConnection = useWorkspaceStore((s) => s.duplicateConnection);
  const deleteConnection = useWorkspaceStore((s) => s.deleteConnection);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const loadSchemas = useWorkspaceStore((s) => s.loadSchemas);
  const loadObjects = useWorkspaceStore((s) => s.loadObjects);
  const loadColumns = useWorkspaceStore((s) => s.loadColumns);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const openObjectTab = useWorkspaceStore((s) => s.openObjectTab);
  const openDiagnosticTab = useWorkspaceStore((s) => s.openDiagnosticTab);
  const updateTabTarget = useWorkspaceStore((s) => s.updateTabTarget);
  const runActiveQuery = useWorkspaceStore((s) => s.runActiveQuery);

  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const activeQueryTab =
    activeTab && (!activeTab.tabType || activeTab.tabType === 'query')
      ? activeTab
      : null;

  const [filterOpen, setFilterOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    loadStoredJson<Record<string, boolean>>(EXPANDED_STORAGE_KEY, {})
  );
  const [pinnedMap, setPinnedMap] = useState<Record<string, boolean>>(() =>
    loadStoredJson<Record<string, boolean>>(PINNED_STORAGE_KEY, {})
  );
  const [fullMenu, setFullMenu] = useState<boolean>(() =>
    loadStoredJson<boolean>(FULL_MENU_STORAGE_KEY, true)
  );
  const [menu, setMenu] = useState<ExplorerContextTarget | null>(null);

  const [indexesByTable, setIndexesByTable] = useState<Record<string, TableIndexInfo[]>>({});
  const [triggersBySchema, setTriggersBySchema] = useState<
    Record<string, SchemaTriggerInfo[]>
  >({});

  // Reusable input prompt modal (Create DB, Create Schema, Rename Table, Clone Table)
  const [promptModal, setPromptModal] = useState<PromptModalState | null>(null);
  const [promptInput, setPromptInput] = useState('');

  // Reusable transactional/DDL SQL Preview confirmation modal
  const [pendingPreview, setPendingPreview] = useState<PendingSqlPreviewState | null>(
    null
  );

  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const prevConnIdsRef = useRef<Set<string>>(new Set(connections.map((c) => c.id)));
  const hydratedStoredTreeRef = useRef(false);

  useEffect(() => {
    saveStoredJson(EXPANDED_STORAGE_KEY, expanded);
  }, [expanded]);

  useEffect(() => {
    saveStoredJson(PINNED_STORAGE_KEY, pinnedMap);
  }, [pinnedMap]);

  const handleToggleFullMenu = (next: boolean): void => {
    setFullMenu(next);
    saveStoredJson(FULL_MENU_STORAGE_KEY, next);
  };

  // Re-hydrate data for any persisted expanded nodes once connections load
  useEffect(() => {
    if (hydratedStoredTreeRef.current || connections.length === 0) return;
    hydratedStoredTreeRef.current = true;
    for (const conn of connections) {
      if (expanded[`conn:${conn.id}`]) {
        void loadDatabases(conn.id);
      }
    }
  }, [connections, expanded, loadDatabases]);

  useEffect(() => {
    const prev = prevConnIdsRef.current;
    const newlyAdded = connections.filter((c) => !prev.has(c.id));
    if (newlyAdded.length > 0) {
      setExpanded((curr) => {
        const next = { ...curr };
        for (const c of newlyAdded) {
          if (next[`conn:${c.id}`] === undefined) {
            next[`conn:${c.id}`] = true;
            next[`dbsgroup:${c.id}`] = true;
          }
        }
        return next;
      });
    }
    prevConnIdsRef.current = new Set(connections.map((c) => c.id));
  }, [connections]);

  useEffect(() => {
    if (!menu) return;
    const close = (): void => setMenu(null);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  useEffect(() => {
    if (filterOpen) {
      filterInputRef.current?.focus();
    }
  }, [filterOpen]);

  const togglePin = (pinKey: string): void => {
    setPinnedMap((prev) => {
      const next = { ...prev };
      if (next[pinKey]) delete next[pinKey];
      else next[pinKey] = true;
      return next;
    });
  };

  const toggleNode = (key: string, onExpand?: () => void): void => {
    const next = !expanded[key];
    setExpanded((prev) => ({ ...prev, [key]: next }));
    if (next && onExpand) {
      onExpand();
    }
  };

  const openPrompt = (cfg: PromptModalState): void => {
    setPromptInput(cfg.initialValue);
    setPromptModal(cfg);
  };

  const copyText = (text: string): void => {
    void navigator.clipboard.writeText(text).catch(() => undefined);
  };

  const focusSidebarFilter = (seed = ''): void => {
    setFilterOpen(true);
    if (seed) setFilterText(seed);
    setTimeout(() => filterInputRef.current?.focus(), 20);
  };

  const loadTableMetadataForTree = async (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string,
    force = false
  ): Promise<void> => {
    const tblKey = `${conn.id}::${database}::${schema}::${table}`;
    void loadColumns(conn.id, database, schema, table, force);
    if (!indexesByTable[tblKey] || force) {
      const idxList = await fetchTableIndexesWithFallback(window.dbvolt, conn.dialect, {
        connectionId: conn.id,
        database,
        schema,
        table,
      });
      setIndexesByTable((prev) => ({ ...prev, [tblKey]: idxList }));
    }
  };

  const loadSchemaTriggersForTree = async (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    force = false
  ): Promise<void> => {
    const schKey = `${conn.id}::${database}::${schema}`;
    if (!triggersBySchema[schKey] || force) {
      const list = await fetchSchemaTriggersWithFallback(window.dbvolt, conn.dialect, {
        connectionId: conn.id,
        database,
        schema,
      });
      setTriggersBySchema((prev) => ({ ...prev, [schKey]: list }));
    }
  };

  const refreshDatabaseNode = async (
    conn: ConnectionProfile,
    dbName: string
  ): Promise<void> => {
    const dbCacheKey = `${conn.id}::${dbName}`;
    setExpanded((prev) => ({
      ...prev,
      [`dbsgroup:${conn.id}`]: true,
      [`dbnode:${dbCacheKey}`]: true,
    }));
    void loadSchemaBundle(conn.id, dbName, true);

    if (dialectUsesSchemas(conn.dialect)) {
      const loadedSchemas = await loadSchemas(conn.id, dbName, true);
      if (loadedSchemas.length === 1) {
        const onlySchema = loadedSchemas[0];
        const schCacheKey = `${conn.id}::${dbName}::${onlySchema}`;
        setExpanded((prev) => ({ ...prev, [`schnode:${schCacheKey}`]: true }));
        await loadObjects(conn.id, dbName, onlySchema, true);
        void loadSchemaTriggersForTree(conn, dbName, onlySchema, true);
      } else {
        for (const sch of loadedSchemas) {
          const schCacheKey = `${conn.id}::${dbName}::${sch}`;
          if (expanded[`schnode:${schCacheKey}`]) {
            void loadObjects(conn.id, dbName, sch, true);
            void loadSchemaTriggersForTree(conn, dbName, sch, true);
          }
        }
      }
    } else {
      const implicitSch = conn.dialect === 'sqlite' ? 'main' : dbName;
      await loadObjects(conn.id, dbName, implicitSch, true);
      void loadSchemaTriggersForTree(conn, dbName, implicitSch, true);
    }
  };

  const refreshConnectionTree = (conn: ConnectionProfile): void => {
    void loadDatabases(conn.id, true);
    const dbs = databasesByConn[conn.id] ?? [];
    for (const dbName of dbs) {
      const dbCacheKey = `${conn.id}::${dbName}`;
      if (expanded[`dbnode:${dbCacheKey}`]) {
        void refreshDatabaseNode(conn, dbName);
      }
    }
  };

  const handleRefreshAll = (): void => {
    for (const conn of connections) {
      if (expanded[`conn:${conn.id}`]) {
        refreshConnectionTree(conn);
      }
    }
  };

  const handleExpandConnection = (conn: ConnectionProfile): void => {
    setExpanded((prev) => ({
      ...prev,
      [`dbsgroup:${conn.id}`]: prev[`dbsgroup:${conn.id}`] ?? true,
    }));
    void loadDatabases(conn.id);
  };

  const handleExpandDatabase = async (
    conn: ConnectionProfile,
    dbName: string
  ): Promise<void> => {
    if (dialectUsesSchemas(conn.dialect)) {
      const loadedSchemas = await loadSchemas(conn.id, dbName);
      if (loadedSchemas.length === 1) {
        const onlySchema = loadedSchemas[0];
        const schCacheKey = `${conn.id}::${dbName}::${onlySchema}`;
        setExpanded((prev) => ({
          ...prev,
          [`schnode:${schCacheKey}`]: true,
        }));
        void loadObjects(conn.id, dbName, onlySchema);
        void loadSchemaTriggersForTree(conn, dbName, onlySchema);
      }
    } else {
      const implicitSchema = conn.dialect === 'sqlite' ? 'main' : dbName;
      void loadObjects(conn.id, dbName, implicitSchema);
      void loadSchemaTriggersForTree(conn, dbName, implicitSchema);
    }
  };

  const openTemplateTab = (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    kind: ExplorerCategoryKind
  ): void => {
    const sql = buildNewObjectTemplateSql(conn.dialect, schema, kind);
    openNewTab({
      title: `new_${kind}.sql`,
      connectionId: conn.id,
      database,
      sql,
    });
  };

  const openDiagnosticView = (
    conn: ConnectionProfile,
    database: string,
    kind: DiagnosticKind
  ): void => {
    const label = getDiagnosticNodeLabel(conn.dialect, kind, t);
    const title = kind === 'databaseOverview' ? `${database} (${label})` : label;
    openDiagnosticTab({
      connectionId: conn.id,
      database,
      kind,
      title,
    });
  };

  // Async actions for Table & Database exports / code-gen / SQL-gen
  const ensureTableColumns = async (
    connId: string,
    database: string,
    schema: string,
    table: string
  ): Promise<ColumnMeta[]> => {
    return loadColumns(connId, database, schema, table);
  };

  const handleTableSqlAction = async (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string,
    mode: TableCrudMode,
    dest: 'tab' | 'copy' | 'download',
    autoExecute = false
  ): Promise<void> => {
    const cols = await ensureTableColumns(conn.id, database, schema, table);
    const sql =
      mode === 'CREATE'
        ? await window.dbvolt.explorer.scriptObject({
            connectionId: conn.id,
            database,
            schema,
            name: table,
            kind: 'table',
            scriptKind: 'CREATE',
          })
        : buildTableCrudScript(conn.dialect, schema, table, cols, mode);

    if (dest === 'copy') {
      copyText(sql);
      return;
    }
    if (dest === 'download') {
      downloadFile(`${table}_ddl.sql`, sql, 'text/plain;charset=utf-8');
      return;
    }
    openNewTab({
      title: `${table}.sql`,
      connectionId: conn.id,
      database,
      sql,
    });
    if (autoExecute) {
      await runActiveQuery();
    }
  };

  const handleGenerateModelAction = async (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string,
    lang: CodeModelTarget
  ): Promise<void> => {
    const cols = await ensureTableColumns(conn.id, database, schema, table);
    const code = generateCodeModel(table, cols, lang);
    copyText(code);
    openNewTab({
      title: `${table}_model.${lang === 'typescript' ? 'ts' : lang === 'csharp' ? 'cs' : lang}`,
      connectionId: conn.id,
      database,
      sql: `/* Generated ${lang.toUpperCase()} Model (also copied to clipboard) */\n${code}`,
    });
  };

  const handleExportTableData = async (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string,
    format: 'csv' | 'json' | 'sql'
  ): Promise<void> => {
    const data = await fetchObjectDataWithFallback(window.dbvolt, conn.dialect, {
      connectionId: conn.id,
      database,
      schema,
      table,
      page: 1,
      pageSize: 5000,
    });
    const batch: BatchResultSet = {
      index: 0,
      columns: data.columns,
      rows: data.rows,
      truncated: false,
      elapsedMs: data.elapsedMs,
    };
    if (format === 'csv') {
      downloadFile(`${table}.csv`, formatResultSetCsv(batch), 'text/csv;charset=utf-8');
    } else if (format === 'json') {
      downloadFile(`${table}.json`, formatResultSetJson(batch), 'application/json;charset=utf-8');
    } else {
      const sqlInserts = formatRowsAsSqlInserts(
        conn.dialect,
        schema,
        table,
        data.columns,
        data.rows
      );
      downloadFile(`${table}_insert.sql`, sqlInserts, 'text/plain;charset=utf-8');
    }
  };

  const handleExportSingleTableDictionary = async (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string
  ): Promise<void> => {
    const cols = await ensureTableColumns(conn.id, database, schema, table);
    const md = buildMarkdownDataDictionary(`${database}.${table}`, [
      { schema, name: table, columns: cols },
    ]);
    downloadFile(`${table}_dictionary.md`, md, 'text/markdown;charset=utf-8');
  };

  const handleExportDatabaseDictionary = async (
    conn: ConnectionProfile,
    database: string,
    onlySchema?: string
  ): Promise<void> => {
    const bundle = await loadSchemaBundle(conn.id, database, true);
    const tableSummaries = (bundle?.objects ?? []).filter(
      (o) =>
        o.kind === 'table' &&
        (!onlySchema || o.schema.toLowerCase() === onlySchema.toLowerCase())
    );
    const tablesWithCols: Array<{ schema: string; name: string; columns: ColumnMeta[] }> = [];
    for (const tbl of tableSummaries) {
      const cols = await loadColumns(conn.id, database, tbl.schema, tbl.name);
      tablesWithCols.push({ schema: tbl.schema, name: tbl.name, columns: cols });
    }
    const label = onlySchema ? `${database}.${onlySchema}` : database;
    const md = buildMarkdownDataDictionary(label, tablesWithCols);
    downloadFile(`${label}_dictionary.md`, md, 'text/markdown;charset=utf-8');
  };

  const handleExportDatabaseDdl = async (
    conn: ConnectionProfile,
    database: string
  ): Promise<void> => {
    const bundle = await loadSchemaBundle(conn.id, database, true);
    const scripts: string[] = [`-- Database DDL Export: ${database}`];
    for (const obj of bundle?.objects ?? []) {
      const ddl = await window.dbvolt.explorer.scriptObject({
        connectionId: conn.id,
        database,
        schema: obj.schema,
        name: obj.name,
        kind: obj.kind,
        scriptKind: 'CREATE',
      });
      scripts.push(ddl);
    }
    downloadFile(`${database}_schema.sql`, scripts.join('\n\n'), 'text/plain;charset=utf-8');
  };

  const handleExecuteSqlFileOnDb = async (
    conn: ConnectionProfile,
    database: string
  ): Promise<void> => {
    const opened = await window.dbvolt.files.openSql();
    if (!opened) return;
    const parts = opened.filePath.split(/[/\\]/);
    openNewTab({
      title: parts[parts.length - 1] || 'script.sql',
      connectionId: conn.id,
      database,
      sql: opened.content,
      filePath: opened.filePath,
    });
  };

  const promptCreateDatabase = (conn: ConnectionProfile): void => {
    openPrompt({
      title: `${t.ctxCreateDatabaseTitle} (${conn.name})`,
      placeholder: t.ctxCreateDatabaseNamePlaceholder,
      initialValue: '',
      onSubmitName: (name) => {
        const fallbackDb =
          conn.database ||
          (conn.dialect === 'mssql'
            ? 'master'
            : conn.dialect === 'postgres'
              ? 'postgres'
              : '');
        setPendingPreview({
          connection: conn,
          database: fallbackDb,
          statements: [buildCreateDatabaseStatement(conn.dialect, name)],
          transactional: false,
          onSuccess: async () => {
            await loadDatabases(conn.id, true);
          },
        });
      },
    });
  };

  const promptCreateSchema = (conn: ConnectionProfile, database: string): void => {
    openPrompt({
      title: `${t.ctxCreateSchema} (${database})`,
      placeholder: 'e.g. reporting',
      initialValue: '',
      onSubmitName: (schemaName) => {
        setPendingPreview({
          connection: conn,
          database,
          statements: [
            buildDdlActionStatement(conn.dialect, 'CREATE_SCHEMA', {
              name: schemaName,
            }),
          ],
          transactional: false,
          onSuccess: async () => {
            await loadSchemas(conn.id, database, true);
          },
        });
      },
    });
  };

  // Build context menu entries dynamically for EVERY tree node type!
  const buildMenuEntries = (ctx: ExplorerContextTarget): ExplorerMenuEntry[] => {
    if (ctx.nodeType === 'connection') {
      const c = ctx.connection;
      const firstDb = c.database || databasesByConn[c.id]?.[0] || '';
      const connUrl = buildConnectionUrl({
        dialect: c.dialect,
        host: c.host,
        port: c.port,
        username: c.username,
        database: c.database,
        ssl: c.ssl,
        authType: c.authType,
        sqlitePath: c.sqlitePath,
      });

      return [
        {
          kind: 'item',
          id: 'new-query',
          label: t.ctxNewQueryHere,
          icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
          shortcut: 'Ctrl+T',
          bold: true,
          onSelect: () => openNewTab({ connectionId: c.id, database: firstDb || null }),
        },
        {
          kind: 'item',
          id: 'copy-conn-info',
          label: t.ctxCopyConnInfo,
          icon: <Link2 className="h-3.5 w-3.5" />,
          children: [
            {
              kind: 'item',
              id: 'copy-url',
              label: t.ctxCopyConnUrl,
              onSelect: () => copyText(connUrl),
            },
            {
              kind: 'item',
              id: 'copy-host',
              label: t.ctxCopyPlainName,
              onSelect: () => copyText(formatConnectionSubtitle(c)),
            },
          ],
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'srv-props',
          label: t.treeServerProperties,
          icon: <Server className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
          onSelect: () => openDiagnosticView(c, firstDb, 'serverProperties'),
        },
        {
          kind: 'item',
          id: 'srv-sessions',
          label: t.treeSessionManager,
          icon: <Activity className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />,
          compactHidden: true,
          onSelect: () => openDiagnosticView(c, firstDb, 'sessions'),
        },
        {
          kind: 'item',
          id: 'srv-locks',
          label: t.treeLockManager,
          icon: <Lock className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />,
          compactHidden: true,
          onSelect: () => openDiagnosticView(c, firstDb, 'locks'),
        },
        ...(c.dialect !== 'sqlite'
          ? [
              {
                kind: 'item' as const,
                id: 'create-db',
                label: t.ctxCreateDatabase,
                icon: <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
                onSelect: () => promptCreateDatabase(c),
              },
            ]
          : []),
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'refresh-conn',
          label: t.ctxRefreshNode,
          icon: <RefreshCw className="h-3.5 w-3.5" />,
          shortcut: 'F5',
          onSelect: () => {
            setExpanded((prev) => ({
              ...prev,
              [`conn:${c.id}`]: true,
              [`dbsgroup:${c.id}`]: true,
            }));
            refreshConnectionTree(c);
          },
        },
        {
          kind: 'item',
          id: 'edit-conn',
          label: t.editConnectionTitle,
          icon: <Settings2 className="h-3.5 w-3.5" />,
          onSelect: () => openConnectionModal(c),
        },
        {
          kind: 'item',
          id: 'dup-conn',
          label: t.duplicateBtn,
          icon: <Copy className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () => void duplicateConnection(c.id),
        },
        {
          kind: 'item',
          id: 'del-conn',
          label: t.deleteBtn,
          icon: <Trash2 className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => {
            if (window.confirm(t.ctxConfirmDeleteConn)) {
              void deleteConnection(c.id);
            }
          },
        },
      ];
    }

    if (ctx.nodeType === 'databasesGroup') {
      const c = ctx.connection;
      const isOpen = expanded[ctx.groupKey] ?? true;
      return [
        {
          kind: 'item',
          id: 'toggle-dbs',
          label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
          icon: <HardDrive className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />,
          onSelect: () =>
            setExpanded((prev) => ({ ...prev, [ctx.groupKey]: !isOpen })),
        },
        ...(c.dialect !== 'sqlite'
          ? [
              {
                kind: 'item' as const,
                id: 'create-db',
                label: t.ctxCreateDatabase,
                icon: <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
                bold: true,
                onSelect: () => promptCreateDatabase(c),
              },
            ]
          : []),
        {
          kind: 'item',
          id: 'search-dbs',
          label: t.ctxSearchInTree,
          icon: <Search className="h-3.5 w-3.5" />,
          onSelect: () => focusSidebarFilter(),
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'refresh-dbs',
          label: t.ctxRefreshNode,
          icon: <RefreshCw className="h-3.5 w-3.5" />,
          shortcut: 'F5',
          onSelect: () => void loadDatabases(c.id, true),
        },
      ];
    }

    if (ctx.nodeType === 'database') {
      const { connection: c, database: db } = ctx;
      const pinKey = `pin:db:${c.id}::${db}`;
      const isPinned = Boolean(pinnedMap[pinKey]);
      const isDefaultDb = c.database === db;
      const defaultSch =
        c.dialect === 'mssql'
          ? 'dbo'
          : c.dialect === 'postgres'
            ? 'public'
            : c.dialect === 'sqlite'
              ? 'main'
              : db;
      const connUrl = buildConnectionUrl({
        dialect: c.dialect,
        host: c.host,
        port: c.port,
        username: c.username,
        database: db,
        ssl: c.ssl,
        authType: c.authType,
        sqlitePath: c.sqlitePath,
      });

      return [
        {
          kind: 'item',
          id: 'pin-db',
          label: isPinned ? t.ctxUnpin : t.ctxPin,
          icon: isPinned ? (
            <PinOff className="h-3.5 w-3.5" />
          ) : (
            <Pin className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />
          ),
          onSelect: () => togglePin(pinKey),
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'copy-db-name',
          label: t.ctxCopyName,
          icon: <Copy className="h-3.5 w-3.5" />,
          children: [
            {
              kind: 'item',
              id: 'cp-plain',
              label: `${t.ctxCopyPlainName} (${db})`,
              onSelect: () => copyText(db),
            },
            {
              kind: 'item',
              id: 'cp-quoted',
              label: `${t.ctxCopyQuotedName} (${quoteIdent(c.dialect, db)})`,
              onSelect: () => copyText(quoteIdent(c.dialect, db)),
            },
          ],
        },
        {
          kind: 'item',
          id: 'copy-db-conn',
          label: t.ctxCopyConnInfo,
          icon: <Link2 className="h-3.5 w-3.5" />,
          compactHidden: true,
          children: [
            {
              kind: 'item',
              id: 'cp-url',
              label: t.ctxCopyConnUrl,
              onSelect: () => copyText(connUrl),
            },
            {
              kind: 'item',
              id: 'cp-json',
              label: t.ctxCopyHostDbJson,
              onSelect: () =>
                copyText(
                  JSON.stringify(
                    {
                      connection: c.name,
                      dialect: c.dialect,
                      host: c.host || 'localhost',
                      port: c.port,
                      database: db,
                    },
                    null,
                    2
                  )
                ),
            },
          ],
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'browse-db',
          label: t.ctxBrowseObjects,
          icon: <HardDrive className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />,
          bold: true,
          onSelect: () => {
            void refreshDatabaseNode(c, db);
            openDiagnosticView(c, db, 'databaseOverview');
          },
        },
        {
          kind: 'item',
          id: 'new-query-db',
          label: t.ctxNewQueryHere,
          icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
          shortcut: 'Ctrl+T',
          onSelect: () =>
            openNewTab({ title: `${db}.sql`, connectionId: c.id, database: db }),
        },
        ...(activeQueryTab
          ? [
              {
                kind: 'item' as const,
                id: 'use-in-active',
                label: t.ctxUseInActiveTab,
                icon: (
                  <ArrowRightCircle
                    className="h-3.5 w-3.5"
                    style={{ color: '#38bdf8' }}
                  />
                ),
                onSelect: () => void updateTabTarget(activeQueryTab.id, c.id, db),
              },
            ]
          : []),
        ...(c.dialect !== 'sqlite'
          ? [
              {
                kind: 'item' as const,
                id: 'toggle-default-db',
                label: isDefaultDb ? t.ctxClearDefaultDb : t.ctxSetDefaultDb,
                icon: <Database className="h-3.5 w-3.5" />,
                compactHidden: true,
                onSelect: () =>
                  void setConnectionDefaultDatabase(c.id, isDefaultDb ? '' : db),
              },
            ]
          : []),
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'create-tbl',
          label: t.ctxNewTableSql,
          icon: <Plus className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
          onSelect: () => openTemplateTab(c, db, defaultSch, 'table'),
        },
        ...(c.dialect !== 'sqlite'
          ? [
              {
                kind: 'item' as const,
                id: 'create-db',
                label: t.ctxCreateDatabase,
                icon: <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
                compactHidden: true,
                onSelect: () => promptCreateDatabase(c),
              },
            ]
          : []),
        ...(dialectUsesSchemas(c.dialect)
          ? [
              {
                kind: 'item' as const,
                id: 'create-sch',
                label: t.ctxCreateSchema,
                icon: <Plus className="h-3.5 w-3.5" />,
                compactHidden: true,
                onSelect: () => promptCreateSchema(c, db),
              },
            ]
          : []),
        {
          kind: 'item',
          id: 'exec-sql-file',
          label: t.ctxExecuteSqlFile,
          icon: <FolderOpen className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () => void handleExecuteSqlFileOnDb(c, db),
        },
        {
          kind: 'item',
          id: 'search-db',
          label: t.ctxSearchInTree,
          icon: <Search className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () => focusSidebarFilter(),
        },
        { kind: 'separator', compactHidden: true },
        {
          kind: 'item',
          id: 'exp-db-ddl',
          label: t.ctxExportDbStructure,
          icon: <Download className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () => void handleExportDatabaseDdl(c, db),
        },
        {
          kind: 'item',
          id: 'exp-db-dict',
          label: t.ctxExportDataDict,
          icon: <BookOpen className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () => void handleExportDatabaseDictionary(c, db),
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'refresh-db',
          label: t.ctxRefreshNode,
          icon: <RefreshCw className="h-3.5 w-3.5" />,
          shortcut: 'F5',
          onSelect: () => void refreshDatabaseNode(c, db),
        },
        ...(c.dialect !== 'sqlite'
          ? [
              { kind: 'separator' as const, compactHidden: true },
              {
                kind: 'item' as const,
                id: 'more-db',
                label: t.ctxMoreDangerMenu,
                icon: <AlertTriangle className="h-3.5 w-3.5" />,
                danger: true,
                compactHidden: true,
                children: [
                  {
                    kind: 'item' as const,
                    id: 'drop-db',
                    label: `${t.ctxDropObject} Database (${db})...`,
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    danger: true,
                    onSelect: () =>
                      setPendingPreview({
                        connection: c,
                        database: c.dialect === 'mssql' ? 'master' : c.dialect === 'postgres' ? 'postgres' : '',
                        statements: [
                          buildDdlActionStatement(c.dialect, 'DROP_DATABASE', {
                            name: db,
                          }),
                        ],
                        transactional: false,
                        nonTransactionalWarning: true,
                        onSuccess: async () => {
                          await loadDatabases(c.id, true);
                        },
                      }),
                  },
                ],
              },
            ]
          : []),
      ];
    }

    if (ctx.nodeType === 'schema') {
      const { connection: c, database: db, schema: sch } = ctx;
      return [
        {
          kind: 'item',
          id: 'new-q-sch',
          label: t.ctxNewQueryHere,
          icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
          shortcut: 'Ctrl+T',
          bold: true,
          onSelect: () =>
            openNewTab({
              title: `${db}_${sch}.sql`,
              connectionId: c.id,
              database: db,
            }),
        },
        {
          kind: 'item',
          id: 'copy-sch',
          label: t.ctxCopyName,
          icon: <Copy className="h-3.5 w-3.5" />,
          children: [
            {
              kind: 'item',
              id: 'cp-sch-plain',
              label: `${t.ctxCopyPlainName} (${sch})`,
              onSelect: () => copyText(sch),
            },
            {
              kind: 'item',
              id: 'cp-sch-q',
              label: `${t.ctxCopyQuotedName} (${quoteIdent(c.dialect, sch)})`,
              onSelect: () => copyText(quoteIdent(c.dialect, sch)),
            },
          ],
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'new-tbl-sch',
          label: t.ctxNewTableSql,
          icon: <Table2 className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
          onSelect: () => openTemplateTab(c, db, sch, 'table'),
        },
        {
          kind: 'item',
          id: 'new-vw-sch',
          label: t.ctxNewViewSql,
          icon: <Eye className="h-3.5 w-3.5" style={{ color: '#c084fc' }} />,
          compactHidden: true,
          onSelect: () => openTemplateTab(c, db, sch, 'view'),
        },
        {
          kind: 'item',
          id: 'new-proc-sch',
          label: t.ctxNewProcedureSql,
          icon: <FileCode2 className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />,
          compactHidden: true,
          onSelect: () => openTemplateTab(c, db, sch, 'procedure'),
        },
        {
          kind: 'item',
          id: 'new-fn-sch',
          label: t.ctxNewFunctionSql,
          icon: <Braces className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
          compactHidden: true,
          onSelect: () => openTemplateTab(c, db, sch, 'function'),
        },
        {
          kind: 'item',
          id: 'create-another-sch',
          label: t.ctxCreateSchema,
          icon: <Plus className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () => promptCreateSchema(c, db),
        },
        { kind: 'separator', compactHidden: true },
        {
          kind: 'item',
          id: 'exp-sch-dict',
          label: t.ctxExportDataDict,
          icon: <BookOpen className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () => void handleExportDatabaseDictionary(c, db, sch),
        },
        {
          kind: 'item',
          id: 'search-sch',
          label: t.ctxSearchInTree,
          icon: <Search className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () => focusSidebarFilter(),
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'refresh-sch',
          label: t.ctxRefreshNode,
          icon: <RefreshCw className="h-3.5 w-3.5" />,
          shortcut: 'F5',
          onSelect: () => {
            void loadObjects(c.id, db, sch, true);
            void loadSchemaTriggersForTree(c, db, sch, true);
            void loadSchemaBundle(c.id, db, true);
          },
        },
        ...(sch.toLowerCase() !== 'dbo' && sch.toLowerCase() !== 'public'
          ? [
              { kind: 'separator' as const, compactHidden: true },
              {
                kind: 'item' as const,
                id: 'more-sch',
                label: t.ctxMoreDangerMenu,
                icon: <AlertTriangle className="h-3.5 w-3.5" />,
                danger: true,
                compactHidden: true,
                children: [
                  {
                    kind: 'item' as const,
                    id: 'drop-sch',
                    label: `${t.ctxDropObject} Schema (${sch})...`,
                    icon: <Trash2 className="h-3.5 w-3.5" />,
                    danger: true,
                    onSelect: () =>
                      setPendingPreview({
                        connection: c,
                        database: db,
                        statements: [
                          buildDdlActionStatement(c.dialect, 'DROP_SCHEMA', {
                            name: sch,
                          }),
                        ],
                        transactional: c.dialect !== 'mysql',
                        onSuccess: async () => {
                          await loadSchemas(c.id, db, true);
                        },
                      }),
                  },
                ],
              },
            ]
          : []),
      ];
    }

    if (ctx.nodeType === 'category') {
      const { connection: c, database: db, schema: sch, category, nodeKey } = ctx;
      const isOpen = Boolean(expanded[nodeKey]);
      return [
        {
          kind: 'item',
          id: 'toggle-cat',
          label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
          icon:
            category === 'trigger' ? (
              <Zap className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />
            ) : (
              renderObjectKindIcon(category)
            ),
          onSelect: () => toggleNode(nodeKey),
        },
        ...(category !== 'trigger'
          ? [
              {
                kind: 'item' as const,
                id: 'new-in-cat',
                label: getNewTemplateMenuLabel(category, t),
                icon: <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
                bold: true,
                onSelect: () => openTemplateTab(c, db, sch, category),
              },
            ]
          : []),
        {
          kind: 'item',
          id: 'new-q-cat',
          label: t.ctxNewQueryHere,
          icon: <FilePlus2 className="h-3.5 w-3.5" />,
          onSelect: () =>
            openNewTab({ title: `${db}.sql`, connectionId: c.id, database: db }),
        },
        {
          kind: 'item',
          id: 'filter-cat',
          label: t.ctxSearchInTree,
          icon: <Search className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () => focusSidebarFilter(),
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'refresh-cat',
          label: t.ctxRefreshNode,
          icon: <RefreshCw className="h-3.5 w-3.5" />,
          shortcut: 'F5',
          onSelect: () => {
            if (category === 'trigger') {
              void loadSchemaTriggersForTree(c, db, sch, true);
            } else {
              void loadObjects(c.id, db, sch, true);
              void loadSchemaBundle(c.id, db, true);
            }
          },
        },
      ];
    }

    if (ctx.nodeType === 'object') {
      const { connection: c, database: db, schema: sch, object: obj } = ctx;
      const pinKey = `pin:obj:${c.id}::${db}::${sch}::${obj.kind}::${obj.name}`;
      const isPinned = Boolean(pinnedMap[pinKey]);
      const qualified = qualifyObject(c.dialect, sch, obj.name);
      const threePart =
        c.dialect === 'mssql' || c.dialect === 'postgres'
          ? `${quoteIdent(c.dialect, db)}.${qualified}`
          : qualified;

      if (obj.kind === 'table') {
        return [
          {
            kind: 'item',
            id: 'pin-tbl',
            label: isPinned ? t.ctxUnpin : t.ctxPin,
            icon: isPinned ? (
              <PinOff className="h-3.5 w-3.5" />
            ) : (
              <Pin className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />
            ),
            onSelect: () => togglePin(pinKey),
          },
          {
            kind: 'item',
            id: 'copy-tbl-names',
            label: t.ctxCopyName,
            icon: <Copy className="h-3.5 w-3.5" />,
            children: [
              {
                kind: 'item',
                id: 'cp-bare',
                label: `${t.ctxCopyPlainName} (${obj.name})`,
                onSelect: () => copyText(obj.name),
              },
              {
                kind: 'item',
                id: 'cp-qual',
                label: `${t.ctxCopyQualifiedName} (${qualified})`,
                onSelect: () => copyText(qualified),
              },
              {
                kind: 'item',
                id: 'cp-3part',
                label: threePart,
                onSelect: () => copyText(threePart),
              },
              { kind: 'separator' },
              {
                kind: 'item',
                id: 'cp-all-cols',
                label: t.ctxCopyAllColumns,
                onSelect: () =>
                  void ensureTableColumns(c.id, db, sch, obj.name).then((cols) =>
                    copyText(cols.map((col) => col.name).join(', '))
                  ),
              },
            ],
          },
          {
            kind: 'item',
            id: 'new-q-tbl',
            label: t.ctxNewQueryHere,
            icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
            shortcut: 'Ctrl+T',
            onSelect: () =>
              openNewTab({ title: `${obj.name}.sql`, connectionId: c.id, database: db }),
          },
          { kind: 'separator' },
          {
            kind: 'item',
            id: 'view-data',
            label: t.ctxViewData,
            icon: <Table2 className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
            bold: true,
            onSelect: () =>
              openObjectTab({
                connectionId: c.id,
                database: db,
                schema: sch,
                name: obj.name,
                objectKind: 'table',
                activeSection: 'data',
              }),
          },
          {
            kind: 'item',
            id: 'view-ddl',
            label: t.ctxViewDdl,
            icon: <FileText className="h-3.5 w-3.5" />,
            onSelect: () =>
              openObjectTab({
                connectionId: c.id,
                database: db,
                schema: sch,
                name: obj.name,
                objectKind: 'table',
                activeSection: 'ddl',
              }),
          },
          {
            kind: 'item',
            id: 'edit-struct',
            label: t.objEditStructure,
            icon: <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
            onSelect: () =>
              openObjectTab({
                connectionId: c.id,
                database: db,
                schema: sch,
                name: obj.name,
                objectKind: 'table',
                activeSection: 'structure',
              }),
          },
          {
            kind: 'item',
            id: 'rename-tbl',
            label: t.ctxRenameTable,
            icon: <Edit3 className="h-3.5 w-3.5" />,
            shortcut: 'F2',
            compactHidden: true,
            onSelect: () =>
              openPrompt({
                title: `${t.ctxRenameTable} (${obj.name})`,
                placeholder: obj.name,
                initialValue: obj.name,
                onSubmitName: (newName) => {
                  if (newName.trim() === obj.name) return;
                  setPendingPreview({
                    connection: c,
                    database: db,
                    statements: [
                      buildRenameTableStatement(c.dialect, sch, obj.name, newName),
                    ],
                    transactional: c.dialect !== 'mysql',
                    onSuccess: async () => {
                      await loadObjects(c.id, db, sch, true);
                      void loadSchemaBundle(c.id, db, true);
                    },
                  });
                },
              }),
          },
          {
            kind: 'item',
            id: 'gen-model',
            label: t.ctxGenerateModel,
            icon: <Code2 className="h-3.5 w-3.5" style={{ color: '#a78bfa' }} />,
            compactHidden: true,
            children: [
              {
                kind: 'item',
                id: 'gm-ts',
                label: 'TypeScript Interface',
                onSelect: () =>
                  void handleGenerateModelAction(c, db, sch, obj.name, 'typescript'),
              },
              {
                kind: 'item',
                id: 'gm-cs',
                label: 'C# Entity Class',
                onSelect: () =>
                  void handleGenerateModelAction(c, db, sch, obj.name, 'csharp'),
              },
              {
                kind: 'item',
                id: 'gm-php',
                label: 'PHP / Laravel Eloquent',
                onSelect: () =>
                  void handleGenerateModelAction(c, db, sch, obj.name, 'php'),
              },
              {
                kind: 'item',
                id: 'gm-go',
                label: 'Go Struct',
                onSelect: () =>
                  void handleGenerateModelAction(c, db, sch, obj.name, 'go'),
              },
            ],
          },
          {
            kind: 'item',
            id: 'gen-sql',
            label: t.ctxGenerateSqlMenu,
            icon: <FileCode2 className="h-3.5 w-3.5" />,
            children: [
              {
                kind: 'item',
                id: 'gs-top',
                label: t.selectTop1000,
                onSelect: () =>
                  void handleTableSqlAction(c, db, sch, obj.name, 'SELECT_TOP', 'tab', true),
              },
              {
                kind: 'item',
                id: 'gs-sel',
                label: 'SELECT',
                onSelect: () =>
                  void handleTableSqlAction(c, db, sch, obj.name, 'SELECT_ALL', 'tab'),
              },
              {
                kind: 'item',
                id: 'gs-ins',
                label: 'INSERT',
                onSelect: () =>
                  void handleTableSqlAction(c, db, sch, obj.name, 'INSERT', 'tab'),
              },
              {
                kind: 'item',
                id: 'gs-upd',
                label: 'UPDATE',
                onSelect: () =>
                  void handleTableSqlAction(c, db, sch, obj.name, 'UPDATE', 'tab'),
              },
              {
                kind: 'item',
                id: 'gs-del',
                label: 'DELETE',
                onSelect: () =>
                  void handleTableSqlAction(c, db, sch, obj.name, 'DELETE', 'tab'),
              },
              {
                kind: 'item',
                id: 'gs-ddl',
                label: 'CREATE TABLE (DDL)',
                onSelect: () =>
                  void handleTableSqlAction(c, db, sch, obj.name, 'CREATE', 'tab'),
              },
            ],
          },
          {
            kind: 'item',
            id: 'copy-gen-sql',
            label: t.ctxCopyGeneratedSqlMenu,
            icon: <Copy className="h-3.5 w-3.5" />,
            compactHidden: true,
            children: [
              {
                kind: 'item',
                id: 'cgs-sel',
                label: 'SELECT',
                onSelect: () =>
                  void handleTableSqlAction(c, db, sch, obj.name, 'SELECT_ALL', 'copy'),
              },
              {
                kind: 'item',
                id: 'cgs-ins',
                label: 'INSERT',
                onSelect: () =>
                  void handleTableSqlAction(c, db, sch, obj.name, 'INSERT', 'copy'),
              },
              {
                kind: 'item',
                id: 'cgs-upd',
                label: 'UPDATE',
                onSelect: () =>
                  void handleTableSqlAction(c, db, sch, obj.name, 'UPDATE', 'copy'),
              },
              {
                kind: 'item',
                id: 'cgs-ddl',
                label: 'CREATE TABLE (DDL)',
                onSelect: () =>
                  void handleTableSqlAction(c, db, sch, obj.name, 'CREATE', 'copy'),
              },
            ],
          },
          { kind: 'separator', compactHidden: true },
          {
            kind: 'item',
            id: 'exp-data',
            label: t.ctxExportDataMenu,
            icon: <Download className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />,
            compactHidden: true,
            children: [
              {
                kind: 'item',
                id: 'ed-csv',
                label: 'CSV (.csv)',
                onSelect: () => void handleExportTableData(c, db, sch, obj.name, 'csv'),
              },
              {
                kind: 'item',
                id: 'ed-json',
                label: 'JSON (.json)',
                onSelect: () => void handleExportTableData(c, db, sch, obj.name, 'json'),
              },
              {
                kind: 'item',
                id: 'ed-sql',
                label: t.ctxExportSqlInsert,
                onSelect: () => void handleExportTableData(c, db, sch, obj.name, 'sql'),
              },
            ],
          },
          {
            kind: 'item',
            id: 'exp-struct',
            label: t.ctxExportStructureSql,
            icon: <FileCode2 className="h-3.5 w-3.5" />,
            compactHidden: true,
            onSelect: () =>
              void handleTableSqlAction(c, db, sch, obj.name, 'CREATE', 'download'),
          },
          {
            kind: 'item',
            id: 'exp-tbl-dict',
            label: t.ctxExportDataDict,
            icon: <BookOpen className="h-3.5 w-3.5" />,
            compactHidden: true,
            onSelect: () =>
              void handleExportSingleTableDictionary(c, db, sch, obj.name),
          },
          { kind: 'separator', compactHidden: true },
          {
            kind: 'item',
            id: 'clone-empty',
            label: t.ctxCloneTableEmpty,
            icon: <Copy className="h-3.5 w-3.5" />,
            compactHidden: true,
            onSelect: () =>
              openPrompt({
                title: t.ctxCloneTableEmpty,
                placeholder: `${obj.name}_copy`,
                initialValue: `${obj.name}_copy`,
                onSubmitName: (targetName) =>
                  setPendingPreview({
                    connection: c,
                    database: db,
                    statements: [
                      buildCloneTableStatement(
                        c.dialect,
                        sch,
                        obj.name,
                        targetName,
                        false
                      ),
                    ],
                    transactional: c.dialect !== 'mysql',
                    onSuccess: async () => {
                      await loadObjects(c.id, db, sch, true);
                      void loadSchemaBundle(c.id, db, true);
                    },
                  }),
              }),
          },
          {
            kind: 'item',
            id: 'clone-data',
            label: t.ctxCloneTableWithData,
            icon: <Copy className="h-3.5 w-3.5" />,
            compactHidden: true,
            onSelect: () =>
              openPrompt({
                title: t.ctxCloneTableWithData,
                placeholder: `${obj.name}_backup`,
                initialValue: `${obj.name}_backup`,
                onSubmitName: (targetName) =>
                  setPendingPreview({
                    connection: c,
                    database: db,
                    statements: [
                      buildCloneTableStatement(
                        c.dialect,
                        sch,
                        obj.name,
                        targetName,
                        true
                      ),
                    ],
                    transactional: c.dialect !== 'mysql',
                    onSuccess: async () => {
                      await loadObjects(c.id, db, sch, true);
                      void loadSchemaBundle(c.id, db, true);
                    },
                  }),
              }),
          },
          {
            kind: 'item',
            id: 'more-tbl',
            label: t.ctxMoreDangerMenu,
            icon: <AlertTriangle className="h-3.5 w-3.5" />,
            danger: true,
            compactHidden: true,
            children: [
              {
                kind: 'item',
                id: 'trunc-tbl',
                label: t.ctxTruncateTable,
                icon: <AlertTriangle className="h-3.5 w-3.5" />,
                danger: true,
                onSelect: () =>
                  setPendingPreview({
                    connection: c,
                    database: db,
                    statements: [
                      buildDdlActionStatement(c.dialect, 'TRUNCATE_TABLE', {
                        schema: sch,
                        name: obj.name,
                      }),
                    ],
                    transactional: c.dialect !== 'mysql',
                    nonTransactionalWarning: c.dialect === 'mysql',
                  }),
              },
              {
                kind: 'item',
                id: 'drop-tbl',
                label: `${t.ctxDropObject} Table (${obj.name})...`,
                icon: <Trash2 className="h-3.5 w-3.5" />,
                danger: true,
                onSelect: () =>
                  setPendingPreview({
                    connection: c,
                    database: db,
                    statements: [
                      buildDdlActionStatement(c.dialect, 'DROP_TABLE', {
                        schema: sch,
                        name: obj.name,
                      }),
                    ],
                    transactional: c.dialect !== 'mysql',
                    nonTransactionalWarning: c.dialect === 'mysql',
                    onSuccess: async () => {
                      await loadObjects(c.id, db, sch, true);
                      void loadSchemaBundle(c.id, db, true);
                    },
                  }),
              },
            ],
          },
          { kind: 'separator' },
          {
            kind: 'item',
            id: 'refresh-tbl',
            label: t.ctxRefreshNode,
            icon: <RefreshCw className="h-3.5 w-3.5" />,
            shortcut: 'F5',
            onSelect: () =>
              void loadTableMetadataForTree(c, db, sch, obj.name, true),
          },
        ];
      }

      // View, Procedure, or Function right-click menu
      const dropKind =
        obj.kind === 'view'
          ? 'DROP_VIEW'
          : obj.kind === 'procedure'
            ? 'DROP_PROCEDURE'
            : 'DROP_FUNCTION';

      return [
        {
          kind: 'item',
          id: 'pin-obj',
          label: isPinned ? t.ctxUnpin : t.ctxPin,
          icon: isPinned ? (
            <PinOff className="h-3.5 w-3.5" />
          ) : (
            <Pin className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />
          ),
          onSelect: () => togglePin(pinKey),
        },
        {
          kind: 'item',
          id: 'copy-obj-name',
          label: t.ctxCopyName,
          icon: <Copy className="h-3.5 w-3.5" />,
          children: [
            {
              kind: 'item',
              id: 'cp-o-bare',
              label: `${t.ctxCopyPlainName} (${obj.name})`,
              onSelect: () => copyText(obj.name),
            },
            {
              kind: 'item',
              id: 'cp-o-qual',
              label: `${t.ctxCopyQualifiedName} (${qualified})`,
              onSelect: () => copyText(qualified),
            },
          ],
        },
        { kind: 'separator' },
        ...(obj.kind === 'view'
          ? [
              {
                kind: 'item' as const,
                id: 'vw-data',
                label: t.ctxViewData,
                icon: <Eye className="h-3.5 w-3.5" style={{ color: '#c084fc' }} />,
                bold: true,
                onSelect: () =>
                  openObjectTab({
                    connectionId: c.id,
                    database: db,
                    schema: sch,
                    name: obj.name,
                    objectKind: 'view',
                    activeSection: 'data',
                  }),
              },
              {
                kind: 'item' as const,
                id: 'vw-cols',
                label: t.ctxViewStructure,
                icon: <Columns3 className="h-3.5 w-3.5" />,
                compactHidden: true,
                onSelect: () =>
                  openObjectTab({
                    connectionId: c.id,
                    database: db,
                    schema: sch,
                    name: obj.name,
                    objectKind: 'view',
                    activeSection: 'columns',
                  }),
              },
            ]
          : []),
        {
          kind: 'item',
          id: 'edit-def',
          label: t.objDefinition,
          icon: renderObjectKindIcon(obj.kind),
          bold: obj.kind !== 'view',
          onSelect: () =>
            openObjectTab({
              connectionId: c.id,
              database: db,
              schema: sch,
              name: obj.name,
              objectKind: obj.kind,
              activeSection: 'definition',
            }),
        },
        {
          kind: 'item',
          id: 'script-create-tab',
          label: t.scriptAsCreate,
          icon: <ExternalLink className="h-3.5 w-3.5" />,
          onSelect: () =>
            void window.dbvolt.explorer
              .scriptObject({
                connectionId: c.id,
                database: db,
                schema: sch,
                name: obj.name,
                kind: obj.kind,
                scriptKind: 'CREATE',
              })
              .then((ddl) =>
                openNewTab({
                  title: `${obj.name}.sql`,
                  connectionId: c.id,
                  database: db,
                  sql: ddl,
                })
              ),
        },
        ...(obj.kind === 'view'
          ? [
              {
                kind: 'item' as const,
                id: 'exp-vw-data',
                label: t.ctxExportDataMenu,
                icon: <Download className="h-3.5 w-3.5" />,
                compactHidden: true,
                children: [
                  {
                    kind: 'item' as const,
                    id: 'evw-csv',
                    label: 'CSV (.csv)',
                    onSelect: () =>
                      void handleExportTableData(c, db, sch, obj.name, 'csv'),
                  },
                  {
                    kind: 'item' as const,
                    id: 'evw-json',
                    label: 'JSON (.json)',
                    onSelect: () =>
                      void handleExportTableData(c, db, sch, obj.name, 'json'),
                  },
                ],
              },
            ]
          : []),
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'more-obj',
          label: t.ctxMoreDangerMenu,
          icon: <AlertTriangle className="h-3.5 w-3.5" />,
          danger: true,
          compactHidden: true,
          children: [
            {
              kind: 'item',
              id: 'drop-obj',
              label: `${t.ctxDropObject} ${obj.name}...`,
              icon: <Trash2 className="h-3.5 w-3.5" />,
              danger: true,
              onSelect: () =>
                setPendingPreview({
                  connection: c,
                  database: db,
                  statements: [
                    buildDdlActionStatement(c.dialect, dropKind, {
                      schema: sch,
                      name: obj.name,
                    }),
                  ],
                  transactional: c.dialect !== 'mysql',
                  nonTransactionalWarning: c.dialect === 'mysql',
                  onSuccess: async () => {
                    await loadObjects(c.id, db, sch, true);
                    void loadSchemaBundle(c.id, db, true);
                  },
                }),
            },
          ],
        },
        {
          kind: 'item',
          id: 'refresh-obj',
          label: t.ctxRefreshNode,
          icon: <RefreshCw className="h-3.5 w-3.5" />,
          onSelect: () => void loadObjects(c.id, db, sch, true),
        },
      ];
    }

    if (ctx.nodeType === 'triggerItem') {
      const { connection: c, database: db, schema: sch, trigger: tr } = ctx;
      return [
        {
          kind: 'item',
          id: 'open-trig-sql',
          label: t.scriptAsCreate,
          icon: <Zap className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />,
          bold: true,
          onSelect: () =>
            openNewTab({
              title: `${tr.name}.sql`,
              connectionId: c.id,
              database: db,
              sql: tr.ddl || `-- Trigger ${tr.name} on ${tr.tableName}`,
            }),
        },
        {
          kind: 'item',
          id: 'open-parent-tbl',
          label: `${t.openObjectDetails} (${tr.tableName})`,
          icon: <Table2 className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
          onSelect: () =>
            openObjectTab({
              connectionId: c.id,
              database: db,
              schema: sch,
              name: tr.tableName,
              objectKind: 'table',
            }),
        },
        {
          kind: 'item',
          id: 'cp-trig',
          label: t.ctxCopyName,
          icon: <Copy className="h-3.5 w-3.5" />,
          onSelect: () => copyText(tr.name),
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'more-trig',
          label: t.ctxMoreDangerMenu,
          icon: <AlertTriangle className="h-3.5 w-3.5" />,
          danger: true,
          compactHidden: true,
          children: [
            {
              kind: 'item',
              id: 'drop-trig',
              label: `${t.ctxDropObject} Trigger (${tr.name})...`,
              icon: <Trash2 className="h-3.5 w-3.5" />,
              danger: true,
              onSelect: () =>
                setPendingPreview({
                  connection: c,
                  database: db,
                  statements: [
                    buildDdlActionStatement(c.dialect, 'DROP_TRIGGER', {
                      schema: sch,
                      name: tr.name,
                    }),
                  ],
                  transactional: c.dialect !== 'mysql',
                  onSuccess: async () => {
                    await loadSchemaTriggersForTree(c, db, sch, true);
                  },
                }),
            },
          ],
        },
      ];
    }

    if (ctx.nodeType === 'tableSubGroup') {
      const { connection: c, database: db, schema: sch, table, subKind, nodeKey } = ctx;
      const isOpen = subKind === 'columns' ? expanded[nodeKey] ?? true : Boolean(expanded[nodeKey]);
      return [
        {
          kind: 'item',
          id: 'toggle-sub',
          label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
          icon: <Columns3 className="h-3.5 w-3.5" />,
          onSelect: () =>
            setExpanded((prev) => ({ ...prev, [nodeKey]: !isOpen })),
        },
        {
          kind: 'item',
          id: 'open-struct',
          label: t.objEditStructure,
          icon: <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
          bold: true,
          onSelect: () =>
            openObjectTab({
              connectionId: c.id,
              database: db,
              schema: sch,
              name: table,
              objectKind: 'table',
              activeSection: 'structure',
            }),
        },
        ...(subKind === 'columns'
          ? [
              {
                kind: 'item' as const,
                id: 'cp-cols',
                label: t.ctxCopyAllColumns,
                icon: <Copy className="h-3.5 w-3.5" />,
                onSelect: () =>
                  void ensureTableColumns(c.id, db, sch, table).then((cols) =>
                    copyText(cols.map((col) => col.name).join(', '))
                  ),
              },
            ]
          : []),
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'refresh-sub',
          label: t.ctxRefreshNode,
          icon: <RefreshCw className="h-3.5 w-3.5" />,
          onSelect: () => void loadTableMetadataForTree(c, db, sch, table, true),
        },
      ];
    }

    if (ctx.nodeType === 'columnItem') {
      const { connection: c, database: db, schema: sch, table, column } = ctx;
      const tblQual = qualifyObject(c.dialect, sch, table);
      const colQual = quoteIdent(c.dialect, column.name);
      return [
        {
          kind: 'item',
          id: 'edit-col-struct',
          label: t.objEditStructure,
          icon: <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
          bold: true,
          onSelect: () =>
            openObjectTab({
              connectionId: c.id,
              database: db,
              schema: sch,
              name: table,
              objectKind: 'table',
              activeSection: 'structure',
            }),
        },
        {
          kind: 'item',
          id: 'filter-by-col',
          label: t.ctxFilterByColumn,
          icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
          onSelect: () =>
            openNewTab({
              title: `${table}_${column.name}.sql`,
              connectionId: c.id,
              database: db,
              sql:
                c.dialect === 'mssql'
                  ? `SELECT TOP (100) *\nFROM ${tblQual}\nWHERE ${colQual} IS NOT NULL;`
                  : `SELECT *\nFROM ${tblQual}\nWHERE ${colQual} IS NOT NULL\nLIMIT 100;`,
            }),
        },
        {
          kind: 'item',
          id: 'cp-col',
          label: t.ctxCopyName,
          icon: <Copy className="h-3.5 w-3.5" />,
          children: [
            {
              kind: 'item',
              id: 'cpc-plain',
              label: column.name,
              onSelect: () => copyText(column.name),
            },
            {
              kind: 'item',
              id: 'cpc-q',
              label: colQual,
              onSelect: () => copyText(colQual),
            },
            {
              kind: 'item',
              id: 'cpc-type',
              label: `${column.name} ${column.dataType}`,
              onSelect: () => copyText(`${column.name} ${column.dataType}`),
            },
          ],
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'more-col',
          label: t.ctxMoreDangerMenu,
          icon: <AlertTriangle className="h-3.5 w-3.5" />,
          danger: true,
          compactHidden: true,
          children: [
            {
              kind: 'item',
              id: 'drop-col',
              label: `${t.objDropColumn} (${column.name})...`,
              icon: <Trash2 className="h-3.5 w-3.5" />,
              danger: true,
              onSelect: () => {
                const stmts: string[] = [];
                if (c.dialect === 'mssql' && column.defaultConstraintName) {
                  stmts.push(
                    `ALTER TABLE ${tblQual} DROP CONSTRAINT ${quoteIdent(
                      'mssql',
                      column.defaultConstraintName
                    )};`
                  );
                }
                stmts.push(`ALTER TABLE ${tblQual} DROP COLUMN ${colQual};`);
                setPendingPreview({
                  connection: c,
                  database: db,
                  statements: stmts,
                  transactional: c.dialect !== 'mysql',
                  onSuccess: async () => {
                    await loadTableMetadataForTree(c, db, sch, table, true);
                  },
                });
              },
            },
          ],
        },
      ];
    }

    if (ctx.nodeType === 'indexItem') {
      const { connection: c, database: db, schema: sch, table, index } = ctx;
      return [
        {
          kind: 'item',
          id: 'view-idx-struct',
          label: t.objEditStructure,
          icon: <Layers className="h-3.5 w-3.5" style={{ color: '#a78bfa' }} />,
          bold: true,
          onSelect: () =>
            openObjectTab({
              connectionId: c.id,
              database: db,
              schema: sch,
              name: table,
              objectKind: 'table',
              activeSection: 'structure',
            }),
        },
        {
          kind: 'item',
          id: 'cp-idx',
          label: t.ctxCopyName,
          icon: <Copy className="h-3.5 w-3.5" />,
          onSelect: () => copyText(index.name),
        },
      ];
    }

    if (ctx.nodeType === 'fkItem') {
      const { connection: c, database: db, schema: sch, table, column } = ctx;
      const fk = column.foreignKey!;
      return [
        {
          kind: 'item',
          id: 'jump-fk-tbl',
          label: `${t.openObjectDetails} (${fk.referencedTable})`,
          icon: <Link2 className="h-3.5 w-3.5" style={{ color: 'var(--fk-link)' }} />,
          bold: true,
          onSelect: () =>
            openObjectTab({
              connectionId: c.id,
              database: db,
              schema: fk.referencedSchema,
              name: fk.referencedTable,
              objectKind: 'table',
            }),
        },
        {
          kind: 'item',
          id: 'view-fk-struct',
          label: t.objEditStructure,
          icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
          onSelect: () =>
            openObjectTab({
              connectionId: c.id,
              database: db,
              schema: sch,
              name: table,
              objectKind: 'table',
              activeSection: 'structure',
            }),
        },
        {
          kind: 'item',
          id: 'cp-fk-name',
          label: t.ctxCopyName,
          icon: <Copy className="h-3.5 w-3.5" />,
          onSelect: () => copyText(fk.constraintName),
        },
      ];
    }

    if (ctx.nodeType === 'adminGroup') {
      const { connection: c, database: db, groupKey } = ctx;
      const isOpen = Boolean(expanded[groupKey]);
      return [
        {
          kind: 'item',
          id: 'toggle-admin',
          label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
          icon: <Wrench className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />,
          onSelect: () => toggleNode(groupKey),
        },
        { kind: 'separator' },
        ...getAdministerItemsForDialect(c.dialect).map((kind) => ({
          kind: 'item' as const,
          id: `adm-${kind}`,
          label: getDiagnosticNodeLabel(c.dialect, kind, t),
          icon: renderDiagnosticNodeIcon(kind),
          onSelect: () => openDiagnosticView(c, db, kind),
        })),
      ];
    }

    if (ctx.nodeType === 'sysGroup') {
      const { connection: c, database: db, groupKey } = ctx;
      const isOpen = Boolean(expanded[groupKey]);
      return [
        {
          kind: 'item',
          id: 'toggle-sys',
          label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
          icon: <Info className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />,
          onSelect: () => toggleNode(groupKey),
        },
        { kind: 'separator' },
        ...getSystemInfoItemsForDialect(c.dialect).map((kind) => ({
          kind: 'item' as const,
          id: `sys-${kind}`,
          label: getDiagnosticNodeLabel(c.dialect, kind, t),
          icon: renderDiagnosticNodeIcon(kind),
          onSelect: () => openDiagnosticView(c, db, kind),
        })),
      ];
    }

    // diagnosticItem (Session Manager, Lock Manager, Jobs, Server Properties, Collations, Encodings, Extensions)
    const { connection: c, database: db, diagKind } = ctx;
    const diagLabel = getDiagnosticNodeLabel(c.dialect, diagKind, t);
    const diagSql = buildDiagnosticQuery({
      dialect: c.dialect,
      kind: diagKind,
      database: db,
    });
    return [
      {
        kind: 'item',
        id: 'open-diag',
        label: diagLabel,
        icon: renderDiagnosticNodeIcon(diagKind),
        bold: true,
        onSelect: () => openDiagnosticView(c, db, diagKind),
      },
      {
        kind: 'item',
        id: 'open-diag-sql',
        label: t.ctxOpenDiagInQueryTab,
        icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
        onSelect: () =>
          openNewTab({
            title: `${diagKind}.sql`,
            connectionId: c.id,
            database: db || null,
            sql: diagSql,
          }),
      },
      {
        kind: 'item',
        id: 'copy-diag-sql',
        label: t.ctxCopyDiagSql,
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => copyText(diagSql),
      },
    ];
  };

  const lowerFilter = filterText.trim().toLowerCase();

  const renderTableSubFolders = (
    conn: ConnectionProfile,
    dbName: string,
    schemaName: string,
    obj: SchemaObjectSummary
  ): React.JSX.Element => {
    const tblCacheKey = `${conn.id}::${dbName}::${schemaName}::${obj.name}`;
    const cols = columnsByTable[tblCacheKey] ?? [];
    const idxList = indexesByTable[tblCacheKey] ?? [];
    const fkCols = cols.filter((c) => Boolean(c.foreignKey));

    const colsKey = `tblsub:cols:${tblCacheKey}`;
    const idxKey = `tblsub:idx:${tblCacheKey}`;
    const fkKey = `tblsub:fk:${tblCacheKey}`;

    const isColsOpen = expanded[colsKey] ?? true;
    const isIdxOpen = Boolean(expanded[idxKey]);
    const isFkOpen = Boolean(expanded[fkKey]);

    if (obj.kind === 'view') {
      return (
        <div
          className="ml-4 border-l pl-2.5 py-0.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          {cols.map((col) => (
            <div
              key={col.name}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMenu({
                  nodeType: 'columnItem',
                  x: e.clientX,
                  y: e.clientY,
                  connection: conn,
                  database: dbName,
                  schema: schemaName,
                  table: obj.name,
                  column: col,
                });
              }}
              className="flex items-center justify-between gap-1.5 rounded px-1 py-0.5 text-[11px] font-mono-tabular hover:bg-[var(--bg-hover)]"
            >
              <span className="truncate">{col.name}</span>
              <span className="shrink-0 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {col.dataType}
              </span>
            </div>
          ))}
        </div>
      );
    }

    return (
      <div
        className="ml-3.5 space-y-0.5 border-l pl-2 py-0.5"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        {/* 1. Columns Subfolder */}
        <div>
          <button
            type="button"
            onClick={() =>
              setExpanded((prev) => ({ ...prev, [colsKey]: !isColsOpen }))
            }
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenu({
                nodeType: 'tableSubGroup',
                x: e.clientX,
                y: e.clientY,
                connection: conn,
                database: dbName,
                schema: schemaName,
                table: obj.name,
                subKind: 'columns',
                nodeKey: colsKey,
              });
            }}
            className="flex w-full items-center justify-between gap-1.5 rounded-md px-1.5 py-0.5 text-left text-[11.5px] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              {isColsOpen ? (
                <ChevronDown className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
              )}
              <Columns3 className="h-3 w-3 shrink-0" style={{ color: '#60a5fa' }} />
              <span>{t.objStructTabColumns}</span>
            </span>
            <span
              className="font-mono-tabular text-[10px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {cols.length}
            </span>
          </button>

          {isColsOpen && (
            <div
              className="ml-3.5 border-l pl-2 py-0.5"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {cols.map((col) => (
                <div
                  key={col.name}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenu({
                      nodeType: 'columnItem',
                      x: e.clientX,
                      y: e.clientY,
                      connection: conn,
                      database: dbName,
                      schema: schemaName,
                      table: obj.name,
                      column: col,
                    });
                  }}
                  className="flex items-center justify-between gap-1.5 rounded px-1 py-0.5 text-[11px] font-mono-tabular hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    {col.isPrimaryKey ? (
                      <KeyRound
                        className="h-3 w-3 shrink-0"
                        style={{ color: 'var(--status-warn)' }}
                        aria-label="Primary Key"
                      />
                    ) : col.foreignKey ? (
                      <Link2
                        className="h-3 w-3 shrink-0"
                        style={{ color: 'var(--fk-link)' }}
                        aria-label="Foreign Key"
                      />
                    ) : (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            col.nullable === false
                              ? 'var(--accent-text)'
                              : 'var(--border-popover)',
                        }}
                        title={col.nullable === false ? 'NOT NULL' : 'NULL'}
                      />
                    )}
                    <span className="truncate">{col.name}</span>
                  </span>
                  <span
                    className="shrink-0 text-[10px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {col.dataType}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 2. Indexes Subfolder */}
        <div>
          <button
            type="button"
            onClick={() => toggleNode(idxKey)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenu({
                nodeType: 'tableSubGroup',
                x: e.clientX,
                y: e.clientY,
                connection: conn,
                database: dbName,
                schema: schemaName,
                table: obj.name,
                subKind: 'indexes',
                nodeKey: idxKey,
              });
            }}
            className="flex w-full items-center justify-between gap-1.5 rounded-md px-1.5 py-0.5 text-left text-[11.5px] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              {isIdxOpen ? (
                <ChevronDown className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
              )}
              <Layers className="h-3 w-3 shrink-0" style={{ color: '#a78bfa' }} />
              <span>{t.objStructTabIndexes}</span>
            </span>
            <span
              className="font-mono-tabular text-[10px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {idxList.length}
            </span>
          </button>

          {isIdxOpen && (
            <div
              className="ml-3.5 border-l pl-2 py-0.5"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {idxList.length === 0 ? (
                <div className="py-0.5 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  {t.emptyCategory}
                </div>
              ) : (
                idxList.map((ix) => (
                  <div
                    key={ix.name}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setMenu({
                        nodeType: 'indexItem',
                        x: e.clientX,
                        y: e.clientY,
                        connection: conn,
                        database: dbName,
                        schema: schemaName,
                        table: obj.name,
                        index: ix,
                      });
                    }}
                    className="flex items-center justify-between gap-1.5 rounded px-1 py-0.5 text-[11px] font-mono-tabular hover:bg-[var(--bg-hover)]"
                    title={`${ix.name} (${ix.columns})`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 truncate">
                      {ix.isPrimary && (
                        <KeyRound
                          className="h-3 w-3 shrink-0"
                          style={{ color: 'var(--status-warn)' }}
                        />
                      )}
                      <span className="truncate">{ix.name}</span>
                    </span>
                    <span
                      className="shrink-0 text-[9.5px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {ix.isPrimary ? 'PK' : ix.isUnique ? 'UNQ' : ix.type}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* 3. Foreign Keys Subfolder */}
        <div>
          <button
            type="button"
            onClick={() => toggleNode(fkKey)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenu({
                nodeType: 'tableSubGroup',
                x: e.clientX,
                y: e.clientY,
                connection: conn,
                database: dbName,
                schema: schemaName,
                table: obj.name,
                subKind: 'foreignKeys',
                nodeKey: fkKey,
              });
            }}
            className="flex w-full items-center justify-between gap-1.5 rounded-md px-1.5 py-0.5 text-left text-[11.5px] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              {isFkOpen ? (
                <ChevronDown className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
              )}
              <Link2 className="h-3 w-3 shrink-0" style={{ color: 'var(--fk-link)' }} />
              <span>{t.objStructTabForeignKeys}</span>
            </span>
            <span
              className="font-mono-tabular text-[10px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {fkCols.length}
            </span>
          </button>

          {isFkOpen && (
            <div
              className="ml-3.5 border-l pl-2 py-0.5"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {fkCols.length === 0 ? (
                <div className="py-0.5 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  {t.emptyCategory}
                </div>
              ) : (
                fkCols.map((c) => (
                  <div
                    key={`${c.foreignKey!.constraintName}-${c.name}`}
                    onDoubleClick={() =>
                      openObjectTab({
                        connectionId: conn.id,
                        database: dbName,
                        schema: c.foreignKey!.referencedSchema,
                        name: c.foreignKey!.referencedTable,
                        objectKind: 'table',
                      })
                    }
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setMenu({
                        nodeType: 'fkItem',
                        x: e.clientX,
                        y: e.clientY,
                        connection: conn,
                        database: dbName,
                        schema: schemaName,
                        table: obj.name,
                        column: c,
                      });
                    }}
                    className="flex cursor-pointer items-center justify-between gap-1.5 rounded px-1 py-0.5 text-[11px] font-mono-tabular hover:bg-[var(--bg-hover)]"
                    title={`${c.name} -> ${c.foreignKey!.referencedSchema}.${c.foreignKey!.referencedTable}(${c.foreignKey!.referencedColumn})`}
                  >
                    <span className="truncate">{c.name}</span>
                    <span
                      className="shrink-0 text-[10px]"
                      style={{ color: 'var(--fk-link)' }}
                    >
                      {'->'} {c.foreignKey!.referencedTable}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderCategorizedObjects = (
    conn: ConnectionProfile,
    dbName: string,
    schemaName: string
  ): React.JSX.Element => {
    const schCacheKey = `${conn.id}::${dbName}::${schemaName}`;
    const rawObjects = objectsBySchema[schCacheKey] ?? [];
    const objLoading = explorerLoading[`obj:${schCacheKey}`];
    const groups = groupSchemaObjectsByCategory(rawObjects, conn.dialect, filterText);
    const triggers = (triggersBySchema[schCacheKey] ?? []).filter(
      (tr) =>
        !lowerFilter ||
        tr.name.toLowerCase().includes(lowerFilter) ||
        tr.tableName.toLowerCase().includes(lowerFilter)
    );
    const trigNodeKey = `catnode:${schCacheKey}::trigger`;
    const isTrigOpen = lowerFilter
      ? triggers.length > 0
      : Boolean(expanded[trigNodeKey]);

    if (objLoading && rawObjects.length === 0) {
      return (
        <div className="px-2 py-1 text-xs" style={{ color: 'var(--text-muted)' }}>
          {t.loadingObjects}
        </div>
      );
    }

    return (
      <div className="space-y-0.5">
        {groups.map((group) => {
          const catNodeKey = `catnode:${schCacheKey}::${group.kind}`;
          const isCatOpen = lowerFilter
            ? group.count > 0
            : Boolean(expanded[catNodeKey]);

          // Sort pinned objects to the top of their category while preserving alphabetical order
          const sortedItems = [...group.items].sort((a, b) => {
            const aPin = Boolean(
              pinnedMap[`pin:obj:${conn.id}::${dbName}::${schemaName}::${a.kind}::${a.name}`]
            );
            const bPin = Boolean(
              pinnedMap[`pin:obj:${conn.id}::${dbName}::${schemaName}::${b.kind}::${b.name}`]
            );
            if (aPin !== bPin) return aPin ? -1 : 1;
            return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
          });

          return (
            <div key={group.kind}>
              <button
                type="button"
                onClick={() => toggleNode(catNodeKey)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setMenu({
                    nodeType: 'category',
                    x: e.clientX,
                    y: e.clientY,
                    connection: conn,
                    database: dbName,
                    schema: schemaName,
                    category: group.kind,
                    nodeKey: catNodeKey,
                  });
                }}
                className="flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {isCatOpen ? (
                    <ChevronDown
                      className="h-3 w-3 shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    />
                  ) : (
                    <ChevronRight
                      className="h-3 w-3 shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    />
                  )}
                  {renderObjectKindIcon(group.kind)}
                  <span
                    className="truncate font-medium"
                    style={{
                      color:
                        group.count > 0 ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {getCategoryLabel(group.kind, t)}
                  </span>
                </span>
                <span
                  className="shrink-0 rounded-full px-1.5 py-0.2 font-mono-tabular text-[10.5px]"
                  style={{
                    backgroundColor:
                      group.count > 0 ? 'var(--bg-hover)' : 'transparent',
                    color:
                      group.count > 0 ? 'var(--text-secondary)' : 'var(--text-muted)',
                  }}
                >
                  {group.count}
                </span>
              </button>

              {isCatOpen && (
                <div
                  className="ml-3.5 border-l pl-1.5"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  {sortedItems.length === 0 ? (
                    <div
                      className="px-2 py-1 text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {lowerFilter ? t.noMatchingObjects : t.emptyCategory}
                    </div>
                  ) : (
                    sortedItems.map((obj) => {
                      const tblCacheKey = `${conn.id}::${dbName}::${schemaName}::${obj.name}`;
                      const objNodeKey = `objnode:${tblCacheKey}`;
                      const isObjOpen = Boolean(expanded[objNodeKey]);
                      const canExpandMeta =
                        obj.kind === 'table' || obj.kind === 'view';
                      const isObjPinned = Boolean(
                        pinnedMap[
                          `pin:obj:${conn.id}::${dbName}::${schemaName}::${obj.kind}::${obj.name}`
                        ]
                      );

                      const openMenuAt = (x: number, y: number): void => {
                        setMenu({
                          nodeType: 'object',
                          x,
                          y,
                          connection: conn,
                          database: dbName,
                          schema: schemaName,
                          object: obj,
                        });
                      };

                      return (
                        <div key={`${obj.kind}:${obj.name}`}>
                          <div
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              openMenuAt(e.clientX, e.clientY);
                            }}
                            className="group flex items-center justify-between rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (canExpandMeta) {
                                  toggleNode(objNodeKey, () =>
                                    void loadTableMetadataForTree(
                                      conn,
                                      dbName,
                                      schemaName,
                                      obj.name
                                    )
                                  );
                                }
                              }}
                              onDoubleClick={() => {
                                openObjectTab({
                                  connectionId: conn.id,
                                  database: dbName,
                                  schema: schemaName,
                                  name: obj.name,
                                  objectKind: obj.kind,
                                });
                              }}
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs"
                            >
                              {canExpandMeta ? (
                                isObjOpen ? (
                                  <ChevronDown
                                    className="h-3 w-3 shrink-0"
                                    style={{ color: 'var(--text-muted)' }}
                                  />
                                ) : (
                                  <ChevronRight
                                    className="h-3 w-3 shrink-0"
                                    style={{ color: 'var(--text-muted)' }}
                                  />
                                )
                              ) : (
                                <span className="w-3 shrink-0" />
                              )}
                              {renderObjectKindIcon(obj.kind)}
                              <span className="truncate">{obj.name}</span>
                              {isObjPinned && (
                                <Pin
                                  className="h-2.5 w-2.5 shrink-0"
                                  style={{ color: '#fbbf24' }}
                                />
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label={`Actions for ${obj.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                openMenuAt(rect.right, rect.bottom);
                              }}
                              className="rounded-md p-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--bg-active)]"
                            >
                              <MoreHorizontal className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {canExpandMeta &&
                            isObjOpen &&
                            renderTableSubFolders(conn, dbName, schemaName, obj)}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* 5. Triggers Category Folder */}
        <div>
          <button
            type="button"
            onClick={() =>
              toggleNode(trigNodeKey, () =>
                void loadSchemaTriggersForTree(conn, dbName, schemaName)
              )
            }
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenu({
                nodeType: 'category',
                x: e.clientX,
                y: e.clientY,
                connection: conn,
                database: dbName,
                schema: schemaName,
                category: 'trigger',
                nodeKey: trigNodeKey,
              });
            }}
            className="flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {isTrigOpen ? (
                <ChevronDown
                  className="h-3 w-3 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                />
              ) : (
                <ChevronRight
                  className="h-3 w-3 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                />
              )}
              <Zap className="h-3.5 w-3.5 shrink-0" style={{ color: '#fb923c' }} />
              <span
                className="truncate font-medium"
                style={{
                  color:
                    triggers.length > 0 ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {t.categoryTriggers}
              </span>
            </span>
            <span
              className="shrink-0 rounded-full px-1.5 py-0.2 font-mono-tabular text-[10.5px]"
              style={{
                backgroundColor:
                  triggers.length > 0 ? 'var(--bg-hover)' : 'transparent',
                color:
                  triggers.length > 0 ? 'var(--text-secondary)' : 'var(--text-muted)',
              }}
            >
              {triggers.length}
            </span>
          </button>

          {isTrigOpen && (
            <div
              className="ml-3.5 border-l pl-1.5"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {triggers.length === 0 ? (
                <div
                  className="px-2 py-1 text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.emptyCategory}
                </div>
              ) : (
                triggers.map((tr) => (
                  <button
                    key={`${tr.tableName}-${tr.name}`}
                    type="button"
                    onDoubleClick={() =>
                      openNewTab({
                        title: `${tr.name}.sql`,
                        connectionId: conn.id,
                        database: dbName,
                        sql: tr.ddl || `-- Trigger ${tr.name} on ${tr.tableName}`,
                      })
                    }
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setMenu({
                        nodeType: 'triggerItem',
                        x: e.clientX,
                        y: e.clientY,
                        connection: conn,
                        database: dbName,
                        schema: schemaName,
                        trigger: tr,
                      });
                    }}
                    className="flex w-full items-center justify-between gap-1.5 rounded-lg px-1.5 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                    title={`${tr.name} -> ${tr.tableName} (${tr.status})`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 truncate">
                      <Zap className="h-3 w-3 shrink-0" style={{ color: '#fb923c' }} />
                      <span className="truncate">{tr.name}</span>
                    </span>
                    <span
                      className="shrink-0 font-mono-tabular text-[10px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {tr.tableName}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <aside
      className="flex h-full flex-col border-r select-none"
      style={{
        backgroundColor: 'var(--bg-panel)',
        borderColor: 'var(--border-hairline)',
      }}
      aria-label="Database Object Explorer"
    >
      {/* Row-2 Flush Explorer Sub-Header aligned horizontally with SQL Tab Strip (36px) */}
      <div
        className="flex h-[36px] shrink-0 items-center justify-between border-b pl-3 pr-1.5"
        style={{
          backgroundColor: 'var(--bg-tabstrip)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <span
          className="truncate text-xs font-medium"
          style={{ color: 'var(--text-secondary)' }}
        >
          {t.connectionsHeader} ({connections.length})
        </span>

        <div className="flex items-center gap-0.5" style={{ color: 'var(--text-muted)' }}>
          <button
            type="button"
            onClick={() => setExpanded({})}
            aria-label={t.collapseAll}
            title={t.collapseAll}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => openConnectionModal(null)}
            aria-label={t.newConnection}
            title={t.newConnection}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleRefreshAll}
            aria-label={t.refreshConnections}
            title={t.refreshConnections}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={t.toggleSidebar}
            title={t.toggleSidebar}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <ChevronsLeft className="h-3.5 w-3.5" />
          </button>

          <span
            className="mx-0.5 h-4 w-px"
            style={{ backgroundColor: 'var(--border-hairline)' }}
          />

          <button
            type="button"
            onClick={() => {
              setFilterOpen((v) => {
                if (v) setFilterText('');
                return !v;
              });
            }}
            aria-label={t.toggleFilter}
            title={t.toggleFilter}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: filterOpen || lowerFilter ? 'var(--accent-soft)' : undefined,
              color: filterOpen || lowerFilter ? 'var(--accent-text)' : 'var(--text-muted)',
            }}
          >
            <ListFilter className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {filterOpen && (
        <div
          className="border-b px-2.5 py-1.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <input
            ref={filterInputRef}
            type="search"
            aria-label={t.filterPlaceholder}
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={t.filterPlaceholder}
            className="w-full rounded-lg px-2.5 py-1 text-xs"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          />
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-2 py-2">
        {connections.length === 0 ? (
          <div className="flex flex-col items-center px-3 py-10 text-center">
            <div
              className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
            >
              <Database className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            </div>
            <p className="text-xs font-semibold">{t.noConnectionsTitle}</p>
            <p
              className="mt-1 text-[11.5px] leading-relaxed"
              style={{ color: 'var(--text-muted)' }}
            >
              {t.noConnectionsHint}
            </p>
            <button
              type="button"
              onClick={() => openConnectionModal(null)}
              className="mt-4 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              {t.addConnectionBtn}
            </button>
          </div>
        ) : (
          connections.map((conn) => {
            const connKey = `conn:${conn.id}`;
            const isConnOpen = Boolean(expanded[connKey]);
            const rawDbs = databasesByConn[conn.id] ?? [];
            const sortedDbs = [...rawDbs].sort((a, b) => {
              const aPin = Boolean(pinnedMap[`pin:db:${conn.id}::${a}`]);
              const bPin = Boolean(pinnedMap[`pin:db:${conn.id}::${b}`]);
              if (aPin !== bPin) return aPin ? -1 : 1;
              return a.localeCompare(b, undefined, { sensitivity: 'base' });
            });

            const dbLoading = explorerLoading[`db:${conn.id}`];
            const dbErr = explorerErrors[`db:${conn.id}`];
            const usesSchemas = dialectUsesSchemas(conn.dialect);
            const isConnectedLoaded = databasesByConn[conn.id] !== undefined && !dbErr;
            const subtitle = formatConnectionSubtitle(conn);

            const dbsGroupKey = `dbsgroup:${conn.id}`;
            const adminGroupKey = `admingroup:${conn.id}`;
            const sysGroupKey = `sysgroup:${conn.id}`;
            const isDbsGroupOpen = expanded[dbsGroupKey] ?? true;
            const isAdminGroupOpen = Boolean(expanded[adminGroupKey]);
            const isSysGroupOpen = Boolean(expanded[sysGroupKey]);

            const defaultDiagnosticDb =
              (activeTab?.connectionId === conn.id && activeTab.database) ||
              conn.database ||
              rawDbs[0] ||
              '';

            return (
              <div key={conn.id} className="mb-1.5">
                <div
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenu({
                      nodeType: 'connection',
                      x: e.clientX,
                      y: e.clientY,
                      connection: conn,
                    });
                  }}
                  className="group flex items-center justify-between rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      toggleNode(connKey, () => handleExpandConnection(conn))
                    }
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs"
                    title={`${conn.name} (${subtitle})`}
                  >
                    {isConnOpen ? (
                      <ChevronDown
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                      />
                    ) : (
                      <ChevronRight
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                      />
                    )}

                    <span
                      className="relative flex h-4 w-5 shrink-0 items-center justify-center rounded text-[9px] font-bold tracking-tight"
                      style={{
                        backgroundColor: `${conn.color || DIALECT_DOT[conn.dialect]}22`,
                        color: conn.color || DIALECT_DOT[conn.dialect],
                      }}
                    >
                      {DIALECT_SHORT_TAG[conn.dialect]}
                      {isConnectedLoaded && (
                        <span
                          className="absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full ring-1 ring-[var(--bg-panel)]"
                          style={{ backgroundColor: '#22c55e' }}
                        />
                      )}
                    </span>

                    <span className="shrink-0 font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {conn.name}
                    </span>

                    <span
                      className="truncate italic text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {subtitle}
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      aria-label={`Refresh ${conn.name}`}
                      onClick={() => refreshConnectionTree(conn)}
                      className="rounded-md p-1 hover:bg-[var(--bg-active)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit ${conn.name}`}
                      onClick={() => openConnectionModal(conn)}
                      className="rounded-md p-1 hover:bg-[var(--bg-active)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Settings2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {isConnOpen && (
                  <div
                    className="ml-3.5 space-y-0.5 border-l pl-2"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    {/* GROUP 1: Databases */}
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpanded((prev) => ({
                            ...prev,
                            [dbsGroupKey]: !isDbsGroupOpen,
                          }))
                        }
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setMenu({
                            nodeType: 'databasesGroup',
                            x: e.clientX,
                            y: e.clientY,
                            connection: conn,
                            groupKey: dbsGroupKey,
                          });
                        }}
                        className="flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <span className="flex items-center gap-1.5 font-medium">
                          {isDbsGroupOpen ? (
                            <ChevronDown
                              className="h-3 w-3 shrink-0"
                              style={{ color: 'var(--text-muted)' }}
                            />
                          ) : (
                            <ChevronRight
                              className="h-3 w-3 shrink-0"
                              style={{ color: 'var(--text-muted)' }}
                            />
                          )}
                          <HardDrive
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: '#fb923c' }}
                          />
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {t.treeDatabasesGroup}
                          </span>
                        </span>
                        {sortedDbs.length > 0 && (
                          <span
                            className="rounded-full px-1.5 py-0.2 font-mono-tabular text-[10px]"
                            style={{
                              backgroundColor: 'var(--bg-hover)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {sortedDbs.length}
                          </span>
                        )}
                      </button>

                      {isDbsGroupOpen && (
                        <div
                          className="ml-3 border-l pl-1.5"
                          style={{ borderColor: 'var(--border-hairline)' }}
                        >
                          {dbLoading && (
                            <div
                              className="px-2 py-1 text-xs"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {t.connecting}
                            </div>
                          )}
                          {dbErr && (
                            <div
                              className="px-2 py-1 text-xs"
                              style={{ color: 'var(--status-err)' }}
                            >
                              {dbErr}
                            </div>
                          )}
                          {sortedDbs.map((dbName) => {
                            const dbCacheKey = `${conn.id}::${dbName}`;
                            const dbNodeKey = `dbnode:${dbCacheKey}`;
                            const isDbOpen = Boolean(expanded[dbNodeKey]);
                            const schemas = schemasByDb[dbCacheKey] ?? [];
                            const schLoading = explorerLoading[`sch:${dbCacheKey}`];
                            const implicitSchema =
                              conn.dialect === 'sqlite' ? 'main' : dbName;
                            const isActiveDb =
                              (activeTab?.connectionId === conn.id &&
                                activeTab.database === dbName) ||
                              (!activeTab && conn.database === dbName);
                            const isDefaultDb =
                              conn.dialect !== 'sqlite' && conn.database === dbName;
                            const isDbPinned = Boolean(
                              pinnedMap[`pin:db:${conn.id}::${dbName}`]
                            );

                            return (
                              <div key={dbName} className="mt-0.5">
                                <div
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setMenu({
                                      nodeType: 'database',
                                      x: e.clientX,
                                      y: e.clientY,
                                      connection: conn,
                                      database: dbName,
                                    });
                                  }}
                                  className="group flex items-center justify-between rounded-lg px-2 py-1 transition-colors hover:bg-[var(--bg-hover)]"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      toggleNode(dbNodeKey, () =>
                                        void handleExpandDatabase(conn, dbName)
                                      )
                                    }
                                    onDoubleClick={() =>
                                      openDiagnosticView(
                                        conn,
                                        dbName,
                                        'databaseOverview'
                                      )
                                    }
                                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs"
                                    title={`${dbName} (${t.treeDatabaseOverview})`}
                                  >
                                    {isDbOpen ? (
                                      <ChevronDown
                                        className="h-3 w-3 shrink-0"
                                        style={{ color: 'var(--text-muted)' }}
                                      />
                                    ) : (
                                      <ChevronRight
                                        className="h-3 w-3 shrink-0"
                                        style={{ color: 'var(--text-muted)' }}
                                      />
                                    )}
                                    <Database
                                      className="h-3.5 w-3.5 shrink-0"
                                      style={{
                                        color: isActiveDb
                                          ? 'var(--accent-text)'
                                          : 'var(--text-secondary)',
                                      }}
                                    />
                                    <span
                                      className={`truncate ${
                                        isActiveDb ? 'font-bold' : ''
                                      }`}
                                      style={{
                                        color: isActiveDb
                                          ? 'var(--text-primary)'
                                          : 'var(--text-secondary)',
                                      }}
                                    >
                                      {dbName}
                                    </span>

                                    {isDefaultDb && (
                                      <span
                                        className="shrink-0 rounded px-1.5 py-0.2 text-[9.5px] font-medium"
                                        style={{
                                          backgroundColor: 'var(--bg-hover)',
                                          color: 'var(--text-muted)',
                                        }}
                                      >
                                        {t.ctxDefaultBadge}
                                      </span>
                                    )}

                                    {isDbPinned && (
                                      <Pin
                                        className="h-2.5 w-2.5 shrink-0"
                                        style={{ color: '#fbbf24' }}
                                      />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    aria-label={`Actions for ${dbName}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const rect =
                                        e.currentTarget.getBoundingClientRect();
                                      setMenu({
                                        nodeType: 'database',
                                        x: rect.right,
                                        y: rect.bottom,
                                        connection: conn,
                                        database: dbName,
                                      });
                                    }}
                                    className="rounded-md p-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--bg-active)]"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    <MoreHorizontal className="h-3.5 w-3.5" />
                                  </button>
                                </div>

                                {isDbOpen && (
                                  <div
                                    className="ml-3 border-l pl-2"
                                    style={{ borderColor: 'var(--border-hairline)' }}
                                  >
                                    {usesSchemas ? (
                                      <>
                                        {schLoading && (
                                          <div
                                            className="px-2 py-1 text-xs"
                                            style={{ color: 'var(--text-muted)' }}
                                          >
                                            {t.loadingSchemas}
                                          </div>
                                        )}
                                        {schemas.map((schemaName) => {
                                          const schCacheKey = `${conn.id}::${dbName}::${schemaName}`;
                                          const schNodeKey = `schnode:${schCacheKey}`;
                                          const isSchOpen = Boolean(
                                            expanded[schNodeKey]
                                          );

                                          return (
                                            <div key={schemaName} className="mt-0.5">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  toggleNode(schNodeKey, () => {
                                                    void loadObjects(
                                                      conn.id,
                                                      dbName,
                                                      schemaName
                                                    );
                                                    void loadSchemaTriggersForTree(
                                                      conn,
                                                      dbName,
                                                      schemaName
                                                    );
                                                  })
                                                }
                                                onContextMenu={(e) => {
                                                  e.preventDefault();
                                                  e.stopPropagation();
                                                  setMenu({
                                                    nodeType: 'schema',
                                                    x: e.clientX,
                                                    y: e.clientY,
                                                    connection: conn,
                                                    database: dbName,
                                                    schema: schemaName,
                                                  });
                                                }}
                                                className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                                              >
                                                {isSchOpen ? (
                                                  <ChevronDown
                                                    className="h-3 w-3 shrink-0"
                                                    style={{
                                                      color: 'var(--text-muted)',
                                                    }}
                                                  />
                                                ) : (
                                                  <ChevronRight
                                                    className="h-3 w-3 shrink-0"
                                                    style={{
                                                      color: 'var(--text-muted)',
                                                    }}
                                                  />
                                                )}
                                                <FolderTree
                                                  className="h-3.5 w-3.5 shrink-0"
                                                  style={{
                                                    color: 'var(--text-muted)',
                                                  }}
                                                />
                                                <span className="truncate">
                                                  {schemaName}
                                                </span>
                                              </button>

                                              {isSchOpen && (
                                                <div
                                                  className="ml-3 border-l pl-1.5"
                                                  style={{
                                                    borderColor:
                                                      'var(--border-hairline)',
                                                  }}
                                                >
                                                  {renderCategorizedObjects(
                                                    conn,
                                                    dbName,
                                                    schemaName
                                                  )}
                                                </div>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </>
                                    ) : (
                                      renderCategorizedObjects(
                                        conn,
                                        dbName,
                                        implicitSchema
                                      )
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* GROUP 2: Administer */}
                    <div>
                      <button
                        type="button"
                        onClick={() => toggleNode(adminGroupKey)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setMenu({
                            nodeType: 'adminGroup',
                            x: e.clientX,
                            y: e.clientY,
                            connection: conn,
                            database: defaultDiagnosticDb,
                            groupKey: adminGroupKey,
                          });
                        }}
                        className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        {isAdminGroupOpen ? (
                          <ChevronDown
                            className="h-3 w-3 shrink-0"
                            style={{ color: 'var(--text-muted)' }}
                          />
                        ) : (
                          <ChevronRight
                            className="h-3 w-3 shrink-0"
                            style={{ color: 'var(--text-muted)' }}
                          />
                        )}
                        <Wrench
                          className="h-3.5 w-3.5 shrink-0"
                          style={{ color: '#fb923c' }}
                        />
                        <span style={{ color: 'var(--text-secondary)' }}>
                          {t.treeAdministerGroup}
                        </span>
                      </button>

                      {isAdminGroupOpen && (
                        <div
                          className="ml-3 space-y-0.5 border-l pl-1.5 py-0.5"
                          style={{ borderColor: 'var(--border-hairline)' }}
                        >
                          {getAdministerItemsForDialect(conn.dialect).map((kind) => (
                            <button
                              key={kind}
                              type="button"
                              onClick={() =>
                                openDiagnosticView(conn, defaultDiagnosticDb, kind)
                              }
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setMenu({
                                  nodeType: 'diagnosticItem',
                                  x: e.clientX,
                                  y: e.clientY,
                                  connection: conn,
                                  database: defaultDiagnosticDb,
                                  diagKind: kind,
                                });
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {renderDiagnosticNodeIcon(kind)}
                              <span className="truncate">
                                {getDiagnosticNodeLabel(conn.dialect, kind, t)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* GROUP 3: System Info */}
                    <div>
                      <button
                        type="button"
                        onClick={() => toggleNode(sysGroupKey)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setMenu({
                            nodeType: 'sysGroup',
                            x: e.clientX,
                            y: e.clientY,
                            connection: conn,
                            database: defaultDiagnosticDb,
                            groupKey: sysGroupKey,
                          });
                        }}
                        className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        {isSysGroupOpen ? (
                          <ChevronDown
                            className="h-3 w-3 shrink-0"
                            style={{ color: 'var(--text-muted)' }}
                          />
                        ) : (
                          <ChevronRight
                            className="h-3 w-3 shrink-0"
                            style={{ color: 'var(--text-muted)' }}
                          />
                        )}
                        <Info
                          className="h-3.5 w-3.5 shrink-0"
                          style={{ color: '#fb923c' }}
                        />
                        <span style={{ color: 'var(--text-secondary)' }}>
                          {t.treeSystemInfoGroup}
                        </span>
                      </button>

                      {isSysGroupOpen && (
                        <div
                          className="ml-3 space-y-0.5 border-l pl-1.5 py-0.5"
                          style={{ borderColor: 'var(--border-hairline)' }}
                        >
                          {getSystemInfoItemsForDialect(conn.dialect).map((kind) => (
                            <button
                              key={kind}
                              type="button"
                              onClick={() =>
                                openDiagnosticView(conn, defaultDiagnosticDb, kind)
                              }
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setMenu({
                                  nodeType: 'diagnosticItem',
                                  x: e.clientX,
                                  y: e.clientY,
                                  connection: conn,
                                  database: defaultDiagnosticDb,
                                  diagKind: kind,
                                });
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {renderDiagnosticNodeIcon(kind)}
                              <span className="truncate">
                                {getDiagnosticNodeLabel(conn.dialect, kind, t)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Rich Multi-Level DBX Context Menu */}
      {menu && (
        <ExplorerContextMenu
          x={menu.x}
          y={menu.y}
          entries={buildMenuEntries(menu)}
          fullMenu={fullMenu}
          fullMenuLabel={t.ctxUseFullMenu}
          onToggleFullMenu={handleToggleFullMenu}
          onClose={() => setMenu(null)}
        />
      )}

      {/* Reusable Name Prompt Modal -> SQL Preview Modal */}
      {promptModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setPromptModal(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!promptInput.trim()) return;
              const current = promptModal;
              setPromptModal(null);
              current.onSubmitName(promptInput.trim());
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl p-4 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
            }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="truncate text-sm font-semibold">{promptModal.title}</h3>
              <button
                type="button"
                onClick={() => setPromptModal(null)}
                className="rounded p-1 hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <input
              type="text"
              autoFocus
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              placeholder={promptModal.placeholder}
              className="w-full rounded-xl px-3 py-2 font-mono-tabular text-xs focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            />

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPromptModal(null)}
                className="rounded-lg px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
                style={{
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={!promptInput.trim()}
                className="rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                {t.objPreviewAndApply}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SQL Preview Confirmation Modal for All Sidebar DDL Actions */}
      <SqlPreviewModal
        open={pendingPreview !== null}
        statements={pendingPreview?.statements ?? []}
        language={language}
        nonTransactionalWarning={Boolean(pendingPreview?.nonTransactionalWarning)}
        onClose={() => setPendingPreview(null)}
        onOpenInQueryTab={(sqlText) => {
          if (!pendingPreview) return;
          openNewTab({
            title: 'explorer_action.sql',
            connectionId: pendingPreview.connection.id,
            database: pendingPreview.database || null,
            sql: sqlText,
          });
        }}
        onConfirmExecute={async () => {
          if (!pendingPreview) return;
          await applyObjectMutationsWithFallback(
            window.dbvolt,
            pendingPreview.connection.dialect,
            {
              connectionId: pendingPreview.connection.id,
              database: pendingPreview.database,
              statements: pendingPreview.statements,
              transactional: pendingPreview.transactional,
            }
          );
          await pendingPreview.onSuccess?.();
        }}
      />
    </aside>
  );
}
