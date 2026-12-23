import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  DatabaseSchemaBundle,
  DbDialect,
  QueryMessage,
  RowLimitOption,
  SchemaObjectSummary,
} from '../../shared/types';

import { encodeBinaryCell, type BinaryCellMode } from '../../shared/binary-cell';

export interface BatchExecutionOptions {
  rowLimit: RowLimitOption;
  startLine: number;
  binaryMode?: BinaryCellMode;
}

export interface BatchExecutionOutput {
  resultSets: BatchResultSet[];
  messages: QueryMessage[];
  affectedRows: number;
  hasOpenTransaction: boolean;
  activeDatabase?: string;
}

export interface TabSession {
  executeBatch(
    sql: string,
    options: BatchExecutionOptions
  ): Promise<BatchExecutionOutput>;
  cancelCurrent(): Promise<void>;
  hasOpenTransaction(): boolean;
  rollbackAndClose(): Promise<void>;
}

export interface ObjectFilterArgs {
  database: string;
  schema: string;
  table: string;
  whereClause?: string;
}

export interface ObjectPageArgs extends ObjectFilterArgs {
  page: number;
  pageSize: number;
  orderByClause?: string;
}

export interface DatabaseDriver {
  readonly dialect: DbDialect;
  testConnection(): Promise<{ ok: true; serverVersion: string }>;
  listDatabases(): Promise<string[]>;
  listSchemas(database: string): Promise<string[]>;
  listObjects(database: string, schema: string): Promise<SchemaObjectSummary[]>;
  listColumns(database: string, schema: string, table: string): Promise<ColumnMeta[]>;
  getDatabaseSchemaBundle?(database: string): Promise<DatabaseSchemaBundle>;
  getObjectDefinition(
    database: string,
    schema: string,
    name: string,
    kind: SchemaObjectSummary['kind']
  ): Promise<string>;
  peekRowByColumn(
    database: string,
    schema: string,
    table: string,
    column: string,
    value: CellValue
  ): Promise<BatchResultSet>;
  createTabSession(database?: string): Promise<TabSession>;
  /** The explorer grid uses these only for MongoDB, which has no SQL. */
  fetchObjectData?(args: ObjectPageArgs): Promise<BatchResultSet>;
  countObjectRows?(args: ObjectFilterArgs): Promise<number>;
  /** Used for ClickHouse, which has no transactions to run the statements in. */
  applyTableMutations?(args: {
    database: string;
    statements: string[];
  }): Promise<{ affectedRows: number }>;
  closePool(): Promise<void>;
}

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);

export function serializeCellValue(raw: unknown, binaryMode: BinaryCellMode = 'preview'): CellValue {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (typeof raw === 'boolean' || typeof raw === 'string') {
    return raw;
  }
  if (typeof raw === 'number') {
    if (Number.isNaN(raw)) {
      return 'NaN';
    }
    if (!Number.isFinite(raw)) {
      return raw > 0 ? 'Infinity' : '-Infinity';
    }
    return raw;
  }
  if (typeof raw === 'bigint') {
    if (raw <= MAX_SAFE_BIGINT && raw >= MIN_SAFE_BIGINT) {
      return Number(raw);
    }
    return raw.toString();
  }
  if (raw instanceof Date) {
    return raw.toISOString();
  }
  if (Buffer.isBuffer(raw) || raw instanceof Uint8Array || raw instanceof ArrayBuffer) {
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as Uint8Array);
    if (binaryMode === 'hex') {
      return encodeBinaryCell(buf.toString('hex'));
    }
    const previewHex = buf.subarray(0, 8).toString('hex');
    const ellipsis = buf.byteLength > 8 ? '...' : '';
    return `[0x${previewHex}${ellipsis} (${buf.byteLength} bytes)]`;
  }
  if (typeof raw === 'object') {
    try {
      return JSON.stringify(raw);
    } catch {
      return String(raw);
    }
  }
  return String(raw);
}
