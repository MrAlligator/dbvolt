import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, FilePlus2, Loader2, Sparkles, X } from 'lucide-react';
import {
  buildMockInsertSql,
  inferMockGeneratorKind,
  type MockColumnPlan,
  type MockGeneratorKind,
} from '../../../shared/mock-data-generator';
import type { DbDialect } from '../../../shared/types';
import { useWorkspaceStore } from '../store/workspace-store';
import { useDatabaseTargetPicker } from '../utils/use-database-target-picker';

const GENERATOR_OPTIONS: Array<{ id: MockGeneratorKind; label: string }> = [
  { id: 'skip', label: 'Skip (Auto / Omit)' },
  { id: 'auto_int', label: 'Integer' },
  { id: 'decimal', label: 'Decimal / Amount' },
  { id: 'name', label: 'Full Name' },
  { id: 'email', label: 'Email' },
  { id: 'phone', label: 'Phone Number' },
  { id: 'code', label: 'Code (MOCK-00001)' },
  { id: 'status', label: 'Status' },
  { id: 'boolean', label: 'Boolean (0 / 1)' },
  { id: 'date', label: 'Date (YYYY-MM-DD)' },
  { id: 'datetime', label: 'Timestamp' },
  { id: 'uuid', label: 'UUID' },
  { id: 'text', label: 'Sample Text' },
  { id: 'null', label: 'NULL' },
];

