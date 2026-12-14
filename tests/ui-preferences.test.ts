import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UI_PREFERENCES,
  formatGridDateValue,
  formatNullDisplayText,
  getEditorFontStack,
  getGridBaseRowHeight,
  isDarkTheme,
  isLightTheme,
  normalizeUiPreferences,
} from '../src/shared/ui-preferences';

describe('ui-preferences', () => {
  it('distinguishes light and dark studio themes', () => {
    expect(isLightTheme('daylight')).toBe(true);
    expect(isLightTheme('warm-paper')).toBe(true);
    expect(isLightTheme('midnight')).toBe(false);
    expect(isLightTheme('ocean')).toBe(false);
    expect(isLightTheme('nord')).toBe(false);
    expect(isLightTheme('monokai')).toBe(false);

    expect(isDarkTheme('nord')).toBe(true);
    expect(isDarkTheme('monokai')).toBe(true);
    expect(isDarkTheme('warm-paper')).toBe(false);
  });

  it('normalizes valid and invalid preference payloads safely', () => {
    expect(normalizeUiPreferences(null)).toEqual(DEFAULT_UI_PREFERENCES);
    expect(normalizeUiPreferences('invalid')).toEqual(DEFAULT_UI_PREFERENCES);

    const normalized = normalizeUiPreferences({
      theme: 'nord',
      language: 'id',
      fontScale: 'large',
      sqlFormatStyle: 'river',
      autoFormatSql: true,
      autoAliasTables: false,
      editorFontFamily: 'jetbrains',
      editorTabSize: 4,
      editorWordWrap: true,
      editorAutoCloseBrackets: false,
      defaultRowLimit: 500,
      gridNullDisplay: 'NULL_UPPER',
      gridRowDensity: 'compact',
      gridWordWrapDefault: true,
      confirmDangerousSql: false,
      updateChannel: 'beta',
      autoDownloadUpdates: true,
      queryTimeoutMs: 30000,
      restoreWorkspaceOnStartup: false,
      gridDateFormat: 'iso',
      editorBgColor: '#0D1117',
      editorBgImage: 'data:image/png;base64,AAAA',
      editorBgImageOpacity: 0.35,
    });

    expect(normalized).toEqual({
      theme: 'nord',
      language: 'id',
      fontScale: 'large',
      sqlFormatStyle: 'river',
      autoFormatSql: true,
      autoAliasTables: false,
      editorFontFamily: 'jetbrains',
      editorTabSize: 4,
      editorWordWrap: true,
      editorAutoCloseBrackets: false,
      defaultRowLimit: 500,
      gridNullDisplay: 'NULL_UPPER',
      gridRowDensity: 'compact',
      gridWordWrapDefault: true,
      confirmDangerousSql: false,
      updateChannel: 'beta',
      autoDownloadUpdates: true,
      queryTimeoutMs: 30000,
      restoreWorkspaceOnStartup: false,
      gridDateFormat: 'iso',
      editorBgColor: '#0d1117',
      editorBgImage: 'data:image/png;base64,AAAA',
      editorBgImageOpacity: 0.35,
    });

    const fallback = normalizeUiPreferences({
      theme: 'non-existent',
      editorTabSize: 99,
      gridNullDisplay: 'unknown',
      editorBgColor: 'not-a-hex',
      editorBgImage: 'javascript:alert(1)',
      editorBgImageOpacity: 99,
    });
    expect(fallback.theme).toBe('midnight');
    expect(fallback.editorTabSize).toBe(2);
    expect(fallback.gridNullDisplay).toBe('null');
    expect(fallback.editorBgColor).toBe('');
    expect(fallback.editorBgImage).toBe('');
    expect(fallback.editorBgImageOpacity).toBe(0.18);
  });

  it('formats NULL display labels and computes row heights and font stacks', () => {
    expect(formatNullDisplayText('null')).toBe('null');
    expect(formatNullDisplayText('NULL_UPPER')).toBe('NULL');
    expect(formatNullDisplayText('dash')).toBe('—');

    expect(getGridBaseRowHeight('default', 'compact')).toBe(28);
    expect(getGridBaseRowHeight('default', 'standard')).toBe(32);
    expect(getGridBaseRowHeight('default', 'comfortable')).toBe(38);

    expect(getEditorFontStack('jetbrains')).toContain('JetBrains Mono');
    expect(getEditorFontStack('fira')).toContain('Fira Code');

    expect(formatGridDateValue('2026-12-14', 'raw')).toBe('2026-12-14');
    expect(formatGridDateValue('2026-12-14', 'iso')).toBe('2026-12-14');
    expect(formatGridDateValue('2026-12-14T08:05:09', 'iso')).toBe('2026-12-14 08:05:09');
    expect(formatGridDateValue('not-a-date', 'iso')).toBe('not-a-date');
  });
});
