import type { EventEmitter } from 'node:events';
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
import { isWriteSqlStatement } from '../../shared/sql-safety';
import { extractSqlStatementsWithRanges } from '../../shared/sql-statements';
import { buildTableScript, quoteIdentifier } from '../sql/ddl-scripter';
import {
  serializeCellValue,
  type BatchExecutionOptions,
  type BatchExecutionOutput,
  type DatabaseDriver,
  type TabSession,
} from './driver';

interface PgFieldLike {
  name: string;
  dataTypeID?: number;
}

interface PgResultLike {
  command?: string;
  fields?: PgFieldLike[];
  rows?: unknown[];
  rowCount?: number | null;
}

export interface PgClientLike extends EventEmitter {
  processID?: number;
  query(
    configOrText: string | { text: string; rowMode?: 'array'; values?: unknown[] },
    values?: unknown[]
  ): Promise<PgResultLike | PgResultLike[]>;
  release(destroy?: boolean): void;
}

export interface PgPoolLike {
  connect(): Promise<PgClientLike>;
  query(text: string, values?: unknown[]): Promise<PgResultLike>;
  end(): Promise<void>;
}

export interface PostgresDriverDeps {
  createPool?: (config: Record<string, unknown>) => PgPoolLike;
  createDedicatedClient?: (
    config: Record<string, unknown>
  ) => Promise<PgClientLike & { end?: () => Promise<void> }>;
  createQuery?: (config: { text: string; rowMode?: 'array' }) => EventEmitter;
}

