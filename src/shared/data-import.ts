import { buildTransferInsertStatements, type ColumnMappingEntry } from './data-transfer';
import type { CellValue, ColumnMeta, DbDialect } from './types';

export interface ParsedImportDataset {
  headers: string[];
  rows: CellValue[][];
}

function detectCsvDelimiter(sampleLine: string): ',' | ';' | '\t' {
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  let inQuotes = false;
  for (let i = 0; i < sampleLine.length; i++) {
    const ch = sampleLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semis++;
      else if (ch === '\t') tabs++;
    }
  }
  if (tabs >= semis && tabs > commas) return '\t';
  if (semis > commas) return ';';
  return ',';
}

/** Parses RFC-4180 CSV/TSV text (with optional BOM & quoted multiline cells). */
export function parseCsvImportText(
  raw: string,
  explicitDelimiter?: ',' | ';' | '\t'
): ParsedImportDataset {
  const clean = raw.replace(/^\uFEFF/, '');
  if (!clean.trim()) {
    return { headers: [], rows: [] };
  }

  const firstNewline = clean.search(/\r?\n/);
  const firstLine = firstNewline >= 0 ? clean.slice(0, firstNewline) : clean;
  const delim = explicitDelimiter ?? detectCsvDelimiter(firstLine);

  const records: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      currentRow.push(currentField);
      currentField = '';
      if (currentRow.some((cell) => cell.length > 0)) {
        records.push(currentRow);
      }
      currentRow = [];
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.length > 0)) {
    records.push(currentRow);
  }

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = records[0].map((h, idx) => h.trim() || `col_${idx + 1}`);
  const rows: CellValue[][] = records.slice(1).map((rec) =>
    // CSV exports put ' in front of text that a spreadsheet would run as a formula
    headers.map((_, idx) => (rec[idx] !== undefined ? rec[idx].replace(/^'(?=[=+\-@\t\r])/, '') : null))
  );

  return { headers, rows };
}

/** Doubles hold 15 significant digits reliably; anything longer may be rounded. */
function fitsDoublePrecision(numericText: string): boolean {
  const mantissa = numericText.replace(/e.*$/i, '').replace(/[-+.]/g, '').replace(/^0+/, '');
  return mantissa.length <= 15;
}

/** Parses a JSON array of objects into headers and tabular rows. */
export function parseJsonImportText(raw: string): ParsedImportDataset {
  const clean = raw.replace(/^\uFEFF/, '').trim();
  if (!clean) return { headers: [], rows: [] };

  // Numbers beyond double precision are kept as their original text instead of being rounded
  const keepExactNumbers = (_key: string, value: unknown, ctx?: { source?: string }): unknown =>
    typeof value === 'number' && ctx?.source && !fitsDoublePrecision(ctx.source)
      ? ctx.source
      : value;
  const parsed: unknown = JSON.parse(clean, keepExactNumbers);
  if (!Array.isArray(parsed)) {
    throw new Error('JSON import expects an array of objects (e.g. [{"id": 1, "name": "A"}]).');
  }
  if (parsed.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers: string[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('Every element in the JSON array must be an object.');
    }
    for (const key of Object.keys(item as Record<string, unknown>)) {
      if (!seen.has(key)) {
        seen.add(key);
        headers.push(key);
      }
    }
  }

  const rows: CellValue[][] = parsed.map((item) => {
    const rec = item as Record<string, unknown>;
    return headers.map((h) => {
      const val = rec[h];
      if (val === undefined || val === null) return null;
      if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'string') {
        return val;
      }
      return JSON.stringify(val);
    });
  });

  return { headers, rows };
}

const NUMERIC_RE =
  /^(?:int|int2|int4|int8|bigint|smallint|tinyint|mediumint|integer|decimal|numeric|float|float4|float8|double|real|money)\b/i;
const BOOL_RE = /^(?:bit|bool|boolean)\b/i;

function coerceImportCell(raw: CellValue, targetCol: ColumnMeta | undefined): CellValue {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' || typeof raw === 'boolean') return raw;
  const str = String(raw);
  const trimmed = str.trim();
  if (trimmed.toUpperCase() === 'NULL') return null;
  if (trimmed === '' && targetCol?.nullable !== false) {
    if (
      targetCol &&
      (NUMERIC_RE.test(targetCol.dataType) || BOOL_RE.test(targetCol.dataType))
    ) {
      return null;
    }
  }
  if (targetCol && NUMERIC_RE.test(targetCol.dataType) && /^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    return fitsDoublePrecision(trimmed) && Number.isFinite(num) ? num : trimmed;
  }
  if (targetCol && BOOL_RE.test(targetCol.dataType)) {
    if (trimmed === '1' || trimmed.toLowerCase() === 'true') return true;
    if (trimmed === '0' || trimmed.toLowerCase() === 'false') return false;
  }
  return str;
}

/** Projects mapped columns, coerces values by target schema types, and builds batched INSERTs. */
export function buildImportInsertStatements(opts: {
  dialect: DbDialect;
  schema: string;
  table: string;
  targetColumns: ColumnMeta[];
  mappings: ColumnMappingEntry[];
  sourceHeaders: string[];
  sourceRows: CellValue[][];
  batchSize?: number;
}): string[] {
  const activeMappings = opts.mappings.filter((m) => m.enabled && m.targetCol);
  if (activeMappings.length === 0 || opts.sourceRows.length === 0) return [];

  const headerIdx = new Map<string, number>();
  opts.sourceHeaders.forEach((h, i) => headerIdx.set(h.toLowerCase(), i));

  const targetMetaByName = new Map<string, ColumnMeta>();
  opts.targetColumns.forEach((c) => targetMetaByName.set(c.name.toLowerCase(), c));

  const projectedRows: CellValue[][] = opts.sourceRows.map((row) =>
    activeMappings.map((m) => {
      const sIdx = headerIdx.get(m.sourceCol.toLowerCase());
      const rawVal = sIdx !== undefined ? (row[sIdx] ?? null) : null;
      return coerceImportCell(rawVal, targetMetaByName.get(m.targetCol.toLowerCase()));
    })
  );

  return buildTransferInsertStatements({
    targetDialect: opts.dialect,
    targetSchema: opts.schema,
    targetTable: opts.table,
    targetColumns: activeMappings.map((m) => m.targetCol),
    rows: projectedRows,
    batchSize: opts.batchSize ?? 100,
  });
}
