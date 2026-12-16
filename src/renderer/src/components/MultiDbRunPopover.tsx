import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Database,
  GitCompareArrows,
  Loader2,
  Play,
  Search,
  Server,
  Sparkles,
  X,
} from 'lucide-react';
import type { MultiDbTargetSpec } from '../../../shared/result-diff';
import type { ConnectionEnvironment, ConnectionProfile, DbDialect } from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';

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

const ENV_STYLE: Record<
  ConnectionEnvironment,
  { label: string; bg: string; border: string; fg: string }
> = {
  production: {
    label: 'PROD',
    bg: 'rgba(226, 108, 132, 0.16)',
    border: 'rgba(226, 108, 132, 0.34)',
    fg: '#f4b8c4',
  },
  staging: {
    label: 'STG',
    bg: 'rgba(251, 191, 36, 0.14)',
    border: 'rgba(251, 191, 36, 0.32)',
    fg: '#fcd34d',
  },
  dev: {
    label: 'DEV',
    bg: 'rgba(74, 194, 155, 0.15)',
    border: 'rgba(74, 194, 155, 0.32)',
    fg: '#8ce2c4',
  },
  local: {
    label: 'LOCAL',
    bg: 'rgba(148, 163, 184, 0.14)',
    border: 'rgba(148, 163, 184, 0.28)',
    fg: 'var(--text-secondary)',
  },
};

