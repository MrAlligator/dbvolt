import odbc from 'odbc';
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

interface OdbcTableRow {
  TABLE_NAME: string;
  TABLE_SCHEM?: string;
  TABLE_TYPE?: string;
}

interface OdbcColumnRow {
  COLUMN_NAME: string;
  TYPE_NAME?: string;
  NULLABLE?: number;
  COLUMN_DEF?: string | null;
}

export class OdbcDriver implements DatabaseDriver {
  readonly dialect = 'odbc' as const;
  private poolPromise: Promise<odbc.Pool> | null = null;

  constructor(
    private readonly profile: ConnectionProfile,
    private readonly password?: string,
  ) {}

  private buildConnectionString(): string {
    const parts: string[] = [];
    if (this.profile.host?.trim()) {
      parts.push(`DSN=${this.profile.host.trim()}`);
    }
    if (this.profile.database?.trim()) {
      parts.push(`DATABASE=${this.profile.database.trim()}`);
    }
    if (this.profile.username?.trim()) {
      parts.push(`UID=${this.profile.username.trim()}`);
    }
    if (this.password) {
      parts.push(`PWD=${this.password}`);
    }
    return parts.join(';');
  }

  private async getPool(): Promise<odbc.Pool> {
    if (!this.poolPromise) {
      const connStr = this.buildConnectionString();
      if (!connStr) {
        throw new Error('ODBC DSN or connection parameters are required.');
      }
      this.poolPromise = odbc.pool(connStr);
    }
    return this.poolPromise;
  }

  async testConnection(): Promise<{ ok: true; serverVersion: string }> {
    const pool = await this.getPool();
    const conn = await pool.connect();
    try {
      await conn.query('SELECT 1');
      return { ok: true, serverVersion: 'ODBC' };
    } finally {
      await conn.close();
    }
  }

  async listDatabases(): Promise<string[]> {
    const db = this.profile.database?.trim() || 'default';
    return [db];
  }

  async listSchemas(_database: string): Promise<string[]> {
    return ['default'];
  }

  async listObjects(database: string, schema: string): Promise<SchemaObjectSummary[]> {
    const pool = await this.getPool();
    const conn = await pool.connect();
    try {
      const tables = (await conn.tables(
        database === 'default' ? null : database,
        schema === 'default' ? null : schema,
        null,
        'TABLE,VIEW',
      )) as unknown as OdbcTableRow[];
      return tables.map((t) => ({
        name: t.TABLE_NAME,
        schema: t.TABLE_SCHEM || schema,
        kind: String(t.TABLE_TYPE ?? '').toUpperCase().includes('VIEW') ? 'view' : 'table',
      }));
    } catch {
      return [];
    } finally {
      await conn.close();
    }
  }

  async listColumns(database: string, schema: string, table: string): Promise<ColumnMeta[]> {
    const pool = await this.getPool();
    const conn = await pool.connect();
    try {
      const cols = (await conn.columns(
        database === 'default' ? null : database,
        schema === 'default' ? null : schema,
        table,
        null,
      )) as unknown as OdbcColumnRow[];
      return cols.map((c) => ({
        name: c.COLUMN_NAME,
        dataType: c.TYPE_NAME || 'varchar',
        nullable: c.NULLABLE !== 0,
        isPrimaryKey: false,
        defaultValue: c.COLUMN_DEF ?? null,
      }));
    } catch {
      return [];
    } finally {
      await conn.close();
    }
  }

  async getDatabaseSchemaBundle(database: string): Promise<DatabaseSchemaBundle> {
    const objs = await this.listObjects(database, 'default');
    const objects: DatabaseSchemaBundle['objects'] = [];
    for (const obj of objs) {
      const columns = obj.kind === 'table' || obj.kind === 'view' ? await this.listColumns(database, obj.schema, obj.name) : [];
      objects.push({ schema: obj.schema, name: obj.name, kind: obj.kind, columns });
    }
    return { database, defaultSchema: 'default', objects };
  }

  async getObjectDefinition(
    database: string,
    schema: string,
    name: string,
    _kind: SchemaObjectSummary['kind'],
  ): Promise<string> {
    const cols = await this.listColumns(database, schema, name);
    const qName = quoteIdentifier('odbc', name);
    const colDefs = cols.map((c) => `  ${quoteIdentifier('odbc', c.name)} ${c.dataType}${c.nullable ? '' : ' NOT NULL'}`);
    return `CREATE TABLE ${qName} (\n${colDefs.join(',\n')}\n);`;
  }

  async peekRowByColumn(
    _database: string,
    schema: string,
    table: string,
    column: string,
    value: CellValue,
  ): Promise<BatchResultSet> {
    const qTable =
      schema && schema !== 'default'
        ? `${quoteIdentifier('odbc', schema)}.${quoteIdentifier('odbc', table)}`
        : quoteIdentifier('odbc', table);
    const qCol = quoteIdentifier('odbc', column);
    const valLit =
      value === null || value === undefined
        ? 'NULL'
        : typeof value === 'number' || typeof value === 'boolean'
          ? String(value)
          : `'${String(value).replace(/'/g, "''")}'`;
    const pool = await this.getPool();
    const conn = await pool.connect();
    const start = performance.now();
    try {
      const res = await conn.query(`SELECT * FROM ${qTable} WHERE ${qCol} = ${valLit}`);
      const rowObjs = Array.isArray(res) ? (res as Record<string, unknown>[]) : [];
      const colNames = res.columns?.map((c) => c.name) ?? (rowObjs[0] ? Object.keys(rowObjs[0]) : []);
      const rows: CellValue[][] = rowObjs.slice(0, 1).map((r) => colNames.map((c) => serializeCellValue(r[c])));
      return {
        index: 0,
        columns: colNames.map((name) => ({ name, dataType: 'unknown' })),
        rows,
        truncated: false,
        elapsedMs: Math.round(performance.now() - start),
      };
    } finally {
      await conn.close();
    }
  }

  async createTabSession(): Promise<TabSession> {
    return {
      executeBatch: async (sql, options) => {
        const pool = await this.getPool();
        const conn = await pool.connect();
        const start = performance.now();
        try {
          const res = await conn.query(sql);
          const rowObjs = Array.isArray(res) ? (res as Record<string, unknown>[]) : [];
          const colNames = res.columns?.map((c) => c.name) ?? (rowObjs[0] ? Object.keys(rowObjs[0]) : []);
          const allRows: CellValue[][] = rowObjs.map((r) => colNames.map((c) => serializeCellValue(r[c])));
          const limit = typeof options.rowLimit === 'number' ? options.rowLimit : allRows.length;
          const truncated = allRows.length > limit;
          const slicedRows = truncated ? allRows.slice(0, limit) : allRows;
          const elapsed = Math.round(performance.now() - start);
          const resultSet: BatchResultSet = {
            index: 0,
            columns: colNames.map((name) => ({ name, dataType: 'unknown' })),
            rows: slicedRows,
            truncated,
            elapsedMs: elapsed,
          };
          return {
            resultSets: colNames.length > 0 ? [resultSet] : [],
            messages: [{ level: 'info', text: `${allRows.length} row(s) returned in ${elapsed} ms`, timestamp: new Date().toISOString() }],
            affectedRows: allRows.length,
            hasOpenTransaction: false,
          };
        } finally {
          await conn.close();
        }
      },
      cancelCurrent: async () => {},
      hasOpenTransaction: () => false,
      rollbackAndClose: async () => {},
    };
  }

  async closePool(): Promise<void> {
    if (this.poolPromise) {
      const pool = await this.poolPromise;
      await pool.close();
      this.poolPromise = null;
    }
  }
}
