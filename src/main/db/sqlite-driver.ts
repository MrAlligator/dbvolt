import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  ConnectionProfile,
  DatabaseSchemaBundle,
  ForeignKeyRef,
  QueryMessage,
  SchemaBundleObject,
  SchemaObjectSummary,
} from '../../shared/types';
import { quoteIdentifier } from '../sql/ddl-scripter';
import { splitSqlBatches } from '../sql/batch-lexer';
import type { BinaryCellMode } from '../../shared/binary-cell';
import type { BatchExecutionOptions, BatchExecutionOutput, DatabaseDriver, TabSession } from './driver';

interface WorkerRowsResponse {
  id: number;
  ok: true;
  kind: 'rows';
  columns: Array<{
    name: string;
    dataType: string;
    sourceTable?: string;
    sourceColumn?: string;
  }>;
  rows: CellValue[][];
  truncated: boolean;
  elapsedMs: number;
  inTransaction: boolean;
}

interface WorkerCommandResponse {
  id: number;
  ok: true;
  kind: 'command';
  affectedRows: number;
  elapsedMs: number;
  inTransaction: boolean;
}

interface WorkerPingResponse {
  id: number;
  ok: true;
  serverVersion: string;
  inTransaction: boolean;
}

interface WorkerErrorResponse {
  id: number;
  ok: false;
  error: string;
  inTransaction?: boolean;
}

type WorkerResponse =
  | WorkerRowsResponse
  | WorkerCommandResponse
  | WorkerPingResponse
  | WorkerErrorResponse;

export function resolveSqliteWorkerPath(
  baseDir?: string,
  existsFn: (path: string) => boolean = existsSync
): string {
  const here =
    baseDir ??
    (typeof __dirname !== 'undefined' ? __dirname : dirname(fileURLToPath(import.meta.url)));
  const compiledJs = join(here, 'sqlite-worker.js');
  if (/app\.asar([/\\])/i.test(compiledJs)) {
    const unpacked = compiledJs.replace(/app\.asar([/\\])/i, 'app.asar.unpacked$1');
    if (existsFn(unpacked)) {
      return unpacked;
    }
  }
  if (existsFn(compiledJs)) {
    return compiledJs;
  }
  return join(here, 'sqlite-worker.ts');
}

class SqliteWorkerConnection {
  private worker: Worker;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (res: WorkerResponse) => void; reject: (err: Error) => void }
  >();
  public openTransaction = false;
  private terminated = false;

  constructor(private readonly sqlitePath: string, private readonly readOnly: boolean) {
    this.worker = this.spawnWorker();
  }

  private spawnWorker(): Worker {
    const worker = new Worker(resolveSqliteWorkerPath(), {
      workerData: {
        sqlitePath: this.sqlitePath,
        readOnly: this.readOnly,
      },
    });

    worker.on('message', (msg: WorkerResponse) => {
      if (typeof msg.inTransaction === 'boolean') {
        this.openTransaction = msg.inTransaction;
      }
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (!msg.ok) {
        entry.reject(new Error(msg.error));
      } else {
        entry.resolve(msg);
      }
    });

    worker.on('error', (err) => {
      for (const [, entry] of this.pending) {
        entry.reject(err instanceof Error ? err : new Error(String(err)));
      }
      this.pending.clear();
    });

    return worker;
  }

  private send(payload: Record<string, unknown>): Promise<WorkerResponse> {
    if (this.terminated) {
      return Promise.reject(new Error('SQLite connection is closed.'));
    }
    const id = this.nextId++;
    return new Promise<WorkerResponse>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...payload, id });
    });
  }

  async ping(): Promise<string> {
    const res = (await this.send({ type: 'ping' })) as WorkerPingResponse;
    return res.serverVersion;
  }

  async execStatement(
    sql: string,
    params: Array<string | number | null> = [],
    rowLimit: number | null = null,
    binaryMode?: BinaryCellMode
  ): Promise<WorkerRowsResponse | WorkerCommandResponse> {
    const res = await this.send({
      type: 'execStatement',
      sql,
      params,
      rowLimit,
      binaryMode,
    });
    return res as WorkerRowsResponse | WorkerCommandResponse;
  }

  async interruptAndRespawn(): Promise<void> {
    for (const [, entry] of this.pending) {
      entry.reject(new Error('Query cancelled by user.'));
    }
    this.pending.clear();
    this.openTransaction = false;
    await this.worker.terminate();
    if (!this.terminated) {
      this.worker = this.spawnWorker();
    }
  }

  async close(): Promise<void> {
    if (this.terminated) return;
    try {
      await this.send({ type: 'close' });
    } catch {
      // Worker may already be unresponsive
    }
    this.terminated = true;
    this.openTransaction = false;
    await this.worker.terminate();
  }
}

export class SqliteDriver implements DatabaseDriver {
  public readonly dialect = 'sqlite' as const;
  private metadataConn: SqliteWorkerConnection | null = null;
  private readonly fkCache = new Map<string, Map<string, ForeignKeyRef>>();

