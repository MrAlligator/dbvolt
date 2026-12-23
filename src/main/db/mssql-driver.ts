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
import { buildTableScript, quoteIdentifier } from '../sql/ddl-scripter';
import {
  serializeCellValue,
  type BatchExecutionOptions,
  type BatchExecutionOutput,
  type DatabaseDriver,
  type TabSession,
} from './driver';

interface MssqlColumnInfo {
  name: string;
  type?: { name?: string } | (() => { name?: string });
}

interface MssqlArrayQueryResult {
  recordsets?: unknown[][][];
  columns?: MssqlColumnInfo[][];
  rowsAffected?: number[];
}

export interface MssqlRequestLike extends EventEmitter {
  arrayRowMode: boolean;
  stream?: boolean | null;
  input(name: string, value: unknown): MssqlRequestLike;
  cancel(): void;
  query(sql: string): Promise<MssqlArrayQueryResult>;
}

export interface MssqlPoolLike {
  request(): MssqlRequestLike;
  close(): Promise<void>;
}

export interface MssqlDriverDeps {
  createSqlPool?: (config: Record<string, unknown>) => Promise<MssqlPoolLike>;
  createWindowsAuthPool?: (config: Record<string, unknown>) => Promise<MssqlPoolLike>;
}

const WINDOWS_ODBC_DRIVERS = [
  'ODBC Driver 18 for SQL Server',
  'ODBC Driver 17 for SQL Server',
  'SQL Server',
];

function normalizeMssqlHost(rawHost?: string): { server: string; instanceName?: string } {
  const trimmed = (rawHost || 'localhost').trim();
  if (trimmed === '.' || /^\(local\)$/i.test(trimmed)) {
    return { server: 'localhost' };
  }
  const slashIdx = trimmed.indexOf('\\');
  if (slashIdx !== -1) {
    const hostPart = trimmed.slice(0, slashIdx);
    const instancePart = trimmed.slice(slashIdx + 1);
    const normalizedHost =
      hostPart === '.' || /^\(local\)$/i.test(hostPart) ? 'localhost' : hostPart;
    return {
      server: normalizedHost,
      instanceName: instancePart || undefined,
    };
  }
  return { server: trimmed };
}
function extractMssqlTypeName(col: MssqlColumnInfo): string {
  if (!col.type) return 'sql_variant';
  if (typeof col.type === 'function') {
    const fnMeta = col.type as unknown as { name?: string; declaration?: string };
    const called = col.type() as { name?: string; type?: { name?: string; declaration?: string } } | undefined;
    return (
      called?.name ??
      called?.type?.declaration ??
      called?.type?.name ??
      fnMeta.declaration ??
      (fnMeta.name && fnMeta.name !== 'type' ? fnMeta.name : undefined) ??
      'sql_variant'
    );
  }
  return col.type.name ?? 'sql_variant';
}

function formatMssqlColumnType(
  rawType: string,
  maxLength: number,
  precision: number,
  scale: number
): string {
  const lower = rawType.trim().toLowerCase();
  if (lower === 'nvarchar' || lower === 'nchar') {
    if (maxLength === -1) return `${rawType}(max)`;
    return `${rawType}(${Math.max(1, Math.floor(maxLength / 2))})`;
  }
  if (lower === 'varchar' || lower === 'char' || lower === 'varbinary' || lower === 'binary') {
    if (maxLength === -1) return `${rawType}(max)`;
    return `${rawType}(${Math.max(1, maxLength)})`;
  }
  if (lower === 'decimal' || lower === 'numeric') {
    return `${rawType}(${precision}, ${scale})`;
  }
  if (lower === 'datetime2' || lower === 'datetimeoffset' || lower === 'time') {
    return `${rawType}(${scale})`;
  }
  return rawType;
}

export class MssqlDriver implements DatabaseDriver {
  public readonly dialect = 'mssql' as const;
  private metadataPool: MssqlPoolLike | null = null;
  private readonly fkCache = new Map<string, Map<string, ForeignKeyRef>>();

  constructor(
    private readonly profile: ConnectionProfile,
    private readonly password?: string,
    private readonly deps: MssqlDriverDeps = {}
  ) {}

