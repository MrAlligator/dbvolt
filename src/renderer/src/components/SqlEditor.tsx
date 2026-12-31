import { toggleBlockComment } from '@codemirror/commands';
import { createCompactSearchPanel } from '../utils/cm-search-panel';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  snippetCompletion,
  type CompletionContext,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyField, historyKeymap, indentWithTab } from '@codemirror/commands';
import { MSSQL, MySQL, PostgreSQL, SQLite, sql } from '@codemirror/lang-sql';
import {
  bracketMatching,
  defaultHighlightStyle,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import { Compartment, EditorState, type Extension, RangeSetBuilder, Transaction } from '@codemirror/state';
import {
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from '@codemirror/search';
import { oneDark } from '@codemirror/theme-one-dark';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  gutter,
  GutterMarker,
  highlightActiveLine,
  hoverTooltip,
  keymap,
  lineNumbers,
  tooltips,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Database,
  FastForward,
  GitBranch,
  GitCompareArrows,
  PanelBottomOpen,
  Play,
  PlusSquare,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Square,
} from 'lucide-react';
import type { MultiDbTargetSpec } from '../../../shared/result-diff';
import {
  analyzeSqlDiagnostics,
  extractReferencedSqlDatabases,
  type SqlDiagnostic,
} from '../../../shared/sql-diagnostics';
import { formatSql, type SqlFormatStyle } from '../../../shared/sql-formatter';
import {
  extractSqlParameters,
  type SqlParameterInfo,
  type SqlParameterValue,
} from '../../../shared/sql-parameters';
import { loadCustomSqlSnippets, SQL_SNIPPETS } from '../../../shared/sql-snippets';
import { QueryParametersModal } from './QueryParametersModal';
import {
  extractSqlStatementsWithRanges,
  findStatementAtOffset,
  type SqlStatementRange,
} from '../../../shared/sql-statements';
import {
  toggleSqlLineComments,
  uppercaseSqlKeywords,
  wrapSqlAsCountQuery,
} from '../../../shared/sql-to-code';
import { isDarkTheme as isDarkStudioTheme } from '../../../shared/ui-preferences';
import type { DatabaseSchemaBundle, DbDialect, RowLimitOption, SchemaBundleObject } from '../../../shared/types';
import { classifyToolbarDensity, useElementWidth } from '../utils/use-element-width';
import { getTranslations } from '../i18n/translations';
import {
  createSmartSqlCompletionSource,
  createSqlCompletionSoftSpaceExtension,
  type SmartSqlCompletionConfig,
} from '../sql/sql-completion';
import {
  getWorkspaceStore,
  hasUnsavedTabChanges,
  pickPreferredDatabaseForConnection,
  useWorkspaceStore,
  type EditorGroupId,
} from '../store/workspace-store';
import { DBVOLT_DRAG_SQL_MIME } from '../utils/explorer-actions';
import { CustomSelect, type SelectOption } from './CustomSelect';
import { LiveQueryTimer } from './LiveQueryTimer';
import { MultiDbRunPopover } from './MultiDbRunPopover';
import { RowLimitControl } from './RowLimitControl';
import { SqlEditorContextMenu } from './SqlEditorContextMenu';
import { canOpenAsVisualQuery } from '../../../shared/sql-to-visual-query';

const DIALECT_DOT: Record<DbDialect, string> = {
  mssql: '#60a5fa',
  postgres: '#818cf8',
  mysql: '#38bdf8',
  sqlite: '#34d399',
  oracle: '#f87171',
  mongodb: '#47a248',
  duckdb: '#fff000',
  odbc: '#94a3b8',
  clickhouse: '#ffcc00',
};

function ToolbarHoverTip({
  label,
  shortcut,
  children,
}: {
  label: string;
  shortcut?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);

  const show = (): void => {
    const el = anchorRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const clampedLeft = Math.max(8, Math.min(rect.left, window.innerWidth - 220));
    setCoords({ left: clampedLeft, top: rect.bottom + 6 });
  };

  const hide = (): void => setCoords(null);

  return (
    <div
      ref={anchorRef}
      onMouseEnter={show}
      onMouseLeave={hide}
      onMouseDown={hide}
      onFocus={show}
      onBlur={hide}
      className="inline-flex shrink-0"
    >
      {children}
      {coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            className="dbvolt-pane-enter pointer-events-none fixed z-[100] flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium shadow-xl"
            style={{
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
              color: 'var(--text-primary)',
            }}
          >
            <span>{label}</span>
            {shortcut && (
              <kbd
                className="rounded px-1.5 py-0.2 font-mono-tabular text-[10px]"
                style={{
                  backgroundColor: 'var(--bg-hover)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--accent-text)',
                }}
              >
                {shortcut}
              </kbd>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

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

function buildActiveStatementBoxPlugin(getDialect: () => DbDialect) {
  const computeDecos = (view: EditorView): DecorationSet => {
    const builder = new RangeSetBuilder<Decoration>();
    const docText = view.state.doc.toString();
    if (!docText.trim()) {
      return builder.finish();
    }
    const stmts = extractSqlStatementsWithRanges(docText, getDialect());
    if (stmts.length === 0) {
      return builder.finish();
    }
    const cursor = view.state.selection.main.head;
    const hit = findStatementAtOffset(stmts, cursor, docText);
    if (!hit) {
      return builder.finish();
    }

    const startLine = Math.max(1, Math.min(hit.startLine, view.state.doc.lines));
    const endLine = Math.max(startLine, Math.min(hit.endLine, view.state.doc.lines));

    for (let ln = startLine; ln <= endLine; ln++) {
      const classes = ['cm-dbvolt-stmt-active'];
      if (ln === startLine) classes.push('cm-dbvolt-stmt-start');
      if (ln === endLine) classes.push('cm-dbvolt-stmt-end');
      const lineObj = view.state.doc.line(ln);
      builder.add(lineObj.from, lineObj.from, Decoration.line({ class: classes.join(' ') }));
    }
    return builder.finish();
  };

  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = computeDecos(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = computeDecos(update.view);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );
}

function buildSqlDiagnosticsExtension(
  getDiagnosticsForView: (view: EditorView) => SqlDiagnostic[],
  onDiagnosticsChanged: (diags: SqlDiagnostic[]) => void
) {
  const errorMark = Decoration.mark({ class: 'cm-dbvolt-sql-error' });

  const buildDecos = (view: EditorView): DecorationSet => {
    const diags = getDiagnosticsForView(view);
    onDiagnosticsChanged(diags);
    const builder = new RangeSetBuilder<Decoration>();
    const docLen = view.state.doc.length;
    const sorted = [...diags]
      .map((d) => ({
        from: Math.max(0, Math.min(d.from, docLen)),
        to: Math.max(0, Math.min(d.to, docLen)),
      }))
      .filter((d) => d.to > d.from)
      .sort((a, b) => a.from - b.from || a.to - b.to);

    let lastEnd = -1;
    for (const span of sorted) {
      const start = Math.max(span.from, lastEnd);
      if (span.to > start) {
        builder.add(start, span.to, errorMark);
        lastEnd = span.to;
      }
    }
    return builder.finish();
  };

  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildDecos(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet) {
          this.decorations = buildDecos(update.view);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );

  const tooltipExt = hoverTooltip((view, pos) => {
    const diags = getDiagnosticsForView(view);
    const hit = diags.find((d) => pos >= d.from && pos <= d.to);
    if (!hit) return null;
    return {
      pos: hit.from,
      end: hit.to,
      above: true,
      create() {
        const dom = document.createElement('div');
        dom.className = 'cm-dbvolt-diag-tooltip';
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:flex-start;gap:6px;';
        const badge = document.createElement('span');
        badge.textContent = '⚠';
        badge.style.cssText = 'color:#f87171;font-weight:700;flex-shrink:0;';
        const text = document.createElement('span');
        text.textContent = hit.message;
        row.appendChild(badge);
        row.appendChild(text);
        dom.appendChild(row);
        return { dom };
      },
    };
  });

  return [plugin, tooltipExt];
}

function resolveSchemaObjectAtPos(
  view: EditorView,
  pos: number,
  activeTabId: string | null
): {
  from: number;
  to: number;
  connectionId: string;
  database: string;
  obj: SchemaBundleObject;
} | null {
  const line = view.state.doc.lineAt(pos);
  const rel = pos - line.from;
  const identChars = /[A-Za-z0-9_[\]`".]/;
  let start = rel;
  let end = rel;
  while (start > 0 && identChars.test(line.text[start - 1])) start--;
  while (end < line.text.length && identChars.test(line.text[end])) end++;
  const rawToken = line.text.slice(start, end).trim();
  if (!rawToken) return null;

  const parts = rawToken
    .split('.')
    .map((p) => p.replace(/^[[\]`"]+|[[\]`"]+$/g, '').trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  const targetTable = parts[parts.length - 1];
  const targetSchema = parts.length >= 2 ? parts[parts.length - 2] : null;
  const store = getWorkspaceStore().getState();
  const active = store.tabs.find((t) => t.id === activeTabId);
  if (!active || !active.connectionId) return null;

  const conn = store.connections.find((c) => c.id === active.connectionId);
  const dbName =
    conn?.dialect === 'sqlite' ? 'main' : active.database || conn?.database || '';
  if (!dbName) return null;
  const bundle = store.schemaBundles[`${active.connectionId}::${dbName}`];
  const matchedObj = bundle?.objects.find((obj) => {
    if (obj.name.toLowerCase() !== targetTable.toLowerCase()) return false;
    if (targetSchema && obj.schema.toLowerCase() !== targetSchema.toLowerCase()) {
      return false;
    }
    return true;
  });
  if (!matchedObj) return null;
  return {
    from: line.from + start,
    to: line.from + end,
    connectionId: active.connectionId,
    database: dbName,
    obj: matchedObj,
  };
}

function resolveSchemaObjectAtCoords(
  view: EditorView,
  clientX: number,
  clientY: number,
  activeTabId: string | null
): ReturnType<typeof resolveSchemaObjectAtPos> {
  const pos = view.posAtCoords({ x: clientX, y: clientY });
  if (pos === null) return null;
  return resolveSchemaObjectAtPos(view, pos, activeTabId);
}

const HOVER_DDL_TTL_MS = 60_000;
const hoverDdlCache = new Map<string, { ddl: string; cachedAt: number }>();

function formatHoverDdlSnippet(ddl: string): { snippet: string; truncated: boolean } {
  const lines = ddl.replace(/\r\n/g, '\n').trim().split('\n');
  const maxLines = 12;
  const maxChars = 560;
  let snippet = lines.slice(0, maxLines).join('\n');
  let truncated = lines.length > maxLines;
  if (snippet.length > maxChars) {
    snippet = snippet.slice(0, maxChars).trimEnd();
    truncated = true;
  }
  return { snippet, truncated };
}

function createSchemaObjectHoverExtension(
  activeTabIdRef: React.MutableRefObject<string | null>
): Extension {
  return hoverTooltip(
    (view, pos) => {
      const hit = resolveSchemaObjectAtPos(view, pos, activeTabIdRef.current);
      if (!hit) return null;

      const { obj, connectionId, database } = hit;
      return {
        pos: hit.from,
        end: hit.to,
        above: true,
        create() {
          let disposed = false;
          const lang = getWorkspaceStore().getState().language;
          const dom = document.createElement('div');
          dom.style.cssText =
            'max-width:460px;min-width:220px;padding:8px 10px;border-radius:8px;background:var(--bg-panel);border:1px solid var(--border-strong);color:var(--text-primary);box-shadow:0 10px 26px rgba(0,0,0,0.35);font-size:11.5px;line-height:1.4;';

          const header = document.createElement('div');
          header.style.cssText =
            'display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px;padding-bottom:5px;border-bottom:1px solid var(--border-hairline);';

          const titleWrap = document.createElement('div');
          titleWrap.style.cssText = 'display:flex;align-items:center;gap:6px;min-width:0;';

          const kindBadge = document.createElement('span');
          kindBadge.textContent = obj.kind.toUpperCase();
          kindBadge.style.cssText =
            'font-size:9.5px;font-weight:700;padding:1px 5px;border-radius:4px;background:var(--accent-soft);color:var(--accent-text);letter-spacing:0.03em;flex-shrink:0;';

          const objTitle = document.createElement('span');
          objTitle.textContent = obj.schema ? `${obj.schema}.${obj.name}` : obj.name;
          objTitle.style.cssText =
            'font-weight:600;font-family:var(--font-editor-family,monospace);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

          const hint = document.createElement('span');
          hint.textContent = lang === 'id' ? 'Ctrl+Klik buka' : 'Ctrl+Click';
          hint.style.cssText =
            'font-size:10px;color:var(--text-muted);flex-shrink:0;';

          titleWrap.appendChild(kindBadge);
          titleWrap.appendChild(objTitle);
          header.appendChild(titleWrap);
          header.appendChild(hint);
          dom.appendChild(header);

          if (obj.columns.length > 0) {
            const colList = document.createElement('div');
            colList.style.cssText =
              'display:flex;flex-direction:column;gap:2px;font-family:var(--font-editor-family,monospace);font-size:11px;';
            const maxCols = 10;
            for (const col of obj.columns.slice(0, maxCols)) {
              const row = document.createElement('div');
              row.style.cssText =
                'display:flex;align-items:center;justify-content:space-between;gap:12px;';

              const left = document.createElement('span');
              left.style.cssText =
                'display:flex;align-items:center;gap:4px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
              if (col.isPrimaryKey) {
                const pk = document.createElement('span');
                pk.textContent = 'PK';
                pk.style.cssText =
                  'font-size:9px;font-weight:700;color:var(--status-warn);';
                left.appendChild(pk);
              } else if (col.foreignKey) {
                const fk = document.createElement('span');
                fk.textContent = 'FK';
                fk.style.cssText =
                  'font-size:9px;font-weight:700;color:var(--fk-link);';
                left.appendChild(fk);
              }
              const nameEl = document.createElement('span');
              nameEl.textContent = col.name;
              left.appendChild(nameEl);

              const typeEl = document.createElement('span');
              typeEl.textContent = `${col.dataType}${col.nullable === false ? ' NOT NULL' : ''}`;
              typeEl.style.cssText = 'color:var(--text-muted);font-size:10.5px;flex-shrink:0;';

              row.appendChild(left);
              row.appendChild(typeEl);
              colList.appendChild(row);
            }
            if (obj.columns.length > maxCols) {
              const more = document.createElement('div');
              more.textContent =
                lang === 'id'
                  ? `+${obj.columns.length - maxCols} kolom lainnya...`
                  : `+${obj.columns.length - maxCols} more columns...`;
              more.style.cssText = 'color:var(--text-muted);font-size:10px;margin-top:2px;';
              colList.appendChild(more);
            }
            dom.appendChild(colList);
          }

          if (obj.kind !== 'table' || obj.columns.length === 0) {
            const ddlBox = document.createElement('pre');
            ddlBox.style.cssText =
              'margin:6px 0 0;padding:6px 8px;border-radius:6px;background:var(--bg-app);border:1px solid var(--border-hairline);font-family:var(--font-editor-family,monospace);font-size:10.5px;line-height:1.4;white-space:pre-wrap;word-break:break-word;color:var(--text-secondary);max-height:190px;overflow:hidden;';
            const cacheKey = `${connectionId}::${database}::${obj.kind}::${obj.schema}.${obj.name}`;
            const cached = hoverDdlCache.get(cacheKey);
            const explorer =
              typeof window !== 'undefined' ? window.dbvolt?.explorer : undefined;

            const renderDdl = (ddl: string): void => {
              const { snippet, truncated } = formatHoverDdlSnippet(ddl);
              ddlBox.textContent = truncated ? `${snippet}\n...` : snippet;
            };

            if (cached !== undefined && Date.now() - cached.cachedAt < HOVER_DDL_TTL_MS) {
              renderDdl(cached.ddl);
              dom.appendChild(ddlBox);
            } else if (explorer?.scriptObject) {
              ddlBox.textContent = lang === 'id' ? 'Memuat DDL...' : 'Loading DDL...';
              dom.appendChild(ddlBox);
              void explorer
                .scriptObject({
                  connectionId,
                  database,
                  schema: obj.schema,
                  name: obj.name,
                  kind: obj.kind,
                  scriptKind: 'CREATE',
                })
                .then((ddl) => {
                  if (hoverDdlCache.size >= 100) {
                    const firstKey = hoverDdlCache.keys().next().value;
                    if (firstKey !== undefined) hoverDdlCache.delete(firstKey);
                  }
                  hoverDdlCache.set(cacheKey, { ddl, cachedAt: Date.now() });
                  if (!disposed) renderDdl(ddl);
                })
                .catch(() => {
                  if (!disposed) {
                    ddlBox.textContent =
                      lang === 'id'
                        ? 'Gagal memuat cuplikan DDL.'
                        : 'Could not load DDL preview.';
                  }
                });
            }
          }

          return {
            dom,
            destroy() {
              disposed = true;
            },
          };
        },
      };
    },
    { hoverTime: 320 }
  );
}

const MAX_TAB_EDITOR_CACHE = 50;
const tabEditorSessionCache = new Map<
  string,
  {
    doc: string;
    selection: { anchor: number; head: number };
    history: unknown;
    scrollTop: number;
    scrollLeft: number;
  }
>();

export function SqlEditor({ groupId }: { groupId?: EditorGroupId } = {}): React.JSX.Element {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const storeActiveTabId = useWorkspaceStore((s) => s.activeTabId);
  const activeTabByGroup = useWorkspaceStore((s) => s.activeTabByGroup);
  const activeTabId = groupId ? activeTabByGroup[groupId] : storeActiveTabId;
  const connections = useWorkspaceStore((s) => s.connections);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const schemaBundles = useWorkspaceStore((s) => s.schemaBundles);
  const schemaBundleLoading = useWorkspaceStore((s) => s.schemaBundleLoading);
  const explorerLoading = useWorkspaceStore((s) => s.explorerLoading);
  const explorerErrors = useWorkspaceStore((s) => s.explorerErrors);
  const disconnectedConnectionIds = useWorkspaceStore((s) => s.disconnectedConnectionIds);
  const theme = useWorkspaceStore((s) => s.theme);
  const language = useWorkspaceStore((s) => s.language);
  const sqlFormatStyle = useWorkspaceStore((s) => s.sqlFormatStyle);
  const autoFormatSql = useWorkspaceStore((s) => s.autoFormatSql);
  const autoAliasTables = useWorkspaceStore((s) => s.autoAliasTables);
  const editorTabSize = useWorkspaceStore((s) => s.editorTabSize);
  const editorWordWrap = useWorkspaceStore((s) => s.editorWordWrap);
  const editorAutoCloseBrackets = useWorkspaceStore((s) => s.editorAutoCloseBrackets);

  const updateTabTarget = useWorkspaceStore((s) => s.updateTabTarget);
  const updateTabRowLimit = useWorkspaceStore((s) => s.updateTabRowLimit);
  const setTabResultsHidden = useWorkspaceStore((s) => s.setTabResultsHidden);
  const setSqlFormatStyle = useWorkspaceStore((s) => s.setSqlFormatStyle);
  const setAutoFormatSql = useWorkspaceStore((s) => s.setAutoFormatSql);
  const setAutoAliasTables = useWorkspaceStore((s) => s.setAutoAliasTables);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const triggerPrimarySave = useWorkspaceStore((s) => s.triggerPrimarySave);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const openSaveToVaultModal = useWorkspaceStore((s) => s.openSaveToVaultModal);
  const cancelTabQuery = useWorkspaceStore((s) => s.cancelTabQuery);

  const [formatMenuOpen, setFormatMenuOpen] = useState(false);
  const [paramPrompt, setParamPrompt] = useState<{
    tabId: string;
    sql: string;
    startLine: number;
    inNewResultTab: boolean;
    params: SqlParameterInfo[];
  } | null>(null);
  const lastParamValuesRef = useRef<Record<string, SqlParameterValue>>({});
  const [multiDbOpen, setMultiDbOpen] = useState(false);
  const [multiDbAnchor, setMultiDbAnchor] = useState<DOMRect | null>(null);
  const [multiTargetsByTab, setMultiTargetsByTab] = useState<Record<string, MultiDbTargetSpec[]>>(
    {}
  );
  const [ctxMenu, setCtxMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    from: number;
    to: number;
    hasSelection: boolean;
    targetSql: string;
  }>({
    open: false,
    x: 0,
    y: 0,
    from: 0,
    to: 0,
    hasSelection: false,
    targetSql: '',
  });
  const [copiedCodeToast, setCopiedCodeToast] = useState<string | null>(null);
  const [liveDiagnostics, setLiveDiagnostics] = useState<SqlDiagnostic[]>([]);
  const [diagCycleIdx, setDiagCycleIdx] = useState(0);
  const formatMenuRef = useRef<HTMLDivElement | null>(null);
  const multiDbBtnRef = useRef<HTMLButtonElement | null>(null);

  const t = getTranslations(language);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const activeConn = connections.find((c) => c.id === activeTab?.connectionId) ?? null;
  const isDarkTheme = isDarkStudioTheme(theme);
  const availableDbs = activeConn ? databasesByConn[activeConn.id] ?? [] : [];

  const effectiveDb =
    pickPreferredDatabaseForConnection(
      activeConn?.dialect,
      activeTab?.database || activeConn?.database,
      availableDbs
    ) ?? '';
  const bundleKey =
    activeConn && effectiveDb ? `${activeConn.id}::${effectiveDb}` : '';
  const activeBundle = bundleKey ? schemaBundles[bundleKey] ?? null : null;
  const isIndexingSchema = bundleKey ? Boolean(schemaBundleLoading[bundleKey]) : false;
  const targetConnError = activeConn
    ? explorerErrors[`db:${activeConn.id}`] ||
      (bundleKey ? explorerErrors[`bundle:${bundleKey}`] : '') ||
      ''
    : '';

  const isActiveConnDisconnected = Boolean(
    activeConn && disconnectedConnectionIds[activeConn.id]
  );

  useEffect(() => {
    if (!formatMenuOpen) return;
    const onDown = (e: MouseEvent): void => {
      if (formatMenuRef.current && !formatMenuRef.current.contains(e.target as Node)) {
        setFormatMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setFormatMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [formatMenuOpen]);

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

  // Preload schema bundles for any cross-database references (USE <db>, <db>.<schema>.<table>) that exist on the active connection
  useEffect(() => {
    if (
      !activeConn ||
      activeConn.dialect === 'sqlite' ||
      isActiveConnDisconnected ||
      !activeTab?.sql ||
      availableDbs.length === 0
    ) {
      return;
    }
    const refDbs = extractReferencedSqlDatabases(activeTab.sql, activeConn.dialect);
    for (const ref of refDbs) {
      const matched = availableDbs.find((d) => d.toLowerCase() === ref.toLowerCase());
      if (matched) {
        const key = `${activeConn.id}::${matched}`;
        if (!schemaBundles[key] && !schemaBundleLoading[key]) {
          void loadSchemaBundle(activeConn.id, matched);
        }
      }
    }
  }, [
    activeConn,
    activeTab?.sql,
    availableDbs,
    isActiveConnDisconnected,
    loadSchemaBundle,
    schemaBundleLoading,
    schemaBundles,
  ]);

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const toolbarWidth = useElementWidth(toolbarRef, 960);
  const toolbarDensity = classifyToolbarDensity(toolbarWidth, {
    mediumBelow: 1080,
    compactBelow: 840,
  });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const sqlLangCompartment = useRef(new Compartment());
  const themeCompartment = useRef(new Compartment());
  const gutterCompartment = useRef(new Compartment());
  const diagCompartment = useRef(new Compartment());
  const indentCompartment = useRef(new Compartment());
  const wordWrapCompartment = useRef(new Compartment());
  const closeBracketsCompartment = useRef(new Compartment());
  const activeTabIdRef = useRef<string | null>(activeTab?.id ?? null);
  const activeDialectRef = useRef<DbDialect>(activeConn?.dialect ?? 'mssql');
  const tooltipRef = useRef<string>(t.runThisStatementTooltip);

  activeTabIdRef.current = activeTab?.id ?? null;
  activeDialectRef.current = activeConn?.dialect ?? 'mssql';
  tooltipRef.current = t.runThisStatementTooltip;

  const formatEditorSql = useCallback((overrideStyle?: SqlFormatStyle) => {
    const view = viewRef.current;
    if (!view) return;
    const store = getWorkspaceStore().getState();
    const style = overrideStyle ?? store.sqlFormatStyle;
    const dialect = activeDialectRef.current;
    const docText = view.state.doc.toString();
    if (!docText.trim()) return;

    const tabSize = store.editorTabSize;
    const sel = view.state.selection.main;
    if (sel.to > sel.from) {
      const selectedSlice = docText.slice(sel.from, sel.to);
      if (selectedSlice.trim()) {
        const formattedSlice = formatSql(selectedSlice, { style, dialect, tabSize });
        if (formattedSlice !== selectedSlice) {
          view.dispatch({
            changes: { from: sel.from, to: sel.to, insert: formattedSlice },
            selection: { anchor: sel.from, head: sel.from + formattedSlice.length },
          });
        }
        view.focus();
        return;
      }
    }

    const formatted = formatSql(docText, { style, dialect, tabSize });
    if (formatted !== docText) {
      const nextCursor = Math.min(sel.head, formatted.length);
      view.dispatch({
        changes: { from: 0, to: docText.length, insert: formatted },
        selection: { anchor: nextCursor },
      });
    }
    view.focus();
  }, []);

  const formatRef = useRef(formatEditorSql);
  formatRef.current = formatEditorSql;

  const toggleEditorLineComments = useCallback((explicitRange?: { from: number; to: number }) => {
    const view = viewRef.current;
    if (!view) return;
    const doc = view.state.doc;
    const sel = explicitRange ?? view.state.selection.main;
    const startLine = doc.lineAt(sel.from);
    const endLine = doc.lineAt(sel.to > sel.from ? Math.max(sel.from, sel.to - 1) : sel.to);
    const blockFrom = startLine.from;
    const blockTo = endLine.to;
    const original = doc.sliceString(blockFrom, blockTo);
    const toggled = toggleSqlLineComments(original);
    if (toggled !== original) {
      view.dispatch({
        changes: { from: blockFrom, to: blockTo, insert: toggled },
        selection:
          sel.to > sel.from
            ? { anchor: blockFrom, head: blockFrom + toggled.length }
            : { anchor: Math.min(blockFrom + toggled.length, sel.from + (toggled.length - original.length)) },
      });
    }
    view.focus();
  }, []);

  const toggleCommentRef = useRef(toggleEditorLineComments);
  toggleCommentRef.current = toggleEditorLineComments;

  const transformRangeWith = useCallback(
    (range: { from: number; to: number }, fn: (sqlText: string) => string) => {
      const view = viewRef.current;
      if (!view) return;
      const docLen = view.state.doc.length;
      const from = Math.max(0, Math.min(range.from, docLen));
      const to = Math.max(from, Math.min(range.to, docLen));
      if (to <= from) return;
      const original = view.state.doc.sliceString(from, to);
      const next = fn(original);
      if (next !== original) {
        view.dispatch({
          changes: { from, to, insert: next },
          selection: { anchor: from, head: from + next.length },
        });
      }
      view.focus();
    },
    []
  );

  const executeFromEditor = useCallback(
    (
      mode: 'smart' | 'all',
      explicitStmt?: SqlStatementRange,
      opts?: { inNewResultTab?: boolean }
    ) => {
      const view = viewRef.current;
      const store = getWorkspaceStore().getState();
      const tabId = activeTabIdRef.current;
      const tab = store.tabs.find((item) => item.id === tabId);
      if (!tab || tab.isRunning || !tab.connectionId) {
        return;
      }
      const inNewResultTab = Boolean(opts?.inNewResultTab);

      const promptIfParameterized = (sqlSlice: string, startLine: number): boolean => {
        const params = extractSqlParameters(sqlSlice);
        if (params.length === 0) return false;
        setParamPrompt({
          tabId: tab.id,
          sql: sqlSlice,
          startLine,
          inNewResultTab,
          params,
        });
        return true;
      };

      if (explicitStmt && view) {
        view.dispatch({
          selection: { anchor: explicitStmt.from, head: explicitStmt.to },
        });
        view.focus();
        const docStr = view.state.doc.toString();
        const explicitSlice = docStr.slice(explicitStmt.from, explicitStmt.to);
        const startLine = docStr.slice(0, explicitStmt.from).split('\n').length;
        if (promptIfParameterized(explicitSlice, startLine)) return;
        void store.runTabQuery(tab.id, {
          mode: 'smart',
          explicitRange: { from: explicitStmt.from, to: explicitStmt.to },
          inNewResultTab,
        });
        return;
      }

      if (store.autoFormatSql && view && view.state.selection.main.empty) {
        formatRef.current();
      }

      if (mode === 'all') {
        const fullSql = view ? view.state.doc.toString() : tab.sql;
        if (promptIfParameterized(fullSql, 1)) return;
        void getWorkspaceStore().getState().runTabQuery(tab.id, {
          mode: 'all',
          inNewResultTab,
        });
        return;
      }

      if (view) {
        const sel = view.state.selection.main;
        const docText = view.state.doc.toString();
        if (sel.to > sel.from && docText.slice(sel.from, sel.to).trim().length > 0) {
          const selSql = docText.slice(sel.from, sel.to);
          const startLine = docText.slice(0, sel.from).split('\n').length;
          if (promptIfParameterized(selSql, startLine)) return;
          void getWorkspaceStore().getState().runTabQuery(tab.id, {
            mode: 'smart',
            explicitRange: { from: sel.from, to: sel.to },
            inNewResultTab,
          });
          return;
        }

        const stmts = extractSqlStatementsWithRanges(docText, activeDialectRef.current);
        if (stmts.length > 1) {
          const hit = findStatementAtOffset(stmts, sel.head, docText);
          if (hit) {
            if (promptIfParameterized(hit.sql, hit.startLine)) return;
            void getWorkspaceStore().getState().runTabQuery(tab.id, {
              mode: 'smart',
              explicitRange: { from: hit.from, to: hit.to },
              inNewResultTab,
            });
            return;
          }
        }

        if (promptIfParameterized(docText, 1)) return;
      }

      void getWorkspaceStore().getState().runTabQuery(tab.id, {
        mode: 'smart',
        inNewResultTab,
      });
    },
    []
  );

  const executeRef = useRef(executeFromEditor);
  executeRef.current = executeFromEditor;

  const toggleMultiDbPopover = useCallback(() => {
    setMultiDbOpen((prev) => {
      if (prev) return false;
      if (multiDbBtnRef.current) {
        setMultiDbAnchor(multiDbBtnRef.current.getBoundingClientRect());
      }
      return true;
    });
  }, []);

  const toggleMultiDbRef = useRef(toggleMultiDbPopover);
  toggleMultiDbRef.current = toggleMultiDbPopover;

  useEffect(() => {
    const onWindowKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.altKey && e.key === 'Enter') {
        const s = getWorkspaceStore().getState();
        if (groupId && s.activeGroupId !== groupId) return;
        e.preventDefault();
        toggleMultiDbRef.current();
      }
    };
    window.addEventListener('keydown', onWindowKey);
    return () => window.removeEventListener('keydown', onWindowKey);
  }, [groupId]);

  const executeMultiDbTargets = useCallback((targets: MultiDbTargetSpec[]) => {
    const view = viewRef.current;
    const store = getWorkspaceStore().getState();
    const tabId = activeTabIdRef.current;
    const tab = store.tabs.find((item) => item.id === tabId);
    if (!tab || tab.isRunning || targets.length === 0) {
      return;
    }

    setMultiTargetsByTab((prev) => ({ ...prev, [tab.id]: targets }));

    if (view) {
      const sel = view.state.selection.main;
      const docText = view.state.doc.toString();
      if (sel.to > sel.from && docText.slice(sel.from, sel.to).trim().length > 0) {
        void store.runMultiTargetQueryForTab(tab.id, {
          targets,
          mode: 'smart',
          explicitRange: { from: sel.from, to: sel.to },
        });
        return;
      }

      const stmts = extractSqlStatementsWithRanges(docText, activeDialectRef.current);
      if (stmts.length > 1) {
        const hit = findStatementAtOffset(stmts, sel.head, docText);
        if (hit) {
          void store.runMultiTargetQueryForTab(tab.id, {
            targets,
            mode: 'smart',
            explicitRange: { from: hit.from, to: hit.to },
          });
          return;
        }
      }
    }

    void store.runMultiTargetQueryForTab(tab.id, {
      targets,
      mode: 'smart',
    });
  }, []);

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

  const buildLiveDiagExtension = useCallback(() => {
    return buildSqlDiagnosticsExtension(
      (view) => {
        const state = getWorkspaceStore().getState();
        const tabId = activeTabIdRef.current;
        const tab = state.tabs.find((item) => item.id === tabId) ?? null;
        const conn = state.connections.find((item) => item.id === tab?.connectionId) ?? null;
        const dialect = conn?.dialect ?? activeDialectRef.current;

        const connDbs = conn ? state.databasesByConn[conn.id] ?? [] : [];
        const currentDb =
          pickPreferredDatabaseForConnection(
            conn?.dialect,
            tab?.database || conn?.database,
            connDbs
          ) ?? '';
        const currentKey = conn && currentDb ? `${conn.id}::${currentDb}` : '';
        const connPrefix = conn ? `${conn.id}::` : '';
        const bundlesByDb: Record<string, DatabaseSchemaBundle> = {};
        if (conn) {
          for (const [k, b] of Object.entries(state.schemaBundles)) {
            if (k.startsWith(connPrefix) && b) {
              bundlesByDb[k.slice(connPrefix.length)] = b;
            }
          }
        }
        const resolvedActiveBundle = currentKey
          ? state.schemaBundles[currentKey] ??
            Object.entries(bundlesByDb).find(
              ([k, b]) =>
                k.toLowerCase() === currentDb.toLowerCase() ||
                b?.database?.toLowerCase() === currentDb.toLowerCase()
            )?.[1] ??
            null
          : null;

        const sel = view.state.selection.main;
        return analyzeSqlDiagnostics(view.state.doc.toString(), {
          dialect,
          language: state.language,
          activeDatabase: currentDb || null,
          availableDatabases: connDbs,
          activeBundle: resolvedActiveBundle,
          bundlesByDb,
          activeCursorOffset: view.hasFocus && sel.empty ? sel.head : undefined,
        });
      },
      (diags) => {
        queueMicrotask(() => {
          setLiveDiagnostics((prev) => {
            if (
              prev.length === diags.length &&
              prev.every(
                (p, i) =>
                  p.from === diags[i].from &&
                  p.to === diags[i].to &&
                  p.code === diags[i].code &&
                  p.message === diags[i].message
              )
            ) {
              return prev;
            }
            return diags;
          });
        });
      }
    );
  }, []);

  useEffect(() => {
    if (!containerRef.current || !activeTab) return;

    if (viewRef.current) {
      viewRef.current.destroy();
      viewRef.current = null;
    }

    const cachedSession = tabEditorSessionCache.get(activeTab.id);
    const canRestoreSession = Boolean(cachedSession && cachedSession.doc === activeTab.sql);

    if (canRestoreSession && cachedSession) {
      const { anchor, head } = cachedSession.selection;
      const from = Math.min(anchor, head);
      const to = Math.max(anchor, head);
      getWorkspaceStore()
        .getState()
        .updateTabSelection(activeTab.id, to > from ? { from, to } : null, head);
    } else {
      getWorkspaceStore().getState().updateTabSelection(activeTab.id, null, 0);
    }

    const extensions: Extension[] = [
        indentCompartment.current.of([
          indentUnit.of(' '.repeat(editorTabSize)),
          EditorState.tabSize.of(editorTabSize),
        ]),
        wordWrapCompartment.current.of(editorWordWrap ? EditorView.lineWrapping : []),
        lineNumbers(),
        tooltips({
          position: 'fixed',
          parent: typeof document !== 'undefined' ? document.body : undefined,
        }),
        gutterCompartment.current.of(buildPlayGutterExtension()),
        buildActiveStatementBoxPlugin(() => activeDialectRef.current),
        diagCompartment.current.of(buildLiveDiagExtension()),
        highlightActiveLine(),
        history({ minDepth: 1000 }),
        bracketMatching(),
        closeBracketsCompartment.current.of(
          editorAutoCloseBrackets
            ? [
                closeBrackets(),
                EditorState.languageData.of(() => [
                  { closeBrackets: { brackets: ['(', '[', '{', "'", '"', '`'] } },
                ]),
              ]
            : []
        ),
        autocompletion({
          override: [
            createSmartSqlCompletionSource((): SmartSqlCompletionConfig => {
              const state = getWorkspaceStore().getState();
              const tabId = activeTabIdRef.current;
              const tab = state.tabs.find((item) => item.id === tabId) ?? null;
              const conn =
                state.connections.find((item) => item.id === tab?.connectionId) ?? null;

              if (!conn) {
                return { activeBundle: null, autoAlias: state.autoAliasTables };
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

              const linkedCatalogsByServer: Record<string, string[]> = {};
              for (const [key, cats] of Object.entries(state.linkedCatalogsByKey)) {
                if (key.startsWith(connPrefix)) {
                  linkedCatalogsByServer[key.slice(connPrefix.length)] = cats;
                }
              }

              const linkedObjectsByCatalog: Record<string, typeof state.linkedObjectsByKey[string]> = {};
              for (const [key, objs] of Object.entries(state.linkedObjectsByKey)) {
                if (key.startsWith(connPrefix)) {
                  linkedObjectsByCatalog[key.slice(connPrefix.length)] = objs;
                }
              }

              const isDisconnected = Boolean(state.disconnectedConnectionIds[conn.id]);

              return {
                activeBundle: currentKey ? state.schemaBundles[currentKey] ?? null : null,
                dialect: conn.dialect,
                availableDatabases: state.databasesByConn[conn.id] ?? [],
                bundlesByDb,
                autoAlias: state.autoAliasTables,
                linkedServers: state.linkedServersByConn[conn.id] ?? [],
                linkedCatalogsByServer,
                linkedObjectsByCatalog,
                ensureDatabases:
                  conn.dialect === 'sqlite' || isDisconnected
                    ? undefined
                    : () => getWorkspaceStore().getState().loadDatabases(conn.id),
                ensureDatabaseBundle: isDisconnected
                  ? undefined
                  : (targetDb: string) =>
                      getWorkspaceStore().getState().loadSchemaBundle(conn.id, targetDb),
                ensureLinkedServers: isDisconnected
                  ? undefined
                  : () => getWorkspaceStore().getState().loadLinkedServers(conn.id, currentDb),
                ensureLinkedCatalogs: isDisconnected
                  ? undefined
                  : (serverName: string) =>
                      getWorkspaceStore()
                        .getState()
                        .loadLinkedCatalogs(conn.id, currentDb, serverName),
                ensureLinkedObjects: isDisconnected
                  ? undefined
                  : (serverName: string, catalog: string) =>
                      getWorkspaceStore()
                        .getState()
                        .loadLinkedObjects(conn.id, currentDb, serverName, catalog),
              };
            }),
            (context: CompletionContext) => {
              const word = context.matchBefore(/[a-zA-Z_][a-zA-Z0-9_]*/);
              if (!word || (word.from === word.to && !context.explicit)) return null;
              const charBefore = word.from > 0 ? context.state.doc.sliceString(word.from - 1, word.from) : '';
              if (charBefore === '.') return null;
              const dialect = activeDialectRef.current;
              const customSnippets = loadCustomSqlSnippets();
              return {
                from: word.from,
                options: [
                  ...SQL_SNIPPETS.map((s) =>
                    snippetCompletion(s.template(dialect), {
                      label: s.label,
                      detail: s.detail,
                      type: 'keyword',
                      boost: 2,
                    })
                  ),
                  ...customSnippets
                    .filter((s) => s.trigger.trim() && s.body.trim())
                    .map((s) =>
                      snippetCompletion(s.body, {
                        label: s.trigger.trim(),
                        detail: s.detail.trim() || 'Custom Snippet',
                        type: 'keyword',
                        boost: 3,
                      })
                    ),
                ],
              };
            },
          ],
          activateOnTyping: true,
          icons: true,
          maxRenderedOptions: 45,
        }),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        EditorView.clickAddsSelectionRange.of((event) => event.altKey),
      search({ top: true, createPanel: createCompactSearchPanel }),
        highlightSelectionMatches(),
        sqlLangCompartment.current.of(
          sql({
            dialect: mapCmDialect(activeConn?.dialect),
          })
        ),
        themeCompartment.current.of(isDarkTheme ? oneDark : []),
        keymap.of([
          {
            key: 'Tab',
            run: (view) => acceptCompletion(view) || (indentWithTab.run ? indentWithTab.run(view) : false),
            shift: indentWithTab.shift,
          },
          {
            key: 'Mod-Shift-f',
            run: () => {
              formatRef.current();
              return true;
            },
          },
          {
            key: 'Shift-Alt-f',
            run: () => {
              formatRef.current();
              return true;
            },
          },
          {
            key: 'Mod-Shift-a',
            run: toggleBlockComment,
          },
          {
            key: 'Shift-Alt-a',
            run: toggleBlockComment,
          },
          {
            key: 'Mod-h',
            run: (view) => {
              openSearchPanel(view);
              requestAnimationFrame(() => {
                const toggle = view.dom.querySelector('.cm-cs-toggle') as HTMLButtonElement | null;
                const replaceRow = view.dom.querySelector('.cm-cs-replace-row') as HTMLElement | null;
                if (toggle && replaceRow && replaceRow.style.display === 'none') {
                  toggle.click();
                }
              });
              return true;
            },
          },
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
          {
            key: 'Mod-\\',
            run: () => {
              executeRef.current('smart', undefined, { inNewResultTab: true });
              return true;
            },
          },
          {
            key: 'Mod-Shift-\\',
            run: () => {
              executeRef.current('all', undefined, { inNewResultTab: true });
              return true;
            },
          },
          {
            key: 'Mod-Alt-Enter',
            run: () => {
              toggleMultiDbRef.current();
              return true;
            },
          },
          {
            key: 'Mod-/',
            run: () => {
              toggleCommentRef.current();
              return true;
            },
          },
          {
            key: 'Mod-k',
            run: (view) => {
              const store = getWorkspaceStore().getState();
              const sel = view.state.selection.main;
              const selected =
                sel.to > sel.from ? view.state.doc.sliceString(sel.from, sel.to).trim() : '';
              if (selected) {
                store.openAiWithContext({ sql: selected, label: 'Selected SQL' });
              } else {
                store.toggleAiSidebar();
              }
              return true;
            },
          },
          ...closeBracketsKeymap,
          ...searchKeymap,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.inputHandler.of((view, from, to, text) => {
          if (text === ';' && from === to && getWorkspaceStore().getState().autoFormatSql) {
            // Insert ';' normally first, then auto-format the completed statement
            queueMicrotask(() => {
              const currView = viewRef.current;
              if (!currView || currView !== view) return;
              const store = getWorkspaceStore().getState();
              if (!store.autoFormatSql) return;
              const docText = currView.state.doc.toString();
              const cursor = currView.state.selection.main.head;
              const stmts = extractSqlStatementsWithRanges(docText, activeDialectRef.current);
              const hit = findStatementAtOffset(stmts, Math.max(0, cursor - 1), docText);
              if (hit && /\s/.test(hit.sql.trim())) {
                const formatted = formatSql(hit.sql, {
                  style: store.sqlFormatStyle,
                  dialect: activeDialectRef.current,
                });
                if (formatted !== hit.sql) {
                  currView.dispatch({
                    changes: { from: hit.from, to: hit.to, insert: formatted },
                    selection: { anchor: hit.from + formatted.length },
                  });
                }
              }
            });
          }
          return false;
        }),
        createSqlCompletionSoftSpaceExtension(),
        createSchemaObjectHoverExtension(activeTabIdRef),
        EditorView.domEventHandlers({
          mousemove(event, view) {
            if (!(event.ctrlKey || event.metaKey)) {
              if (view.contentDOM.style.cursor === 'pointer') {
                view.contentDOM.style.cursor = '';
              }
              return false;
            }
            const hit = resolveSchemaObjectAtCoords(view, event.clientX, event.clientY, activeTabIdRef.current);
            view.contentDOM.style.cursor = hit ? 'pointer' : '';
            return false;
          },
          keyup(event, view) {
            if (!(event.ctrlKey || event.metaKey) && view.contentDOM.style.cursor === 'pointer') {
              view.contentDOM.style.cursor = '';
            }
            return false;
          },
          mouseleave(_event, view) {
            if (view.contentDOM.style.cursor === 'pointer') {
              view.contentDOM.style.cursor = '';
            }
            return false;
          },
          blur(_event, view) {
            if (view.contentDOM.style.cursor === 'pointer') {
              view.contentDOM.style.cursor = '';
            }
            return false;
          },
          mousedown(event, view) {
            if (!(event.ctrlKey || event.metaKey) || event.button !== 0) {
              return false;
            }
            const hit = resolveSchemaObjectAtCoords(view, event.clientX, event.clientY, activeTabIdRef.current);
            if (hit) {
              event.preventDefault();
              getWorkspaceStore().getState().openObjectTab({
                connectionId: hit.connectionId,
                database: hit.database,
                schema: hit.obj.schema,
                name: hit.obj.name,
                objectKind: hit.obj.kind,
              });
              return true;
            }
            return false;
          },
          contextmenu(event, view) {
            event.preventDefault();
            const docText = view.state.doc.toString();
            const sel = view.state.selection.main;
            if (sel.to > sel.from && docText.slice(sel.from, sel.to).trim().length > 0) {
              setCtxMenu({
                open: true,
                x: event.clientX,
                y: event.clientY,
                from: sel.from,
                to: sel.to,
                hasSelection: true,
                targetSql: docText.slice(sel.from, sel.to),
              });
              return true;
            }

            const clickedPos =
              view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? sel.head;
            if (clickedPos !== sel.head) {
              view.dispatch({ selection: { anchor: clickedPos } });
            }
            const stmts = extractSqlStatementsWithRanges(docText, activeDialectRef.current);
            const hit = findStatementAtOffset(stmts, clickedPos, docText);
            const from = hit ? hit.from : 0;
            const to = hit ? hit.to : docText.length;
            setCtxMenu({
              open: true,
              x: event.clientX,
              y: event.clientY,
              from,
              to,
              hasSelection: false,
              targetSql: docText.slice(from, to),
            });
            return true;
          },
          paste(event, view) {
            const store = getWorkspaceStore().getState();
            if (!store.autoFormatSql) return false;
            const clip = event.clipboardData?.getData('text/plain');
            if (
              !clip ||
              !/\b(?:SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER)\b/i.test(clip) ||
              clip.trim().split(/\s+/).length < 4
            ) {
              return false;
            }
            event.preventDefault();
            const formatted = formatSql(clip, {
              style: store.sqlFormatStyle,
              dialect: activeDialectRef.current,
            });
            const sel = view.state.selection.main;
            view.dispatch({
              changes: { from: sel.from, to: sel.to, insert: formatted },
              selection: { anchor: sel.from + formatted.length },
            });
            return true;
          },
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
    ];

    let startState: EditorState;
    if (canRestoreSession && cachedSession) {
      try {
        startState = EditorState.fromJSON(
          {
            doc: cachedSession.doc,
            selection: {
              main: 0,
              ranges: [
                {
                  anchor: cachedSession.selection.anchor,
                  head: cachedSession.selection.head,
                },
              ],
            },
            history: cachedSession.history,
          },
          { extensions },
          { history: historyField }
        );
      } catch {
        startState = EditorState.create({ doc: activeTab.sql, extensions });
      }
    } else {
      startState = EditorState.create({ doc: activeTab.sql, extensions });
    }

    const host = containerRef.current;
    const view = new EditorView({
      state: startState,
      parent: host,
    });
    viewRef.current = view;

    let lastScrollTop = 0;
    let lastScrollLeft = 0;
    const onEditorScroll = (): void => {
      lastScrollTop = view.scrollDOM.scrollTop;
      lastScrollLeft = view.scrollDOM.scrollLeft;
    };
    view.scrollDOM.addEventListener('scroll', onEditorScroll, { passive: true });

    if (canRestoreSession && cachedSession) {
      const targetTop = cachedSession.scrollTop;
      const targetLeft = cachedSession.scrollLeft;
      const targetHead = cachedSession.selection.head;
      lastScrollTop = targetTop;
      lastScrollLeft = targetLeft;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (viewRef.current !== view) return;
          if (targetTop > 0 || targetLeft > 0) {
            view.scrollDOM.scrollTop = targetTop;
            view.scrollDOM.scrollLeft = targetLeft;
          } else if (targetHead > 0) {
            view.dispatch({
              effects: EditorView.scrollIntoView(targetHead, { y: 'center' }),
            });
          }
          view.focus();
        });
      });
    }

    let prevHeight = host.clientHeight;
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        const nextHeight = entry?.contentRect.height ?? host.clientHeight;
        if (prevHeight > 0 && nextHeight > 0 && nextHeight < prevHeight) {
          const head = view.state.selection.main.head;
          const coords = view.coordsAtPos(head);
          const scrollerRect = view.scrollDOM.getBoundingClientRect();
          if (!coords || coords.bottom > scrollerRect.bottom - 8) {
            requestAnimationFrame(() => {
              if (viewRef.current === view) {
                view.dispatch({
                  effects: EditorView.scrollIntoView(head, { y: 'nearest', yMargin: 12 }),
                });
              }
            });
          }
        }
        if (nextHeight > 0) {
          prevHeight = nextHeight;
        }
      });
      resizeObserver.observe(host);
    }

    const currentTabId = activeTab.id;
    return () => {
      const mainSel = view.state.selection.main;
      const serialized = view.state.toJSON({ history: historyField }) as { history?: unknown };
      if (tabEditorSessionCache.size >= MAX_TAB_EDITOR_CACHE && !tabEditorSessionCache.has(currentTabId)) {
        const oldestKey = tabEditorSessionCache.keys().next().value;
        if (oldestKey !== undefined) tabEditorSessionCache.delete(oldestKey);
      }
      tabEditorSessionCache.set(currentTabId, {
        doc: view.state.doc.toString(),
        selection: { anchor: mainSel.anchor, head: mainSel.head },
        history: serialized.history,
        scrollTop: view.scrollDOM.scrollTop || lastScrollTop,
        scrollLeft: view.scrollDOM.scrollLeft || lastScrollLeft,
      });
      view.scrollDOM.removeEventListener('scroll', onEditorScroll);
      resizeObserver?.disconnect();
      view.destroy();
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
        diagCompartment.current.reconfigure(buildLiveDiagExtension()),
      ],
    });
  }, [
    activeBundle,
    activeConn?.dialect,
    activeConn?.id,
    availableDbs,
    buildLiveDiagExtension,
    buildPlayGutterExtension,
    databasesByConn,
    effectiveDb,
    language,
    schemaBundles,
  ]);

  useEffect(() => {
    if (!viewRef.current) return;
    viewRef.current.dispatch({
      effects: themeCompartment.current.reconfigure(isDarkTheme ? oneDark : []),
    });
  }, [isDarkTheme]);

  useEffect(() => {
    if (!viewRef.current) return;
    viewRef.current.dispatch({
      effects: [
        indentCompartment.current.reconfigure([
          indentUnit.of(' '.repeat(editorTabSize)),
          EditorState.tabSize.of(editorTabSize),
        ]),
        wordWrapCompartment.current.reconfigure(editorWordWrap ? EditorView.lineWrapping : []),
        closeBracketsCompartment.current.reconfigure(
          editorAutoCloseBrackets
            ? [
                closeBrackets(),
                EditorState.languageData.of(() => [
                  { closeBrackets: { brackets: ['(', '[', '{', "'", '"', '`'] } },
                ]),
              ]
            : []
        ),
      ],
    });
  }, [editorTabSize, editorWordWrap, editorAutoCloseBrackets]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !activeTab) return;
    const currentText = view.state.doc.toString();
    if (currentText !== activeTab.sql) {
      const nextAnchor = Math.min(view.state.selection.main.head, activeTab.sql.length);
      view.dispatch({
        changes: { from: 0, to: currentText.length, insert: activeTab.sql },
        selection: { anchor: nextAnchor },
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

  const formatStyleItems: Array<{ id: SqlFormatStyle; title: string; desc: string }> = [
    { id: 'standard', title: t.formatStyleStandard, desc: t.formatStyleStandardDesc },
    { id: 'compact', title: t.formatStyleCompact, desc: t.formatStyleCompactDesc },
    { id: 'river', title: t.formatStyleRiver, desc: t.formatStyleRiverDesc },
  ];

  return (
    <section className="flex h-full flex-col overflow-hidden" aria-label="SQL Query Editor">
      <div
        ref={toolbarRef}
        className="flex h-9 shrink-0 flex-nowrap items-center justify-between gap-2 border-b px-2.5"
        style={{
          backgroundColor: 'var(--bg-app)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex shrink-0 items-center gap-1">
          <ToolbarHoverTip label={primaryRunLabel} shortcut="F5 / Ctrl+Enter">
            <button
              type="button"
              aria-label={primaryRunLabel}
              disabled={activeTab.isRunning || !activeTab.connectionId}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => executeFromEditor('smart')}
              className="dbvolt-btn-run flex h-7 w-8 items-center justify-center rounded-md disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
            </button>
          </ToolbarHoverTip>

          <ToolbarHoverTip label={t.runInNewResultTab} shortcut="Ctrl+\">
            <button
              type="button"
              aria-label={t.runInNewResultTab}
              disabled={activeTab.isRunning || !activeTab.connectionId}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => executeFromEditor('smart', undefined, { inNewResultTab: true })}
              className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <PlusSquare className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
            </button>
          </ToolbarHoverTip>

          <ToolbarHoverTip label={t.runAllQueries} shortcut="Shift+F5">
            <button
              type="button"
              aria-label={t.runAllQueries}
              disabled={activeTab.isRunning || !activeTab.connectionId}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => executeFromEditor('all')}
              className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <FastForward className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
            </button>
          </ToolbarHoverTip>

          <ToolbarHoverTip label={t.multiDbRunBtn} shortcut="Ctrl+Alt+Enter">
            <button
              ref={multiDbBtnRef}
              type="button"
              aria-label={t.multiDbRunBtn}
              aria-expanded={multiDbOpen}
              disabled={activeTab.isRunning || connections.length === 0}
              onMouseDown={(e) => e.preventDefault()}
              onClick={toggleMultiDbPopover}
              className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              style={{
                backgroundColor: multiDbOpen ? 'var(--accent-soft)' : 'var(--bg-control)',
                border: `1px solid ${
                  multiDbOpen ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
                }`,
                color: 'var(--text-secondary)',
              }}
            >
              <GitCompareArrows className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
            </button>
          </ToolbarHoverTip>

          {activeTab.isRunning && (
            <div className="flex items-center gap-1">
              <LiveQueryTimer
                running={activeTab.isRunning}
                startedAt={activeTab.runStartedAt}
                compact
              />
              <ToolbarHoverTip label={t.cancelQuery}>
                <button
                  type="button"
                  aria-label={t.cancelQuery}
                  onClick={() => void cancelTabQuery(activeTab.id)}
                  className="flex h-7 w-7 items-center justify-center rounded-md transition-colors"
                  style={{
                    backgroundColor: 'rgba(248, 113, 113, 0.14)',
                    border: '1px solid rgba(248, 113, 113, 0.3)',
                    color: 'var(--status-err)',
                  }}
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              </ToolbarHoverTip>
            </div>
          )}

          <ToolbarHoverTip label={t.explainPlanBtn}>
            <button
              type="button"
              disabled={activeTab.isRunning || !activeTab.connectionId}
              aria-label={t.explainPlanBtn}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void getWorkspaceStore().getState().explainTabQuery(activeTab.id)}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-45"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <GitBranch className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
              {toolbarDensity === 'wide' && <span>{t.explainPlanBtn}</span>}
            </button>
          </ToolbarHoverTip>

          <ToolbarHoverTip label={t.aiAskBtn} shortcut="Ctrl+K">
            <button
              type="button"
              aria-label={t.aiAskBtn}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => getWorkspaceStore().getState().toggleAiSidebar()}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: '#fbbf24',
              }}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              {toolbarDensity === 'wide' && <span>{t.aiAskBtn}</span>}
            </button>
          </ToolbarHoverTip>

          {activeTab.hasOpenTransaction && !activeTab.isRunning && (
            <div className="ml-1 flex shrink-0 items-center gap-1">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  void getWorkspaceStore().getState().runTabQuery(activeTab.id, {
                    overrideSql: 'COMMIT;',
                    overrideTitle: 'COMMIT',
                    bypassSafetyGuard: true,
                  })
                }
                title="COMMIT;"
                className="dbvolt-btn-run flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold"
              >
                <Check className="h-3 w-3" />
                {toolbarDensity !== 'compact' && <span>{t.commitTxBtn}</span>}
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  void getWorkspaceStore().getState().runTabQuery(activeTab.id, {
                    overrideSql: 'ROLLBACK;',
                    overrideTitle: 'ROLLBACK',
                    bypassSafetyGuard: true,
                  })
                }
                title="ROLLBACK;"
                className="dbvolt-btn-danger flex h-7 items-center rounded-md px-2 text-[11px] font-semibold"
              >
                {toolbarDensity !== 'compact' ? t.rollbackTxBtn : 'RB'}
              </button>
            </div>
          )}

          <span
            className="mx-1 h-4 w-px shrink-0"
            style={{ backgroundColor: 'var(--border-hairline)' }}
          />

          <CustomSelect
            variant="ghost"
            className="shrink-0"
            maxWidth={
              toolbarDensity === 'wide'
                ? '200px'
                : toolbarDensity === 'medium'
                  ? '140px'
                  : '92px'
            }
            value={activeTab.connectionId ?? ''}
            options={connectionOptions}
            placeholder={t.selectConnectionPlaceholder}
            ariaLabel="Target connection"
            icon={<Server className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />}
            onChange={(val) => void updateTabTarget(activeTab.id, val || null)}
          />

          {activeConn && activeConn.dialect !== 'sqlite' && (
            <>
              <span className="shrink-0 text-xs select-none" style={{ color: 'var(--text-muted)' }}>
                /
              </span>
              <CustomSelect
                variant="ghost"
                className="shrink-0"
                maxWidth={
                  toolbarDensity === 'wide'
                    ? '190px'
                    : toolbarDensity === 'medium'
                      ? '132px'
                      : '88px'
                }
                value={effectiveDb || activeTab.database || ''}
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
              className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <RefreshCw className={`h-3 w-3 ${isIndexingSchema ? 'animate-spin' : ''}`} />
              {activeBundle && toolbarDensity !== 'compact' && (
                <span className="font-mono-tabular">
                  {activeBundle.objects.length}
                </span>
              )}
            </button>
          )}

          {targetConnError && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (!activeConn) return;
                if (activeConn.dialect !== 'sqlite') {
                  void loadDatabases(activeConn.id, true);
                }
                if (effectiveDb) {
                  void loadSchemaBundle(activeConn.id, effectiveDb, true);
                }
              }}
              title={targetConnError}
              className="ml-1 flex h-6 max-w-[210px] items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:opacity-90"
              style={{
                backgroundColor: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                color: 'var(--status-err)',
              }}
            >
              <AlertCircle className="h-3 w-3 shrink-0" />
              <span className="truncate">{targetConnError}</span>
            </button>
          )}

          {hasUnsavedTabChanges(activeTab) && (
            <ToolbarHoverTip
              label={
                activeTab.isDirty
                  ? t.unsavedBadge
                  : language === 'id'
                    ? 'Edit grid hasil belum disimpan'
                    : 'Pending result grid edits'
              }
              shortcut={activeTab.isDirty ? 'Ctrl+S' : undefined}
            >
              <button
                type="button"
                aria-label={t.unsavedBadge}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void triggerPrimarySave(activeTab.id)}
                className="ml-1 flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium transition-colors hover:opacity-90"
                style={{
                  backgroundColor: 'rgba(251, 191, 36, 0.14)',
                  border: '1px solid rgba(251, 191, 36, 0.35)',
                  color: 'var(--status-warn)',
                }}
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
                {toolbarDensity === 'wide' && (
                  <span>
                    {activeTab.isDirty
                      ? t.unsavedBadge
                      : language === 'id'
                        ? 'Grid Unsaved'
                        : 'Grid Unsaved'}
                  </span>
                )}
              </button>
            </ToolbarHoverTip>
          )}

          {liveDiagnostics.length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const view = viewRef.current;
                if (!view || liveDiagnostics.length === 0) return;
                const target = liveDiagnostics[diagCycleIdx % liveDiagnostics.length];
                setDiagCycleIdx((i) => i + 1);
                view.dispatch({
                  selection: { anchor: target.from, head: target.to },
                  effects: EditorView.scrollIntoView(target.from, { y: 'center' }),
                });
                view.focus();
              }}
              title={liveDiagnostics[0].message}
              className="ml-1 flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors hover:opacity-90"
              style={{
                backgroundColor: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                color: 'var(--status-err)',
              }}
            >
              <AlertCircle className="h-3 w-3 shrink-0" />
              <span className="font-mono-tabular">
                {toolbarDensity === 'compact'
                  ? `${liveDiagnostics.length} · L${liveDiagnostics[0].line}`
                  : `${liveDiagnostics.length} ${
                      liveDiagnostics.length === 1 ? t.sqlIssueSingular : t.sqlIssuePlural
                    } · ${t.lineLabel} ${liveDiagnostics[0].line}`}
              </span>
            </button>
          )}
        </div>

        <div className="relative z-30 flex shrink-0 items-center gap-1.5">
          <ToolbarHoverTip label={t.findInEditorTooltip} shortcut="Ctrl+F">
            <button
              type="button"
              aria-label={t.findInEditorTooltip}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const view = viewRef.current;
                if (view) {
                  openSearchPanel(view);
                  view.focus();
                }
              }}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
            </button>
          </ToolbarHoverTip>

          {/* Split SQL Format Button + Style & Auto-Format Popover */}
          <div ref={formatMenuRef} className="relative flex items-center">

            <div
              className="flex h-7 items-center overflow-hidden rounded-md"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <ToolbarHoverTip label={t.formatSqlBtn} shortcut="Ctrl+Shift+F">
                <button
                  type="button"
                  aria-label={t.formatSqlBtn}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => formatEditorSql()}
                  className="flex h-7 items-center gap-1 px-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Sparkles
                    className="h-3 w-3 shrink-0"
                    style={{ color: autoFormatSql ? 'var(--status-ok)' : 'var(--accent-text)' }}
                  />
                  {toolbarDensity !== 'compact' && <span>{t.formatSqlBtn}</span>}
                  {autoFormatSql && (
                    <span
                      className="rounded px-1 font-mono-tabular text-[9px] font-bold"
                      style={{
                        backgroundColor: 'rgba(52, 211, 153, 0.16)',
                        color: 'var(--status-ok)',
                      }}
                    >
                      AUTO
                    </span>
                  )}
                </button>
              </ToolbarHoverTip>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={formatMenuOpen}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setFormatMenuOpen((v) => !v)}
                className="flex h-full items-center border-l px-1.5 transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                <ChevronDown className="h-3 w-3" />
              </button>
            </div>

            {formatMenuOpen && (
              <div
                role="menu"
                className="absolute top-full right-0 z-50 mt-1.5 w-72 rounded-xl p-2 shadow-2xl"
                style={{
                  backgroundColor: 'var(--bg-popover)',
                  border: '1px solid var(--border-popover)',
                }}
              >
                <div
                  className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.formatStyleSection}
                </div>

                <div className="space-y-0.5">
                  {formatStyleItems.map((item) => {
                    const selected = sqlFormatStyle === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setSqlFormatStyle(item.id);
                          formatEditorSql(item.id);
                          setFormatMenuOpen(false);
                        }}
                        className="flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          backgroundColor: selected ? 'var(--accent-soft)' : undefined,
                        }}
                      >
                        <div>
                          <div
                            className="text-xs font-medium"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {item.title}
                          </div>
                          <div
                            className="text-[10.5px] leading-snug"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {item.desc}
                          </div>
                        </div>
                        {selected && (
                          <Check
                            className="mt-0.5 h-3.5 w-3.5 shrink-0"
                            style={{ color: 'var(--accent-text)' }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="my-1.5 h-px"
                  style={{ backgroundColor: 'var(--border-hairline)' }}
                />

                {/* Auto-Format Switch */}
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={autoFormatSql}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setAutoFormatSql(!autoFormatSql)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                      {t.autoFormatSqlToggle}
                    </div>
                    <div
                      className="text-[10.5px] leading-snug"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t.autoFormatSqlHint}
                    </div>
                  </div>
                  <span
                    className="relative inline-flex h-4 w-8 shrink-0 items-center rounded-full transition-colors"
                    style={{
                      backgroundColor: autoFormatSql ? 'var(--accent)' : 'var(--bg-hover)',
                    }}
                  >
                    <span
                      className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                        autoFormatSql ? 'translate-x-4' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                </button>

                {/* Auto-Alias Switch */}
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={autoAliasTables}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setAutoAliasTables(!autoAliasTables)}
                  className="mt-0.5 flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                      {t.autoAliasToggle}
                    </div>
                    <div
                      className="text-[10.5px] leading-snug"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t.autoAliasHint}
                    </div>
                  </div>
                  <span
                    className="relative inline-flex h-4 w-8 shrink-0 items-center rounded-full transition-colors"
                    style={{
                      backgroundColor: autoAliasTables ? 'var(--accent)' : 'var(--bg-hover)',
                    }}
                  >
                    <span
                      className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                        autoAliasTables ? 'translate-x-4' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                </button>
              </div>
            )}
          </div>

          {activeTab.resultsHidden && activeTab.result && (
            <button
              type="button"
              onClick={() => setTabResultsHidden(activeTab.id, false)}
              title={`${t.showResultsBtn} (Ctrl+R)`}
              aria-label={t.showResultsBtn}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--accent-text)',
              }}
            >
              <PanelBottomOpen className="h-3.5 w-3.5 shrink-0" />
              {toolbarDensity === 'wide' && <span>{t.showResultsBtn}</span>}
            </button>
          )}

          <RowLimitControl
            value={activeTab.rowLimit}
            compact={toolbarDensity === 'compact'}
            labelPrefix={toolbarDensity === 'wide' ? t.rowLimitLabel : undefined}
            rowsUnit={t.rowsUnit}
            noLimitLabel={t.noLimit}
            customPlaceholder={t.customRowLimitPlaceholder}
            applyLabel={t.applyRowLimitBtn}
            ariaLabel={t.rowLimitLabel}
            onChange={(next) => updateTabRowLimit(activeTab.id, next)}
          />
        </div>
      </div>

      <div ref={containerRef} className="min-h-0 flex-1 overflow-auto pt-1" />

      {copiedCodeToast && (
        <div
          role="status"
          className="dbvolt-pane-enter pointer-events-none fixed right-5 bottom-5 z-[120] flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium shadow-xl"
          style={{
            backgroundColor: 'var(--bg-popover)',
            border: '1px solid var(--btn-run-border)',
            color: 'var(--btn-run-fg)',
          }}
        >
          <Check className="h-3.5 w-3.5" />
          <span>{copiedCodeToast}</span>
        </div>
      )}

      <SqlEditorContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        hasSelection={ctxMenu.hasSelection}
        canRun={!activeTab.isRunning && Boolean(activeTab.connectionId)}
        targetSql={ctxMenu.targetSql}
        t={t}
        onClose={() => setCtxMenu((prev) => ({ ...prev, open: false }))}
        onRunSmart={() => executeFromEditor('smart')}
        onRunInNewResultTab={() => executeFromEditor('smart', undefined, { inNewResultTab: true })}
        onRunMultiDb={toggleMultiDbPopover}
        onRunRowCount={() => {
          const countSql = wrapSqlAsCountQuery(ctxMenu.targetSql);
          if (!countSql) return;
          void getWorkspaceStore().getState().runTabQuery(activeTab.id, {
            inNewResultTab: true,
            overrideSql: countSql,
            overrideTitle: 'COUNT(*)',
          });
        }}
        onShowDiagram={() => {
          getWorkspaceStore().getState().openDiagramTab({
            mode: 'query',
            connectionId: activeTab.connectionId,
            database: activeTab.database,
            sql: ctxMenu.targetSql,
            title: `Diagram: ${activeTab.title.replace(/\.sql$/i, '')}`,
          });
        }}
        canOpenInBuilder={
          ctxMenu.open &&
          Boolean(activeTab.connectionId) &&
          canOpenAsVisualQuery(ctxMenu.targetSql, activeDialectRef.current)
        }
        onOpenInBuilder={() => {
          getWorkspaceStore().getState().openVisualQueryBuilderModal({
            connectionId: activeTab.connectionId ?? undefined,
            database: effectiveDb || activeTab.database || undefined,
            source: { tabId: activeTab.id, from: ctxMenu.from, sql: ctxMenu.targetSql },
          });
        }}
        onExplainPlan={() => {
          void getWorkspaceStore().getState().explainTabQuery(activeTab.id, {
            explicitSql: ctxMenu.targetSql,
          });
        }}
        onAskAi={() => {
          const store = getWorkspaceStore().getState();
          if (ctxMenu.targetSql.trim()) {
            store.openAiWithContext({
              sql: ctxMenu.targetSql.trim(),
              label: ctxMenu.hasSelection ? 'Selected SQL' : 'Query Statement',
              database: effectiveDb || activeTab.database,
            });
          } else {
            store.setAiSidebarOpen(true);
          }
        }}
        onCut={() => {
          const view = viewRef.current;
          if (!view || !ctxMenu.hasSelection) return;
          void navigator.clipboard.writeText(ctxMenu.targetSql).catch(() => undefined);
          view.dispatch({
            changes: { from: ctxMenu.from, to: ctxMenu.to, insert: '' },
            selection: { anchor: ctxMenu.from },
          });
          view.focus();
        }}
        onCopyRaw={() => {
          void navigator.clipboard.writeText(ctxMenu.targetSql).catch(() => undefined);
          viewRef.current?.focus();
        }}
        onCopyAsCode={(target, generated) => {
          void navigator.clipboard.writeText(generated).catch(() => undefined);
          setCopiedCodeToast(`${t.editorCtxCopiedCodeToast} (${target.toUpperCase()})`);
          setTimeout(() => setCopiedCodeToast(null), 1800);
          viewRef.current?.focus();
        }}
        onPaste={() => {
          void navigator.clipboard
            .readText()
            .then((clip) => {
              const view = viewRef.current;
              if (!view || !clip) return;
              const sel = view.state.selection.main;
              const store = getWorkspaceStore().getState();
              const toInsert =
                store.autoFormatSql &&
                /\b(?:SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER)\b/i.test(clip) &&
                clip.trim().split(/\s+/).length >= 4
                  ? formatSql(clip, {
                      style: store.sqlFormatStyle,
                      dialect: activeDialectRef.current,
                    })
                  : clip;
              view.dispatch({
                changes: { from: sel.from, to: sel.to, insert: toInsert },
                selection: { anchor: sel.from + toInsert.length },
              });
              view.focus();
            })
            .catch(() => undefined);
        }}
        onFormat={() => formatEditorSql()}
        onToggleComment={() =>
          toggleEditorLineComments(
            ctxMenu.hasSelection ? { from: ctxMenu.from, to: ctxMenu.to } : undefined
          )
        }
        onUppercaseKeywords={() =>
          transformRangeWith({ from: ctxMenu.from, to: ctxMenu.to }, uppercaseSqlKeywords)
        }
        onOpenInNewTab={() => {
          openNewTab({
            connectionId: activeTab.connectionId,
            database: effectiveDb || activeTab.database,
            sql: `${ctxMenu.targetSql.trim()}\n`,
          });
        }}
        onSaveToVault={() => {
          if (ctxMenu.hasSelection && ctxMenu.targetSql.trim() !== activeTab.sql.trim()) {
            const newId = openNewTab({
              connectionId: activeTab.connectionId,
              database: effectiveDb || activeTab.database,
              sql: `${ctxMenu.targetSql.trim()}\n`,
            });
            openSaveToVaultModal(newId);
          } else {
            openSaveToVaultModal(activeTab.id);
          }
        }}
      />

      <MultiDbRunPopover
        open={multiDbOpen}
        anchorRect={multiDbAnchor}
        connections={connections}
        databasesByConn={databasesByConn}
        explorerLoading={explorerLoading}
        disconnectedConnectionIds={disconnectedConnectionIds}
        activeConnectionId={activeTab.connectionId}
        activeDatabase={effectiveDb || activeTab.database || ''}
        sqlToInspect={
          hasSelection && activeTab.selection
            ? activeTab.sql.slice(activeTab.selection.from, activeTab.selection.to)
            : activeTab.sql
        }
        initialTargets={multiTargetsByTab[activeTab.id] ?? []}
        t={t}
        onLoadDatabases={(connId) => void loadDatabases(connId, true)}
        onClose={() => setMultiDbOpen(false)}
        onExecuteTargets={executeMultiDbTargets}
      />

      <QueryParametersModal
        open={paramPrompt !== null}
        sql={paramPrompt?.sql ?? ''}
        params={paramPrompt?.params ?? []}
        initialValues={lastParamValuesRef.current}
        language={language}
        onClose={() => setParamPrompt(null)}
        onExecute={(vals, substitutedSql) => {
          lastParamValuesRef.current = { ...lastParamValuesRef.current, ...vals };
          const pending = paramPrompt;
          setParamPrompt(null);
          if (!pending) return;
          void getWorkspaceStore().getState().runTabQuery(pending.tabId, {
            mode: 'smart',
            overrideSql: substitutedSql,
            overrideStartLine: pending.startLine,
            inNewResultTab: pending.inNewResultTab,
          });
        }}
      />
    </section>
  );
}
