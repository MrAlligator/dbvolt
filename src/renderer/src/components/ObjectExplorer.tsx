import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsLeft,
  Clock,
  Columns3,
  Database,
  Folder,
  FolderPlus,
  FolderTree,
  HardDrive,
  Info,
  KeyRound,
  Layers,
  Link2,
  ListFilter,
  Loader2,
  LocateFixed,
  MoreHorizontal,
  Pin,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Unplug,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  formatConnectionSubtitle,
  getAdministerItemsForDialect,
  getSystemInfoItemsForDialect,
  type DiagnosticKind,
} from '../../../shared/db-diagnostics';
import { qualifyObject } from '../../../shared/sql-mutations';
import type {
  ColumnMeta,
  ConnectionEnvironment,
  ConnectionProfile,
  DbDialect,
  SchemaObjectSummary,
} from '../../../shared/types';
import { getTranslations, type TranslationDictionary } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import { useElementWidth } from '../utils/use-element-width';
import {
  buildCreateDatabaseStatement,
  buildNewObjectTemplateSql,
  dialectUsesSchemas,
  groupSchemaObjectsByCategory,
  type ExplorerCategoryKind,
} from './explorer-tree';
import {
  buildDdlActionStatement,
  buildMarkdownDataDictionary,
  buildRenameTableStatement,
  buildTableCrudScript,
  DBVOLT_DRAG_META_MIME,
  DBVOLT_DRAG_SQL_MIME,
  formatDragSqlIdentifier,
  generateCodeModel,
  type CodeModelTarget,
  type DragMetaPayload,
  type TableCrudMode,
} from '../utils/explorer-actions';
import {
  exportFullObjectDataChunked,
  runBatchedWithProgress,
} from '../utils/explorer-export';
import {
  listUnindexedDatabases,
  matchExplorerName,
  searchCatalogBundles,
  type CatalogSearchHit,
  type ExplorerSearchMode,
  type ExplorerSearchOptions,
} from '../utils/explorer-search';
import {
  computeKeyboardTreeAction,
  computeLocateTabExpansion,
  executeHydrationPlan,
  groupConnectionsByFolder,
  planHydrationTargets,
  type KeyboardTreeNodeDescriptor,
} from '../utils/explorer-tree-model';
import {
  applyObjectMutationsWithFallback,
  fetchObjectDataWithFallback,
  fetchSchemaTriggersWithFallback,
  fetchTableIndexesWithFallback,
  type SchemaTriggerInfo,
  type TableIndexInfo,
} from '../utils/object-data-client';
import { ExplorerContextMenu } from './ExplorerContextMenu';
import { LinkedServersTreeSection } from './LinkedServersTreeSection';
import { QueryVaultPane } from './QueryVaultPane';
import { QueryHistoryPane } from './QueryHistoryPane';
import {
  buildExplorerMenuEntries,
  getDiagnosticNodeLabel,
  renderDiagnosticNodeIcon,
  renderObjectKindIcon,
  type ExplorerContextTarget,
  type ExplorerPromptConfig,
  type PendingExplorerSqlPreview,
} from './explorer-menu-builder';
import { SqlPreviewModal } from './SqlPreviewModal';

interface ExplorerStatusBanner {
  kind: 'progress' | 'success' | 'warning' | 'error';
  text: string;
}