  constructor(private readonly profile: ConnectionProfile) {}

  private getSqlitePath(): string {
    const path = this.profile.sqlitePath || this.profile.database;
    if (!path) {
      throw new Error('SQLite file path is required.');
    }
    return path;
  }

  private getMetadataConn(): SqliteWorkerConnection {
    if (!this.metadataConn) {
      this.metadataConn = new SqliteWorkerConnection(
        this.getSqlitePath(),
        Boolean(this.profile.readOnly)
      );
    }
    return this.metadataConn;
  }

  async testConnection(): Promise<{ ok: true; serverVersion: string }> {
    const conn = new SqliteWorkerConnection(
      this.getSqlitePath(),
      Boolean(this.profile.readOnly)
    );
    try {
      const serverVersion = await conn.ping();
      return { ok: true, serverVersion };
    } finally {
      await conn.close();
    }
  }

  async listDatabases(): Promise<string[]> {
    return ['main'];
  }

  async listSchemas(_database: string): Promise<string[]> {
    return ['main'];
  }

  async listObjects(_database: string, _schema: string): Promise<SchemaObjectSummary[]> {
    const res = await this.getMetadataConn().execStatement(
      `SELECT name, type
       FROM sqlite_master
       WHERE type IN ('table', 'view')
         AND name NOT LIKE 'sqlite_%'
       ORDER BY type ASC, name COLLATE NOCASE ASC`
    );
    if (res.kind !== 'rows') return [];
    return res.rows.map((row) => ({
      schema: 'main',
      name: String(row[0]),
      kind: String(row[1]) === 'view' ? 'view' : 'table',
    }));
  }

  private async loadTableForeignKeys(table: string): Promise<Map<string, ForeignKeyRef>> {
    const cached = this.fkCache.get(table);
    if (cached) return cached;

    const quoted = quoteIdentifier('sqlite', table);
    const fkRes = await this.getMetadataConn().execStatement(`PRAGMA foreign_key_list(${quoted})`);
    const fkMap = new Map<string, ForeignKeyRef>();
    if (fkRes.kind === 'rows') {
      const tableIdx = fkRes.columns.findIndex((c) => c.name === 'table');
      const fromIdx = fkRes.columns.findIndex((c) => c.name === 'from');
      const toIdx = fkRes.columns.findIndex((c) => c.name === 'to');
      for (const row of fkRes.rows) {
        const fromCol = String(row[fromIdx]);
        const refTable = String(row[tableIdx]);
        const refCol = row[toIdx] !== null ? String(row[toIdx]) : 'id';
        fkMap.set(fromCol, {
          constraintName: `fk_${table}_${fromCol}`,
          referencedSchema: 'main',
          referencedTable: refTable,
          referencedColumn: refCol,
        });
      }
    }
    this.fkCache.set(table, fkMap);
    return fkMap;
  }

  async listColumns(_database: string, _schema: string, table: string): Promise<ColumnMeta[]> {
    this.fkCache.delete(table);
    const quoted = quoteIdentifier('sqlite', table);
    const infoRes = await this.getMetadataConn().execStatement(`PRAGMA table_info(${quoted})`);
    if (infoRes.kind !== 'rows') return [];

    const fkMap = await this.loadTableForeignKeys(table);
    const nameIdx = infoRes.columns.findIndex((c) => c.name === 'name');
    const typeIdx = infoRes.columns.findIndex((c) => c.name === 'type');
    const notNullIdx = infoRes.columns.findIndex((c) => c.name === 'notnull');
    const dfltIdx = infoRes.columns.findIndex((c) => c.name === 'dflt_value');
    const pkIdx = infoRes.columns.findIndex((c) => c.name === 'pk');

    return infoRes.rows.map((row) => {
      const colName = String(row[nameIdx]);
      const colType = String(row[typeIdx] || 'ANY');
      const isPk = Number(row[pkIdx]) > 0;
      const rawDefault =
        dfltIdx >= 0 && row[dfltIdx] !== null && row[dfltIdx] !== undefined
          ? String(row[dfltIdx])
          : null;
      return {
        name: colName,
        dataType: colType,
        nullable: Number(row[notNullIdx]) === 0 && !isPk,
        isPrimaryKey: isPk,
        defaultValue: rawDefault,
        isAutoIncrement: isPk && /^INTEGER$/i.test(colType.trim()),
        foreignKey: fkMap.get(colName),
      };
    });
  }

  async getDatabaseSchemaBundle(_database: string): Promise<DatabaseSchemaBundle> {
    const summaries = await this.listObjects('main', 'main');
    const objects: SchemaBundleObject[] = [];
    for (const obj of summaries) {
      const columns =
        obj.kind === 'table' || obj.kind === 'view'
          ? await this.listColumns('main', 'main', obj.name)
          : [];
      objects.push({ ...obj, columns });
    }
    return {
      database: 'main',
      defaultSchema: 'main',
      objects,
    };
  }

