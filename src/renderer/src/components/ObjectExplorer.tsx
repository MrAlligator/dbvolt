import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRightCircle,
  Braces,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsLeft,
  Clock,
  Columns3,
  Copy,
  Database,
  Eye,
  FileCode2,
  FilePlus2,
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
  Plus,
  Puzzle,
  RefreshCw,
  Server,
  Settings2,
  SlidersHorizontal,
  Table2,
  Trash2,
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
  ConnectionProfile,
  DbDialect,
  SchemaObjectSummary,
  ScriptKind,
} from '../../../shared/types';
import { getTranslations, type TranslationDictionary } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import {
  applyObjectMutationsWithFallback,
  fetchSchemaTriggersWithFallback,
  fetchTableIndexesWithFallback,
  type SchemaTriggerInfo,
  type TableIndexInfo,
} from '../utils/object-data-client';
import {
  buildCreateDatabaseStatement,
  buildNewObjectTemplateSql,
  dialectUsesSchemas,
  groupSchemaObjectsByCategory,
  type ExplorerCategoryKind,
} from './explorer-tree';
import { SqlPreviewModal } from './SqlPreviewModal';

type ExplorerContextMenuState =
  | {
      nodeType: 'connection';
      x: number;
      y: number;
      connection: ConnectionProfile;
    }
  | {
      nodeType: 'database';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
    }
  | {
      nodeType: 'schema';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
    }
  | {
      nodeType: 'category';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      category: ExplorerCategoryKind;
    }
  | {
      nodeType: 'object';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      object: SchemaObjectSummary;
    };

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
  const runExplorerObjectScript = useWorkspaceStore((s) => s.runExplorerObjectScript);

  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const activeQueryTab =
    activeTab && (!activeTab.tabType || activeTab.tabType === 'query')
      ? activeTab
      : null;

  const [filterOpen, setFilterOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<ExplorerContextMenuState | null>(null);

  // Lazy metadata caches for DBeaver-level Table Indexes & Schema Triggers
  const [indexesByTable, setIndexesByTable] = useState<Record<string, TableIndexInfo[]>>({});
  const [triggersBySchema, setTriggersBySchema] = useState<
    Record<string, SchemaTriggerInfo[]>
  >({});

  // Create Database mini-dialog + SQL Preview state
  const [createDbConn, setCreateDbConn] = useState<ConnectionProfile | null>(null);
  const [newDbName, setNewDbName] = useState('');
  const [createDbPreviewSql, setCreateDbPreviewSql] = useState<string | null>(null);

  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const prevConnIdsRef = useRef<Set<string>>(new Set(connections.map((c) => c.id)));

  useEffect(() => {
    const prev = prevConnIdsRef.current;
    const newlyAdded = connections.filter((c) => !prev.has(c.id));
    if (newlyAdded.length > 0) {
      setExpanded((curr) => {
        const next = { ...curr };
        for (const c of newlyAdded) {
          next[`conn:${c.id}`] = true;
          next[`dbsgroup:${c.id}`] = true;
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

  const toggleNode = (key: string, onExpand?: () => void): void => {
    const next = !expanded[key];
    setExpanded((prev) => ({ ...prev, [key]: next }));
    if (next && onExpand) {
      onExpand();
    }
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

  const copyText = (text: string): void => {
    setMenu(null);
    void navigator.clipboard.writeText(text).catch(() => undefined);
  };

  const openTemplateTab = (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    kind: ExplorerCategoryKind
  ): void => {
    setMenu(null);
    const sql = buildNewObjectTemplateSql(conn.dialect, schema, kind);
    openNewTab({
      title: `new_${kind}.sql`,
      connectionId: conn.id,
      database,
      sql,
    });
  };

  const triggerScript = (
    item: Extract<ExplorerContextMenuState, { nodeType: 'object' }>,
    scriptKind: ScriptKind,
    autoExecute = false
  ): void => {
    setMenu(null);
    void runExplorerObjectScript({
      connectionId: item.connection.id,
      database: item.database,
      schema: item.schema,
      name: item.object.name,
      kind: item.object.kind,
      scriptKind,
      autoExecute,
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

    // Default Columns subfolder to open when table is expanded!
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
              className="flex items-center justify-between gap-1.5 py-0.5 text-[11px] font-mono-tabular"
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
                  className="flex items-center justify-between gap-1.5 py-0.5 text-[11px] font-mono-tabular"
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
                    className="flex items-center justify-between gap-1.5 py-0.5 text-[11px] font-mono-tabular"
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
                  {group.items.length === 0 ? (
                    <div
                      className="px-2 py-1 text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {lowerFilter ? t.noMatchingObjects : t.emptyCategory}
                    </div>
                  ) : (
                    group.items.map((obj) => {
                      const tblCacheKey = `${conn.id}::${dbName}::${schemaName}::${obj.name}`;
                      const objNodeKey = `objnode:${tblCacheKey}`;
                      const isObjOpen = Boolean(expanded[objNodeKey]);
                      const canExpandMeta =
                        obj.kind === 'table' || obj.kind === 'view';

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

  const menuItemClass =
    'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]';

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
            const dbs = databasesByConn[conn.id] ?? [];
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
              dbs[0] ||
              '';

            return (
              <div key={conn.id} className="mb-1.5">
                {/* Connection Header: Sleek DBX Pill + DBeaver Dialect Badge & host:port Subtitle */}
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

                    {/* Dialect mini-badge with live green connection dot */}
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
                        {dbs.length > 0 && (
                          <span
                            className="rounded-full px-1.5 py-0.2 font-mono-tabular text-[10px]"
                            style={{
                              backgroundColor: 'var(--bg-hover)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {dbs.length}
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
                          {dbs.map((dbName) => {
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

                    {/* GROUP 2: Administer (Session Manager, Lock Manager, Jobs) */}
                    <div>
                      <button
                        type="button"
                        onClick={() => toggleNode(adminGroupKey)}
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

                    {/* GROUP 3: System Info (Server Properties, Encodings, Collations, Extensions) */}
                    <div>
                      <button
                        type="button"
                        onClick={() => toggleNode(sysGroupKey)}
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

      {/* Unified Context Menu Across Connection, Database, Schema, Category, and Object Nodes */}
      {menu && (
        <div
          role="menu"
          className="fixed z-50 min-w-56 rounded-xl p-1.5 shadow-2xl"
          style={{
            left: Math.min(menu.x, window.innerWidth - 240),
            top: Math.min(menu.y, window.innerHeight - 300),
            backgroundColor: 'var(--bg-popover)',
            border: '1px solid var(--border-popover)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {menu.nodeType === 'connection' && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const c = menu.connection;
                  const firstDb =
                    c.database || (databasesByConn[c.id]?.[0] ?? null);
                  setMenu(null);
                  openNewTab({
                    connectionId: c.id,
                    database: firstDb,
                  });
                }}
                className={menuItemClass}
              >
                <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                <span>{t.ctxNewQueryHere}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const c = menu.connection;
                  const db = c.database || databasesByConn[c.id]?.[0] || '';
                  setMenu(null);
                  openDiagnosticView(c, db, 'serverProperties');
                }}
                className={menuItemClass}
              >
                <Server className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />
                <span>{t.treeServerProperties}</span>
              </button>

              {menu.connection.dialect !== 'sqlite' && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const c = menu.connection;
                    setMenu(null);
                    setNewDbName('');
                    setCreateDbConn(c);
                  }}
                  className={menuItemClass}
                >
                  <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />
                  <span>{t.ctxCreateDatabase}</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const c = menu.connection;
                  setMenu(null);
                  setExpanded((prev) => ({
                    ...prev,
                    [`conn:${c.id}`]: true,
                    [`dbsgroup:${c.id}`]: true,
                  }));
                  refreshConnectionTree(c);
                }}
                className={menuItemClass}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t.ctxRefreshNode}</span>
              </button>

              <div
                className="my-1 h-px"
                style={{ backgroundColor: 'var(--border-hairline)' }}
              />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const c = menu.connection;
                  setMenu(null);
                  openConnectionModal(c);
                }}
                className={menuItemClass}
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>{t.editConnectionTitle}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const c = menu.connection;
                  setMenu(null);
                  void duplicateConnection(c.id);
                }}
                className={menuItemClass}
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{t.duplicateBtn}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const c = menu.connection;
                  setMenu(null);
                  if (window.confirm(t.ctxConfirmDeleteConn)) {
                    void deleteConnection(c.id);
                  }
                }}
                className={menuItemClass}
                style={{ color: 'var(--status-err)' }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t.deleteBtn}</span>
              </button>
            </>
          )}

          {menu.nodeType === 'database' && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { connection: c, database: db } = menu;
                  setMenu(null);
                  openDiagnosticView(c, db, 'databaseOverview');
                }}
                className={`${menuItemClass} font-medium`}
              >
                <HardDrive className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />
                <span>{t.treeDatabaseOverview}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { connection: c, database: db } = menu;
                  setMenu(null);
                  openNewTab({
                    title: `${db}.sql`,
                    connectionId: c.id,
                    database: db,
                  });
                }}
                className={menuItemClass}
              >
                <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                <span>{t.ctxNewQueryHere}</span>
              </button>

              {activeQueryTab && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const { connection: c, database: db } = menu;
                    setMenu(null);
                    void updateTabTarget(activeQueryTab.id, c.id, db);
                  }}
                  className={menuItemClass}
                >
                  <ArrowRightCircle className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />
                  <span>{t.ctxUseInActiveTab}</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { connection: c, database: db } = menu;
                  const defaultSch =
                    c.dialect === 'mssql'
                      ? 'dbo'
                      : c.dialect === 'postgres'
                        ? 'public'
                        : c.dialect === 'sqlite'
                          ? 'main'
                          : db;
                  openTemplateTab(c, db, defaultSch, 'table');
                }}
                className={menuItemClass}
              >
                <Table2 className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />
                <span>{t.ctxNewTableSql}</span>
              </button>

              <div
                className="my-1 h-px"
                style={{ backgroundColor: 'var(--border-hairline)' }}
              />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { connection: c, database: db } = menu;
                  setMenu(null);
                  void refreshDatabaseNode(c, db);
                }}
                className={menuItemClass}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t.ctxRefreshNode}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => copyText(menu.database)}
                className={menuItemClass}
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{t.ctxCopyName}</span>
              </button>
            </>
          )}

          {menu.nodeType === 'schema' && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { connection: c, database: db, schema: sch } = menu;
                  setMenu(null);
                  openNewTab({
                    title: `${db}_${sch}.sql`,
                    connectionId: c.id,
                    database: db,
                  });
                }}
                className={`${menuItemClass} font-medium`}
              >
                <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                <span>{t.ctxNewQueryHere}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  openTemplateTab(menu.connection, menu.database, menu.schema, 'table')
                }
                className={menuItemClass}
              >
                <Table2 className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />
                <span>{t.ctxNewTableSql}</span>
              </button>

              <div
                className="my-1 h-px"
                style={{ backgroundColor: 'var(--border-hairline)' }}
              />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { connection: c, database: db, schema: sch } = menu;
                  setMenu(null);
                  void loadObjects(c.id, db, sch, true);
                  void loadSchemaTriggersForTree(c, db, sch, true);
                  void loadSchemaBundle(c.id, db, true);
                }}
                className={menuItemClass}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t.ctxRefreshNode}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => copyText(menu.schema)}
                className={menuItemClass}
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{t.ctxCopyName}</span>
              </button>
            </>
          )}

          {menu.nodeType === 'category' && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  openTemplateTab(
                    menu.connection,
                    menu.database,
                    menu.schema,
                    menu.category
                  )
                }
                className={`${menuItemClass} font-medium`}
              >
                {renderObjectKindIcon(menu.category)}
                <span>{getNewTemplateMenuLabel(menu.category, t)}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const { connection: c, database: db, schema: sch } = menu;
                  setMenu(null);
                  void loadObjects(c.id, db, sch, true);
                  void loadSchemaBundle(c.id, db, true);
                }}
                className={menuItemClass}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t.ctxRefreshNode}</span>
              </button>
            </>
          )}

          {menu.nodeType === 'object' && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = menu;
                  setMenu(null);
                  openObjectTab({
                    connectionId: target.connection.id,
                    database: target.database,
                    schema: target.schema,
                    name: target.object.name,
                    objectKind: target.object.kind,
                  });
                }}
                className={`${menuItemClass} font-medium`}
              >
                {renderObjectKindIcon(menu.object.kind)}
                <span>{t.openObjectDetails}</span>
              </button>

              {menu.object.kind === 'table' && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = menu;
                    setMenu(null);
                    openObjectTab({
                      connectionId: target.connection.id,
                      database: target.database,
                      schema: target.schema,
                      name: target.object.name,
                      objectKind: target.object.kind,
                      activeSection: 'structure',
                    });
                  }}
                  className={menuItemClass}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>{t.editTableStructureMenu}</span>
                </button>
              )}

              <div
                className="my-1 h-px"
                style={{ backgroundColor: 'var(--border-hairline)' }}
              />

              {(menu.object.kind === 'table' || menu.object.kind === 'view') && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => triggerScript(menu, 'SELECT_TOP_1000', true)}
                  className={menuItemClass}
                >
                  <span>{t.selectTop1000}</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => triggerScript(menu, 'CREATE', false)}
                className={menuItemClass}
              >
                <span>{t.scriptAsCreate}</span>
              </button>
              {menu.object.kind === 'table' && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => triggerScript(menu, 'INSERT', false)}
                  className={menuItemClass}
                >
                  <span>{t.scriptAsInsert}</span>
                </button>
              )}
              {(menu.object.kind === 'table' || menu.object.kind === 'view') && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => triggerScript(menu, 'SELECT', false)}
                  className={menuItemClass}
                >
                  <span>{t.scriptAsSelect}</span>
                </button>
              )}

              <div
                className="my-1 h-px"
                style={{ backgroundColor: 'var(--border-hairline)' }}
              />

              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  copyText(
                    qualifyObject(
                      menu.connection.dialect,
                      menu.schema,
                      menu.object.name
                    )
                  )
                }
                className={menuItemClass}
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{t.ctxCopyName}</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Create New Database Prompt -> SQL Preview Modal */}
      {createDbConn && !createDbPreviewSql && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setCreateDbConn(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newDbName.trim()) return;
              setCreateDbPreviewSql(
                buildCreateDatabaseStatement(createDbConn.dialect, newDbName)
              );
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl p-4 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
            }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {t.ctxCreateDatabaseTitle} ({createDbConn.name})
              </h3>
              <button
                type="button"
                onClick={() => setCreateDbConn(null)}
                className="rounded p-1 hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <input
              type="text"
              autoFocus
              value={newDbName}
              onChange={(e) => setNewDbName(e.target.value)}
              placeholder={t.ctxCreateDatabaseNamePlaceholder}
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
                onClick={() => setCreateDbConn(null)}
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
                disabled={!newDbName.trim()}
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

      <SqlPreviewModal
        open={Boolean(createDbConn && createDbPreviewSql)}
        statements={createDbPreviewSql ? [createDbPreviewSql] : []}
        language={language}
        onClose={() => {
          setCreateDbPreviewSql(null);
          setCreateDbConn(null);
        }}
        onOpenInQueryTab={(sqlText) => {
          if (!createDbConn) return;
          openNewTab({
            title: 'create_database.sql',
            connectionId: createDbConn.id,
            database: createDbConn.database || null,
            sql: sqlText,
          });
        }}
        onConfirmExecute={async () => {
          if (!createDbConn || !createDbPreviewSql) return;
          const fallbackDb =
            createDbConn.database ||
            (createDbConn.dialect === 'mssql'
              ? 'master'
              : createDbConn.dialect === 'postgres'
                ? 'postgres'
                : '');
          await applyObjectMutationsWithFallback(
            window.dbvolt,
            createDbConn.dialect,
            {
              connectionId: createDbConn.id,
              database: fallbackDb,
              statements: [createDbPreviewSql],
              transactional: false,
            }
          );
          await loadDatabases(createDbConn.id, true);
        }}
      />
    </aside>
  );
}
