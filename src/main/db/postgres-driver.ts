import type { EventEmitter } from 'node:events';
import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  ConnectionProfile,
  ForeignKeyRef,
  QueryMessage,
  RowLimitOption,
  SchemaObjectSummary,
} from '../../shared/types';
import { buildTableScript, quoteIdentifier } from '../sql/ddl-scripter';
import {
  serializeCellValue,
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
}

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
      ssl: this.profile.ssl ? { rejectUnauthorized: false } : false,
      max: 6,
      connectionTimeoutMillis: 15000,
    });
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
         fk.conname AS fk_name,
         fk.ref_schema,
         fk.ref_table,
         fk.ref_col
       FROM pg_catalog.pg_attribute a
       INNER JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
       INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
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
      return {
        name: colName,
        dataType: String(row.data_type),
        nullable: Boolean(row.is_nullable),
        isPrimaryKey: Boolean(row.is_pk),
        foreignKey: fk,
      };
    });

    this.fkCache.set(`${database}.${schema}.${table}`, fkMap);
    return cols;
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
    const pool = this.getPool(dbName);
    const client = await pool.connect();
    let openTransaction = false;

    return {
      async executeBatch(
        sql: string,
        options: { rowLimit: RowLimitOption; startLine: number }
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

        try {
          const raw = await client.query({ text: sql, rowMode: 'array' });
          const elapsedMs = Math.round(performance.now() - started);
          const list = Array.isArray(raw) ? raw : [raw];

          for (const item of list) {
            const fields = item.fields ?? [];
            if (fields.length > 0) {
              const allRows = (item.rows ?? []) as unknown[][];
              const cap = options.rowLimit;
              const truncated = cap !== null && allRows.length > cap;
              const sliced = cap !== null ? allRows.slice(0, cap) : allRows;

              resultSets.push({
                index: resultSets.length,
                columns: fields.map((f) => ({
                  name: f.name,
                  dataType: (f.dataTypeID && PG_OID_LABELS[f.dataTypeID]) || 'text',
                })),
                rows: sliced.map((r) => r.map((c) => serializeCellValue(c))),
                truncated,
                elapsedMs,
              });
            } else if (typeof item.rowCount === 'number') {
              affectedRows += item.rowCount;
            }
          }

          if (resultSets.length === 0) {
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

        if (/^\s*BEGIN\b/i.test(sql)) {
          openTransaction = true;
        } else if (/^\s*(?:COMMIT|END|ROLLBACK)\b/i.test(sql)) {
          openTransaction = false;
        } else {
          try {
            const txProbe = (await client.query(
              'SELECT pg_current_xact_id_if_assigned() IS NOT NULL AS in_tx, current_database() AS db;'
            )) as PgResultLike;
            const probeRow = txProbe.rows?.[0] as { in_tx?: boolean } | undefined;
            if (typeof probeRow?.in_tx === 'boolean') {
              openTransaction = probeRow.in_tx;
            }
          } catch {
            // If current transaction is aborted (25P02), it is still open until ROLLBACK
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
          await pool.query('SELECT pg_cancel_backend($1)', [client.processID]);
        }
      },

      hasOpenTransaction(): boolean {
        return openTransaction;
      },

      async rollbackAndClose(): Promise<void> {
        try {
          if (openTransaction) {
            await client.query('ROLLBACK');
          }
        } catch {
          // Ignore rollback failure on broken client
        } finally {
          openTransaction = false;
          client.release();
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
