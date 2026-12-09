import React, { useEffect, useRef, useState } from 'react';
import {
  Braces,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsLeft,
  Database,
  Eye,
  FileCode2,
  FolderPlus,
  FolderTree,
  KeyRound,
  Link2,
  ListFilter,
  MoreHorizontal,
  RefreshCw,
  Settings2,
  Table2,
} from 'lucide-react';
import type { ConnectionProfile, SchemaObjectSummary, ScriptKind } from '../../../shared/types';
import { getTranslations, type TranslationDictionary } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import {
  dialectUsesSchemas,
  groupSchemaObjectsByCategory,
  type ExplorerCategoryKind,
} from './explorer-tree';

interface ContextMenuState {
  x: number;
  y: number;
  connectionId: string;
  database: string;
  schema: string;
  object: SchemaObjectSummary;
}

const DIALECT_DOT: Record<ConnectionProfile['dialect'], string> = {
  mssql: '#60a5fa',
  postgres: '#818cf8',
  mysql: '#38bdf8',
  sqlite: '#34d399',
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

export function ObjectExplorer(): React.JSX.Element {
  const connections = useWorkspaceStore((s) => s.connections);
  const language = useWorkspaceStore((s) => s.language);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const schemasByDb = useWorkspaceStore((s) => s.schemasByDb);
  const objectsBySchema = useWorkspaceStore((s) => s.objectsBySchema);
  const columnsByTable = useWorkspaceStore((s) => s.columnsByTable);
  const explorerLoading = useWorkspaceStore((s) => s.explorerLoading);
  const explorerErrors = useWorkspaceStore((s) => s.explorerErrors);

  const openConnectionModal = useWorkspaceStore((s) => s.openConnectionModal);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const loadSchemas = useWorkspaceStore((s) => s.loadSchemas);
  const loadObjects = useWorkspaceStore((s) => s.loadObjects);
  const loadColumns = useWorkspaceStore((s) => s.loadColumns);
  const openObjectTab = useWorkspaceStore((s) => s.openObjectTab);
  const runExplorerObjectScript = useWorkspaceStore((s) => s.runExplorerObjectScript);

  const t = getTranslations(language);

  const [filterOpen, setFilterOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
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

  const refreshConnectionTree = (conn: ConnectionProfile): void => {
    void loadDatabases(conn.id, true);
    const dbs = databasesByConn[conn.id] ?? [];
    const usesSchemas = dialectUsesSchemas(conn.dialect);
    for (const dbName of dbs) {
      const dbCacheKey = `${conn.id}::${dbName}`;
      if (!expanded[`dbnode:${dbCacheKey}`]) continue;
      if (usesSchemas) {
        void loadSchemas(conn.id, dbName, true);
        for (const sch of schemasByDb[dbCacheKey] ?? []) {
          const schCacheKey = `${conn.id}::${dbName}::${sch}`;
          if (expanded[`schnode:${schCacheKey}`]) {
            void loadObjects(conn.id, dbName, sch, true);
          }
        }
      } else {
        const defaultSch = conn.dialect === 'sqlite' ? 'main' : dbName;
        void loadObjects(conn.id, dbName, defaultSch, true);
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
      }
    } else {
      const implicitSchema = conn.dialect === 'sqlite' ? 'main' : dbName;
      void loadObjects(conn.id, dbName, implicitSchema);
    }
  };

  const triggerScript = (
    item: ContextMenuState,
    scriptKind: ScriptKind,
    autoExecute = false
  ): void => {
    setMenu(null);
    void runExplorerObjectScript({
      connectionId: item.connectionId,
      database: item.database,
      schema: item.schema,
      name: item.object.name,
      kind: item.object.kind,
      scriptKind,
      autoExecute,
    });
  };

  const lowerFilter = filterText.trim().toLowerCase();

  const renderCategorizedObjects = (
    conn: ConnectionProfile,
    dbName: string,
    schemaName: string
  ): React.JSX.Element => {
    const schCacheKey = `${conn.id}::${dbName}::${schemaName}`;
    const rawObjects = objectsBySchema[schCacheKey] ?? [];
    const objLoading = explorerLoading[`obj:${schCacheKey}`];
    const groups = groupSchemaObjectsByCategory(rawObjects, conn.dialect, filterText);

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
                      const cols = columnsByTable[tblCacheKey] ?? [];
                      const canExpandCols =
                        obj.kind === 'table' || obj.kind === 'view';

                      const openMenuAt = (x: number, y: number): void => {
                        setMenu({
                          x,
                          y,
                          connectionId: conn.id,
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
                              openMenuAt(e.clientX, e.clientY);
                            }}
                            className="group flex items-center justify-between rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (canExpandCols) {
                                  toggleNode(objNodeKey, () =>
                                    void loadColumns(
                                      conn.id,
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
                              {canExpandCols ? (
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

                          {canExpandCols && isObjOpen && (
                            <div
                              className="ml-4 border-l pl-2.5 py-0.5"
                              style={{ borderColor: 'var(--border-hairline)' }}
                            >
                              {cols.map((col) => (
                                <div
                                  key={col.name}
                                  className="flex items-center justify-between gap-1.5 py-0.5 text-[11px] font-mono-tabular"
                                >
                                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                                    {col.isPrimaryKey && (
                                      <KeyRound
                                        className="h-3 w-3 shrink-0"
                                        style={{ color: 'var(--status-warn)' }}
                                        aria-label="Primary Key"
                                      />
                                    )}
                                    {col.foreignKey && (
                                      <Link2
                                        className="h-3 w-3 shrink-0"
                                        style={{ color: 'var(--fk-link)' }}
                                        aria-label="Foreign Key"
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
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })}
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
            const dbs = databasesByConn[conn.id] ?? [];
            const dbLoading = explorerLoading[`db:${conn.id}`];
            const dbErr = explorerErrors[`db:${conn.id}`];
            const usesSchemas = dialectUsesSchemas(conn.dialect);

            return (
              <div key={conn.id} className="mb-1">
                <div className="group flex items-center justify-between rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-hover)]">
                  <button
                    type="button"
                    onClick={() => toggleNode(connKey, () => void loadDatabases(conn.id))}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium"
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
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: conn.color || DIALECT_DOT[conn.dialect] }}
                    />
                    <span className="truncate">{conn.name}</span>
                  </button>
                  <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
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
                    className="ml-3.5 border-l pl-2"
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
                    {dbs.map((dbName) => {
                      const dbCacheKey = `${conn.id}::${dbName}`;
                      const dbNodeKey = `dbnode:${dbCacheKey}`;
                      const isDbOpen = Boolean(expanded[dbNodeKey]);
                      const schemas = schemasByDb[dbCacheKey] ?? [];
                      const schLoading = explorerLoading[`sch:${dbCacheKey}`];
                      const implicitSchema = conn.dialect === 'sqlite' ? 'main' : dbName;

                      return (
                        <div key={dbName} className="mt-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              toggleNode(dbNodeKey, () => void handleExpandDatabase(conn, dbName))
                            }
                            className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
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
                              style={{ color: 'var(--text-secondary)' }}
                            />
                            <span className="truncate">{dbName}</span>
                          </button>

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
                                    const isSchOpen = Boolean(expanded[schNodeKey]);

                                    return (
                                      <div key={schemaName} className="mt-0.5">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            toggleNode(schNodeKey, () =>
                                              void loadObjects(conn.id, dbName, schemaName)
                                            )
                                          }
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
                                            {renderCategorizedObjects(conn, dbName, schemaName)}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </>
                              ) : (
                                renderCategorizedObjects(conn, dbName, implicitSchema)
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
          })
        )}
      </div>

      {menu && (
        <div
          role="menu"
          className="fixed z-50 min-w-52 rounded-xl p-1.5 shadow-2xl"
          style={{
            left: Math.min(menu.x, window.innerWidth - 220),
            top: Math.min(menu.y, window.innerHeight - 230),
            backgroundColor: 'var(--bg-popover)',
            border: '1px solid var(--border-popover)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = menu;
              setMenu(null);
              openObjectTab({
                connectionId: target.connectionId,
                database: target.database,
                schema: target.schema,
                name: target.object.name,
                objectKind: target.object.kind,
              });
            }}
            className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
          >
            {t.openObjectDetails}
          </button>

          {menu.object.kind === 'table' && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = menu;
                setMenu(null);
                openObjectTab({
                  connectionId: target.connectionId,
                  database: target.database,
                  schema: target.schema,
                  name: target.object.name,
                  objectKind: target.object.kind,
                  activeSection: 'structure',
                });
              }}
              className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
            >
              {t.editTableStructureMenu}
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
              className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
            >
              {t.selectTop1000}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => triggerScript(menu, 'CREATE', false)}
            className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
          >
            {t.scriptAsCreate}
          </button>
          {menu.object.kind === 'table' && (
            <button
              type="button"
              role="menuitem"
              onClick={() => triggerScript(menu, 'INSERT', false)}
              className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
            >
              {t.scriptAsInsert}
            </button>
          )}
          {(menu.object.kind === 'table' || menu.object.kind === 'view') && (
            <button
              type="button"
              role="menuitem"
              onClick={() => triggerScript(menu, 'SELECT', false)}
              className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
            >
              {t.scriptAsSelect}
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
