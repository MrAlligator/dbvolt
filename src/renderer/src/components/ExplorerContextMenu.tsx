import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';

export type ExplorerMenuEntry =
  | {
      kind: 'separator';
      compactHidden?: boolean;
    }
  | {
      kind: 'item';
      id: string;
      label: string;
      icon?: React.ReactNode;
      shortcut?: string;
      danger?: boolean;
      bold?: boolean;
      compactHidden?: boolean;
      children?: ExplorerMenuEntry[];
      onSelect?: () => void;
    };

export interface ExplorerContextMenuProps {
  x: number;
  y: number;
  entries: ExplorerMenuEntry[];
  fullMenu: boolean;
  fullMenuLabel: string;
  onToggleFullMenu: (next: boolean) => void;
  onClose: () => void;
}

export function ExplorerContextMenu({
  x,
  y,
  entries,
  fullMenu,
  fullMenuLabel,
  onToggleFullMenu,
  onClose,
}: ExplorerContextMenuProps): React.JSX.Element {
  const [hoveredSubId, setHoveredSubId] = useState<string | null>(null);

  const visibleEntries = entries.filter((entry) => fullMenu || !entry.compactHidden);
  // Collapse consecutive or leading/trailing separators cleanly in compact mode
  const cleanedEntries: ExplorerMenuEntry[] = [];
  for (const entry of visibleEntries) {
    if (entry.kind === 'separator') {
      if (
        cleanedEntries.length === 0 ||
        cleanedEntries[cleanedEntries.length - 1].kind === 'separator'
      ) {
        continue;
      }
    }
    cleanedEntries.push(entry);
  }
  if (
    cleanedEntries.length > 0 &&
    cleanedEntries[cleanedEntries.length - 1].kind === 'separator'
  ) {
    cleanedEntries.pop();
  }

  const menuWidth = 246;
  const estHeight = Math.min(window.innerHeight - 24, cleanedEntries.length * 30 + 56);
  const clampedLeft = Math.max(8, Math.min(x, window.innerWidth - menuWidth - 12));
  const clampedTop = Math.max(8, Math.min(y, window.innerHeight - estHeight - 12));
  const openSubmenuLeft = clampedLeft + menuWidth + 225 > window.innerWidth;

  return (
    <div
      role="menu"
      className="fixed z-50 flex flex-col rounded-xl shadow-2xl select-none"
      style={{
        left: clampedLeft,
        top: clampedTop,
        width: menuWidth,
        maxHeight: 'calc(100vh - 20px)',
        backgroundColor: 'var(--bg-popover)',
        border: '1px solid var(--border-popover)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {cleanedEntries.map((entry, idx) => {
          if (entry.kind === 'separator') {
            return (
              <div
                key={`sep-${idx}`}
                className="my-1 h-px"
                style={{ backgroundColor: 'var(--border-hairline)' }}
              />
            );
          }

          const hasChildren = Boolean(entry.children && entry.children.length > 0);
          const isSubOpen = hoveredSubId === entry.id;

          return (
            <div
              key={entry.id}
              className="relative"
              onMouseEnter={() => setHoveredSubId(hasChildren ? entry.id : null)}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  if (hasChildren) {
                    setHoveredSubId((curr) => (curr === entry.id ? null : entry.id));
                    return;
                  }
                  entry.onSelect?.();
                  onClose();
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] ${
                  entry.bold ? 'font-medium' : ''
                }`}
                style={{
                  backgroundColor: isSubOpen ? 'var(--bg-hover)' : undefined,
                  color: entry.danger ? 'var(--status-err)' : 'var(--text-primary)',
                }}
              >
                <span className="flex min-w-0 items-center gap-2 truncate">
                  {entry.icon ? (
                    <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      {entry.icon}
                    </span>
                  ) : (
                    <span className="w-3.5 shrink-0" />
                  )}
                  <span className="truncate">{entry.label}</span>
                </span>

                {hasChildren ? (
                  <ChevronRight
                    className="h-3.5 w-3.5 shrink-0"
                    style={{
                      color: entry.danger ? 'var(--status-err)' : 'var(--text-muted)',
                    }}
                  />
                ) : entry.shortcut ? (
                  <kbd
                    className="shrink-0 rounded px-1.5 py-0.2 font-mono-tabular text-[10px]"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {entry.shortcut}
                  </kbd>
                ) : null}
              </button>

              {hasChildren && isSubOpen && (
                <div
                  role="menu"
                  className="fixed z-50 min-w-52 rounded-xl p-1.5 shadow-2xl"
                  style={{
                    left: openSubmenuLeft
                      ? Math.max(8, clampedLeft - 216)
                      : clampedLeft + menuWidth - 4,
                    top: Math.min(
                      window.innerHeight - (entry.children!.length * 32 + 24),
                      Math.max(12, clampedTop + idx * 28)
                    ),
                    backgroundColor: 'var(--bg-popover)',
                    border: '1px solid var(--border-popover)',
                  }}
                >
                  {entry.children!.map((sub, sIdx) => {
                    if (sub.kind === 'separator') {
                      return (
                        <div
                          key={`subsep-${sIdx}`}
                          className="my-1 h-px"
                          style={{ backgroundColor: 'var(--border-hairline)' }}
                        />
                      );
                    }
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          sub.onSelect?.();
                          onClose();
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          color: sub.danger ? 'var(--status-err)' : 'var(--text-primary)',
                        }}
                      >
                        <span className="flex min-w-0 items-center gap-2 truncate">
                          {sub.icon && (
                            <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                              {sub.icon}
                            </span>
                          )}
                          <span className="truncate">{sub.label}</span>
                        </span>
                        {sub.shortcut && (
                          <kbd
                            className="shrink-0 rounded px-1 py-0.2 font-mono-tabular text-[10px]"
                            style={{
                              backgroundColor: 'var(--bg-control)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {sub.shortcut}
                          </kbd>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* DBX-Style Bottom Toggle: "Gunakan menu lengkap" / "Use full menu" */}
      <div
        className="flex shrink-0 items-center justify-between border-t px-3 py-2 text-xs"
        style={{
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-secondary)',
        }}
      >
        <span>{fullMenuLabel}</span>
        <button
          type="button"
          role="switch"
          aria-checked={fullMenu}
          onClick={() => onToggleFullMenu(!fullMenu)}
          className="relative inline-flex h-4 w-8 shrink-0 cursor-pointer items-center rounded-full transition-colors"
          style={{
            backgroundColor: fullMenu ? 'var(--accent)' : 'var(--bg-hover)',
          }}
        >
          <span
            className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
              fullMenu ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>
    </div>
  );
}
