import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmDialog } from '../../src/renderer/src/utils/confirm-dialog';

const RENDERER_DIR = join(__dirname, '../../src/renderer/src');

describe('confirmDialog', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks through the main process and returns the answer', () => {
    const native = vi.fn(() => false);
    const browserConfirm = vi.fn(() => true);
    vi.stubGlobal('window', { dbvolt: { windowControls: { confirm: native } }, confirm: browserConfirm });
    expect(confirmDialog('Discard?', 'Batal')).toBe(false);
    expect(native).toHaveBeenCalledWith('Discard?', 'Batal');
    expect(browserConfirm).not.toHaveBeenCalled();
  });

  it('is the only place that touches the browser dialogs, which break keyboard focus', () => {
    const offenders = readdirSync(RENDERER_DIR, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('confirm-dialog.ts'))
      .filter((f) => /\bwindow\.(?:confirm|alert|prompt)\(/.test(readFileSync(join(RENDERER_DIR, f), 'utf8')));
    expect(offenders).toEqual([]);
  });
});
