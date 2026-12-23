import { DuckDBBlobValue, DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import type { BinaryCellMode } from '../../shared/binary-cell';
import { splitSqlBatches } from '../sql/batch-lexer';
import { quoteIdentifier } from '../sql/ddl-scripter';
import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  ConnectionProfile,
  DatabaseSchemaBundle,
  QueryMessage,
  SchemaObjectSummary,
} from '../../shared/types';
import { serializeCellValue, type DatabaseDriver, type TabSession } from './driver';

interface DuckDbRows {
  columns: string[];
  columnTypes: string[];
  rows: CellValue[][];
  rowsChanged: number;
}

function serializeDuckDbValue(raw: unknown, binaryMode?: BinaryCellMode): CellValue {
  if (raw instanceof DuckDBBlobValue) return serializeCellValue(raw.bytes, binaryMode);
  // DATE, DECIMAL, LIST and friends are wrapper objects whose toString() is valid DuckDB text
  if (raw !== null && typeof raw === 'object') return String(raw);
  return serializeCellValue(raw, binaryMode);
}

async function runOn(
  conn: DuckDBConnection,
  sql: string,
  binaryMode?: BinaryCellMode,
): Promise<DuckDbRows> {
  const reader = await conn.runAndReadAll(sql);
  return {
    columns: reader.columnNames(),
    columnTypes: reader.columnTypes().map((t) => String(t)),
    rows: reader.getRows().map((row) => row.map((cell) => serializeDuckDbValue(cell, binaryMode))),
    rowsChanged: reader.rowsChanged,
  };
}

export class DuckDbDriver implements DatabaseDriver {
  readonly dialect = 'duckdb' as const;
  private instancePromise: Promise<DuckDBInstance> | null = null;

  constructor(private readonly profile: ConnectionProfile) {}

  private async getInstance(): Promise<DuckDBInstance> {
    if (!this.instancePromise) {
      const dbPath = this.profile.sqlitePath?.trim() || this.profile.database?.trim() || ':memory:';
      this.instancePromise =
        this.profile.readOnly && dbPath !== ':memory:'
          ? DuckDBInstance.create(dbPath, { access_mode: 'READ_ONLY' })
          : DuckDBInstance.create(dbPath);
    }
    return this.instancePromise;
  }

  private async runQuery(sql: string): Promise<DuckDbRows> {
    const instance = await this.getInstance();
    const conn = await instance.connect();
    try {
      return await runOn(conn, sql);
    } finally {
      conn.closeSync();
    }
  }

  async testConnection(): Promise<{ ok: true; serverVersion: string }> {
    const res = await this.runQuery('SELECT version() AS ver');
    const ver = res.rows[0]?.[0] ? `DuckDB ${String(res.rows[0][0])}` : 'DuckDB';
    return { ok: true, serverVersion: ver };
  }

  async listDatabases(): Promise<string[]> {
    const res = await this.runQuery('SHOW DATABASES');
    const names = res.rows.map((r) => String(r[0] ?? '')).filter(Boolean);
    return names.length > 0 ? names : ['main'];
  }

