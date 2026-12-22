import React, { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { BatchResultSet, CellValue, UiLanguage } from '../../../shared/types';

export interface ResultTextViewProps {
  resultSet: BatchResultSet;
  language: UiLanguage;
  nullText: string;
}

type TextTableFormat = 'ascii' | 'markdown';

const MAX_PREVIEW_ROWS = 1000;

function stringifyCell(val: CellValue, nullText: string): string {
  if (val === null || val === undefined) return nullText || '[NULL]';
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val).replace(/\r?\n/g, ' ');
}

function buildTextTable(
  resultSet: BatchResultSet,
  nullText: string,
  format: TextTableFormat
): string {
  const cols = resultSet.columns;
  if (cols.length === 0) return '';

  const maxColWidth = 64;
  const headers = cols.map((c) => c.name);
  const previewRows = resultSet.rows.slice(0, MAX_PREVIEW_ROWS);
  const strRows = previewRows.map((row) =>
    cols.map((_, idx) => {
      const s = stringifyCell(row[idx], nullText);
      return s.length > maxColWidth ? `${s.slice(0, maxColWidth - 1)}…` : s;
    })
  );

  const widths = headers.map((h, i) => {
    let w = h.length;
    for (const r of strRows) {
      if (r[i].length > w) w = r[i].length;
    }
    return Math.max(w, 3);
  });

  if (format === 'markdown') {
    const esc = (s: string) => s.replace(/\|/g, '\\|');
    const hdrLine = `| ${headers.map((h, i) => esc(h).padEnd(widths[i])).join(' | ')} |`;
    const sepLine = `| ${widths.map((w) => '-'.repeat(w)).join(' | ')} |`;
    const bodyLines = strRows.map(
      (r) => `| ${r.map((c, i) => esc(c).padEnd(widths[i])).join(' | ')} |`
    );
    return [hdrLine, sepLine, ...bodyLines].join('\n');
  }

  const border = `+${widths.map((w) => '-'.repeat(w + 2)).join('+')}+`;
  const hdrLine = `| ${headers.map((h, i) => h.padEnd(widths[i])).join(' | ')} |`;
  const bodyLines = strRows.map(
    (r) => `| ${r.map((c, i) => c.padEnd(widths[i])).join(' | ')} |`
  );
  return [border, hdrLine, border, ...bodyLines, border].join('\n');
}

export function ResultTextView({
  resultSet,
  language,
  nullText,
}: ResultTextViewProps): React.JSX.Element {
  const [format, setFormat] = useState<TextTableFormat>('ascii');
  const [copied, setCopied] = useState(false);

  const textOutput = useMemo(
    () => buildTextTable(resultSet, nullText, format),
    [resultSet, nullText, format]
  );

  const handleCopy = (): void => {
    void navigator.clipboard.writeText(textOutput).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  if (resultSet.rows.length === 0) {
    return (
      <div
        className="flex h-full items-center justify-center p-6 text-xs"
        style={{ color: 'var(--text-muted)' }}
      >
        {language === 'id' ? 'Tidak ada baris data untuk ditampilkan.' : 'No rows to display.'}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex items-center gap-1.5">
          <div
            className="flex items-center gap-0.5 rounded-md p-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {(
              [
                { id: 'ascii', label: 'ASCII' },
                { id: 'markdown', label: 'Markdown' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFormat(opt.id)}
                className="rounded px-2 py-0.5 transition-colors"
                style={{
                  backgroundColor:
                    format === opt.id ? 'var(--tab-active-bg)' : 'transparent',
                  color:
                    format === opt.id ? 'var(--accent-text)' : 'var(--text-muted)',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {resultSet.rows.length} {language === 'id' ? 'baris' : 'rows'} ·{' '}
            {resultSet.columns.length} {language === 'id' ? 'kolom' : 'cols'}
          </span>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="flex h-6 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
            color: copied ? 'var(--status-ok)' : 'var(--text-secondary)',
          }}
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          <span>
            {copied
              ? language === 'id'
                ? 'Disalin'
                : 'Copied'
              : language === 'id'
                ? 'Salin Semua'
                : 'Copy All'}
          </span>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-3">
        {resultSet.rows.length > MAX_PREVIEW_ROWS && (
          <div
            className="mb-2 rounded-md px-2.5 py-1.5 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--status-warn)',
            }}
          >
            {language === 'id'
              ? `Menampilkan ${MAX_PREVIEW_ROWS.toLocaleString()} baris pertama dari ${resultSet.rows.length.toLocaleString()} baris agar tampilan tetap ringan.`
              : `Showing first ${MAX_PREVIEW_ROWS.toLocaleString()} of ${resultSet.rows.length.toLocaleString()} rows to keep Text view responsive.`}
          </div>
        )}
        <pre
          className="select-text font-mono-tabular text-[11.5px] leading-relaxed"
          style={{ color: 'var(--text-primary)' }}
        >
          {textOutput}
        </pre>
      </div>
    </div>
  );
}
