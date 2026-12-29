import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  CornerDownLeft,
  FilePlus2,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  Replace,
  Search,
  Table2,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import {
  allocateTableAlias,
  buildVisualQuerySql,
  buildVisualUpdatePreviewSql,
  isUpdateAssignmentReady,
  suggestAutoJoins,
  type VisualJoinType,
  type VisualQueryColumn,
  type VisualQueryJoin,
  type VisualQueryMode,
  type VisualQueryOrder,
  type VisualQueryTable,
  type VisualQueryWhere,
  type VisualSetValueMode,
  type VisualUpdateAssignment,
  type VisualWhereOp,
} from '../../../shared/visual-query-builder';
import {
  parseSqlToVisualQuery,
  type VisualParseProblem,
} from '../../../shared/sql-to-visual-query';
import type { SchemaBundleObject } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';
import { useDatabaseTargetPicker } from '../utils/use-database-target-picker';

const WHERE_OPS: VisualWhereOp[] = [
  '=',
  '!=',
  '>',
  '<',
  '>=',
  '<=',
  'LIKE',
  'IN',
  'IS NULL',
  'IS NOT NULL',
];

export function VisualQueryBuilderModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.visualQueryBuilderModal);
  const closeModal = useWorkspaceStore((s) => s.closeVisualQueryBuilderModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const insertSqlIntoActiveTab = useWorkspaceStore((s) => s.insertSqlIntoActiveTab);
  const replaceSqlInTab = useWorkspaceStore((s) => s.replaceSqlInTab);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const language = useWorkspaceStore((s) => s.language);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  const {
    connId,
    setConnId,
    setDbName,
    conn,
    dbs,
    effectiveDb,
    bundle,
  } = useDatabaseTargetPicker({
    open: modal.open,
    initialConnectionId: modal.connectionId || undefined,
    initialDatabase: modal.database || undefined,
  });

  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(false);

  const [queryMode, setQueryMode] = useState<VisualQueryMode>('select');
  const [canvasTables, setCanvasTables] = useState<VisualQueryTable[]>([]);
  const [selectedCols, setSelectedCols] = useState<VisualQueryColumn[]>([]);
  const [joins, setJoins] = useState<VisualQueryJoin[]>([]);
  const [wheres, setWheres] = useState<VisualQueryWhere[]>([]);
  const [orders, setOrders] = useState<VisualQueryOrder[]>([]);
  const [limit, setLimit] = useState<number | null>(100);
  const [updateTargetTableId, setUpdateTargetTableId] = useState<string>('');
  const [updateAssignments, setUpdateAssignments] = useState<VisualUpdateAssignment[]>([]);
  const [clauseTab, setClauseTab] = useState<'set' | 'joins' | 'where' | 'order'>('joins');
  const [copiedSql, setCopiedSql] = useState(false);

  const dialect = conn?.dialect ?? 'mssql';

  const source = modal.source;
  const [sourceState, setSourceState] = useState<'pending' | 'loaded' | 'failed'>('pending');
  const [sourceNote, setSourceNote] = useState<VisualParseProblem | null>(null);

  useEffect(() => {
    if (!source || !bundle || sourceState !== 'pending') return;
    const parsed = parseSqlToVisualQuery(source.sql, dialect, bundle);
    if (!parsed.ok) {
      setSourceNote(parsed.reason);
      setSourceState('failed');
      return;
    }
    const { spec } = parsed;
    setQueryMode(spec.mode ?? 'select');
    setCanvasTables(spec.tables);
    setSelectedCols(spec.selectedColumns);
    setJoins(spec.joins);
    setWheres(spec.wheres);
    setOrders(spec.orders);
    setLimit(spec.limit ?? null);
    setUpdateTargetTableId(spec.updateTargetTableId ?? '');
    setUpdateAssignments(spec.updateAssignments ?? []);
    setClauseTab(spec.mode === 'update' ? 'set' : spec.joins.length > 0 ? 'joins' : 'where');
    if (parsed.droppedComments) {
      setSourceNote({
        en: 'Comments inside the query are not kept if you replace the original.',
        id: 'Komentar di dalam query tidak ikut tersimpan jika query asli diganti.',
      });
    }
    setSourceState('loaded');
  }, [source, bundle, dialect, sourceState]);

  useEffect(() => {
    if (!modal.open || !connId || !effectiveDb || bundle) return;
    setLoading(true);
    void loadSchemaBundle(connId, effectiveDb)
      .catch((err: unknown) => {
        if (!source) return;
        const detail = err instanceof Error ? err.message : String(err);
        setSourceNote({
          en: `Could not read the tables of this database: ${detail}`,
          id: `Daftar tabel database ini tidak bisa dibaca: ${detail}`,
        });
      })
      .finally(() => setLoading(false));
  }, [modal.open, connId, effectiveDb, bundle, loadSchemaBundle]);

  const catalogObjects = useMemo(() => {
    const objs = (bundle?.objects ?? []).filter((o) => o.kind === 'table' || o.kind === 'view');
    const q = searchText.trim().toLowerCase();
    if (!q) return objs;
    return objs.filter((o) => `${o.schema}.${o.name}`.toLowerCase().includes(q));
  }, [bundle, searchText]);

  const getObjectForCanvasTable = (
    tbl: VisualQueryTable
  ): Pick<SchemaBundleObject, 'columns'> | undefined => {
    if (tbl.subquery) {
      return {
        columns: tbl.subquery.columns.map((name) => ({
          name,
          dataType: '',
          nullable: true,
          isPrimaryKey: false,
        })),
      };
    }
    return bundle?.objects.find(
      (o) =>
        o.schema.toLowerCase() === tbl.schema.toLowerCase() &&
        o.name.toLowerCase() === tbl.name.toLowerCase()
    );
  };

  const addTableToCanvas = (obj: SchemaBundleObject): void => {
    const used = new Set(canvasTables.map((t) => t.alias));
    const alias = allocateTableAlias(obj.name, used);
    const newTbl: VisualQueryTable = {
      id: `vq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      schema: obj.schema,
      name: obj.name,
      alias,
    };
    const autoJoins = suggestAutoJoins(newTbl, canvasTables, bundle);
    setCanvasTables((prev) => [...prev, newTbl]);
    if (autoJoins.length > 0) {
      setJoins((prev) => [...prev, ...autoJoins]);
    }
    const defaultCols = (obj.columns ?? []).slice(0, 6).map((c) => ({
      tableId: newTbl.id,
      column: c.name,
    }));
    if (defaultCols.length > 0) {
      setSelectedCols((prev) => [...prev, ...defaultCols]);
    }
  };

  const removeTableFromCanvas = (tableId: string): void => {
    setCanvasTables((prev) => prev.filter((t) => t.id !== tableId));
    setSelectedCols((prev) => prev.filter((c) => c.tableId !== tableId));
    setJoins((prev) => prev.filter((j) => j.leftTableId !== tableId && j.rightTableId !== tableId));
    setWheres((prev) => prev.filter((w) => w.tableId !== tableId));
    setOrders((prev) => prev.filter((o) => o.tableId !== tableId));
    // SET rows belong to the target table, so they must not carry over to the next one
    setUpdateAssignments((prev) =>
      tableId === effectiveUpdateTargetTable?.id
        ? []
        : prev.map((a) =>
            a.sourceTableId === tableId
              ? { ...a, sourceTableId: undefined, sourceColumn: undefined }
              : a
          )
    );
  };

  const toggleColumn = (tableId: string, column: string): void => {
    setSelectedCols((prev) => {
      const exists = prev.some((c) => c.tableId === tableId && c.column === column);
      if (exists) {
        return prev.filter((c) => !(c.tableId === tableId && c.column === column));
      }
      return [...prev, { tableId, column }];
    });
  };

  const allColsForSelect = useMemo(() => {
    const list: Array<{ tableId: string; alias: string; column: string }> = [];
    for (const tbl of canvasTables) {
      const obj = getObjectForCanvasTable(tbl);
      for (const col of obj?.columns ?? []) {
        list.push({ tableId: tbl.id, alias: tbl.alias, column: col.name });
      }
    }
    return list;
  }, [canvasTables, bundle]);

  const effectiveUpdateTargetTable = useMemo(
    () =>
      canvasTables.find((t) => t.id === updateTargetTableId) ??
      canvasTables.find((t) => !t.subquery) ??
      null,
    [canvasTables, updateTargetTableId]
  );

  const targetTableCols = useMemo(() => {
    if (!effectiveUpdateTargetTable) return [];
    return getObjectForCanvasTable(effectiveUpdateTargetTable)?.columns ?? [];
  }, [effectiveUpdateTargetTable, bundle]);

  const visualSpec = useMemo(
    () => ({
      dialect,
      mode: queryMode,
      tables: canvasTables,
      joins,
      selectedColumns: selectedCols,
      wheres,
      orders,
      limit,
      updateTargetTableId: effectiveUpdateTargetTable?.id,
      updateAssignments,
    }),
    [
      dialect,
      queryMode,
      canvasTables,
      joins,
      selectedCols,
      wheres,
      orders,
      limit,
      effectiveUpdateTargetTable?.id,
      updateAssignments,
    ]
  );

  const generatedSql = useMemo(() => buildVisualQuerySql(visualSpec), [visualSpec]);
  const previewImpactSql = useMemo(
    () => (queryMode === 'update' ? buildVisualUpdatePreviewSql(visualSpec) : ''),
    [queryMode, visualSpec]
  );

  // A loaded query can carry a limit that is not one of the presets
  const presets: Array<number | null> = [100, 500, 1000, null];
  const limitChoices = presets.includes(limit) ? presets : [limit, ...presets];

  const updateIncomplete =
    queryMode === 'update' &&
    (updateAssignments.length === 0 ||
      !updateAssignments.every((a) => isUpdateAssignmentReady(a, canvasTables)));

  if (!modal.open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Visual Query Builder"
      onClick={closeModal}
    >
      <div
        className="flex h-[88vh] w-[94vw] max-w-6xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-tabstrip)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-3">
            <Workflow className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">Visual Query Builder</h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {queryMode === 'update'
                  ? language === 'id'
                    ? 'Pilih tabel target, tambahkan JOIN, atur kolom SET & filter WHERE tanpa mengetik SQL.'
                    : 'Pick target table, configure JOINs, SET fields & WHERE filters visually.'
                  : language === 'id'
                    ? 'Pilih tabel, centang kolom, susun JOIN / WHERE / ORDER BY secara visual.'
                    : 'Pick tables, check columns, and build JOIN / WHERE / ORDER BY visually.'}
              </p>
            </div>
            <div
              className="ml-2 flex items-center gap-0.5 rounded-lg p-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {(
                [
                  { id: 'select', label: 'SELECT' },
                  { id: 'update', label: 'UPDATE' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setQueryMode(m.id);
                    if (m.id === 'update') {
                      setClauseTab('set');
                    } else if (clauseTab === 'set') {
                      setClauseTab('joins');
                    }
                  }}
                  className="rounded-md px-2.5 py-1 transition-colors"
                  style={{
                    backgroundColor:
                      queryMode === m.id ? 'var(--tab-active-bg)' : 'transparent',
                    color:
                      queryMode === m.id
                        ? m.id === 'update'
                          ? 'var(--status-warn)'
                          : 'var(--accent-text)'
                        : 'var(--text-muted)',
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {sourceNote && (
          <div
            role="status"
            className="border-b px-5 py-2 text-xs break-words"
            style={{ borderColor: 'var(--border-hairline)', color: 'var(--status-warn)' }}
          >
            {language === 'id' ? sourceNote.id : sourceNote.en}
          </div>
        )}

        {/* Main Workspace */}
        <div className="grid min-h-0 flex-1 grid-cols-[210px_minmax(0,1fr)] lg:grid-cols-[250px_minmax(0,1fr)]">
          {/* Left: Connection/DB + Table Picker */}
          <div
            className="flex min-h-0 flex-col border-r"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div
              className="space-y-1.5 border-b p-2.5 text-xs"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <select
                value={connId}
                onChange={(e) => {
                  setConnId(e.target.value);
                  setDbName('');
                  setCanvasTables([]);
                  setSelectedCols([]);
                  setJoins([]);
                  setWheres([]);
                  setOrders([]);
                  setUpdateAssignments([]);
                  setUpdateTargetTableId('');
                }}
                className="w-full rounded-lg px-2 py-1 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                {connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.dialect.toUpperCase()})
                  </option>
                ))}
              </select>

              <select
                value={effectiveDb}
                onChange={(e) => {
                  setDbName(e.target.value);
                  setCanvasTables([]);
                  setSelectedCols([]);
                  setJoins([]);
                  setWheres([]);
                  setOrders([]);
                  setUpdateAssignments([]);
                  setUpdateTargetTableId('');
                }}
                className="w-full rounded-lg px-2 py-1 font-mono text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                {dbs.length === 0 ? (
                  <option value={effectiveDb}>{effectiveDb || 'Select DB'}</option>
                ) : (
                  dbs.map((db) => (
                    <option key={db} value={db}>
                      {db}
                    </option>
                  ))
                )}
              </select>

              <div
                className="flex items-center gap-1.5 rounded-lg px-2 py-1"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={language === 'id' ? 'Cari tabel...' : 'Search tables...'}
                  className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2 text-xs">
              {loading ? (
                <div className="flex items-center justify-center py-8" style={{ color: 'var(--text-muted)' }}>
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              ) : (
                catalogObjects.map((obj) => (
                  <button
                    key={`${obj.schema}.${obj.name}`}
                    type="button"
                    onClick={() => addTableToCanvas(obj)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
                      <Table2 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                      <span className="truncate">
                        {obj.schema}.{obj.name}
                      </span>
                    </span>
                    <Plus className="h-3.5 w-3.5 shrink-0 opacity-60" />
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Right: Canvas + Clauses + Live SQL */}
          <div className="flex min-h-0 flex-col">
            {/* Table Cards Canvas */}
            <div
              className="min-h-0 flex-1 overflow-auto border-b p-3"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {canvasTables.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <Table2 className="mb-2 h-8 w-8 opacity-30" style={{ color: 'var(--accent-text)' }} />
                  <div className="text-xs font-medium">
                    {language === 'id'
                      ? 'Klik tabel di sebelah kiri untuk mulai menyusun query'
                      : 'Click a table on the left to start building your query'}
                  </div>
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {language === 'id'
                      ? 'Relasi Foreign Key antar tabel akan otomatis terdeteksi sebagai JOIN.'
                      : 'Foreign Key relationships between tables are auto-detected as JOINs.'}
                  </p>
                </div>
              ) : (
                <div className="flex flex-wrap items-start gap-3">
                  {canvasTables.map((tbl) => {
                    const obj = getObjectForCanvasTable(tbl);
                    const cols = obj?.columns ?? [];
                    return (
                      <div
                        key={tbl.id}
                        className="flex w-64 flex-col overflow-hidden rounded-xl border shadow-sm"
                        style={{
                          backgroundColor: 'var(--bg-panel)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      >
                        <div
                          className="flex items-center justify-between gap-2 border-b px-2.5 py-2 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-tabstrip)',
                            borderColor: 'var(--border-hairline)',
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-1.5 font-mono">
                            <span className="truncate font-semibold">
                              {tbl.subquery ? 'Subquery' : `${tbl.schema}.${tbl.name}`}
                            </span>
                            <span
                              className="shrink-0 rounded px-1 py-0.2 text-[10px]"
                              style={{
                                backgroundColor: 'var(--accent-soft)',
                                color: 'var(--accent-text)',
                              }}
                            >
                              {tbl.alias}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeTableFromCanvas(tbl.id)}
                            className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="max-h-48 space-y-0.5 overflow-y-auto p-1.5 text-[11px]">
                          {selectedCols.some((c) => c.tableId === tbl.id && c.column === '*') && (
                            <label className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 hover:bg-[var(--bg-hover)]">
                              <input
                                type="checkbox"
                                checked
                                onChange={() => toggleColumn(tbl.id, '*')}
                              />
                              <span className="font-mono">COUNT(*)</span>
                            </label>
                          )}
                          {cols.map((col) => {
                            const chosen = selectedCols.filter(
                              (c) => c.tableId === tbl.id && c.column === col.name
                            );
                            const checked = chosen.length > 0;
                            const aggregates = chosen.flatMap((c) => c.agg || []).join(', ');
                            return (
                              <label
                                key={col.name}
                                className="flex cursor-pointer items-center justify-between gap-1.5 rounded px-1.5 py-1 hover:bg-[var(--bg-hover)]"
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleColumn(tbl.id, col.name)}
                                  />
                                  {col.isPrimaryKey && (
                                    <KeyRound className="h-3 w-3 shrink-0 text-amber-400" />
                                  )}
                                  {!col.isPrimaryKey && col.foreignKey && (
                                    <Link2 className="h-3 w-3 shrink-0 text-sky-400" />
                                  )}
                                  <span className="truncate font-mono">{col.name}</span>
                                  {aggregates && (
                                    <span
                                      className="shrink-0 text-[10px]"
                                      style={{ color: 'var(--accent-text)' }}
                                    >
                                      {aggregates}
                                    </span>
                                  )}
                                </span>
                                <span
                                  className="shrink-0 font-mono text-[10px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {col.dataType}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                        {tbl.subquery && (
                          <pre
                            className="max-h-32 overflow-auto border-t p-2 font-mono text-[10px] leading-relaxed"
                            style={{
                              borderColor: 'var(--border-hairline)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {tbl.subquery.sql}
                          </pre>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Clauses Editor (JOIN / WHERE / ORDER & LIMIT) */}
            <div
              className="flex h-[120px] shrink-0 flex-col border-b xl:h-[150px]"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div
                className="flex items-center justify-between border-b px-3 py-1.5 text-xs"
                style={{
                  backgroundColor: 'var(--bg-tabstrip)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <div className="flex items-center gap-1">
                  {(
                    queryMode === 'update'
                      ? ([
                          ['set', `SET (${updateAssignments.length})`],
                          ['joins', `JOIN (${joins.length})`],
                          ['where', `WHERE (${wheres.length})`],
                        ] as const)
                      : ([
                          ['joins', `JOIN (${joins.length})`],
                          ['where', `WHERE (${wheres.length})`],
                          ['order', `ORDER & LIMIT`],
                        ] as const)
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setClauseTab(id)}
                      className="rounded-md px-2.5 py-1 text-[11px] font-medium"
                      style={{
                        backgroundColor: clauseTab === id ? 'var(--accent-soft)' : 'transparent',
                        color: clauseTab === id ? 'var(--accent-text)' : 'var(--text-secondary)',
                      }}
                    >
                      {label}
                    </button>
                  ))}
                  {queryMode === 'update' && canvasTables.length > 0 && (
                    <div className="ml-2 flex items-center gap-1.5 text-[11px]">
                      <span style={{ color: 'var(--text-muted)' }}>Target:</span>
                      <select
                        value={effectiveUpdateTargetTable?.id ?? ''}
                        onChange={(e) => {
                          setUpdateTargetTableId(e.target.value);
                          setUpdateAssignments([]);
                        }}
                        className="rounded px-1.5 py-0.5 font-mono text-[11px] outline-none"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--status-warn)',
                        }}
                      >
                        {canvasTables.filter((tbl) => !tbl.subquery).map((tbl) => (
                          <option key={tbl.id} value={tbl.id}>
                            {tbl.name} ({tbl.alias})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {clauseTab === 'set' && targetTableCols.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setUpdateAssignments((prev) => [
                        ...prev,
                        {
                          id: `set-${Date.now()}-${prev.length + 1}`,
                          targetColumn: '',
                          mode: 'expression',
                          value: '',
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    <Plus className="h-3 w-3" /> {language === 'id' ? 'Tambah Kolom SET' : 'Add SET Field'}
                  </button>
                )}

                {clauseTab === 'joins' && canvasTables.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      const t1 = canvasTables[0];
                      const t2 = canvasTables[1];
                      const c1 = getObjectForCanvasTable(t1)?.columns?.[0]?.name ?? 'id';
                      const c2 = getObjectForCanvasTable(t2)?.columns?.[0]?.name ?? 'id';
                      setJoins((prev) => [
                        ...prev,
                        {
                          id: `j-${Date.now()}`,
                          joinType: 'INNER',
                          leftTableId: t1.id,
                          leftCol: c1,
                          rightTableId: t2.id,
                          rightCol: c2,
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    <Plus className="h-3 w-3" /> Add JOIN
                  </button>
                )}

                {clauseTab === 'where' && allColsForSelect.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const first = allColsForSelect[0];
                      setWheres((prev) => [
                        ...prev,
                        {
                          id: `w-${Date.now()}`,
                          tableId: first.tableId,
                          column: first.column,
                          op: '=',
                          value: '',
                          logic: 'AND',
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    <Plus className="h-3 w-3" /> Add Filter
                  </button>
                )}

                {clauseTab === 'order' && allColsForSelect.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const first = allColsForSelect[0];
                      setOrders((prev) => [
                        ...prev,
                        {
                          id: `o-${Date.now()}`,
                          tableId: first.tableId,
                          column: first.column,
                          dir: 'ASC',
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    <Plus className="h-3 w-3" /> Add Sort
                  </button>
                )}
              </div>

              <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5 text-xs">
                {clauseTab === 'set' &&
                  (canvasTables.length === 0 ? (
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {language === 'id'
                        ? 'Tambahkan minimal 1 tabel dari panel kiri untuk mengatur kolom UPDATE.'
                        : 'Add at least 1 table from the left panel to configure SET fields.'}
                    </div>
                  ) : updateAssignments.length === 0 ? (
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {language === 'id'
                        ? 'Belum ada kolom yang diubah. Klik + Tambah Kolom SET.'
                        : 'No SET fields yet. Click + Add SET Field.'}
                    </div>
                  ) : (
                    updateAssignments.map((a) => (
                      <div key={a.id} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <select
                          value={a.targetColumn}
                          onChange={(e) =>
                            setUpdateAssignments((prev) =>
                              prev.map((x) =>
                                x.id === a.id ? { ...x, targetColumn: e.target.value } : x
                              )
                            )
                          }
                          aria-label={language === 'id' ? 'Kolom yang diubah' : 'Column to update'}
                          className="rounded px-1.5 py-1 font-mono outline-none"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: `1px solid var(${a.targetColumn ? '--border-hairline' : '--status-warn'})`,
                          }}
                        >
                          <option value="" disabled>
                            {language === 'id' ? 'Pilih kolom' : 'Choose column'}
                          </option>
                          {targetTableCols.map((c) => (
                            <option key={c.name} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>

                        <span>=</span>

                        <select
                          value={a.mode}
                          onChange={(e) =>
                            setUpdateAssignments((prev) =>
                              prev.map((x) =>
                                x.id === a.id
                                  ? { ...x, mode: e.target.value as VisualSetValueMode }
                                  : x
                              )
                            )
                          }
                          className="rounded px-1.5 py-1 outline-none"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          <option value="expression">
                            {language === 'id' ? 'Rumus / Ekspresi' : 'Formula / Expr'}
                          </option>
                          <option value="column">
                            {language === 'id' ? 'Kolom Tabel' : 'Table Column'}
                          </option>
                          <option value="literal">
                            {language === 'id' ? 'Nilai Tetap' : 'Fixed Value'}
                          </option>
                        </select>

                        {a.mode === 'column' ? (
                          <select
                            value={a.sourceColumn ? `${a.sourceTableId}::${a.sourceColumn}` : ''}
                            onChange={(e) => {
                              const [tid, col] = e.target.value.split('::');
                              setUpdateAssignments((prev) =>
                                prev.map((x) =>
                                  x.id === a.id
                                    ? { ...x, sourceTableId: tid, sourceColumn: col }
                                    : x
                                )
                              );
                            }}
                            aria-label={language === 'id' ? 'Kolom sumber' : 'Source column'}
                            className="rounded px-1.5 py-1 font-mono outline-none"
                            style={{
                              backgroundColor: 'var(--bg-control)',
                              border: `1px solid var(${a.sourceColumn ? '--border-hairline' : '--status-warn'})`,
                            }}
                          >
                            <option value="" disabled>
                              {language === 'id' ? 'Pilih kolom' : 'Choose column'}
                            </option>
                            {allColsForSelect.map((c) => (
                              <option
                                key={`${c.tableId}::${c.column}`}
                                value={`${c.tableId}::${c.column}`}
                              >
                                {c.alias}.{c.column}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <>
                            <input
                              type="text"
                              value={a.value}
                              onChange={(e) =>
                                setUpdateAssignments((prev) =>
                                  prev.map((x) =>
                                    x.id === a.id ? { ...x, value: e.target.value } : x
                                  )
                                )
                              }
                              placeholder={
                                a.mode === 'expression'
                                  ? 'ROUND(tfh.StdQty * joh.tot_aduk, 3)'
                                  : 'Value or NULL'
                              }
                              className="min-w-[200px] flex-1 rounded px-2 py-1 font-mono outline-none"
                              style={{
                                backgroundColor: 'var(--bg-control)',
                                border: '1px solid var(--border-hairline)',
                                color: 'var(--text-primary)',
                              }}
                            />
                            {a.mode === 'expression' && allColsForSelect.length > 0 && (
                              <select
                                value=""
                                onChange={(e) => {
                                  if (!e.target.value) return;
                                  const insertToken = e.target.value;
                                  setUpdateAssignments((prev) =>
                                    prev.map((x) =>
                                      x.id === a.id
                                        ? {
                                            ...x,
                                            value: x.value
                                              ? `${x.value}${insertToken}`
                                              : insertToken,
                                          }
                                        : x
                                    )
                                  );
                                }}
                                className="max-w-[140px] rounded px-1.5 py-1 font-mono text-[10.5px] outline-none"
                                style={{
                                  backgroundColor: 'var(--bg-control)',
                                  border: '1px solid var(--border-hairline)',
                                  color: 'var(--text-muted)',
                                }}
                                title={language === 'id' ? 'Sisipkan kolom atau fungsi' : 'Insert column or function'}
                              >
                                <option value="">+ Col / Fn</option>
                                <option value="ROUND(, 3)">ROUND(..., 3)</option>
                                {allColsForSelect.map((c) => (
                                  <option
                                    key={`ins-${c.tableId}::${c.column}`}
                                    value={`${c.alias}.${c.column}`}
                                  >
                                    {c.alias}.{c.column}
                                  </option>
                                ))}
                              </select>
                            )}
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setUpdateAssignments((prev) => prev.filter((x) => x.id !== a.id))
                          }
                          className="rounded p-1 hover:bg-[var(--bg-hover)]"
                          style={{ color: 'var(--status-err)' }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))
                  ))}

                {clauseTab === 'joins' &&
                  (joins.length === 0 ? (
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {canvasTables.length < 2
                        ? 'Add 2 or more tables to configure JOINs.'
                        : 'No JOINs configured yet. Click + Add JOIN.'}
                    </div>
                  ) : (
                    joins.map((j) => (
                      <div key={j.id} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <select
                          value={j.joinType}
                          onChange={(e) =>
                            setJoins((prev) =>
                              prev.map((x) =>
                                x.id === j.id
                                  ? { ...x, joinType: e.target.value as VisualJoinType }
                                  : x
                              )
                            )
                          }
                          className="rounded px-1.5 py-1 outline-none"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          <option value="INNER">INNER JOIN</option>
                          <option value="LEFT">LEFT JOIN</option>
                          <option value="RIGHT">RIGHT JOIN</option>
                        </select>

                        <select
                          value={`${j.leftTableId}::${j.leftCol}`}
                          onChange={(e) => {
                            const [tid, col] = e.target.value.split('::');
                            setJoins((prev) =>
                              prev.map((x) =>
                                x.id === j.id ? { ...x, leftTableId: tid, leftCol: col } : x
                              )
                            );
                          }}
                          className="rounded px-1.5 py-1 font-mono outline-none"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          {allColsForSelect.map((c) => (
                            <option key={`${c.tableId}::${c.column}`} value={`${c.tableId}::${c.column}`}>
                              {c.alias}.{c.column}
                            </option>
                          ))}
                        </select>

                        <span>=</span>

                        <select
                          value={`${j.rightTableId}::${j.rightCol}`}
                          onChange={(e) => {
                            const [tid, col] = e.target.value.split('::');
                            setJoins((prev) =>
                              prev.map((x) =>
                                x.id === j.id ? { ...x, rightTableId: tid, rightCol: col } : x
                              )
                            );
                          }}
                          className="rounded px-1.5 py-1 font-mono outline-none"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          {allColsForSelect.map((c) => (
                            <option key={`${c.tableId}::${c.column}`} value={`${c.tableId}::${c.column}`}>
                              {c.alias}.{c.column}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => setJoins((prev) => prev.filter((x) => x.id !== j.id))}
                          className="rounded p-1 hover:bg-[var(--bg-hover)]"
                          style={{ color: 'var(--status-err)' }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))
                  ))}

                {clauseTab === 'where' &&
                  (wheres.length === 0 ? (
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      No WHERE filters. Click + Add Filter.
                    </div>
                  ) : (
                    wheres.map((w, idx) => (
                      <div key={w.id} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {idx > 0 && (
                          <select
                            value={w.logic}
                            onChange={(e) =>
                              setWheres((prev) =>
                                prev.map((x) =>
                                  x.id === w.id
                                    ? { ...x, logic: e.target.value as 'AND' | 'OR' }
                                    : x
                                )
                              )
                            }
                            className="rounded px-1.5 py-1 outline-none"
                            style={{
                              backgroundColor: 'var(--bg-control)',
                              border: '1px solid var(--border-hairline)',
                            }}
                          >
                            <option value="AND">AND</option>
                            <option value="OR">OR</option>
                          </select>
                        )}

                        <select
                          value={`${w.tableId}::${w.column}`}
                          onChange={(e) => {
                            const [tid, col] = e.target.value.split('::');
                            setWheres((prev) =>
                              prev.map((x) =>
                                x.id === w.id ? { ...x, tableId: tid, column: col } : x
                              )
                            );
                          }}
                          className="rounded px-1.5 py-1 font-mono outline-none"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          {allColsForSelect.map((c) => (
                            <option key={`${c.tableId}::${c.column}`} value={`${c.tableId}::${c.column}`}>
                              {c.alias}.{c.column}
                            </option>
                          ))}
                        </select>

                        <select
                          value={w.op}
                          onChange={(e) =>
                            setWheres((prev) =>
                              prev.map((x) =>
                                x.id === w.id ? { ...x, op: e.target.value as VisualWhereOp } : x
                              )
                            )
                          }
                          className="rounded px-1.5 py-1 font-mono outline-none"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          {WHERE_OPS.map((op) => (
                            <option key={op} value={op}>
                              {op}
                            </option>
                          ))}
                        </select>

                        {w.op !== 'IS NULL' && w.op !== 'IS NOT NULL' && (
                          <input
                            type="text"
                            value={w.value}
                            onChange={(e) =>
                              setWheres((prev) =>
                                prev.map((x) =>
                                  x.id === w.id ? { ...x, value: e.target.value } : x
                                )
                              )
                            }
                            placeholder={w.op === 'IN' ? '1, 2, 3' : 'value'}
                            className="w-36 rounded px-2 py-1 font-mono outline-none"
                            style={{
                              backgroundColor: 'var(--bg-control)',
                              border: '1px solid var(--border-hairline)',
                            }}
                          />
                        )}

                        <button
                          type="button"
                          onClick={() => setWheres((prev) => prev.filter((x) => x.id !== w.id))}
                          className="rounded p-1 hover:bg-[var(--bg-hover)]"
                          style={{ color: 'var(--status-err)' }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))
                  ))}

                {clauseTab === 'order' && (
                  <div className="space-y-2 text-[11px]">
                    <div className="flex items-center gap-2">
                      <span style={{ color: 'var(--text-muted)' }}>Row Limit:</span>
                      {limitChoices.map((lim) => (
                        <button
                          key={String(lim)}
                          type="button"
                          onClick={() => setLimit(lim)}
                          className="rounded px-2 py-0.5 font-mono"
                          style={{
                            backgroundColor:
                              limit === lim ? 'var(--accent-soft)' : 'var(--bg-control)',
                            color: limit === lim ? 'var(--accent-text)' : 'var(--text-secondary)',
                          }}
                        >
                          {lim === null ? 'ALL' : lim}
                        </button>
                      ))}
                    </div>

                    {orders.map((o) => (
                      <div key={o.id} className="flex items-center gap-1.5">
                        <select
                          value={`${o.tableId}::${o.column}`}
                          onChange={(e) => {
                            const [tid, col] = e.target.value.split('::');
                            setOrders((prev) =>
                              prev.map((x) =>
                                x.id === o.id ? { ...x, tableId: tid, column: col } : x
                              )
                            );
                          }}
                          className="rounded px-1.5 py-1 font-mono outline-none"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          {allColsForSelect.map((c) => (
                            <option key={`${c.tableId}::${c.column}`} value={`${c.tableId}::${c.column}`}>
                              {c.alias}.{c.column}
                            </option>
                          ))}
                        </select>
                        <select
                          value={o.dir}
                          onChange={(e) =>
                            setOrders((prev) =>
                              prev.map((x) =>
                                x.id === o.id
                                  ? { ...x, dir: e.target.value as 'ASC' | 'DESC' }
                                  : x
                              )
                            )
                          }
                          className="rounded px-1.5 py-1 font-mono outline-none"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          <option value="ASC">ASC</option>
                          <option value="DESC">DESC</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setOrders((prev) => prev.filter((x) => x.id !== o.id))}
                          className="rounded p-1 hover:bg-[var(--bg-hover)]"
                          style={{ color: 'var(--status-err)' }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Live SQL Preview & Actions */}
            <div className="flex h-[125px] shrink-0 flex-col xl:h-[160px]">
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
                style={{
                  backgroundColor: 'var(--bg-tabstrip)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <span className="font-mono text-[11px] font-semibold" style={{ color: 'var(--accent-text)' }}>
                  Generated SQL ({dialect.toUpperCase()})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(generatedSql).then(() => {
                        setCopiedSql(true);
                        window.setTimeout(() => setCopiedSql(false), 1500);
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    {copiedSql ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedSql ? 'Copied' : 'Copy'}</span>
                  </button>

                  {source && sourceState === 'loaded' && connId === modal.connectionId && (
                    <button
                      type="button"
                      disabled={canvasTables.length === 0 || updateIncomplete}
                      onClick={() => {
                        if (replaceSqlInTab(source, generatedSql)) {
                          closeModal();
                          return;
                        }
                        setSourceNote({
                          en: 'The original query has changed, so it was not replaced. Use Insert instead.',
                          id: 'Query asli sudah berubah, jadi tidak diganti. Gunakan Sisipkan.',
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium hover:bg-[var(--bg-hover)] disabled:opacity-45"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--accent-text)',
                      }}
                    >
                      <Replace className="h-3 w-3" />
                      <span>{language === 'id' ? 'Ganti Query Asli' : 'Replace Original'}</span>
                    </button>
                  )}

                  {activeTab && (!activeTab.tabType || activeTab.tabType === 'query') && (
                    <button
                      type="button"
                      disabled={canvasTables.length === 0 || updateIncomplete}
                      onClick={() => {
                        insertSqlIntoActiveTab(generatedSql);
                        closeModal();
                      }}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)] disabled:opacity-45"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <CornerDownLeft className="h-3 w-3" />
                      <span>{language === 'id' ? 'Sisipkan' : 'Insert'}</span>
                    </button>
                  )}

                  {queryMode === 'update' && (
                    <button
                      type="button"
                      disabled={canvasTables.length === 0 || updateIncomplete}
                      onClick={() => {
                        openNewTab({
                          title: `preview_update_${effectiveUpdateTargetTable?.name ?? 'table'}.sql`,
                          connectionId: connId || null,
                          database: effectiveDb || null,
                          sql: previewImpactSql,
                        });
                        closeModal();
                      }}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium hover:bg-[var(--bg-hover)] disabled:opacity-45"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--status-warn)',
                      }}
                      title={
                        language === 'id'
                          ? 'Buka query SELECT (nilai lama vs baru) sebelum menjalankan UPDATE'
                          : 'Open a safe SELECT preview (old vs new values) before running UPDATE'
                      }
                    >
                      <span>{language === 'id' ? 'Preview Impact (SELECT)' : 'Preview Impact (SELECT)'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={canvasTables.length === 0 || updateIncomplete}
                    onClick={() => {
                      openNewTab({
                        title:
                          queryMode === 'update'
                            ? `update_${effectiveUpdateTargetTable?.name ?? 'table'}.sql`
                            : `visual_query.sql`,
                        connectionId: connId || null,
                        database: effectiveDb || null,
                        sql: generatedSql,
                      });
                      closeModal();
                    }}
                    className="dbvolt-btn-primary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold disabled:opacity-45"
                  >
                    <FilePlus2 className="h-3 w-3" />
                    <span>{language === 'id' ? 'Buka di Tab Baru' : 'Open in New Tab'}</span>
                  </button>
                </div>
              </div>

              <pre
                className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed select-text"
                style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
              >
                <code>{generatedSql}</code>
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