export function isMutatingSqlStatement(sqlText: string): boolean {
  const stripped = sqlText
    .replace(/--[^\r\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''");
  return /\b(?:INSERT|UPDATE|DELETE|MERGE|DROP|TRUNCATE|ALTER|CREATE|GRANT|REVOKE)\b/i.test(
    stripped
  );
}

function targetKeyOf(spec: MultiDbTargetSpec): string {
  return `${spec.connectionId}::${spec.database}`;
}

export interface MultiDbRunPopoverProps {
  open: boolean;
  anchorRect: DOMRect | null;
  connections: ConnectionProfile[];
  databasesByConn: Record<string, string[]>;
  explorerLoading: Record<string, boolean>;
  disconnectedConnectionIds: Record<string, boolean>;
  activeConnectionId: string | null;
  activeDatabase: string;
  sqlToInspect: string;
  initialTargets: MultiDbTargetSpec[];
  t: TranslationDictionary;
  onLoadDatabases: (connectionId: string) => void;
  onClose: () => void;
  onExecuteTargets: (targets: MultiDbTargetSpec[]) => void;
}

export function MultiDbRunPopover({
  open,
  anchorRect,
  connections,
  databasesByConn,
  explorerLoading,
  disconnectedConnectionIds,
  activeConnectionId,
  activeDatabase,
  sqlToInspect,
  initialTargets,
  t,
  onLoadDatabases,
  onClose,
  onExecuteTargets,
}: MultiDbRunPopoverProps): React.JSX.Element | null {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [filterText, setFilterText] = useState('');
  const [selectedMap, setSelectedMap] = useState<Map<string, MultiDbTargetSpec>>(() => new Map());

  // Seed selection whenever popover opens
  useEffect(() => {
    if (!open) return;
    setFilterText('');
    const next = new Map<string, MultiDbTargetSpec>();
    for (const item of initialTargets) {
      if (item.connectionId && item.database) {
        next.set(targetKeyOf(item), item);
      }
    }
    if (next.size === 0 && activeConnectionId && activeDatabase) {
      const seed: MultiDbTargetSpec = {
        connectionId: activeConnectionId,
        database: activeDatabase,
      };
      next.set(targetKeyOf(seed), seed);
    }
    setSelectedMap(next);

    // Preload databases for connected servers so Trial & Live DB lists appear immediately
    for (const conn of connections) {
      if (
        conn.dialect !== 'sqlite' &&
        !disconnectedConnectionIds[conn.id] &&
        !databasesByConn[conn.id] &&
        !explorerLoading[`db:${conn.id}`]
      ) {
        onLoadDatabases(conn.id);
      }
    }

    queueMicrotask(() => {
      searchInputRef.current?.focus();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const connectionGroups = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return connections
      .map((conn) => {
        const rawDbs =
          conn.dialect === 'sqlite'
            ? ['main']
            : databasesByConn[conn.id] && databasesByConn[conn.id].length > 0
              ? databasesByConn[conn.id]
              : conn.database
                ? [conn.database]
                : [];
        const connMatches = q.length > 0 && conn.name.toLowerCase().includes(q);
        const filteredDbs =
          !q || connMatches ? rawDbs : rawDbs.filter((db) => db.toLowerCase().includes(q));
        return {
          conn,
          dbs: filteredDbs,
          totalDbs: rawDbs.length,
          loading: Boolean(explorerLoading[`db:${conn.id}`]),
        };
      })
      .filter((g) => !filterText.trim() || g.dbs.length > 0 || g.conn.name.toLowerCase().includes(filterText.trim().toLowerCase()));
  }, [connections, databasesByConn, explorerLoading, filterText]);

  const canMatchActiveAcrossConns = useMemo(() => {
    if (!activeDatabase) return false;
    const targetLower = activeDatabase.toLowerCase();
    let hitCount = 0;
    for (const conn of connections) {
      const dbs =
        conn.dialect === 'sqlite'
          ? ['main']
          : databasesByConn[conn.id] ?? (conn.database ? [conn.database] : []);
      if (dbs.some((d) => d.toLowerCase() === targetLower)) {
        hitCount++;
      }
    }
    return hitCount >= 2;
  }, [activeDatabase, connections, databasesByConn]);

  const selectedTargets = useMemo(() => [...selectedMap.values()], [selectedMap]);

  const writeRisk = useMemo(() => {
    if (!isMutatingSqlStatement(sqlToInspect) || selectedTargets.length === 0) {
      return 'none' as const;
    }
    const touchesProd = selectedTargets.some((spec) => {
      const conn = connections.find((c) => c.id === spec.connectionId);
      if (conn?.environment === 'production') return true;
      return /\b(prod|production|live)\b/i.test(`${conn?.name ?? ''} ${spec.database}`);
    });
    return touchesProd ? ('prod' as const) : ('write' as const);
  }, [connections, selectedTargets, sqlToInspect]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const toggleTarget = (spec: MultiDbTargetSpec): void => {
    const key = targetKeyOf(spec);
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.set(key, spec);
      }
      return next;
    });
  };

  const handleMatchActiveDbAcrossServers = (): void => {
    if (!activeDatabase) return;
    const targetLower = activeDatabase.toLowerCase();
    setSelectedMap((prev) => {
      const next = new Map(prev);
      for (const conn of connections) {
        const dbs =
          conn.dialect === 'sqlite'
            ? ['main']
            : databasesByConn[conn.id] ?? (conn.database ? [conn.database] : []);
        const hit = dbs.find((d) => d.toLowerCase() === targetLower);
        if (hit) {
          const spec = { connectionId: conn.id, database: hit };
          next.set(targetKeyOf(spec), spec);
        }
      }
      return next;
    });
  };

  const handleResetSelection = (): void => {
    const next = new Map<string, MultiDbTargetSpec>();
    if (activeConnectionId && activeDatabase) {
      const seed = { connectionId: activeConnectionId, database: activeDatabase };
      next.set(targetKeyOf(seed), seed);
    }
    setSelectedMap(next);
  };

  const handleRun = (): void => {
    if (selectedTargets.length === 0) return;
    onExecuteTargets(selectedTargets);
    onClose();
  };

  const popWidth = 410;
  const left = anchorRect
    ? Math.max(10, Math.min(anchorRect.left, window.innerWidth - popWidth - 12))
    : 48;
  const top = anchorRect ? anchorRect.bottom + 6 : 84;

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={t.multiDbPopoverTitle}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && selectedTargets.length > 0) {
          e.preventDefault();
          handleRun();
        }
      }}
      className="dbvolt-pane-enter fixed z-[95] flex flex-col overflow-hidden rounded-2xl shadow-2xl"
      style={{
        left: `${left}px`,
        top: `${top}px`,
        width: `${popWidth}px`,
        maxHeight: 'min(520px, calc(100vh - 100px))',
        backgroundColor: 'var(--bg-popover)',
        border: '1px solid var(--border-popover)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-start justify-between gap-2 border-b px-3.5 py-2.5"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <GitCompareArrows className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <span>{t.multiDbPopoverTitle}</span>
          </div>
          <p
            className="mt-0.5 text-[11px] leading-snug"
            style={{ color: 'var(--text-muted)' }}
          >
            {t.multiDbPopoverSubtitle}
          </p>
        </div>
        <button
          type="button"
          aria-label={t.closeWindow}
          onClick={onClose}
          className="rounded-lg p-1 transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Search & Quick Match Helper */}
      <div
        className="space-y-1.5 border-b px-3 py-2"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            ref={searchInputRef}
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={t.multiDbSearchPlaceholder}
            className="min-w-0 flex-1 bg-transparent text-xs focus:outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          {filterText && (
            <button
              type="button"
              onClick={() => setFilterText('')}
              className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {canMatchActiveAcrossConns && (
          <button
            type="button"
            onClick={handleMatchActiveDbAcrossServers}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-text)',
            }}
          >
            <Sparkles className="h-3 w-3 shrink-0" />
            <span className="truncate">
              {t.multiDbMatchActiveDbBtn} ({activeDatabase})
            </span>
          </button>
        )}
      </div>

      {/* Connection & Database Checklist */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
        {connectionGroups.map(({ conn, dbs, loading }) => {
          const envBadge = conn.environment ? ENV_STYLE[conn.environment] : null;
          return (
            <div
              key={conn.id}
              className="overflow-hidden rounded-xl"
              style={{
                backgroundColor: 'var(--bg-panel)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <div
                className="flex items-center justify-between gap-2 border-b px-2.5 py-1.5"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: conn.color || DIALECT_DOT[conn.dialect] }}
                  />
                  <Server className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <span className="truncate">{conn.name}</span>
                  <span
                    className="shrink-0 rounded px-1 py-0.2 font-mono-tabular text-[9.5px] uppercase"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {conn.dialect}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {envBadge && (
                    <span
                      className="rounded px-1.5 py-0.2 font-mono-tabular text-[9.5px] font-bold"
                      style={{
                        backgroundColor: envBadge.bg,
                        border: `1px solid ${envBadge.border}`,
                        color: envBadge.fg,
                      }}
                    >
                      {envBadge.label}
                    </span>
                  )}
                  {conn.dialect !== 'sqlite' && dbs.length <= 1 && !loading && (
                    <button
                      type="button"
                      onClick={() => onLoadDatabases(conn.id)}
                      className="rounded px-1.5 py-0.5 text-[10px] transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--accent-text)' }}
                    >
                      {t.objRefresh}
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-36 space-y-0.5 overflow-y-auto p-1.5">
                {loading && dbs.length === 0 ? (
                  <div
                    className="flex items-center gap-1.5 px-2 py-1.5 text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>{t.multiDbNoDbsLoaded}</span>
                  </div>
                ) : dbs.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => onLoadDatabases(conn.id)}
                    className="w-full rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    {t.objRefresh}
                  </button>
                ) : (
                  dbs.map((dbName) => {
                    const spec: MultiDbTargetSpec = {
                      connectionId: conn.id,
                      database: dbName,
                    };
                    const checked = selectedMap.has(targetKeyOf(spec));
                    const isCurrentTabDb =
                      conn.id === activeConnectionId &&
                      dbName.toLowerCase() === activeDatabase.toLowerCase();

                    return (
                      <button
                        key={dbName}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleTarget(spec)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          backgroundColor: checked ? 'var(--accent-soft)' : undefined,
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded"
                            style={{
                              backgroundColor: checked
                                ? 'var(--btn-primary-bg)'
                                : 'var(--bg-control)',
                              border: `1px solid ${
                                checked ? 'var(--btn-primary-border)' : 'var(--border-subtle)'
                              }`,
                              color: 'var(--btn-primary-fg)',
                            }}
                          >
                            {checked && <Check className="h-2.5 w-2.5" />}
                          </span>
                          <Database
                            className="h-3 w-3 shrink-0"
                            style={{
                              color: checked ? 'var(--accent-text)' : 'var(--text-muted)',
                            }}
                          />
                          <span
                            className="truncate font-mono-tabular"
                            style={{
                              color: checked ? 'var(--text-primary)' : 'var(--text-secondary)',
                              fontWeight: checked ? 600 : 400,
                            }}
                          >
                            {dbName}
                          </span>
                        </div>

                        {isCurrentTabDb && (
                          <span
                            className="shrink-0 rounded px-1.5 py-0.2 text-[9.5px]"
                            style={{
                              backgroundColor: 'var(--bg-control)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            Active
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Write / Production Safety Guardrail Notice */}
      {writeRisk !== 'none' && (
        <div
          className="flex items-start gap-2 border-t px-3 py-2 text-[11px] leading-snug"
          style={{
            backgroundColor:
              writeRisk === 'prod'
                ? 'rgba(186, 68, 92, 0.14)'
                : 'rgba(251, 191, 36, 0.11)',
            borderColor:
              writeRisk === 'prod'
                ? 'rgba(226, 108, 132, 0.3)'
                : 'rgba(251, 191, 36, 0.28)',
            color: writeRisk === 'prod' ? 'var(--btn-danger-fg)' : 'var(--status-warn)',
          }}
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {writeRisk === 'prod' ? t.multiDbProdWriteWarning : t.multiDbWriteWarning}
          </span>
        </div>
      )}

      {/* Footer */}
      <div
        className="flex items-center justify-between gap-2 border-t px-3 py-2"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex items-center gap-2 text-[11.5px]">
          <span className="font-mono-tabular font-medium" style={{ color: 'var(--text-secondary)' }}>
            {selectedTargets.length} {t.multiDbSelectedCount}
          </span>
          {selectedTargets.length > 1 && (
            <button
              type="button"
              onClick={handleResetSelection}
              className="rounded px-1.5 py-0.5 text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              {t.multiDbClearSelectionBtn}
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={selectedTargets.length === 0}
          onClick={handleRun}
          className="dbvolt-btn-run flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
        >
          {selectedTargets.length >= 2 ? (
            <GitCompareArrows className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3 w-3 fill-current" />
          )}
          <span>
            {selectedTargets.length >= 2
              ? `${t.multiDbExecuteCompareBtn} (${selectedTargets.length})`
              : t.multiDbExecuteSingleBtn}
          </span>
        </button>
      </div>
    </div>,
    document.body
  );
}
