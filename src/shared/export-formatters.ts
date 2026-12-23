import { readBinaryCell } from './binary-cell';
import { formatSqlLiteral } from './sql-mutations';
import type { BatchResultSet, CellValue, ColumnMeta, DbDialect } from './types';

function escapeCsvField(raw: string): string {
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

/** Text that Excel would run as a formula. Phone numbers and plain numbers are left alone. */
function isSpreadsheetFormula(text: string): boolean {
  return /^[=+\-@\t\r]/.test(text) && !/^[+-][\d\s.,()-]*$/.test(text);
}

function cellToCsvString(val: CellValue): string {
  if (val === null || val === undefined) {
    return '';
  }
  if (typeof val === 'string' && isSpreadsheetFormula(val)) {
    return escapeCsvField(`'${val}`);
  }
  return escapeCsvField(String(val));
}

export function formatResultSetCsv(
  result: BatchResultSet,
  opts?: { includeBom?: boolean }
): string {
  const header = result.columns.map((c) => escapeCsvField(c.name)).join(',');
  const lines = result.rows.map((row) =>
    result.columns.map((_, idx) => cellToCsvString(row[idx] ?? null)).join(',')
  );
  const body = [header, ...lines].join('\n');
  return opts?.includeBom ? `\uFEFF${body}` : body;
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

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeExcelSheetName(name: string): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, '_').trim();
  return (cleaned || 'Results').slice(0, 31);
}

