import odbc from 'odbc';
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
      // A failed attempt must not be reused, nor block closing or deleting the connection
      this.poolPromise.catch(() => {
        this.poolPromise = null;
      });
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
    // One connection per tab: a pooled connection per query would lose transactions
    let conn: odbc.Connection | null = null;
    let inTx = false;

    const dropConnection = async (): Promise<void> => {
      const stale = conn;
      conn = null;
      inTx = false;
      await stale?.close().catch(() => undefined);
    };

    return {
      executeBatch: async (sql, options) => {
        const resultSets: BatchResultSet[] = [];
        const messages: QueryMessage[] = [];
        let affectedRows = 0;
        const start = performance.now();
        const elapsed = (): number => Math.round(performance.now() - start);
        const info = (text: string): void => {
          messages.push({ level: 'info', text, timestamp: new Date().toISOString() });
        };

        try {
          conn ??= await (await this.getPool()).connect();
          const command = sql.trim().replace(/;+\s*$/, '');

          // Transaction syntax differs per database, so use the ODBC API instead of the SQL text
          if (/^(?:BEGIN(?:\s+(?:TRAN|TRANSACTION|WORK))?|START\s+TRANSACTION)$/i.test(command)) {
            await conn.beginTransaction();
            inTx = true;
            info('Transaction started.');
          } else if (inTx && /^COMMIT(?:\s+(?:TRAN|TRANSACTION|WORK))?$/i.test(command)) {
            await conn.commit();
            inTx = false;
            info('Transaction committed.');
          } else if (inTx && /^ROLLBACK(?:\s+(?:TRAN|TRANSACTION|WORK))?$/i.test(command)) {
            await conn.rollback();
            inTx = false;
            info('Transaction rolled back.');
          } else {
            const res = await conn.query(sql);
            const rowObjs = Array.isArray(res) ? (res as Record<string, unknown>[]) : [];
            const colNames = res.columns?.map((c) => c.name) ?? (rowObjs[0] ? Object.keys(rowObjs[0]) : []);
            const rows: CellValue[][] = rowObjs.map((r) =>
              colNames.map((c) => serializeCellValue(r[c], options.binaryMode)),
            );
            const limit = options.rowLimit ?? rows.length;
            if (colNames.length > 0) {
              resultSets.push({
                index: 0,
                columns: colNames.map((name) => ({ name, dataType: 'unknown' })),
                rows: rows.slice(0, limit),
                truncated: rows.length > limit,
                elapsedMs: elapsed(),
              });
              info(`${rows.length} row(s) returned in ${elapsed()} ms`);
            } else {
              affectedRows = Math.max(0, res.count ?? 0);
              info(`${affectedRows} row(s) affected in ${elapsed()} ms`);
            }
          }
        } catch (err) {
          const states = (err as { odbcErrors?: Array<{ state?: string }> }).odbcErrors ?? [];
          messages.push({
            level: 'error',
            text: [
              err instanceof Error ? err.message : String(err),
              ...states.map((e) => (e as { message?: string }).message ?? ''),
            ]
              .filter(Boolean)
              .join('\n'),
            line: options.startLine,
            timestamp: new Date().toISOString(),
          });
          // SQLSTATE class 08 means the link is gone; reconnect on the next run
          if (states.some((e) => e.state?.startsWith('08'))) await dropConnection();
        }

        return { resultSets, messages, affectedRows, hasOpenTransaction: inTx };
      },
      cancelCurrent: async () => {
        // Missing from the package's type definitions
        await (conn as (odbc.Connection & { cancel(): Promise<void> }) | null)?.cancel();
      },
      hasOpenTransaction: () => inTx,
      rollbackAndClose: async () => {
        try {
          if (inTx) await conn?.rollback();
        } catch {
          // Closing the connection discards the transaction anyway
        } finally {
          await dropConnection();
        }
      },
    };
  }

  async closePool(): Promise<void> {
    if (this.poolPromise) {
      const pool = await this.poolPromise.catch(() => null);
      this.poolPromise = null;
      await pool?.close();
    }
  }
}
