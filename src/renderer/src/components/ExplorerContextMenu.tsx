import React, { useLayoutEffect, useRef, useState } from 'react';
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

export interface ContextMenuPositionInput {
  clickX: number;
  clickY: number;
  menuWidth: number;
  menuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface ContextMenuPositionResult {
  left: number;
  top: number;
  maxHeight: number;
}

const TOPBAR_SAFE_TOP = 42;
const VIEWPORT_EDGE_PAD = 8;
const MAX_MENU_HEIGHT = 520;

export function computeContextMenuPosition({
  clickX,
  clickY,
  menuWidth,
  menuHeight,
  viewportWidth,
  viewportHeight,
}: ContextMenuPositionInput): ContextMenuPositionResult {
  const maxHeight = Math.min(
    MAX_MENU_HEIGHT,
    Math.max(180, viewportHeight - TOPBAR_SAFE_TOP - VIEWPORT_EDGE_PAD)
  );
  const effectiveHeight = Math.min(menuHeight, maxHeight);
  const left = Math.max(
    VIEWPORT_EDGE_PAD,
    Math.min(clickX, viewportWidth - menuWidth - VIEWPORT_EDGE_PAD)
  );
  const maxTop = Math.max(TOPBAR_SAFE_TOP, viewportHeight - effectiveHeight - VIEWPORT_EDGE_PAD);
  const top = Math.max(TOPBAR_SAFE_TOP, Math.min(clickY, maxTop));
  return { left, top, maxHeight };
}

export interface SubmenuPositionInput {
  parentLeft: number;
  parentWidth: number;
  itemTop: number;
  itemBottom: number;
  submenuWidth: number;
  submenuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface SubmenuPositionResult {
  left: number;
  top: number;
  openedLeft: boolean;
}

export function computeSubmenuPosition({
  parentLeft,
  parentWidth,
  itemTop,
  submenuWidth,
  submenuHeight,
  viewportWidth,
  viewportHeight,
}: SubmenuPositionInput): SubmenuPositionResult {
  const openedLeft = parentLeft + parentWidth + submenuWidth + VIEWPORT_EDGE_PAD > viewportWidth;
  const left = openedLeft
    ? Math.max(VIEWPORT_EDGE_PAD, parentLeft - submenuWidth + 2)
    : parentLeft + parentWidth - 2;

  const maxTop = Math.max(
    TOPBAR_SAFE_TOP,
    viewportHeight - submenuHeight - VIEWPORT_EDGE_PAD
  );
  // Align first submenu item (6px container top padding) directly with the hovered parent item
  const top = Math.max(TOPBAR_SAFE_TOP, Math.min(itemTop - 6, maxTop));

  return { left, top, openedLeft };
}

function estimateEntriesHeight(entries: ExplorerMenuEntry[], includeFooter: boolean): number {
  let total = 12; // p-1.5 vertical padding
  for (const entry of entries) {
    total += entry.kind === 'separator' ? 9 : 30;
  }
  if (includeFooter) {
    total += 37; // bottom full-menu toggle bar
  }
  return total;
}

interface HoveredSubmenuState {
  id: string;
  itemTop: number;
  itemBottom: number;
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
  const [hoveredSub, setHoveredSub] = useState<HoveredSubmenuState | null>(null);
  const [measuredMenuHeight, setMeasuredMenuHeight] = useState<number | null>(null);
  const [measuredSubSize, setMeasuredSubSize] = useState<{ width: number; height: number } | null>(
    null
  );

  const menuRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const submenuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});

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

  const menuWidth = 248;
  const estMenuHeight = measuredMenuHeight ?? estimateEntriesHeight(cleanedEntries, true);

  const menuLayout = computeContextMenuPosition({
    clickX: x,
    clickY: y,
    menuWidth,
    menuHeight: estMenuHeight,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  });

  useLayoutEffect(() => {
    if (menuRef.current) {
      setMeasuredMenuHeight(menuRef.current.offsetHeight);
    }
  }, [cleanedEntries.length, fullMenu]);

