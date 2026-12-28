import React, { useMemo, useState } from 'react';
import {
  ArrowDownAZ,
  BookOpen,
  Check,
  Copy,
  EyeOff,
  GitCompareArrows,
  Pin,
  PinOff,
  X,
} from 'lucide-react';
import type { CellValue } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';

function formatXmlString(xml: string): string {
  const tokens = xml.replace(/>\s*</g, '><').split(/(<[^>]+>)/g).filter(Boolean);
  let indent = 0;
  const lines: string[] = [];
  for (const tok of tokens) {
    if (tok.startsWith('</')) {
      indent = Math.max(0, indent - 1);
      lines.push(`${'  '.repeat(indent)}${tok}`);
    } else if (tok.startsWith('<') && !tok.endsWith('/>') && !tok.startsWith('<?') && !tok.startsWith('<!')) {
      lines.push(`${'  '.repeat(indent)}${tok}`);
      indent++;
    } else {
      lines.push(`${'  '.repeat(indent)}${tok}`);
    }
  }
  return lines.join('\n');
}

function inspectCellFormat(val: CellValue): {
  kind: 'json' | 'xml' | 'image' | 'hex' | 'text';
  formatted: string;
  imageSrc?: string;
  hexBytes?: number;
} {
  if (typeof val !== 'string') {
    return { kind: 'text', formatted: val === null ? '' : String(val) };
  }
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      return { kind: 'json', formatted: JSON.stringify(parsed, null, 2) };
    } catch {
      // fall through
    }
  }
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|svg\+xml);base64,/i.test(trimmed)) {
    return { kind: 'image', formatted: trimmed, imageSrc: trimmed };
  }
  if (/^(?:iVBORw0KGgo|\/9j\/|R0lGOD)/i.test(trimmed) && trimmed.length > 32) {
    const mime = trimmed.startsWith('/9j/')
      ? 'image/jpeg'
      : trimmed.startsWith('R0lGOD')
        ? 'image/gif'
        : 'image/png';
    return { kind: 'image', formatted: trimmed, imageSrc: `data:${mime};base64,${trimmed}` };
  }
  if (/^0x[0-9a-f]+$/i.test(trimmed) && trimmed.length >= 6) {
    return {
      kind: 'hex',
      formatted: trimmed,
      hexBytes: Math.floor((trimmed.length - 2) / 2),
    };
  }
  if (trimmed.startsWith('<') && trimmed.endsWith('>') && trimmed.length > 4) {
    return { kind: 'xml', formatted: formatXmlString(trimmed) };
  }
  return { kind: 'text', formatted: val };
}

