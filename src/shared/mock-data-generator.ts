import { qualifyObject, quoteIdent } from './sql-mutations';
import type { ColumnMeta, DbDialect } from './types';

export type MockGeneratorKind =
  | 'skip'
  | 'auto_int'
  | 'decimal'
  | 'name'
  | 'email'
  | 'phone'
  | 'code'
  | 'status'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'uuid'
  | 'text'
  | 'null';

export interface MockColumnPlan {
  column: string;
  dataType: string;
  kind: MockGeneratorKind;
}

const FIRST_NAMES = ['Budi', 'Siti', 'Andi', 'Dewi', 'Rudi', 'Rina', 'Agus', 'Maya', 'Hendra', 'Putri'];
const LAST_NAMES = ['Santoso', 'Wijaya', 'Pratama', 'Kusuma', 'Saputra', 'Lestari', 'Hidayat', 'Nugroho'];
const STATUSES = ['ACTIVE', 'PENDING', 'APPROVED', 'COMPLETED', 'DRAFT'];

/** Suggests a smart mock generator strategy based on column name and SQL data type. */
export function inferMockGeneratorKind(col: ColumnMeta): MockGeneratorKind {
  if (col.isAutoIncrement || col.isComputed) return 'skip';
  const name = col.name.toLowerCase();
  const dt = (col.dataType || '').toLowerCase();

  if (/(uuid|uniqueidentifier|guid)/.test(dt) || name === 'uuid' || name.endsWith('_uuid')) {
    return 'uuid';
  }
  if (/(bool|bit)/.test(dt) || /^(is_|has_|active|enabled)/.test(name)) {
    return 'boolean';
  }
  if (/(datetime|timestamp)/.test(dt) || /(created_at|updated_at|sysdate)/.test(name)) {
    return 'datetime';
  }
  if (dt === 'date' || name.endsWith('_date') || name === 'date') {
    return 'date';
  }
  if (/(dec|num|float|real|double|money)/.test(dt) || /(price|amount|total|qty|rate|cost)/.test(name)) {
    return 'decimal';
  }
  if (/(int|serial|number)/.test(dt)) {
    return 'auto_int';
  }
  if (name.includes('email')) return 'email';
  if (name.includes('phone') || name.includes('telp') || name.includes('hp')) return 'phone';
  if (name.includes('status') || name.includes('state')) return 'status';
  if (name.includes('code') || name.includes('kode') || name.includes('sku') || name.includes('no')) {
    return 'code';
  }
  if (name.includes('name') || name.includes('nama') || name.includes('user')) return 'name';
  return 'text';
}

function generateMockLiteral(
  kind: MockGeneratorKind,
  rowIdx: number,
  colIdx: number,
  dialect: DbDialect
): string {
  const n = rowIdx + 1;
  switch (kind) {
    case 'null':
      return 'NULL';
    case 'auto_int':
      return String(100 + ((n * 17 + colIdx * 7) % 9000));
    case 'decimal':
      return ((10 + ((n * 37 + colIdx * 13) % 5000)) / 10).toFixed(2);
    case 'boolean':
      if (dialect === 'postgres' || dialect === 'duckdb') {
        return n % 2 === 0 ? 'TRUE' : 'FALSE';
      }
      return n % 2 === 0 ? '1' : '0';
    case 'name': {
      const fn = FIRST_NAMES[(rowIdx + colIdx) % FIRST_NAMES.length];
      const ln = LAST_NAMES[(rowIdx * 3 + colIdx) % LAST_NAMES.length];
      return `'${fn} ${ln}'`;
    }
    case 'email': {
      const fn = FIRST_NAMES[(rowIdx + colIdx) % FIRST_NAMES.length].toLowerCase();
      return `'${fn}.${n}@example.com'`;
    }
    case 'phone':
      return `'0812${String(10000000 + ((n * 7919) % 89999999))}'`;
    case 'code':
      return `'MOCK-${String(n).padStart(5, '0')}'`;
    case 'status':
      return `'${STATUSES[(rowIdx + colIdx) % STATUSES.length]}'`;
    case 'date': {
      const day = String(((rowIdx % 28) + 1)).padStart(2, '0');
      const month = String(((Math.floor(rowIdx / 28) % 12) + 1)).padStart(2, '0');
      return `'2026-${month}-${day}'`;
    }
    case 'datetime': {
      const day = String(((rowIdx % 28) + 1)).padStart(2, '0');
      const hour = String((rowIdx * 3) % 24).padStart(2, '0');
      const min = String((rowIdx * 11) % 60).padStart(2, '0');
      return `'2026-06-${day} ${hour}:${min}:00'`;
    }
    case 'uuid': {
      const hex = (v: number, len: number) => v.toString(16).padStart(len, '0').slice(-len);
      return `'${hex(n * 2654435761, 8)}-${hex(n * 13 + colIdx, 4)}-4${hex(n, 3)}-a${hex(colIdx + n, 3)}-${hex(n * 97 + colIdx, 12)}'`;
    }
    case 'text':
    default:
      return `'Sample text #${n}'`;
  }
}

export function buildMockInsertSql(args: {
  dialect: DbDialect;
  schema: string;
  table: string;
  plans: MockColumnPlan[];
  rowCount: number;
}): string {
  const activePlans = args.plans.filter((p) => p.kind !== 'skip');
  if (activePlans.length === 0) {
    return '-- Select at least one column to generate mock data.';
  }

  const safeCount = Math.max(1, Math.min(Math.floor(args.rowCount), 2000));
  const qTable = qualifyObject(args.dialect, args.schema, args.table);
  const colList = activePlans.map((p) => quoteIdent(args.dialect, p.column)).join(', ');

  const lines: string[] = [];
  for (let r = 0; r < safeCount; r++) {
    const vals = activePlans
      .map((p, cIdx) => generateMockLiteral(p.kind, r, cIdx, args.dialect))
      .join(', ');
    lines.push(`INSERT INTO ${qTable} (${colList}) VALUES (${vals});`);
  }
  return lines.join('\n');
}
