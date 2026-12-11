import type { RowLimitOption } from './types';

export const DEFAULT_QUERY_ROW_LIMIT = 100;
export const MAX_CUSTOM_ROW_LIMIT = 1_000_000;
export const MAX_OBJECT_PAGE_SIZE = 50_000;

export const QUERY_ROW_LIMIT_PRESETS: readonly number[] = [
  100,
  200,
  500,
  1000,
  5000,
  50000,
];

export const OBJECT_PAGE_SIZE_PRESETS: readonly number[] = [
  100,
  200,
  500,
  1000,
  5000,
];

export function normalizeRowLimit(
  raw: unknown,
  fallback: RowLimitOption = DEFAULT_QUERY_ROW_LIMIT,
  opts?: { allowNull?: boolean; max?: number }
): RowLimitOption {
  const allowNull = opts?.allowNull ?? true;
  const max = opts?.max ?? MAX_CUSTOM_ROW_LIMIT;
  const safeFallback: RowLimitOption =
    fallback === null
      ? allowNull
        ? null
        : DEFAULT_QUERY_ROW_LIMIT
      : typeof fallback === 'number' && Number.isFinite(fallback) && fallback >= 1
        ? Math.min(max, Math.floor(fallback))
        : DEFAULT_QUERY_ROW_LIMIT;

  if (raw === null || raw === 'none') {
    return allowNull ? null : safeFallback;
  }

  const parsed =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim() !== ''
        ? Number(raw.trim())
        : NaN;

  if (!Number.isFinite(parsed) || parsed < 1) {
    return safeFallback;
  }

  return Math.min(max, Math.floor(parsed));
}
