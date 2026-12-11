import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import {
  DEFAULT_QUERY_ROW_LIMIT,
  MAX_CUSTOM_ROW_LIMIT,
  normalizeRowLimit,
  QUERY_ROW_LIMIT_PRESETS,
} from '../../../shared/row-limit';
import type { RowLimitOption } from '../../../shared/types';

export interface RowLimitControlProps {
  value: RowLimitOption;
  presets?: readonly number[];
  allowNoLimit?: boolean;
  maxLimit?: number;
  disabled?: boolean;
  compact?: boolean;
  align?: 'left' | 'right';
  openUpward?: boolean;
  labelPrefix?: string;
  rowsUnit: string;
  noLimitLabel: string;
  customPlaceholder: string;
  applyLabel: string;
  ariaLabel: string;
  onChange: (next: RowLimitOption) => void;
}

export function RowLimitControl({
  value,
  presets = QUERY_ROW_LIMIT_PRESETS,
  allowNoLimit = true,
  maxLimit = MAX_CUSTOM_ROW_LIMIT,
  disabled = false,
  compact = false,
  align = 'right',
  openUpward = false,
  labelPrefix,
  rowsUnit,
  noLimitLabel,
  customPlaceholder,
  applyLabel,
  ariaLabel,
  onChange,
}: RowLimitControlProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const [customText, setCustomText] = useState('');
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setCustomText(value === null ? '' : String(value));
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || btnRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, value]);

  const toggleOpen = (): void => {
    if (disabled) return;
    if (open) {
      setOpen(false);
      return;
    }
    if (btnRef.current) {
      setAnchorRect(btnRef.current.getBoundingClientRect());
    }
    setOpen(true);
  };

  const applyCustomValue = (): void => {
    const trimmed = customText.trim();
    if (!trimmed) return;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    const normalized = normalizeRowLimit(parsed, DEFAULT_QUERY_ROW_LIMIT, {
      allowNull: allowNoLimit,
      max: maxLimit,
    });
    onChange(normalized);
    setOpen(false);
  };

  const displayLabel =
    value === null
      ? noLimitLabel
      : compact
        ? value.toLocaleString()
        : `${value.toLocaleString()} ${rowsUnit}`;

  const menuWidth = 216;
  const menuLeft = anchorRect
    ? align === 'right'
      ? Math.max(8, Math.min(anchorRect.right - menuWidth, window.innerWidth - menuWidth - 8))
      : Math.max(8, Math.min(anchorRect.left, window.innerWidth - menuWidth - 8))
    : 0;
  const shouldPlaceAbove =
    openUpward || (anchorRect ? anchorRect.bottom + 260 > window.innerHeight : false);

  return (
    <div className="inline-flex shrink-0 items-center">
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        title={
          value === null
            ? `${ariaLabel}: ${noLimitLabel}`
            : `${ariaLabel}: ${value.toLocaleString()} ${rowsUnit}`
        }
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggleOpen}
        className="flex h-[26px] items-center gap-1 rounded-md px-2 font-mono-tabular text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
        style={{
          backgroundColor: open ? 'var(--bg-hover)' : 'var(--bg-control)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        {labelPrefix && !compact && (
          <span className="font-sans font-normal" style={{ color: 'var(--text-muted)' }}>
            {labelPrefix}:
          </span>
        )}
        <span className="truncate">{displayLabel}</span>
        <ChevronDown
          className={`h-2.5 w-2.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-muted)' }}
        />
      </button>

      {open &&
        anchorRect &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="dbvolt-pane-enter fixed z-[110] rounded-xl p-1.5 shadow-2xl"
            style={{
              width: `${menuWidth}px`,
              left: `${menuLeft}px`,
              top: shouldPlaceAbove ? undefined : `${anchorRect.bottom + 5}px`,
              bottom: shouldPlaceAbove
                ? `${window.innerHeight - anchorRect.top + 5}px`
                : undefined,
              backgroundColor: 'var(--bg-popover)',
              border: '1px solid var(--border-popover)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="max-h-48 space-y-0.5 overflow-y-auto">
              {presets.map((preset) => {
                const selected = value === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      onChange(preset);
                      setOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left font-mono-tabular text-xs transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      backgroundColor: selected ? 'var(--accent-soft)' : undefined,
                      color: selected ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <span>
                      {preset.toLocaleString()} {rowsUnit}
                    </span>
                    {selected && (
                      <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                    )}
                  </button>
                );
              })}

              {allowNoLimit && (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={value === null}
                  onClick={() => {
                    onChange(null);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: value === null ? 'var(--accent-soft)' : undefined,
                    color: value === null ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <span>{noLimitLabel}</span>
                  {value === null && (
                    <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  )}
                </button>
              )}
            </div>

            <div
              className="mt-1.5 flex items-center gap-1 border-t pt-1.5"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <input
                type="number"
                min={1}
                max={maxLimit}
                value={customText}
                onChange={(e) => setCustomText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyCustomValue();
                  }
                }}
                placeholder={customPlaceholder}
                aria-label={customPlaceholder}
                className="min-w-0 flex-1 rounded-md px-2 py-1 font-mono-tabular text-[11.5px] focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={applyCustomValue}
                className="dbvolt-btn-primary shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold"
              >
                {applyLabel}
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