export function MockDataModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.mockDataModal);
  const closeModal = useWorkspaceStore((s) => s.closeMockDataModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const language = useWorkspaceStore((s) => s.language);

  const { connId, setConnId, setDbName, conn, dbs, effectiveDb, bundle } =
    useDatabaseTargetPicker({
      open: modal.open,
      initialConnectionId: modal.connectionId || undefined,
      initialDatabase: modal.database || undefined,
    });

  const [loadingSchema, setLoadingSchema] = useState(false);
  const [tableKey, setTableKey] = useState('');
  const [rowCount, setRowCount] = useState(50);
  const [plans, setPlans] = useState<MockColumnPlan[]>([]);
  const [copied, setCopied] = useState(false);

  const dialect: DbDialect = conn?.dialect ?? 'mssql';

  useEffect(() => {
    if (!modal.open || !connId || !effectiveDb || bundle) return;
    setLoadingSchema(true);
    void loadSchemaBundle(connId, effectiveDb)
      .catch(() => undefined)
      .finally(() => setLoadingSchema(false));
  }, [modal.open, connId, effectiveDb, bundle, loadSchemaBundle]);

  const tables = useMemo(
    () => (bundle?.objects ?? []).filter((o) => o.kind === 'table'),
    [bundle]
  );

  useEffect(() => {
    if (modal.open && modal.tableKey) {
      setTableKey(modal.tableKey);
    }
  }, [modal.open, modal.tableKey]);

  useEffect(() => {
    if (tables.length === 0) {
      if (!loadingSchema && !modal.tableKey) {
        setTableKey('');
      }
      return;
    }
    if (tableKey && tables.some((t) => `${t.schema}.${t.name}` === tableKey)) {
      return;
    }
    if (modal.tableKey && tables.some((t) => `${t.schema}.${t.name}` === modal.tableKey)) {
      setTableKey(modal.tableKey);
      return;
    }
    setTableKey(`${tables[0].schema}.${tables[0].name}`);
  }, [tables, tableKey, loadingSchema, modal.tableKey]);

  const activeTable = useMemo(
    () => tables.find((t) => `${t.schema}.${t.name}` === tableKey) ?? null,
    [tables, tableKey]
  );

  useEffect(() => {
    if (!activeTable) {
      setPlans([]);
      return;
    }
    setPlans(
      activeTable.columns.map((c) => ({
        column: c.name,
        dataType: c.dataType || '',
        kind: inferMockGeneratorKind(c),
      }))
    );
  }, [activeTable]);

  const previewSql = useMemo(() => {
    if (!activeTable) return '-- Select a table to generate mock INSERT statements.';
    return buildMockInsertSql({
      dialect,
      schema: activeTable.schema,
      table: activeTable.name,
      plans,
      rowCount: Math.min(rowCount, 20),
    });
  }, [activeTable, dialect, plans, rowCount]);

  if (!modal.open || typeof document === 'undefined') return null;

  const generateFullSql = (): string => {
    if (!activeTable) return '';
    return buildMockInsertSql({
      dialect,
      schema: activeTable.schema,
      table: activeTable.name,
      plans,
      rowCount,
    });
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Mock Data Generator"
      onClick={closeModal}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[84vh] w-[92vw] max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3"
          style={{ backgroundColor: 'var(--bg-tabstrip)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <div>
              <h2 className="text-sm font-semibold">
                {language === 'id' ? 'Mock / Dummy Data Generator' : 'Mock / Dummy Data Generator'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id'
                  ? 'Generate data dummy otomatis sesuai tipe kolom untuk testing & benchmark.'
                  : 'Generate realistic test rows automatically based on table columns and data types.'}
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

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5 text-xs"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={connId}
              onChange={(e) => {
                setConnId(e.target.value);
                setDbName('');
                setTableKey('');
              }}
              className="min-w-0 max-w-[200px] rounded-lg px-2 py-1.5 outline-none"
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
                setTableKey('');
              }}
              className="min-w-0 max-w-[160px] rounded-lg px-2 py-1.5 font-mono outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {dbs.map((db) => (
                <option key={db} value={db}>
                  {db}
                </option>
              ))}
            </select>

            <select
              value={tableKey}
              onChange={(e) => setTableKey(e.target.value)}
              className="min-w-0 max-w-[200px] rounded-lg px-2 py-1.5 font-mono outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {tables.map((t) => (
                <option key={`${t.schema}.${t.name}`} value={`${t.schema}.${t.name}`}>
                  {t.schema}.{t.name}
                </option>
              ))}
            </select>

            <select
              value={rowCount}
              onChange={(e) => setRowCount(Number(e.target.value))}
              className="rounded-lg px-2 py-1.5 font-mono outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {[10, 50, 100, 500, 1000].map((n) => (
                <option key={n} value={n}>
                  {n} {language === 'id' ? 'baris' : 'rows'}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!activeTable}
              onClick={() => {
                void navigator.clipboard.writeText(generateFullSql()).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1400);
                });
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs hover:bg-[var(--bg-hover)] disabled:opacity-45"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy SQL'}</span>
            </button>
            <button
              type="button"
              disabled={!activeTable}
              onClick={() => {
                openNewTab({
                  title: `mock_${activeTable?.name ?? 'data'}.sql`,
                  connectionId: connId,
                  database: effectiveDb,
                  sql: generateFullSql(),
                });
                closeModal();
              }}
              className="dbvolt-btn-primary inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-45"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>{language === 'id' ? 'Buka di Tab Query' : 'Open in Query Tab'}</span>
            </button>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[290px_minmax(0,1fr)]">
          <div
            className="flex min-h-0 flex-col overflow-y-auto border-b p-3 md:border-r md:border-b-0"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
              {language === 'id' ? 'Strategi Kolom' : 'Column Generators'}
            </div>
            {loadingSchema ? (
              <div className="flex items-center gap-2 py-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading schema...
              </div>
            ) : (
              <div className="space-y-1.5">
                {plans.map((p, idx) => (
                  <div
                    key={p.column}
                    className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs"
                    style={{ backgroundColor: 'var(--bg-control)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[11.5px] font-medium">{p.column}</div>
                      <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {p.dataType}
                      </div>
                    </div>
                    <select
                      value={p.kind}
                      onChange={(e) => {
                        const nextKind = e.target.value as MockGeneratorKind;
                        setPlans((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, kind: nextKind } : x))
                        );
                      }}
                      className="max-w-[130px] rounded px-1.5 py-1 text-[11px] outline-none"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {GENERATOR_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex min-h-0 flex-col">
            <div
              className="border-b px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wide"
              style={{
                backgroundColor: 'var(--bg-panel)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-muted)',
              }}
            >
              {language === 'id'
                ? `Preview SQL (maks 20 baris pertama · total ${rowCount} baris)`
                : `SQL Preview (first 20 rows · ${rowCount} total)`}
            </div>
            <pre
              className="min-h-0 flex-1 overflow-auto p-3.5 font-mono text-[11.5px] leading-relaxed select-text"
              style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
            >
              <code>{previewSql}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
