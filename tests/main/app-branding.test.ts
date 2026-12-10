import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  APP_DISPLAY_NAME,
  APP_USER_MODEL_ID,
  applyAppIdentity,
  resolveWindowIconPath,
} from '../../src/main/branding';

const ROOT_DIR = resolve(__dirname, '../..');

describe('DBVolt application branding & icon assets', () => {
  it('configures DBVolt display name and Windows AppUserModelId on Electron app startup', () => {
    const setName = vi.fn();
    const setAppUserModelId = vi.fn();

    applyAppIdentity({ setName, setAppUserModelId }, 'win32');

    expect(APP_DISPLAY_NAME).toBe('DBVolt');
    expect(APP_USER_MODEL_ID).toBe('com.dbvolt.app');
    expect(setName).toHaveBeenCalledWith('DBVolt');
    expect(setAppUserModelId).toHaveBeenCalledWith('com.dbvolt.app');
  });

  it('skips setAppUserModelId on non-Windows platforms while still setting DBVolt name', () => {
    const setName = vi.fn();
    const setAppUserModelId = vi.fn();

    applyAppIdentity({ setName, setAppUserModelId }, 'linux');

    expect(setName).toHaveBeenCalledWith('DBVolt');
    expect(setAppUserModelId).not.toHaveBeenCalled();
  });

  it('resolves .ico on Windows and .png on non-Windows across dev and packaged layouts', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'dbvolt-branding-'));
    try {
      const outMainDir = join(sandbox, 'out', 'main');
      const resourcesDir = join(sandbox, 'resources');
      const packagedResDir = join(sandbox, 'packaged-resources');
      mkdirSync(outMainDir, { recursive: true });
      mkdirSync(resourcesDir, { recursive: true });
      mkdirSync(packagedResDir, { recursive: true });

      const devIco = join(resourcesDir, 'icon.ico');
      const devPng = join(resourcesDir, 'icon.png');
      writeFileSync(devIco, Buffer.from([0, 0, 1, 0]));
      writeFileSync(devPng, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

      expect(
        resolveWindowIconPath({
          platform: 'win32',
          baseDir: outMainDir,
          resourcesPath: null,
        })
      ).toBe(devIco);

      expect(
        resolveWindowIconPath({
          platform: 'darwin',
          baseDir: outMainDir,
          resourcesPath: null,
        })
      ).toBe(devPng);

      const packagedIco = join(packagedResDir, 'icon.ico');
      writeFileSync(packagedIco, Buffer.from([0, 0, 1, 0]));
      const asarOutMain = join(sandbox, 'app.asar', 'out', 'main');

      expect(
        resolveWindowIconPath({
          platform: 'win32',
          baseDir: asarOutMain,
          resourcesPath: packagedResDir,
        })
      ).toBe(packagedIco);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('ships valid multi-size Windows .ico, 512x512 .png, and .svg icons in build/ and resources/', () => {
    const icoPaths = [
      join(ROOT_DIR, 'resources', 'icon.ico'),
      join(ROOT_DIR, 'build', 'icon.ico'),
    ];
    for (const icoPath of icoPaths) {
      expect(existsSync(icoPath)).toBe(true);
      const buf = readFileSync(icoPath);
      // ICONDIR header: reserved=0, type=1 (ICO), count >= 6
      expect(buf.readUInt16LE(0)).toBe(0);
      expect(buf.readUInt16LE(2)).toBe(1);
      const count = buf.readUInt16LE(4);
      expect(count).toBeGreaterThanOrEqual(6);

      // Collect frame widths (0 byte in ICONDIRENTRY means 256px)
      const widths: number[] = [];
      for (let i = 0; i < count; i++) {
        const entryOffset = 6 + i * 16;
        const rawWidth = buf.readUInt8(entryOffset);
        widths.push(rawWidth === 0 ? 256 : rawWidth);
      }
      expect(widths).toEqual(expect.arrayContaining([16, 32, 48, 64, 128, 256]));

      // Verify canonical Win32 ICO frame encoding:
      // frames < 256px must be 40-byte BITMAPINFOHEADER 32-bpp DIBs (for Chromium IconUtil & Win32 compatibility),
      // while 256px frame is PNG-compressed.
      for (let i = 0; i < count; i++) {
        const entryOffset = 6 + i * 16;
        const rawWidth = buf.readUInt8(entryOffset);
        const width = rawWidth === 0 ? 256 : rawWidth;
        const frameSize = buf.readUInt32LE(entryOffset + 8);
        const frameOffset = buf.readUInt32LE(entryOffset + 12);
        const frame = buf.subarray(frameOffset, frameOffset + frameSize);

        if (width < 256) {
          expect(frame.readUInt32LE(0)).toBe(40); // BITMAPINFOHEADER biSize = 40
          expect(frame.readInt32LE(4)).toBe(width); // biWidth
          expect(frame.readInt32LE(8)).toBe(width * 2); // biHeight = XOR + AND mask
          expect(frame.readUInt16LE(14)).toBe(32); // biBitCount = 32-bpp BGRA
        } else {
          expect(
            frame.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
          ).toBe(true);
        }
      }
    }

    const pngPaths = [
      join(ROOT_DIR, 'resources', 'icon.png'),
      join(ROOT_DIR, 'build', 'icon.png'),
    ];
    for (const pngPath of pngPaths) {
      expect(existsSync(pngPath)).toBe(true);
      const png = readFileSync(pngPath);
      // PNG magic bytes + IHDR 512x512 dimensions
      expect(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
      expect(png.readUInt32BE(16)).toBe(512);
      expect(png.readUInt32BE(20)).toBe(512);
    }

    expect(existsSync(join(ROOT_DIR, 'resources', 'icon.svg'))).toBe(true);
    expect(existsSync(join(ROOT_DIR, 'src', 'renderer', 'public', 'icon.svg'))).toBe(true);
  });

  it('declares DBVolt productName, branded dev launcher, and icon configuration in package.json and electron-builder.yml', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT_DIR, 'package.json'), 'utf8')) as {
      productName?: string;
      scripts?: Record<string, string>;
    };
    expect(pkg.productName).toBe('DBVolt');
    expect(pkg.scripts?.dev).toContain('scripts/dev-dbvolt.mjs');

    const builderYml = readFileSync(join(ROOT_DIR, 'electron-builder.yml'), 'utf8');
    expect(builderYml).toContain('appId: com.dbvolt.app');
    expect(builderYml).toContain('productName: DBVolt');
    expect(builderYml).toContain('icon: build/icon.ico');

    expect(existsSync(join(ROOT_DIR, 'scripts', 'dev-dbvolt.mjs'))).toBe(true);
    expect(existsSync(join(ROOT_DIR, 'scripts', 'prepare-dev-electron.mjs'))).toBe(true);
  });
});
