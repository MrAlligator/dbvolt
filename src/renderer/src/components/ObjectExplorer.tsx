import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  FolderTree,
  KeyRound,
  Link2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Settings2,
  Table2,
} from 'lucide-react';
import type { ConnectionProfile, SchemaObjectSummary, ScriptKind } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';

interface ContextMenuState {
  x: number;
  y: number;
  connectionId: string;
  database: string;
  schema: string;
  object: SchemaObjectSummary;
}

const DIALECT_TAG: Record<ConnectionProfile['dialect'], string> = {
  mssql: 'MSSQL',
  postgres: 'PG',
  mysql: 'MYSQL',
  sqlite: 'SQLITE',
};

export function ObjectExplorer(): React.JSX.Element {
  const connections = useWorkspaceStore((s) => s.connections);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const schemasByDb = useWorkspaceStore((s) => s.schemasByDb);
  const objectsBySchema = useWorkspaceStore((s) => s.objectsBySchema);
  const columnsByTable = useWorkspaceStore((s) => s.columnsByTable);
  const explorerLoading = useWorkspaceStore((s) => s.explorerLoading);
  const explorerErrors = useWorkspaceStore((s) => s.explorerErrors);

  const openConnectionModal = useWorkspaceStore((s) => s.openConnectionModal);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const loadSchemas = useWorkspaceStore((s) => s.loadSchemas);
  const loadObjects = useWorkspaceStore((s) => s.loadObjects);
  const loadColumns = useWorkspaceStore((s) => s.loadColumns);
  const runExplorerObjectScript = useWorkspaceStore((s) => s.runExplorerObjectScript);

  const [filterText, setFilterText] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<ContextMenuState | null>(null);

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

  const toggleNode = (key: string, onExpand?: () => void): void => {
    const next = !expanded[key];
    setExpanded((prev) => ({ ...prev, [key]: next }));
    if (next && onExpand) {
      onExpand();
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

  return (
    <aside
      className="flex h-full flex-col border-r select-none"
      style={{
        backgroundColor: 'var(--bg-panel)',
        borderColor: 'var(--border-subtle)',
      }}
      aria-label="Database Object Explorer"
    >
      <div
        className="flex items-center justify-between border-b px-3 py-2"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <span className="text-xs font-semibold tracking-wide uppercase" style={{ color: 'var(--text-secondary)' }}>
          Explorer
        </span>
        <button
          type="button"
          onClick={() => openConnectionModal(null)}
          className="flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-fg)',
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Connection
        </button>
      </div>

      <div className="border-b p-2" style={{ borderColor: 'var(--border-subtle)' }}>
        <input
          type="search"
          aria-label="Filter database objects"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter tables, views, procedures..."
          className="w-full rounded border px-2 py-1 text-xs"
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: 'var(--border-subtle)',
          }}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-1.5">
        {connections.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <Database className="mx-auto mb-2 h-7 w-7" style={{ color: 'var(--text-muted)' }} />
            <p className="text-xs font-medium">No connections configured</p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Add SQL Server, PostgreSQL, MySQL, or SQLite to browse schemas and run queries.
            </p>
            <button
              type="button"
              onClick={() => openConnectionModal(null)}
              className="mt-3 rounded border px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
              }}
            >
              Add Connection
            </button>
          </div>
        ) : (
          connections.map((conn) => {
            const connKey = `conn:${conn.id}`;
            const isConnOpen = Boolean(expanded[connKey]);
            const dbs = databasesByConn[conn.id] ?? [];
            const dbLoading = explorerLoading[`db:${conn.id}`];
            const dbErr = explorerErrors[`db:${conn.id}`];

            return (
              <div key={conn.id} className="mb-1">
                <div className="group flex items-center justify-between rounded px-1.5 py-1 hover:bg-[var(--bg-hover)]">
                  <button
                    type="button"
                    onClick={() => toggleNode(connKey, () => void loadDatabases(conn.id))}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-medium"
                  >
                    {isConnOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span
                      className="rounded px-1 py-0.5 text-[10px] font-bold font-mono-tabular"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--accent)',
                      }}
                    >
                      {DIALECT_TAG[conn.dialect]}
                    </span>
                    <span className="truncate">{conn.name}</span>
                  </button>
                  <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                    <button
                      type="button"
                      aria-label={`Refresh ${conn.name}`}
                      onClick={() => void loadDatabases(conn.id, true)}
                      className="rounded p-1 hover:bg-[var(--bg-active)]"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit ${conn.name}`}
                      onClick={() => openConnectionModal(conn)}
                      className="rounded p-1 hover:bg-[var(--bg-active)]"
                    >
                      <Settings2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {isConnOpen && (
                  <div className="ml-3 border-l pl-2" style={{ borderColor: 'var(--border-subtle)' }}>
                    {dbLoading && (
                      <div className="py-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                        Connecting...
                      </div>
                    )}
                    {dbErr && (
                      <div className="py-1 text-xs" style={{ color: 'var(--status-err)' }}>
                        {dbErr}
                      </div>
                    )}
                    {dbs.map((dbName) => {
                      const dbCacheKey = `${conn.id}::${dbName}`;
                      const dbNodeKey = `dbnode:${dbCacheKey}`;
                      const isDbOpen = Boolean(expanded[dbNodeKey]);
                      const schemas = schemasByDb[dbCacheKey] ?? [];
                      const schLoading = explorerLoading[`sch:${dbCacheKey}`];

                      return (
                        <div key={dbName} className="mt-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              toggleNode(dbNodeKey, () => void loadSchemas(conn.id, dbName))
                            }
                            className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs hover:bg-[var(--bg-hover)]"
                          >
                            {isDbOpen ? (
                              <ChevronDown className="h-3 w-3 shrink-0" />
                            ) : (
                              <ChevronRight className="h-3 w-3 shrink-0" />
                            )}
                            <Database className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                            <span className="truncate">{dbName}</span>
                          </button>

                          {isDbOpen && (
                            <div className="ml-3 border-l pl-2" style={{ borderColor: 'var(--border-subtle)' }}>
                              {schLoading && (
                                <div className="py-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                                  Loading schemas...
                                </div>
                              )}
                              {schemas.map((schemaName) => {
                                const schCacheKey = `${conn.id}::${dbName}::${schemaName}`;
                                const schNodeKey = `schnode:${schCacheKey}`;
                                const isSchOpen = Boolean(expanded[schNodeKey]);
                                const objects = (objectsBySchema[schCacheKey] ?? []).filter(
                                  (obj) =>
                                    !lowerFilter || obj.name.toLowerCase().includes(lowerFilter)
                                );
                                const objLoading = explorerLoading[`obj:${schCacheKey}`];

                                return (
                                  <div key={schemaName} className="mt-0.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        toggleNode(
                                          schNodeKey,
                                          () => void loadObjects(conn.id, dbName, schemaName)
                                        )
                                      }
                                      className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs hover:bg-[var(--bg-hover)]"
                                    >
                                      {isSchOpen ? (
                                        <ChevronDown className="h-3 w-3 shrink-0" />
                                      ) : (
                                        <ChevronRight className="h-3 w-3 shrink-0" />
                                      )}
                                      <FolderTree className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                                      <span className="truncate">{schemaName}</span>
                                    </button>

                                    {isSchOpen && (
                                      <div className="ml-3 border-l pl-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
                                        {objLoading && (
                                          <div className="py-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                                            Loading objects...
                                          </div>
                                        )}
                                        {!objLoading && objects.length === 0 && (
                                          <div className="py-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                                            No matching objects
                                          </div>
                                        )}
                                        {objects.map((obj) => {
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
                                                className="group flex items-center justify-between rounded px-1 py-0.5 hover:bg-[var(--bg-hover)]"
                                              >
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    if (canExpandCols) {
                                                      toggleNode(
                                                        objNodeKey,
                                                        () =>
                                                          void loadColumns(
                                                            conn.id,
                                                            dbName,
                                                            schemaName,
                                                            obj.name
                                                          )
                                                      );
                                                    } else {
                                                      void runExplorerObjectScript({
                                                        connectionId: conn.id,
                                                        database: dbName,
                                                        schema: schemaName,
                                                        name: obj.name,
                                                        kind: obj.kind,
                                                        scriptKind: 'CREATE',
                                                      });
                                                    }
                                                  }}
                                                  onDoubleClick={() => {
                                                    if (canExpandCols) {
                                                      void runExplorerObjectScript({
                                                        connectionId: conn.id,
                                                        database: dbName,
                                                        schema: schemaName,
                                                        name: obj.name,
                                                        kind: obj.kind,
                                                        scriptKind: 'SELECT_TOP_1000',
                                                        autoExecute: true,
                                                      });
                                                    }
                                                  }}
                                                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs"
                                                >
                                                  {canExpandCols ? (
                                                    isObjOpen ? (
                                                      <ChevronDown className="h-3 w-3 shrink-0" />
                                                    ) : (
                                                      <ChevronRight className="h-3 w-3 shrink-0" />
                                                    )
                                                  ) : (
                                                    <span className="w-3 shrink-0" />
                                                  )}
                                                  <Table2
                                                    className="h-3.5 w-3.5 shrink-0"
                                                    style={{
                                                      color:
                                                        obj.kind === 'table'
                                                          ? 'var(--accent)'
                                                          : 'var(--fk-link)',
                                                    }}
                                                  />
                                                  <span className="truncate">{obj.name}</span>
                                                  {obj.kind !== 'table' && (
                                                    <span
                                                      className="text-[10px] uppercase"
                                                      style={{ color: 'var(--text-muted)' }}
                                                    >
                                                      {obj.kind.slice(0, 4)}
                                                    </span>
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
                                                  className="rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--bg-active)]"
                                                >
                                                  <MoreHorizontal className="h-3.5 w-3.5" />
                                                </button>
                                              </div>

                                              {canExpandCols && isObjOpen && (
                                                <div
                                                  className="ml-4 border-l pl-2 py-0.5"
                                                  style={{ borderColor: 'var(--border-subtle)' }}
                                                >
                                                  {cols.map((col) => (
                                                    <div
                                                      key={col.name}
                                                      className="flex items-center justify-between gap-1 py-0.5 text-[11px] font-mono-tabular"
                                                    >
                                                      <span className="flex min-w-0 items-center gap-1 truncate">
                                                        {col.isPrimaryKey && (
                                                          <KeyRound
                                                            className="h-3 w-3 shrink-0"
                                                            style={{ color: 'var(--accent)' }}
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
                                        })}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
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
          className="fixed z-50 min-w-48 rounded border py-1 shadow-lg"
          style={{
            left: Math.min(menu.x, window.innerWidth - 210),
            top: Math.min(menu.y, window.innerHeight - 160),
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {(menu.object.kind === 'table' || menu.object.kind === 'view') && (
            <button
              type="button"
              role="menuitem"
              onClick={() => triggerScript(menu, 'SELECT_TOP_1000', true)}
              className="block w-full px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
            >
              Select Top 1000 Rows
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => triggerScript(menu, 'CREATE', false)}
            className="block w-full px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
          >
            Script as CREATE
          </button>
          {menu.object.kind === 'table' && (
            <button
              type="button"
              role="menuitem"
              onClick={() => triggerScript(menu, 'INSERT', false)}
              className="block w-full px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
            >
              Script as INSERT
            </button>
          )}
          {(menu.object.kind === 'table' || menu.object.kind === 'view') && (
            <button
              type="button"
              role="menuitem"
              onClick={() => triggerScript(menu, 'SELECT', false)}
              className="block w-full px-3 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
            >
              Script as SELECT
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
