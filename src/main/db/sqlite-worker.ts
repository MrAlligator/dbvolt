import type { SQLInputValue } from 'node:sqlite';
import type { BinaryCellMode } from '../../shared/binary-cell';

// CommonJS require avoids MODULE_TYPELESS_PACKAGE_JSON warnings in Node worker_threads
// while remaining compatible with electron-vite main bundling.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { parentPort, workerData } = require('node:worker_threads') as typeof import('node:worker_threads');

interface WorkerInitData {
  sqlitePath: string;
  readOnly: boolean;
}

interface WorkerRequest {
  id: number;
  type: 'ping' | 'execStatement' | 'close';
  sql?: string;
  params?: Array<string | number | null>;
  rowLimit?: number | null;
  binaryMode?: BinaryCellMode;
}

interface RawColMeta {
  name: string;
  type: string | null;
  table: string | null;
  column: string | null;
}

const init = workerData as WorkerInitData;
const db = new DatabaseSync(init.sqlitePath, {
  readOnly: Boolean(init.readOnly),
});

if (!init.readOnly) {
  try {
    db.exec('PRAGMA foreign_keys = ON;');
  } catch {
    // Ignore if database is locked or read-only at OS level
  }
}

let inTransaction = false;
let closed = false;

// Same marker as encodeBinaryCell() in shared/binary-cell.ts. Kept inline because this file is
// unpacked from the asar on its own and cannot load shared chunks at runtime.
const BINARY_CELL_PREFIX = '\u0000dbvolt-bin:';

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);

function normalizeValue(raw: unknown, binaryMode?: BinaryCellMode): string | number | boolean | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'boolean' || typeof raw === 'string') return raw;
  if (typeof raw === 'number') {
    if (Number.isNaN(raw)) return 'NaN';
    if (!Number.isFinite(raw)) return raw > 0 ? 'Infinity' : '-Infinity';
    return raw;
  }
  if (typeof raw === 'bigint') {
    if (raw <= MAX_SAFE && raw >= MIN_SAFE) {
      return Number(raw);
    }
    return raw.toString();
  }
  if (Buffer.isBuffer(raw) || raw instanceof Uint8Array) {
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (binaryMode === 'hex') return BINARY_CELL_PREFIX + buf.toString('hex');
    const hex = buf.subarray(0, 8).toString('hex');
    const suffix = buf.byteLength > 8 ? '...' : '';
    return `[0x${hex}${suffix} (${buf.byteLength} bytes)]`;
  }
  return String(raw);
}

function stripLeadingComments(sql: string): string {
  let s = sql.trimStart();
  while (s.length > 0) {
    if (s.startsWith('--')) {
      const nl = s.indexOf('\n');
      s = nl === -1 ? '' : s.slice(nl + 1).trimStart();
      continue;
    }
    if (s.startsWith('/*')) {
      const end = s.indexOf('*/', 2);
      s = end === -1 ? '' : s.slice(end + 2).trimStart();
      continue;
    }
    break;
  }
  return s;
}

function updateTransactionFlagAfterSuccess(sql: string): void {
  const cleaned = stripLeadingComments(sql);
  if (/^BEGIN\b/i.test(cleaned)) {
    inTransaction = true;
  } else if (/^(?:COMMIT|END)\b/i.test(cleaned)) {
    inTransaction = false;
  } else if (/^ROLLBACK\b(?!\s+TO\b)/i.test(cleaned)) {
    inTransaction = false;
  }
}

parentPort?.on('message', (msg: WorkerRequest) => {
  if (closed) {
    parentPort?.postMessage({ id: msg.id, ok: false, error: 'SQLite worker session is closed.' });
    return;
  }

  try {
    if (msg.type === 'ping') {
      const row = db.prepare('SELECT sqlite_version() AS version').get() as { version: string };
      parentPort?.postMessage({
        id: msg.id,
        ok: true,
        serverVersion: row.version,
        inTransaction,
      });
      return;
    }

    if (msg.type === 'close') {
      if (inTransaction) {
        try {
          db.exec('ROLLBACK;');
        } catch {
          // Ignore rollback failure on teardown
        }
        inTransaction = false;
      }
      closed = true;
      db.close();
      parentPort?.postMessage({ id: msg.id, ok: true, inTransaction: false });
      return;
    }

    if (msg.type === 'execStatement') {
      const sql = msg.sql ?? '';
      const params: SQLInputValue[] = (msg.params ?? []).map((p) => p ?? null);
      const started = performance.now();

      const stmt = db.prepare(sql);
      const rawCols = stmt.columns() as unknown as RawColMeta[];

      if (rawCols.length > 0) {
        stmt.setReturnArrays(true);
        stmt.setReadBigInts(true);

        const rows: Array<Array<string | number | boolean | null>> = [];
        let truncated = false;
        const cap = msg.rowLimit ?? null;

        for (const rawRow of stmt.iterate(...params)) {
          const arr = rawRow as unknown as unknown[];
          if (cap !== null && rows.length >= cap) {
            truncated = true;
            break;
          }
          rows.push(arr.map((cell) => normalizeValue(cell, msg.binaryMode)));
        }

        updateTransactionFlagAfterSuccess(sql);
        const elapsedMs = Math.round(performance.now() - started);

        parentPort?.postMessage({
          id: msg.id,
          ok: true,
          kind: 'rows',
          columns: rawCols.map((c) => ({
            name: c.name,
            dataType: c.type || 'ANY',
            sourceTable: c.table ?? undefined,
            sourceColumn: c.column ?? undefined,
          })),
          rows,
          truncated,
          elapsedMs,
          inTransaction,
        });
      } else {
        const info = stmt.run(...params);
        updateTransactionFlagAfterSuccess(sql);
        const elapsedMs = Math.round(performance.now() - started);

        parentPort?.postMessage({
          id: msg.id,
          ok: true,
          kind: 'command',
          affectedRows: Number(info.changes ?? 0),
          elapsedMs,
          inTransaction,
        });
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/cannot commit - no transaction is active/i.test(message)) {
      inTransaction = false;
    }
    parentPort?.postMessage({
      id: msg.id,
      ok: false,
      error: message,
      inTransaction,
    });
  }
});
