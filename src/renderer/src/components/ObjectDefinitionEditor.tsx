import React, { useEffect, useRef, useState } from 'react';
import { autocompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { MSSQL, MySQL, PostgreSQL, SQLite, sql } from '@codemirror/lang-sql';
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, highlightActiveLine, keymap, lineNumbers, tooltips } from '@codemirror/view';
import { Check, Copy, ExternalLink, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';
import {
  buildRoutineSaveStatements,
  normalizeRoutineDefinitionForEdit,
} from '../../../shared/sql-mutations';
import type {
  ConnectionProfile,
  DatabaseSchemaBundle,
  DbDialect,
  UiLanguage,
  UiTheme,
} from '../../../shared/types';
import { isDarkTheme as isDarkStudioTheme } from '../../../shared/ui-preferences';
import { getTranslations } from '../i18n/translations';
import {
  createSmartSqlCompletionSource,
  createSqlCompletionSoftSpaceExtension,
  type SmartSqlCompletionConfig,
} from '../sql/sql-completion';
import {
  getWorkspaceStore,
  useWorkspaceStore,
  type ObjectTabTarget,
} from '../store/workspace-store';
import { applyObjectMutationsWithFallback } from '../utils/object-data-client';
import {
  buildObjectCacheKey,
  getCachedObjectDefinition,
  invalidateObjectViewCache,
  setCachedObjectDefinition,
} from '../utils/object-view-cache';
import { classifyToolbarDensity, useElementWidth } from '../utils/use-element-width';
import { SqlPreviewModal } from './SqlPreviewModal';
import { CodeDefinitionSkeleton, LoadingProgressBar } from './TableSkeleton';

function mapCmDialect(dialect: DbDialect) {
  switch (dialect) {
    case 'mssql':
      return MSSQL;
    case 'postgres':
      return PostgreSQL;
    case 'mysql':
      return MySQL;
    case 'sqlite':
      return SQLite;
  }
}

export interface ObjectDefinitionEditorProps {
  connection: ConnectionProfile;
  target: ObjectTabTarget;
  language: UiLanguage;
  theme: UiTheme;
  readOnly: boolean;
  overrideDdl?: string;
  onDirtyChange: (dirty: boolean) => void;
}

export function ObjectDefinitionEditor({
  connection,
  target,
  language,
  theme,
  readOnly,
  overrideDdl,
  onDirtyChange,
}: ObjectDefinitionEditorProps): React.JSX.Element {
  const t = getTranslations(language);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const loadObjects = useWorkspaceStore((s) => s.loadObjects);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);

  const objectCacheKey = buildObjectCacheKey(
    connection.id,
    target.database,
    target.schema,
    target.name
  );
  const initialCachedDdlRef = useRef(getCachedObjectDefinition(objectCacheKey, readOnly));
  const initialDdl = initialCachedDdlRef.current;

  const [originalDdl, setOriginalDdl] = useState(() => initialDdl ?? '');
  const [draftDdl, setDraftDdl] = useState(() => initialDdl ?? '');
  const [loading, setLoading] = useState<boolean>(() => initialDdl === null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const toolbarWidth = useElementWidth(toolbarRef, 720);
  const toolbarDensity = classifyToolbarDensity(toolbarWidth, {
    compactBelow: 540,
    mediumBelow: 700,
  });
  const [previewPlan, setPreviewPlan] = useState<{
    statements: string[];
    nonTransactionalWarning: boolean;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartment = useRef(new Compartment());
  const readOnlyCompartment = useRef(new Compartment());
  const isDarkTheme = isDarkStudioTheme(theme);

  const fetchDefinition = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const raw = await window.dbvolt.explorer.scriptObject({
        connectionId: connection.id,
        database: target.database,
        schema: target.schema,
        name: target.name,
        kind: target.objectKind,
        scriptKind: 'CREATE',
      });
      const prepared = readOnly
        ? raw
        : normalizeRoutineDefinitionForEdit(connection.dialect, target.objectKind, raw);
      setOriginalDdl(prepared);
      setDraftDdl(prepared);
      setCachedObjectDefinition(objectCacheKey, readOnly, prepared);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (overrideDdl !== undefined) {
      setOriginalDdl(overrideDdl);
      setDraftDdl(overrideDdl);
      setLoading(false);
      setError(null);
      return;
    }
    void loadSchemaBundle(connection.id, target.database);
    if (getCachedObjectDefinition(objectCacheKey, readOnly) !== null) {
      return;
    }
    void fetchDefinition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [objectCacheKey, readOnly, overrideDdl]);

  const isDirty = !readOnly && draftDdl.trim() !== originalDdl.trim();
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;

  useEffect(() => {
    onDirtyChangeRef.current(isDirty);
  }, [isDirty]);

  useEffect(() => {
    if (!containerRef.current) return;
    if (viewRef.current) {
      viewRef.current.destroy();
      viewRef.current = null;
    }

    const startState = EditorState.create({
      doc: draftDdl,
      extensions: [
        lineNumbers(),
        tooltips({
          position: 'fixed',
          parent: typeof document !== 'undefined' ? document.body : undefined,
        }),
        createSqlCompletionSoftSpaceExtension(),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        readOnlyCompartment.current.of(EditorState.readOnly.of(readOnly)),
        autocompletion({
          override: [
            createSmartSqlCompletionSource((): SmartSqlCompletionConfig => {
              const state = getWorkspaceStore().getState();
              const currentKey = `${connection.id}::${target.database}`;
              const connPrefix = `${connection.id}::`;
              const bundlesByDb: Record<string, DatabaseSchemaBundle> = {};
              for (const [k, b] of Object.entries(state.schemaBundles)) {
                if (k.startsWith(connPrefix) && b) {
                  bundlesByDb[k.slice(connPrefix.length)] = b;
                }
              }
              return {
                activeBundle: state.schemaBundles[currentKey] ?? null,
                dialect: connection.dialect,
                availableDatabases: state.databasesByConn[connection.id] ?? [],
                bundlesByDb,
                ensureDatabases:
                  connection.dialect === 'sqlite'
                    ? undefined
                    : () => getWorkspaceStore().getState().loadDatabases(connection.id),
                ensureDatabaseBundle: (dbName) =>
                  getWorkspaceStore().getState().loadSchemaBundle(connection.id, dbName),
              };
            }),
          ],
          activateOnTyping: !readOnly,
          icons: true,
          maxRenderedOptions: 45,
        }),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        sql({ dialect: mapCmDialect(connection.dialect) }),
        themeCompartment.current.of(isDarkTheme ? oneDark : []),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.updateListener.of((update) => {
          const isRemote = update.transactions.some((tr) =>
            Boolean(tr.annotation(Transaction.remote))
          );
          if (update.docChanged && !isRemote) {
            setDraftDdl(update.state.doc.toString());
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
  }, [connection.id, target.database, target.schema, target.name, target.objectKind]);

  useEffect(() => {
    if (!viewRef.current) return;
    viewRef.current.dispatch({
      effects: themeCompartment.current.reconfigure(isDarkTheme ? oneDark : []),
    });
  }, [isDarkTheme]);

  useEffect(() => {
    if (!viewRef.current) return;
    viewRef.current.dispatch({
      effects: readOnlyCompartment.current.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== draftDdl) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: draftDdl },
        annotations: Transaction.remote.of(true),
      });
    }
  }, [draftDdl]);

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(draftDdl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handlePreviewSave = (): void => {
    const plan = buildRoutineSaveStatements({
      dialect: connection.dialect,
      database: target.database,
      schema: target.schema,
      name: target.name,
      kind: target.objectKind,
      sql: draftDdl,
    });
    setPreviewPlan(plan);
  };

  const handleExecuteSave = async (): Promise<void> => {
    if (!previewPlan || previewPlan.statements.length === 0) return;
    await applyObjectMutationsWithFallback(window.dbvolt, connection.dialect, {
      connectionId: connection.id,
      database: target.database,
      statements: previewPlan.statements,
      transactional: !previewPlan.nonTransactionalWarning,
    });
    setOriginalDdl(draftDdl);
    invalidateObjectViewCache(connection.id, target.database, target.schema, target.name);
    setCachedObjectDefinition(objectCacheKey, readOnly, draftDdl);
    void loadObjects(connection.id, target.database, target.schema, true);
    void loadSchemaBundle(connection.id, target.database, true);
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)' }}
    >
      <div
        ref={toolbarRef}
        className="flex h-9 shrink-0 items-center justify-between gap-2 overflow-hidden border-b px-3"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopy()}
            title={copied ? t.objCopiedSql : t.objCopySql}
            aria-label={copied ? t.objCopiedSql : t.objCopySql}
            className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--status-ok)' }} />
            ) : (
              <Copy className="h-3.5 w-3.5 shrink-0" />
            )}
            {toolbarDensity !== 'compact' && (
              <span>{copied ? t.objCopiedSql : t.objCopySql}</span>
            )}
          </button>

          <button
            type="button"
            title={t.objOpenInSqlTab}
            aria-label={t.objOpenInSqlTab}
            onClick={() =>
              openNewTab({
                title: `${target.name}.sql`,
                connectionId: connection.id,
                database: target.database,
                sql: draftDdl,
              })
            }
            className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            {toolbarDensity !== 'compact' && <span>{t.objOpenInSqlTab}</span>}
          </button>

          <button
            type="button"
            title={t.objReloadDefinition}
            aria-label={t.objReloadDefinition}
            onClick={() => void fetchDefinition()}
            className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
            {toolbarDensity === 'wide' && <span>{t.objReloadDefinition}</span>}
          </button>
        </div>

        {!readOnly && (
          <div className="flex shrink-0 items-center gap-1.5">
            {isDirty && (
              <button
                type="button"
                title={t.objDiscardChanges}
                aria-label={t.objDiscardChanges}
                onClick={() => setDraftDdl(originalDdl)}
                className="flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RotateCcw className="h-3 w-3 shrink-0" />
                {toolbarDensity !== 'compact' && <span>{t.objDiscardChanges}</span>}
              </button>
            )}

            <button
              type="button"
              disabled={!draftDdl.trim()}
              title={t.objPreviewAndApply}
              aria-label={t.objPreviewAndApply}
              onClick={handlePreviewSave}
              className="dbvolt-btn-primary flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-semibold disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>{t.objPreviewAndApply}</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          className="border-b px-3 py-2 text-xs"
          style={{
            backgroundColor: 'rgba(248, 113, 113, 0.12)',
            borderColor: 'var(--border-hairline)',
            color: 'var(--status-err)',
          }}
        >
          {error}
        </div>
      )}

      <LoadingProgressBar visible={loading} />

      {loading && <CodeDefinitionSkeleton />}

      <div
        ref={containerRef}
        className={
          loading ? 'hidden' : 'dbvolt-rows-enter min-h-0 flex-1 overflow-auto pt-1'
        }
      />

      <SqlPreviewModal
        open={previewPlan !== null}
        statements={previewPlan?.statements ?? []}
        language={language}
        nonTransactionalWarning={Boolean(previewPlan?.nonTransactionalWarning)}
        environment={connection.environment}
        connectionName={connection.name}
        onClose={() => setPreviewPlan(null)}
        onOpenInQueryTab={(sqlText) =>
          openNewTab({
            title: `${target.name}.sql`,
            connectionId: connection.id,
            database: target.database,
            sql: sqlText,
          })
        }
        onConfirmExecute={handleExecuteSave}
      />
    </div>
  );
}
