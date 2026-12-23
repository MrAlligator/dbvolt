import type { CellValue, DbDialect } from './types';

/** 'preview' is the short text shown in grids; 'hex' keeps every byte for dump/transfer. */
export type BinaryCellMode = 'preview' | 'hex';

// The leading NUL keeps this marker from colliding with ordinary text values.
const BINARY_CELL_PREFIX = '\u0000dbvolt-bin:';
const BINARY_PREVIEW_RE = /^\[0x([0-9a-f]*)(\.\.\.)? \(\d+ bytes\)\]$/;

export function encodeBinaryCell(hex: string): string {
  return `${BINARY_CELL_PREFIX}${hex}`;
}

/**
 * Returns the full bytes (hex) of a binary cell, 'incomplete' when only a shortened
 * preview is available, or null when the value is not binary.
 */
export function readBinaryCell(value: CellValue | undefined): { hex: string } | 'incomplete' | null {
  if (typeof value !== 'string') return null;
  if (value.startsWith(BINARY_CELL_PREFIX)) {
    return { hex: value.slice(BINARY_CELL_PREFIX.length) };
  }
  const preview = BINARY_PREVIEW_RE.exec(value);
  if (!preview) return null;
  return preview[2] ? 'incomplete' : { hex: preview[1] };
}

export function formatBinaryLiteral(dialect: DbDialect, hex: string): string {
  switch (dialect) {
    case 'mssql':
      return `0x${hex}`;
    case 'postgres':
      return `'\\x${hex}'::bytea`;
    case 'oracle':
      return `HEXTORAW('${hex}')`;
    case 'duckdb':
    case 'clickhouse':
      return `unhex('${hex}')`;
    default:
      return `X'${hex}'`;
  }
}

/** Refuses to write a shortened binary preview back to a database as if it were the data. */
export function assertNoIncompleteBinary(value: CellValue | undefined, column: string): void {
  if (readBinaryCell(value) === 'incomplete') {
    throw new Error(
      `Column "${column}" holds binary data that is only loaded as a preview, so it cannot be written back.`
    );
  }
}
