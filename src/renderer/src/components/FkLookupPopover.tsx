import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Link2, Loader2, Search } from 'lucide-react';
import type {
  CellValue,
  ColumnMeta,
  DbDialect,
  ForeignKeyRef,
} from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';
import { fetchObjectDataWithFallback } from '../utils/object-data-client';

export interface FkLookupPopoverProps {
  open: boolean;
  anchorRect: DOMRect | null;
  connectionId: string;
  database: string;
  dialect: DbDialect;
  fk: ForeignKeyRef;
  currentText: string;
  t: TranslationDictionary;
  onSelectValue: (valueText: string) => void;
  onClose: () => void;
}

function pickBestLabelColIndex(columns: ColumnMeta[], fkColIdx: number): number {
  const preferredIdx = columns.findIndex(
    (c, idx) =>
      idx !== fkColIdx &&
      /^(name|title|label|username|full_name|role_name|role|code|email|description|nama|judul|keterangan)$/i.test(
        c.name
      )
  );
  if (preferredIdx >= 0) return preferredIdx;

  const partialIdx = columns.findIndex(
    (c, idx) => idx !== fkColIdx && /(name|title|label|code|nama)/i.test(c.name)
  );
  if (partialIdx >= 0) return partialIdx;

  const stringIdx = columns.findIndex(
    (c, idx) =>
      idx !== fkColIdx &&
      /(char|text|string)/i.test(c.dataType || '')
  );
  if (stringIdx >= 0) return stringIdx;

  return columns.findIndex((_, idx) => idx !== fkColIdx);
}

function resolveDefaultFkSchema(dialect: DbDialect, database: string): string {
  if (dialect === 'mssql') return 'dbo';
  if (dialect === 'postgres') return 'public';
  if (dialect === 'sqlite') return 'main';
  return database;
}

export function FkLookupPopover({
  open,
  anchorRect,
  connectionId,
  database,
  dialect,
  fk,
  currentText,
  t,
  onSelectValue,
  onClose,
}: FkLookupPopoverProps): React.JSX.Element | null {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [columns, setColumns] = useState<ColumnMeta[]>([]);
  const [rows, setRows] = useState<CellValue[][]>([]);
  const [localSearch, setLocalSearch] = useState('');

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      const target = e.target as HTMLElement | null;
      if (
        popoverRef.current?.contains(target) ||
        target?.closest?.('[data-dbvolt-cell-editor="true"]')
      ) {
        return;
      }
      onClose();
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
  }, [onClose, open]);

  useEffect(() => {
    if (!open || !connectionId || !database) return;
    let cancelled = false;
    setLoading(true);
    setLocalSearch('');

    void fetchObjectDataWithFallback(window.dbvolt, dialect, {
      connectionId,
      database,
      schema: fk.referencedSchema || resolveDefaultFkSchema(dialect, database),
      table: fk.referencedTable,
      page: 1,
      pageSize: 80,
    })
      .then((res) => {
        if (cancelled) return;
        setColumns(res.columns);
        setRows(res.rows);
      })
      .catch(() => {
        if (cancelled) return;
        setColumns([]);
        setRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    connectionId,
    database,
    dialect,
    fk.referencedColumn,
    fk.referencedSchema,
    fk.referencedTable,
    open,
  ]);

  const items = useMemo(() => {
    if (columns.length === 0 || rows.length === 0) return [];
    const fkIdx = Math.max(
      0,
      columns.findIndex((c) => c.name.toLowerCase() === fk.referencedColumn.toLowerCase())
    );
    const labelIdx = pickBestLabelColIndex(columns, fkIdx);
    const filter = (localSearch.trim() || '').toLowerCase();

    return rows
      .map((r) => {
        const keyVal = r[fkIdx];
        const keyStr = keyVal === null || keyVal === undefined ? '' : String(keyVal);
        const labelVal = labelIdx >= 0 ? r[labelIdx] : null;
        const labelStr =
          labelVal === null || labelVal === undefined ? '' : String(labelVal);
        return { keyStr, labelStr };
      })
      .filter((entry) => {
        if (!entry.keyStr) return false;
        if (!filter) return true;
        return (
          entry.keyStr.toLowerCase().includes(filter) ||
          entry.labelStr.toLowerCase().includes(filter)
        );
      })
      .slice(0, 50);
  }, [columns, fk.referencedColumn, localSearch, rows]);

  if (!open || !anchorRect || typeof document === 'undefined') {
    return null;
  }

  const width = 276;
  const left = Math.max(8, Math.min(anchorRect.left, window.innerWidth - width - 10));
  const openAbove = anchorRect.bottom + 225 > window.innerHeight;

  return createPortal(
    <div
      ref={popoverRef}
      data-dbvolt-fk-popover="true"
      role="listbox"
      aria-label={`Foreign key options from ${fk.referencedTable}`}
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).tagName !== 'INPUT') {
          e.preventDefault();
        }
      }}
      className="dbvolt-pane-enter fixed z-[115] flex flex-col overflow-hidden rounded-xl shadow-2xl"
      style={{
        width: `${width}px`,
        left: `${left}px`,
        top: openAbove ? undefined : `${anchorRect.bottom + 4}px`,
        bottom: openAbove ? `${window.innerHeight - anchorRect.top + 4}px` : undefined,
        maxHeight: '216px',
        backgroundColor: 'var(--bg-popover)',
        border: '1px solid var(--border-popover)',
        color: 'var(--text-primary)',
      }}
    >
      <div
        className="flex items-center justify-between gap-1.5 border-b px-2.5 py-1.5 text-[10.5px]"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-muted)',
        }}
      >
        <span className="flex items-center gap-1 truncate font-mono-tabular">
          <Link2 className="h-3 w-3 shrink-0" style={{ color: 'var(--fk-link)' }} />
          <span className="truncate">
            {fk.referencedTable}.{fk.referencedColumn}
          </span>
        </span>
      </div>

      <div
        className="flex items-center gap-1.5 border-b px-2.5 py-1"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
        <input
          type="text"
          value={localSearch}
          onChange={(e) => setLocalSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && items.length > 0) {
              e.preventDefault();
              onSelectValue(items[0].keyStr);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
          }}
          placeholder={t.resFkLookupPlaceholder}
          className="min-w-0 flex-1 bg-transparent text-[11px] focus:outline-none"
          style={{ color: 'var(--text-primary)' }}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1 font-mono-tabular text-xs">
        {loading ? (
          <div
            className="flex items-center gap-1.5 px-2 py-2 text-[11px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>{t.resFkLoading}</span>
          </div>
        ) : items.length === 0 ? (
          <div className="px-2 py-2 font-sans text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {t.resFkNoMatches}
          </div>
        ) : (
          items.map((entry, idx) => {
            const selected = entry.keyStr === currentText.trim();
            return (
              <button
                key={`${entry.keyStr}-${idx}`}
                type="button"
                role="option"
                aria-selected={selected}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelectValue(entry.keyStr);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: selected ? 'var(--accent-soft)' : undefined,
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="shrink-0 font-semibold"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    {entry.keyStr}
                  </span>
                  {entry.labelStr && (
                    <span
                      className="truncate font-sans text-[11.5px]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {entry.labelStr}
                    </span>
                  )}
                </div>
                {selected && (
                  <Check className="h-3 w-3 shrink-0" style={{ color: 'var(--status-ok)' }} />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>,
    document.body
  );
}
