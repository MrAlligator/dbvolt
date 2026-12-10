import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { autocompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { MSSQL, MySQL, PostgreSQL, SQLite, sql } from '@codemirror/lang-sql';
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, RangeSetBuilder, Transaction } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import {
  EditorView,
  gutter,
  GutterMarker,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import {
  Database,
  FastForward,
  PanelBottomOpen,
  Play,
  RefreshCw,
  Server,
  Square,
} from 'lucide-react';
import {
  extractSqlStatementsWithRanges,
  findStatementAtOffset,
  type SqlStatementRange,
} from '../../../shared/sql-statements';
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

class StatementPlayMarker extends GutterMarker {
  constructor(
    public readonly stmt: SqlStatementRange,
    private readonly tooltip: string,
    private readonly onRunStmt: (stmt: SqlStatementRange) => void
  ) {
    super();
  }

  override eq(other: GutterMarker): boolean {
    return (
      other instanceof StatementPlayMarker &&
      other.stmt.from === this.stmt.from &&
      other.stmt.to === this.stmt.to &&
      other.tooltip === this.tooltip
    );
  }

  override toDOM(): HTMLElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.title = this.tooltip;
    btn.setAttribute('aria-label', this.tooltip);
    btn.textContent = '▶';
    btn.style.cssText =
      'display:flex;align-items:center;justify-content:center;width:16px;height:18px;padding:0;border:none;border-radius:4px;background:transparent;color:var(--status-ok);font-size:9px;cursor:pointer;opacity:0.72;transition:opacity 120ms,background-color 120ms;';
    btn.addEventListener('mouseenter', () => {
      btn.style.opacity = '1';
      btn.style.backgroundColor = 'var(--bg-hover)';
    });
    btn.addEventListener('mouseleave', () => {
      btn.style.opacity = '0.72';
      btn.style.backgroundColor = 'transparent';
    });
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onRunStmt(this.stmt);
    });
    return btn;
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
  const setTabResultsHidden = useWorkspaceStore((s) => s.setTabResultsHidden);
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

  useEffect(() => {
    if (activeConn && !isActiveConnDisconnected && effectiveDb) {
      void loadSchemaBundle(activeConn.id, effectiveDb);
    }
  }, [activeConn, isActiveConnDisconnected, effectiveDb, loadSchemaBundle]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const sqlLangCompartment = useRef(new Compartment());
  const themeCompartment = useRef(new Compartment());
  const gutterCompartment = useRef(new Compartment());
  const activeTabIdRef = useRef<string | null>(activeTab?.id ?? null);
  const activeDialectRef = useRef<DbDialect>(activeConn?.dialect ?? 'mssql');
  const tooltipRef = useRef<string>(t.runThisStatementTooltip);

  activeTabIdRef.current = activeTab?.id ?? null;
  activeDialectRef.current = activeConn?.dialect ?? 'mssql';
  tooltipRef.current = t.runThisStatementTooltip;

  const executeFromEditor = useCallback(
    (mode: 'smart' | 'all', explicitStmt?: SqlStatementRange) => {
      const view = viewRef.current;
      const store = getWorkspaceStore().getState();
      const tabId = activeTabIdRef.current;
      const tab = store.tabs.find((item) => item.id === tabId);
      if (!tab || tab.isRunning || !tab.connectionId) {
        return;
      }

      if (explicitStmt && view) {
        view.dispatch({
          selection: { anchor: explicitStmt.from, head: explicitStmt.to },
        });
        view.focus();
        void store.runActiveQuery({
          mode: 'smart',
          explicitRange: { from: explicitStmt.from, to: explicitStmt.to },
        });
        return;
      }

      if (mode === 'all') {
        void store.runActiveQuery({ mode: 'all' });
        return;
      }

      if (view) {
        const sel = view.state.selection.main;
        const docText = view.state.doc.toString();
        if (sel.to > sel.from && docText.slice(sel.from, sel.to).trim().length > 0) {
          void store.runActiveQuery({
            mode: 'smart',
            explicitRange: { from: sel.from, to: sel.to },
          });
          return;
        }

        const stmts = extractSqlStatementsWithRanges(docText, activeDialectRef.current);
        if (stmts.length > 1) {
          const hit = findStatementAtOffset(stmts, sel.head, docText);
          if (hit) {
            // Highlight/select the targeted statement so the user clearly sees which query is executing
            view.dispatch({
              selection: { anchor: hit.from, head: hit.to },
            });
            void store.runActiveQuery({
              mode: 'smart',
              explicitRange: { from: hit.from, to: hit.to },
            });
            return;
          }
        }
      }

      void store.runActiveQuery({ mode: 'smart' });
    },
    []
  );

  const executeRef = useRef(executeFromEditor);
  executeRef.current = executeFromEditor;

  const buildPlayGutterExtension = useCallback(() => {
    return gutter({
      class: 'cm-dbvolt-stmt-gutter',
      markers(view) {
        const builder = new RangeSetBuilder<GutterMarker>();
        const docText = view.state.doc.toString();
        if (!docText.trim()) {
          return builder.finish();
        }
        const stmts = extractSqlStatementsWithRanges(docText, activeDialectRef.current);
        let lastLine = -1;
        for (const st of stmts) {
          if (st.startLine <= lastLine || st.startLine > view.state.doc.lines) {
            continue;
          }
          lastLine = st.startLine;
          const line = view.state.doc.line(st.startLine);
          builder.add(
            line.from,
            line.from,
            new StatementPlayMarker(st, tooltipRef.current, (targetStmt) =>
              executeRef.current('smart', targetStmt)
            )
          );
        }
        return builder.finish();
      },
    });
  }, []);

  useEffect(() => {
    if (!containerRef.current || !activeTab) return;

    if (viewRef.current) {
      viewRef.current.destroy();
      viewRef.current = null;
    }

    getWorkspaceStore().getState().updateTabSelection(activeTab.id, null, 0);

    const startState = EditorState.create({
      doc: activeTab.sql,
      extensions: [
        lineNumbers(),
        gutterCompartment.current.of(buildPlayGutterExtension()),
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
              executeRef.current('smart');
              return true;
            },
          },
          {
            key: 'Shift-F5',
            run: () => {
              executeRef.current('all');
              return true;
            },
          },
          {
            key: 'Mod-Enter',
            run: () => {
              executeRef.current('smart');
              return true;
            },
          },
          {
            key: 'Mod-Shift-Enter',
            run: () => {
              executeRef.current('all');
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
                mainSel.to > mainSel.from ? { from: mainSel.from, to: mainSel.to } : null,
                mainSel.head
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
      effects: [
        sqlLangCompartment.current.reconfigure(
          sql({
            dialect: mapCmDialect(activeConn?.dialect),
          })
        ),
        gutterCompartment.current.reconfigure(buildPlayGutterExtension()),
      ],
    });
  }, [activeConn?.dialect, buildPlayGutterExtension, language]);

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

  const parsedStatements = useMemo(
    () =>
      activeTab ? extractSqlStatementsWithRanges(activeTab.sql, activeConn?.dialect ?? 'mssql') : [],
    [activeConn?.dialect, activeTab]
  );

  if (!activeTab) {
    return <div className="flex-1" />;
  }

  const availableDbs = activeConn ? databasesByConn[activeConn.id] ?? [] : [];
  const hasSelection = Boolean(
    activeTab.selection &&
      activeTab.selection.to > activeTab.selection.from &&
      activeTab.sql.slice(activeTab.selection.from, activeTab.selection.to).trim().length > 0
  );
  const hasMultipleStatements = parsedStatements.length > 1;

  const primaryRunLabel = hasSelection
    ? t.runSelection
    : hasMultipleStatements
      ? t.runCurrentQuery
      : t.runQuery;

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
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => executeFromEditor('smart')}
            className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-all hover:opacity-95 disabled:opacity-40"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
            title="F5 / Ctrl+Enter"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>{primaryRunLabel}</span>
            <kbd className="ml-0.5 rounded bg-black/20 px-1 py-0.2 font-mono-tabular text-[10px] font-normal">
              F5
            </kbd>
          </button>

          {(hasMultipleStatements || hasSelection) && (
            <button
              type="button"
              disabled={activeTab.isRunning || !activeTab.connectionId}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => executeFromEditor('all')}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
              title={`${t.runAllQueries} (Shift+F5 / Ctrl+Shift+Enter)`}
            >
              <FastForward className="h-3 w-3" style={{ color: 'var(--accent-text)' }} />
              <span>{t.runAllQueries}</span>
            </button>
          )}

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

        <div className="flex shrink-0 items-center gap-1.5">
          {activeTab.resultsHidden && activeTab.result && (
            <button
              type="button"
              onClick={() => setTabResultsHidden(activeTab.id, false)}
              title={`${t.showResultsBtn} (Ctrl+R)`}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--accent-text)',
              }}
            >
              <PanelBottomOpen className="h-3.5 w-3.5" />
              <span>{t.showResultsBtn}</span>
            </button>
          )}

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
