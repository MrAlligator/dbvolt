import type { BatchResultSet, CellValue, ColumnMeta } from './types';

function escapeCsvField(raw: string): string {
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function cellToCsvString(val: CellValue): string {
  if (val === null || val === undefined) {
    return '';
  }
  return escapeCsvField(String(val));
}

export function formatResultSetCsv(result: BatchResultSet): string {
  const header = result.columns.map((c) => escapeCsvField(c.name)).join(',');
  const lines = result.rows.map((row) =>
    result.columns.map((_, idx) => cellToCsvString(row[idx] ?? null)).join(',')
  );
  return [header, ...lines].join('\n');
}

export function disambiguateColumnKeys(columns: ColumnMeta[]): string[] {
  const counts = new Map<string, number>();
  return columns.map((col) => {
    const base = col.name || 'column';
    const seen = (counts.get(base) ?? 0) + 1;
    counts.set(base, seen);
    return seen === 1 ? base : `${base}_${seen}`;
  });
}

export function formatResultSetJson(result: BatchResultSet): string {
  const keys = disambiguateColumnKeys(result.columns);
  const objects = result.rows.map((row) => {
    const record: Record<string, CellValue> = {};
    for (let i = 0; i < keys.length; i++) {
      record[keys[i]] = row[i] ?? null;
    }
    return record;
  });
  return JSON.stringify(objects, null, 2);
}
