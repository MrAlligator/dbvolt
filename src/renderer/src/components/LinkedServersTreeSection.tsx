import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  Loader2,
  Network,
  Plus,
  Server,
} from 'lucide-react';
import {
  buildLinkedObjectFourPartName,
  buildLinkedObjectSelectSql,
  LINKED_DEFAULT_CATALOG_SENTINEL,
  type LinkedObjectSummary,
  type LinkedServerInfo,
} from '../../../shared/linked-servers';
import { quoteIdent } from '../../../shared/sql-mutations';
import type { ConnectionProfile } from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';
import type { DragMetaPayload } from '../utils/explorer-actions';
import {
  matchExplorerName,
  type ExplorerSearchOptions,
} from '../utils/explorer-search';
import type { KeyboardTreeNodeDescriptor } from '../utils/explorer-tree-model';
import {
  fetchLinkedCatalogs,
  fetchLinkedObjects,
  fetchLinkedServers,
  testLinkedServerReachability,
} from '../utils/linked-servers-client';
import {
  renderObjectKindIcon,
  type ExplorerContextTarget,
} from './explorer-menu-builder';

const LinkedServerModal = lazy(() =>
  import('./LinkedServerModal').then((m) => ({ default: m.LinkedServerModal }))
);

export interface LinkedTreeInteractiveNode extends KeyboardTreeNodeDescriptor {
  onToggle?: () => void;
  onActivate?: () => void;
}

export interface LinkedServersTreeSectionProps {
  conn: ConnectionProfile;
  connKey: string;
  defaultDatabase: string;
  isConnectedLoaded: boolean;
  isDisconnected: boolean;
  lowerFilter: string;
  filterQuery?: string;
  searchOptions?: ExplorerSearchOptions;
  expanded: Record<string, boolean>;
  toggleNode: (key: string, onExpand?: () => void) => void;
  setSelectedNodeKey: (key: string) => void;
  rowSelectionStyle: (key: string) => React.CSSProperties | undefined;
  registerVisibleNode: (node: LinkedTreeInteractiveNode) => void;
  setMenu: (target: ExplorerContextTarget) => void;
  attachSqlDragData: (e: React.DragEvent, payload: DragMetaPayload) => void;
  onOpenSqlInNewTab: (title: string, sql: string) => void;
  onRunLinkedSql: (title: string, sql: string) => void;
  onStatusMessage: (
    banner: { kind: 'progress' | 'success' | 'warning' | 'error'; text: string },
    autoClearMs?: number
  ) => void;
  t: TranslationDictionary;
}

