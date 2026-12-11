import React, { useMemo, useState } from 'react';
import { BarChart2, Hash, Layers, Rows3, Search } from 'lucide-react';
import { profileResultSetColumns } from '../../../shared/result-analytics';
import type { BatchResultSet } from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';

function formatStat(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return '-';
  if (Number.isInteger(n)) return n.toLocaleString();
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function ResultSummaryView({
  resultSet,
  t,
  onFilterValue,
}: {
  resultSet: BatchResultSet;
  t: TranslationDictionary;
  onFilterValue?: (val: string, colName?: string) => void;
}): React.JSX.Element {
  const [colQuery, setColQuery] = useState('');
  const profile = useMemo(() => profileResultSetColumns(resultSet), [resultSet]);
  const filteredColumns = useMemo(() => {
    const q = colQuery.trim().toLowerCase();
    if (!q) return profile.columns;
    return profile.columns.filter(
      (c) => c.name.toLowerCase().includes(q) || c.dataType.toLowerCase().includes(q)
    );
  }, [profile.columns, colQuery]);
  const completenessPct =
    profile.totalCells > 0
      ? Math.round(((profile.totalCells - profile.nullCells) / profile.totalCells) * 100)
      : 100;

  return (
    <div className="space-y-3 p-3">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div
          className="rounded-xl px-3 py-2"
          style={{
            backgroundColor: 'var(--bg-panel)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-1.5 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            <Rows3 className="h-3 w-3" style={{ color: 'var(--accent-text)' }} />
            <span>{t.summaryTotalRows}</span>
          </div>
          <div className="mt-0.5 font-mono-tabular text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {profile.totalRows.toLocaleString()}
          </div>
        </div>

        <div
          className="rounded-xl px-3 py-2"
          style={{
            backgroundColor: 'var(--bg-panel)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-1.5 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            <Layers className="h-3 w-3" style={{ color: '#818cf8' }} />
            <span>{t.summaryColumns}</span>
          </div>
          <div className="mt-0.5 font-mono-tabular text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {profile.totalCols} ({profile.numericColCount} num)
          </div>
        </div>

        <div
          className="rounded-xl px-3 py-2"
          style={{
            backgroundColor: 'var(--bg-panel)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-1.5 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            <BarChart2 className="h-3 w-3" style={{ color: 'var(--status-ok)' }} />
            <span>{t.summaryCompleteness}</span>
          </div>
          <div className="mt-0.5 font-mono-tabular text-sm font-semibold" style={{ color: 'var(--status-ok)' }}>
            {completenessPct}%
          </div>
        </div>

        <div
          className="rounded-xl px-3 py-2"
          style={{
            backgroundColor: 'var(--bg-panel)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-1.5 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            <Hash className="h-3 w-3" style={{ color: '#fbbf24' }} />
            <span>{t.summaryNullCells}</span>
          </div>
          <div className="mt-0.5 font-mono-tabular text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {profile.nullCells.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Column Filter Bar */}
      {profile.columns.length > 3 && (
        <div
          className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs"
          style={{
            backgroundColor: 'var(--bg-panel)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={colQuery}
            onChange={(e) => setColQuery(e.target.value)}
            placeholder="Filter columns..."
            className="min-w-0 flex-1 bg-transparent text-xs outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            {filteredColumns.length} / {profile.columns.length}
          </span>
        </div>
      )}

      {/* Per-Column Profile Cards */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
        {filteredColumns.map((col) => {
          const histMax = Math.max(1, ...col.histogram);
          return (
            <div
              key={`${col.name}-${col.colIndex}`}
              className="flex flex-col gap-2 rounded-xl p-3"
              style={{
                backgroundColor: 'var(--bg-panel)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {col.name}
                </span>
                <div className="flex shrink-0 items-center gap-1 text-[10px]">
                  <span
                    className="rounded px-1.5 py-0.5 font-mono"
                    style={{ backgroundColor: 'var(--bg-control)', color: 'var(--text-muted)' }}
                  >
                    {col.dataType}
                  </span>
                  <span
                    className="rounded px-1.5 py-0.5 font-mono-tabular"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                  >
                    {col.distinctCount} uniq
                  </span>
                </div>
              </div>

              {/* Null vs Non-Null Bar */}
              <div>
                <div className="mb-1 flex flex-wrap justify-between gap-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  <span>
                    non-null: {col.nonNullCount} · dup: {col.duplicateCount} ({col.uniquePct.toFixed(0)}% uniq)
                  </span>
                  <span>
                    null: {col.nullCount} ({col.nullPct.toFixed(0)}%)
                    {col.emptyCount > 0 ? ` · empty: ${col.emptyCount}` : ''}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-control)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(0, 100 - col.nullPct)}%`,
                      backgroundColor: 'var(--accent)',
                    }}
                  />
                </div>
              </div>

              {col.isNumeric ? (
                <>
                  <div className="grid grid-cols-3 gap-1.5 text-[10.5px]">
                    {[
                      { k: 'Min', v: formatStat(col.min) },
                      { k: 'Avg', v: formatStat(col.avg) },
                      { k: 'Max', v: formatStat(col.max) },
                      { k: 'Med', v: formatStat(col.median) },
                      { k: 'Sum', v: formatStat(col.sum) },
                    ].map((s) => (
                      <div
                        key={s.k}
                        className="rounded px-1.5 py-1"
                        style={{ backgroundColor: 'var(--bg-control)' }}
                      >
                        <div className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>{s.k}</div>
                        <div className="truncate font-mono-tabular font-medium" style={{ color: 'var(--text-primary)' }}>
                          {s.v}
                        </div>
                      </div>
                    ))}
                  </div>

                  {col.histogram.length > 0 && (
                    <div className="flex h-7 items-end gap-1 pt-1">
                      {col.histogram.map((bin, bIdx) => (
                        <div
                          key={bIdx}
                          className="flex-1 rounded-t"
                          style={{
                            height: `${Math.max(12, Math.round((bin / histMax) * 100))}%`,
                            backgroundColor: 'var(--accent)',
                            opacity: 0.75,
                          }}
                          title={`${bin} rows`}
                        />
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-1">
                  {col.minLength !== undefined && col.maxLength !== undefined && (
                    <div className="flex items-center gap-2 pb-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      <span>len: {col.minLength}..{col.maxLength} chars</span>
                    </div>
                  )}
                  {col.topValues.map((tv) => (
                    <button
                      key={tv.label}
                      type="button"
                      onClick={() => onFilterValue?.(tv.label, col.name)}
                      className="block w-full rounded px-1.5 py-0.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="truncate font-mono" style={{ color: 'var(--text-primary)' }}>
                          {tv.label}
                        </span>
                        <span className="shrink-0 font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                          {tv.count} ({tv.pct.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-control)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(4, tv.pct)}%`,
                            backgroundColor: '#38bdf8',
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