interface InteractiveNodeMeta extends KeyboardTreeNodeDescriptor {
  onToggle?: () => void;
  onActivate?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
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

const DIALECT_DOT: Record<DbDialect, string> = {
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

const ENV_BADGE: Record<
  ConnectionEnvironment,
  { short: string; bg: string; fg: string; border: string }
> = {
  local: {
    short: 'LOCAL',
    bg: 'rgba(52, 211, 153, 0.14)',
    fg: '#34d399',
    border: 'rgba(52, 211, 153, 0.35)',
  },
  dev: {
    short: 'DEV',
    bg: 'rgba(56, 189, 248, 0.14)',
    fg: '#38bdf8',
    border: 'rgba(56, 189, 248, 0.35)',
  },
  staging: {
    short: 'STG',
    bg: 'rgba(251, 191, 36, 0.14)',
    fg: '#fbbf24',
    border: 'rgba(251, 191, 36, 0.35)',
  },
  production: {
    short: 'PROD',
    bg: 'rgba(244, 63, 94, 0.16)',
    fg: '#fb7185',
    border: 'rgba(244, 63, 94, 0.45)',
  },
};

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

function attachSqlDragData(e: React.DragEvent, payload: DragMetaPayload): void {
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData(DBVOLT_DRAG_SQL_MIME, payload.sql);
  e.dataTransfer.setData(DBVOLT_DRAG_META_MIME, JSON.stringify(payload));
  e.dataTransfer.setData('text/plain', payload.sql);
}

export function ObjectExplorer(): React.JSX.Element {
  const connections = useWorkspaceStore((s) => s.connections);
  const savedQueries = useWorkspaceStore((s) => s.savedQueries);
  const sidebarMode = useWorkspaceStore((s) => s.sidebarMode);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const language = useWorkspaceStore((s) => s.language);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const schemasByDb = useWorkspaceStore((s) => s.schemasByDb);
  const objectsBySchema = useWorkspaceStore((s) => s.objectsBySchema);
  const columnsByTable = useWorkspaceStore((s) => s.columnsByTable);
  const schemaBundles = useWorkspaceStore((s) => s.schemaBundles);
  const explorerLoading = useWorkspaceStore((s) => s.explorerLoading);
  const explorerErrors = useWorkspaceStore((s) => s.explorerErrors);
  const disconnectedConnectionIds = useWorkspaceStore((s) => s.disconnectedConnectionIds);

  const openConnectionModal = useWorkspaceStore((s) => s.openConnectionModal);
  const updateConnectionMeta = useWorkspaceStore((s) => s.updateConnectionMeta);
  const disconnectConnection = useWorkspaceStore((s) => s.disconnectConnection);
  const duplicateConnection = useWorkspaceStore((s) => s.duplicateConnection);
  const deleteConnection = useWorkspaceStore((s) => s.deleteConnection);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const setSidebarMode = useWorkspaceStore((s) => s.setSidebarMode);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const loadSchemas = useWorkspaceStore((s) => s.loadSchemas);
  const loadObjects = useWorkspaceStore((s) => s.loadObjects);
  const loadColumns = useWorkspaceStore((s) => s.loadColumns);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const openObjectTab = useWorkspaceStore((s) => s.openObjectTab);
  const openDiagramTab = useWorkspaceStore((s) => s.openDiagramTab);
  const openDiagnosticTab = useWorkspaceStore((s) => s.openDiagnosticTab);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const updateTabTarget = useWorkspaceStore((s) => s.updateTabTarget);
  const runActiveQuery = useWorkspaceStore((s) => s.runActiveQuery);

  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const activeQueryTab =
    activeTab && (!activeTab.tabType || activeTab.tabType === 'query')
      ? activeTab
      : null;

  const [filterOpen, setFilterOpen] = useState(true);
  const [filterText, setFilterText] = useState('');
  const [searchMode, setSearchMode] = useState<ExplorerSearchMode>(() =>
    loadStoredJson<ExplorerSearchMode>('dbvolt.explorer.searchMode.v1', 'similar')
  );
  const [caseSensitive, setCaseSensitive] = useState<boolean>(() =>
    loadStoredJson<boolean>('dbvolt.explorer.caseSensitive.v1', false)
  );
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    loadStoredJson<Record<string, boolean>>(EXPANDED_STORAGE_KEY, {})
  );
  const [pinnedMap, setPinnedMap] = useState<Record<string, boolean>>(() =>
    loadStoredJson<Record<string, boolean>>(PINNED_STORAGE_KEY, {})
  );
  const [fullMenu, setFullMenu] = useState<boolean>(() =>
    loadStoredJson<boolean>(FULL_MENU_STORAGE_KEY, true)
  );
  const [selectedNodeKey, setSelectedNodeKey] = useState<string | null>(null);
  const [menu, setMenu] = useState<ExplorerContextTarget | null>(null);

  const [indexesByTable, setIndexesByTable] = useState<Record<string, TableIndexInfo[]>>({});
  const [triggersBySchema, setTriggersBySchema] = useState<
    Record<string, SchemaTriggerInfo[]>
  >({});

  const [promptModal, setPromptModal] = useState<ExplorerPromptConfig | null>(null);
  const [promptInput, setPromptInput] = useState('');
  const [pendingPreview, setPendingPreview] = useState<PendingExplorerSqlPreview | null>(
    null
  );
  const [statusBanner, setStatusBanner] = useState<ExplorerStatusBanner | null>(null);
  const [headerOverflowOpen, setHeaderOverflowOpen] = useState(false);

  const headerBarRef = useRef<HTMLDivElement | null>(null);
  const headerOverflowRef = useRef<HTMLDivElement | null>(null);
  const sidebarWidth = useElementWidth(headerBarRef, 280);
  const isCompactHeader = sidebarWidth < 340;
  const isVeryCompactHeader = sidebarWidth < 260;

  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const treeScrollRef = useRef<HTMLDivElement | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevConnIdsRef = useRef<Set<string>>(new Set(connections.map((c) => c.id)));
  const hydratedStoredTreeRef = useRef(false);

  const showStatus = (banner: ExplorerStatusBanner, autoClearMs?: number): void => {
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    setStatusBanner(banner);
    if (autoClearMs) {
      statusTimerRef.current = setTimeout(() => {
        setStatusBanner(null);
      }, autoClearMs);
    }
  };

  const runExplorerTask = async (
    initialProgress: string,
    work: () => Promise<void>
  ): Promise<void> => {
    showStatus({ kind: 'progress', text: initialProgress });
    try {
      await work();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showStatus({ kind: 'error', text: msg });
    }
  };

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

  const scrollTreeKeyIntoView = (nodeKey: string): void => {
    setTimeout(() => {
      const container = treeScrollRef.current;
      if (!container) return;
      const nodes = container.querySelectorAll<HTMLElement>('[data-tree-key]');
      for (const el of nodes) {
        if (el.dataset.treeKey === nodeKey) {
          el.scrollIntoView({ block: 'nearest' });
          break;
        }
      }
    }, 25);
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

  const hydrateConnectionsSubtree = async (
    targetConns: ConnectionProfile[],
    expandedState: Record<string, boolean>,
    disconnectedState: Record<string, boolean>
  ): Promise<void> => {
    const plan = planHydrationTargets({
      connections: targetConns,
      expanded: expandedState,
      disconnectedIds: disconnectedState,
    });
    const eagerBundleKeys = new Set<string>();
    for (const tab of tabs) {
      if ((!tab.tabType || tab.tabType === 'query') && tab.connectionId) {
        const tabConn = connections.find((c) => c.id === tab.connectionId);
        const db =
          tabConn?.dialect === 'sqlite' ? 'main' : tab.database || tabConn?.database || '';
        if (db) {
          eagerBundleKeys.add(`${tab.connectionId}::${db}`);
        }
      }
    }

    await executeHydrationPlan(
      plan,
      targetConns,
      {
        loadDatabases: (connId) => loadDatabases(connId),
        loadSchemaBundle: (connId, db) => loadSchemaBundle(connId, db),
        loadSchemas: (connId, db) => loadSchemas(connId, db),
        loadObjects: (connId, db, sch) => loadObjects(connId, db, sch),
        loadTriggers: (conn, db, sch) => loadSchemaTriggersForTree(conn, db, sch),
        loadTableMeta: (conn, db, sch, tbl) => loadTableMetadataForTree(conn, db, sch, tbl),
      },
      { eagerBundleKeys }
    );
  };

  // Audit Fix #1: Deep startup re-hydration of persisted expanded Connections -> DBs -> Schemas -> Objects -> Table Columns/Indexes
  useEffect(() => {
    if (hydratedStoredTreeRef.current || connections.length === 0) return;
    hydratedStoredTreeRef.current = true;
    void hydrateConnectionsSubtree(connections, expanded, disconnectedConnectionIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connections]);

  useEffect(() => {
    const prev = prevConnIdsRef.current;
    const newlyAdded = connections.filter((c) => !prev.has(c.id));
    if (newlyAdded.length > 0) {
      setExpanded((curr) => {
        const next = { ...curr };
        for (const c of newlyAdded) {
          if (c.groupName?.trim()) {
            next[`conngroup:${c.groupName.trim()}`] = true;
          }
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

  const didMountFilterRef = useRef(false);
  useEffect(() => {
    if (!didMountFilterRef.current) {
      didMountFilterRef.current = true;
      return;
    }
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

  const openPrompt = (cfg: ExplorerPromptConfig): void => {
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

  const handleRequestDisconnect = (conn: ConnectionProfile): void => {
    const hasOpenTxOrDirty = tabs.some(
      (tab) =>
        tab.connectionId === conn.id &&
        (tab.hasOpenTransaction || (tab.tabType === 'object' && tab.isDirty))
    );
    if (hasOpenTxOrDirty && !window.confirm(t.ctxConfirmDisconnectTx)) {
      return;
    }
    void runExplorerTask(`${t.ctxDisconnect} (${conn.name})...`, async () => {
      await disconnectConnection(conn.id);
      setExpanded((prev) => ({ ...prev, [`conn:${conn.id}`]: false }));
      showStatus({ kind: 'success', text: `${t.disconnectedMsg}: ${conn.name}` }, 3200);
    });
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
    if (schemaBundles[dbCacheKey]) {
      void loadSchemaBundle(conn.id, dbName, true);
    }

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
      if (expanded[`conn:${conn.id}`] && !disconnectedConnectionIds[conn.id]) {
        refreshConnectionTree(conn);
      }
    }
  };

  const handleExpandConnection = (conn: ConnectionProfile): void => {
    const nextExpanded = {
      ...expanded,
      [`conn:${conn.id}`]: true,
      [`dbsgroup:${conn.id}`]: expanded[`dbsgroup:${conn.id}`] ?? true,
    };
    setExpanded(nextExpanded);
    const nextDisc = { ...disconnectedConnectionIds };
    delete nextDisc[conn.id];
    void hydrateConnectionsSubtree([conn], nextExpanded, nextDisc);
  };

  const handleExpandDatabase = async (
    conn: ConnectionProfile,
    dbName: string
  ): Promise<void> => {
    if (filterOpen && filterText.trim().length >= 2) {
      void loadSchemaBundle(conn.id, dbName);
    }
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
        if (expanded[`catnode:${schCacheKey}::trigger`]) {
          void loadSchemaTriggersForTree(conn, dbName, onlySchema);
        }
      }
    } else {
      const implicitSchema = conn.dialect === 'sqlite' ? 'main' : dbName;
      const schCacheKey = `${conn.id}::${dbName}::${implicitSchema}`;
      void loadObjects(conn.id, dbName, implicitSchema);
      if (expanded[`catnode:${schCacheKey}::trigger`]) {
        void loadSchemaTriggersForTree(conn, dbName, implicitSchema);
      }
    }
  };

  // Feature 1: Locate Active Tab in Explorer
  const handleLocateActiveTab = async (): Promise<void> => {
    if (!activeTab || !activeTab.connectionId) return;
    const conn = connections.find((c) => c.id === activeTab.connectionId);
    if (!conn) return;

    const plan = computeLocateTabExpansion({
      tab: {
        tabType: activeTab.tabType === 'diagram' ? 'query' : activeTab.tabType,
        connectionId: activeTab.connectionId,
        database: activeTab.database,
        objectTarget: activeTab.objectTarget
          ? {
              schema: activeTab.objectTarget.schema,
              name: activeTab.objectTarget.name,
              kind: activeTab.objectTarget.objectKind,
            }
          : undefined,
        diagnosticKind: activeTab.diagnosticTarget?.kind,
      },
      connection: conn,
    });

    setExpanded((prev) => {
      const next = { ...prev };
      for (const k of plan.keysToExpand) {
        next[k] = true;
      }
      return next;
    });

    await loadDatabases(conn.id);
    const db =
      activeTab.database ||
      conn.database ||
      (conn.dialect === 'sqlite' ? 'main' : '');

    if (db && activeTab.tabType === 'object' && activeTab.objectTarget) {
      if (dialectUsesSchemas(conn.dialect)) {
        await loadSchemas(conn.id, db);
        await loadObjects(conn.id, db, activeTab.objectTarget.schema);
      } else {
        const implicitSch = conn.dialect === 'sqlite' ? 'main' : db;
        await loadObjects(conn.id, db, implicitSch);
      }
    }

    setSelectedNodeKey(plan.targetNodeKey);
    treeScrollRef.current?.focus({ preventScroll: true });
    scrollTreeKeyIntoView(plan.targetNodeKey);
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

  const ensureTableColumns = async (
    connId: string,
    database: string,
    schema: string,
    table: string
  ): Promise<ColumnMeta[]> => {
    return loadColumns(connId, database, schema, table);
  };

  const handleScriptObjectToNewTab = async (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    name: string,
    kind: ExplorerCategoryKind
  ): Promise<void> => {
    await runExplorerTask(`${t.scriptAsCreate}: ${name}...`, async () => {
      const ddl = await window.dbvolt.explorer.scriptObject({
        connectionId: conn.id,
        database,
        schema,
        name,
        kind,
        scriptKind: 'CREATE',
      });
      openNewTab({
        title: `${name}.sql`,
        connectionId: conn.id,
        database,
        sql: ddl,
      });
      setStatusBanner(null);
    });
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
    await runExplorerTask(`${t.exportingProgress} ${table}...`, async () => {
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
        showStatus({ kind: 'success', text: `${t.objCopiedSql}: ${table}` }, 2400);
        return;
      }
      if (dest === 'download') {
        downloadFile(`${table}_ddl.sql`, sql, 'text/plain;charset=utf-8');
        showStatus({ kind: 'success', text: `${t.exportCompletedMsg}: ${table}_ddl.sql` }, 3000);
        return;
      }
      setStatusBanner(null);
      openNewTab({
        title: `${table}.sql`,
        connectionId: conn.id,
        database,
        sql,
      });
      if (autoExecute) {
        await runActiveQuery();
      }
    });
  };

  const handleGenerateModelAction = async (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string,
    lang: CodeModelTarget
  ): Promise<void> => {
    await runExplorerTask(`${t.ctxGenerateModel}: ${table}...`, async () => {
      const cols = await ensureTableColumns(conn.id, database, schema, table);
      const code = generateCodeModel(table, cols, lang);
      copyText(code);
      openNewTab({
        title: `${table}_model.${lang === 'typescript' ? 'ts' : lang === 'csharp' ? 'cs' : lang}`,
        connectionId: conn.id,
        database,
        sql: `/* Generated ${lang.toUpperCase()} Model (also copied to clipboard) */\n${code}`,
      });
      showStatus({ kind: 'success', text: `${t.objCopiedSql}: ${table} (${lang})` }, 2400);
    });
  };

  // Audit Fix #3 & #4: Chunked multi-page export up to 50,000 rows with live row counter & explicit cap warning
  const handleExportTableData = async (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string,
    format: 'csv' | 'json' | 'sql'
  ): Promise<void> => {
    await runExplorerTask(`${t.exportingProgress} ${table}...`, async () => {
      const result = await exportFullObjectDataChunked({
        dialect: conn.dialect,
        schema,
        table,
        format,
        pageSize: 5000,
        maxRows: 50000,
        fetchPage: (page, pageSize) =>
          fetchObjectDataWithFallback(window.dbvolt, conn.dialect, {
            connectionId: conn.id,
            database,
            schema,
            table,
            page,
            pageSize,
          }),
        onProgress: (loadedRows) =>
          showStatus({
            kind: 'progress',
            text: `${t.exportingProgress} ${table} (${loadedRows.toLocaleString()} ${t.rowsUnit})...`,
          }),
      });

      downloadFile(result.filename, result.content, result.mime);
      if (result.capped) {
        showStatus({
          kind: 'warning',
          text: `${result.filename}: ${t.exportCappedWarningMsg}`,
        });
      } else {
        showStatus(
          {
            kind: 'success',
            text: `${t.exportCompletedMsg}: ${result.filename} (${result.rowCount.toLocaleString()} ${t.rowsUnit})`,
          },
          3600
        );
      }
    });
  };

  const handleExportSingleTableDictionary = async (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string
  ): Promise<void> => {
    await runExplorerTask(`${t.exportingProgress} ${table}...`, async () => {
      const cols = await ensureTableColumns(conn.id, database, schema, table);
      const md = buildMarkdownDataDictionary(`${database}.${table}`, [
        { schema, name: table, columns: cols },
      ]);
      downloadFile(`${table}_dictionary.md`, md, 'text/markdown;charset=utf-8');
      showStatus({ kind: 'success', text: `${t.exportCompletedMsg}: ${table}_dictionary.md` }, 3200);
    });
  };

  const listDatabaseObjectsForExport = async (
    conn: ConnectionProfile,
    database: string
  ): Promise<SchemaObjectSummary[]> => {
    const bundle = await loadSchemaBundle(conn.id, database, true, { throwOnError: true });
    if (bundle) {
      return bundle.objects;
    }
    // HMR fallback when getSchemaBundle is absent on preload
    if (dialectUsesSchemas(conn.dialect)) {
      const schemas = await loadSchemas(conn.id, database, true);
      const lists = await Promise.all(
        schemas.map((sch) => loadObjects(conn.id, database, sch, true))
      );
      return lists.flat();
    }
    const implicitSch = conn.dialect === 'sqlite' ? 'main' : database;
    return loadObjects(conn.id, database, implicitSch, true);
  };

  // Audit Fix #6: Bounded-concurrency batching (5 tables in parallel) with live done/total progress
  const handleExportDatabaseDictionary = async (
    conn: ConnectionProfile,
    database: string,
    onlySchema?: string
  ): Promise<void> => {
    const label = onlySchema ? `${database}.${onlySchema}` : database;
    await runExplorerTask(`${t.exportingProgress} ${label}...`, async () => {
      const allObjects = await listDatabaseObjectsForExport(conn, database);
      const tableSummaries = allObjects.filter(
        (o) =>
          o.kind === 'table' &&
          (!onlySchema || o.schema.toLowerCase() === onlySchema.toLowerCase())
      );

      const tablesWithCols = await runBatchedWithProgress(
        tableSummaries,
        5,
        async (tbl) => {
          const cols = await loadColumns(conn.id, database, tbl.schema, tbl.name);
          return { schema: tbl.schema, name: tbl.name, columns: cols };
        },
        (done, total) =>
          showStatus({
            kind: 'progress',
            text: `${t.exportingProgress} ${label} (${done}/${total})...`,
          })
      );

      const md = buildMarkdownDataDictionary(label, tablesWithCols);
      downloadFile(`${label}_dictionary.md`, md, 'text/markdown;charset=utf-8');
      showStatus({ kind: 'success', text: `${t.exportCompletedMsg}: ${label}_dictionary.md` }, 3600);
    });
  };

  const handleExportDatabaseDdl = async (
    conn: ConnectionProfile,
    database: string
  ): Promise<void> => {
    await runExplorerTask(`${t.exportingProgress} ${database} DDL...`, async () => {
      const objects = await listDatabaseObjectsForExport(conn, database);
      const ddls = await runBatchedWithProgress(
        objects,
        5,
        async (obj) =>
          window.dbvolt.explorer.scriptObject({
            connectionId: conn.id,
            database,
            schema: obj.schema,
            name: obj.name,
            kind: obj.kind,
            scriptKind: 'CREATE',
          }),
        (done, total) =>
          showStatus({
            kind: 'progress',
            text: `${t.exportingProgress} ${database} DDL (${done}/${total})...`,
          })
      );

      const scripts = [`-- Database DDL Export: ${database}`, ...ddls];
      downloadFile(`${database}_schema.sql`, scripts.join('\n\n'), 'text/plain;charset=utf-8');
      showStatus({ kind: 'success', text: `${t.exportCompletedMsg}: ${database}_schema.sql` }, 3600);
    });
  };

  const handleExecuteSqlFileOnDb = async (
    conn: ConnectionProfile,
    database: string
  ): Promise<void> => {
    await runExplorerTask(`${t.ctxExecuteSqlFile}`, async () => {
      const opened = await window.dbvolt.files.openSql();
      setStatusBanner(null);
      if (!opened) return;
      const parts = opened.filePath.split(/[/\\]/);
      openNewTab({
        title: parts[parts.length - 1] || 'script.sql',
        connectionId: conn.id,
        database,
        sql: opened.content,
        filePath: opened.filePath,
      });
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

  const promptRenameTable = (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    oldName: string
  ): void => {
    openPrompt({
      title: `${t.ctxRenameTable} (${oldName})`,
      placeholder: oldName,
      initialValue: oldName,
      onSubmitName: (newName) => {
        if (newName.trim() === oldName) return;
        setPendingPreview({
          connection: conn,
          database,
          statements: [buildRenameTableStatement(conn.dialect, schema, oldName, newName)],
          transactional: conn.dialect !== 'mysql',
          onSuccess: async () => {
            await loadObjects(conn.id, database, schema, true);
            void loadSchemaBundle(conn.id, database, true);
          },
        });
      },
    });
  };

  const existingGroups = useMemo(() => {
    const set = new Set<string>();
    for (const c of connections) {
      if (c.groupName?.trim()) set.add(c.groupName.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [connections]);

  const groupedConnections = useMemo(
    () => groupConnectionsByFolder(connections),
    [connections]
  );

  // Feature 2: Global Catalog Search & Match Mode Options
  const trimmedFilter = filterText.trim();
  const lowerFilter = trimmedFilter.toLowerCase();
  const hasActiveFilter = trimmedFilter.length > 0;
  const searchOptions = useMemo<ExplorerSearchOptions>(
    () => ({ mode: searchMode, caseSensitive }),
    [searchMode, caseSensitive]
  );

  const handleSetSearchMode = (next: ExplorerSearchMode): void => {
    setSearchMode(next);
    saveStoredJson('dbvolt.explorer.searchMode.v1', next);
  };

  const handleToggleCaseSensitive = (): void => {
    setCaseSensitive((prev) => {
      const next = !prev;
      saveStoredJson('dbvolt.explorer.caseSensitive.v1', next);
      return next;
    });
  };

  const getEffectiveSchemaObjects = (
    conn: ConnectionProfile,
    dbName: string,
    schemaName: string
  ): SchemaObjectSummary[] => {
    const schCacheKey = `${conn.id}::${dbName}::${schemaName}`;
    const direct = objectsBySchema[schCacheKey];
    if (direct !== undefined) {
      return direct;
    }
    const bundle = schemaBundles[`${conn.id}::${dbName}`];
    if (!bundle) {
      return [];
    }
    const usesSchemas = dialectUsesSchemas(conn.dialect);
    return bundle.objects
      .filter((o) => !usesSchemas || !o.schema || o.schema.toLowerCase() === schemaName.toLowerCase())
      .map((o) => ({
        schema: o.schema || schemaName,
        name: o.name,
        kind: o.kind,
      }));
  };

  const getEffectiveSchemasForDb = (conn: ConnectionProfile, dbName: string): string[] => {
    const dbCacheKey = `${conn.id}::${dbName}`;
    const direct = schemasByDb[dbCacheKey];
    if (direct && direct.length > 0) {
      return direct;
    }
    const bundle = schemaBundles[dbCacheKey];
    if (!bundle) {
      return [];
    }
    const set = new Set<string>();
    if (bundle.defaultSchema) {
      set.add(bundle.defaultSchema);
    }
    for (const obj of bundle.objects) {
      if (obj.schema) set.add(obj.schema);
    }
    return [...set];
  };

  const schemaHasSearchMatches = (
    conn: ConnectionProfile,
    dbName: string,
    schemaName: string
  ): boolean => {
    const objs = getEffectiveSchemaObjects(conn, dbName, schemaName);
    if (objs.some((o) => matchExplorerName(o.name, trimmedFilter, searchOptions).matched)) {
      return true;
    }
    const schCacheKey = `${conn.id}::${dbName}::${schemaName}`;
    const trigs = triggersBySchema[schCacheKey] ?? [];
    return trigs.some(
      (tr) =>
        matchExplorerName(tr.name, trimmedFilter, searchOptions).matched ||
        (searchMode !== 'exact' &&
          matchExplorerName(tr.tableName, trimmedFilter, searchOptions).matched)
    );
  };

  const catalogHits = useMemo(
    () =>
      searchCatalogBundles({
        query: filterText,
        connections,
        schemaBundles,
        mode: searchMode,
        caseSensitive,
        limit: 50,
      }),
    [filterText, connections, schemaBundles, searchMode, caseSensitive]
  );

  const unindexedDatabases = useMemo(
    () =>
      listUnindexedDatabases({
        connections,
        databasesByConn,
        schemaBundles,
        disconnectedIds: disconnectedConnectionIds,
      }),
    [connections, databasesByConn, schemaBundles, disconnectedConnectionIds]
  );

  const handleIndexUnloadedDatabases = async (): Promise<void> => {
    if (unindexedDatabases.length === 0) return;
    await runExplorerTask(
      `${t.indexingCatalogProgress} (0/${unindexedDatabases.length})...`,
      async () => {
        await runBatchedWithProgress(
          unindexedDatabases,
          3,
          async (item) => {
            await loadSchemaBundle(item.connectionId, item.database, false, {
              throwOnError: true,
            });
          },
          (done, total) =>
            showStatus({
              kind: 'progress',
              text: `${t.indexingCatalogProgress} (${done}/${total})...`,
            })
        );
        showStatus(
          {
            kind: 'success',
            text: `${t.indexingCatalogProgress}: ${unindexedDatabases.length} DB`,
          },
          2600
        );
      }
    );
  };

  const menuBuilderDeps = {
    t,
    expanded,
    pinnedMap,
    databasesByConn,
    disconnectedConnectionIds,
    existingGroups,
    activeQueryTab,
    copyText,
    togglePin,
    toggleNode,
    setExpanded,
    focusSidebarFilter,
    openPrompt,
    setPendingPreview,
    openNewTab,
    openObjectTab,
    openDiagramTab,
    openDiagnosticView,
    openConnectionModal,
    duplicateConnection,
    deleteConnection,
    handleRequestDisconnect,
    updateConnectionMeta,
    updateTabTarget,
    loadDatabases,
    loadSchemas,
    loadObjects,
    loadSchemaBundle,
    ensureTableColumns,
    loadTableMetadataForTree,
    loadSchemaTriggersForTree,
    refreshConnectionTree,
    refreshDatabaseNode,
    openTemplateTab,
    promptCreateDatabase,
    promptCreateSchema,
    handleExecuteSqlFileOnDb,
    handleExportDatabaseDdl,
    handleExportDatabaseDictionary,
    handleExportSingleTableDictionary,
    handleExportTableData,
    handleGenerateModelAction,
    handleTableSqlAction,
    handleScriptObjectToNewTab,
  };

  // Ordered visible tree registry populated synchronously during render for keyboard navigation
  const visibleNodes: InteractiveNodeMeta[] = [];
  const registerVisibleNode = (meta: InteractiveNodeMeta): void => {
    visibleNodes.push(meta);
  };

  const rowSelectionStyle = (nodeKey: string): React.CSSProperties =>
    selectedNodeKey === nodeKey
      ? {
          backgroundColor: 'var(--accent-soft)',
          boxShadow: 'inset 0 0 0 1px var(--accent)',
        }
      : {};

  const handleTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (
      e.key !== 'ArrowDown' &&
      e.key !== 'ArrowUp' &&
      e.key !== 'ArrowLeft' &&
      e.key !== 'ArrowRight' &&
      e.key !== 'Enter' &&
      e.key !== 'F2' &&
      e.key !== 'Delete'
    ) {
      return;
    }

    const action = computeKeyboardTreeAction({
      key: e.key,
      nodes: visibleNodes,
      selectedKey: selectedNodeKey,
    });

    if (action.type === 'none') return;
    e.preventDefault();
    e.stopPropagation();
    treeScrollRef.current?.focus({ preventScroll: true });

    const targetMeta = visibleNodes.find((n) => n.key === action.targetKey);
    if (!targetMeta) return;

    if (action.type === 'select') {
      setSelectedNodeKey(targetMeta.key);
      scrollTreeKeyIntoView(targetMeta.key);
    } else if (action.type === 'expand' || action.type === 'collapse') {
      targetMeta.onToggle?.();
    } else if (action.type === 'activate') {
      if (targetMeta.onActivate) targetMeta.onActivate();
      else targetMeta.onToggle?.();
    } else if (action.type === 'rename') {
      targetMeta.onRename?.();
    } else if (action.type === 'delete') {
      targetMeta.onDelete?.();
    }
  };

  const renderTableSubFolders = (
    conn: ConnectionProfile,
    dbName: string,
    schemaName: string,
    obj: SchemaObjectSummary,
    parentObjKey: string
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

    const renderColumnRow = (col: ColumnMeta, parentKey: string): React.JSX.Element => {
      const colKey = `colitem:${tblCacheKey}::${col.name}`;
      const colDragSql = formatDragSqlIdentifier({
        dialect: conn.dialect,
        kind: 'column',
        schema: schemaName,
        objectName: obj.name,
        columnName: col.name,
      });

      registerVisibleNode({
        key: colKey,
        parentKey,
        expandable: false,
        expanded: false,
        onActivate: () =>
          openObjectTab({
            connectionId: conn.id,
            database: dbName,
            schema: schemaName,
            name: obj.name,
            objectKind: obj.kind,
            activeSection: obj.kind === 'table' ? 'structure' : 'columns',
          }),
      });

      return (
        <div
          key={col.name}
          data-tree-key={colKey}
          draggable
          onDragStart={(e) =>
            attachSqlDragData(e, {
              connectionId: conn.id,
              database: dbName,
              sql: colDragSql,
            })
          }
          onClick={() => setSelectedNodeKey(colKey)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setSelectedNodeKey(colKey);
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
          style={rowSelectionStyle(colKey)}
          className="flex cursor-grab items-center justify-between gap-1.5 rounded px-1 py-0.5 text-[11px] font-mono-tabular hover:bg-[var(--bg-hover)]"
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
          <span className="shrink-0 text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {col.dataType}
          </span>
        </div>
      );
    };

    if (obj.kind === 'view') {
      return (
        <div
          className="ml-4 border-l pl-2.5 py-0.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          {cols.map((col) => renderColumnRow(col, parentObjKey))}
        </div>
      );
    }

    registerVisibleNode({
      key: colsKey,
      parentKey: parentObjKey,
      expandable: true,
      expanded: isColsOpen,
      onToggle: () => setExpanded((prev) => ({ ...prev, [colsKey]: !isColsOpen })),
    });

    return (
      <div
        className="ml-3.5 space-y-0.5 border-l pl-2 py-0.5"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div>
          <button
            type="button"
            data-tree-key={colsKey}
            onClick={() => {
              setSelectedNodeKey(colsKey);
              setExpanded((prev) => ({ ...prev, [colsKey]: !isColsOpen }));
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSelectedNodeKey(colsKey);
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
            style={rowSelectionStyle(colsKey)}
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
            <span className="font-mono-tabular text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {cols.length}
            </span>
          </button>

          {isColsOpen && (
            <div
              className="ml-3.5 border-l pl-2 py-0.5"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {cols.map((col) => renderColumnRow(col, colsKey))}
            </div>
          )}
        </div>

        {/* Indexes */}
        {(() => {
          registerVisibleNode({
            key: idxKey,
            parentKey: parentObjKey,
            expandable: true,
            expanded: isIdxOpen,
            onToggle: () => toggleNode(idxKey),
          });
          return (
            <div>
              <button
                type="button"
                data-tree-key={idxKey}
                onClick={() => {
                  setSelectedNodeKey(idxKey);
                  toggleNode(idxKey);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedNodeKey(idxKey);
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
                style={rowSelectionStyle(idxKey)}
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
                <span className="font-mono-tabular text-[10px]" style={{ color: 'var(--text-muted)' }}>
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
                    idxList.map((ix) => {
                      const ixNodeKey = `idxitem:${tblCacheKey}::${ix.name}`;
                      registerVisibleNode({
                        key: ixNodeKey,
                        parentKey: idxKey,
                        expandable: false,
                        expanded: false,
                      });
                      return (
                        <div
                          key={ix.name}
                          data-tree-key={ixNodeKey}
                          onClick={() => setSelectedNodeKey(ixNodeKey)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setSelectedNodeKey(ixNodeKey);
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
                          style={rowSelectionStyle(ixNodeKey)}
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
                          <span className="shrink-0 text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                            {ix.isPrimary ? 'PK' : ix.isUnique ? 'UNQ' : ix.type}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* Foreign Keys */}
        {(() => {
          registerVisibleNode({
            key: fkKey,
            parentKey: parentObjKey,
            expandable: true,
            expanded: isFkOpen,
            onToggle: () => toggleNode(fkKey),
          });
          return (
            <div>
              <button
                type="button"
                data-tree-key={fkKey}
                onClick={() => {
                  setSelectedNodeKey(fkKey);
                  toggleNode(fkKey);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedNodeKey(fkKey);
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
                style={rowSelectionStyle(fkKey)}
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
                <span className="font-mono-tabular text-[10px]" style={{ color: 'var(--text-muted)' }}>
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
                    fkCols.map((c) => {
                      const fkNodeKey = `fkitem:${tblCacheKey}::${c.foreignKey!.constraintName}::${c.name}`;
                      const jumpRef = (): void => {
                        openObjectTab({
                          connectionId: conn.id,
                          database: dbName,
                          schema: c.foreignKey!.referencedSchema,
                          name: c.foreignKey!.referencedTable,
                          objectKind: 'table',
                        });
                      };
                      registerVisibleNode({
                        key: fkNodeKey,
                        parentKey: fkKey,
                        expandable: false,
                        expanded: false,
                        onActivate: jumpRef,
                      });
                      return (
                        <div
                          key={fkNodeKey}
                          data-tree-key={fkNodeKey}
                          onClick={() => {
                            setSelectedNodeKey(fkNodeKey);
                            jumpRef();
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setSelectedNodeKey(fkNodeKey);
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
                          style={rowSelectionStyle(fkNodeKey)}
                          className="flex cursor-pointer items-center justify-between gap-1.5 rounded px-1 py-0.5 text-[11px] font-mono-tabular hover:bg-[var(--bg-hover)]"
                          title={`${c.name} -> ${c.foreignKey!.referencedSchema}.${c.foreignKey!.referencedTable}(${c.foreignKey!.referencedColumn})`}
                        >
                          <span className="truncate">{c.name}</span>
                          <span className="shrink-0 text-[10px]" style={{ color: 'var(--fk-link)' }}>
                            {'->'} {c.foreignKey!.referencedTable}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </div>
    );
  };

  const renderCategorizedObjects = (
    conn: ConnectionProfile,
    dbName: string,
    schemaName: string,
    parentNodeKey: string
  ): React.JSX.Element => {
    const schCacheKey = `${conn.id}::${dbName}::${schemaName}`;
    const rawObjects = getEffectiveSchemaObjects(conn, dbName, schemaName);
    const objLoading = explorerLoading[`obj:${schCacheKey}`];
    const groups = groupSchemaObjectsByCategory(
      rawObjects,
      conn.dialect,
      filterText,
      searchOptions
    );
    const triggers = (triggersBySchema[schCacheKey] ?? []).filter(
      (tr) =>
        !hasActiveFilter ||
        matchExplorerName(tr.name, trimmedFilter, searchOptions).matched ||
        (searchMode !== 'exact' &&
          matchExplorerName(tr.tableName, trimmedFilter, searchOptions).matched)
    );
    const trigNodeKey = `catnode:${schCacheKey}::trigger`;
    const isTrigOpen = hasActiveFilter ? triggers.length > 0 : Boolean(expanded[trigNodeKey]);
    const totalMatchedInSchema =
      groups.reduce((acc, g) => acc + g.count, 0) + triggers.length;

    if (objLoading && rawObjects.length === 0) {
      return (
        <div className="px-2 py-1 text-xs" style={{ color: 'var(--text-muted)' }}>
          {t.loadingObjects}
        </div>
      );
    }

    if (hasActiveFilter && totalMatchedInSchema === 0) {
      return (
        <div className="px-2 py-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {t.noMatchingObjects}
        </div>
      );
    }

    return (
      <div className="space-y-0.5">
        {groups.map((group) => {
          if (hasActiveFilter && group.count === 0) {
            return null;
          }
          const catNodeKey = `catnode:${schCacheKey}::${group.kind}`;
          const isCatOpen = hasActiveFilter ? group.count > 0 : Boolean(expanded[catNodeKey]);

          registerVisibleNode({
            key: catNodeKey,
            parentKey: parentNodeKey,
            expandable: true,
            expanded: isCatOpen,
            onToggle: () => toggleNode(catNodeKey),
          });

          const sortedItems = hasActiveFilter
            ? group.items
            : [...group.items].sort((a, b) => {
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
                data-tree-key={catNodeKey}
                onClick={() => {
                  setSelectedNodeKey(catNodeKey);
                  toggleNode(catNodeKey);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedNodeKey(catNodeKey);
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
                style={rowSelectionStyle(catNodeKey)}
                className="flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {isCatOpen ? (
                    <ChevronDown className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  ) : (
                    <ChevronRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  )}
                  {renderObjectKindIcon(group.kind)}
                  <span
                    className="truncate font-medium"
                    style={{
                      color: group.count > 0 ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {getCategoryLabel(group.kind, t)}
                  </span>
                </span>
                <span
                  className="shrink-0 rounded-full px-1.5 py-0.2 font-mono-tabular text-[10.5px]"
                  style={{
                    backgroundColor: group.count > 0 ? 'var(--bg-hover)' : 'transparent',
                    color: group.count > 0 ? 'var(--text-secondary)' : 'var(--text-muted)',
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
                    <div className="px-2 py-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {lowerFilter ? t.noMatchingObjects : t.emptyCategory}
                    </div>
                  ) : (
                    sortedItems.map((obj) => {
                      const tblCacheKey = `${conn.id}::${dbName}::${schemaName}::${obj.name}`;
                      const objNodeKey = `objnode:${tblCacheKey}`;
                      const isObjOpen = Boolean(expanded[objNodeKey]);
                      const canExpandMeta = obj.kind === 'table' || obj.kind === 'view';
                      const isObjPinned = Boolean(
                        pinnedMap[
                          `pin:obj:${conn.id}::${dbName}::${schemaName}::${obj.kind}::${obj.name}`
                        ]
                      );

                      const dragSql = formatDragSqlIdentifier({
                        dialect: conn.dialect,
                        kind: 'object',
                        schema: schemaName,
                        objectName: obj.name,
                      });
                      const fullSelectSql =
                        obj.kind === 'table' || obj.kind === 'view'
                          ? conn.dialect === 'mssql'
                            ? `SELECT TOP (100) * FROM ${dragSql};`
                            : `SELECT * FROM ${dragSql} LIMIT 100;`
                          : dragSql;

                      const dropKind =
                        obj.kind === 'table'
                          ? 'DROP_TABLE'
                          : obj.kind === 'view'
                            ? 'DROP_VIEW'
                            : obj.kind === 'procedure'
                              ? 'DROP_PROCEDURE'
                              : 'DROP_FUNCTION';

                      registerVisibleNode({
                        key: objNodeKey,
                        parentKey: catNodeKey,
                        expandable: canExpandMeta,
                        expanded: isObjOpen,
                        onToggle: canExpandMeta
                          ? () =>
                              toggleNode(objNodeKey, () =>
                                void loadTableMetadataForTree(
                                  conn,
                                  dbName,
                                  schemaName,
                                  obj.name
                                )
                              )
                          : undefined,
                        onActivate: () =>
                          openObjectTab({
                            connectionId: conn.id,
                            database: dbName,
                            schema: schemaName,
                            name: obj.name,
                            objectKind: obj.kind,
                          }),
                        onRename:
                          obj.kind === 'table'
                            ? () => promptRenameTable(conn, dbName, schemaName, obj.name)
                            : undefined,
                        onDelete: () =>
                          setPendingPreview({
                            connection: conn,
                            database: dbName,
                            statements: [
                              buildDdlActionStatement(conn.dialect, dropKind, {
                                schema: schemaName,
                                name: obj.name,
                              }),
                            ],
                            transactional: conn.dialect !== 'mysql',
                            nonTransactionalWarning: conn.dialect === 'mysql',
                            onSuccess: async () => {
                              await loadObjects(conn.id, dbName, schemaName, true);
                              if (schemaBundles[`${conn.id}::${dbName}`]) {
                                void loadSchemaBundle(conn.id, dbName, true);
                              }
                            },
                          }),
                      });

                      const openMenuAt = (x: number, y: number): void => {
                        setSelectedNodeKey(objNodeKey);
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
                            data-tree-key={objNodeKey}
                            draggable
                            onDragStart={(e) =>
                              attachSqlDragData(e, {
                                connectionId: conn.id,
                                database: dbName,
                                sql: dragSql,
                                fullQuerySql: fullSelectSql,
                              })
                            }
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              openMenuAt(e.clientX, e.clientY);
                            }}
                            style={rowSelectionStyle(objNodeKey)}
                            className="group flex items-center justify-between gap-1 rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-1">
                              {canExpandMeta ? (
                                <button
                                  type="button"
                                  aria-label={
                                    isObjOpen
                                      ? `Collapse ${obj.name} columns`
                                      : `Expand ${obj.name} columns`
                                  }
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedNodeKey(objNodeKey);
                                    toggleNode(objNodeKey, () =>
                                      void loadTableMetadataForTree(
                                        conn,
                                        dbName,
                                        schemaName,
                                        obj.name
                                      )
                                    );
                                  }}
                                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded transition-colors hover:bg-[var(--bg-active)]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {isObjOpen ? (
                                    <ChevronDown className="h-3 w-3 shrink-0" />
                                  ) : (
                                    <ChevronRight className="h-3 w-3 shrink-0" />
                                  )}
                                </button>
                              ) : (
                                <span className="w-4 shrink-0" />
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedNodeKey(objNodeKey);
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
                                {renderObjectKindIcon(obj.kind)}
                                <span className="truncate">{obj.name}</span>
                                {isObjPinned && (
                                  <Pin
                                    className="h-2.5 w-2.5 shrink-0"
                                    style={{ color: '#fbbf24' }}
                                  />
                                )}
                              </button>
                            </div>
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
                            renderTableSubFolders(
                              conn,
                              dbName,
                              schemaName,
                              obj,
                              objNodeKey
                            )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Triggers Category Folder */}
        {(!hasActiveFilter || triggers.length > 0) && (() => {
          const toggleTrigs = (): void =>
            toggleNode(trigNodeKey, () =>
              void loadSchemaTriggersForTree(conn, dbName, schemaName)
            );
          registerVisibleNode({
            key: trigNodeKey,
            parentKey: parentNodeKey,
            expandable: true,
            expanded: isTrigOpen,
            onToggle: toggleTrigs,
          });
          return (
            <div>
              <button
                type="button"
                data-tree-key={trigNodeKey}
                onClick={() => {
                  setSelectedNodeKey(trigNodeKey);
                  toggleTrigs();
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedNodeKey(trigNodeKey);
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
                style={rowSelectionStyle(trigNodeKey)}
                className="flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {isTrigOpen ? (
                    <ChevronDown className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  ) : (
                    <ChevronRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  )}
                  <Zap className="h-3.5 w-3.5 shrink-0" style={{ color: '#fb923c' }} />
                  <span
                    className="truncate font-medium"
                    style={{
                      color: triggers.length > 0 ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {t.categoryTriggers}
                  </span>
                </span>
                <span
                  className="shrink-0 rounded-full px-1.5 py-0.2 font-mono-tabular text-[10.5px]"
                  style={{
                    backgroundColor: triggers.length > 0 ? 'var(--bg-hover)' : 'transparent',
                    color: triggers.length > 0 ? 'var(--text-secondary)' : 'var(--text-muted)',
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
                    <div className="px-2 py-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t.emptyCategory}
                    </div>
                  ) : (
                    triggers.map((tr) => {
                      const trKey = `trig:${schCacheKey}::${tr.tableName}::${tr.name}`;
                      const openTr = (): void => {
                        const existing = tabs.find(
                          (tab) =>
                            (!tab.tabType || tab.tabType === 'query') &&
                            tab.title === `${tr.name}.sql` &&
                            tab.connectionId === conn.id &&
                            tab.database === dbName
                        );
                        if (existing) {
                          setActiveTab(existing.id);
                          return;
                        }
                        openNewTab({
                          title: `${tr.name}.sql`,
                          connectionId: conn.id,
                          database: dbName,
                          sql: tr.ddl || `-- Trigger ${tr.name} on ${tr.tableName}`,
                        });
                      };
                      registerVisibleNode({
                        key: trKey,
                        parentKey: trigNodeKey,
                        expandable: false,
                        expanded: false,
                        onActivate: openTr,
                        onDelete: () =>
                          setPendingPreview({
                            connection: conn,
                            database: dbName,
                            statements: [
                              buildDdlActionStatement(conn.dialect, 'DROP_TRIGGER', {
                                schema: schemaName,
                                tableName: tr.tableName,
                                name: tr.name,
                              }),
                            ],
                            transactional: conn.dialect !== 'mysql',
                            onSuccess: async () => {
                              await loadSchemaTriggersForTree(conn, dbName, schemaName, true);
                            },
                          }),
                      });
                      return (
                        <button
                          key={trKey}
                          type="button"
                          data-tree-key={trKey}
                          onClick={() => {
                            setSelectedNodeKey(trKey);
                            openTr();
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setSelectedNodeKey(trKey);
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
                          style={rowSelectionStyle(trKey)}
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
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </div>
    );
  };

  const renderConnectionBranch = (
    conn: ConnectionProfile,
    parentGroupKey: string | null
  ): React.JSX.Element => {
    const connKey = `conn:${conn.id}`;
    const rawDbs = databasesByConn[conn.id] ?? [];
    const usesSchemas = dialectUsesSchemas(conn.dialect);
    const connHasSearchHit =
      hasActiveFilter &&
      !disconnectedConnectionIds[conn.id] &&
      (matchExplorerName(conn.name, trimmedFilter, searchOptions).matched ||
        rawDbs.some((dbName) => {
          if (matchExplorerName(dbName, trimmedFilter, searchOptions).matched) return true;
          const implicitSch = conn.dialect === 'sqlite' ? 'main' : dbName;
          return usesSchemas
            ? getEffectiveSchemasForDb(conn, dbName).some((s) =>
                schemaHasSearchMatches(conn, dbName, s)
              )
            : schemaHasSearchMatches(conn, dbName, implicitSch);
        }) ||
        catalogHits.some((h) => h.connectionId === conn.id));

    const isConnOpen =
      (Boolean(expanded[connKey]) || connHasSearchHit) &&
      !disconnectedConnectionIds[conn.id];
    const sortedDbs = [...rawDbs].sort((a, b) => {
      const aPin = Boolean(pinnedMap[`pin:db:${conn.id}::${a}`]);
      const bPin = Boolean(pinnedMap[`pin:db:${conn.id}::${b}`]);
      if (aPin !== bPin) return aPin ? -1 : 1;
      return a.localeCompare(b, undefined, { sensitivity: 'base' });
    });

    const dbLoading = explorerLoading[`db:${conn.id}`];
    const dbErr = explorerErrors[`db:${conn.id}`];
    const isConnectedLoaded =
      databasesByConn[conn.id] !== undefined &&
      !dbErr &&
      !disconnectedConnectionIds[conn.id];
    const subtitle = formatConnectionSubtitle(conn);
    const envMeta = conn.environment ? ENV_BADGE[conn.environment] : null;

    const dbsGroupKey = `dbsgroup:${conn.id}`;
    const adminGroupKey = `admingroup:${conn.id}`;
    const sysGroupKey = `sysgroup:${conn.id}`;
    const isDbsGroupOpen = connHasSearchHit ? true : (expanded[dbsGroupKey] ?? true);
    const isAdminGroupOpen = Boolean(expanded[adminGroupKey]);
    const isSysGroupOpen = Boolean(expanded[sysGroupKey]);

    const defaultDiagnosticDb =
      (activeTab?.connectionId === conn.id && activeTab.database) ||
      conn.database ||
      rawDbs[0] ||
      '';

    const toggleConn = (): void => {
      const next = !isConnOpen;
      setExpanded((prev) => ({
        ...prev,
        [connKey]: next,
        ...(next ? { [dbsGroupKey]: prev[dbsGroupKey] ?? true } : {}),
      }));
      if (next) {
        handleExpandConnection(conn);
      }
    };

    registerVisibleNode({
      key: connKey,
      parentKey: parentGroupKey,
      expandable: true,
      expanded: isConnOpen,
      onToggle: toggleConn,
    });

    return (
      <div key={conn.id} className="mb-1">
        <div
          data-tree-key={connKey}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setSelectedNodeKey(connKey);
            setMenu({
              nodeType: 'connection',
              x: e.clientX,
              y: e.clientY,
              connection: conn,
            });
          }}
          style={{
            ...rowSelectionStyle(connKey),
            ...(conn.environment === 'production'
              ? { borderLeft: '2.5px solid #fb7185' }
              : {}),
          }}
          className="group flex items-center justify-between rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-hover)]"
        >
          <button
            type="button"
            onClick={() => {
              setSelectedNodeKey(connKey);
              toggleConn();
            }}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs"
            title={`${conn.name} (${subtitle})`}
          >
            {isConnOpen ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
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

            <span className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
              {conn.name}
            </span>

            {envMeta && (
              <span
                className="shrink-0 rounded px-1 py-0.2 font-mono-tabular text-[9px] font-bold tracking-wide"
                style={{
                  backgroundColor: envMeta.bg,
                  color: envMeta.fg,
                  border: `1px solid ${envMeta.border}`,
                }}
              >
                {envMeta.short}
              </span>
            )}

            <span className="truncate italic text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
              {subtitle}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            {isConnectedLoaded && (
              <button
                type="button"
                aria-label={`${t.ctxDisconnect} ${conn.name}`}
                title={t.ctxDisconnect}
                onClick={(e) => {
                  e.stopPropagation();
                  handleRequestDisconnect(conn);
                }}
                className="rounded-md p-1 hover:bg-[var(--bg-active)]"
                style={{ color: '#fb923c' }}
              >
                <Unplug className="h-3 w-3" />
              </button>
            )}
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
            {(() => {
              registerVisibleNode({
                key: dbsGroupKey,
                parentKey: connKey,
                expandable: true,
                expanded: isDbsGroupOpen,
                onToggle: () =>
                  setExpanded((prev) => ({ ...prev, [dbsGroupKey]: !isDbsGroupOpen })),
              });
              return (
                <div>
                  <button
                    type="button"
                    data-tree-key={dbsGroupKey}
                    onClick={() => {
                      setSelectedNodeKey(dbsGroupKey);
                      setExpanded((prev) => ({ ...prev, [dbsGroupKey]: !isDbsGroupOpen }));
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelectedNodeKey(dbsGroupKey);
                      setMenu({
                        nodeType: 'databasesGroup',
                        x: e.clientX,
                        y: e.clientY,
                        connection: conn,
                        groupKey: dbsGroupKey,
                      });
                    }}
                    style={rowSelectionStyle(dbsGroupKey)}
                    className="flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      {isDbsGroupOpen ? (
                        <ChevronDown className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      ) : (
                        <ChevronRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      )}
                      <HardDrive className="h-3.5 w-3.5 shrink-0" style={{ color: '#fb923c' }} />
                      <span style={{ color: 'var(--text-secondary)' }}>{t.treeDatabasesGroup}</span>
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
                        <div className="px-2 py-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                          {t.connecting}
                        </div>
                      )}
                      {dbErr && (
                        <div className="px-2 py-1 text-xs" style={{ color: 'var(--status-err)' }}>
                          {dbErr}
                        </div>
                      )}
                      {sortedDbs.map((dbName) => {
                        const dbCacheKey = `${conn.id}::${dbName}`;
                        const dbNodeKey = `dbnode:${dbCacheKey}`;
                        const schemas = getEffectiveSchemasForDb(conn, dbName);
                        const schLoading = explorerLoading[`sch:${dbCacheKey}`];
                        const implicitSchema = conn.dialect === 'sqlite' ? 'main' : dbName;
                        const dbHasLoadedCatalog =
                          Boolean(schemaBundles[dbCacheKey]) ||
                          (usesSchemas
                            ? schemas.some(
                                (s) => objectsBySchema[`${conn.id}::${dbName}::${s}`] !== undefined
                              )
                            : objectsBySchema[`${conn.id}::${dbName}::${implicitSchema}`] !==
                              undefined);
                        const dbHasObjectHit = usesSchemas
                          ? schemas.some((s) => schemaHasSearchMatches(conn, dbName, s))
                          : schemaHasSearchMatches(conn, dbName, implicitSchema);
                        const dbNameHit =
                          hasActiveFilter &&
                          matchExplorerName(dbName, trimmedFilter, searchOptions).matched;

                        if (
                          hasActiveFilter &&
                          dbHasLoadedCatalog &&
                          !dbHasObjectHit &&
                          !dbNameHit
                        ) {
                          return null;
                        }

                        const isDbOpen = hasActiveFilter
                          ? dbHasObjectHit || Boolean(expanded[dbNodeKey])
                          : Boolean(expanded[dbNodeKey]);
                        const isActiveDb =
                          (activeTab?.connectionId === conn.id && activeTab.database === dbName) ||
                          (!activeTab && conn.database === dbName);
                        const isDefaultDb =
                          conn.dialect !== 'sqlite' && conn.database === dbName;
                        const isDbPinned = Boolean(pinnedMap[`pin:db:${conn.id}::${dbName}`]);
                        const dbDragSql = formatDragSqlIdentifier({
                          dialect: conn.dialect,
                          kind: 'database',
                          database: dbName,
                        });

                        const toggleDb = (): void =>
                          toggleNode(dbNodeKey, () => void handleExpandDatabase(conn, dbName));

                        registerVisibleNode({
                          key: dbNodeKey,
                          parentKey: dbsGroupKey,
                          expandable: true,
                          expanded: isDbOpen,
                          onToggle: toggleDb,
                          onActivate: () => openDiagnosticView(conn, dbName, 'databaseOverview'),
                        });

                        return (
                          <div key={dbName} className="mt-0.5">
                            <div
                              data-tree-key={dbNodeKey}
                              draggable
                              onDragStart={(e) =>
                                attachSqlDragData(e, {
                                  connectionId: conn.id,
                                  database: dbName,
                                  sql: dbDragSql,
                                })
                              }
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setSelectedNodeKey(dbNodeKey);
                                setMenu({
                                  nodeType: 'database',
                                  x: e.clientX,
                                  y: e.clientY,
                                  connection: conn,
                                  database: dbName,
                                });
                              }}
                              style={rowSelectionStyle(dbNodeKey)}
                              className="group flex items-center justify-between rounded-lg px-2 py-1 transition-colors hover:bg-[var(--bg-hover)]"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedNodeKey(dbNodeKey);
                                  toggleDb();
                                }}
                                onDoubleClick={() =>
                                  openDiagnosticView(conn, dbName, 'databaseOverview')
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
                                  className={`truncate ${isActiveDb ? 'font-bold' : ''}`}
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
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setSelectedNodeKey(dbNodeKey);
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
                                      const schHasLoadedObjs =
                                        objectsBySchema[schCacheKey] !== undefined ||
                                        Boolean(schemaBundles[dbCacheKey]);
                                      const schHasHit =
                                        hasActiveFilter &&
                                        schemaHasSearchMatches(conn, dbName, schemaName);
                                      if (
                                        hasActiveFilter &&
                                        schHasLoadedObjs &&
                                        !schHasHit &&
                                        !dbNameHit
                                      ) {
                                        return null;
                                      }
                                      const isSchOpen = hasActiveFilter
                                        ? schHasHit || Boolean(expanded[schNodeKey])
                                        : Boolean(expanded[schNodeKey]);
                                      const schDragSql = formatDragSqlIdentifier({
                                        dialect: conn.dialect,
                                        kind: 'schema',
                                        schema: schemaName,
                                      });

                                      const toggleSch = (): void =>
                                        toggleNode(schNodeKey, () => {
                                          void loadObjects(conn.id, dbName, schemaName);
                                          void loadSchemaTriggersForTree(
                                            conn,
                                            dbName,
                                            schemaName
                                          );
                                        });

                                      registerVisibleNode({
                                        key: schNodeKey,
                                        parentKey: dbNodeKey,
                                        expandable: true,
                                        expanded: isSchOpen,
                                        onToggle: toggleSch,
                                      });

                                      return (
                                        <div key={schemaName} className="mt-0.5">
                                          <button
                                            type="button"
                                            data-tree-key={schNodeKey}
                                            draggable
                                            onDragStart={(e) =>
                                              attachSqlDragData(e, {
                                                connectionId: conn.id,
                                                database: dbName,
                                                sql: schDragSql,
                                              })
                                            }
                                            onClick={() => {
                                              setSelectedNodeKey(schNodeKey);
                                              toggleSch();
                                            }}
                                            onContextMenu={(e) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              setSelectedNodeKey(schNodeKey);
                                              setMenu({
                                                nodeType: 'schema',
                                                x: e.clientX,
                                                y: e.clientY,
                                                connection: conn,
                                                database: dbName,
                                                schema: schemaName,
                                              });
                                            }}
                                            style={rowSelectionStyle(schNodeKey)}
                                            className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                                          >
                                            {isSchOpen ? (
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
                                            <FolderTree
                                              className="h-3.5 w-3.5 shrink-0"
                                              style={{ color: 'var(--text-muted)' }}
                                            />
                                            <span className="truncate">{schemaName}</span>
                                          </button>

                                          {isSchOpen && (
                                            <div
                                              className="ml-3 border-l pl-1.5"
                                              style={{ borderColor: 'var(--border-hairline)' }}
                                            >
                                              {renderCategorizedObjects(
                                                conn,
                                                dbName,
                                                schemaName,
                                                schNodeKey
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
                                    implicitSchema,
                                    dbNodeKey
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
              );
            })()}

            {/* GROUP 1.5: Linked Servers / Server Tertaut */}
            <LinkedServersTreeSection
              conn={conn}
              connKey={connKey}
              defaultDatabase={defaultDiagnosticDb}
              isConnectedLoaded={isConnectedLoaded}
              isDisconnected={Boolean(disconnectedConnectionIds[conn.id])}
              lowerFilter={lowerFilter}
              filterQuery={trimmedFilter}
              searchOptions={searchOptions}
              expanded={expanded}
              toggleNode={toggleNode}
              setSelectedNodeKey={setSelectedNodeKey}
              rowSelectionStyle={rowSelectionStyle}
              registerVisibleNode={registerVisibleNode}
              setMenu={setMenu}
              attachSqlDragData={attachSqlDragData}
              onOpenSqlInNewTab={(title, sql) => {
                openNewTab({
                  title,
                  connectionId: conn.id,
                  database: (conn.dialect === 'mssql' ? 'master' : defaultDiagnosticDb) || null,
                  sql,
                });
              }}
              onRunLinkedSql={(title, sql) => {
                const existing = tabs.find(
                  (tab) =>
                    (!tab.tabType || tab.tabType === 'query') &&
                    tab.title === title &&
                    tab.connectionId === conn.id
                );
                if (existing) {
                  setActiveTab(existing.id);
                  return;
                }
                openNewTab({
                  title,
                  connectionId: conn.id,
                  database: defaultDiagnosticDb || null,
                  sql,
                });
                void runActiveQuery();
              }}
              onStatusMessage={showStatus}
              t={t}
            />

            {/* GROUP 2: Administer */}
            {(() => {
              registerVisibleNode({
                key: adminGroupKey,
                parentKey: connKey,
                expandable: true,
                expanded: isAdminGroupOpen,
                onToggle: () => toggleNode(adminGroupKey),
              });
              return (
                <div>
                  <button
                    type="button"
                    data-tree-key={adminGroupKey}
                    onClick={() => {
                      setSelectedNodeKey(adminGroupKey);
                      toggleNode(adminGroupKey);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelectedNodeKey(adminGroupKey);
                      setMenu({
                        nodeType: 'adminGroup',
                        x: e.clientX,
                        y: e.clientY,
                        connection: conn,
                        database: defaultDiagnosticDb,
                        groupKey: adminGroupKey,
                      });
                    }}
                    style={rowSelectionStyle(adminGroupKey)}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    {isAdminGroupOpen ? (
                      <ChevronDown className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                    ) : (
                      <ChevronRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                    )}
                    <Wrench className="h-3.5 w-3.5 shrink-0" style={{ color: '#fb923c' }} />
                    <span style={{ color: 'var(--text-secondary)' }}>{t.treeAdministerGroup}</span>
                  </button>

                  {isAdminGroupOpen && (
                    <div
                      className="ml-3 space-y-0.5 border-l pl-1.5 py-0.5"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      {getAdministerItemsForDialect(conn.dialect).map((kind) => {
                        const diagKey = `diag:${conn.id}::${kind}`;
                        registerVisibleNode({
                          key: diagKey,
                          parentKey: adminGroupKey,
                          expandable: false,
                          expanded: false,
                          onActivate: () => openDiagnosticView(conn, defaultDiagnosticDb, kind),
                        });
                        return (
                          <button
                            key={kind}
                            type="button"
                            data-tree-key={diagKey}
                            onClick={() => {
                              setSelectedNodeKey(diagKey);
                              openDiagnosticView(conn, defaultDiagnosticDb, kind);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setSelectedNodeKey(diagKey);
                              setMenu({
                                nodeType: 'diagnosticItem',
                                x: e.clientX,
                                y: e.clientY,
                                connection: conn,
                                database: defaultDiagnosticDb,
                                diagKind: kind,
                              });
                            }}
                            style={{
                              ...rowSelectionStyle(diagKey),
                              color: 'var(--text-secondary)',
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            {renderDiagnosticNodeIcon(kind)}
                            <span className="truncate">
                              {getDiagnosticNodeLabel(conn.dialect, kind, t)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* GROUP 3: System Info */}
            {(() => {
              registerVisibleNode({
                key: sysGroupKey,
                parentKey: connKey,
                expandable: true,
                expanded: isSysGroupOpen,
                onToggle: () => toggleNode(sysGroupKey),
              });
              return (
                <div>
                  <button
                    type="button"
                    data-tree-key={sysGroupKey}
                    onClick={() => {
                      setSelectedNodeKey(sysGroupKey);
                      toggleNode(sysGroupKey);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelectedNodeKey(sysGroupKey);
                      setMenu({
                        nodeType: 'sysGroup',
                        x: e.clientX,
                        y: e.clientY,
                        connection: conn,
                        database: defaultDiagnosticDb,
                        groupKey: sysGroupKey,
                      });
                    }}
                    style={rowSelectionStyle(sysGroupKey)}
                    className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    {isSysGroupOpen ? (
                      <ChevronDown className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                    ) : (
                      <ChevronRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                    )}
                    <Info className="h-3.5 w-3.5 shrink-0" style={{ color: '#fb923c' }} />
                    <span style={{ color: 'var(--text-secondary)' }}>{t.treeSystemInfoGroup}</span>
                  </button>

                  {isSysGroupOpen && (
                    <div
                      className="ml-3 space-y-0.5 border-l pl-1.5 py-0.5"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      {getSystemInfoItemsForDialect(conn.dialect).map((kind) => {
                        const diagKey = `diag:${conn.id}::${kind}`;
                        registerVisibleNode({
                          key: diagKey,
                          parentKey: sysGroupKey,
                          expandable: false,
                          expanded: false,
                          onActivate: () => openDiagnosticView(conn, defaultDiagnosticDb, kind),
                        });
                        return (
                          <button
                            key={kind}
                            type="button"
                            data-tree-key={diagKey}
                            onClick={() => {
                              setSelectedNodeKey(diagKey);
                              openDiagnosticView(conn, defaultDiagnosticDb, kind);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setSelectedNodeKey(diagKey);
                              setMenu({
                                nodeType: 'diagnosticItem',
                                x: e.clientX,
                                y: e.clientY,
                                connection: conn,
                                database: defaultDiagnosticDb,
                                diagKind: kind,
                              });
                            }}
                            style={{
                              ...rowSelectionStyle(diagKey),
                              color: 'var(--text-secondary)',
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            {renderDiagnosticNodeIcon(kind)}
                            <span className="truncate">
                              {getDiagnosticNodeLabel(conn.dialect, kind, t)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}
      </div>
    );
  };

  const handleOpenSearchHit = (hit: CatalogSearchHit): void => {
    openObjectTab({
      connectionId: hit.connectionId,
      database: hit.database,
      schema: hit.schema,
      name: hit.objectName,
      objectKind: hit.objectKind,
      activeSection: hit.columnName
        ? hit.objectKind === 'table'
          ? 'structure'
          : 'columns'
        : undefined,
    });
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
      {/* Row-2 Flush Dual-Mode Segmented Sub-Header (Explorer | Vault | History) aligned with SQL Tab Strip (36px) */}
      <div
        ref={headerBarRef}
        className="flex h-[36px] shrink-0 items-center justify-between gap-1 border-b pl-2 pr-1.5"
        style={{
          backgroundColor: 'var(--bg-tabstrip)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div
          className="flex min-w-0 items-center rounded-lg p-0.5 text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <button
            type="button"
            onClick={() => setSidebarMode('explorer')}
            title={t.explorerNavTab}
            aria-label={t.explorerNavTab}
            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors"
            style={{
              backgroundColor:
                sidebarMode === 'explorer' ? 'var(--bg-elevated)' : 'transparent',
              color:
                sidebarMode === 'explorer'
                  ? 'var(--text-primary)'
                  : 'var(--text-muted)',
            }}
          >
            <Database className="h-3 w-3 shrink-0" style={{ color: 'var(--accent-text)' }} />
            {(!isCompactHeader || (sidebarMode === 'explorer' && !isVeryCompactHeader)) && (
              <span className="truncate">{t.explorerNavTab}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSidebarMode('vault')}
            title={t.queryVaultNavTab}
            aria-label={t.queryVaultNavTab}
            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors"
            style={{
              backgroundColor:
                sidebarMode === 'vault' ? 'var(--bg-elevated)' : 'transparent',
              color:
                sidebarMode === 'vault'
                  ? 'var(--text-primary)'
                  : 'var(--text-muted)',
            }}
          >
            <Sparkles className="h-3 w-3 shrink-0" style={{ color: '#fbbf24' }} />
            {(!isCompactHeader || (sidebarMode === 'vault' && !isVeryCompactHeader)) && (
              <span className="truncate">{t.queryVaultNavTab}</span>
            )}
            {savedQueries.length > 0 && (
              <span
                className="rounded-full px-1 font-mono-tabular text-[9.5px]"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-text)',
                }}
              >
                {savedQueries.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSidebarMode('history')}
            title={`${t.historyNavTab} (Ctrl+Shift+H)`}
            aria-label={t.historyNavTab}
            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors"
            style={{
              backgroundColor:
                sidebarMode === 'history' ? 'var(--bg-elevated)' : 'transparent',
              color:
                sidebarMode === 'history'
                  ? 'var(--text-primary)'
                  : 'var(--text-muted)',
            }}
          >
            <Clock className="h-3 w-3 shrink-0" style={{ color: 'var(--accent-text)' }} />
            {(!isCompactHeader || (sidebarMode === 'history' && !isVeryCompactHeader)) && (
              <span className="truncate">{t.historyNavTab}</span>
            )}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-0.5" style={{ color: 'var(--text-muted)' }}>
          {sidebarMode === 'explorer' && !isCompactHeader && (
            <>
              {activeTab?.connectionId && (
                <button
                  type="button"
                  onClick={() => void handleLocateActiveTab()}
                  aria-label={t.locateActiveTab}
                  title={t.locateActiveTab}
                  className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                </button>
              )}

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
            </>
          )}

          {sidebarMode === 'explorer' && isCompactHeader && (
            <div ref={headerOverflowRef} className="relative">
              <button
                type="button"
                onClick={() => setHeaderOverflowOpen((v) => !v)}
                aria-label={t.moreActions}
                title={t.moreActions}
                aria-expanded={headerOverflowOpen}
                className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                style={{
                  backgroundColor: headerOverflowOpen ? 'var(--bg-hover)' : undefined,
                  color: headerOverflowOpen ? 'var(--text-primary)' : undefined,
                }}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>

              {headerOverflowOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setHeaderOverflowOpen(false)}
                  />
                  <div
                    role="menu"
                    className="dbvolt-pane-enter absolute top-full right-0 z-50 mt-1.5 w-52 rounded-xl p-1.5 text-xs shadow-2xl"
                    style={{
                      backgroundColor: 'var(--bg-popover)',
                      border: '1px solid var(--border-popover)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {activeTab?.connectionId && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setHeaderOverflowOpen(false);
                          void handleLocateActiveTab();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <LocateFixed className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                        <span className="truncate">{t.locateActiveTab}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderOverflowOpen(false);
                        setExpanded({});
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <ChevronsDownUp className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{t.collapseAll}</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderOverflowOpen(false);
                        openConnectionModal(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <FolderPlus className="h-3.5 w-3.5 shrink-0" style={{ color: '#60a5fa' }} />
                      <span className="truncate">{t.newConnection}</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderOverflowOpen(false);
                        handleRefreshAll();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{t.refreshConnections}</span>
                    </button>

                    {isVeryCompactHeader && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setHeaderOverflowOpen(false);
                          setFilterOpen((v) => {
                            if (v) setFilterText('');
                            return !v;
                          });
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <span className="flex items-center gap-2 truncate">
                          <ListFilter className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{t.toggleFilter}</span>
                        </span>
                        {filterOpen && (
                          <span className="text-[11px]" style={{ color: 'var(--accent-text)' }}>
                            ✓
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {sidebarMode === 'explorer' && !isVeryCompactHeader && (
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
                backgroundColor:
                  filterOpen || lowerFilter ? 'var(--accent-soft)' : undefined,
                color:
                  filterOpen || lowerFilter
                    ? 'var(--accent-text)'
                    : 'var(--text-muted)',
              }}
            >
              <ListFilter className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={t.toggleSidebar}
            title={t.toggleSidebar}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <ChevronsLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Mode B: Built-in Query Vault Snippet Cards (kept mounted to preserve search/scroll) */}
      <div
        className={
          sidebarMode === 'vault'
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
            : 'hidden'
        }
      >
        <QueryVaultPane />
      </div>

      {/* Mode C: Query Execution History */}
      <div
        className={
          sidebarMode === 'history'
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
            : 'hidden'
        }
      >
        <QueryHistoryPane />
      </div>

      {/* Mode A: Database Object Explorer Tree (kept mounted to preserve scroll/expanded nodes) */}
      <div
        className={
          sidebarMode === 'explorer'
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
            : 'hidden'
        }
      >
      {filterOpen && (
        <div
          className="space-y-1.5 border-b px-2.5 py-2"
          style={{
            backgroundColor: 'var(--bg-panel)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5"
              style={{ color: hasActiveFilter ? 'var(--accent-text)' : 'var(--text-muted)' }}
            />
            <input
              ref={filterInputRef}
              type="text"
              aria-label={t.filterPlaceholder}
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && filterText) {
                  e.preventDefault();
                  setFilterText('');
                }
              }}
              placeholder={t.filterPlaceholder}
              className="w-full rounded-lg py-1.5 pr-14 pl-7 text-xs focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: `1px solid ${
                  hasActiveFilter ? 'var(--accent)' : 'var(--border-hairline)'
                }`,
                color: 'var(--text-primary)',
              }}
            />

            <div className="absolute right-1.5 flex items-center gap-0.5">
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterText('');
                    filterInputRef.current?.focus();
                  }}
                  aria-label={t.clearSearchBtn}
                  title={`${t.clearSearchBtn} (Esc)`}
                  className="flex h-5 w-5 items-center justify-center rounded transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}

              <button
                type="button"
                aria-pressed={caseSensitive}
                onClick={handleToggleCaseSensitive}
                title={t.searchMatchCaseHint}
                className="flex h-5 items-center justify-center rounded px-1 font-mono-tabular text-[10.5px] font-bold transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: caseSensitive ? 'var(--accent-soft)' : undefined,
                  color: caseSensitive ? 'var(--accent-text)' : 'var(--text-muted)',
                }}
              >
                Aa
              </button>
            </div>
          </div>

          {/* Search Accuracy Mode Toggle: Similar / Letter Content (~) vs Exact (=) */}
          <div className="flex items-center justify-between gap-1.5">
            <div
              className="grid flex-1 grid-cols-2 rounded-lg p-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <button
                type="button"
                aria-pressed={searchMode === 'similar'}
                onClick={() => handleSetSearchMode('similar')}
                title={t.searchModeSimilarHint}
                className="flex items-center justify-center gap-1 rounded-md px-2 py-0.5 transition-colors"
                style={{
                  backgroundColor:
                    searchMode === 'similar' ? 'var(--accent-soft)' : 'transparent',
                  color:
                    searchMode === 'similar'
                      ? 'var(--accent-text)'
                      : 'var(--text-muted)',
                }}
              >
                <span className="font-mono-tabular font-bold">≈</span>
                <span className="truncate">{t.searchModeSimilar}</span>
              </button>

              <button
                type="button"
                aria-pressed={searchMode === 'exact'}
                onClick={() => handleSetSearchMode('exact')}
                title={t.searchModeExactHint}
                className="flex items-center justify-center gap-1 rounded-md px-2 py-0.5 transition-colors"
                style={{
                  backgroundColor:
                    searchMode === 'exact' ? 'var(--accent-soft)' : 'transparent',
                  color:
                    searchMode === 'exact'
                      ? 'var(--accent-text)'
                      : 'var(--text-muted)',
                }}
              >
                <span className="font-mono-tabular font-bold">=</span>
                <span className="truncate">{t.searchModeExact}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Feature 2: Global Catalog Search Panel across Schemas, Objects, & Columns */}
      {hasActiveFilter &&
        (searchMode === 'exact' || lowerFilter.length >= 2) &&
        (catalogHits.length > 0 || unindexedDatabases.length > 0) && (
        <div
          className="max-h-52 shrink-0 overflow-y-auto border-b px-2 py-1.5"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="mb-1 flex items-center justify-between gap-2 px-1">
            <span
              className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--accent-text)' }}
            >
              <Sparkles className="h-3 w-3" />
              <span>
                {t.catalogMatchesTitle} ({catalogHits.length})
              </span>
            </span>

            {unindexedDatabases.length > 0 && (
              <button
                type="button"
                onClick={() => void handleIndexUnloadedDatabases()}
                className="rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--accent-text)' }}
              >
                {t.indexUnloadedDbsBtn} ({unindexedDatabases.length})
              </button>
            )}
          </div>

          <div className="space-y-0.5">
            {catalogHits.map((hit) => {
              const hitConn = connections.find((c) => c.id === hit.connectionId);
              return (
                <div
                  key={hit.key}
                  draggable
                  onDragStart={(e) =>
                    attachSqlDragData(e, {
                      connectionId: hit.connectionId,
                      database: hit.database,
                      sql: hit.dragSql,
                      fullQuerySql:
                        !hit.columnName && (hit.objectKind === 'table' || hit.objectKind === 'view')
                          ? hit.dialect === 'mssql'
                            ? `SELECT TOP (100) * FROM ${qualifyObject(hit.dialect, hit.schema, hit.objectName)};`
                            : `SELECT * FROM ${qualifyObject(hit.dialect, hit.schema, hit.objectName)} LIMIT 100;`
                          : hit.dragSql,
                    })
                  }
                  onClick={() => handleOpenSearchHit(hit)}
                  onContextMenu={(e) => {
                    if (!hitConn) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (hit.columnName) {
                      setMenu({
                        nodeType: 'columnItem',
                        x: e.clientX,
                        y: e.clientY,
                        connection: hitConn,
                        database: hit.database,
                        schema: hit.schema,
                        table: hit.objectName,
                        column: {
                          name: hit.columnName,
                          dataType: hit.columnType || 'varchar',
                        },
                      });
                    } else {
                      setMenu({
                        nodeType: 'object',
                        x: e.clientX,
                        y: e.clientY,
                        connection: hitConn,
                        database: hit.database,
                        schema: hit.schema,
                        object: {
                          schema: hit.schema,
                          name: hit.objectName,
                          kind: hit.objectKind,
                        },
                      });
                    }
                  }}
                  className="flex cursor-pointer items-center justify-between gap-1.5 rounded-md px-1.5 py-1 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
                  title={`${hit.connectionName} / ${hit.database} / ${hit.schema}.${hit.objectName}${
                    hit.columnName ? `.${hit.columnName}` : ''
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    {hit.columnName ? (
                      <Columns3 className="h-3 w-3 shrink-0" style={{ color: '#38bdf8' }} />
                    ) : (
                      renderObjectKindIcon(hit.objectKind)
                    )}
                    <span className="truncate font-mono-tabular">
                      {hit.columnName ? (
                        <>
                          <span style={{ color: 'var(--text-muted)' }}>{hit.objectName}.</span>
                          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {hit.columnName}
                          </span>
                        </>
                      ) : (
                        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                          {dialectUsesSchemas(hit.dialect)
                            ? `${hit.schema}.${hit.objectName}`
                            : hit.objectName}
                        </span>
                      )}
                    </span>
                  </span>

                  <span
                    className="shrink-0 rounded px-1 py-0.2 font-mono-tabular text-[9.5px]"
                    style={{
                      backgroundColor: 'var(--bg-hover)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {hit.columnType || hit.database}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Keyboard-Navigable Explorer Tree */}
      <div
        ref={treeScrollRef}
        role="tree"
        tabIndex={0}
        onKeyDown={handleTreeKeyDown}
        className="flex-1 overflow-y-auto px-2 py-2 focus:outline-none"
      >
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
              className="dbvolt-btn-primary mt-4 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
            >
              {t.addConnectionBtn}
            </button>
          </div>
        ) : (
          <>
            {/* Feature 3: Collapsible Connection Groups */}
            {groupedConnections.groups.map((grp) => {
              const grpKey = `conngroup:${grp.name}`;
              const isGrpOpen = expanded[grpKey] ?? true;

              registerVisibleNode({
                key: grpKey,
                parentKey: null,
                expandable: true,
                expanded: isGrpOpen,
                onToggle: () => setExpanded((prev) => ({ ...prev, [grpKey]: !isGrpOpen })),
              });

              return (
                <div key={grp.name} className="mb-1.5">
                  <button
                    type="button"
                    data-tree-key={grpKey}
                    onClick={() => {
                      setSelectedNodeKey(grpKey);
                      setExpanded((prev) => ({ ...prev, [grpKey]: !isGrpOpen }));
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setSelectedNodeKey(grpKey);
                      setMenu({
                        nodeType: 'connectionGroup',
                        x: e.clientX,
                        y: e.clientY,
                        groupName: grp.name,
                        groupKey: grpKey,
                      });
                    }}
                    style={rowSelectionStyle(grpKey)}
                    className="flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-left text-xs font-semibold transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {isGrpOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      )}
                      <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: '#fbbf24' }} />
                      <span className="truncate" style={{ color: 'var(--text-primary)' }}>
                        {grp.name}
                      </span>
                    </span>
                    <span
                      className="rounded-full px-1.5 py-0.2 font-mono-tabular text-[10px]"
                      style={{
                        backgroundColor: 'var(--bg-hover)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {grp.connections.length}
                    </span>
                  </button>

                  {isGrpOpen && (
                    <div
                      className="ml-2.5 mt-0.5 border-l pl-1.5"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      {grp.connections.map((c) => renderConnectionBranch(c, grpKey))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Ungrouped Top-Level Connections */}
            {groupedConnections.ungrouped.map((c) => renderConnectionBranch(c, null))}
          </>
        )}
      </div>
      </div>

      {/* Audit Fix #4: Non-blocking Bottom Explorer Status, Progress, Warning, & Error Banner */}
      {statusBanner && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between gap-2 border-t px-2.5 py-1.5 text-[11px]"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor:
              statusBanner.kind === 'error'
                ? 'rgba(248, 113, 113, 0.14)'
                : statusBanner.kind === 'warning'
                  ? 'rgba(251, 191, 36, 0.14)'
                  : 'var(--bg-elevated)',
            color:
              statusBanner.kind === 'error'
                ? 'var(--status-err)'
                : statusBanner.kind === 'warning'
                  ? 'var(--status-warn)'
                  : statusBanner.kind === 'success'
                    ? 'var(--status-ok)'
                    : 'var(--text-secondary)',
          }}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {statusBanner.kind === 'progress' && (
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
            )}
            {(statusBanner.kind === 'error' || statusBanner.kind === 'warning') && (
              <AlertTriangle className="h-3 w-3 shrink-0" />
            )}
            <span className="truncate">{statusBanner.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
            aria-label={t.closeWindow}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Rich Multi-Level DBX Context Menu */}
      {menu && (
        <ExplorerContextMenu
          x={menu.x}
          y={menu.y}
          entries={buildExplorerMenuEntries(menu, menuBuilderDeps)}
          fullMenu={fullMenu}
          fullMenuLabel={t.ctxUseFullMenu}
          onToggleFullMenu={handleToggleFullMenu}
          onClose={() => setMenu(null)}
        />
      )}

      {/* Reusable Name Prompt Modal */}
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
                className="dbvolt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
              >
                {promptModal.submitLabel || t.objPreviewAndApply}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SQL Preview Confirmation Modal (with Production Server Warning Banner) */}
      <SqlPreviewModal
        open={pendingPreview !== null}
        statements={pendingPreview?.statements ?? []}
        language={language}
        nonTransactionalWarning={Boolean(pendingPreview?.nonTransactionalWarning)}
        environment={pendingPreview?.connection.environment}
        connectionName={pendingPreview?.connection.name}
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
