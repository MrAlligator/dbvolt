import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = resolve(__dirname, '../..');

describe('DBVolt startup performance & bundle size budget', () => {
  it('enables esbuild minification and vendor code-splitting in electron.vite.config.ts', () => {
    const cfg = readFileSync(join(ROOT_DIR, 'electron.vite.config.ts'), 'utf8');
    expect(cfg).toContain('minify:');
    expect(cfg).toContain('manualChunks');
  });

  it('keeps initial renderer entry JS chunk under 600 kB (down from 2,543 kB baseline) when out/renderer is built', () => {
    const htmlPath = join(ROOT_DIR, 'out', 'renderer', 'index.html');
    const assetsDir = join(ROOT_DIR, 'out', 'renderer', 'assets');
    if (!existsSync(htmlPath) || !existsSync(assetsDir)) {
      return;
    }

    const html = readFileSync(htmlPath, 'utf8');
    const match = html.match(/src="\.\/assets\/(index-[^"]+\.js)"/);
    expect(match).not.toBeNull();

    const entryFile = match![1];
    const entrySizeKb = statSync(join(assetsDir, entryFile)).size / 1024;
    expect(entrySizeKb).toBeLessThan(600);

    // Ensure heavy chunks (codemirror / lazy views) are split into separate on-demand assets
    const jsFiles = readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
    expect(jsFiles.length).toBeGreaterThanOrEqual(4);
  });
});
