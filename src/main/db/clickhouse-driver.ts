import { randomUUID } from 'node:crypto';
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

interface ClickHouseRequest {
  query: string;
  query_id?: string;
  abort_signal?: AbortSignal;
  clickhouse_settings?: Record<string, string | number>;
}

interface ClickHouseClientLike {
  query(args: ClickHouseRequest & { format?: string }): Promise<{
    json<T = unknown>(): Promise<T>;
  }>;
  command(args: ClickHouseRequest): Promise<unknown>;
  close(): Promise<void>;
}

interface ClickHouseJsonCompact {
  meta?: Array<{ name: string; type: string }>;
  data?: unknown[][];
}

/** Splits a generated ALTER TABLE ... UPDATE/DELETE into its table and WHERE condition. */
export function parseClickHouseRowMutation(
  sql: string
): { table: string; where: string } | null {
  const ident = '"(?:[^"]|"")+"';
  const head = new RegExp(`^ALTER TABLE (${ident}(?:\\.${ident})?) (?:UPDATE|DELETE) `).exec(sql);
  if (!head) return null;
  // Skips quoted text, so a value containing the word WHERE is not mistaken for the clause
  const tokens = /'(?:[^'\\]|\\.|'')*'|"(?:[^"]|"")*"|\bWHERE /g;
  tokens.lastIndex = head[0].length;
  for (let m = tokens.exec(sql); m; m = tokens.exec(sql)) {
    if (m[0] === 'WHERE ') {
      return { table: head[1], where: sql.slice(tokens.lastIndex).replace(/;\s*$/, '') };
    }
  }
  return null;
}

export class ClickHouseDriver implements DatabaseDriver {
  public readonly dialect = 'clickhouse' as const;
  /** The database is fixed per client, so each one needs its own. */
  private readonly clients = new Map<string, ClickHouseClientLike>();

  constructor(
    private readonly profile: ConnectionProfile,
    private readonly password?: string
  ) {}

  private getClient(databaseOverride?: string): ClickHouseClientLike {
    const database = databaseOverride || this.profile.database || 'default';
    let client = this.clients.get(database);
    if (!client) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { createClient } = require('@clickhouse/client') as {
        createClient(cfg: Record<string, unknown>): ClickHouseClientLike;
      };
      const protocol = this.profile.ssl ? 'https' : 'http';
      const host = this.profile.host || '127.0.0.1';
      const port = this.profile.port || 8123;
      client = createClient({
        url: `${protocol}://${host}:${port}`,
        username: this.profile.username || 'default',
        password: this.password || '',
        database,
      });
      this.clients.set(database, client);
    }
    return client;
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
    const client = this.getClient(args.database);
    // Primary keys are not unique in ClickHouse and nothing can be rolled back, so check that
    // every edit hits exactly one row before changing anything.
    for (const stmt of args.statements) {
      const target = parseClickHouseRowMutation(stmt);
      if (!target) continue;
      const res = await client.query({
        query: `SELECT count() FROM ${target.table} WHERE ${target.where}`,
        format: 'JSONCompact',
      });
      const json = (await res.json()) as ClickHouseJsonCompact;
      const matches = Number(json.data?.[0]?.[0] ?? 0);
      if (matches === 1) continue;
      throw new Error(
        matches === 0
          ? 'Nothing was saved: a row you edited no longer exists. Reload the table and try again.'
          : `Nothing was saved: this edit would change ${matches} rows, because primary keys are not unique in ClickHouse. Use an ALTER TABLE ... UPDATE statement with a more specific filter instead.`
      );
    }

    let done = 0;
    for (const stmt of args.statements) {
      try {
        await client.command({
          query: stmt.replace(/;\s*$/, ''),
          // Wait for the change, otherwise reloading the grid still shows the old values
          clickhouse_settings: { mutations_sync: '1' },
        });
      } catch (err) {
        if (done === 0) throw err;
        const reason = err instanceof Error ? err.message : String(err);
        throw new Error(
          `${done} of ${args.statements.length} changes were saved before this error: ${reason}`
        );
      }
      done++;
    }
    return { affectedRows: done };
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
    let running: { id: string; abort: AbortController } | null = null;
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
          const current = { id: randomUUID(), abort: new AbortController() };
          const request = {
            query: clean,
            query_id: current.id,
            abort_signal: current.abort.signal,
          };
          running = current;
          try {
            if (/^\s*(?:SELECT|SHOW|DESCRIBE|EXPLAIN|WITH)\b/i.test(clean)) {
              const res = await client.query({ ...request, format: 'JSONCompact' });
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
              await client.command(request);
            }
          } catch (err) {
            messages.push({
              level: 'error',
              text: err instanceof Error ? err.message : String(err),
              line: b.startLine,
              timestamp: new Date().toISOString(),
            });
            if (current.abort.signal.aborted) break;
          } finally {
            running = null;
          }
        }
        return { resultSets, messages, affectedRows: 0, hasOpenTransaction: false, activeDatabase: dbName };
      },
      async cancelCurrent(): Promise<void> {
        const target = running;
        if (!target) return;
        target.abort.abort();
        // Dropping the request alone can leave the query running on the server
        await client
          .command({ query: `KILL QUERY WHERE query_id = '${target.id}' ASYNC` })
          .catch(() => undefined);
      },
      hasOpenTransaction: () => false,
      async rollbackAndClose(): Promise<void> {},
    };
  }

  async closePool(): Promise<void> {
    const open = [...this.clients.values()];
    this.clients.clear();
    await Promise.all(open.map((client) => client.close().catch(() => undefined)));
  }
}
