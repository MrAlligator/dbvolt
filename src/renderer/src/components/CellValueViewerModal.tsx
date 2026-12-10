import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, FileJson, X } from 'lucide-react';
import type { CellValue } from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';

export interface CellValueViewerModalProps {
  open: boolean;
  columnName: string;
  dataType: string;
  value: CellValue;
  t: TranslationDictionary;
  onClose: () => void;
}

export function CellValueViewerModal({
  open,
  columnName,
  dataType,
  value,
  t,
  onClose,
}: CellValueViewerModalProps): React.JSX.Element | null {
  const [rawMode, setRawMode] = useState(false);
  const [copied, setCopied] = useState(false);

  const parsedJson = useMemo(() => {
    if (value === null || value === undefined) return null;
    const str = String(value).trim();
    if (
      (str.startsWith('{') && str.endsWith('}')) ||
      (str.startsWith('[') && str.endsWith(']'))
    ) {
      try {
        return JSON.stringify(JSON.parse(str), null, 2);
      } catch {
        return null;
      }
    }
    return null;
  }, [value]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const displayText =
    value === null || value === undefined
      ? 'NULL'
      : parsedJson && !rawMode
        ? parsedJson
        : String(value);

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(displayText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={columnName}
      onClick={onClose}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between gap-2 border-b px-4 py-2.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <FileJson className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <span className="truncate font-mono-tabular text-xs font-semibold">
              {columnName}
            </span>
            <span
              className="rounded px-1.5 py-0.5 font-mono-tabular text-[10px] lowercase"
              style={{
                backgroundColor: 'var(--bg-control)',
                color: 'var(--text-muted)',
              }}
            >
              {dataType}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {parsedJson && (
              <div
                className="flex items-center rounded-lg p-0.5 text-[11px]"
                style={{ backgroundColor: 'var(--bg-control)' }}
              >
                <button
                  type="button"
                  onClick={() => setRawMode(false)}
                  className="rounded-md px-2 py-0.5 font-medium"
                  style={{
                    backgroundColor: !rawMode ? 'var(--bg-popover)' : 'transparent',
                    color: !rawMode ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  {t.resPrettyJsonMode}
                </button>
                <button
                  type="button"
                  onClick={() => setRawMode(true)}
                  className="rounded-md px-2 py-0.5 font-medium"
                  style={{
                    backgroundColor: rawMode ? 'var(--bg-popover)' : 'transparent',
                    color: rawMode ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  {t.resRawTextMode}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                border: '1px solid var(--border-hairline)',
                color: copied ? 'var(--status-ok)' : 'var(--text-secondary)',
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? t.copiedToast : t.copyMenuBtn}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={t.closeWindow}
              className="rounded-lg p-1 transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-4">
          <pre
            className="overflow-auto rounded-xl p-3.5 font-mono-tabular text-xs leading-relaxed whitespace-pre-wrap break-words select-text"
            style={{
              backgroundColor: 'var(--bg-app)',
              border: '1px solid var(--border-hairline)',
              color: value === null ? 'var(--text-muted)' : 'var(--text-primary)',
            }}
          >
            {displayText}
          </pre>
        </div>
      </div>
    </div>,
    document.body
  );
}
