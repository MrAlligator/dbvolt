import React, { useEffect, useMemo, useRef } from 'react';
import { autocompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { MSSQL, MySQL, PostgreSQL, SQLite, sql, type SQLNamespace } from '@codemirror/lang-sql';
import { bracketMatching, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { Play, Square } from 'lucide-react';
import type { DbDialect, RowLimitOption } from '../../../shared/types';
import { getWorkspaceStore, useWorkspaceStore } from '../store/workspace-store';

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
  const objectsBySchema = useWorkspaceStore((s) => s.objectsBySchema);
  const columnsByTable = useWorkspaceStore((s) => s.columnsByTable);
  const theme = useWorkspaceStore((s) => s.theme);

  const updateTabTarget = useWorkspaceStore((s) => s.updateTabTarget);
  const updateTabRowLimit = useWorkspaceStore((s) => s.updateTabRowLimit);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const runActiveQuery = useWorkspaceStore((s) => s.runActiveQuery);
  const cancelActiveQuery = useWorkspaceStore((s) => s.cancelActiveQuery);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const activeConn = connections.find((c) => c.id === activeTab?.connectionId) ?? null;

  useEffect(() => {
    if (activeConn && !databasesByConn[activeConn.id]) {
      void loadDatabases(activeConn.id);
    }
  }, [activeConn, databasesByConn, loadDatabases]);

  const completionSchema = useMemo<SQLNamespace>(() => {
    if (!activeTab?.connectionId) return {};
    const prefix = `${activeTab.connectionId}::${activeTab.database ?? ''}::`;
    const namespace: Record<string, string[]> = {};

    for (const [key, objects] of Object.entries(objectsBySchema)) {
      if (!key.startsWith(prefix)) continue;
      for (const obj of objects) {
        const colKey = `${key}::${obj.name}`;
        const cols = (columnsByTable[colKey] ?? []).map((c) => c.name);
        namespace[obj.name] = cols;
        namespace[`${obj.schema}.${obj.name}`] = cols;
      }
    }
    return namespace;
  }, [activeTab?.connectionId, activeTab?.database, objectsBySchema, columnsByTable]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const sqlLangCompartment = useRef(new Compartment());
  const themeCompartment = useRef(new Compartment());
  const activeTabIdRef = useRef<string | null>(activeTab?.id ?? null);
  activeTabIdRef.current = activeTab?.id ?? null;

  // Initialize or swap document when switching tabs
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
        autocompletion(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        sqlLangCompartment.current.of(
          sql({
            dialect: mapCmDialect(activeConn?.dialect),
            schema: completionSchema,
            upperCaseKeywords: true,
          })
        ),
        themeCompartment.current.of(theme === 'dark' ? oneDark : []),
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
    // Re-create EditorView only when switching active tab ID
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab?.id]);

  // Dynamically update SQL dialect + schema autocomplete
  useEffect(() => {
    if (!viewRef.current) return;
    viewRef.current.dispatch({
      effects: sqlLangCompartment.current.reconfigure(
        sql({
          dialect: mapCmDialect(activeConn?.dialect),
          schema: completionSchema,
          upperCaseKeywords: true,
        })
      ),
    });
  }, [activeConn?.dialect, completionSchema]);

  // Dynamically update theme
  useEffect(() => {
    if (!viewRef.current) return;
    viewRef.current.dispatch({
      effects: themeCompartment.current.reconfigure(theme === 'dark' ? oneDark : []),
    });
  }, [theme]);

  // Sync external SQL changes (e.g. Explorer Script as CREATE) if editor text differs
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

  // Jump cursor when clicking an error line in Messages tab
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

  const handleRowLimitChange = (raw: string): void => {
    const parsed: RowLimitOption =
      raw === 'none' ? null : (Number.parseInt(raw, 10) as RowLimitOption);
    updateTabRowLimit(activeTab.id, parsed);
  };

  return (
    <section className="flex h-full flex-col overflow-hidden" aria-label="SQL Query Editor">
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={activeTab.isRunning || !activeTab.connectionId}
            onClick={() => void runActiveQuery()}
            className="flex items-center gap-1.5 rounded px-3 py-1 text-xs font-semibold disabled:opacity-40"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
            title="Execute Query (F5 or Ctrl+Enter)"
          >
            <Play className="h-3.5 w-3.5" />
            {hasSelection ? 'Run Selection (F5)' : 'Run (F5)'}
          </button>

          <button
            type="button"
            disabled={!activeTab.isRunning}
            onClick={() => void cancelActiveQuery()}
            className="flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium disabled:opacity-40"
            style={{
              borderColor: 'var(--status-err)',
              color: 'var(--status-err)',
            }}
          >
            <Square className="h-3 w-3" />
            Cancel
          </button>

          <select
            aria-label="Target connection"
            value={activeTab.connectionId ?? ''}
            onChange={(e) => void updateTabTarget(activeTab.id, e.target.value || null)}
            className="rounded border px-2 py-1 text-xs"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <option value="">Select connection...</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.dialect.toUpperCase()})
              </option>
            ))}
          </select>

          <select
            aria-label="Target database"
            value={activeTab.database ?? ''}
            disabled={!activeConn || activeConn.dialect === 'sqlite'}
            onChange={(e) =>
              void updateTabTarget(activeTab.id, activeTab.connectionId, e.target.value || null)
            }
            className="rounded border px-2 py-1 text-xs font-mono-tabular disabled:opacity-50"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {activeTab.database && !availableDbs.includes(activeTab.database) && (
              <option value={activeTab.database}>{activeTab.database}</option>
            )}
            {availableDbs.map((db) => (
              <option key={db} value={db}>
                {db}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <label
            htmlFor="row-limit-select"
            className="text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            Limit:
          </label>
          <select
            id="row-limit-select"
            value={activeTab.rowLimit === null ? 'none' : String(activeTab.rowLimit)}
            onChange={(e) => handleRowLimitChange(e.target.value)}
            className="rounded border px-2 py-1 text-xs font-mono-tabular"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <option value="1000">1,000 rows</option>
            <option value="5000">5,000 rows</option>
            <option value="50000">50,000 rows</option>
            <option value="none">No Limit</option>
          </select>
        </div>
      </div>

      <div ref={containerRef} className="min-h-0 flex-1 overflow-auto" />
    </section>
  );
}
