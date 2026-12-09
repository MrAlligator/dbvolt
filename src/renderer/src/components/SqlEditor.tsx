import React, { useEffect, useRef } from 'react';
import { autocompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { MSSQL, MySQL, PostgreSQL, SQLite, sql } from '@codemirror/lang-sql';
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { Database, Play, RefreshCw, Server, Square } from 'lucide-react';
import type { DatabaseSchemaBundle, DbDialect, RowLimitOption } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import {
  createSmartSqlCompletionSource,
  type SmartSqlCompletionConfig,
} from '../sql/sql-completion';
import { getWorkspaceStore, useWorkspaceStore } from '../store/workspace-store';
import { DBVOLT_DRAG_SQL_MIME } from '../utils/explorer-actions';
import { CustomSelect, type SelectOption } from './CustomSelect';

const DIALECT_DOT: Record<DbDialect, string> = {
  mssql: '#60a5fa',
  postgres: '#818cf8',
  mysql: '#38bdf8',
  sqlite: '#34d399',
};

function mapCmDialect(dialect: DbDialect | undefined) {
  switch (dialect) {
    case 'mssql':
      return MSSQL;
    case 'postgres':
      return PostgreSQL;
    case 'mysql':
      return MySQL;
    case 'sqlite':
      return SQLite;
    default:
      return MSSQL;
  }
}

export function SqlEditor(): React.JSX.Element {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const connections = useWorkspaceStore((s) => s.connections);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const schemaBundles = useWorkspaceStore((s) => s.schemaBundles);
  const schemaBundleLoading = useWorkspaceStore((s) => s.schemaBundleLoading);
  const disconnectedConnectionIds = useWorkspaceStore((s) => s.disconnectedConnectionIds);
  const theme = useWorkspaceStore((s) => s.theme);
  const language = useWorkspaceStore((s) => s.language);

  const updateTabTarget = useWorkspaceStore((s) => s.updateTabTarget);
  const updateTabRowLimit = useWorkspaceStore((s) => s.updateTabRowLimit);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const runActiveQuery = useWorkspaceStore((s) => s.runActiveQuery);
  const cancelActiveQuery = useWorkspaceStore((s) => s.cancelActiveQuery);

  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const activeConn = connections.find((c) => c.id === activeTab?.connectionId) ?? null;
  const isDarkTheme = theme !== 'daylight';

  const effectiveDb =
    activeConn?.dialect === 'sqlite'
      ? 'main'
      : activeTab?.database || activeConn?.database || '';
  const bundleKey =
    activeConn && effectiveDb ? `${activeConn.id}::${effectiveDb}` : '';
  const activeBundle = bundleKey ? schemaBundles[bundleKey] ?? null : null;
  const isIndexingSchema = bundleKey ? Boolean(schemaBundleLoading[bundleKey]) : false;

  const isActiveConnDisconnected = Boolean(
    activeConn && disconnectedConnectionIds[activeConn.id]
  );

  useEffect(() => {
    if (activeConn && !isActiveConnDisconnected && !databasesByConn[activeConn.id]) {
      void loadDatabases(activeConn.id);
    }
  }, [activeConn, isActiveConnDisconnected, databasesByConn, loadDatabases]);

  // Automatically introspect tables & columns as soon as a connection/database is chosen!
  useEffect(() => {
    if (activeConn && !isActiveConnDisconnected && effectiveDb) {
      void loadSchemaBundle(activeConn.id, effectiveDb);
    }
  }, [activeConn, isActiveConnDisconnected, effectiveDb, loadSchemaBundle]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const sqlLangCompartment = useRef(new Compartment());
  const themeCompartment = useRef(new Compartment());
  const activeTabIdRef = useRef<string | null>(activeTab?.id ?? null);
  activeTabIdRef.current = activeTab?.id ?? null;

  useEffect(() => {
    if (!containerRef.current || !activeTab) return;

    if (viewRef.current) {
      viewRef.current.destroy();
      viewRef.current = null;
    }

    getWorkspaceStore().getState().updateTabSelection(activeTab.id, null);

    const startState = EditorState.create({
      doc: activeTab.sql,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        autocompletion({
          override: [
            createSmartSqlCompletionSource((): SmartSqlCompletionConfig => {
              const state = getWorkspaceStore().getState();
              const tabId = activeTabIdRef.current;
              const tab = state.tabs.find((item) => item.id === tabId) ?? null;
              const conn =
                state.connections.find((item) => item.id === tab?.connectionId) ?? null;

              if (!conn) {
                return { activeBundle: null };
              }

              const currentDb =
                conn.dialect === 'sqlite'
                  ? 'main'
                  : tab?.database || conn.database || '';
              const currentKey = currentDb ? `${conn.id}::${currentDb}` : '';
              const connPrefix = `${conn.id}::`;
              const bundlesByDb: Record<string, DatabaseSchemaBundle> = {};

              for (const [key, b] of Object.entries(state.schemaBundles)) {
                if (key.startsWith(connPrefix) && b) {
                  const dbKey = key.slice(connPrefix.length);
                  bundlesByDb[dbKey] = b;
                }
              }

              return {
                activeBundle: currentKey ? state.schemaBundles[currentKey] ?? null : null,
                dialect: conn.dialect,
                availableDatabases: state.databasesByConn[conn.id] ?? [],
                bundlesByDb,
                ensureDatabases:
                  conn.dialect === 'sqlite' || state.disconnectedConnectionIds[conn.id]
                    ? undefined
                    : () => getWorkspaceStore().getState().loadDatabases(conn.id),
                ensureDatabaseBundle: state.disconnectedConnectionIds[conn.id]
                  ? undefined
                  : (targetDb: string) =>
                      getWorkspaceStore().getState().loadSchemaBundle(conn.id, targetDb),
              };
            }),
          ],
          activateOnTyping: true,
          icons: true,
          maxRenderedOptions: 45,
        }),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        sqlLangCompartment.current.of(
          sql({
            dialect: mapCmDialect(activeConn?.dialect),
          })
        ),
        themeCompartment.current.of(isDarkTheme ? oneDark : []),
        keymap.of([
          {
            key: 'F5',
            run: () => {
              void getWorkspaceStore().getState().runActiveQuery();
              return true;
            },
          },
          {
            key: 'Mod-Enter',
            run: () => {
              void getWorkspaceStore().getState().runActiveQuery();
              return true;
            },
          },
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.domEventHandlers({
          dragover(event) {
            if (event.dataTransfer?.types.includes(DBVOLT_DRAG_SQL_MIME)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
              return true;
            }
            return false;
          },
          drop(event, view) {
            const sqlIdent = event.dataTransfer?.getData(DBVOLT_DRAG_SQL_MIME);
            if (!sqlIdent) {
              return false;
            }
            event.preventDefault();
            event.stopPropagation();
            const pos =
              view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
              view.state.selection.main.head;
            view.dispatch({
              changes: { from: pos, to: pos, insert: sqlIdent },
              selection: { anchor: pos + sqlIdent.length },
            });
            view.focus();
            return true;
          },
        }),
        EditorView.updateListener.of((update) => {
          const tabId = activeTabIdRef.current;
          if (!tabId) return;
          const isRemoteSync = update.transactions.some((tr) =>
            Boolean(tr.annotation(Transaction.remote))
          );
          if (update.docChanged && !isRemoteSync) {
            getWorkspaceStore().getState().updateTabSql(tabId, update.state.doc.toString());
          }
          if (update.selectionSet || update.docChanged) {
            const mainSel = update.state.selection.main;
            getWorkspaceStore()
              .getState()
              .updateTabSelection(
                tabId,
                mainSel.to > mainSel.from ? { from: mainSel.from, to: mainSel.to } : null
              );
          }
        }),
      ],
    });

    viewRef.current = new EditorView({
      state: startState,
      parent: containerRef.current,
    });

    return () => {
      viewRef.current?.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab?.id]);

  useEffect(() => {
    if (!viewRef.current) return;
    viewRef.current.dispatch({
      effects: sqlLangCompartment.current.reconfigure(
        sql({
          dialect: mapCmDialect(activeConn?.dialect),
        })
      ),
    });
  }, [activeConn?.dialect]);

  useEffect(() => {
    if (!viewRef.current) return;
    viewRef.current.dispatch({
      effects: themeCompartment.current.reconfigure(isDarkTheme ? oneDark : []),
    });
  }, [isDarkTheme]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !activeTab) return;
    const currentText = view.state.doc.toString();
    if (currentText !== activeTab.sql) {
      view.dispatch({
        changes: { from: 0, to: currentText.length, insert: activeTab.sql },
        annotations: Transaction.remote.of(true),
      });
    }
  }, [activeTab?.sql, activeTab]);

  useEffect(() => {
    const view = viewRef.current;
    const jump = activeTab?.jumpToLine;
    if (!view || !jump) return;
    const clampedLine = Math.max(1, Math.min(jump.line, view.state.doc.lines));
    const lineInfo = view.state.doc.line(clampedLine);
    view.dispatch({
      selection: { anchor: lineInfo.from },
      effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' }),
    });
    view.focus();
  }, [activeTab?.jumpToLine]);

  if (!activeTab) {
    return <div className="flex-1" />;
  }

  const availableDbs = activeConn ? databasesByConn[activeConn.id] ?? [] : [];
  const hasSelection = Boolean(
    activeTab.selection && activeTab.selection.to > activeTab.selection.from
  );

  const connectionOptions: SelectOption[] = connections.map((c) => ({
    value: c.id,
    label: c.name,
    badge: c.dialect.toUpperCase(),
    dotColor: c.color || DIALECT_DOT[c.dialect],
  }));

  const dbSet = new Set(availableDbs);
  if (activeTab.database) {
    dbSet.add(activeTab.database);
  }
  const databaseOptions: SelectOption[] = [...dbSet].map((db) => ({
    value: db,
    label: db,
  }));

  const rowLimitOptions: SelectOption[] = [
    { value: '1000', label: `1,000 ${t.rowsUnit}` },
    { value: '5000', label: `5,000 ${t.rowsUnit}` },
    { value: '50000', label: `50,000 ${t.rowsUnit}` },
    { value: 'none', label: t.noLimit },
  ];

  const handleRowLimitChange = (raw: string): void => {
    const parsed: RowLimitOption =
      raw === 'none' ? null : (Number.parseInt(raw, 10) as RowLimitOption);
    updateTabRowLimit(activeTab.id, parsed);
  };

  return (
    <section className="flex h-full flex-col overflow-hidden" aria-label="SQL Query Editor">
      {/* Sleek, low-profile fluid Editor Action Bar (borderless breadcrumb selectors instead of chunky boxes) */}
      <div
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-2.5"
        style={{
          backgroundColor: 'var(--bg-app)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            disabled={activeTab.isRunning || !activeTab.connectionId}
            onClick={() => void runActiveQuery()}
            className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-all hover:opacity-95 disabled:opacity-40"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
            title="F5 / Ctrl+Enter"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>{hasSelection ? t.runSelection : t.runQuery}</span>
            <kbd className="ml-0.5 rounded bg-black/20 px-1 py-0.2 font-mono-tabular text-[10px] font-normal">
              F5
            </kbd>
          </button>

          {activeTab.isRunning && (
            <button
              type="button"
              onClick={() => void cancelActiveQuery()}
              className="flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor: 'rgba(248, 113, 113, 0.14)',
                color: 'var(--status-err)',
              }}
            >
              <Square className="h-3 w-3 fill-current" />
              <span>{t.cancelQuery}</span>
            </button>
          )}

          <span
            className="mx-1 h-4 w-px shrink-0"
            style={{ backgroundColor: 'var(--border-hairline)' }}
          />

          {/* Fluid Breadcrumb Connection / Database Selectors */}
          <CustomSelect
            variant="ghost"
            value={activeTab.connectionId ?? ''}
            options={connectionOptions}
            placeholder={t.selectConnectionPlaceholder}
            ariaLabel="Target connection"
            icon={<Server className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />}
            onChange={(val) => void updateTabTarget(activeTab.id, val || null)}
          />

          {activeConn && activeConn.dialect !== 'sqlite' && (
            <>
              <span className="text-xs select-none" style={{ color: 'var(--text-muted)' }}>
                /
              </span>
              <CustomSelect
                variant="ghost"
                value={activeTab.database ?? ''}
                options={databaseOptions}
                placeholder={t.selectDatabasePlaceholder}
                ariaLabel="Target database"
                icon={
                  <Database className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                }
                mono
                onChange={(val) =>
                  void updateTabTarget(activeTab.id, activeTab.connectionId, val || null)
                }
              />
            </>
          )}

          {activeConn && effectiveDb && (
            <button
              type="button"
              onClick={() => void loadSchemaBundle(activeConn.id, effectiveDb, true)}
              title={
                activeBundle
                  ? `${activeBundle.objects.length} objects indexed for autocomplete (click to refresh)`
                  : 'Refresh schema autocomplete'
              }
              className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <RefreshCw className={`h-3 w-3 ${isIndexingSchema ? 'animate-spin' : ''}`} />
              {activeBundle && (
                <span className="hidden sm:inline font-mono-tabular">
                  {activeBundle.objects.length}
                </span>
              )}
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {t.rowLimitLabel}:
          </span>
          <CustomSelect
            variant="ghost"
            align="right"
            value={activeTab.rowLimit === null ? 'none' : String(activeTab.rowLimit)}
            options={rowLimitOptions}
            ariaLabel="Row limit"
            mono
            onChange={handleRowLimitChange}
          />
        </div>
      </div>

      <div ref={containerRef} className="min-h-0 flex-1 overflow-auto pt-1" />
    </section>
  );
}
