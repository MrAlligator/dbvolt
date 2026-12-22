import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Ban,
  ChevronRight,
  Columns3,
  Copy,
  Edit3,
  Eye,
  Filter,
  FilterX,
  PaintBucket,
  Pin,
  PinOff,
  Plus,
} from 'lucide-react';
import type { CellValue } from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';

export type RowCopyFormat = 'json' | 'csv' | 'sql' | 'sql_update' | 'markdown';

export interface ResultCellContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  cellValue: CellValue;
  columnName: string;
  canEditCell: boolean;
  canSetNull: boolean;
  canDuplicateRow?: boolean;
  multiSameColCount: number;
  isPinned: boolean;
  hasActiveFilter: boolean;
  t: TranslationDictionary;
  onClose: () => void;
  onEdit: () => void;
  onSetNull: () => void;
  onDuplicateRow?: () => void;
  onFillSelected: () => void;
  onViewFull: () => void;
  onCopyCell: () => void;
  onCopyColumn: () => void;
  onCopyAsIn?: () => void;
  onCopyRowAs: (format: RowCopyFormat) => void;
  onFilterEquals: () => void;
  onFilterNotEquals: () => void;
  onClearFilter: () => void;
  onTogglePin: () => void;
}

export function ResultCellContextMenu({
  open,
  x,
  y,
  cellValue,
  columnName,
  canEditCell,
  canSetNull,
  canDuplicateRow = false,
  multiSameColCount,
  isPinned,
  hasActiveFilter,
  t,
  onClose,
  onEdit,
  onSetNull,
  onDuplicateRow,
  onFillSelected,
  onViewFull,
  onCopyCell,
  onCopyColumn,
  onCopyAsIn,
  onCopyRowAs,
  onFilterEquals,
  onFilterNotEquals,
  onClearFilter,
  onTogglePin,
}: ResultCellContextMenuProps): React.JSX.Element | null {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [rowSubOpen, setRowSubOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      setRowSubOpen(false);
      return;
    }
    const onDown = (e: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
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
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onClose);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const menuWidth = 248;
  const estHeight = 340;
  const subWidth = 190;
  const clampedX = Math.max(8, Math.min(x, window.innerWidth - menuWidth - 10));
  const clampedY = Math.max(8, Math.min(y, window.innerHeight - estHeight - 10));
  const subOpensLeft = clampedX + menuWidth + subWidth > window.innerWidth - 10;

  const valPreview =
    cellValue === null || cellValue === undefined
      ? 'NULL'
      : String(cellValue).slice(0, 18) + (String(cellValue).length > 18 ? '…' : '');

  const run = (fn: () => void): void => {
    onClose();
    fn();
  };

  const itemClass =
    'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-40';

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Result cell actions for ${columnName}`}
      onContextMenu={(e) => e.preventDefault()}
      className="dbvolt-pane-enter fixed z-[115] rounded-xl p-1.5 shadow-2xl select-none"
      style={{
        left: `${clampedX}px`,
        top: `${clampedY}px`,
        width: `${menuWidth}px`,
        backgroundColor: 'var(--bg-popover)',
        border: '1px solid var(--border-popover)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Edit & View */}
      <button
        type="button"
        role="menuitem"
        disabled={!canEditCell}
        onMouseEnter={() => setRowSubOpen(false)}
        onClick={() => run(onEdit)}
        className={itemClass}
      >
        <span className="flex items-center gap-2 font-medium">
          <Edit3 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
          <span>{t.resEditCell}</span>
        </span>
        <kbd className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          Enter
        </kbd>
      </button>

      {canEditCell && multiSameColCount >= 2 && (
        <button
          type="button"
          role="menuitem"
          onMouseEnter={() => setRowSubOpen(false)}
          onClick={() => run(onFillSelected)}
          className={itemClass}
        >
          <span className="flex items-center gap-2">
            <PaintBucket className="h-3.5 w-3.5" style={{ color: 'var(--btn-run-fg)' }} />
            <span className="truncate">
              {t.resFillSelectedCells} ({multiSameColCount})
            </span>
          </span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        disabled={!canEditCell || !canSetNull}
        onMouseEnter={() => setRowSubOpen(false)}
        onClick={() => run(onSetNull)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <Ban className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>{t.objSetNull}</span>
        </span>
      </button>

      {canDuplicateRow && onDuplicateRow && (
        <button
          type="button"
          role="menuitem"
          onMouseEnter={() => setRowSubOpen(false)}
          onClick={() => run(onDuplicateRow)}
          className={itemClass}
        >
          <span className="flex items-center gap-2">
            <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />
            <span className="truncate">{t.rowCtxDuplicateRow}</span>
          </span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        onMouseEnter={() => setRowSubOpen(false)}
        onClick={() => run(onViewFull)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <Eye className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
          <span className="truncate">{t.resViewFullValue}</span>
        </span>
      </button>

      <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

      {/* Copy */}
      <button
        type="button"
        role="menuitem"
        onMouseEnter={() => setRowSubOpen(false)}
        onClick={() => run(onCopyCell)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <Copy className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>{t.resCopyCell}</span>
        </span>
        <kbd className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          Ctrl+C
        </kbd>
      </button>

      <button
        type="button"
        role="menuitem"
        onMouseEnter={() => setRowSubOpen(false)}
        onClick={() => run(onCopyColumn)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          <Columns3 className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span className="truncate">
            {t.resCopyColumn} ({columnName})
          </span>
        </span>
      </button>

      {onCopyAsIn && (
        <button
          type="button"
          role="menuitem"
          onMouseEnter={() => setRowSubOpen(false)}
          onClick={() => run(onCopyAsIn)}
          className={itemClass}
        >
          <span className="flex items-center gap-2">
            <Filter className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
            <span className="truncate">
              Copy as Query IN ({columnName})
            </span>
          </span>
        </button>
      )}

      <div className="relative" onMouseEnter={() => setRowSubOpen(true)}>
        <button
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={rowSubOpen}
          onClick={() => setRowSubOpen((v) => !v)}
          className={itemClass}
          style={{ backgroundColor: rowSubOpen ? 'var(--accent-soft)' : undefined }}
        >
          <span className="flex items-center gap-2">
            <Copy className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
            <span>{t.resCopyRowAsMenu}</span>
          </span>
          <ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
        </button>

        {rowSubOpen && (
          <div
            role="menu"
            className="dbvolt-pane-enter absolute top-0 z-[120] rounded-xl p-1.5 shadow-2xl"
            style={{
              width: `${subWidth}px`,
              left: subOpensLeft ? undefined : 'calc(100% + 4px)',
              right: subOpensLeft ? 'calc(100% + 4px)' : undefined,
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
              color: 'var(--text-primary)',
            }}
          >
            {(
              [
                ['json', 'JSON Object'],
                ['csv', 'CSV Line'],
                ['sql', 'SQL INSERT'],
                ['sql_update', 'SQL UPDATE'],
                ['markdown', 'Markdown'],
              ] as const
            ).map(([fmt, label]) => (
              <button
                key={fmt}
                type="button"
                role="menuitem"
                onClick={() => run(() => onCopyRowAs(fmt))}
                className={itemClass}
              >
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="my-1 h-px" style={{ backgroundColor: 'var(--border-hairline)' }} />

      {/* Quick Filter & Pin Column */}
      <button
        type="button"
        role="menuitem"
        onMouseEnter={() => setRowSubOpen(false)}
        onClick={() => run(onFilterEquals)}
        className={itemClass}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Filter className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--status-ok)' }} />
          <span className="truncate">
            {t.resFilterEquals}: {valPreview}
          </span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        onMouseEnter={() => setRowSubOpen(false)}
        onClick={() => run(onFilterNotEquals)}
        className={itemClass}
      >
        <span className="flex min-w-0 items-center gap-2">
          <FilterX className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--status-warn)' }} />
          <span className="truncate">
            {t.resFilterNotEquals}: {valPreview}
          </span>
        </span>
      </button>

      {hasActiveFilter && (
        <button
          type="button"
          role="menuitem"
          onMouseEnter={() => setRowSubOpen(false)}
          onClick={() => run(onClearFilter)}
          className={itemClass}
        >
          <span className="flex items-center gap-2">
            <FilterX className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
            <span>{t.resClearFilter}</span>
          </span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        onMouseEnter={() => setRowSubOpen(false)}
        onClick={() => run(onTogglePin)}
        className={itemClass}
      >
        <span className="flex items-center gap-2">
          {isPinned ? (
            <PinOff className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />
          ) : (
            <Pin className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          )}
          <span>{isPinned ? t.resUnpinColumn : t.resPinColumn}</span>
        </span>
      </button>
    </div>,
    document.body
  );
}
