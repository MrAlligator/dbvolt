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
import {
  serializeCellValue,
  type BatchExecutionOutput,
  type DatabaseDriver,
  type ObjectFilterArgs,
  type ObjectPageArgs,
  type TabSession,
} from './driver';

interface MongoCursorLike {
  sort(spec: Record<string, 1 | -1>): MongoCursorLike;
  skip(n: number): MongoCursorLike;
  limit(n: number): MongoCursorLike;
  toArray(): Promise<Array<Record<string, unknown>>>;
}

interface MongoClientLike {
  connect(): Promise<void>;
  db(name?: string): {
    command(
      cmd: Record<string, unknown>,
      options?: { signal?: AbortSignal }
    ): Promise<Record<string, unknown>>;
    listCollections(): { toArray(): Promise<Array<{ name: string }>> };
    collection(name: string): {
      find(filter?: Record<string, unknown>, options?: { signal?: AbortSignal }): MongoCursorLike;
      countDocuments(filter?: Record<string, unknown>): Promise<number>;
    };
  };
  close(): Promise<void>;
}

/** Reads a JSON filter; {"_id": {"$oid": "..."}} and the other extended JSON types work too. */
function parseMongoFilter(text: string | undefined): Record<string, unknown> {
  const trimmed = text?.trim();
  if (!trimmed) return {};
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { BSON } = require('mongodb') as {
    BSON: { EJSON: { parse(text: string): Record<string, unknown> } };
  };
  try {
    return BSON.EJSON.parse(trimmed);
  } catch {
    throw new Error('MongoDB filters use JSON, for example {"status": "paid"}.');
  }
}

/** Accepts {"field": -1} as well as the grid's own form: "field" DESC, other ASC. */
function parseMongoSort(text: string | undefined): Record<string, 1 | -1> | null {
  const trimmed = text?.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) return parseMongoFilter(trimmed) as Record<string, 1 | -1>;
  const spec: Record<string, 1 | -1> = {};
  for (const part of trimmed.split(',')) {
    const m = /^\s*(?:"([^"]+)"|([^\s"]+))(?:\s+(ASC|DESC))?\s*$/i.exec(part);
    if (!m) throw new Error('MongoDB sorting uses a field name with ASC or DESC, or JSON like {"date": -1}.');
    spec[m[1] ?? m[2]] = m[3]?.toUpperCase() === 'DESC' ? -1 : 1;
  }
  return spec;
}

function serializeMongoValue(raw: unknown): CellValue {
  if ((raw as { _bsontype?: string } | null)?._bsontype === 'ObjectId') return String(raw);
  return serializeCellValue(raw);
}

function docsToResultSet(
  docs: Array<Record<string, unknown>>,
  truncated: boolean,
  elapsedMs: number,
  sourceTable?: { schema: string; table: string }
): BatchResultSet {
  const keySet = new Set<string>();
  for (const doc of docs) {
    for (const k of Object.keys(doc)) {
      keySet.add(k);
    }
  }
  const cols = [...keySet];
  return {
    index: 0,
    columns: cols.map((name) => ({ name, dataType: 'json' })),
    rows: docs.map((doc) => cols.map((k) => serializeMongoValue(doc[k] ?? null))),
    truncated,
    elapsedMs,
    sourceTable,
  };
}

export class MongoDbDriver implements DatabaseDriver {
  public readonly dialect = 'mongodb' as const;
  private client: MongoClientLike | null = null;

  constructor(
    private readonly profile: ConnectionProfile,
    private readonly password?: string
  ) {}

  private buildUri(): string {
    const host = this.profile.host || '127.0.0.1';
    if (host.startsWith('mongodb://') || host.startsWith('mongodb+srv://')) {
      return host;
    }
    const port = this.profile.port || 27017;
    const auth =
      this.profile.username
        ? `${encodeURIComponent(this.profile.username)}:${encodeURIComponent(this.password ?? '')}@`
        : '';
    const db = this.profile.database || 'admin';
    return `mongodb://${auth}${host}:${port}/${db}`;
  }

  private buildClientOptions(): Record<string, unknown> {
    if (!this.profile.ssl) return {};
    return {
      tls: true,
      // Only an explicit opt-out skips the certificate check
      rejectUnauthorized: this.profile.sslRejectUnauthorized !== false,
      ...(this.profile.sslCaCert ? { ca: this.profile.sslCaCert } : {}),
    };
  }