  async getObjectDefinition(
    _database: string,
    _schema: string,
    name: string,
    _kind: SchemaObjectSummary['kind']
  ): Promise<string> {
    const res = await this.getMetadataConn().execStatement(
      'SELECT sql FROM sqlite_master WHERE name = ?',
      [name]
    );
    if (res.kind === 'rows' && res.rows.length > 0 && res.rows[0][0]) {
      const ddl = String(res.rows[0][0]).trim();
      return ddl.endsWith(';') ? ddl : `${ddl};`;
    }
    return `-- Definition unavailable for ${name}`;
  }

  async peekRowByColumn(
    _database: string,
    _schema: string,
    table: string,
    column: string,
    value: CellValue
  ): Promise<BatchResultSet> {
    const sql = `SELECT * FROM ${quoteIdentifier('sqlite', table)} WHERE ${quoteIdentifier(
      'sqlite',
      column
    )} = ? LIMIT 50;`;
    const param = typeof value === 'boolean' ? (value ? 1 : 0) : value;
    const res = await this.getMetadataConn().execStatement(sql, [param], 50);
    if (res.kind !== 'rows') {
      return {
        index: 0,
        columns: [],
        rows: [],
        truncated: false,
        elapsedMs: res.elapsedMs,
        sourceTable: { schema: 'main', table },
      };
    }
    const fkMap = await this.loadTableForeignKeys(table);
    return {
      index: 0,
      columns: res.columns.map((c) => ({
        name: c.name,
        dataType: c.dataType,
        foreignKey: fkMap.get(c.name),
      })),
      rows: res.rows,
      truncated: res.truncated,
      elapsedMs: res.elapsedMs,
      sourceTable: { schema: 'main', table },
    };
  }

  async createTabSession(_database?: string): Promise<TabSession> {
    const conn = new SqliteWorkerConnection(
      this.getSqlitePath(),
      Boolean(this.profile.readOnly)
    );
    const resolveFk = (table: string): Promise<Map<string, ForeignKeyRef>> =>
      this.loadTableForeignKeys(table);

    return {
      async executeBatch(
        sql: string,
        options: BatchExecutionOptions
      ): Promise<BatchExecutionOutput> {
        const statements = splitSqlBatches(sql, 'sqlite', options.startLine);
        const resultSets: BatchResultSet[] = [];
        const messages: QueryMessage[] = [];
        let affectedRows = 0;

        for (let idx = 0; idx < statements.length; idx++) {
          const stmt = statements[idx];
          try {
            const out = await conn.execStatement(
              stmt.text,
              [],
              options.rowLimit,
              options.binaryMode
            );
            if (out.kind === 'rows') {
              // Attach FK metadata when columns identify a known source table
              const distinctTables = new Set(
                out.columns.map((c) => c.sourceTable).filter((t): t is string => Boolean(t))
              );
              const tableFkMaps = new Map<string, Map<string, ForeignKeyRef>>();
              for (const tbl of distinctTables) {
                try {
                  tableFkMaps.set(tbl, await resolveFk(tbl));
                } catch {
                  // Ignore FK lookup errors on temp/virtual tables
                }
              }

              const singleSourceTable =
                distinctTables.size === 1 ? [...distinctTables][0] : undefined;

              resultSets.push({
                index: resultSets.length,
                columns: out.columns.map((c) => ({
                  name: c.name,
                  dataType: c.dataType,
                  foreignKey:
                    c.sourceTable && c.sourceColumn
                      ? tableFkMaps.get(c.sourceTable)?.get(c.sourceColumn)
                      : undefined,
                })),
                rows: out.rows,
                truncated: out.truncated,
                elapsedMs: out.elapsedMs,
                sourceTable: singleSourceTable
                  ? { schema: 'main', table: singleSourceTable }
                  : undefined,
              });
              messages.push({
                level: 'info',
                text: `(${out.rows.length} row(s) returned${
                  out.truncated ? ', truncated by row limit' : ''
                } in ${out.elapsedMs} ms)`,
                batchIndex: idx,
                timestamp: new Date().toISOString(),
              });
            } else {
              affectedRows += out.affectedRows;
              messages.push({
                level: 'info',
                text: `(${out.affectedRows} row(s) affected in ${out.elapsedMs} ms)`,
                batchIndex: idx,
                timestamp: new Date().toISOString(),
              });
            }
          } catch (err) {
            messages.push({
              level: 'error',
              text: err instanceof Error ? err.message : String(err),
              line: stmt.startLine,
              batchIndex: idx,
              timestamp: new Date().toISOString(),
            });
            break;
          }
        }

        return {
          resultSets,
          messages,
          affectedRows,
          hasOpenTransaction: conn.openTransaction,
          activeDatabase: 'main',
        };
      },

      async cancelCurrent(): Promise<void> {
        await conn.interruptAndRespawn();
      },

      hasOpenTransaction(): boolean {
        return conn.openTransaction;
      },

      async rollbackAndClose(): Promise<void> {
        await conn.close();
      },
    };
  }

  async closePool(): Promise<void> {
    if (this.metadataConn) {
      await this.metadataConn.close();
      this.metadataConn = null;
    }
  }
}
