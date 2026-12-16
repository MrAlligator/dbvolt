import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  ConnectionProfile,
  DatabaseSchemaBundle,
  QueryMessage,
  RowLimitOption,
  SchemaObjectSummary,
} from '../../shared/types';
import { splitSqlBatches } from '../sql/batch-lexer';
import { buildTableScript, qualifyTableName, quoteIdentifier } from '../sql/ddl-scripter';
import {
  serializeCellValue,
  type BatchExecutionOutput,
  type DatabaseDriver,
  type TabSession,
} from './driver';

interface ClickHouseClientLike {
  query(args: { query: string; format?: string }): Promise<{
    json<T = unknown>(): Promise<T>;
  }>;
  command(args: { query: string }): Promise<unknown>;
  close(): Promise<void>;
}

interface ClickHouseJsonCompact {
  meta?: Array<{ name: string; type: string }>;
  data?: unknown[][];
}

export class ClickHouseDriver implements DatabaseDriver {
  public readonly dialect = 'clickhouse' as const;
  private client: ClickHouseClientLike | null = null;

  constructor(
    private readonly profile: ConnectionProfile,
    private readonly password?: string
  ) {}

  private getClient(databaseOverride?: string): ClickHouseClientLike {
    if (!this.client) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { createClient } = require('@clickhouse/client') as {
        createClient(cfg: Record<string, unknown>): ClickHouseClientLike;
      };
      const protocol = this.profile.ssl ? 'https' : 'http';
      const host = this.profile.host || '127.0.0.1';
      const port = this.profile.port || 8123;
      this.client = createClient({
        url: `${protocol}://${host}:${port}`,
        username: this.profile.username || 'default',
        password: this.password || '',
        database: databaseOverride || this.profile.database || 'default',
      });
    }
    return this.client;
  }

  async testConnection(): Promise<{ ok: true; serverVersion: string }> {
    const res = await this.getClient().query({ query: 'SELECT version()', format: 'JSONCompact' });
    const json = (await res.json()) as ClickHouseJsonCompact;
    const ver = json.data?.[0]?.[0];
    return { ok: true, serverVersion: ver ? `ClickHouse ${String(ver)}` : 'ClickHouse' };
  }

  async listDatabases(): Promise<string[]> {
    const res = await this.getClient().query({ query: 'SHOW DATABASES', format: 'JSONCompact' });
    const json = (await res.json()) as ClickHouseJsonCompact;
    return (json.data ?? []).map((r) => String(r[0]));
  }

  async listSchemas(database: string): Promise<string[]> {
    return [database || this.profile.database || 'default'];
  }

  async listObjects(database: string): Promise<SchemaObjectSummary[]> {
    const db = (database || this.profile.database || 'default').replace(/'/g, "''");
    const res = await this.getClient().query({
      query: `SELECT name, engine FROM system.tables WHERE database = '${db}' ORDER BY name ASC`,
      format: 'JSONCompact',
    });
    const json = (await res.json()) as ClickHouseJsonCompact;
    return (json.data ?? []).map((r) => ({
      schema: database || 'default',
      name: String(r[0]),
      kind: String(r[1]).toLowerCase().includes('view') ? ('view' as const) : ('table' as const),
    }));
  }

  async listColumns(database: string, _schema: string, table: string): Promise<ColumnMeta[]> {
    const db = (database || this.profile.database || 'default').replace(/'/g, "''");
    const tbl = table.replace(/'/g, "''");
    const res = await this.getClient().query({
      query: `SELECT name, type, is_in_primary_key FROM system.columns WHERE database = '${db}' AND table = '${tbl}' ORDER BY position ASC`,
      format: 'JSONCompact',
    });
    const json = (await res.json()) as ClickHouseJsonCompact;
    return (json.data ?? []).map((r) => ({
      name: String(r[0]),
      dataType: String(r[1]),
      isPrimaryKey: Number(r[2] ?? 0) === 1,
    }));
  }

  async getDatabaseSchemaBundle(database: string): Promise<DatabaseSchemaBundle> {
    const db = database || this.profile.database || 'default';
    const objs = await this.listObjects(db);
    return { database: db, defaultSchema: db, objects: objs.map((o) => ({ ...o, columns: [] })) };
  }

  async getObjectDefinition(
    database: string,
    schema: string,
    name: string
  ): Promise<string> {
    const cols = await this.listColumns(database, schema, name);
    return buildTableScript('clickhouse', schema, name, cols, 'CREATE');
  }

  async fetchObjectData(args: {
    database: string;
    schema: string;
    table: string;
    page: number;
    pageSize: number;
  }): Promise<BatchResultSet> {
    const qualified = qualifyTableName('clickhouse', args.database || args.schema, args.table);
    const offset = Math.max(0, (args.page - 1) * args.pageSize);
    const started = performance.now();
    const res = await this.getClient(args.database).query({
      query: `SELECT * FROM ${qualified} LIMIT ${args.pageSize + 1} OFFSET ${offset}`,
      format: 'JSONCompact',
    });
    const json = (await res.json()) as ClickHouseJsonCompact;
    const rows = json.data ?? [];
    const truncated = rows.length > args.pageSize;
    return {
      index: 0,
      columns: (json.meta ?? []).map((m) => ({ name: m.name, dataType: m.type })),
      rows: rows.slice(0, args.pageSize).map((r) => r.map((c) => serializeCellValue(c))),
      truncated,
      elapsedMs: Math.round(performance.now() - started),
      sourceTable: { schema: args.schema, table: args.table },
    };
  }

  async countObjectRows(args: { database: string; schema: string; table: string }): Promise<number> {
    const qualified = qualifyTableName('clickhouse', args.database || args.schema, args.table);
    const res = await this.getClient(args.database).query({
      query: `SELECT count() FROM ${qualified}`,
      format: 'JSONCompact',
    });
    const json = (await res.json()) as ClickHouseJsonCompact;
    return Number(json.data?.[0]?.[0] ?? 0);
  }

  async applyTableMutations(args: { database: string; statements: string[] }): Promise<{ affectedRows: number }> {
    for (const stmt of args.statements) {
      await this.getClient(args.database).command({ query: stmt });
    }
    return { affectedRows: args.statements.length };
  }

  async peekRowByColumn(
    database: string,
    schema: string,
    table: string,
    column: string,
    value: CellValue
  ): Promise<BatchResultSet> {
    const qualified = qualifyTableName('clickhouse', database || schema, table);
    const colQ = quoteIdentifier('clickhouse', column);
    const valLit = typeof value === 'number' ? String(value) : `'${String(value).replace(/'/g, "''")}'`;
    const started = performance.now();
    const res = await this.getClient(database).query({
      query: `SELECT * FROM ${qualified} WHERE ${colQ} = ${valLit} LIMIT 1`,
      format: 'JSONCompact',
    });
    const json = (await res.json()) as ClickHouseJsonCompact;
    return {
      index: 0,
      columns: (json.meta ?? []).map((m) => ({ name: m.name, dataType: m.type })),
      rows: (json.data ?? []).map((r) => r.map((c) => serializeCellValue(c))),
      truncated: false,
      elapsedMs: Math.round(performance.now() - started),
      sourceTable: { schema, table },
    };
  }

  async createTabSession(database?: string): Promise<TabSession> {
    const dbName = database || this.profile.database || 'default';
    const client = this.getClient(dbName);
    return {
      async executeBatch(
        sql: string,
        options: { rowLimit: RowLimitOption; startLine: number }
      ): Promise<BatchExecutionOutput> {
        const batches = splitSqlBatches(sql, 'clickhouse', options.startLine);
        const resultSets: BatchResultSet[] = [];
        const messages: QueryMessage[] = [];
        const cap = options.rowLimit;

        for (const b of batches) {
          const clean = b.text.replace(/;+\s*$/, '').trim();
          if (!clean) continue;
          const started = performance.now();
          try {
            if (/^\s*(?:SELECT|SHOW|DESCRIBE|EXPLAIN|WITH)\b/i.test(clean)) {
              const res = await client.query({ query: clean, format: 'JSONCompact' });
              const json = (await res.json()) as ClickHouseJsonCompact;
              const rows = json.data ?? [];
              const truncated = cap !== null && rows.length > cap;
              const sliced = cap !== null ? rows.slice(0, cap) : rows;
              resultSets.push({
                index: resultSets.length,
                columns: (json.meta ?? []).map((m) => ({ name: m.name, dataType: m.type })),
                rows: sliced.map((r) => r.map((c) => serializeCellValue(c))),
                truncated,
                elapsedMs: Math.round(performance.now() - started),
              });
            } else {
              await client.command({ query: clean });
            }
          } catch (err) {
            messages.push({
              level: 'error',
              text: err instanceof Error ? err.message : String(err),
              line: b.startLine,
              timestamp: new Date().toISOString(),
            });
          }
        }
        return { resultSets, messages, affectedRows: 0, hasOpenTransaction: false, activeDatabase: dbName };
      },
      async cancelCurrent(): Promise<void> {},
      hasOpenTransaction: () => false,
      async rollbackAndClose(): Promise<void> {},
    };
  }

  async closePool(): Promise<void> {
    if (this.client) {
      await this.client.close().catch(() => undefined);
      this.client = null;
    }
  }
}