  private async getClient(): Promise<MongoClientLike> {
    if (!this.client) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { MongoClient } = require('mongodb') as {
        MongoClient: new (uri: string, options?: Record<string, unknown>) => MongoClientLike;
      };
      const c = new MongoClient(this.buildUri(), this.buildClientOptions());
      await c.connect();
      this.client = c;
    }
    return this.client;
  }

  async testConnection(): Promise<{ ok: true; serverVersion: string }> {
    const c = await this.getClient();
    const info = await c.db('admin').command({ buildInfo: 1 });
    return { ok: true, serverVersion: info.version ? `MongoDB ${String(info.version)}` : 'MongoDB' };
  }

  async listDatabases(): Promise<string[]> {
    const c = await this.getClient();
    const res = await c.db('admin').command({ listDatabases: 1, nameOnly: true });
    const dbs = (res.databases as Array<{ name: string }> | undefined) ?? [];
    return dbs.map((d) => d.name);
  }

  async listSchemas(): Promise<string[]> {
    return ['default'];
  }

  async listObjects(database: string): Promise<SchemaObjectSummary[]> {
    const c = await this.getClient();
    const list = await c.db(database || this.profile.database || 'test').listCollections().toArray();
    return list.map((item) => ({ schema: 'default', name: item.name, kind: 'table' as const }));
  }

  async listColumns(database: string, _schema: string, table: string): Promise<ColumnMeta[]> {
    const c = await this.getClient();
    const docs = await c
      .db(database || this.profile.database || 'test')
      .collection(table)
      .find({})
      .limit(5)
      .toArray();
    const keys = new Set<string>();
    for (const d of docs) {
      for (const k of Object.keys(d)) keys.add(k);
    }
    return [...keys].map((name) => ({
      name,
      dataType: name === '_id' ? 'objectid' : 'json',
      isPrimaryKey: name === '_id',
    }));
  }

  async getDatabaseSchemaBundle(database: string): Promise<DatabaseSchemaBundle> {
    const dbName = database || this.profile.database || 'test';
    const objs = await this.listObjects(dbName);
    return {
      database: dbName,
      defaultSchema: 'default',
      objects: objs.map((o) => ({ ...o, columns: [] })),
    };
  }

  async getObjectDefinition(): Promise<string> {
    return '// MongoDB collection';
  }

  async fetchObjectData(args: ObjectPageArgs): Promise<BatchResultSet> {
    const filter = parseMongoFilter(args.whereClause);
    const sort = parseMongoSort(args.orderByClause);
    const c = await this.getClient();
    const started = performance.now();
    const offset = Math.max(0, (args.page - 1) * args.pageSize);
    const cursor = c
      .db(args.database || this.profile.database || 'test')
      .collection(args.table)
      .find(filter);
    const docs = await (sort ? cursor.sort(sort) : cursor)
      .skip(offset)
      .limit(args.pageSize + 1)
      .toArray();
    const elapsedMs = Math.round(performance.now() - started);
    const truncated = docs.length > args.pageSize;
    return docsToResultSet(docs.slice(0, args.pageSize), truncated, elapsedMs, {
      schema: args.schema,
      table: args.table,
    });
  }

  async countObjectRows(args: ObjectFilterArgs): Promise<number> {
    const filter = parseMongoFilter(args.whereClause);
    const c = await this.getClient();
    return c
      .db(args.database || this.profile.database || 'test')
      .collection(args.table)
      .countDocuments(filter);
  }

  async applyTableMutations(): Promise<{ affectedRows: number }> {
    throw new Error('Inline table mutations are not supported for MongoDB yet.');
  }

  async peekRowByColumn(
    database: string,
    schema: string,
    table: string,
    column: string,
    value: CellValue
  ): Promise<BatchResultSet> {
    const c = await this.getClient();
    const started = performance.now();
    const docs = await c
      .db(database || this.profile.database || 'test')
      .collection(table)
      .find({ [column]: value })
      .limit(1)
      .toArray();
    return docsToResultSet(docs, false, Math.round(performance.now() - started), { schema, table });
  }

  async createTabSession(database?: string): Promise<TabSession> {
    const c = await this.getClient();
    const dbName = database || this.profile.database || 'test';
    let running: AbortController | null = null;
    return {
      async executeBatch(
        sql: string,
        options: { rowLimit: RowLimitOption }
      ): Promise<BatchExecutionOutput> {
        const started = performance.now();
        const trimmed = sql.trim().replace(/;+\s*$/, '');
        const cap = options.rowLimit ?? 100;
        const resultSets: BatchResultSet[] = [];
        const messages: QueryMessage[] = [];
        const abort = new AbortController();
        const { signal } = abort;
        running = abort;

        try {
          const findMatch = /^db\.([A-Za-z0-9_.-]+)\.find\(([\s\S]*)\)$/i.exec(trimmed);
          if (findMatch) {
            const collName = findMatch[1];
            const filter = parseMongoFilter(findMatch[2]);
            const docs = await c.db(dbName).collection(collName).find(filter, { signal }).limit(cap + 1).toArray();
            const truncated = docs.length > cap;
            resultSets.push(
              docsToResultSet(docs.slice(0, cap), truncated, Math.round(performance.now() - started))
            );
          } else if (/^show\s+collections$/i.test(trimmed)) {
            const list = await c.db(dbName).listCollections().toArray();
            resultSets.push(
              docsToResultSet(
                list.map((x) => ({ collection: x.name })),
                false,
                Math.round(performance.now() - started)
              )
            );
          } else {
            const cmd = JSON.parse(trimmed) as Record<string, unknown>;
            const out = await c.db(dbName).command(cmd, { signal });
            resultSets.push(docsToResultSet([out], false, Math.round(performance.now() - started)));
          }
        } catch (err) {
          messages.push({
            level: 'error',
            text: err instanceof Error ? err.message : String(err),
            timestamp: new Date().toISOString(),
          });
        } finally {
          running = null;
        }

        return {
          resultSets,
          messages,
          affectedRows: 0,
          hasOpenTransaction: false,
          activeDatabase: dbName,
        };
      },
      async cancelCurrent(): Promise<void> {
        running?.abort(new Error('Query cancelled.'));
      },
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