  async listSchemas(database: string): Promise<string[]> {
    const dbEsc = database.replace(/'/g, "''");
    const res = await this.runQuery(
      `SELECT schema_name FROM information_schema.schemata WHERE catalog_name = '${dbEsc}' ORDER BY schema_name`,
    );
    const schemas = res.rows.map((r) => String(r[0]));
    return schemas.length > 0 ? schemas : ['main'];
  }

  async listObjects(database: string, schema: string): Promise<SchemaObjectSummary[]> {
    const dbEsc = database.replace(/'/g, "''");
    const schEsc = schema.replace(/'/g, "''");
    const res = await this.runQuery(
      `SELECT table_name, table_type FROM information_schema.tables WHERE table_catalog = '${dbEsc}' AND table_schema = '${schEsc}' ORDER BY table_name`,
    );
    return res.rows.map((r) => ({
      name: String(r[0]),
      schema,
      kind: String(r[1]).toUpperCase().includes('VIEW') ? 'view' : 'table',
    }));
  }

  async listColumns(database: string, schema: string, table: string): Promise<ColumnMeta[]> {
    const dbEsc = database.replace(/'/g, "''");
    const schEsc = schema.replace(/'/g, "''");
    const tblEsc = table.replace(/'/g, "''");
    const res = await this.runQuery(
      `SELECT column_name, data_type, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_catalog = '${dbEsc}' AND table_schema = '${schEsc}' AND table_name = '${tblEsc}'
       ORDER BY ordinal_position`,
    );
    return res.rows.map((r) => ({
      name: String(r[0]),
      dataType: String(r[1]),
      nullable: String(r[2]).toUpperCase() === 'YES',
      isPrimaryKey: false,
      defaultValue: r[3] !== null && r[3] !== undefined ? String(r[3]) : null,
    }));
  }

  async getDatabaseSchemaBundle(database: string): Promise<DatabaseSchemaBundle> {
    const schemas = await this.listSchemas(database);
    const objects: DatabaseSchemaBundle['objects'] = [];
    for (const schema of schemas) {
      const objs = await this.listObjects(database, schema);
      for (const obj of objs) {
        const columns = obj.kind === 'table' || obj.kind === 'view' ? await this.listColumns(database, schema, obj.name) : [];
        objects.push({ schema, name: obj.name, kind: obj.kind, columns });
      }
    }
    return { database, defaultSchema: 'main', objects };
  }

  async getObjectDefinition(
    database: string,
    schema: string,
    name: string,
    kind: SchemaObjectSummary['kind'],
  ): Promise<string> {
    if (kind === 'view') {
      const dbEsc = database.replace(/'/g, "''");
      const schEsc = schema.replace(/'/g, "''");
      const nameEsc = name.replace(/'/g, "''");
      const res = await this.runQuery(
        `SELECT sql FROM duckdb_views() WHERE database_name = '${dbEsc}' AND schema_name = '${schEsc}' AND view_name = '${nameEsc}'`,
      );
      if (res.rows[0]?.[0]) return String(res.rows[0][0]);
    }
    const cols = await this.listColumns(database, schema, name);
    const qName = `${quoteIdentifier('duckdb', schema)}.${quoteIdentifier('duckdb', name)}`;
    const colDefs = cols.map((c) => `  ${quoteIdentifier('duckdb', c.name)} ${c.dataType}${c.nullable ? '' : ' NOT NULL'}`);
    return `CREATE TABLE ${qName} (\n${colDefs.join(',\n')}\n);`;
  }

  async peekRowByColumn(
    _database: string,
    schema: string,
    table: string,
    column: string,
    value: CellValue,
  ): Promise<BatchResultSet> {
    const qTable = `${quoteIdentifier('duckdb', schema)}.${quoteIdentifier('duckdb', table)}`;
    const qCol = quoteIdentifier('duckdb', column);
    const valLit =
      value === null || value === undefined
        ? 'NULL'
        : typeof value === 'number' || typeof value === 'boolean'
          ? String(value)
          : `'${String(value).replace(/'/g, "''")}'`;
    const start = performance.now();
    const res = await this.runQuery(`SELECT * FROM ${qTable} WHERE ${qCol} = ${valLit} LIMIT 1`);
    return {
      index: 0,
      columns: res.columns.map((name, i) => ({ name, dataType: res.columnTypes[i] ?? 'unknown' })),
      rows: res.rows,
      truncated: false,
      elapsedMs: Math.round(performance.now() - start),
    };
  }

  async createTabSession(): Promise<TabSession> {
    // One connection per tab: transactions and temp tables live on the connection
    const conn = await (await this.getInstance()).connect();
    let inTx = false;
    return {
      executeBatch: async (sql, options) => {
        const resultSets: BatchResultSet[] = [];
        const messages: QueryMessage[] = [];
        let affectedRows = 0;

        for (const stmt of splitSqlBatches(sql, 'duckdb', options.startLine)) {
          const start = performance.now();
          const endsTx = /^\s*(?:COMMIT|END|ROLLBACK|ABORT)\b/i.test(stmt.text);
          try {
            const res = await runOn(conn, stmt.text, options.binaryMode);
            if (/^\s*(?:BEGIN|START\s+TRANSACTION)\b/i.test(stmt.text)) inTx = true;
            else if (endsTx) inTx = false;

            const elapsedMs = Math.round(performance.now() - start);
            affectedRows += res.rowsChanged;
            if (res.columns.length > 0) {
              const limit = options.rowLimit ?? res.rows.length;
              resultSets.push({
                index: resultSets.length,
                columns: res.columns.map((name, i) => ({ name, dataType: res.columnTypes[i] ?? 'unknown' })),
                rows: res.rows.slice(0, limit),
                truncated: res.rows.length > limit,
                elapsedMs,
              });
            }
            messages.push({
              level: 'info',
              text: `${res.rows.length} row(s) returned in ${elapsedMs} ms`,
              timestamp: new Date().toISOString(),
            });
          } catch (err) {
            // A failed COMMIT has already rolled the transaction back
            if (endsTx) inTx = false;
            messages.push({
              level: 'error',
              text: err instanceof Error ? err.message : String(err),
              line: stmt.startLine,
              timestamp: new Date().toISOString(),
            });
            break;
          }
        }

        return { resultSets, messages, affectedRows, hasOpenTransaction: inTx };
      },
      cancelCurrent: async () => conn.interrupt(),
      hasOpenTransaction: () => inTx,
      rollbackAndClose: async () => {
        try {
          if (inTx) await conn.run('ROLLBACK');
        } catch {
          // Closing the connection discards the transaction anyway
        } finally {
          inTx = false;
          conn.closeSync();
        }
      },
    };
  }

  async closePool(): Promise<void> {
    if (this.instancePromise) {
      const instance = await this.instancePromise;
      instance.closeSync();
      this.instancePromise = null;
    }
  }
}
