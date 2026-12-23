import type { SqlFormatStyle } from './sql-formatter';
import { DEFAULT_QUERY_ROW_LIMIT, normalizeRowLimit } from './row-limit';
import type {
  EditorFontFamily,
  EditorTabSize,
  GridDateFormat,
  GridNullDisplay,
  GridRowDensity,
  QueryTimeoutOption,
  RowLimitOption,
  UiFontScale,
  UiLanguage,
  UiTheme,
  UpdateChannel,
} from './types';

export const UI_THEMES: readonly UiTheme[] = [
  'midnight',
  'ocean',
  'nord',
  'monokai',
  'daylight',
  'warm-paper',
] as const;

export const UI_FONT_SCALES: readonly UiFontScale[] = [
  'compact',
  'default',
  'large',
  'xlarge',
] as const;

export interface UiPreferencesPayload {
  theme: UiTheme;
  language: UiLanguage;
  fontScale: UiFontScale;
  sqlFormatStyle: SqlFormatStyle;
  autoFormatSql: boolean;
  autoAliasTables: boolean;
  editorFontFamily: EditorFontFamily;
  editorTabSize: EditorTabSize;
  editorWordWrap: boolean;
  editorAutoCloseBrackets: boolean;
  defaultRowLimit: RowLimitOption;
  gridNullDisplay: GridNullDisplay;
  gridRowDensity: GridRowDensity;
  gridWordWrapDefault: boolean;
  confirmDangerousSql: boolean;
  updateChannel: UpdateChannel;
  autoDownloadUpdates: boolean;
  queryTimeoutMs: QueryTimeoutOption;
  restoreWorkspaceOnStartup: boolean;
  gridDateFormat: GridDateFormat;
  editorBgColor: string;
  editorBgImage: string;
  editorBgImageOpacity: number;
}

export const DEFAULT_UI_PREFERENCES: UiPreferencesPayload = {
  theme: 'midnight',
  language: 'en',
  fontScale: 'default',
  sqlFormatStyle: 'standard',
  autoFormatSql: false,
  autoAliasTables: true,
  editorFontFamily: 'cascadia',
  editorTabSize: 2,
  editorWordWrap: false,
  editorAutoCloseBrackets: true,
  defaultRowLimit: DEFAULT_QUERY_ROW_LIMIT,
  gridNullDisplay: 'null',
  gridRowDensity: 'standard',
  gridWordWrapDefault: false,
  confirmDangerousSql: true,
  updateChannel: 'stable',
  autoDownloadUpdates: false,
  queryTimeoutMs: 0,
  restoreWorkspaceOnStartup: true,
  gridDateFormat: 'raw',
  editorBgColor: '',
  editorBgImage: '',
  editorBgImageOpacity: 0.18,
};

/**
 * Returns true if the given studio theme uses a light surface palette.
 */
export function isLightTheme(theme: UiTheme): boolean {
  return theme === 'daylight' || theme === 'warm-paper';
}

/**
 * Returns true if the given studio theme uses a dark surface palette.
 */
export function isDarkTheme(theme: UiTheme): boolean {
  return !isLightTheme(theme);
}

/**
 * Normalizes an editor custom background hex color (#RRGGBB) or returns '' (follow theme).
 */
export function normalizeEditorBgColor(raw: unknown): string {
  return typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())
    ? raw.trim().toLowerCase()
    : '';
}

/**
 * Normalizes an editor background image data URL or returns '' when invalid.
 */
export function normalizeEditorBgImage(raw: unknown): string {
  return typeof raw === 'string' &&
    /^data:image\/(?:png|jpe?g|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(raw.trim())
    ? raw.trim()
    : '';
}

/**
 * Clamps editor background image opacity to [0.05, 0.65].
 */
export function normalizeEditorBgImageOpacity(raw: unknown): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0.05 && num <= 0.65
    ? Math.round(num * 100) / 100
    : DEFAULT_UI_PREFERENCES.editorBgImageOpacity;
}

