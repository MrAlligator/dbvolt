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
import { mapErrorLine } from '../sql/batch-lexer';
import { quoteIdentifier } from '../sql/ddl-scripter';
import {
  serializeCellValue,
  type BatchExecutionOptions,
  type BatchExecutionOutput,
  type DatabaseDriver,
  type TabSession,
} from './driver';

interface MysqlFieldPacketLike {
  name: string;
  columnType?: number;
}

interface MysqlResultHeaderLike {
  affectedRows?: number;
}

export interface MysqlConnectionLike {
  threadId?: number;
  connection?: {
    query(opts: { sql: string; rowsAsArray?: boolean }): EventEmitter;
  };
  query(
    sqlOrOpts: string | { sql: string; rowsAsArray?: boolean; values?: unknown[] },
    values?: unknown[]
  ): Promise<[unknown, unknown]>;
  end(): Promise<void>;
}

export interface MysqlDriverDeps {
  createConnection?: (opts: Record<string, unknown>) => Promise<MysqlConnectionLike>;
}

const MYSQL_TYPE_NAMES: Record<number, string> = {
  1: 'tinyint',
  2: 'smallint',
  3: 'int',
  4: 'float',
  5: 'double',
  7: 'timestamp',
  8: 'bigint',
  10: 'date',
  12: 'datetime',
  245: 'json',
  246: 'decimal',
  252: 'blob',
  253: 'varchar',
  254: 'char',
};

export class MysqlDriver implements DatabaseDriver {
  public readonly dialect = 'mysql' as const;
  private metadataConn: MysqlConnectionLike | null = null;
  private readonly fkCache = new Map<string, Map<string, ForeignKeyRef>>();

  constructor(
    private readonly profile: ConnectionProfile,
    private readonly password?: string,
    private readonly deps: MysqlDriverDeps = {}
  ) {}

  private buildConnectionOptions(databaseOverride?: string): Record<string, unknown> {
    return {
      host: this.profile.host || '127.0.0.1',
      port: this.profile.port || 3306,
      database: databaseOverride || this.profile.database || undefined,
      user: this.profile.username || 'root',
      password: this.password || undefined,
      ssl: this.profile.ssl
        ? {
            rejectUnauthorized:
              this.profile.sslRejectUnauthorized ?? Boolean(this.profile.sslCaCert),
            ...(this.profile.sslCaCert ? { ca: this.profile.sslCaCert } : {}),
          }
        : undefined,
      multipleStatements: true,
      supportBigNumbers: true,
      bigNumberStrings: true,
      dateStrings: true,
      connectTimeout: 15000,
    };
  }

