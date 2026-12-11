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
  Search,
  Table2,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import {
  allocateTableAlias,
  buildVisualQuerySql,
  suggestAutoJoins,
  type VisualJoinType,
  type VisualQueryColumn,
  type VisualQueryJoin,
  type VisualQueryOrder,
  type VisualQueryTable,
  type VisualQueryWhere,
  type VisualWhereOp,
} from '../../../shared/visual-query-builder';
import type { DatabaseSchemaBundle, SchemaBundleObject } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';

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
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const schemaBundles = useWorkspaceStore((s) => s.schemaBundles);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const insertSqlIntoActiveTab = useWorkspaceStore((s) => s.insertSqlIntoActiveTab);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const language = useWorkspaceStore((s) => s.language);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const defaultConnId =
    modal.connectionId || activeTab?.connectionId || connections[0]?.id || '';
  const defaultConn = connections.find((c) => c.id === defaultConnId) ?? connections[0];

  const [connId, setConnId] = useState(defaultConnId);
  const [dbName, setDbName] = useState(
    modal.database || activeTab?.database || defaultConn?.database || ''
  );
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(false);

  const [canvasTables, setCanvasTables] = useState<VisualQueryTable[]>([]);
  const [selectedCols, setSelectedCols] = useState<VisualQueryColumn[]>([]);
  const [joins, setJoins] = useState<VisualQueryJoin[]>([]);
  const [wheres, setWheres] = useState<VisualQueryWhere[]>([]);
  const [orders, setOrders] = useState<VisualQueryOrder[]>([]);
  const [limit, setLimit] = useState<number | null>(100);
  const [clauseTab, setClauseTab] = useState<'joins' | 'where' | 'order'>('joins');
  const [copiedSql, setCopiedSql] = useState(false);

  const conn = connections.find((c) => c.id === connId) ?? null;
  const dialect = conn?.dialect ?? 'mssql';
  const dbs = useMemo(() => {
    if (conn?.dialect === 'sqlite') return ['main'];
    return databasesByConn[connId] ?? [];
  }, [conn, databasesByConn, connId]);

  useEffect(() => {
    if (!modal.open || !connId) return;
    if (conn && conn.dialect !== 'sqlite' && !(databasesByConn[connId]?.length)) {
      void loadDatabases(connId).catch(() => undefined);
    }
  }, [modal.open, connId, conn, databasesByConn, loadDatabases]);

  useEffect(() => {
    if (!dbName && dbs.length > 0) {
      setDbName(dbs[0]);
    }
  }, [dbName, dbs]);

  const effectiveDb = conn?.dialect === 'sqlite' ? 'main' : dbName;
  const bundle: DatabaseSchemaBundle | null =
    connId && effectiveDb ? schemaBundles[`${connId}::${effectiveDb}`] ?? null : null;

  useEffect(() => {
    if (!modal.open || !connId || !effectiveDb || bundle) return;
    setLoading(true);
    void loadSchemaBundle(connId, effectiveDb)
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [modal.open, connId, effectiveDb, bundle, loadSchemaBundle]);

  const catalogObjects = useMemo(() => {
    const objs = (bundle?.objects ?? []).filter((o) => o.kind === 'table' || o.kind === 'view');
    const q = searchText.trim().toLowerCase();
    if (!q) return objs;
    return objs.filter((o) => `${o.schema}.${o.name}`.toLowerCase().includes(q));
  }, [bundle, searchText]);

  const getObjectForCanvasTable = (tbl: VisualQueryTable): SchemaBundleObject | undefined =>
    bundle?.objects.find(
      (o) =>
        o.schema.toLowerCase() === tbl.schema.toLowerCase() &&
        o.name.toLowerCase() === tbl.name.toLowerCase()
    );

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

  const generatedSql = useMemo(
    () =>
      buildVisualQuerySql({
        dialect,
        tables: canvasTables,
        joins,
        selectedColumns: selectedCols,
        wheres,
        orders,
        limit,
      }),
    [dialect, canvasTables, joins, selectedCols, wheres, orders, limit]
  );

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
          <div className="flex items-center gap-2.5">
            <Workflow className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">Visual Query Builder</h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Pilih tabel, centang kolom, susun JOIN / WHERE / ORDER BY secara visual.'
                  : 'Pick tables, check columns, and build JOIN / WHERE / ORDER BY visually.'}
              </p>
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

        {/* Main Workspace */}
        <div className="grid min-h-0 flex-1 grid-cols-[260px_1fr]">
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
                              {tbl.schema}.{tbl.name}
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
                          {cols.map((col) => {
                            const checked = selectedCols.some(
                              (c) => c.tableId === tbl.id && c.column === col.name
                            );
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
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Clauses Editor (JOIN / WHERE / ORDER & LIMIT) */}
            <div
              className="flex h-[155px] shrink-0 flex-col border-b"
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
                    [
                      ['joins', `JOIN (${joins.length})`],
                      ['where', `WHERE (${wheres.length})`],
                      ['order', `ORDER & LIMIT`],
                    ] as const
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
                </div>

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
                      {[100, 500, 1000, null].map((lim) => (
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
            <div className="flex h-[165px] shrink-0 flex-col">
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

                  {activeTab && (!activeTab.tabType || activeTab.tabType === 'query') && (
                    <button
                      type="button"
                      disabled={canvasTables.length === 0}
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

                  <button
                    type="button"
                    disabled={canvasTables.length === 0}
                    onClick={() => {
                      openNewTab({
                        title: `visual_query.sql`,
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
