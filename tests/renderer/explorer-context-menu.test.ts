import { describe, expect, it } from 'vitest';
import {
  computeContextMenuPosition,
  computeSubmenuPosition,
} from '../../src/renderer/src/components/ExplorerContextMenu';

describe('ExplorerContextMenu positioning', () => {
  it('aligns submenu vertically with the actual hovered item rect regardless of list index or scroll offset', () => {
    // Simulates "More >" near bottom of a scrolled 26-item full menu sitting at y=210..238
    const pos = computeSubmenuPosition({
      parentLeft: 18,
      parentWidth: 246,
      itemTop: 210,
      itemBottom: 238,
      submenuWidth: 224,
      submenuHeight: 44,
      viewportWidth: 1440,
      viewportHeight: 900,
    });

    // Submenu top padding is 6px (p-1.5), so top = itemTop - 6 = 204 aligns the first submenu row directly with "More >"
    expect(pos.top).toBe(204);
    // Slightly overlaps parent right edge by 2px so diagonal cursor movement never drops hover
    expect(pos.left).toBe(18 + 246 - 2);
    expect(pos.openedLeft).toBe(false);
  });

  it('clamps submenu inside bottom and right viewport boundaries when opened near screen edges', () => {
    const pos = computeSubmenuPosition({
      parentLeft: 1120,
      parentWidth: 246,
      itemTop: 840,
      itemBottom: 868,
      submenuWidth: 224,
      submenuHeight: 120,
      viewportWidth: 1440,
      viewportHeight: 900,
    });

    expect(pos.openedLeft).toBe(true);
    expect(pos.left).toBe(1120 - 224 + 2);
    expect(pos.top).toBe(900 - 120 - 8);
  });

  it('keeps main context menu below the 38px TopBar and caps max height comfortably', () => {
    const pos = computeContextMenuPosition({
      clickX: 24,
      clickY: 160,
      menuWidth: 246,
      menuHeight: 500,
      viewportWidth: 1440,
      viewportHeight: 720,
    });

    expect(pos.left).toBe(24);
    expect(pos.top).toBe(160);
    expect(pos.maxHeight).toBeLessThanOrEqual(520);

    // Clicking very high near TopBar clamps below TopBar (y >= 42)
    const highPos = computeContextMenuPosition({
      clickX: 24,
      clickY: 10,
      menuWidth: 246,
      menuHeight: 300,
      viewportWidth: 1440,
      viewportHeight: 720,
    });
    expect(highPos.top).toBeGreaterThanOrEqual(42);
  });
});