/**
 * Normalizes an arbitrary parsed preference object (from localStorage or JSON import)
 * into a validated UiPreferencesPayload with safe defaults.
 */
export function normalizeUiPreferences(raw: unknown): UiPreferencesPayload {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_UI_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;

  const theme: UiTheme =
    typeof obj.theme === 'string' && (UI_THEMES as readonly string[]).includes(obj.theme)
      ? (obj.theme as UiTheme)
      : DEFAULT_UI_PREFERENCES.theme;

  const language: UiLanguage = obj.language === 'id' ? 'id' : 'en';

  const fontScale: UiFontScale =
    typeof obj.fontScale === 'string' &&
    (UI_FONT_SCALES as readonly string[]).includes(obj.fontScale)
      ? (obj.fontScale as UiFontScale)
      : DEFAULT_UI_PREFERENCES.fontScale;

  const sqlFormatStyle: SqlFormatStyle =
    obj.sqlFormatStyle === 'compact' ||
    obj.sqlFormatStyle === 'river' ||
    obj.sqlFormatStyle === 'standard'
      ? obj.sqlFormatStyle
      : DEFAULT_UI_PREFERENCES.sqlFormatStyle;

  const editorFontFamily: EditorFontFamily =
    obj.editorFontFamily === 'cascadia' ||
    obj.editorFontFamily === 'jetbrains' ||
    obj.editorFontFamily === 'fira' ||
    obj.editorFontFamily === 'system'
      ? obj.editorFontFamily
      : DEFAULT_UI_PREFERENCES.editorFontFamily;

  const editorTabSize: EditorTabSize = obj.editorTabSize === 4 ? 4 : 2;

  const gridNullDisplay: GridNullDisplay =
    obj.gridNullDisplay === 'null' ||
    obj.gridNullDisplay === 'NULL_UPPER' ||
    obj.gridNullDisplay === 'dash'
      ? obj.gridNullDisplay
      : DEFAULT_UI_PREFERENCES.gridNullDisplay;

  const gridRowDensity: GridRowDensity =
    obj.gridRowDensity === 'compact' ||
    obj.gridRowDensity === 'standard' ||
    obj.gridRowDensity === 'comfortable'
      ? obj.gridRowDensity
      : DEFAULT_UI_PREFERENCES.gridRowDensity;

  const updateChannel: UpdateChannel = obj.updateChannel === 'beta' ? 'beta' : 'stable';

  const queryTimeoutMs: QueryTimeoutOption =
    obj.queryTimeoutMs === 15000 ||
    obj.queryTimeoutMs === 30000 ||
    obj.queryTimeoutMs === 60000 ||
    obj.queryTimeoutMs === 120000
      ? obj.queryTimeoutMs
      : 0;

  const gridDateFormat: GridDateFormat =
    obj.gridDateFormat === 'iso' || obj.gridDateFormat === 'local' ? obj.gridDateFormat : 'raw';

  const editorBgColor = normalizeEditorBgColor(obj.editorBgColor);
  const editorBgImage = normalizeEditorBgImage(obj.editorBgImage);
  const editorBgImageOpacity = normalizeEditorBgImageOpacity(obj.editorBgImageOpacity);

  return {
    theme,
    language,
    fontScale,
    sqlFormatStyle,
    autoFormatSql:
      obj.autoFormatSql === undefined
        ? DEFAULT_UI_PREFERENCES.autoFormatSql
        : Boolean(obj.autoFormatSql),
    autoAliasTables:
      obj.autoAliasTables === undefined
        ? DEFAULT_UI_PREFERENCES.autoAliasTables
        : Boolean(obj.autoAliasTables),
    editorFontFamily,
    editorTabSize,
    editorWordWrap:
      obj.editorWordWrap === undefined
        ? DEFAULT_UI_PREFERENCES.editorWordWrap
        : Boolean(obj.editorWordWrap),
    editorAutoCloseBrackets:
      obj.editorAutoCloseBrackets === undefined
        ? DEFAULT_UI_PREFERENCES.editorAutoCloseBrackets
        : Boolean(obj.editorAutoCloseBrackets),
    defaultRowLimit:
      obj.defaultRowLimit === undefined
        ? DEFAULT_QUERY_ROW_LIMIT
        : normalizeRowLimit(obj.defaultRowLimit, DEFAULT_QUERY_ROW_LIMIT),
    gridNullDisplay,
    gridRowDensity,
    gridWordWrapDefault:
      obj.gridWordWrapDefault === undefined
        ? DEFAULT_UI_PREFERENCES.gridWordWrapDefault
        : Boolean(obj.gridWordWrapDefault),
    confirmDangerousSql:
      obj.confirmDangerousSql === undefined
        ? DEFAULT_UI_PREFERENCES.confirmDangerousSql
        : Boolean(obj.confirmDangerousSql),
    updateChannel,
    autoDownloadUpdates:
      obj.autoDownloadUpdates === undefined
        ? DEFAULT_UI_PREFERENCES.autoDownloadUpdates
        : Boolean(obj.autoDownloadUpdates),
    queryTimeoutMs,
    restoreWorkspaceOnStartup:
      obj.restoreWorkspaceOnStartup === undefined
        ? DEFAULT_UI_PREFERENCES.restoreWorkspaceOnStartup
        : Boolean(obj.restoreWorkspaceOnStartup),
    gridDateFormat,
    editorBgColor,
    editorBgImage,
    editorBgImageOpacity,
  };
}