export function RecordInspector(): React.JSX.Element | null {
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const inspectedRow = useWorkspaceStore((s) => s.inspectedRow);
  const language = useWorkspaceStore((s) => s.language);
  const closeInspector = useWorkspaceStore((s) => s.closeInspector);

  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [filterCol, setFilterCol] = useState('');
  const [hideNulls, setHideNulls] = useState(false);
  const [sortAlpha, setSortAlpha] = useState(false);
  const [onlyDiffs, setOnlyDiffs] = useState(false);
  const [pinnedRow, setPinnedRow] = useState<typeof inspectedRow>(null);

  const pinnedMap = useMemo(() => {
    if (!pinnedRow) return null;
    const map = new Map<string, CellValue>();
    pinnedRow.columns.forEach((c, i) => {
      map.set(c.name, pinnedRow.row[i] ?? null);
    });
    return map;
  }, [pinnedRow]);

  if (!inspectorOpen) {
    return null;
  }

  const t = getTranslations(language);
  const lower = filterCol.trim().toLowerCase();

  const handleCopyValue = async (idx: number, raw: string): Promise<void> => {
    await navigator.clipboard.writeText(raw);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1200);
  };

  const visibleEntries = inspectedRow
    ? inspectedRow.columns
        .map((col, idx) => {
          const cellVal = inspectedRow.row[idx] ?? null;
          const inspected = inspectCellFormat(cellVal);
          const hasPinned = pinnedMap !== null && pinnedRow?.rowIndex !== inspectedRow.rowIndex;
          const pinnedVal = hasPinned && pinnedMap.has(col.name) ? pinnedMap.get(col.name) ?? null : undefined;
          const isDifferent =
            hasPinned &&
            pinnedVal !== undefined &&
            String(pinnedVal ?? '') !== String(cellVal ?? '');
          return { col, idx, cellVal, inspected, pinnedVal, isDifferent };
        })
        .filter(({ col, cellVal, inspected, isDifferent }) => {
          if (hideNulls && (cellVal === null || cellVal === undefined)) return false;
          if (onlyDiffs && pinnedRow && pinnedRow.rowIndex !== inspectedRow.rowIndex && !isDifferent) {
            return false;
          }
          if (!lower) return true;
          return (
            col.name.toLowerCase().includes(lower) ||
            inspected.formatted.toLowerCase().includes(lower)
          );
        })
        .sort((a, b) => (sortAlpha ? a.col.name.localeCompare(b.col.name) : a.idx - b.idx))
    : [];

  const diffCount =
    inspectedRow && pinnedRow && pinnedRow.rowIndex !== inspectedRow.rowIndex && pinnedMap
      ? inspectedRow.columns.reduce((acc, col, idx) => {
          if (!pinnedMap.has(col.name)) return acc;
          const cur = inspectedRow.row[idx] ?? null;
          const pin = pinnedMap.get(col.name) ?? null;
          return String(cur ?? '') !== String(pin ?? '') ? acc + 1 : acc;
        }, 0)
      : 0;

  const handleCopyAllJson = async (): Promise<void> => {
    if (!inspectedRow) return;
    const obj: Record<string, CellValue> = {};
    for (const entry of visibleEntries) {
      obj[entry.col.name] = entry.cellVal;
    }
    await navigator.clipboard.writeText(JSON.stringify(obj, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1400);
  };

  return (
    <aside
      className="flex h-full shrink-0 flex-col border-l"
      style={{
        width: 'min(300px, 34vw)',
        minWidth: '215px',
        backgroundColor: 'var(--bg-panel)',
        borderColor: 'var(--border-hairline)',
      }}
      aria-label="Record Value Inspector"
    >
      {/* Row-2 Flush 36px Header aligned horizontally with SQL Tab Strip (like reference right panel) */}
      <div
        className="flex h-[36px] shrink-0 items-center justify-between border-b px-3"
        style={{
          backgroundColor: 'var(--bg-tabstrip)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-xs font-semibold">{t.recordInspectorTitle}</span>
          {inspectedRow && (
            <span
              className="shrink-0 rounded-full px-1.5 py-0.2 text-[10px] font-mono-tabular"
              style={{
                backgroundColor: 'var(--bg-hover)',
                color: 'var(--text-muted)',
              }}
            >
              #{inspectedRow.rowIndex}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={closeInspector}
          aria-label="Close Record Inspector"
          className="rounded-md p-1 transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {!inspectedRow ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <BookOpen className="mb-2 h-6 w-6 opacity-40" style={{ color: 'var(--text-muted)' }} />
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {language === 'id'
              ? 'Klik baris mana pun di tabel hasil untuk melihat seluruh nilai kolom dan pratinjau JSON secara vertikal.'
              : 'Click any row in a result grid to inspect all column values and formatted JSON fields vertically.'}
          </p>
        </div>
      ) : (
        <>
          <div
            className="space-y-2 border-b px-2.5 py-2"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <input
              type="search"
              aria-label={t.filterColumnsPlaceholder}
              value={filterCol}
              onChange={(e) => setFilterCol(e.target.value)}
              placeholder={
                language === 'id' ? 'Cari kolom atau nilai...' : 'Filter columns or values...'
              }
              className="w-full rounded-lg px-2.5 py-1 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            />

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setHideNulls((v) => !v)}
                title={language === 'id' ? 'Sembunyikan kolom NULL' : 'Hide NULL columns'}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: hideNulls ? 'var(--accent-soft)' : 'var(--bg-control)',
                  border: `1px solid ${hideNulls ? 'var(--btn-primary-border)' : 'var(--border-hairline)'}`,
                  color: hideNulls ? 'var(--accent-text)' : 'var(--text-secondary)',
                }}
              >
                <EyeOff className="h-3 w-3" />
                <span>Hide NULL</span>
              </button>

              <button
                type="button"
                onClick={() => setSortAlpha((v) => !v)}
                title={language === 'id' ? 'Urutkan kolom A–Z' : 'Sort columns A–Z'}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: sortAlpha ? 'var(--accent-soft)' : 'var(--bg-control)',
                  border: `1px solid ${sortAlpha ? 'var(--btn-primary-border)' : 'var(--border-hairline)'}`,
                  color: sortAlpha ? 'var(--accent-text)' : 'var(--text-secondary)',
                }}
              >
                <ArrowDownAZ className="h-3 w-3" />
                <span>A–Z</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (pinnedRow) {
                    setPinnedRow(null);
                    setOnlyDiffs(false);
                  } else {
                    setPinnedRow(inspectedRow);
                  }
                }}
                title={
                  pinnedRow
                    ? language === 'id'
                      ? `Lepas pin baris #${pinnedRow.rowIndex}`
                      : `Unpin row #${pinnedRow.rowIndex}`
                    : language === 'id'
                      ? 'Pin baris ini untuk dibandingkan dengan baris lain'
                      : 'Pin this row to compare against another row'
                }
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: pinnedRow ? 'rgba(251, 191, 36, 0.14)' : 'var(--bg-control)',
                  border: `1px solid ${pinnedRow ? 'rgba(251, 191, 36, 0.4)' : 'var(--border-hairline)'}`,
                  color: pinnedRow ? '#fbbf24' : 'var(--text-secondary)',
                }}
              >
                {pinnedRow ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                <span>{pinnedRow ? `#${pinnedRow.rowIndex}` : 'Pin'}</span>
              </button>

              {pinnedRow && pinnedRow.rowIndex !== inspectedRow.rowIndex && (
                <button
                  type="button"
                  onClick={() => setOnlyDiffs((v) => !v)}
                  title={language === 'id' ? 'Tampilkan hanya kolom yang berbeda' : 'Show only differing columns'}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: onlyDiffs ? 'rgba(251, 191, 36, 0.18)' : 'var(--bg-control)',
                    border: `1px solid ${onlyDiffs ? 'rgba(251, 191, 36, 0.45)' : 'var(--border-hairline)'}`,
                    color: '#fbbf24',
                  }}
                >
                  <GitCompareArrows className="h-3 w-3" />
                  <span>Diff ({diffCount})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleCopyAllJson()}
                title={language === 'id' ? 'Salin baris ini sebagai JSON' : 'Copy visible fields as JSON'}
                className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: copiedJson ? 'var(--status-ok)' : 'var(--text-secondary)',
                }}
              >
                {copiedJson ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>JSON</span>
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
            {visibleEntries.length === 0 ? (
              <div className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                {language === 'id' ? 'Tidak ada kolom yang cocok.' : 'No matching columns.'}
              </div>
            ) : (
              visibleEntries.map(({ col, idx, cellVal, inspected, pinnedVal, isDifferent }) => {
                const { formatted } = inspected;

                return (
                  <div
                    key={`${col.name}-${idx}`}
                    className="rounded-xl p-2.5"
                    style={{
                      backgroundColor: isDifferent ? 'rgba(251, 191, 36, 0.08)' : 'var(--bg-control)',
                      border: `1px solid ${isDifferent ? 'rgba(251, 191, 36, 0.45)' : 'var(--border-hairline)'}`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-xs font-semibold font-mono-tabular">
                          {col.name}
                        </span>
                        <span
                          className="shrink-0 text-[10px] font-mono-tabular lowercase"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {col.dataType}
                        </span>
                        {isDifferent && (
                          <span
                            className="rounded px-1 text-[9.5px] font-semibold uppercase"
                            style={{
                              backgroundColor: 'rgba(251, 191, 36, 0.18)',
                              color: '#fbbf24',
                            }}
                          >
                            DIFF
                          </span>
                        )}
                        {inspected.kind !== 'text' && (
                          <span
                            className="rounded px-1 text-[9.5px] font-semibold uppercase"
                            style={{
                              backgroundColor: 'var(--accent-soft)',
                              color: 'var(--accent-text)',
                            }}
                          >
                            {inspected.kind === 'hex'
                              ? `HEX (${inspected.hexBytes}B)`
                              : inspected.kind}
                          </span>
                        )}
                      </div>

                      {cellVal !== null && (
                        <button
                          type="button"
                          aria-label={`Copy ${col.name} value`}
                          onClick={() => void handleCopyValue(idx, formatted)}
                          className="rounded-md p-1 transition-colors hover:bg-[var(--bg-hover)]"
                        >
                          {copiedIdx === idx ? (
                            <Check className="h-3 w-3" style={{ color: 'var(--status-ok)' }} />
                          ) : (
                            <Copy className="h-3 w-3" style={{ color: 'var(--text-muted)' }} />
                          )}
                        </button>
                      )}
                    </div>

                    <div className="mt-1.5 font-mono-tabular text-xs">
                      {cellVal === null ? (
                        <span className="italic opacity-60" style={{ color: 'var(--text-muted)' }}>
                          null
                        </span>
                      ) : inspected.imageSrc ? (
                        <div className="space-y-1.5">
                          <img
                            src={inspected.imageSrc}
                            alt={col.name}
                            className="max-h-36 max-w-full rounded-lg border object-contain"
                            style={{ borderColor: 'var(--border-hairline)' }}
                          />
                          <pre className="max-h-16 overflow-auto whitespace-pre-wrap break-all text-[10px] opacity-65">
                            {formatted.slice(0, 120)}...
                          </pre>
                        </div>
                      ) : (
                        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all leading-relaxed">
                          {formatted}
                        </pre>
                      )}

                      {isDifferent && pinnedRow && (
                        <div
                          className="mt-1.5 border-t pt-1.5 text-[10.5px]"
                          style={{
                            borderColor: 'rgba(251, 191, 36, 0.22)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          <span style={{ color: '#fbbf24' }}>#{pinnedRow.rowIndex}:</span>{' '}
                          <span className="break-all">
                            {pinnedVal === null ? 'null' : String(pinnedVal)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </aside>
  );
}