  useLayoutEffect(() => {
    if (submenuRef.current) {
      setMeasuredSubSize({
        width: submenuRef.current.offsetWidth,
        height: submenuRef.current.offsetHeight,
      });
    } else {
      setMeasuredSubSize(null);
    }
  }, [hoveredSub?.id]);

  const openSubmenuForItem = (id: string, btn: HTMLButtonElement | null): void => {
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    setHoveredSub({
      id,
      itemTop: Math.round(rect.top),
      itemBottom: Math.round(rect.bottom),
    });
  };

  const handleListScroll = (): void => {
    if (!hoveredSub) return;
    const btn = itemRefs.current[hoveredSub.id];
    const scroller = scrollRef.current;
    if (!btn || !scroller) {
      setHoveredSub(null);
      return;
    }
    const itemRect = btn.getBoundingClientRect();
    const scrollRect = scroller.getBoundingClientRect();
    if (itemRect.bottom <= scrollRect.top + 4 || itemRect.top >= scrollRect.bottom - 4) {
      setHoveredSub(null);
      return;
    }
    setHoveredSub({
      id: hoveredSub.id,
      itemTop: Math.round(itemRect.top),
      itemBottom: Math.round(itemRect.bottom),
    });
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      className="fixed z-50 flex flex-col rounded-xl shadow-2xl select-none"
      style={{
        left: menuLayout.left,
        top: menuLayout.top,
        width: menuWidth,
        maxHeight: menuLayout.maxHeight,
        backgroundColor: 'var(--bg-popover)',
        border: '1px solid var(--border-popover)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        ref={scrollRef}
        onScroll={handleListScroll}
        className="min-h-0 flex-1 overflow-y-auto p-1.5"
      >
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
          const isSubOpen = hoveredSub?.id === entry.id;

          let subLayout: SubmenuPositionResult | null = null;
          if (hasChildren && isSubOpen && hoveredSub) {
            subLayout = computeSubmenuPosition({
              parentLeft: menuLayout.left,
              parentWidth: menuWidth,
              itemTop: hoveredSub.itemTop,
              itemBottom: hoveredSub.itemBottom,
              submenuWidth: measuredSubSize?.width ?? 228,
              submenuHeight:
                measuredSubSize?.height ?? estimateEntriesHeight(entry.children!, false),
              viewportWidth: window.innerWidth,
              viewportHeight: window.innerHeight,
            });
          }

          return (
            <div
              key={entry.id}
              className="relative"
              onMouseEnter={() => {
                if (hasChildren) {
                  openSubmenuForItem(entry.id, itemRefs.current[entry.id] ?? null);
                } else {
                  setHoveredSub(null);
                }
              }}
            >
              <button
                ref={(el) => {
                  itemRefs.current[entry.id] = el;
                }}
                type="button"
                role="menuitem"
                aria-haspopup={hasChildren ? 'menu' : undefined}
                aria-expanded={hasChildren ? isSubOpen : undefined}
                onClick={(e) => {
                  if (hasChildren) {
                    if (isSubOpen) {
                      setHoveredSub(null);
                    } else {
                      openSubmenuForItem(entry.id, e.currentTarget);
                    }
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

              {hasChildren && isSubOpen && subLayout && (
                <div
                  ref={submenuRef}
                  role="menu"
                  className="fixed z-[60] min-w-52 rounded-xl p-1.5 shadow-2xl"
                  style={{
                    left: subLayout.left,
                    top: subLayout.top,
                    backgroundColor: 'var(--bg-popover)',
                    border: '1px solid var(--border-popover)',
                  }}
                >
                  {/* Invisible 10px hover bridge so moving cursor horizontally/diagonally into submenu never drops hover */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 w-2.5"
                    style={subLayout.openedLeft ? { right: -10 } : { left: -10 }}
                  />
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

      {/* Bottom Toggle: "Use full menu" / "Gunakan menu lengkap" */}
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
          onClick={() => {
            setHoveredSub(null);
            onToggleFullMenu(!fullMenu);
          }}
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
