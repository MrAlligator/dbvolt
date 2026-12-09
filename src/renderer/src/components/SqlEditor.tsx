import React, { useEffect, useMemo, useRef } from 'react';
import { autocompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { MSSQL, MySQL, PostgreSQL, SQLite, sql, type SQLNamespace } from '@codemirror/lang-sql';
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { Database, Play, Server, Square } from 'lucide-react';
import type { DbDialect, RowLimitOption } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { getWorkspaceStore, useWorkspaceStore } from '../store/workspace-store';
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
  const objectsBySchema = useWorkspaceStore((s) => s.objectsBySchema);
  const columnsByTable = useWorkspaceStore((s) => s.columnsByTable);
  const theme = useWorkspaceStore((s) => s.theme);
  const language = useWorkspaceStore((s) => s.language);

  const updateTabTarget = useWorkspaceStore((s) => s.updateTabTarget);
  const updateTabRowLimit = useWorkspaceStore((s) => s.updateTabRowLimit);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const runActiveQuery = useWorkspaceStore((s) => s.runActiveQuery);
  const cancelActiveQuery = useWorkspaceStore((s) => s.cancelActiveQuery);

  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const activeConn = connections.find((c) => c.id === activeTab?.connectionId) ?? null;
  const isDarkTheme = theme !== 'daylight';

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
          schema: completionSchema,
          upperCaseKeywords: true,
        })
      ),
    });
  }, [activeConn?.dialect, completionSchema]);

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
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={activeTab.isRunning || !activeTab.connectionId}
            onClick={() => void runActiveQuery()}
            className="flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all hover:opacity-95 disabled:opacity-40"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
            title="F5 / Ctrl+Enter"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{hasSelection ? `${t.runSelection} (F5)` : `${t.runQuery} (F5)`}</span>
          </button>

          {activeTab.isRunning && (
            <button
              type="button"
              onClick={() => void cancelActiveQuery()}
              className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor: 'rgba(248, 113, 113, 0.14)',
                color: 'var(--status-err)',
              }}
            >
              <Square className="h-3 w-3 fill-current" />
              <span>{t.cancelQuery}</span>
            </button>
          )}

          <CustomSelect
            value={activeTab.connectionId ?? ''}
            options={connectionOptions}
            placeholder={t.selectConnectionPlaceholder}
            ariaLabel="Target connection"
            icon={<Server className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />}
            minWidth="185px"
            onChange={(val) => void updateTabTarget(activeTab.id, val || null)}
          />

          <CustomSelect
            value={activeTab.database ?? ''}
            options={databaseOptions}
            placeholder={t.selectDatabasePlaceholder}
            disabled={!activeConn || activeConn.dialect === 'sqlite'}
            ariaLabel="Target database"
            icon={<Database className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />}
            minWidth="150px"
            mono
            onChange={(val) =>
              void updateTabTarget(activeTab.id, activeTab.connectionId, val || null)
            }
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {t.rowLimitLabel}
          </span>
          <CustomSelect
            value={activeTab.rowLimit === null ? 'none' : String(activeTab.rowLimit)}
            options={rowLimitOptions}
            ariaLabel="Row limit"
            minWidth="122px"
            mono
            onChange={handleRowLimitChange}
          />
        </div>
      </div>

      <div ref={containerRef} className="min-h-0 flex-1 overflow-auto" />
    </section>
  );
}
