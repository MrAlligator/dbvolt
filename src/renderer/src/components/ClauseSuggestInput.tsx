import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyRound } from 'lucide-react';
import {
  applyClauseSuggestion,
  getClauseSuggestions,
  type ClauseSuggestionItem,
} from '../../../shared/filter-clause-suggestions';
import type { ColumnMeta } from '../../../shared/types';

export interface ClauseSuggestInputProps {
  kind: 'where' | 'orderBy';
  value: string;
  onChange: (nextValue: string) => void;
  onSubmit: () => void;
  columns: ColumnMeta[];
  placeholder?: string;
  ariaLabel: string;
}

export function ClauseSuggestInput({
  kind,
  value,
  onChange,
  onSubmit,
  columns,
  placeholder,
  ariaLabel,
}: ClauseSuggestInputProps): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [cursorOffset, setCursorOffset] = useState(value.length);
  const [activeIndex, setActiveIndex] = useState(0);

  const { suggestions } = useMemo(
    () =>
      getClauseSuggestions({
        kind,
        text: value,
        cursorOffset,
        columns,
      }),
    [kind, value, cursorOffset, columns]
  );

  const isOpen = focused && !dismissed && suggestions.length > 0;

  useEffect(() => {
    setActiveIndex(0);
  }, [value, kind]);

  useEffect(() => {
    if (!focused) return;
    const onDocMouseDown = (e: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    window.addEventListener('mousedown', onDocMouseDown);
    return () => window.removeEventListener('mousedown', onDocMouseDown);
  }, [focused]);

  const acceptSuggestion = (item: ClauseSuggestionItem): void => {
    const pos = inputRef.current?.selectionStart ?? cursorOffset;
    const { nextText, nextCursor } = applyClauseSuggestion(value, pos, item);
    onChange(nextText);
    setCursorOffset(nextCursor);
    setDismissed(false);
    requestAnimationFrame(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1">
      <input
        ref={inputRef}
        type="text"
        value={value}
        onFocus={(e) => {
          setFocused(true);
          setDismissed(false);
          setCursorOffset(e.currentTarget.selectionStart ?? value.length);
        }}
        onClick={(e) => {
          setDismissed(false);
          setCursorOffset(e.currentTarget.selectionStart ?? value.length);
        }}
        onChange={(e) => {
          setDismissed(false);
          const nextVal = e.target.value;
          setCursorOffset(e.target.selectionStart ?? nextVal.length);
          onChange(nextVal);
        }}
        onKeyUp={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
            setCursorOffset(e.currentTarget.selectionStart ?? value.length);
          }
        }}
        onKeyDown={(e) => {
          if (isOpen) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((i) => (i + 1) % suggestions.length);
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
              return;
            }
            if (e.key === 'Tab') {
              e.preventDefault();
              acceptSuggestion(suggestions[activeIndex] ?? suggestions[0]);
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              setDismissed(true);
              return;
            }
            if (e.key === 'Enter' && e.ctrlKey) {
              e.preventDefault();
              setDismissed(true);
              onSubmit();
              return;
            }
          }
          if (e.key === 'Enter') {
            if (isOpen && value.trim().length > 0 && activeIndex > 0) {
              e.preventDefault();
              acceptSuggestion(suggestions[activeIndex]);
              return;
            }
            setDismissed(true);
            onSubmit();
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="w-full min-w-0 rounded-md bg-transparent px-1.5 py-0.5 font-mono-tabular text-xs focus:bg-[var(--bg-control)] focus:outline-none"
        style={{ color: 'var(--text-primary)' }}
      />

      {isOpen && (
        <div
          role="listbox"
          className="dbvolt-pane-enter absolute top-full left-0 z-50 mt-1 max-h-56 w-64 overflow-y-auto rounded-xl p-1 shadow-2xl"
          style={{
            backgroundColor: 'var(--bg-popover)',
            border: '1px solid var(--border-popover)',
          }}
        >
          {suggestions.map((item, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={`${item.kind}-${item.label}`}
                type="button"
                role="option"
                aria-selected={isActive}
                onMouseDown={(e) => {
                  e.preventDefault();
                  acceptSuggestion(item);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11.5px] transition-colors"
                style={{
                  backgroundColor: isActive ? 'var(--accent-soft)' : 'transparent',
                  color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {item.isPrimaryKey ? (
                    <KeyRound className="h-3 w-3 shrink-0 text-amber-400" />
                  ) : (
                    <span
                      className="rounded px-1 font-mono text-[9.5px] uppercase"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        color:
                          item.kind === 'column'
                            ? '#38bdf8'
                            : item.kind === 'operator'
                              ? '#fbbf24'
                              : '#c084fc',
                      }}
                    >
                      {item.kind === 'column' ? 'col' : item.kind === 'operator' ? 'op' : 'kw'}
                    </span>
                  )}
                  <span className="truncate font-mono font-medium">{item.label}</span>
                </span>
                {item.detail && (
                  <span
                    className="shrink-0 font-mono text-[10px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {item.detail}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