  private trustsAnyCertificate(): boolean {
    const { sslRejectUnauthorized, sslCaCert } = this.profile;
    return sslRejectUnauthorized === false || (sslRejectUnauthorized === undefined && !sslCaCert);
  }

  private buildSqlPoolConfig(databaseOverride?: string, singleSession = false): Record<string, unknown> {
    const { server, instanceName } = normalizeMssqlHost(this.profile.host);
    const dbName = databaseOverride || this.profile.database || 'master';
    const options: Record<string, unknown> = {
      encrypt: Boolean(this.profile.ssl),
      trustServerCertificate: this.trustsAnyCertificate(),
      ...(this.profile.sslCaCert ? { cryptoCredentialsDetails: { ca: this.profile.sslCaCert } } : {}),
      enableArithAbort: true,
    };
    if (instanceName) {
      options.instanceName = instanceName;
    }

    const base: Record<string, unknown> = {
      server,
      port: instanceName ? undefined : this.profile.port || 1433,
      database: dbName,
      pool: singleSession
        ? { min: 1, max: 1, idleTimeoutMillis: 300000 }
        : { min: 0, max: 2, idleTimeoutMillis: 30000 },
      connectionTimeout: 15000,
      requestTimeout: 0,
      options,
    };

    if (this.profile.authType === 'ntlm') {
      base.authentication = {
        type: 'ntlm',
        options: {
          domain: this.profile.domain || '',
          userName: this.profile.username || '',
          password: this.password || '',
        },
      };
    } else {
      base.user = this.profile.username || '';
      base.password = this.password || '';
    }
    return base;
  }

  private buildWindowsOdbcConnectionString(driverName: string, databaseOverride?: string): string {
    const { server, instanceName } = normalizeMssqlHost(this.profile.host);
    const host = instanceName ? `${server}\\${instanceName}` : server;
    const serverPart =
      this.profile.port && this.profile.port !== 1433 && !instanceName
        ? `${host},${this.profile.port}`
        : host;
    const dbName = databaseOverride || this.profile.database || 'master';
    const encryptFlag = this.profile.ssl ? 'Yes' : 'Optional';
    const trustFlag = !this.profile.ssl || this.trustsAnyCertificate() ? 'Yes' : 'No';
    return `Driver={${driverName}};Server=${serverPart};Database=${dbName};Trusted_Connection=Yes;TrustServerCertificate=${trustFlag};Encrypt=${encryptFlag};`;
  }

  private async openPool(databaseOverride?: string, singleSession = false): Promise<MssqlPoolLike> {
    if (this.profile.authType === 'windows') {
      const factory =
        this.deps.createWindowsAuthPool ??
        (async (cfg: Record<string, unknown>) => {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const msnodesql = require('mssql/msnodesqlv8') as {
            ConnectionPool: new (c: Record<string, unknown>) => { connect(): Promise<MssqlPoolLike> };
          };
          const pool = new msnodesql.ConnectionPool(cfg);
          return pool.connect();
        });

      let lastErr: unknown;
      for (const drv of WINDOWS_ODBC_DRIVERS) {
        try {
          const connectionString = this.buildWindowsOdbcConnectionString(drv, databaseOverride);
          const opened = await factory({
            connectionString,
            pool: singleSession ? { min: 1, max: 1 } : { min: 0, max: 4 },
            options: { enableArithAbort: true, trustedConnection: true, useNumericString: true },
          });
          (opened as unknown as Partial<EventEmitter>).on?.('error', () => undefined);
          return opened;
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          if (!/Data source name not found|IM00[23]|driver could not be loaded/i.test(msg)) {
            throw err;
          }
        }
      }

      const rawMsg = lastErr instanceof Error ? lastErr.message : String(lastErr);
      throw new Error(
        `Windows Authentication membutuhkan Microsoft ODBC Driver 18 atau ODBC Driver 17 for SQL Server di Windows (${rawMsg}).`
      );
    }

    const factory =
      this.deps.createSqlPool ??
      (async (cfg: Record<string, unknown>) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mssql = require('mssql') as {
          ConnectionPool: new (c: Record<string, unknown>) => { connect(): Promise<MssqlPoolLike> };
        };
        const pool = new mssql.ConnectionPool(cfg);
        return pool.connect();
      });