  private async openConnection(
    databaseOverride?: string,
    onFatalError?: () => void
  ): Promise<MysqlConnectionLike> {
    const factory =
      this.deps.createConnection ??
      (async (opts: Record<string, unknown>) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mysql = require('mysql2/promise') as {
          createConnection(o: Record<string, unknown>): Promise<MysqlConnectionLike>;
        };
        return mysql.createConnection(opts);
      });
    const conn = await factory(this.buildConnectionOptions(databaseOverride));
    (conn as unknown as Partial<EventEmitter>).on?.('error', () => {
      onFatalError?.();
    });
    return conn;
  }

  private async getMetadataConn(): Promise<MysqlConnectionLike> {
    if (!this.metadataConn) {
      this.metadataConn = await this.openConnection(undefined, () => {
        this.metadataConn = null;
      });
    }
    return this.metadataConn;
  }

  async testConnection(): Promise<{ ok: true; serverVersion: string }> {
    const conn = await this.openConnection();
    try {
      const [rows] = await conn.query('SELECT VERSION() AS ver;');
      const arr = rows as Array<{ ver?: string }>;
      return { ok: true, serverVersion: arr?.[0]?.ver ? String(arr[0].ver) : 'MySQL' };
    } finally {
      await conn.end();
    }
  }

  async listDatabases(): Promise<string[]> {
    const conn = await this.getMetadataConn();
    const [rows] = await conn.query('SHOW DATABASES;');
    return ((rows ?? []) as Array<Record<string, unknown>>).map((r) => String(Object.values(r)[0]));
  }

  async listSchemas(database: string): Promise<string[]> {
    return [database];
  }

  async listObjects(database: string, _schema: string): Promise<SchemaObjectSummary[]> {
    const conn = await this.getMetadataConn();
    const [tables] = await conn.query(
      `SELECT TABLE_NAME AS name, TABLE_TYPE AS kind
       FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = ?
       ORDER BY TABLE_TYPE ASC, TABLE_NAME ASC;`,
      [database]
    );
    const [routines] = await conn.query(
      `SELECT ROUTINE_NAME AS name, ROUTINE_TYPE AS kind
       FROM INFORMATION_SCHEMA.ROUTINES
       WHERE ROUTINE_SCHEMA = ?
       ORDER BY ROUTINE_TYPE ASC, ROUTINE_NAME ASC;`,
      [database]
    );

    const out: SchemaObjectSummary[] = [];
    for (const row of (tables ?? []) as Array<{ name: string; kind: string }>) {
      out.push({
        schema: database,
        name: row.name,
        kind: row.kind === 'VIEW' ? 'view' : 'table',
      });
    }
    for (const row of (routines ?? []) as Array<{ name: string; kind: string }>) {
      out.push({
        schema: database,
        name: row.name,
        kind: row.kind === 'PROCEDURE' ? 'procedure' : 'function',
      });
    }
    return out;
  }

  async listColumns(database: string, _schema: string, table: string): Promise<ColumnMeta[]> {
    const conn = await this.getMetadataConn();
    const [cols] = await conn.query(
      `SELECT
         c.COLUMN_NAME AS col_name,
         c.COLUMN_TYPE AS col_type,
         c.IS_NULLABLE AS is_nullable,
         c.COLUMN_KEY AS col_key,
         c.COLUMN_DEFAULT AS col_default,
         c.EXTRA AS col_extra,
         c.COLUMN_COMMENT AS col_comment,
         kcu.CONSTRAINT_NAME AS fk_name,
         kcu.REFERENCED_TABLE_SCHEMA AS ref_schema,
         kcu.REFERENCED_TABLE_NAME AS ref_table,
         kcu.REFERENCED_COLUMN_NAME AS ref_col
       FROM INFORMATION_SCHEMA.COLUMNS c
       LEFT JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
         ON kcu.TABLE_SCHEMA = c.TABLE_SCHEMA
        AND kcu.TABLE_NAME = c.TABLE_NAME
        AND kcu.COLUMN_NAME = c.COLUMN_NAME
        AND kcu.REFERENCED_TABLE_NAME IS NOT NULL
       WHERE c.TABLE_SCHEMA = ? AND c.TABLE_NAME = ?
       ORDER BY c.ORDINAL_POSITION ASC;`,
      [database, table]
    );

    const fkMap = new Map<string, ForeignKeyRef>();
    const mapped = ((cols ?? []) as Array<Record<string, unknown>>).map((row) => {
      const colName = String(row.col_name);
      const fk: ForeignKeyRef | undefined = row.ref_table
        ? {
            constraintName: String(row.fk_name || `fk_${table}_${colName}`),
            referencedSchema: String(row.ref_schema || database),
            referencedTable: String(row.ref_table),
            referencedColumn: String(row.ref_col),
          }
        : undefined;
      if (fk) fkMap.set(colName, fk);
      const extra = row.col_extra ? String(row.col_extra) : '';
      const rawDefault =
        row.col_default !== null && row.col_default !== undefined
          ? String(row.col_default)
          : null;
      return {
        name: colName,
        dataType: String(row.col_type),
        nullable: String(row.is_nullable) === 'YES',
        isPrimaryKey: String(row.col_key) === 'PRI',
        defaultValue: rawDefault,
        isAutoIncrement: /auto_increment/i.test(extra),
        isComputed: /generated/i.test(extra),
        comment: row.col_comment ? String(row.col_comment) : undefined,
        foreignKey: fk,
      };
    });

    this.fkCache.set(`${database}.${table}`, fkMap);
    return mapped;
  }

  async getDatabaseSchemaBundle(database: string): Promise<DatabaseSchemaBundle> {
    const dbName = database || this.profile.database || '';
    if (!dbName) {
      return { database: '', defaultSchema: '', objects: [] };
    }
    const conn = await this.getMetadataConn();
    const [rows] = await conn.query(
      `SELECT
         t.TABLE_NAME AS obj_name,
         t.TABLE_TYPE AS obj_type,
         c.COLUMN_NAME AS col_name,
         COALESCE(c.COLUMN_TYPE, c.DATA_TYPE) AS data_type,
         c.IS_NULLABLE AS is_nullable,
         c.COLUMN_KEY AS col_key
       FROM INFORMATION_SCHEMA.TABLES t
       LEFT JOIN INFORMATION_SCHEMA.COLUMNS c
         ON c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME
       WHERE t.TABLE_SCHEMA = ?
       ORDER BY t.TABLE_NAME ASC, c.ORDINAL_POSITION ASC;`,
      [dbName]
    );

    const map = new Map<string, SchemaBundleObject>();
    for (const row of (rows ?? []) as Array<Record<string, unknown>>) {
      const objName = String(row.obj_name);
      const kind = String(row.obj_type) === 'VIEW' ? 'view' : 'table';
      const key = `${kind}::${objName}`;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          schema: dbName,
          name: objName,
          kind,
          columns: [],
        };
        map.set(key, entry);
      }
      if (row.col_name) {
        entry.columns.push({
          name: String(row.col_name),
          dataType: String(row.data_type || 'varchar'),
          nullable: row.is_nullable === undefined ? undefined : String(row.is_nullable) === 'YES',
          isPrimaryKey: row.col_key === undefined ? undefined : String(row.col_key) === 'PRI',
        });
      }
    }

    const [routineRows] = await conn.query(
      `SELECT
         ROUTINE_NAME AS obj_name,
         ROUTINE_TYPE AS routine_type
       FROM INFORMATION_SCHEMA.ROUTINES
       WHERE ROUTINE_SCHEMA = ?
         AND ROUTINE_TYPE IN ('PROCEDURE', 'FUNCTION')
       ORDER BY ROUTINE_NAME ASC;`,
      [dbName]
    );

    for (const row of (routineRows ?? []) as Array<Record<string, unknown>>) {
      const objName = String(row.obj_name);
      const kind = String(row.routine_type).toUpperCase() === 'PROCEDURE' ? 'procedure' : 'function';
      const key = `${kind}::${objName}`;
      if (!map.has(key)) {
        map.set(key, {
          schema: dbName,
          name: objName,
          kind,
          columns: [],
        });
      }
    }

    return {
      database: dbName,
      defaultSchema: dbName,
      objects: [...map.values()],
    };
  }

  async getObjectDefinition(
    database: string,
    _schema: string,
    name: string,
    kind: SchemaObjectSummary['kind']
  ): Promise<string> {
    const conn = await this.getMetadataConn();
    const qualified = `${quoteIdentifier('mysql', database)}.${quoteIdentifier('mysql', name)}`;
    const keyword =
      kind === 'view'
        ? 'VIEW'
        : kind === 'procedure'
          ? 'PROCEDURE'
          : kind === 'function'
            ? 'FUNCTION'
            : 'TABLE';
    const [rows] = await conn.query(`SHOW CREATE ${keyword} ${qualified};`);
    const first = ((rows ?? []) as Array<Record<string, unknown>>)[0];
    if (!first) return `-- Definition unavailable for ${database}.${name}`;
    const createCol = Object.keys(first).find((k) => /^Create /i.test(k));
    const ddl = createCol ? String(first[createCol]) : '';
    return ddl ? `${ddl};` : `-- Definition unavailable for ${database}.${name}`;
  }

  async peekRowByColumn(
    database: string,
    _schema: string,
    table: string,
    column: string,
    value: CellValue
  ): Promise<BatchResultSet> {
    const conn = await this.getMetadataConn();
    const started = performance.now();
    const sql = `SELECT * FROM ${quoteIdentifier('mysql', database)}.${quoteIdentifier(
      'mysql',
      table
    )} WHERE ${quoteIdentifier('mysql', column)} = ? LIMIT 50;`;
    const [rawRows, rawFields] = await conn.query({ sql, rowsAsArray: true, values: [value] });
    const elapsedMs = Math.round(performance.now() - started);
    const fields = (rawFields ?? []) as MysqlFieldPacketLike[];
    const fkMap = this.fkCache.get(`${database}.${table}`);

    return {
      index: 0,
      columns: fields.map((f) => ({
        name: f.name,
        dataType: (f.columnType && MYSQL_TYPE_NAMES[f.columnType]) || 'varchar',
        foreignKey: fkMap?.get(f.name),
      })),
      rows: ((rawRows ?? []) as unknown[][]).map((r) => r.map((c) => serializeCellValue(c))),
      truncated: false,
      elapsedMs,
      sourceTable: { schema: database, table },
    };
  }

  async createTabSession(database?: string): Promise<TabSession> {
    const activeDb = database || this.profile.database;
    const conn = await this.openConnection(activeDb);
    const openKillConn = (): Promise<MysqlConnectionLike> => this.openConnection(activeDb);
    if (this.profile.readOnly) {
      try {
        await conn.query('SET SESSION TRANSACTION READ ONLY');
      } catch {
        // Unsupported before MySQL 5.6; SessionManager still checks the SQL
      }
    }
    let openTransaction = false;
    let currentDb = activeDb;

    const cancelQuery = async (): Promise<void> => {
      if (conn.threadId) {
        const killer = await openKillConn();
        try {
          await killer.query(`KILL QUERY ${conn.threadId}`);
        } finally {
          await killer.end();
        }
      }
    };

    return {
      async executeBatch(
        sql: string,
        options: BatchExecutionOptions
      ): Promise<BatchExecutionOutput> {
        const resultSets: BatchResultSet[] = [];
        const messages: QueryMessage[] = [];
        let affectedRows = 0;
        const started = performance.now();
        const cap = options.rowLimit;
        const rawConn = conn.connection;
        const canStreamEarly =
          cap !== null &&
          Boolean(rawConn && typeof rawConn.query === 'function') &&
          extractSqlStatementsWithRanges(sql, 'mysql').length <= 1;

        try {
          if (canStreamEarly && rawConn) {
            // Killing CALL or INSERT ... RETURNING would leave the work half done
            const canCancelAtLimit = !isWriteSqlStatement(sql, 'mysql');
            let limitCancelTriggered = false;
            let limitCancel: Promise<unknown> | null = null;
            await new Promise<void>((resolve, reject) => {
              const q = rawConn.query({ sql, rowsAsArray: true });
              q.on('fields', (rawCols: MysqlFieldPacketLike[]) => {
                if (Array.isArray(rawCols) && rawCols.length > 0) {
                  resultSets.push({
                    index: resultSets.length,
                    columns: rawCols.map((f) => ({
                      name: f.name,
                      dataType: (f.columnType && MYSQL_TYPE_NAMES[f.columnType]) || 'varchar',
                    })),
                    rows: [],
                    truncated: false,
                    elapsedMs: 0,
                  });
                }
              });
              q.on('result', (row: unknown) => {
                if (Array.isArray(row)) {
                  const currentSet = resultSets[resultSets.length - 1];
                  if (!currentSet) return;
                  if (cap !== null && currentSet.rows.length >= cap) {
                    currentSet.truncated = true;
                    if (canCancelAtLimit && !limitCancelTriggered) {
                      limitCancelTriggered = true;
                      limitCancel = cancelQuery().catch(() => undefined);
                    }
                    return;
                  }
                  currentSet.rows.push(row.map((c) => serializeCellValue(c, options.binaryMode)));
                } else {
                  const hdr = row as MysqlResultHeaderLike | undefined;
                  if (typeof hdr?.affectedRows === 'number') {
                    affectedRows += hdr.affectedRows;
                  }
                }
              });
              q.on('error', (err: unknown) => {
                const anyErr = err as { code?: string; errno?: number; message?: string };
                if (
                  limitCancelTriggered &&
                  (anyErr?.code === 'ER_QUERY_INTERRUPTED' ||
                    anyErr?.errno === 1317 ||
                    /interrupt|cancel/i.test(anyErr?.message ?? ''))
                ) {
                  resolve();
                  return;
                }
                reject(err);
              });
              q.on('end', () => resolve());
            });
            // A late KILL would otherwise hit the next statement on this session
            await limitCancel;
            const elapsedMs = Math.round(performance.now() - started);
            for (const rs of resultSets) {
              rs.elapsedMs = elapsedMs;
            }
          } else {
            const [rawData, rawFields] = await conn.query({ sql, rowsAsArray: true });
            const elapsedMs = Math.round(performance.now() - started);

            const isMulti =
              Array.isArray(rawFields) &&
              rawFields.length > 0 &&
              (Array.isArray(rawFields[0]) || rawFields[0] === undefined);

            if (isMulti) {
              const dataSets = rawData as unknown[];
              const fieldSets = rawFields as Array<MysqlFieldPacketLike[] | undefined>;
              for (let i = 0; i < dataSets.length; i++) {
                const fields = fieldSets[i];
                if (Array.isArray(fields) && fields.length > 0) {
                  const rows = (dataSets[i] ?? []) as unknown[][];
                  const truncated = cap !== null && rows.length > cap;
                  const sliced = cap !== null ? rows.slice(0, cap) : rows;

                  resultSets.push({
                    index: resultSets.length,
                    columns: fields.map((f) => ({
                      name: f.name,
                      dataType: (f.columnType && MYSQL_TYPE_NAMES[f.columnType]) || 'varchar',
                    })),
                    rows: sliced.map((r) => r.map((c) => serializeCellValue(c, options.binaryMode))),
                    truncated,
                    elapsedMs,
                  });
                } else {
                  const hdr = dataSets[i] as MysqlResultHeaderLike | undefined;
                  if (typeof hdr?.affectedRows === 'number') {
                    affectedRows += hdr.affectedRows;
                  }
                }
              }
            } else if (Array.isArray(rawFields) && rawFields.length > 0) {
              const fields = rawFields as MysqlFieldPacketLike[];
              const rows = (rawData ?? []) as unknown[][];
              const truncated = cap !== null && rows.length > cap;
              const sliced = cap !== null ? rows.slice(0, cap) : rows;

              resultSets.push({
                index: 0,
                columns: fields.map((f) => ({
                  name: f.name,
                  dataType: (f.columnType && MYSQL_TYPE_NAMES[f.columnType]) || 'varchar',
                })),
                rows: sliced.map((r) => r.map((c) => serializeCellValue(c, options.binaryMode))),
                truncated,
                elapsedMs,
              });
            } else {
              const hdr = rawData as MysqlResultHeaderLike | undefined;
              if (typeof hdr?.affectedRows === 'number') {
                affectedRows += hdr.affectedRows;
              }
            }
          }

          if (resultSets.length === 0) {
            const elapsedMs = Math.round(performance.now() - started);
            messages.push({
              level: 'info',
              text: `Query OK (${affectedRows} row(s) affected in ${elapsedMs} ms).`,
              timestamp: new Date().toISOString(),
            });
          }
        } catch (err) {
          const errText = err instanceof Error ? err.message : String(err);
          const lineMatch = /\bat line (\d+)\b/i.exec(errText);
          const parsedDriverLine = lineMatch ? Number.parseInt(lineMatch[1], 10) : undefined;
          messages.push({
            level: 'error',
            text: errText,
            line: mapErrorLine(parsedDriverLine, options.startLine) ?? options.startLine,
            timestamp: new Date().toISOString(),
          });
        }

        if (/^\s*(?:BEGIN|START\s+TRANSACTION)\b/i.test(sql)) {
          openTransaction = true;
        } else if (/^\s*(?:COMMIT|ROLLBACK)\b/i.test(sql)) {
          openTransaction = false;
        } else {
          try {
            const [probeRows] = await conn.query('SELECT @@in_transaction AS in_tx, DATABASE() AS db;');
            const first = ((probeRows ?? []) as Array<{ in_tx?: number; db?: string }>)[0];
            if (first) {
              if (typeof first.in_tx === 'number') {
                openTransaction = first.in_tx > 0;
              }
              if (first.db) {
                currentDb = first.db;
              }
            }
          } catch {
            // Older MySQL variants without @@in_transaction keep lexical transaction tracking
          }
        }

        return {
          resultSets,
          messages,
          affectedRows,
          hasOpenTransaction: openTransaction,
          activeDatabase: currentDb,
        };
      },

      async cancelCurrent(): Promise<void> {
        await cancelQuery();
      },

      hasOpenTransaction(): boolean {
        return openTransaction;
      },

      async rollbackAndClose(): Promise<void> {
        try {
          if (openTransaction) {
            await conn.query('ROLLBACK;');
          }
        } catch {
          // Ignore teardown rollback errors
        } finally {
          openTransaction = false;
          try {
            await conn.end();
          } catch {
            // Ignore close errors when socket is already terminated
          }
        }
      },
    };
  }

  async closePool(): Promise<void> {
    if (this.metadataConn) {
      await this.metadataConn.end();
      this.metadataConn = null;
    }
  }
}
