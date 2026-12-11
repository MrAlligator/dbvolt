import React, { useMemo, useRef, useState } from 'react';
import { BarChart3, Download, LineChart, PieChart, TrendingUp } from 'lucide-react';
import {
  buildChartSeries,
  profileResultSetColumns,
  type ChartAggregation,
  type ChartKind,
  type ChartSort,
} from '../../../shared/result-analytics';
import type { BatchResultSet } from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';

const PALETTE = [
  '#38bdf8',
  '#818cf8',
  '#34d399',
  '#fbbf24',
  '#fb7185',
  '#a78bfa',
  '#2dd4bf',
  '#f97316',
];

function formatCompactNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  if (Number.isInteger(n)) return n.toLocaleString();
  return n.toFixed(2);
}

export function ResultChartView({
  resultSet,
  t,
}: {
  resultSet: BatchResultSet;
  t: TranslationDictionary;
}): React.JSX.Element {
  const profile = useMemo(() => profileResultSetColumns(resultSet), [resultSet]);

  const defaultX = useMemo(() => {
    const firstText = profile.columns.find((c) => !c.isNumeric);
    return firstText ? firstText.colIndex : 0;
  }, [profile.columns]);

  const defaultY = useMemo(() => {
    const firstNum = profile.columns.find((c) => c.isNumeric);
    return firstNum ? firstNum.colIndex : null;
  }, [profile.columns]);

  const [chartKind, setChartKind] = useState<ChartKind>('bar');
  const [xColIndex, setXColIndex] = useState<number>(defaultX);
  const [yColIndex, setYColIndex] = useState<number | null>(defaultY);
  const [aggregation, setAggregation] = useState<ChartAggregation>(
    defaultY !== null ? 'sum' : 'count'
  );
  const [sort, setSort] = useState<ChartSort>('desc');
  const [limit, setLimit] = useState<number>(15);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const series = useMemo(
    () =>
      buildChartSeries(resultSet, {
        xColIndex: Math.min(xColIndex, Math.max(0, resultSet.columns.length - 1)),
        yColIndex,
        aggregation,
        sort,
        limit,
      }),
    [resultSet, xColIndex, yColIndex, aggregation, sort, limit]
  );

  const handleExportSvg = (): void => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'result-chart.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (resultSet.columns.length === 0 || resultSet.rows.length === 0) {
    return (
      <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
        {t.zeroRowsReturned}
      </div>
    );
  }

  const maxVal = Math.max(1, ...series.values.map((v) => Math.max(0, v)));
  const svgW = 680;
  const svgH = 260;
  const padL = 56;
  const padR = 24;
  const padT = 20;
  const padB = 54;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  return (
    <div className="flex flex-col gap-3 p-3">
      {/* Chart Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {/* Chart Type Switcher */}
          <div
            className="flex items-center rounded-md p-0.5"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {(
              [
                { id: 'bar', icon: BarChart3, label: 'Bar' },
                { id: 'line', icon: LineChart, label: 'Line' },
                { id: 'area', icon: TrendingUp, label: 'Area' },
                { id: 'pie', icon: PieChart, label: 'Pie' },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = chartKind === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setChartKind(item.id)}
                  className="flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                    color: active ? 'var(--accent-text)' : 'var(--text-muted)',
                  }}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <label className="flex items-center gap-1 rounded-md px-2 py-1" style={{ backgroundColor: 'var(--bg-control)', border: '1px solid var(--border-hairline)', color: 'var(--text-secondary)' }}>
            <span style={{ color: 'var(--text-muted)' }}>X:</span>
            <select
              value={xColIndex}
              onChange={(e) => setXColIndex(Number(e.target.value))}
              className="bg-transparent outline-none"
              style={{ color: 'var(--text-primary)' }}
            >
              {resultSet.columns.map((c, idx) => (
                <option key={`${c.name}-${idx}`} value={idx} style={{ backgroundColor: 'var(--bg-popover)' }}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1 rounded-md px-2 py-1" style={{ backgroundColor: 'var(--bg-control)', border: '1px solid var(--border-hairline)', color: 'var(--text-secondary)' }}>
            <span style={{ color: 'var(--text-muted)' }}>Agg:</span>
            <select
              value={aggregation}
              onChange={(e) => setAggregation(e.target.value as ChartAggregation)}
              className="bg-transparent outline-none"
              style={{ color: 'var(--text-primary)' }}
            >
              <option value="sum" style={{ backgroundColor: 'var(--bg-popover)' }}>Sum</option>
              <option value="count" style={{ backgroundColor: 'var(--bg-popover)' }}>Count</option>
              <option value="avg" style={{ backgroundColor: 'var(--bg-popover)' }}>Avg</option>
              <option value="raw" style={{ backgroundColor: 'var(--bg-popover)' }}>Raw</option>
            </select>
          </label>

          {aggregation !== 'count' && (
            <label className="flex items-center gap-1 rounded-md px-2 py-1" style={{ backgroundColor: 'var(--bg-control)', border: '1px solid var(--border-hairline)', color: 'var(--text-secondary)' }}>
              <span style={{ color: 'var(--text-muted)' }}>Y:</span>
              <select
                value={yColIndex ?? ''}
                onChange={(e) =>
                  setYColIndex(e.target.value === '' ? null : Number(e.target.value))
                }
                className="bg-transparent outline-none"
                style={{ color: 'var(--text-primary)' }}
              >
                {resultSet.columns.map((c, idx) => (
                  <option key={`${c.name}-${idx}`} value={idx} style={{ backgroundColor: 'var(--bg-popover)' }}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex items-center gap-1 rounded-md px-2 py-1" style={{ backgroundColor: 'var(--bg-control)', border: '1px solid var(--border-hairline)', color: 'var(--text-secondary)' }}>
            <span style={{ color: 'var(--text-muted)' }}>Top:</span>
            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="bg-transparent outline-none"
              style={{ color: 'var(--text-primary)' }}
            >
              <option value={10} style={{ backgroundColor: 'var(--bg-popover)' }}>10</option>
              <option value={15} style={{ backgroundColor: 'var(--bg-popover)' }}>15</option>
              <option value={25} style={{ backgroundColor: 'var(--bg-popover)' }}>25</option>
              <option value={50} style={{ backgroundColor: 'var(--bg-popover)' }}>50</option>
            </select>
          </label>

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as ChartSort)}
            className="rounded-md px-2 py-1 outline-none"
            style={{ backgroundColor: 'var(--bg-control)', border: '1px solid var(--border-hairline)', color: 'var(--text-primary)' }}
          >
            <option value="desc" style={{ backgroundColor: 'var(--bg-popover)' }}>Desc</option>
            <option value="asc" style={{ backgroundColor: 'var(--bg-popover)' }}>Asc</option>
            <option value="none" style={{ backgroundColor: 'var(--bg-popover)' }}>Order</option>
          </select>
        </div>

        <button
          type="button"
          onClick={handleExportSvg}
          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <Download className="h-3 w-3" />
          <span>SVG</span>
        </button>
      </div>

      {/* Chart Canvas */}
      <div
        className="relative rounded-xl p-3"
        style={{
          backgroundColor: 'var(--bg-panel)',
          border: '1px solid var(--border-hairline)',
        }}
      >
        <div className="mb-1 flex items-center justify-between text-[11px]">
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            {series.seriesLabel}
          </span>
          {hoveredIdx !== null && series.labels[hoveredIdx] !== undefined && (
            <span className="font-mono-tabular" style={{ color: 'var(--accent-text)' }}>
              {series.labels[hoveredIdx]}: {formatCompactNum(series.values[hoveredIdx])}
            </span>
          )}
        </div>

        {series.labels.length === 0 ? (
          <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            {t.chartNoNumericData}
          </div>
        ) : chartKind === 'pie' ? (
          <div className="flex flex-wrap items-center justify-center gap-6 py-2">
            <svg ref={svgRef} width={220} height={220} viewBox="0 0 220 220">
              {(() => {
                const total = Math.max(
                  1e-9,
                  series.values.reduce((s, v) => s + Math.max(0, v), 0)
                );
                let angle = -Math.PI / 2;
                const cx = 110;
                const cy = 110;
                const r = 88;
                return series.values.map((val, idx) => {
                  const slice = Math.max(0, val) / total;
                  const nextAngle = angle + slice * Math.PI * 2;
                  const x1 = cx + r * Math.cos(angle);
                  const y1 = cy + r * Math.sin(angle);
                  const x2 = cx + r * Math.cos(nextAngle);
                  const y2 = cy + r * Math.sin(nextAngle);
                  const largeArc = slice > 0.5 ? 1 : 0;
                  const d =
                    slice >= 0.999
                      ? `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`
                      : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
                  angle = nextAngle;
                  return (
                    <path
                      key={idx}
                      d={d}
                      fill={PALETTE[idx % PALETTE.length]}
                      opacity={hoveredIdx === null || hoveredIdx === idx ? 0.92 : 0.4}
                      stroke="var(--bg-panel)"
                      strokeWidth={1.5}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    />
                  );
                });
              })()}
              <circle cx={110} cy={110} r={44} fill="var(--bg-panel)" />
              <text
                x={110}
                y={114}
                textAnchor="middle"
                fill="var(--text-primary)"
                fontSize={12}
                fontWeight="600"
              >
                {formatCompactNum(series.totalValue)}
              </text>
            </svg>

            <div className="max-h-[200px] min-w-[180px] space-y-1 overflow-y-auto text-[11px]">
              {series.labels.map((lbl, idx) => (
                <div
                  key={`${lbl}-${idx}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="flex items-center justify-between gap-3 rounded px-1.5 py-0.5 hover:bg-white/5"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                    />
                    <span className="max-w-[140px] truncate" style={{ color: 'var(--text-primary)' }}>
                      {lbl}
                    </span>
                  </span>
                  <span className="font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                    {formatCompactNum(series.values[idx])}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="h-[260px] w-full overflow-visible"
          >
            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((tRatio, i) => {
              const y = padT + plotH * (1 - tRatio);
              return (
                <g key={i}>
                  <line
                    x1={padL}
                    x2={svgW - padR}
                    y1={y}
                    y2={y}
                    stroke="var(--border-hairline)"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padL - 8}
                    y={y + 3}
                    textAnchor="end"
                    fontSize={10}
                    fill="var(--text-muted)"
                    fontFamily="monospace"
                  >
                    {formatCompactNum(maxVal * tRatio)}
                  </text>
                </g>
              );
            })}

            {chartKind === 'bar' &&
              series.values.map((val, idx) => {
                const slotW = plotW / Math.max(1, series.values.length);
                const barW = Math.max(6, Math.min(44, slotW * 0.68));
                const barH = Math.max(2, (Math.max(0, val) / maxVal) * plotH);
                const x = padL + idx * slotW + (slotW - barW) / 2;
                const y = padT + plotH - barH;
                return (
                  <g
                    key={idx}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  >
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={barH}
                      rx={4}
                      fill={PALETTE[idx % PALETTE.length]}
                      opacity={hoveredIdx === null || hoveredIdx === idx ? 0.9 : 0.45}
                    />
                    <text
                      x={x + barW / 2}
                      y={padT + plotH + 14}
                      textAnchor="middle"
                      fontSize={9.5}
                      fill="var(--text-muted)"
                    >
                      {series.labels[idx].length > 9
                        ? `${series.labels[idx].slice(0, 8)}..`
                        : series.labels[idx]}
                    </text>
                  </g>
                );
              })}

            {(chartKind === 'line' || chartKind === 'area') &&
              (() => {
                const pts = series.values.map((val, idx) => {
                  const x =
                    series.values.length === 1
                      ? padL + plotW / 2
                      : padL + (idx / (series.values.length - 1)) * plotW;
                  const y = padT + plotH - (Math.max(0, val) / maxVal) * plotH;
                  return { x, y, val, label: series.labels[idx] };
                });
                const polyPts = pts.map((p) => `${p.x},${p.y}`).join(' ');
                const areaD =
                  pts.length > 0
                    ? `M ${pts[0].x} ${padT + plotH} L ${pts
                        .map((p) => `${p.x} ${p.y}`)
                        .join(' L ')} L ${pts[pts.length - 1].x} ${padT + plotH} Z`
                    : '';
                return (
                  <g>
                    {chartKind === 'area' && (
                      <path d={areaD} fill="#38bdf8" fillOpacity={0.18} />
                    )}
                    <polyline
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth={2.2}
                      points={polyPts}
                    />
                    {pts.map((p, idx) => (
                      <g
                        key={idx}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                      >
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={hoveredIdx === idx ? 5 : 3.5}
                          fill="#38bdf8"
                          stroke="var(--bg-panel)"
                          strokeWidth={1.5}
                        />
                        {idx % Math.max(1, Math.ceil(pts.length / 8)) === 0 && (
                          <text
                            x={p.x}
                            y={padT + plotH + 14}
                            textAnchor="middle"
                            fontSize={9.5}
                            fill="var(--text-muted)"
                          >
                            {p.label.length > 10 ? `${p.label.slice(0, 9)}..` : p.label}
                          </text>
                        )}
                      </g>
                    ))}
                  </g>
                );
              })()}
          </svg>
        )}
      </div>
    </div>
  );
}