/**
 * Returns the display string for SQL NULL cells based on user preference.
 */
export function formatNullDisplayText(mode: GridNullDisplay): string {
  if (mode === 'NULL_UPPER') return 'NULL';
  if (mode === 'dash') return '—';
  return 'null';
}

const PURE_DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Formats a date/timestamp cell value for display in the result grid.
 */
export function formatGridDateValue(
  val: unknown,
  mode: GridDateFormat,
  locale = 'en-US'
): string {
  const raw = String(val);
  if (mode === 'raw' || !raw) return raw;
  const isDateOnly = PURE_DATE_ONLY_RE.test(raw.trim());
  // JS reads a bare date as UTC midnight, which is the previous day west of Greenwich
  const parsed = val instanceof Date ? val : new Date(isDateOnly ? `${raw.trim()}T00:00:00` : raw);
  if (Number.isNaN(parsed.getTime())) return raw;

  if (mode === 'iso') {
    const pad = (n: number): string => String(n).padStart(2, '0');
    const yyyy = parsed.getFullYear();
    const mm = pad(parsed.getMonth() + 1);
    const dd = pad(parsed.getDate());
    if (isDateOnly) {
      return `${yyyy}-${mm}-${dd}`;
    }
    const hh = pad(parsed.getHours());
    const min = pad(parsed.getMinutes());
    const ss = pad(parsed.getSeconds());
    return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
  }

  return isDateOnly
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(parsed)
    : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' }).format(parsed);
}

/**
 * Returns the base row height in pixels for the result grid given font scale and density.
 */
export function getGridBaseRowHeight(fontScale: UiFontScale, density: GridRowDensity): number {
  const scaleBase =
    fontScale === 'xlarge' ? 38 : fontScale === 'large' ? 35 : fontScale === 'compact' ? 29 : 32;
  if (density === 'compact') return Math.max(24, scaleBase - 4);
  if (density === 'comfortable') return scaleBase + 6;
  return scaleBase;
}

/**
 * Returns the CSS font-family stack for the SQL editor.
 */
export function getEditorFontStack(family: EditorFontFamily): string {
  switch (family) {
    case 'jetbrains':
      return '"JetBrains Mono", Consolas, "Courier New", monospace';
    case 'fira':
      return '"Fira Code", "Lucida Console", "Courier New", monospace';
    case 'system':
      return 'ui-monospace, "Courier New", Menlo, Monaco, monospace';
    case 'cascadia':
    default:
      return '"Cascadia Code", "Cascadia Mono", Consolas, ui-monospace, monospace';
  }
}