export function LinkedServersTreeSection({
  conn,
  connKey,
  defaultDatabase,
  isConnectedLoaded,
  isDisconnected,
  lowerFilter,
  filterQuery,
  searchOptions,
  expanded,
  toggleNode,
  setSelectedNodeKey,
  rowSelectionStyle,
  registerVisibleNode,
  setMenu,
  attachSqlDragData,
  onOpenSqlInNewTab,
  onRunLinkedSql,
  onStatusMessage,
  t,
}: LinkedServersTreeSectionProps): React.JSX.Element {
  const groupKey = `linkedgroup:${conn.id}`;
  const isGroupOpen = Boolean(expanded[groupKey]);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [servers, setServers] = useState<LinkedServerInfo[] | null>(null);
  const [loadingServers, setLoadingServers] = useState(false);

  const [catalogsByServer, setCatalogsByServer] = useState<Record<string, string[]>>({});
  const [loadingCatalogs, setLoadingCatalogs] = useState<Record<string, boolean>>({});

  const [objectsByCatalog, setObjectsByCatalog] = useState<Record<string, LinkedObjectSummary[]>>(
    {}
  );
  const [loadingObjects, setLoadingObjects] = useState<Record<string, boolean>>({});
  const [errorByKey, setErrorByKey] = useState<Record<string, string>>({});

  const loadServers = useCallback(
    async (force = false) => {
      if (isDisconnected || typeof window === 'undefined' || !window.dbvolt) return;
      if (!force && servers !== null) return;
      setLoadingServers(true);
      setErrorByKey((prev) => ({ ...prev, [groupKey]: '' }));
      try {
        const list = await fetchLinkedServers(
          window.dbvolt,
          conn.id,
          conn.dialect,
          defaultDatabase
        );
        setServers(list);
      } catch (err) {
        if (force) {
          setErrorByKey((prev) => ({
            ...prev,
            [groupKey]: err instanceof Error ? err.message : String(err),
          }));
        } else {
          setServers([]);
        }
      } finally {
        setLoadingServers(false);
      }
    },
    [conn.dialect, conn.id, defaultDatabase, groupKey, isDisconnected, servers]
  );

  // Lazy-load linked servers only when the Linked Servers folder is expanded (avoids transient DB session spikes on cold boot)
  useEffect(() => {
    if (isGroupOpen && isConnectedLoaded && !isDisconnected && servers === null && !loadingServers) {
      void loadServers(false);
    }
  }, [isConnectedLoaded, isDisconnected, isGroupOpen, loadServers, loadingServers, servers]);

  // Clear cached linked servers if user explicitly disconnects
  useEffect(() => {
    if (isDisconnected) {
      setServers(null);
      setCatalogsByServer({});
      setObjectsByCatalog({});
    }
  }, [isDisconnected]);

  const loadServerChildren = async (serverName: string, force = false): Promise<void> => {
    if (isDisconnected || !window.dbvolt) return;

    if (conn.dialect !== 'mssql') {
      // Non-MSSQL dialects list foreign/attached tables directly under the linked server node
      const directKey = `${serverName}::${LINKED_DEFAULT_CATALOG_SENTINEL}`;
      if (!force && objectsByCatalog[directKey]) return;
      setLoadingObjects((prev) => ({ ...prev, [directKey]: true }));
      setErrorByKey((prev) => ({ ...prev, [directKey]: '' }));
      try {
        const objs = await fetchLinkedObjects(
          window.dbvolt,
          conn.id,
          conn.dialect,
          defaultDatabase,
          serverName,
          LINKED_DEFAULT_CATALOG_SENTINEL
        );
        setObjectsByCatalog((prev) => ({ ...prev, [directKey]: objs }));
      } catch (err) {
        setErrorByKey((prev) => ({
          ...prev,
          [directKey]: err instanceof Error ? err.message : String(err),
        }));
      } finally {
        setLoadingObjects((prev) => ({ ...prev, [directKey]: false }));
      }
      return;
    }

    if (!force && catalogsByServer[serverName]) return;
    setLoadingCatalogs((prev) => ({ ...prev, [serverName]: true }));
    setErrorByKey((prev) => ({ ...prev, [serverName]: '' }));
    try {
      const cats = await fetchLinkedCatalogs(
        window.dbvolt,
        conn.id,
        conn.dialect,
        defaultDatabase,
        serverName
      );
      setCatalogsByServer((prev) => ({ ...prev, [serverName]: cats }));
    } catch (err) {
      setErrorByKey((prev) => ({
        ...prev,
        [serverName]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setLoadingCatalogs((prev) => ({ ...prev, [serverName]: false }));
    }
  };

  const loadCatalogObjects = async (
    serverName: string,
    catalog: string,
    force = false
  ): Promise<void> => {
    if (isDisconnected || !window.dbvolt) return;
    const catKey = `${serverName}::${catalog}`;
    if (!force && objectsByCatalog[catKey]) return;
    setLoadingObjects((prev) => ({ ...prev, [catKey]: true }));
    setErrorByKey((prev) => ({ ...prev, [catKey]: '' }));
    try {
      const objs = await fetchLinkedObjects(
        window.dbvolt,
        conn.id,
        conn.dialect,
        defaultDatabase,
        serverName,
        catalog
      );
      setObjectsByCatalog((prev) => ({ ...prev, [catKey]: objs }));
    } catch (err) {
      setErrorByKey((prev) => ({
        ...prev,
        [catKey]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setLoadingObjects((prev) => ({ ...prev, [catKey]: false }));
    }
  };

  const handleTestLinkedServer = async (serverName: string): Promise<void> => {
    if (!window.dbvolt) return;
    onStatusMessage({ kind: 'progress', text: `${t.ctxTestLinkedServer}: ${serverName}...` });
    try {
      await testLinkedServerReachability(window.dbvolt, conn.id, defaultDatabase, serverName);
      onStatusMessage(
        { kind: 'success', text: `${t.ctxTestLinkedServerOk}: ${serverName}` },
        3500
      );
    } catch (err) {
      onStatusMessage(
        {
          kind: 'error',
          text: `${serverName}: ${err instanceof Error ? err.message : String(err)}`,
        },
        6000
      );
    }
  };

  const renderObjectRow = (
    serverName: string,
    catalog: string,
    obj: LinkedObjectSummary,
    parentKey: string
  ): React.JSX.Element => {
    const objKey = `linkedobj:${conn.id}:${serverName}:${catalog}:${obj.schema}.${obj.name}`;
    const fourPart = buildLinkedObjectFourPartName(
      conn.dialect,
      serverName,
      catalog,
      obj.schema,
      obj.name
    );
    const selectSql = buildLinkedObjectSelectSql(
      conn.dialect,
      serverName,
      catalog,
      obj.schema,
      obj.name
    );
    const tabTitle = `${serverName}.${obj.name}.sql`;
    const displayLabel =
      obj.schema && obj.schema.toLowerCase() !== 'dbo' ? `${obj.schema}.${obj.name}` : obj.name;

    registerVisibleNode({
      key: objKey,
      parentKey,
      expandable: false,
      expanded: false,
      onActivate: () => onRunLinkedSql(tabTitle, selectSql),
    });

    return (
      <button
        key={objKey}
        type="button"
        data-tree-key={objKey}
        draggable
        onDragStart={(e) =>
          attachSqlDragData(e, {
            connectionId: conn.id,
            database: defaultDatabase,
            sql: fourPart,
            fullQuerySql: selectSql,
          })
        }
        onClick={() => {
          setSelectedNodeKey(objKey);
          onRunLinkedSql(tabTitle, selectSql);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setSelectedNodeKey(objKey);
          setMenu({
            nodeType: 'linkedObject',
            x: e.clientX,
            y: e.clientY,
            connection: conn,
            database: defaultDatabase,
            serverName,
            catalog,
            schema: obj.schema,
            objectName: obj.name,
            objectKind: obj.kind,
            onRunSql: onRunLinkedSql,
          });
        }}
        style={rowSelectionStyle(objKey)}
        title={fourPart}
        className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
      >
        {renderObjectKindIcon(obj.kind)}
        <span className="truncate font-mono-tabular" style={{ color: 'var(--text-primary)' }}>
          {displayLabel}
        </span>
      </button>
    );
  };

  registerVisibleNode({
    key: groupKey,
    parentKey: connKey,
    expandable: true,
    expanded: isGroupOpen,
    onToggle: () => toggleNode(groupKey, () => void loadServers(false)),
  });

  const serverList = servers ?? [];

  return (
    <div>
      <div
        data-tree-key={groupKey}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setSelectedNodeKey(groupKey);
          setMenu({
            nodeType: 'linkedServersGroup',
            x: e.clientX,
            y: e.clientY,
            connection: conn,
            database: defaultDatabase,
            groupKey,
            onOpenCreateModal: () => setCreateModalOpen(true),
            onRefresh: () => void loadServers(true),
          });
        }}
        style={rowSelectionStyle(groupKey)}
        className="group/linked flex w-full items-center justify-between gap-1 rounded-lg px-2 py-1 transition-colors hover:bg-[var(--bg-hover)]"
      >
        <button
          type="button"
          onClick={() => {
            setSelectedNodeKey(groupKey);
            toggleNode(groupKey, () => void loadServers(false));
          }}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-medium"
        >
          {isGroupOpen ? (
            <ChevronDown className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
          ) : (
            <ChevronRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
          )}
          <Network className="h-3.5 w-3.5 shrink-0" style={{ color: '#3b82f6' }} />
          <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
            {t.treeLinkedServersGroup}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {!isDisconnected && (
            <button
              type="button"
              title={t.ctxAddLinkedServerModal}
              aria-label={t.ctxAddLinkedServerModal}
              onClick={(e) => {
                e.stopPropagation();
                setCreateModalOpen(true);
              }}
              className="rounded p-0.5 opacity-0 transition-opacity group-hover/linked:opacity-100 hover:bg-[var(--bg-active)] focus:opacity-100"
              style={{ color: 'var(--text-muted)' }}
            >
              <Plus className="h-3 w-3" />
            </button>
          )}

          {loadingServers ? (
            <Loader2
              className="h-3 w-3 shrink-0 animate-spin"
              style={{ color: 'var(--text-muted)' }}
            />
          ) : serverList.length > 0 ? (
            <span
              className="rounded-full px-1.5 font-mono-tabular text-[10px]"
              style={{
                backgroundColor: 'var(--bg-hover)',
                color: 'var(--text-muted)',
              }}
            >
              {serverList.length}
            </span>
          ) : null}
        </div>
      </div>

      {isGroupOpen && (
        <div
          className="ml-3 space-y-0.5 border-l pl-1.5 py-0.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          {errorByKey[groupKey] && (
            <p className="px-2 py-1 text-[11px]" style={{ color: 'var(--status-err)' }}>
              {errorByKey[groupKey]}
            </p>
          )}

          {!loadingServers && serverList.length === 0 && !errorByKey[groupKey] && (
            <p className="px-2 py-1 text-[11px] italic" style={{ color: 'var(--text-muted)' }}>
              {t.treeNoLinkedServers}
            </p>
          )}

          {serverList.map((srv) => {
            const srvKey = `linkedsrv:${conn.id}:${srv.name}`;
            const isSrvOpen = Boolean(expanded[srvKey]);
            const srvQuoted = quoteIdent(conn.dialect, srv.name);
            const srvDetail = [srv.product, srv.dataSource || srv.provider]
              .filter(Boolean)
              .join(' · ');

            registerVisibleNode({
              key: srvKey,
              parentKey: groupKey,
              expandable: true,
              expanded: isSrvOpen,
              onToggle: () => toggleNode(srvKey, () => void loadServerChildren(srv.name, false)),
            });

            return (
              <div key={srv.name}>
                <button
                  type="button"
                  data-tree-key={srvKey}
                  draggable
                  onDragStart={(e) =>
                    attachSqlDragData(e, {
                      connectionId: conn.id,
                      database: defaultDatabase,
                      sql: srvQuoted,
                      fullQuerySql:
                        conn.dialect === 'mssql'
                          ? `SELECT * FROM OPENQUERY(${srvQuoted}, 'SELECT 1');`
                          : srvQuoted,
                    })
                  }
                  onClick={() => {
                    setSelectedNodeKey(srvKey);
                    toggleNode(srvKey, () => void loadServerChildren(srv.name, false));
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedNodeKey(srvKey);
                    setMenu({
                      nodeType: 'linkedServer',
                      x: e.clientX,
                      y: e.clientY,
                      connection: conn,
                      database: defaultDatabase,
                      serverName: srv.name,
                      nodeKey: srvKey,
                      onTestServer:
                        conn.dialect === 'mssql'
                          ? () => void handleTestLinkedServer(srv.name)
                          : undefined,
                      onRefresh: () => void loadServerChildren(srv.name, true),
                      onAfterDrop: () => {
                        setCatalogsByServer((prev) => {
                          const next = { ...prev };
                          delete next[srv.name];
                          return next;
                        });
                        void loadServers(true);
                      },
                    });
                  }}
                  style={rowSelectionStyle(srvKey)}
                  title={srvDetail ? `${srv.name} (${srvDetail})` : srv.name}
                  className="flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {isSrvOpen ? (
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
                    <Server className="h-3.5 w-3.5 shrink-0" style={{ color: '#3b82f6' }} />
                    <span
                      className="truncate font-medium"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {srv.name}
                    </span>
                  </span>

                  {(loadingCatalogs[srv.name] ||
                    loadingObjects[`${srv.name}::${LINKED_DEFAULT_CATALOG_SENTINEL}`]) && (
                    <Loader2
                      className="h-3 w-3 shrink-0 animate-spin"
                      style={{ color: 'var(--text-muted)' }}
                    />
                  )}
                </button>

                {isSrvOpen && (
                  <div
                    className="ml-3 space-y-0.5 border-l pl-1.5 py-0.5"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    {conn.dialect === 'mssql' ? (
                      <>
                        {errorByKey[srv.name] && (
                          <p className="px-2 py-1 text-[11px]" style={{ color: 'var(--status-err)' }}>
                            {errorByKey[srv.name]}
                          </p>
                        )}
                        {(catalogsByServer[srv.name] ?? []).map((cat) => {
                          const catNodeKey = `linkedcat:${conn.id}:${srv.name}:${cat}`;
                          const catMapKey = `${srv.name}::${cat}`;
                          const isCatOpen = Boolean(expanded[catNodeKey]);
                          const catLabel =
                            cat === LINKED_DEFAULT_CATALOG_SENTINEL
                              ? t.treeDefaultCatalogLabel
                              : cat;
                          const rawObjs = objectsByCatalog[catMapKey] ?? [];
                          const activeQuery = (filterQuery ?? lowerFilter).trim();
                          const filteredObjs = activeQuery
                            ? rawObjs.filter(
                                (o) =>
                                  matchExplorerName(o.name, activeQuery, searchOptions).matched ||
                                  (searchOptions?.mode !== 'exact' &&
                                    matchExplorerName(o.schema, activeQuery, searchOptions).matched)
                              )
                            : rawObjs;

                          registerVisibleNode({
                            key: catNodeKey,
                            parentKey: srvKey,
                            expandable: true,
                            expanded: isCatOpen,
                            onToggle: () =>
                              toggleNode(
                                catNodeKey,
                                () => void loadCatalogObjects(srv.name, cat, false)
                              ),
                          });

                          return (
                            <div key={cat}>
                              <button
                                type="button"
                                data-tree-key={catNodeKey}
                                onClick={() => {
                                  setSelectedNodeKey(catNodeKey);
                                  toggleNode(
                                    catNodeKey,
                                    () => void loadCatalogObjects(srv.name, cat, false)
                                  );
                                }}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setSelectedNodeKey(catNodeKey);
                                  setMenu({
                                    nodeType: 'linkedCatalog',
                                    x: e.clientX,
                                    y: e.clientY,
                                    connection: conn,
                                    database: defaultDatabase,
                                    serverName: srv.name,
                                    catalog: cat,
                                    nodeKey: catNodeKey,
                                    onRefresh: () => void loadCatalogObjects(srv.name, cat, true),
                                  });
                                }}
                                style={rowSelectionStyle(catNodeKey)}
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
                                  <Database
                                    className="h-3.5 w-3.5 shrink-0"
                                    style={{ color: '#60a5fa' }}
                                  />
                                  <span
                                    className="truncate"
                                    style={{ color: 'var(--text-secondary)' }}
                                  >
                                    {catLabel}
                                  </span>
                                </span>

                                {loadingObjects[catMapKey] ? (
                                  <Loader2
                                    className="h-3 w-3 shrink-0 animate-spin"
                                    style={{ color: 'var(--text-muted)' }}
                                  />
                                ) : objectsByCatalog[catMapKey] ? (
                                  <span
                                    className="font-mono-tabular text-[10px]"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    {filteredObjs.length}
                                  </span>
                                ) : null}
                              </button>

                              {isCatOpen && (
                                <div
                                  className="ml-3 space-y-0.5 border-l pl-1.5 py-0.5"
                                  style={{ borderColor: 'var(--border-hairline)' }}
                                >
                                  {errorByKey[catMapKey] && (
                                    <p
                                      className="px-2 py-1 text-[11px]"
                                      style={{ color: 'var(--status-err)' }}
                                    >
                                      {errorByKey[catMapKey]}
                                    </p>
                                  )}
                                  {!loadingObjects[catMapKey] &&
                                    objectsByCatalog[catMapKey] &&
                                    filteredObjs.length === 0 &&
                                    !errorByKey[catMapKey] && (
                                      <p
                                        className="px-2 py-1 text-[11px] italic"
                                        style={{ color: 'var(--text-muted)' }}
                                      >
                                        {t.emptyCategory}
                                      </p>
                                    )}
                                  {filteredObjs.map((obj) =>
                                    renderObjectRow(srv.name, cat, obj, catNodeKey)
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </>
                    ) : (
                      (() => {
                        const directKey = `${srv.name}::${LINKED_DEFAULT_CATALOG_SENTINEL}`;
                        const rawObjs = objectsByCatalog[directKey] ?? [];
                        const activeQuery = (filterQuery ?? lowerFilter).trim();
                        const filteredObjs = activeQuery
                          ? rawObjs.filter(
                              (o) =>
                                matchExplorerName(o.name, activeQuery, searchOptions).matched ||
                                (searchOptions?.mode !== 'exact' &&
                                  matchExplorerName(o.schema, activeQuery, searchOptions).matched)
                            )
                          : rawObjs;

                        return (
                          <>
                            {errorByKey[directKey] && (
                              <p
                                className="px-2 py-1 text-[11px]"
                                style={{ color: 'var(--status-err)' }}
                              >
                                {errorByKey[directKey]}
                              </p>
                            )}
                            {!loadingObjects[directKey] &&
                              objectsByCatalog[directKey] &&
                              filteredObjs.length === 0 &&
                              !errorByKey[directKey] && (
                                <p
                                  className="px-2 py-1 text-[11px] italic"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {t.emptyCategory}
                                </p>
                              )}
                            {filteredObjs.map((obj) =>
                              renderObjectRow(
                                srv.name,
                                LINKED_DEFAULT_CATALOG_SENTINEL,
                                obj,
                                srvKey
                              )
                            )}
                          </>
                        );
                      })()
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {createModalOpen && (
        <Suspense fallback={null}>
          <LinkedServerModal
            open={createModalOpen}
            conn={conn}
            defaultDatabase={defaultDatabase}
            t={t}
            onClose={() => setCreateModalOpen(false)}
            onOpenInQueryTab={onOpenSqlInNewTab}
            onCreated={(createdName, testWarning) => {
              if (!isGroupOpen) {
                toggleNode(groupKey);
              }
              void loadServers(true);
              if (testWarning) {
                onStatusMessage(
                  {
                    kind: 'warning',
                    text: `${t.linkedCreatedTestWarnToast} (${createdName}): ${testWarning}`,
                  },
                  6000
                );
              } else {
                onStatusMessage(
                  {
                    kind: 'success',
                    text: `${t.linkedCreatedToast}: ${createdName}`,
                  },
                  3800
                );
              }
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