export function formatResultSetExcelXml(
  result: BatchResultSet,
  sheetName = 'Results'
): string {
  const safeSheet = escapeXml(sanitizeExcelSheetName(sheetName));
  const headerCells = result.columns
    .map(
      (col) =>
        `<Cell ss:StyleID="sHeader"><Data ss:Type="String">${escapeXml(col.name)}</Data></Cell>`
    )
    .join('');

  const dataRows = result.rows
    .map((row) => {
      const cells = result.columns
        .map((col, idx) => {
          const val = row[idx] ?? null;
          if (val === null || val === undefined) {
            return '<Cell ss:StyleID="sNull"><Data ss:Type="String"></Data></Cell>';
          }
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<Cell><Data ss:Type="Number">${val}</Data></Cell>`;
          }
          if (typeof val === 'boolean') {
            return `<Cell><Data ss:Type="Boolean">${val ? 1 : 0}</Data></Cell>`;
          }
          const lowerType = (col.dataType || '').toLowerCase();
          if (
            typeof val === 'string' &&
            /^-?\d+(?:\.\d+)?$/.test(val) &&
            val.length <= 15 &&
            /^(int|smallint|tinyint|decimal|numeric|float|double|real|money)/.test(lowerType)
          ) {
            return `<Cell><Data ss:Type="Number">${val}</Data></Cell>`;
          }
          return `<Cell><Data ss:Type="String">${escapeXml(String(val))}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('\n      ');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?mso-application progid="Excel.Sheet"?>',
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"',
    ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
    '  <Styles>',
    '    <Style ss:ID="sHeader"><Font ss:Bold="1"/></Style>',
    '    <Style ss:ID="sNull"><Font ss:Italic="1" ss:Color="#888888"/></Style>',
    '  </Styles>',
    `  <Worksheet ss:Name="${safeSheet}">`,
    '    <Table>',
    `      <Row>${headerCells}</Row>`,
    dataRows ? `      ${dataRows}` : '',
    '    </Table>',
    '  </Worksheet>',
    '</Workbook>',
  ]
    .filter(Boolean)
    .join('\n');
}

function quoteSqlIdent(dialect: DbDialect, ident: string): string {
  const clean = ident.trim();
  if (dialect === 'mssql') {
    return `[${clean.replace(/\]/g, ']]')}]`;
  }
  if (dialect === 'mysql') {
    return `\`${clean.replace(/`/g, '``')}\``;
  }
  return `"${clean.replace(/"/g, '""')}"`;
}

function quoteTablePath(dialect: DbDialect, rawPath: string): string {
  const parts = rawPath
    .split('.')
    .map((p) => p.trim().replace(/^\[|\]$/g, '').replace(/^"|"$/g, '').replace(/^`|`$/g, ''))
    .filter(Boolean);
  if (parts.length === 0) {
    return quoteSqlIdent(dialect, 'export_table');
  }
  return parts.map((p) => quoteSqlIdent(dialect, p)).join('.');
}

export function formatSqlValueLiteral(val: CellValue, dialect: DbDialect): string {
  if (typeof val === 'boolean' && dialect !== 'postgres') {
    return val ? '1' : '0';
  }
  return formatSqlLiteral(dialect, val);
}

export function formatResultSetSqlInsert(
  result: BatchResultSet,
  opts?: {
    dialect?: DbDialect;
    tableName?: string;
    /** Already quoted name, for tables whose own name contains a dot. */
    qualifiedTableName?: string;
    batchSize?: number;
  }
): string {
  const dialect: DbDialect = opts?.dialect ?? 'mssql';
  const rawTable =
    opts?.tableName ||
    (result.sourceTable
      ? `${result.sourceTable.schema}.${result.sourceTable.table}`
      : 'exported_rows');
  const targetTable = opts?.qualifiedTableName ?? quoteTablePath(dialect, rawTable);
  const colList = result.columns.map((c) => quoteSqlIdent(dialect, c.name)).join(', ');

  if (result.rows.length === 0) {
    return `-- 0 rows to insert into ${targetTable}`;
  }

  const batchSize = Math.max(1, opts?.batchSize ?? 250);
  const blocks: string[] = [];

  for (let offset = 0; offset < result.rows.length; offset += batchSize) {
    const chunk = result.rows.slice(offset, offset + batchSize);
    const tupleLines = chunk.map((row) => {
      const vals = result.columns
        .map((_, idx) => formatSqlValueLiteral(row[idx] ?? null, dialect))
        .join(', ');
      return `  (${vals})`;
    });
    blocks.push(
      `INSERT INTO ${targetTable} (${colList}) VALUES\n${tupleLines.join(',\n')};`
    );
  }

  return blocks.join('\n\n');
}

export function formatResultSetSqlUpdate(
  result: BatchResultSet,
  opts?: { dialect?: DbDialect; tableName?: string; primaryKeyColumns?: string[] }
): string {
  const dialect: DbDialect = opts?.dialect ?? 'mssql';
  const rawTable =
    opts?.tableName ||
    (result.sourceTable
      ? `${result.sourceTable.schema}.${result.sourceTable.table}`
      : 'exported_rows');
  const targetTable = quoteTablePath(dialect, rawTable);

  if (result.rows.length === 0 || result.columns.length === 0) {
    return `-- 0 rows to update in ${targetTable}`;
  }

  const explicitPkSet = new Set(
    (opts?.primaryKeyColumns ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean)
  );
  let pkIndices = result.columns
    .map((c, idx) =>
      c.isPrimaryKey || explicitPkSet.has(c.name.trim().toLowerCase()) ? idx : -1
    )
    .filter((idx) => idx >= 0);

  let usedFallbackKey = false;
  if (pkIndices.length === 0) {
    pkIndices = [0];
    usedFallbackKey = true;
  }

  const pkSet = new Set(pkIndices);
  const nonPkIndices = result.columns
    .map((_, idx) => idx)
    .filter((idx) => !pkSet.has(idx));
  const setIndices = nonPkIndices.length > 0 ? nonPkIndices : pkIndices;

  const statements = result.rows.map((row) => {
    // Setting a column whose bytes were never loaded would wipe it
    const setPart = setIndices
      .filter((idx) => readBinaryCell(row[idx] ?? null) !== 'incomplete')
      .map(
        (idx) =>
          `${quoteSqlIdent(dialect, result.columns[idx].name)} = ${formatSqlValueLiteral(
            row[idx] ?? null,
            dialect
          )}`
      )
      .join(', ');

    const wherePart = pkIndices
      .map((idx) => {
        const col = quoteSqlIdent(dialect, result.columns[idx].name);
        const val = row[idx] ?? null;
        return val === null || val === undefined
          ? `${col} IS NULL`
          : `${col} = ${formatSqlValueLiteral(val, dialect)}`;
      })
      .join(' AND ');

    if (!setPart) return `-- Skipped row: binary data not loaded (${wherePart})`;
    return `UPDATE ${targetTable} SET ${setPart} WHERE ${wherePart};`;
  });

  if (usedFallbackKey) {
    return `-- No Primary Key metadata; defaulting WHERE to ${result.columns[0].name}\n${statements.join('\n')}`;
  }
  return statements.join('\n');
}

function escapeMdCell(val: CellValue): string {
  if (val === null || val === undefined) return 'NULL';
  return String(val).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function formatResultSetMarkdown(result: BatchResultSet): string {
  if (result.columns.length === 0) return '';
  const headers = `| ${result.columns.map((c) => escapeMdCell(c.name)).join(' | ')} |`;
  const divider = `| ${result.columns.map(() => '---').join(' | ')} |`;
  const lines = result.rows.map(
    (row) =>
      `| ${result.columns.map((_, idx) => escapeMdCell(row[idx] ?? null)).join(' | ')} |`
  );
  return [headers, divider, ...lines].join('\n');
}

export function sliceResultSetByRowRange(
  result: BatchResultSet,
  minRow: number,
  maxRow: number
): BatchResultSet {
  const start = Math.max(0, Math.min(minRow, maxRow));
  const end = Math.min(result.rows.length - 1, Math.max(minRow, maxRow));
  if (result.rows.length === 0 || start > end) {
    return { ...result, rows: [] };
  }
  return {
    ...result,
    rows: result.rows.slice(start, end + 1),
  };
}
