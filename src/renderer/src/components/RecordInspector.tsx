import React, { useState } from 'react';
import { BookOpen, Check, Copy, X } from 'lucide-react';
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
              const inspected = inspectCellFormat(cellVal);
              const { formatted } = inspected;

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