function stripLeadingSqlComments(sql: string): string {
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

// date, timestamp, timestamptz and their array types. node-postgres turns these into JS Dates in
// the local time zone, which shifts plain dates; keep the text PostgreSQL sent instead.
const PG_DATE_TIME_OIDS = new Set([1082, 1114, 1184, 1115, 1182, 1185]);

export const pgTypeOverrides = {
  getTypeParser(oid: number, format?: string): (value: string) => unknown {
    if (PG_DATE_TIME_OIDS.has(oid) && format !== 'binary') {
      return (value) => value;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pg = require('pg') as {
      types: { getTypeParser(o: number, f?: string): (value: string) => unknown };
    };
    return pg.types.getTypeParser(oid, format);
  },
};

const PG_OID_LABELS: Record<number, string> = {
  16: 'bool',
  20: 'int8',
  21: 'int2',
  23: 'int4',
  25: 'text',
  114: 'json',
  700: 'float4',
  701: 'float8',
  1043: 'varchar',
  1082: 'date',
  1114: 'timestamp',
  1184: 'timestamptz',
  1700: 'numeric',
  2950: 'uuid',
  3802: 'jsonb',
};

export class PostgresDriver implements DatabaseDriver {
  public readonly dialect = 'postgres' as const;
  private readonly pools = new Map<string, PgPoolLike>();
  private readonly fkCache = new Map<string, Map<string, ForeignKeyRef>>();

  constructor(
    private readonly profile: ConnectionProfile,
    private readonly password?: string,
    private readonly deps: PostgresDriverDeps = {}
  ) {}

  private getPool(databaseOverride?: string): PgPoolLike {
    const dbName = databaseOverride || this.profile.database || 'postgres';
    const existing = this.pools.get(dbName);
    if (existing) return existing;

    const factory =
      this.deps.createPool ??
      ((cfg: Record<string, unknown>) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const pg = require('pg') as { Pool: new (c: Record<string, unknown>) => PgPoolLike };
        return new pg.Pool(cfg);
      });

    const pool = factory({
      host: this.profile.host || '127.0.0.1',
      port: this.profile.port || 5432,
      database: dbName,
      user: this.profile.username || 'postgres',
      password: this.password || undefined,
      ssl: this.profile.ssl
        ? {
            rejectUnauthorized:
              this.profile.sslRejectUnauthorized ?? Boolean(this.profile.sslCaCert),
            ...(this.profile.sslCaCert ? { ca: this.profile.sslCaCert } : {}),
          }
        : false,
      types: pgTypeOverrides,
      max: 2,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
    });
    (pool as unknown as Partial<EventEmitter>).on?.('error', () => undefined);
    this.pools.set(dbName, pool);
    return pool;
  }

  async testConnection(): Promise<{ ok: true; serverVersion: string }> {
    const pool = this.getPool();
    const res = await pool.query('SHOW server_version;');
    const first = (res.rows?.[0] as Record<string, unknown> | undefined)?.server_version;
    return { ok: true, serverVersion: first ? String(first) : 'PostgreSQL' };
  }

  async listDatabases(): Promise<string[]> {
    const res = await this.getPool().query(
      'SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname ASC;'
    );
    return ((res.rows ?? []) as Array<{ datname: string }>).map((r) => r.datname);
  }

  async listSchemas(database: string): Promise<string[]> {
    const res = await this.getPool(database).query(
      `SELECT schema_name
       FROM information_schema.schemata
       WHERE schema_name NOT IN ('pg_catalog', 'information_schema')
         AND schema_name NOT LIKE 'pg_toast%'
       ORDER BY CASE WHEN schema_name = 'public' THEN 0 ELSE 1 END, schema_name ASC;`
    );
    return ((res.rows ?? []) as Array<{ schema_name: string }>).map((r) => r.schema_name);
  }

  async listObjects(database: string, schema: string): Promise<SchemaObjectSummary[]> {
    const pool = this.getPool(database);
    const relRes = await pool.query(
      `SELECT c.relname AS name, c.relkind AS kind
       FROM pg_catalog.pg_class c
       INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm')
       ORDER BY c.relkind ASC, c.relname ASC;`,
      [schema]
    );
    const procRes = await pool.query(
      `SELECT p.proname AS name, p.prokind AS kind
       FROM pg_catalog.pg_proc p
       INNER JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = $1 AND p.prokind IN ('f', 'p')
       ORDER BY p.proname ASC;`,
      [schema]
    );

    const items: SchemaObjectSummary[] = [];
    for (const row of (relRes.rows ?? []) as Array<{ name: string; kind: string }>) {
      items.push({
        schema,
        name: row.name,
        kind: row.kind === 'v' || row.kind === 'm' ? 'view' : 'table',
      });
    }
    for (const row of (procRes.rows ?? []) as Array<{ name: string; kind: string }>) {
      items.push({
        schema,
        name: row.name,
        kind: row.kind === 'p' ? 'procedure' : 'function',
      });
    }
    return items;
  }

  async listColumns(database: string, schema: string, table: string): Promise<ColumnMeta[]> {
    const pool = this.getPool(database);
    const res = await pool.query(
      `SELECT
         a.attname AS col_name,
         pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type,
         NOT a.attnotnull AS is_nullable,
         EXISTS (
           SELECT 1 FROM pg_catalog.pg_index i
           WHERE i.indrelid = c.oid AND i.indisprimary AND a.attnum = ANY(i.indkey)
         ) AS is_pk,
         pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) AS col_default,
         a.attidentity AS att_identity,
         a.attgenerated AS att_generated,
         pg_catalog.col_description(c.oid, a.attnum) AS col_comment,
         fk.conname AS fk_name,
         fk.ref_schema,
         fk.ref_table,
         fk.ref_col
       FROM pg_catalog.pg_attribute a
       INNER JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
       INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = c.oid AND ad.adnum = a.attnum
       LEFT JOIN LATERAL (
         SELECT
           con.conname,
           rn.nspname AS ref_schema,
           rc.relname AS ref_table,
           ra.attname AS ref_col
         FROM pg_catalog.pg_constraint con
         INNER JOIN pg_catalog.pg_class rc ON rc.oid = con.confrelid
         INNER JOIN pg_catalog.pg_namespace rn ON rn.oid = rc.relnamespace
         INNER JOIN pg_catalog.pg_attribute ra
           ON ra.attrelid = con.confrelid
          AND ra.attnum = con.confkey[array_position(con.conkey, a.attnum)]
         WHERE con.conrelid = c.oid AND con.contype = 'f' AND a.attnum = ANY(con.conkey)
         LIMIT 1
       ) fk ON true
       WHERE n.nspname = $1 AND c.relname = $2 AND a.attnum > 0 AND NOT a.attisdropped
       ORDER BY a.attnum ASC;`,
      [schema, table]
    );

    const fkMap = new Map<string, ForeignKeyRef>();
    const cols = ((res.rows ?? []) as Array<Record<string, unknown>>).map((row) => {
      const colName = String(row.col_name);
      const fk: ForeignKeyRef | undefined = row.fk_name
        ? {
            constraintName: String(row.fk_name),
            referencedSchema: String(row.ref_schema),
            referencedTable: String(row.ref_table),
            referencedColumn: String(row.ref_col),
          }
        : undefined;
      if (fk) fkMap.set(colName, fk);
      const rawDefault =
        row.col_default !== null && row.col_default !== undefined
          ? String(row.col_default)
          : null;
      const attIdentity = row.att_identity ? String(row.att_identity).trim() : '';
      const attGenerated = row.att_generated ? String(row.att_generated).trim() : '';
      const isSerialDefault = Boolean(rawDefault && /^nextval\(/i.test(rawDefault));
      return {
        name: colName,
        dataType: String(row.data_type),
        nullable: Boolean(row.is_nullable),
        isPrimaryKey: Boolean(row.is_pk),
        defaultValue: isSerialDefault ? null : rawDefault,
        isAutoIncrement: Boolean(attIdentity) || isSerialDefault,
        isComputed: Boolean(attGenerated),
        comment: row.col_comment ? String(row.col_comment) : undefined,
        foreignKey: fk,
      };
    });

    this.fkCache.set(`${database}.${schema}.${table}`, fkMap);
    return cols;
  }

  async getDatabaseSchemaBundle(database: string): Promise<DatabaseSchemaBundle> {
    const dbName = database || this.profile.database || 'postgres';
    const pool = this.getPool(dbName);
    const relRes = await pool.query(
      `SELECT
         n.nspname AS schema_name,
         c.relname AS obj_name,
         c.relkind AS obj_kind,
         a.attname AS col_name,
         pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type,
         NOT a.attnotnull AS is_nullable
       FROM pg_catalog.pg_class c
       INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_catalog.pg_attribute a
         ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
       WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
         AND n.nspname NOT LIKE 'pg_toast%'
         AND c.relkind IN ('r', 'p', 'v', 'm')
       ORDER BY n.nspname ASC, c.relname ASC, a.attnum ASC;`
    );

    const map = new Map<string, SchemaBundleObject>();
    for (const row of (relRes.rows ?? []) as Array<Record<string, unknown>>) {
      const schemaName = String(row.schema_name);
      const objName = String(row.obj_name);
      const relKind = String(row.obj_kind);
      const kind = relKind === 'v' || relKind === 'm' ? 'view' : 'table';
      const key = `${schemaName}::${kind}::${objName}`;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          schema: schemaName,
          name: objName,
          kind,
          columns: [],
        };
        map.set(key, entry);
      }
      if (row.col_name) {
        entry.columns.push({
          name: String(row.col_name),
          dataType: String(row.data_type || 'text'),
          nullable: row.is_nullable === undefined ? undefined : Boolean(row.is_nullable),
        });
      }
    }

    const procRes = await pool.query(
      `SELECT DISTINCT
         n.nspname AS schema_name,
         p.proname AS obj_name,
         p.prokind AS pro_kind
       FROM pg_catalog.pg_proc p
       INNER JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
         AND n.nspname NOT LIKE 'pg_toast%'
         AND p.prokind IN ('p', 'f')
       ORDER BY n.nspname ASC, p.proname ASC;`
    );

    for (const row of (procRes.rows ?? []) as Array<Record<string, unknown>>) {
      const schemaName = String(row.schema_name);
      const objName = String(row.obj_name);
      const kind = String(row.pro_kind) === 'p' ? 'procedure' : 'function';
      const key = `${schemaName}::${kind}::${objName}`;
      if (!map.has(key)) {
        map.set(key, {
          schema: schemaName,
          name: objName,
          kind,
          columns: [],
        });
      }
    }

    return {
      database: dbName,
      defaultSchema: 'public',
      objects: [...map.values()],
    };
  }

  async getObjectDefinition(
    database: string,
    schema: string,
    name: string,
    kind: SchemaObjectSummary['kind']
  ): Promise<string> {
    if (kind === 'table') {
      const cols = await this.listColumns(database, schema, name);
      return buildTableScript('postgres', schema, name, cols, 'CREATE');
    }
    const pool = this.getPool(database);
    if (kind === 'view') {
      const res = await pool.query(
        'SELECT pg_catalog.pg_get_viewdef(format(\'%I.%I\', $1::text, $2::text)::regclass, true) AS ddl;',
        [schema, name]
      );
      const body = (res.rows?.[0] as { ddl?: string } | undefined)?.ddl;
      return body
        ? `CREATE OR REPLACE VIEW ${quoteIdentifier('postgres', schema)}.${quoteIdentifier(
            'postgres',
            name
          )} AS\n${body}`
        : `-- Definition unavailable for ${schema}.${name}`;
    }

    const procRes = await pool.query(
      `SELECT pg_catalog.pg_get_functiondef(p.oid) AS ddl
       FROM pg_catalog.pg_proc p
       INNER JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = $1 AND p.proname = $2
       LIMIT 1;`,
      [schema, name]
    );
    const fnDdl = (procRes.rows?.[0] as { ddl?: string } | undefined)?.ddl;
    return fnDdl ?? `-- Definition unavailable for ${schema}.${name}`;
  }

  async peekRowByColumn(
    database: string,
    schema: string,
    table: string,
    column: string,
    value: CellValue
  ): Promise<BatchResultSet> {
    const pool = this.getPool(database);
    const client = await pool.connect();
    const started = performance.now();
    try {
      const sql = `SELECT * FROM ${quoteIdentifier('postgres', schema)}.${quoteIdentifier(
        'postgres',
        table
      )} WHERE ${quoteIdentifier('postgres', column)} = $1 LIMIT 50;`;
      const raw = await client.query({ text: sql, rowMode: 'array', values: [value] });
      const single = Array.isArray(raw) ? raw[0] : raw;
      const elapsedMs = Math.round(performance.now() - started);
      const fkMap = this.fkCache.get(`${database}.${schema}.${table}`);
      return {
        index: 0,
        columns: (single.fields ?? []).map((f) => ({
          name: f.name,
          dataType: (f.dataTypeID && PG_OID_LABELS[f.dataTypeID]) || 'text',
          foreignKey: fkMap?.get(f.name),
        })),
        rows: ((single.rows ?? []) as unknown[][]).map((r) =>
          r.map((cell) => serializeCellValue(cell))
        ),
        truncated: false,
        elapsedMs,
        sourceTable: { schema, table },
      };
    } finally {
      client.release();
    }
  }

  async createTabSession(database?: string): Promise<TabSession> {
    const dbName = database || this.profile.database || 'postgres';
    const controlPool = this.getPool(dbName);

    let client: PgClientLike & { end?: () => Promise<void> };
    let isDedicatedClient = false;

    if (this.deps.createDedicatedClient) {
      client = await this.deps.createDedicatedClient({ database: dbName });
      isDedicatedClient = true;
    } else if (this.deps.createPool) {
      client = await controlPool.connect();
    } else {
      // Dedicated pg.Client per open tab so pinned sessions never starve the shared metadata pool
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const pg = require('pg') as {
        Client: new (
          c: Record<string, unknown>
        ) => PgClientLike & { connect(): Promise<void>; end(): Promise<void> };
      };
      const dedicated = new pg.Client({
        host: this.profile.host || '127.0.0.1',
        port: this.profile.port || 5432,
        database: dbName,
        user: this.profile.username || 'postgres',
        password: this.password || undefined,
        ssl: this.profile.ssl
        ? {
            rejectUnauthorized:
              this.profile.sslRejectUnauthorized ?? Boolean(this.profile.sslCaCert),
            ...(this.profile.sslCaCert ? { ca: this.profile.sslCaCert } : {}),
          }
        : false,
        types: pgTypeOverrides,
        connectionTimeoutMillis: 15000,
      });
      await dedicated.connect();
      client = dedicated;
      isDedicatedClient = true;
    }

    client.on?.('error', () => undefined);
    if (this.profile.readOnly) {
      try {
        await client.query('SET default_transaction_read_only = on');
      } catch {
        // PostgreSQL-compatible servers may lack this setting; SessionManager still checks the SQL
      }
    }
    let openTransaction = false;
    const createQuery =
      this.deps.createQuery ??
      (!this.deps.createPool && !this.deps.createDedicatedClient
        ? (cfg: { text: string; rowMode?: 'array' }) => {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const pg = require('pg') as {
              Query: new (c: { text: string; rowMode?: 'array' }) => EventEmitter;
            };
            return new pg.Query(cfg);
          }
        : undefined);

    return {
      async executeBatch(
        sql: string,
        options: BatchExecutionOptions
      ): Promise<BatchExecutionOutput> {
        const messages: QueryMessage[] = [];
        const onNotice = (notice: { message?: string }): void => {
          if (notice?.message) {
            messages.push({
              level: 'notice',
              text: notice.message,
              timestamp: new Date().toISOString(),
            });
          }
        };
        client.on('notice', onNotice);

        const resultSets: BatchResultSet[] = [];
        let affectedRows = 0;
        const started = performance.now();
        const cap = options.rowLimit;
        const canStreamEarly =
          cap !== null &&
          Boolean(createQuery) &&
          extractSqlStatementsWithRanges(sql, 'postgres').length <= 1;
        // Cancelling aborts the whole open transaction and undoes the statement itself, so past
        // the row limit those cases just discard the remaining rows.
        const canCancelAtLimit = !openTransaction && !isWriteSqlStatement(sql, 'postgres');

        try {
          if (canStreamEarly && createQuery) {
            let limitCancelTriggered = false;
            let limitCancel: Promise<unknown> | null = null;
            let activeFields: PgFieldLike[] = [];
            const streamedRows: CellValue[][] = [];
            let truncated = false;

            await new Promise<void>((resolve, reject) => {
              const q = createQuery({ text: sql, rowMode: 'array' });
              q.on('row', (rawRow: unknown, result?: PgResultLike) => {
                if (activeFields.length === 0 && result?.fields?.length) {
                  activeFields = result.fields;
                }
                if (cap !== null && streamedRows.length >= cap) {
                  truncated = true;
                  if (canCancelAtLimit && !limitCancelTriggered && client.processID) {
                    limitCancelTriggered = true;
                    limitCancel = controlPool
                      .query('SELECT pg_cancel_backend($1)', [client.processID])
                      .catch(() => undefined);
                  }
                  return;
                }
                const cells = Array.isArray(rawRow)
                  ? rawRow
                  : Object.values((rawRow ?? {}) as Record<string, unknown>);
                streamedRows.push(cells.map((c) => serializeCellValue(c, options.binaryMode)));
              });
              q.on('error', (err: unknown) => {
                const anyErr = err as { code?: string; message?: string };
                if (
                  limitCancelTriggered &&
                  (anyErr?.code === '57014' || /cancel/i.test(anyErr?.message ?? ''))
                ) {
                  resolve();
                  return;
                }
                reject(err);
              });
              q.on('end', (result?: PgResultLike) => {
                if (activeFields.length === 0 && result?.fields?.length) {
                  activeFields = result.fields;
                }
                if (activeFields.length === 0 && typeof result?.rowCount === 'number') {
                  affectedRows += result.rowCount;
                }
                resolve();
              });
              (client as unknown as { query(submittable: EventEmitter): EventEmitter }).query(q);
            });
            // A late cancel signal would otherwise hit the next statement on this session
            await limitCancel;

            const elapsedMs = Math.round(performance.now() - started);
            if (activeFields.length > 0) {
              resultSets.push({
                index: 0,
                columns: activeFields.map((f) => ({
                  name: f.name,
                  dataType: (f.dataTypeID && PG_OID_LABELS[f.dataTypeID]) || 'text',
                })),
                rows: streamedRows,
                truncated,
                elapsedMs,
              });
            }
          } else {
            const raw = await client.query({ text: sql, rowMode: 'array' });
            const elapsedMs = Math.round(performance.now() - started);
            const list = Array.isArray(raw) ? raw : [raw];

            for (const item of list) {
              const fields = item.fields ?? [];
              if (fields.length > 0) {
                const allRows = (item.rows ?? []) as unknown[][];
                const truncated = cap !== null && allRows.length > cap;
                const sliced = cap !== null ? allRows.slice(0, cap) : allRows;

                resultSets.push({
                  index: resultSets.length,
                  columns: fields.map((f) => ({
                    name: f.name,
                    dataType: (f.dataTypeID && PG_OID_LABELS[f.dataTypeID]) || 'text',
                  })),
                  rows: sliced.map((r) => r.map((c) => serializeCellValue(c, options.binaryMode))),
                  truncated,
                  elapsedMs,
                });
              } else if (typeof item.rowCount === 'number') {
                affectedRows += item.rowCount;
              }
            }
          }

          if (resultSets.length === 0) {
            const elapsedMs = Math.round(performance.now() - started);
            messages.push({
              level: 'info',
              text: `Query completed (${affectedRows} row(s) affected in ${elapsedMs} ms).`,
              timestamp: new Date().toISOString(),
            });
          }
        } catch (err) {
          const anyErr = err as { message?: string; position?: string };
          let errorLine = options.startLine;
          if (anyErr?.position) {
            const charOffset = Number.parseInt(anyErr.position, 10);
            if (Number.isFinite(charOffset) && charOffset > 0) {
              const linesBefore = sql.slice(0, charOffset - 1).split('\n').length - 1;
              errorLine = options.startLine + linesBefore;
            }
          }
          messages.push({
            level: 'error',
            text: anyErr?.message ?? String(err),
            line: errorLine,
            timestamp: new Date().toISOString(),
          });
        } finally {
          client.off('notice', onNotice);
        }

        const cleanedSql = stripLeadingSqlComments(sql);
        if (/^(?:BEGIN|START\s+TRANSACTION)\b/i.test(cleanedSql)) {
          openTransaction = true;
        } else if (/^(?:COMMIT|END)\b/i.test(cleanedSql) || /^ROLLBACK\b(?!\s+TO\b)/i.test(cleanedSql)) {
          openTransaction = false;
        } else {
          try {
            const txProbe = (await client.query(
              'SELECT (transaction_timestamp() < statement_timestamp()) AS in_tx, current_database() AS db FROM pg_stat_activity WHERE pid = pg_backend_pid();'
            )) as PgResultLike;
            const probeRow = txProbe.rows?.[0] as { in_tx?: boolean } | undefined;
            if (typeof probeRow?.in_tx === 'boolean') {
              openTransaction = probeRow.in_tx;
            } else {
              const fallbackProbe = (await client.query(
                'SELECT pg_current_xact_id_if_assigned() IS NOT NULL AS in_tx, current_database() AS db;'
              )) as PgResultLike;
              const fallbackRow = fallbackProbe.rows?.[0] as { in_tx?: boolean } | undefined;
              if (typeof fallbackRow?.in_tx === 'boolean') {
                openTransaction = fallbackRow.in_tx;
              }
            }
          } catch {
            try {
              const fallbackProbe = (await client.query(
                'SELECT pg_current_xact_id_if_assigned() IS NOT NULL AS in_tx, current_database() AS db;'
              )) as PgResultLike;
              const fallbackRow = fallbackProbe.rows?.[0] as { in_tx?: boolean } | undefined;
              if (typeof fallbackRow?.in_tx === 'boolean' && fallbackRow.in_tx) {
                openTransaction = true;
              }
            } catch {
              // Aborted transaction block stays open until ROLLBACK
            }
          }
        }

        return {
          resultSets,
          messages,
          affectedRows,
          hasOpenTransaction: openTransaction,
          activeDatabase: dbName,
        };
      },

      async cancelCurrent(): Promise<void> {
        if (client.processID) {
          await controlPool.query('SELECT pg_cancel_backend($1)', [client.processID]);
        }
      },

      hasOpenTransaction(): boolean {
        return openTransaction;
      },

      async rollbackAndClose(): Promise<void> {
        let rollbackFailed = false;
        try {
          if (openTransaction) {
            await client.query('ROLLBACK');
          }
        } catch {
          rollbackFailed = true;
        } finally {
          openTransaction = false;
          try {
            if (isDedicatedClient && typeof client.end === 'function') {
              await client.end();
            } else {
              client.release(rollbackFailed);
            }
          } catch {
            // Ignore teardown errors on already-closed sockets
          }
        }
      },
    };
  }

  async closePool(): Promise<void> {
    for (const [, pool] of this.pools) {
      await pool.end();
    }
    this.pools.clear();
  }
}
