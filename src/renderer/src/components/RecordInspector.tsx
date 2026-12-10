import React, { useState } from 'react';
import { BookOpen, Check, Copy, X } from 'lucide-react';
import type { CellValue } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';

function tryFormatJson(val: CellValue): { isJson: boolean; formatted: string } {
  if (typeof val !== 'string') {
    return { isJson: false, formatted: val === null ? '' : String(val) };
  }
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      return { isJson: true, formatted: JSON.stringify(parsed, null, 2) };
    } catch {
      return { isJson: false, formatted: val };
    }
  }
  return { isJson: false, formatted: val };
}

export function RecordInspector(): React.JSX.Element | null {
  const inspectorOpen = useWorkspaceStore((s) => s.inspectorOpen);
  const inspectedRow = useWorkspaceStore((s) => s.inspectedRow);
  const language = useWorkspaceStore((s) => s.language);
  const closeInspector = useWorkspaceStore((s) => s.closeInspector);

  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [filterCol, setFilterCol] = useState('');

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
            className="border-b px-2.5 py-2"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <input
              type="search"
              aria-label={t.filterColumnsPlaceholder}
              value={filterCol}
              onChange={(e) => setFilterCol(e.target.value)}
              placeholder={t.filterColumnsPlaceholder}
              className="w-full rounded-lg px-2.5 py-1 text-xs"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            />
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
            {inspectedRow.columns.map((col, idx) => {
              if (lower && !col.name.toLowerCase().includes(lower)) {
                return null;
              }
              const cellVal = inspectedRow.row[idx] ?? null;
              const { isJson, formatted } = tryFormatJson(cellVal);

              return (
                <div
                  key={`${col.name}-${idx}`}
                  className="rounded-xl p-2.5"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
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
                      {isJson && (
                        <span
                          className="rounded px-1 text-[9.5px] font-semibold"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-text)',
                          }}
                        >
                          JSON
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
                    ) : (
                      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all leading-relaxed">
                        {formatted}
                      </pre>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
}
