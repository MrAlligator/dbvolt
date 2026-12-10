import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  badge?: string;
  dotColor?: string;
}

interface CustomSelectProps {
  value: string;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  ariaLabel: string;
  icon?: React.ReactNode;
  minWidth?: string;
  maxWidth?: string;
  className?: string;
  mono?: boolean;
  variant?: 'default' | 'ghost';
  align?: 'left' | 'right';
  onChange: (value: string) => void;
}

export function CustomSelect({
  value,
  options,
  placeholder = 'Select...',
  disabled = false,
  ariaLabel,
  icon,
  minWidth = '140px',
  maxWidth,
  className = '',
  mono = false,
  variant = 'default',
  align = 'left',
  onChange,
}: CustomSelectProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = options.find((o) => o.value === value) ?? null;
  const isGhost = variant === 'ghost';

  return (
    <div
      ref={rootRef}
      className={`relative inline-block min-w-0 ${className}`}
      style={{
        minWidth: isGhost ? undefined : minWidth,
        maxWidth,
      }}
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((o) => !o)}
        className={`flex w-full items-center justify-between gap-1.5 rounded-lg px-2.5 py-1 text-xs transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 ${
          mono ? 'font-mono-tabular' : ''
        }`}
        style={{
          backgroundColor: open
            ? 'var(--bg-hover)'
            : isGhost
              ? 'transparent'
              : 'var(--bg-control)',
          color: current ? 'var(--text-primary)' : 'var(--text-muted)',
          border: isGhost ? '1px solid transparent' : '1px solid var(--border-hairline)',
        }}
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {icon}
          {current?.dotColor && (
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: current.dotColor }}
            />
          )}
          <span className="truncate">{current ? current.label : placeholder}</span>
          {current?.badge && (
            <span
              className="shrink-0 rounded px-1 py-0.2 text-[10px] font-semibold"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-text)',
              }}
            >
              {current.badge}
            </span>
          )}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-muted)' }}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute ${
            align === 'right' ? 'right-0' : 'left-0'
          } z-50 mt-1.5 max-h-64 min-w-48 overflow-y-auto rounded-xl p-1 shadow-2xl`}
          style={{
            backgroundColor: 'var(--bg-popover)',
            border: '1px solid var(--border-popover)',
          }}
        >
          {options.length === 0 ? (
            <div className="px-3 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              {placeholder}
            </div>
          ) : (
            options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] ${
                    mono ? 'font-mono-tabular' : ''
                  }`}
                  style={{
                    backgroundColor: selected ? 'var(--accent-soft)' : undefined,
                    color: selected ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2 truncate">
                    {opt.dotColor && (
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: opt.dotColor }}
                      />
                    )}
                    <span className="truncate font-medium">{opt.label}</span>
                    {opt.badge && (
                      <span
                        className="shrink-0 rounded px-1 text-[10px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {opt.badge}
                      </span>
                    )}
                  </span>
                  {selected && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: 'var(--accent)' }}
                    />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