    const opened = await factory(this.buildSqlPoolConfig(databaseOverride, singleSession));
    (opened as unknown as Partial<EventEmitter>).on?.('error', () => undefined);
    return opened;
  }

  private async getMetadataPool(): Promise<MssqlPoolLike> {
    if (!this.metadataPool) {
      this.metadataPool = await this.openPool(undefined, false);
    }
    return this.metadataPool;
  }

  async testConnection(): Promise<{ ok: true; serverVersion: string }> {
    const pool = await this.openPool(undefined, false);
    try {
      const req = pool.request();
      req.arrayRowMode = true;
      const res = await req.query('SELECT CAST(SERVERPROPERTY(\'ProductVersion\') AS NVARCHAR(128)) AS ver;');
      const ver = res.recordsets?.[0]?.[0]?.[0];
      return { ok: true, serverVersion: ver ? String(ver) : 'SQL Server' };
    } finally {
      await pool.close();
    }
  }

  async listDatabases(): Promise<string[]> {
    const pool = await this.getMetadataPool();
    const req = pool.request();
    req.arrayRowMode = true;
    const res = await req.query('SELECT name FROM sys.databases WHERE state = 0 ORDER BY name ASC;');
    return (res.recordsets?.[0] ?? []).map((r) => String(r[0]));
  }

  async listSchemas(database: string): Promise<string[]> {
    const pool = await this.getMetadataPool();
    const dbQ = quoteIdentifier('mssql', database);
    const req = pool.request();
    req.arrayRowMode = true;
    const res = await req.query(
      `SELECT s.name
       FROM ${dbQ}.sys.schemas s
       WHERE s.schema_id < 16384
         AND s.name NOT IN ('guest', 'INFORMATION_SCHEMA', 'sys')
       ORDER BY CASE WHEN s.name = 'dbo' THEN 0 ELSE 1 END, s.name ASC;`
    );
    return (res.recordsets?.[0] ?? []).map((r) => String(r[0]));
  }

  async listObjects(database: string, schema: string): Promise<SchemaObjectSummary[]> {
    const pool = await this.getMetadataPool();
    const dbQ = quoteIdentifier('mssql', database);
    const req = pool.request();
    req.arrayRowMode = true;
    req.input('schema', schema);
    const res = await req.query(
      `SELECT o.name, o.type
       FROM ${dbQ}.sys.objects o
       INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = o.schema_id
       WHERE s.name = @schema
         AND o.is_ms_shipped = 0
         AND o.type IN ('U', 'V', 'P', 'PC', 'FN', 'IF', 'TF', 'FS', 'FT', 'AF')
       ORDER BY o.type ASC, o.name ASC;`
    );

    return (res.recordsets?.[0] ?? []).map((r) => {
      const name = String(r[0]);
      const type = String(r[1]).trim();
      let kind: SchemaObjectSummary['kind'] = 'table';
      if (type === 'V') kind = 'view';
      else if (type === 'P' || type === 'PC') kind = 'procedure';
      else if (
        type === 'FN' ||
        type === 'IF' ||
        type === 'TF' ||
        type === 'FS' ||
        type === 'FT' ||
        type === 'AF'
      ) {
        kind = 'function';
      }
      return { schema, name, kind };
    });
  }

  async listColumns(database: string, schema: string, table: string): Promise<ColumnMeta[]> {
    const pool = await this.getMetadataPool();
    const dbQ = quoteIdentifier('mssql', database);
    const req = pool.request();
    req.arrayRowMode = true;
    req.input('schema', schema);
    req.input('table', table);

    const res = await req.query(
      `SELECT
         c.name AS col_name,
         t.name AS type_name,
         c.max_length,
         c.precision,
         c.scale,
         c.is_nullable,
         CAST(CASE WHEN pk.column_id IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS is_pk,
         c.is_identity,
         c.is_computed,
         dc.name AS dc_name,
         dc.definition AS dc_def,
         fk.fk_name,
         fk.ref_schema,
         fk.ref_table,
         fk.ref_col,
         CAST(ep.value AS NVARCHAR(MAX)) AS col_comment
       FROM ${dbQ}.sys.columns c
       INNER JOIN ${dbQ}.sys.objects o ON o.object_id = c.object_id
       INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = o.schema_id
       INNER JOIN ${dbQ}.sys.types t ON t.user_type_id = c.user_type_id
       LEFT JOIN ${dbQ}.sys.default_constraints dc
         ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id
       LEFT JOIN ${dbQ}.sys.extended_properties ep
         ON ep.major_id = c.object_id AND ep.minor_id = c.column_id AND ep.name = 'MS_Description' AND ep.class = 1
       OUTER APPLY (
         SELECT TOP 1 ic.column_id
         FROM ${dbQ}.sys.indexes i
         INNER JOIN ${dbQ}.sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
         WHERE i.object_id = o.object_id AND i.is_primary_key = 1 AND ic.column_id = c.column_id
       ) pk
       OUTER APPLY (
         SELECT TOP 1
           fkObj.name AS fk_name,
           refSch.name AS ref_schema,
           refTab.name AS ref_table,
           refCol.name AS ref_col
         FROM ${dbQ}.sys.foreign_key_columns fkc
         INNER JOIN ${dbQ}.sys.objects fkObj ON fkObj.object_id = fkc.constraint_object_id
         INNER JOIN ${dbQ}.sys.tables refTab ON refTab.object_id = fkc.referenced_object_id
         INNER JOIN ${dbQ}.sys.schemas refSch ON refSch.schema_id = refTab.schema_id
         INNER JOIN ${dbQ}.sys.columns refCol ON refCol.object_id = fkc.referenced_object_id AND refCol.column_id = fkc.referenced_column_id
         WHERE fkc.parent_object_id = o.object_id AND fkc.parent_column_id = c.column_id
       ) fk
       WHERE s.name = @schema AND o.name = @table
       ORDER BY c.column_id ASC;`
    );

    const fkMap = new Map<string, ForeignKeyRef>();
    const cols = (res.recordsets?.[0] ?? []).map((row) => {
      const colName = String(row[0]);
      const formattedType = formatMssqlColumnType(
        String(row[1]),
        Number(row[2] ?? 0),
        Number(row[3] ?? 0),
        Number(row[4] ?? 0)
      );
      const fk: ForeignKeyRef | undefined = row[11]
        ? {
            constraintName: String(row[11]),
            referencedSchema: String(row[12]),
            referencedTable: String(row[13]),
            referencedColumn: String(row[14]),
          }
        : undefined;
      if (fk) {
        fkMap.set(colName, fk);
      }
      const baseCol: ColumnMeta = {
        name: colName,
        dataType: formattedType,
        nullable: Boolean(row[5]),
        isPrimaryKey: Boolean(row[6]),
        isAutoIncrement: Boolean(row[7]),
        isComputed: Boolean(row[8]),
        defaultConstraintName: row[9] ? String(row[9]) : undefined,
        defaultValue: row[10] !== null && row[10] !== undefined ? String(row[10]) : null,
        foreignKey: fk,
      };
      if (row[15] !== null && row[15] !== undefined) {
        baseCol.comment = String(row[15]);
      }
      return baseCol;
    });

    this.fkCache.set(`${database}.${schema}.${table}`, fkMap);
    return cols;
  }

  async getDatabaseSchemaBundle(database: string): Promise<DatabaseSchemaBundle> {
    const dbName = database || this.profile.database || 'master';
    const pool = await this.getMetadataPool();
    const dbQ = quoteIdentifier('mssql', dbName);
    const req = pool.request();
    req.arrayRowMode = true;

    const res = await req.query(
      `SELECT
         s.name AS schema_name,
         o.name AS obj_name,
         o.type AS obj_type,
         c.name AS col_name,
         t.name AS type_name
       FROM ${dbQ}.sys.objects o
       INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = o.schema_id
       LEFT JOIN ${dbQ}.sys.columns c ON c.object_id = o.object_id
       LEFT JOIN ${dbQ}.sys.types t ON t.user_type_id = c.user_type_id
       WHERE o.is_ms_shipped = 0
         AND o.type IN ('U', 'V', 'P', 'PC', 'FN', 'IF', 'TF', 'FS', 'FT', 'AF')
       ORDER BY s.name ASC, o.name ASC, c.column_id ASC;`
    );

    const map = new Map<string, SchemaBundleObject>();
    for (const row of res.recordsets?.[0] ?? []) {
      const schemaName = String(row[0]);
      const objName = String(row[1]);
      const rawType = String(row[2]).trim();
      const colName = row[3] !== null && row[3] !== undefined ? String(row[3]) : null;
      const typeName = row[4] !== null && row[4] !== undefined ? String(row[4]) : 'sql_variant';

      const key = `${schemaName}.${objName}`;
      let entry = map.get(key);
      if (!entry) {
        let kind: SchemaObjectSummary['kind'] = 'table';
        if (rawType === 'V') kind = 'view';
        else if (rawType === 'P' || rawType === 'PC') kind = 'procedure';
        else if (
          rawType === 'FN' ||
          rawType === 'IF' ||
          rawType === 'TF' ||
          rawType === 'FS' ||
          rawType === 'FT' ||
          rawType === 'AF'
        ) {
          kind = 'function';
        }

        entry = {
          schema: schemaName,
          name: objName,
          kind,
          columns: [],
        };
        map.set(key, entry);
      }

      if (colName && (entry.kind === 'table' || entry.kind === 'view')) {
        entry.columns.push({
          name: colName,
          dataType: typeName,
        });
      }
    }

    try {
      const fkReq = pool.request();
      fkReq.arrayRowMode = true;
      const fkRes = await fkReq.query(
        `SELECT
           s.name AS schema_name,
           o.name AS table_name,
           c.name AS col_name,
           rs.name AS ref_schema,
           ro.name AS ref_table,
           rc.name AS ref_col,
           fk.name AS fk_name
         FROM ${dbQ}.sys.foreign_key_columns fkc
         INNER JOIN ${dbQ}.sys.foreign_keys fk ON fk.object_id = fkc.constraint_object_id
         INNER JOIN ${dbQ}.sys.objects o ON o.object_id = fkc.parent_object_id
         INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = o.schema_id
         INNER JOIN ${dbQ}.sys.columns c ON c.object_id = fkc.parent_object_id AND c.column_id = fkc.parent_column_id
         INNER JOIN ${dbQ}.sys.objects ro ON ro.object_id = fkc.referenced_object_id
         INNER JOIN ${dbQ}.sys.schemas rs ON rs.schema_id = ro.schema_id
         INNER JOIN ${dbQ}.sys.columns rc ON rc.object_id = fkc.referenced_object_id AND rc.column_id = fkc.referenced_column_id;`
      );
      for (const row of fkRes.recordsets?.[0] ?? []) {
        const schemaName = String(row[0]);
        const tableName = String(row[1]);
        const colName = String(row[2]);
        const entry = map.get(`${schemaName}.${tableName}`);
        const col = entry?.columns.find((c) => c.name === colName);
        if (col) {
          col.foreignKey = {
            referencedSchema: String(row[3]),
            referencedTable: String(row[4]),
            referencedColumn: String(row[5]),
            constraintName: row[6] !== null && row[6] !== undefined ? String(row[6]) : '',
          };
        }
      }
    } catch {
      // Non-fatal: schema bundle still works without FK edges if metadata query is restricted
    }

    return {
      database: dbName,
      defaultSchema: 'dbo',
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
      return buildTableScript('mssql', schema, name, cols, 'CREATE');
    }
    const pool = await this.getMetadataPool();
    const dbQ = quoteIdentifier('mssql', database);
    const req = pool.request();
    req.arrayRowMode = true;
    req.input('schema', schema);
    req.input('name', name);
    const res = await req.query(
      `SELECT m.definition
       FROM ${dbQ}.sys.sql_modules m
       INNER JOIN ${dbQ}.sys.objects o ON o.object_id = m.object_id
       INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = o.schema_id
       WHERE s.name = @schema AND o.name = @name;`
    );
    const ddl = res.recordsets?.[0]?.[0]?.[0];
    return ddl ? String(ddl) : `-- Definition unavailable for [${schema}].[${name}]`;
  }

  async peekRowByColumn(
    database: string,
    schema: string,
    table: string,
    column: string,
    value: CellValue
  ): Promise<BatchResultSet> {
    const pool = await this.getMetadataPool();
    const qualified = `${quoteIdentifier('mssql', database)}.${quoteIdentifier(
      'mssql',
      schema
    )}.${quoteIdentifier('mssql', table)}`;
    const req = pool.request();
    req.arrayRowMode = true;
    req.input('val', value);
    const started = performance.now();
    const res = await req.query(
      `SELECT TOP (50) * FROM ${qualified} WHERE ${quoteIdentifier('mssql', column)} = @val;`
    );
    const elapsedMs = Math.round(performance.now() - started);
    const rawCols = res.columns?.[0] ?? [];
    const rawRows = res.recordsets?.[0] ?? [];
    const fkMap = this.fkCache.get(`${database}.${schema}.${table}`);

    return {
      index: 0,
      columns: rawCols.map((c) => ({
        name: c.name,
        dataType: extractMssqlTypeName(c),
        foreignKey: fkMap?.get(c.name),
      })),
      rows: rawRows.map((r) => r.map((cell) => serializeCellValue(cell))),
      truncated: false,
      elapsedMs,
      sourceTable: { schema, table },
    };
  }

  async createTabSession(database?: string): Promise<TabSession> {
    const pool = await this.openPool(database, true);
    if (this.profile.authType === 'windows') {
      try {
        await pool.request().query('SET ARITHABORT ON;');
      } catch {
        // Ignore initial session option failure on mock/non-standard endpoints
      }
    }
    let activeReq: MssqlRequestLike | null = null;
    let openTransaction = false;
    let activeDatabase = database || this.profile.database || 'master';

    return {
      async executeBatch(
        sql: string,
        options: BatchExecutionOptions
      ): Promise<BatchExecutionOutput> {
        const req = pool.request() as MssqlRequestLike & { _isBatch?: boolean };
        req.arrayRowMode = true;
        req.stream = true;
        // Force raw execSqlBatch instead of sp_executesql so #temp tables and USE <db>
        // persist across separate F5 runs while keeping result.columns populated.
        req._isBatch = true;
        activeReq = req;

        const cap = options.rowLimit;
        // Cancelling a write or procedure stops it halfway, and can roll back an open transaction
        const canCancelEarly =
          cap !== null &&
          !openTransaction &&
          !isWriteSqlStatement(sql, 'mssql') &&
          extractSqlStatementsWithRanges(sql, 'mssql').length <= 1;
        let limitCancelTriggered = false;
        let streamError: unknown = null;
        const streamedSets: BatchResultSet[] = [];
        const started = performance.now();

        const messages: QueryMessage[] = [];
        req.on('info', (info: { message?: string; lineNumber?: number }) => {
          if (info?.message) {
            messages.push({
              level: 'info',
              text: info.message,
              line: mapErrorLine(info.lineNumber, options.startLine),
              timestamp: new Date().toISOString(),
            });
          }
        });

        req.on('recordset', (rawCols: MssqlColumnInfo[] | Record<string, MssqlColumnInfo>) => {
          const colList = Array.isArray(rawCols) ? rawCols : Object.values(rawCols ?? {});
          streamedSets.push({
            index: streamedSets.length,
            columns: colList.map((c) => ({
              name: c.name,
              dataType: extractMssqlTypeName(c),
            })),
            rows: [],
            truncated: false,
            elapsedMs: 0,
          });
        });

        req.on('row', (rawRow: unknown[] | Record<string, unknown>) => {
          const currentSet = streamedSets[streamedSets.length - 1];
          if (!currentSet) return;
          if (cap !== null && currentSet.rows.length >= cap) {
            currentSet.truncated = true;
            if (canCancelEarly && !limitCancelTriggered) {
              limitCancelTriggered = true;
              try {
                req.cancel();
              } catch {
                // Ignore cancel error if request already completed
              }
            }
            return;
          }
          const cells = Array.isArray(rawRow) ? rawRow : Object.values(rawRow ?? {});
          currentSet.rows.push(cells.map((cell) => serializeCellValue(cell, options.binaryMode)));
        });

        req.on('error', (err: unknown) => {
          const anyErr = err as { code?: string; message?: string };
          if (
            limitCancelTriggered &&
            (anyErr?.code === 'ECANCEL' || /cancel/i.test(anyErr?.message ?? ''))
          ) {
            return;
          }
          streamError = err;
        });

        const resultSets: BatchResultSet[] = [];
        let affectedRows = 0;

        try {
          const res = await req.query(sql);
          const elapsedMs = Math.round(performance.now() - started);

          if (streamError) {
            const anyErr = streamError as { message?: string; lineNumber?: number };
            messages.push({
              level: 'error',
              text: anyErr?.message ?? String(streamError),
              line: mapErrorLine(anyErr?.lineNumber, options.startLine),
              timestamp: new Date().toISOString(),
            });
          } else if (streamedSets.length > 0) {
            for (const s of streamedSets) {
              s.elapsedMs = elapsedMs;
              resultSets.push(s);
            }
          } else {
            // Fallback for non-streaming mock MssqlRequestLike in unit tests
            const sets = res?.recordsets ?? [];
            const colSets = res?.columns ?? [];

            for (let sIdx = 0; sIdx < sets.length; sIdx++) {
              const rawRows = sets[sIdx] ?? [];
              const rawCols = colSets[sIdx] ?? [];
              const truncated = cap !== null && rawRows.length > cap;
              const sliced = cap !== null ? rawRows.slice(0, cap) : rawRows;

              resultSets.push({
                index: resultSets.length,
                columns: rawCols.map((c) => ({
                  name: c.name,
                  dataType: extractMssqlTypeName(c),
                })),
                rows: sliced.map((row) => row.map((cell) => serializeCellValue(cell, options.binaryMode))),
                truncated,
                elapsedMs,
              });
            }
          }

          for (const count of res?.rowsAffected ?? []) {
            if (typeof count === 'number' && count > 0) {
              affectedRows += count;
            }
          }

          if (resultSets.length === 0 && !streamError) {
            messages.push({
              level: 'info',
              text: `Commands completed successfully (${affectedRows} row(s) affected in ${elapsedMs} ms).`,
              timestamp: new Date().toISOString(),
            });
          }
        } catch (err) {
          const anyErr = err as { code?: string; message?: string; lineNumber?: number };
          if (
            limitCancelTriggered &&
            (anyErr?.code === 'ECANCEL' || /cancel/i.test(anyErr?.message ?? ''))
          ) {
            const elapsedMs = Math.round(performance.now() - started);
            for (const s of streamedSets) {
              s.elapsedMs = elapsedMs;
              resultSets.push(s);
            }
          } else {
            messages.push({
              level: 'error',
              text: anyErr?.message ?? String(err),
              line: mapErrorLine(anyErr?.lineNumber, options.startLine),
              timestamp: new Date().toISOString(),
            });
          }
        } finally {
          activeReq = null;
        }

        // Probe pinned session state (transaction depth & current DB after any USE <db>)
        try {
          const probe = pool.request();
          probe.arrayRowMode = true;
          const probeRes = await probe.query('SELECT @@TRANCOUNT AS trancount, DB_NAME() AS dbname;');
          const probeRow = probeRes.recordsets?.[0]?.[0];
          if (probeRow) {
            openTransaction = Number(probeRow[0] ?? 0) > 0;
            if (probeRow[1]) {
              activeDatabase = String(probeRow[1]);
            }
          }
        } catch {
          // Ignore probe errors if session was disconnected
        }

        return {
          resultSets,
          messages,
          affectedRows,
          hasOpenTransaction: openTransaction,
          activeDatabase,
        };
      },

      async cancelCurrent(): Promise<void> {
        if (activeReq) {
          activeReq.cancel();
        }
      },

      hasOpenTransaction(): boolean {
        return openTransaction;
      },

      async rollbackAndClose(): Promise<void> {
        try {
          if (openTransaction) {
            const cleanup = pool.request();
            await cleanup.query('IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;');
          }
        } catch {
          // Ignore rollback failure on closing socket
        } finally {
          openTransaction = false;
          try {
            await pool.close();
          } catch {
            // Ignore close errors when socket is already terminated
          }
        }
      },
    };
  }

  async closePool(): Promise<void> {
    if (this.metadataPool) {
      await this.metadataPool.close();
      this.metadataPool = null;
    }
  }
}
