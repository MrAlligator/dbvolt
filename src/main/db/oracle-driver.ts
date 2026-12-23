import type {
  BatchResultSet,
  CellValue,
  ColumnMeta,
  ConnectionProfile,
  DatabaseSchemaBundle,
  ForeignKeyRef,
  QueryMessage,
  RowLimitOption,
  SchemaBundleObject,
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

export interface OracleResultMetaLike {
  name: string;
  dbTypeName?: string;
}

export interface OracleExecuteResultLike {
  metaData?: OracleResultMetaLike[];
  rows?: unknown[][];
  rowsAffected?: number;
}

export interface OracleConnectionLike {
  execute(
    sql: string,
    binds?: unknown[] | Record<string, unknown>,
    options?: Record<string, unknown>
  ): Promise<OracleExecuteResultLike>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  break?(): Promise<void>;
  close(): Promise<void>;
}

export interface OracleDriverDeps {
  createConnection?: (opts: Record<string, unknown>) => Promise<OracleConnectionLike>;
}

const OUT_FORMAT_ARRAY = 4001;

/** node-oracledb returns DATE/TIMESTAMP as local-time JS Dates; keep that wall-clock time. */
export function serializeOracleValue(raw: unknown): CellValue {
  if (!(raw instanceof Date) || Number.isNaN(raw.getTime())) return serializeCellValue(raw);
  const pad = (n: number, len = 2): string => String(n).padStart(len, '0');
  const ms = raw.getMilliseconds();
  return (
    `${pad(raw.getFullYear(), 4)}-${pad(raw.getMonth() + 1)}-${pad(raw.getDate())} ` +
    `${pad(raw.getHours())}:${pad(raw.getMinutes())}:${pad(raw.getSeconds())}` +
    (ms > 0 ? `.${pad(ms, 3)}` : '')
  );
}

export class OracleDriver implements DatabaseDriver {
  public readonly dialect = 'oracle' as const;
  private metadataConn: OracleConnectionLike | null = null;
  private readonly fkCache = new Map<string, Map<string, ForeignKeyRef>>();

  constructor(
    private readonly profile: ConnectionProfile,
    private readonly password?: string,
    private readonly deps: OracleDriverDeps = {}
  ) {}

  private buildConnectionOptions(databaseOverride?: string): Record<string, unknown> {
    const host = this.profile.host || '127.0.0.1';
    const port = this.profile.port || 1521;
    const service = databaseOverride || this.profile.database || 'ORCLPDB1';
    const { ssl, sslCaCert, sslRejectUnauthorized } = this.profile;
    // oracledb loads the PEM as certificate and key at once, so a CA on its own is rejected
    if (ssl && sslCaCert && !/PRIVATE KEY-----/.test(sslCaCert)) {
      throw new Error(
        'Oracle needs the full wallet PEM (ewallet.pem, including its private key) in the certificate field. Leave it empty if the server certificate comes from a public authority.'
      );
    }
    return {
      user: this.profile.username || 'system',
      password: this.password || '',
      connectString: `${ssl ? 'tcps://' : ''}${host}:${port}/${service}`,
      ...(ssl ? { sslServerDNMatch: sslRejectUnauthorized !== false } : {}),
      ...(ssl && sslCaCert ? { walletContent: sslCaCert } : {}),
    };
  }

  private async openConnection(databaseOverride?: string): Promise<OracleConnectionLike> {
    const factory =
      this.deps.createConnection ??
      (async (opts: Record<string, unknown>) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const oracledb = require('oracledb') as {
          getConnection(o: Record<string, unknown>): Promise<OracleConnectionLike>;
        };
        return oracledb.getConnection(opts);
      });
    return factory(this.buildConnectionOptions(databaseOverride));
  }

  private async getMetadataConn(): Promise<OracleConnectionLike> {
    if (!this.metadataConn) {
      this.metadataConn = await this.openConnection();
    }
    return this.metadataConn;
  }

  async testConnection(): Promise<{ ok: true; serverVersion: string }> {
    const conn = await this.openConnection();
    try {
      const res = await conn.execute(
        'SELECT banner FROM v$version WHERE ROWNUM = 1',
        [],
        { outFormat: OUT_FORMAT_ARRAY }
      );
      const ver = res.rows?.[0]?.[0];
      return { ok: true, serverVersion: ver ? String(ver) : 'Oracle Database' };
    } finally {
      await conn.close();
    }
  }

  async listDatabases(): Promise<string[]> {
    return [this.profile.database || 'ORCLPDB1'];
  }

  async listSchemas(): Promise<string[]> {
    const conn = await this.getMetadataConn();
    const res = await conn.execute(
      `SELECT DISTINCT owner FROM all_objects
       WHERE owner NOT IN ('SYS','SYSTEM','OUTLN','DBSNMP','XDB','CTXSYS','MDSYS','WMSYS','ORDSYS','ORDDATA','OLAPSYS')
       ORDER BY owner ASC`,
      [],
      { outFormat: OUT_FORMAT_ARRAY }
    );
    const list = (res.rows ?? []).map((r) => String(r[0]));
    if (list.length === 0 && this.profile.username) {
      return [this.profile.username.toUpperCase()];
    }
    return list;
  }

  async listObjects(_database: string, schema: string): Promise<SchemaObjectSummary[]> {
    const conn = await this.getMetadataConn();
    const owner = (schema || this.profile.username || '').toUpperCase();
    const res = await conn.execute(
      `SELECT object_name, object_type
       FROM all_objects
       WHERE owner = :owner
         AND object_type IN ('TABLE', 'VIEW', 'PROCEDURE', 'FUNCTION')
       ORDER BY object_name ASC`,
      { owner },
      { outFormat: OUT_FORMAT_ARRAY }
    );
    return (res.rows ?? []).map((r) => {
      const t = String(r[1]).toUpperCase();
      let kind: SchemaObjectSummary['kind'] = 'table';
      if (t === 'VIEW') kind = 'view';
      else if (t === 'PROCEDURE') kind = 'procedure';
      else if (t === 'FUNCTION') kind = 'function';
      return { schema: owner, name: String(r[0]), kind };
    });
  }

  async listColumns(_database: string, schema: string, table: string): Promise<ColumnMeta[]> {
    const conn = await this.getMetadataConn();
    const owner = (schema || this.profile.username || '').toUpperCase();
    const tbl = table.toUpperCase();

    const [colRes, pkRes, fkRes] = await Promise.all([
      conn.execute(
        `SELECT column_name, data_type, nullable
         FROM all_tab_columns
         WHERE owner = :owner AND table_name = :tbl
         ORDER BY column_id ASC`,
        { owner, tbl },
        { outFormat: OUT_FORMAT_ARRAY }
      ),
      conn.execute(
        `SELECT cc.column_name
         FROM all_constraints c
         JOIN all_cons_columns cc ON c.owner = cc.owner AND c.constraint_name = cc.constraint_name
         WHERE c.owner = :owner AND c.table_name = :tbl AND c.constraint_type = 'P'`,
        { owner, tbl },
        { outFormat: OUT_FORMAT_ARRAY }
      ),
      conn.execute(
        `SELECT cc.column_name, rc.owner, rc.table_name, rcc.column_name, c.constraint_name
         FROM all_constraints c
         JOIN all_cons_columns cc ON c.owner = cc.owner AND c.constraint_name = cc.constraint_name
         JOIN all_constraints rc ON c.r_owner = rc.owner AND c.r_constraint_name = rc.constraint_name
         JOIN all_cons_columns rcc ON rc.owner = rcc.owner AND rc.constraint_name = rcc.constraint_name AND cc.position = rcc.position
         WHERE c.owner = :owner AND c.table_name = :tbl AND c.constraint_type = 'R'`,
        { owner, tbl },
        { outFormat: OUT_FORMAT_ARRAY }
      ),
    ]);

    const pkSet = new Set((pkRes.rows ?? []).map((r) => String(r[0])));
    const fkMap = new Map<string, ForeignKeyRef>();
    for (const r of fkRes.rows ?? []) {
      fkMap.set(String(r[0]), {
        referencedSchema: String(r[1]),
        referencedTable: String(r[2]),
        referencedColumn: String(r[3]),
        constraintName: String(r[4]),
      });
    }
    this.fkCache.set(`${owner}.${tbl}`, fkMap);

    return (colRes.rows ?? []).map((r) => {
      const name = String(r[0]);
      return {
        name,
        dataType: String(r[1] ?? 'VARCHAR2').toLowerCase(),
        nullable: String(r[2] ?? 'Y') === 'Y',
        isPrimaryKey: pkSet.has(name),
        foreignKey: fkMap.get(name),
      };
    });
  }

  async getDatabaseSchemaBundle(database: string): Promise<DatabaseSchemaBundle> {
    const dbName = database || this.profile.database || 'ORCLPDB1';
    const conn = await this.getMetadataConn();
    const defaultSchema = (this.profile.username || 'SYSTEM').toUpperCase();

    const res = await conn.execute(
      `SELECT o.owner, o.object_name, o.object_type, c.column_name, c.data_type
       FROM all_objects o
       LEFT JOIN all_tab_columns c ON c.owner = o.owner AND c.table_name = o.object_name
       WHERE o.owner = :owner
         AND o.object_type IN ('TABLE', 'VIEW', 'PROCEDURE', 'FUNCTION')
       ORDER BY o.object_name ASC, c.column_id ASC`,
      { owner: defaultSchema },
      { outFormat: OUT_FORMAT_ARRAY }
    );

    const map = new Map<string, SchemaBundleObject>();
    for (const row of res.rows ?? []) {
      const schemaName = String(row[0]);
      const objName = String(row[1]);
      const rawType = String(row[2]).toUpperCase();
      const colName = row[3] !== null && row[3] !== undefined ? String(row[3]) : null;
      const typeName = row[4] !== null && row[4] !== undefined ? String(row[4]).toLowerCase() : 'varchar2';

      const key = `${schemaName}.${objName}`;
      let entry = map.get(key);
      if (!entry) {
        let kind: SchemaObjectSummary['kind'] = 'table';
        if (rawType === 'VIEW') kind = 'view';
        else if (rawType === 'PROCEDURE') kind = 'procedure';
        else if (rawType === 'FUNCTION') kind = 'function';
        entry = { schema: schemaName, name: objName, kind, columns: [] };
        map.set(key, entry);
      }
      if (colName && (entry.kind === 'table' || entry.kind === 'view')) {
        entry.columns.push({ name: colName, dataType: typeName });
      }
    }

    return {
      database: dbName,
      defaultSchema,
      objects: [...map.values()],
    };
  }

  async getObjectDefinition(
    _database: string,
    schema: string,
    name: string,
    kind: SchemaObjectSummary['kind']
  ): Promise<string> {
    const conn = await this.getMetadataConn();
    const owner = (schema || this.profile.username || '').toUpperCase();
    const objType =
      kind === 'view' ? 'VIEW' : kind === 'procedure' ? 'PROCEDURE' : kind === 'function' ? 'FUNCTION' : 'TABLE';
    try {
      const res = await conn.execute(
        `SELECT DBMS_METADATA.GET_DDL(:objType, :name, :owner) FROM DUAL`,
        { objType, name: name.toUpperCase(), owner },
        { outFormat: OUT_FORMAT_ARRAY }
      );
      const ddl = res.rows?.[0]?.[0];
      if (ddl) return String(ddl);
    } catch {
      // Fallback to basic table script if DBMS_METADATA is restricted
    }
    const cols = await this.listColumns(_database, schema, name);
    return buildTableScript('oracle', schema, name, cols, 'CREATE');
  }

  async fetchObjectData(args: {
    database: string;
    schema: string;
    table: string;
    page: number;
    pageSize: number;
    whereClause?: string;
    orderByClause?: string;
  }): Promise<BatchResultSet> {
    const conn = await this.getMetadataConn();
    const qualified = qualifyTableName('oracle', args.schema, args.table);
    const offset = Math.max(0, (args.page - 1) * args.pageSize);
    const whereSql = args.whereClause?.trim() ? ` WHERE ${args.whereClause.trim()}` : '';
    const orderSql = args.orderByClause?.trim() ? ` ORDER BY ${args.orderByClause.trim()}` : '';
    const sql = `SELECT * FROM ${qualified}${whereSql}${orderSql} OFFSET ${offset} ROWS FETCH NEXT ${args.pageSize + 1} ROWS ONLY`;

    const started = performance.now();
    const res = await conn.execute(sql, [], { outFormat: OUT_FORMAT_ARRAY });
    const elapsedMs = Math.round(performance.now() - started);
    const rawRows = res.rows ?? [];
    const truncated = rawRows.length > args.pageSize;
    const sliced = rawRows.slice(0, args.pageSize);

    return {
      index: 0,
      columns: (res.metaData ?? []).map((m) => ({
        name: m.name,
        dataType: (m.dbTypeName ?? 'varchar2').toLowerCase(),
      })),
      rows: sliced.map((r) => r.map((c) => serializeOracleValue(c))),
      truncated,
      elapsedMs,
      sourceTable: { schema: args.schema, table: args.table },
    };
  }

  async countObjectRows(args: {
    database: string;
    schema: string;
    table: string;
    whereClause?: string;
  }): Promise<number> {
    const conn = await this.getMetadataConn();
    const qualified = qualifyTableName('oracle', args.schema, args.table);
    const whereSql = args.whereClause?.trim() ? ` WHERE ${args.whereClause.trim()}` : '';
    const res = await conn.execute(`SELECT COUNT(*) FROM ${qualified}${whereSql}`, [], {
      outFormat: OUT_FORMAT_ARRAY,
    });
    return Number(res.rows?.[0]?.[0] ?? 0);
  }

  async applyTableMutations(args: {
    database: string;
    statements: string[];
  }): Promise<{ affectedRows: number }> {
    const conn = await this.openConnection(args.database);
    let affected = 0;
    try {
      for (const stmt of args.statements) {
        const res = await conn.execute(stmt, [], { autoCommit: false });
        affected += res.rowsAffected ?? 0;
      }
      await conn.commit();
      return { affectedRows: affected };
    } catch (err) {
      await conn.rollback().catch(() => undefined);
      throw err;
    } finally {
      await conn.close();
    }
  }

  async peekRowByColumn(
    _database: string,
    schema: string,
    table: string,
    column: string,
    value: CellValue
  ): Promise<BatchResultSet> {
    const conn = await this.getMetadataConn();
    const qualified = qualifyTableName('oracle', schema, table);
    const colQ = quoteIdentifier('oracle', column);
    const started = performance.now();
    const res = await conn.execute(
      `SELECT * FROM ${qualified} WHERE ${colQ} = :val FETCH FIRST 1 ROWS ONLY`,
      { val: value },
      { outFormat: OUT_FORMAT_ARRAY }
    );
    const elapsedMs = Math.round(performance.now() - started);
    return {
      index: 0,
      columns: (res.metaData ?? []).map((m) => ({
        name: m.name,
        dataType: (m.dbTypeName ?? 'varchar2').toLowerCase(),
      })),
      rows: (res.rows ?? []).map((r) => r.map((c) => serializeOracleValue(c))),
      truncated: false,
      elapsedMs,
      sourceTable: { schema, table },
    };
  }

  async createTabSession(database?: string): Promise<TabSession> {
    const conn = await this.openConnection(database);
    const dbName = database || this.profile.database || 'ORCLPDB1';
    let openTransaction = false;

    return {
      async executeBatch(
        sql: string,
        options: { rowLimit: RowLimitOption; startLine: number }
      ): Promise<BatchExecutionOutput> {
        const batches = splitSqlBatches(sql, 'oracle', options.startLine);
        const resultSets: BatchResultSet[] = [];
        const messages: QueryMessage[] = [];
        let affectedRows = 0;
        const cap = options.rowLimit;

        for (const batch of batches) {
          const clean = batch.text.replace(/;+\s*$/, '').trim();
          if (!clean) continue;

          const started = performance.now();
          try {
            const res = await conn.execute(clean, [], {
              outFormat: OUT_FORMAT_ARRAY,
              autoCommit: false,
              ...(cap !== null ? { maxRows: cap + 1 } : {}),
            });
            const elapsedMs = Math.round(performance.now() - started);

            if (/^\s*(?:COMMIT|ROLLBACK)\b/i.test(clean)) {
              if (/^\s*COMMIT\b/i.test(clean)) await conn.commit();
              else await conn.rollback();
              openTransaction = false;
            } else if (/^\s*(?:INSERT|UPDATE|DELETE|MERGE)\b/i.test(clean)) {
              openTransaction = true;
            }

            if (res.metaData && res.metaData.length > 0) {
              const rawRows = res.rows ?? [];
              const truncated = cap !== null && rawRows.length > cap;
              const sliced = cap !== null ? rawRows.slice(0, cap) : rawRows;
              resultSets.push({
                index: resultSets.length,
                columns: res.metaData.map((m) => ({
                  name: m.name,
                  dataType: (m.dbTypeName ?? 'varchar2').toLowerCase(),
                })),
                rows: sliced.map((r) => r.map((c) => serializeOracleValue(c))),
                truncated,
                elapsedMs,
              });
            } else {
              affectedRows += res.rowsAffected ?? 0;
            }
          } catch (err) {
            messages.push({
              level: 'error',
              text: err instanceof Error ? err.message : String(err),
              line: batch.startLine,
              timestamp: new Date().toISOString(),
            });
          }
        }

        if (resultSets.length === 0 && messages.length === 0) {
          messages.push({
            level: 'info',
            text: `Query completed (${affectedRows} row(s) affected).`,
            timestamp: new Date().toISOString(),
          });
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
        await conn.break?.();
      },

      hasOpenTransaction(): boolean {
        return openTransaction;
      },

      async rollbackAndClose(): Promise<void> {
        try {
          if (openTransaction) {
            await conn.rollback();
          }
        } catch {
          // Ignore teardown rollback errors
        } finally {
          openTransaction = false;
          await conn.close().catch(() => undefined);
        }
      },
    };
  }

  async closePool(): Promise<void> {
    if (this.metadataConn) {
      await this.metadataConn.close().catch(() => undefined);
      this.metadataConn = null;
    }
  }
}
