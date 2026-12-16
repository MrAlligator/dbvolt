import { DuckDBInstance } from '@duckdb/node-api';
import { quoteIdentifier } from '../sql/ddl-scripter';
import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  ConnectionProfile,
  DatabaseSchemaBundle,
  SchemaObjectSummary,
} from '../../shared/types';
import { serializeCellValue, type DatabaseDriver, type TabSession } from './driver';

export class DuckDbDriver implements DatabaseDriver {
  readonly dialect = 'duckdb' as const;
  private instancePromise: Promise<DuckDBInstance> | null = null;

  constructor(private readonly profile: ConnectionProfile) {}

  private async getInstance(): Promise<DuckDBInstance> {
    if (!this.instancePromise) {
      const dbPath = this.profile.sqlitePath?.trim() || this.profile.database?.trim() || ':memory:';
      this.instancePromise = DuckDBInstance.create(dbPath);
    }
    return this.instancePromise;
  }

  private async runQuery(sql: string): Promise<{ columns: string[]; columnTypes: string[]; rows: CellValue[][] }> {
    const instance = await this.getInstance();
    const conn = await instance.connect();
    try {
      const reader = await conn.runAndReadAll(sql);
      const columns = reader.columnNames();
      const columnTypes = reader.columnTypes().map((t) => String(t));
      const rawRows = reader.getRows();
      const rows: CellValue[][] = rawRows.map((rowArr) => rowArr.map((cell) => serializeCellValue(cell)));
      return { columns, columnTypes, rows };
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
    let inTx = false;
    return {
      executeBatch: async (sql, options) => {
        const start = performance.now();
        const res = await this.runQuery(sql);
        const limit = typeof options.rowLimit === 'number' ? options.rowLimit : res.rows.length;
        const truncated = res.rows.length > limit;
        const slicedRows = truncated ? res.rows.slice(0, limit) : res.rows;
        const elapsed = Math.round(performance.now() - start);
        const resultSet: BatchResultSet = {
          index: 0,
          columns: res.columns.map((name, i) => ({ name, dataType: res.columnTypes[i] ?? 'unknown' })),
          rows: slicedRows,
          truncated,
          elapsedMs: elapsed,
        };
        return {
          resultSets: res.columns.length > 0 ? [resultSet] : [],
          messages: [{ level: 'info', text: `${res.rows.length} row(s) returned in ${elapsed} ms`, timestamp: new Date().toISOString() }],
          affectedRows: res.rows.length,
          hasOpenTransaction: inTx,
        };
      },
      cancelCurrent: async () => {},
      hasOpenTransaction: () => inTx,
      rollbackAndClose: async () => {
        if (inTx) {
          try {
            await this.runQuery('ROLLBACK');
          } catch {
            // ignore
          }
          inTx = false;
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
