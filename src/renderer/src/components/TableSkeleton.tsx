import React from 'react';

const CELL_WIDTH_PATTERN = ['68%', '46%', '82%', '54%', '74%', '40%', '62%', '50%'];
const HEADER_NAME_WIDTHS = ['84px', '110px', '132px', '96px', '118px', '90px'];
const HEADER_TYPE_WIDTHS = ['56px', '68px', '74px', '52px', '64px', '58px'];
const CODE_LINE_WIDTHS = [
  '42%',
  '28%',
  '64%',
  '58%',
  '73%',
  '51%',
  '36%',
  '68%',
  '45%',
  '60%',
  '30%',
  '18%',
];

export function LoadingProgressBar({ visible }: { visible: boolean }): React.JSX.Element | null {
  if (!visible) return null;
  return (
    <div className="dbvolt-progress-track shrink-0" role="progressbar" aria-label="Loading data">
      <div className="dbvolt-progress-fill" />
    </div>
  );
}

export function DataGridSkeletonHeaderCells({ count = 6 }: { count?: number }): React.JSX.Element {
  return (
    <>
      {Array.from({ length: count }).map((_, cIdx) => (
        <th
          key={`skel-head-${cIdx}`}
          className="min-w-36 border-b border-r px-2.5 py-1.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div
            className="dbvolt-skeleton-bar h-3"
            style={{ width: HEADER_NAME_WIDTHS[cIdx % HEADER_NAME_WIDTHS.length] }}
          />
          <div
            className="dbvolt-skeleton-bar mt-1.5 h-2.5 opacity-70"
            style={{ width: HEADER_TYPE_WIDTHS[cIdx % HEADER_TYPE_WIDTHS.length] }}
          />
        </th>
      ))}
    </>
  );
}

export function DataGridSkeletonRows({
  columnCount,
  rowCount = 12,
}: {
  columnCount: number;
  rowCount?: number;
}): React.JSX.Element {
  const effectiveCols = Math.max(1, columnCount);
  return (
    <>
      {Array.from({ length: rowCount }).map((_, rIdx) => (
        <tr
          key={`skel-row-${rIdx}`}
          className="border-b"
          style={{
            borderColor: 'var(--border-hairline)',
            opacity: Math.max(0.32, 1 - rIdx * 0.052),
          }}
        >
          <td
            className="border-r px-2.5 py-2 text-center"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="dbvolt-skeleton-bar mx-auto h-2.5 w-4" />
          </td>
          {Array.from({ length: effectiveCols }).map((__, cIdx) => {
            const w = CELL_WIDTH_PATTERN[(rIdx * 3 + cIdx) % CELL_WIDTH_PATTERN.length];
            return (
              <td
                key={`skel-cell-${rIdx}-${cIdx}`}
                className="min-w-36 border-r px-2.5 py-2"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div className="dbvolt-skeleton-bar h-3" style={{ width: w }} />
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

export function FullGridSkeleton({
  columnCount = 6,
  rowCount = 10,
}: {
  columnCount?: number;
  rowCount?: number;
}): React.JSX.Element {
  return (
    <div className="min-h-0 flex-1 overflow-hidden">
      <table className="w-full border-collapse text-left text-xs">
        <thead style={{ backgroundColor: 'var(--bg-panel)' }}>
          <tr>
            <th
              className="w-12 border-b border-r px-2.5 py-1.5 text-center font-mono-tabular text-[11px] font-medium"
              style={{
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-muted)',
              }}
            >
              #
            </th>
            <DataGridSkeletonHeaderCells count={columnCount} />
          </tr>
        </thead>
        <tbody>
          <DataGridSkeletonRows columnCount={columnCount} rowCount={rowCount} />
        </tbody>
      </table>
    </div>
  );
}

export function StructureSkeletonRows({
  readOnly = false,
  rowCount = 9,
}: {
  readOnly?: boolean;
  rowCount?: number;
}): React.JSX.Element {
  return (
    <>
      {Array.from({ length: rowCount }).map((_, idx) => (
        <tr
          key={`struct-skel-${idx}`}
          className="border-b"
          style={{
            borderColor: 'var(--border-hairline)',
            opacity: Math.max(0.35, 1 - idx * 0.06),
          }}
        >
          <td
            className="border-r px-2 py-2 text-center"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="dbvolt-skeleton-bar mx-auto h-2.5 w-4" />
          </td>
          {!readOnly && (
            <td
              className="border-r px-2 py-2"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div className="dbvolt-skeleton-bar mx-auto h-3 w-14" />
            </td>
          )}
          <td className="border-r px-2.5 py-2" style={{ borderColor: 'var(--border-hairline)' }}>
            <div
              className="dbvolt-skeleton-bar h-3"
              style={{ width: CELL_WIDTH_PATTERN[idx % CELL_WIDTH_PATTERN.length] }}
            />
          </td>
          <td className="border-r px-2.5 py-2" style={{ borderColor: 'var(--border-hairline)' }}>
            <div className="dbvolt-skeleton-bar h-3 w-20" />
          </td>
          <td className="border-r px-2 py-2" style={{ borderColor: 'var(--border-hairline)' }}>
            <div className="dbvolt-skeleton-bar mx-auto h-3 w-8" />
          </td>
          <td className="border-r px-2 py-2" style={{ borderColor: 'var(--border-hairline)' }}>
            <div className="dbvolt-skeleton-bar mx-auto h-3.5 w-3.5" />
          </td>
          <td className="border-r px-2 py-2" style={{ borderColor: 'var(--border-hairline)' }}>
            <div className="dbvolt-skeleton-bar mx-auto h-3.5 w-3.5" />
          </td>
          <td className="border-r px-2.5 py-2" style={{ borderColor: 'var(--border-hairline)' }}>
            <div className="dbvolt-skeleton-bar h-3 w-16" />
          </td>
          <td className="border-r px-2.5 py-2" style={{ borderColor: 'var(--border-hairline)' }}>
            <div className="dbvolt-skeleton-bar h-3 w-24" />
          </td>
          <td className="px-2.5 py-2">
            <div className="dbvolt-skeleton-bar h-3 w-20" />
          </td>
        </tr>
      ))}
    </>
  );
}

export function CodeDefinitionSkeleton(): React.JSX.Element {
  return (
    <div className="min-h-0 flex-1 space-y-2.5 overflow-hidden px-4 py-3">
      {CODE_LINE_WIDTHS.map((width, idx) => (
        <div
          key={`ddl-skel-${idx}`}
          className="flex items-center gap-3"
          style={{ opacity: Math.max(0.35, 1 - idx * 0.05) }}
        >
          <div className="dbvolt-skeleton-bar h-2.5 w-5 shrink-0 opacity-60" />
          <div
            className="dbvolt-skeleton-bar h-3"
            style={{
              width,
              marginLeft: idx >= 2 && idx <= 9 ? '18px' : '0px',
            }}
          />
        </div>
      ))}
    </div>
  );
}
