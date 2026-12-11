import {
  buildDiagnosticQuery,
  buildSchemaTriggersQuery,
  type DiagnosticKind,
} from '../../../shared/db-diagnostics';
import {
  buildObjectCountQuery,
  buildObjectDataQuery,
  quoteIdent,
} from '../../../shared/sql-mutations';
import type {
  ApplyMutationsRequest,
  ApplyMutationsResult,
  BatchResultSet,
  ColumnMeta,
  DbDialect,
  DbVoltApi,
  ObjectDataFetchRequest,
  ObjectDataFetchResult,
  ObjectRowCountRequest,
} from '../../../shared/types';

let transientSeq = 1;
function nextTransientTabId(): string {
  return `__obj_transient_${Date.now()}_${transientSeq++}`;
}

export async function fetchObjectDataWithFallback(
  api: DbVoltApi,
  dialect: DbDialect,
  req: ObjectDataFetchRequest
): Promise<ObjectDataFetchResult> {
  if (typeof api.explorer.fetchObjectData === 'function') {
    return api.explorer.fetchObjectData(req);
  }

  // Fallback when Electron preload has not been restarted yet during Vite HMR
  const metaCols = await api.explorer.listColumns(
    req.connectionId,
    req.database,
    req.schema,
    req.table
  );
  const metaByLower = new Map<string, ColumnMeta>();
  for (const mc of metaCols) {
    metaByLower.set(mc.name.toLowerCase(), mc);
  }

  const sql = buildObjectDataQuery({
    dialect,
    schema: req.schema,
    table: req.table,
    page: req.page,
    pageSize: req.pageSize,
    whereClause: req.whereClause,
    orderByClause: req.orderByClause,
  });

  const tempTabId = nextTransientTabId();
  try {
    const out = await api.query.execute({
      tabId: tempTabId,
      connectionId: req.connectionId,
      database: req.database,
      sql,
      rowLimit: null,
    });
    const errMsg = out.messages.find((m) => m.level === 'error');
    if (errMsg) {
      throw new Error(errMsg.text);
    }

    const firstSet = out.resultSets[0];
    const rawCols = firstSet && firstSet.columns.length > 0 ? firstSet.columns : metaCols;
    const mergedCols: ColumnMeta[] = rawCols.map((c) => {
      const enriched = metaByLower.get(c.name.toLowerCase());
      return enriched ? { ...c, ...enriched, name: c.name } : c;
    });

    return {
      sql,
      columns: mergedCols,
      rows: firstSet?.rows ?? [],
      elapsedMs: out.totalElapsedMs,
    };
  } finally {
    await api.query.closeTabSession(tempTabId).catch(() => undefined);
  }
}

export async function countObjectRowsWithFallback(
  api: DbVoltApi,
  dialect: DbDialect,
  req: ObjectRowCountRequest
): Promise<number> {
  if (typeof api.explorer.countObjectRows === 'function') {
    return api.explorer.countObjectRows(req);
  }

  const sql = buildObjectCountQuery({
    dialect,
    schema: req.schema,
    table: req.table,
    whereClause: req.whereClause,
  });

  const tempTabId = nextTransientTabId();
  try {
    const out = await api.query.execute({
      tabId: tempTabId,
      connectionId: req.connectionId,
      database: req.database,
      sql,
      rowLimit: null,
    });
    const errMsg = out.messages.find((m) => m.level === 'error');
    if (errMsg) {
      throw new Error(errMsg.text);
    }
    const rawVal = out.resultSets[0]?.rows?.[0]?.[0];
    const parsed = Number(rawVal ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  } finally {
    await api.query.closeTabSession(tempTabId).catch(() => undefined);
  }
}

export async function applyObjectMutationsWithFallback(
  api: DbVoltApi,
  dialect: DbDialect,
  req: ApplyMutationsRequest
): Promise<ApplyMutationsResult> {
  if (typeof api.explorer.applyMutations === 'function') {
    return api.explorer.applyMutations(req);
  }

  if (!req.statements || req.statements.length === 0) {
    return { affectedRows: 0, elapsedMs: 0 };
  }

  const tempTabId = nextTransientTabId();
  const useTx = req.transactional !== false;
  const beginSql =
    dialect === 'mssql'
      ? 'BEGIN TRANSACTION;'
      : dialect === 'mysql'
        ? 'START TRANSACTION;'
        : 'BEGIN;';
  const started = performance.now();

  try {
    if (useTx) {
      const beginOut = await api.query.execute({
        tabId: tempTabId,
        connectionId: req.connectionId,
        database: req.database,
        sql: beginSql,
        rowLimit: null,
      });
      const beginErr = beginOut.messages.find((m) => m.level === 'error');
      if (beginErr) throw new Error(beginErr.text);
    }

    let affectedRows = 0;
    for (const stmt of req.statements) {
      const out = await api.query.execute({
        tabId: tempTabId,
        connectionId: req.connectionId,
        database: req.database,
        sql: stmt,
        rowLimit: null,
      });
      const stmtErr = out.messages.find((m) => m.level === 'error');
      if (stmtErr) {
        await api.query.closeTabSession(tempTabId).catch(() => undefined);
        throw new Error(stmtErr.text);
      }
      affectedRows += out.totalAffectedRows;
    }

    if (useTx) {
      const commitOut = await api.query.execute({
        tabId: tempTabId,
        connectionId: req.connectionId,
        database: req.database,
        sql: 'COMMIT;',
        rowLimit: null,
      });
      const commitErr = commitOut.messages.find((m) => m.level === 'error');
      if (commitErr) {
        await api.query.closeTabSession(tempTabId).catch(() => undefined);
        throw new Error(commitErr.text);
      }
    }

    return {
      affectedRows,
      elapsedMs: Math.round((performance.now() - started) * 10) / 10,
    };
  } finally {
    await api.query.closeTabSession(tempTabId).catch(() => undefined);
  }
}

export interface TableIndexInfo {
  name: string;
  columns: string;
  isUnique: boolean;
  isPrimary: boolean;
  type: string;
}

export async function fetchTableIndexesWithFallback(
  api: DbVoltApi,
  dialect: DbDialect,
  args: {
    connectionId: string;
    database: string;
    schema: string;
    table: string;
  }
): Promise<TableIndexInfo[]> {
  const tempTabId = nextTransientTabId();
  const esc = (s: string) => s.replace(/'/g, "''");

  try {
    if (dialect === 'mssql') {
      const dbQ = quoteIdent('mssql', args.database || 'master');
      const sql = `SELECT
        i.name AS index_name,
        i.type_desc AS index_type,
        i.is_unique,
        i.is_primary_key,
        STRING_AGG(c.name, ', ') WITHIN GROUP (ORDER BY ic.key_ordinal) AS col_names
      FROM ${dbQ}.sys.indexes i
      INNER JOIN ${dbQ}.sys.objects o ON o.object_id = i.object_id
      INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = o.schema_id
      INNER JOIN ${dbQ}.sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 0
      INNER JOIN ${dbQ}.sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
      WHERE s.name = N'${esc(args.schema || 'dbo')}'
        AND o.name = N'${esc(args.table)}'
        AND i.name IS NOT NULL
      GROUP BY i.name, i.type_desc, i.is_unique, i.is_primary_key
      ORDER BY i.is_primary_key DESC, i.name ASC;`;

      const out = await api.query.execute({
        tabId: tempTabId,
        connectionId: args.connectionId,
        database: args.database,
        sql,
        rowLimit: null,
      });
      const rows = out.resultSets[0]?.rows ?? [];
      return rows.map((r) => ({
        name: String(r[0] ?? ''),
        type: String(r[1] ?? 'INDEX'),
        isUnique: Boolean(r[2]),
        isPrimary: Boolean(r[3]),
        columns: String(r[4] ?? ''),
      }));
    }

    if (dialect === 'postgres') {
      const sql = `SELECT
        i.relname AS index_name,
        am.amname AS index_type,
        ix.indisunique AS is_unique,
        ix.indisprimary AS is_primary,
        string_agg(a.attname, ', ' ORDER BY k.ord) AS col_names
      FROM pg_catalog.pg_index ix
      INNER JOIN pg_catalog.pg_class t ON t.oid = ix.indrelid
      INNER JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
      INNER JOIN pg_catalog.pg_class i ON i.oid = ix.indexrelid
      INNER JOIN pg_catalog.pg_am am ON am.oid = i.relam
      CROSS JOIN LATERAL unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
      INNER JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
      WHERE n.nspname = '${esc(args.schema || 'public')}'
        AND t.relname = '${esc(args.table)}'
      GROUP BY i.relname, am.amname, ix.indisunique, ix.indisprimary
      ORDER BY ix.indisprimary DESC, i.relname ASC;`;

      const out = await api.query.execute({
        tabId: tempTabId,
        connectionId: args.connectionId,
        database: args.database,
        sql,
        rowLimit: null,
      });
      const rows = out.resultSets[0]?.rows ?? [];
      return rows.map((r) => ({
        name: String(r[0] ?? ''),
        type: String(r[1] ?? 'btree').toUpperCase(),
        isUnique: Boolean(r[2]),
        isPrimary: Boolean(r[3]),
        columns: String(r[4] ?? ''),
      }));
    }

    if (dialect === 'mysql') {
      const target = `${quoteIdent('mysql', args.database)}.${quoteIdent('mysql', args.table)}`;
      const out = await api.query.execute({
        tabId: tempTabId,
        connectionId: args.connectionId,
        database: args.database,
        sql: `SHOW INDEX FROM ${target};`,
        rowLimit: null,
      });
      const rs = out.resultSets[0];
      if (!rs) return [];
      const idxNamePos = rs.columns.findIndex((c) => c.name.toLowerCase() === 'key_name');
      const nonUniqPos = rs.columns.findIndex((c) => c.name.toLowerCase() === 'non_unique');
      const colNamePos = rs.columns.findIndex((c) => c.name.toLowerCase() === 'column_name');
      const typePos = rs.columns.findIndex((c) => c.name.toLowerCase() === 'index_type');

      const grouped = new Map<string, TableIndexInfo>();
      for (const r of rs.rows) {
        const keyName = String(r[idxNamePos] ?? '');
        const colName = String(r[colNamePos] ?? '');
        const nonUnique = Number(r[nonUniqPos] ?? 1) === 1;
        const idxType = String(r[typePos] ?? 'BTREE');
        const existing = grouped.get(keyName);
        if (existing) {
          existing.columns = `${existing.columns}, ${colName}`;
        } else {
          grouped.set(keyName, {
            name: keyName,
            columns: colName,
            isPrimary: keyName.toUpperCase() === 'PRIMARY',
            isUnique: !nonUnique,
            type: idxType,
          });
        }
      }
      return [...grouped.values()];
    }

    // SQLite
    const quotedTbl = quoteIdent('sqlite', args.table);
    const out = await api.query.execute({
      tabId: tempTabId,
      connectionId: args.connectionId,
      database: 'main',
      sql: `PRAGMA index_list(${quotedTbl});`,
      rowLimit: null,
    });
    const rs = out.resultSets[0];
    if (!rs) return [];
    const namePos = rs.columns.findIndex((c) => c.name === 'name');
    const uniqPos = rs.columns.findIndex((c) => c.name === 'unique');
    const origPos = rs.columns.findIndex((c) => c.name === 'origin');

    const infos: TableIndexInfo[] = [];
    for (const r of rs.rows) {
      const idxName = String(r[namePos] ?? '');
      const colOut = await api.query.execute({
        tabId: tempTabId,
        connectionId: args.connectionId,
        database: 'main',
        sql: `PRAGMA index_info(${quoteIdent('sqlite', idxName)});`,
        rowLimit: null,
      });
      const colRs = colOut.resultSets[0];
      const cNameIdx = colRs?.columns.findIndex((c) => c.name === 'name') ?? 2;
      const colNames = (colRs?.rows ?? []).map((cr) => String(cr[cNameIdx] ?? '')).join(', ');

      infos.push({
        name: idxName,
        columns: colNames,
        isUnique: Number(r[uniqPos] ?? 0) === 1,
        isPrimary: String(r[origPos] ?? '') === 'pk',
        type: 'BTREE',
      });
    }
    return infos;
  } catch {
    return [];
  } finally {
    await api.query.closeTabSession(tempTabId).catch(() => undefined);
  }
}

export interface SchemaTriggerInfo {
  name: string;
  tableName: string;
  status: string;
  ddl: string;
}

export interface TableConstraintInfo {
  name: string;
  kind: 'PRIMARY KEY' | 'FOREIGN KEY' | 'UNIQUE' | 'CHECK' | 'DEFAULT';
  definition: string;
}

export async function fetchTableConstraintsWithFallback(
  api: DbVoltApi,
  dialect: DbDialect,
  args: {
    connectionId: string;
    database: string;
    schema: string;
    table: string;
  }
): Promise<TableConstraintInfo[]> {
  const tempTabId = nextTransientTabId();
  const esc = (s: string) => s.replace(/'/g, "''");

  try {
    if (dialect === 'mssql') {
      const dbQ = quoteIdent('mssql', args.database || 'master');
      const schEsc = esc(args.schema || 'dbo');
      const tblEsc = esc(args.table);
      const sql = `
        SELECT kc.name, CASE WHEN kc.type = 'PK' THEN 'PRIMARY KEY' ELSE 'UNIQUE' END AS kind,
               ISNULL(STRING_AGG(c.name, ', ') WITHIN GROUP (ORDER BY ic.key_ordinal), '') AS def_text
        FROM ${dbQ}.sys.key_constraints kc
        INNER JOIN ${dbQ}.sys.objects o ON o.object_id = kc.parent_object_id
        INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = o.schema_id
        LEFT JOIN ${dbQ}.sys.index_columns ic ON ic.object_id = o.object_id AND ic.index_id = kc.unique_index_id AND ic.is_included_column = 0
        LEFT JOIN ${dbQ}.sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
        WHERE s.name = N'${schEsc}' AND o.name = N'${tblEsc}'
        GROUP BY kc.name, kc.type
        UNION ALL
        SELECT fk.name, 'FOREIGN KEY' AS kind,
               CONCAT(OBJECT_SCHEMA_NAME(fk.referenced_object_id, DB_ID(N'${esc(args.database || 'master')}')), '.', OBJECT_NAME(fk.referenced_object_id, DB_ID(N'${esc(args.database || 'master')}'))) AS def_text
        FROM ${dbQ}.sys.foreign_keys fk
        INNER JOIN ${dbQ}.sys.objects o ON o.object_id = fk.parent_object_id
        INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = o.schema_id
        WHERE s.name = N'${schEsc}' AND o.name = N'${tblEsc}'
        UNION ALL
        SELECT cc.name, 'CHECK' AS kind, cc.definition AS def_text
        FROM ${dbQ}.sys.check_constraints cc
        INNER JOIN ${dbQ}.sys.objects o ON o.object_id = cc.parent_object_id
        INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = o.schema_id
        WHERE s.name = N'${schEsc}' AND o.name = N'${tblEsc}'
        UNION ALL
        SELECT dc.name, 'DEFAULT' AS kind, CONCAT(c.name, ' = ', dc.definition) AS def_text
        FROM ${dbQ}.sys.default_constraints dc
        INNER JOIN ${dbQ}.sys.objects o ON o.object_id = dc.parent_object_id
        INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = o.schema_id
        INNER JOIN ${dbQ}.sys.columns c ON c.object_id = o.object_id AND c.column_id = dc.parent_column_id
        WHERE s.name = N'${schEsc}' AND o.name = N'${tblEsc}'
        ORDER BY kind ASC, name ASC;
      `;
      const out = await api.query.execute({
        tabId: tempTabId,
        connectionId: args.connectionId,
        database: args.database,
        sql,
        rowLimit: null,
      });
      return (out.resultSets[0]?.rows ?? []).map((r) => ({
        name: String(r[0] ?? ''),
        kind: (String(r[1] ?? 'CHECK').toUpperCase() as TableConstraintInfo['kind']),
        definition: String(r[2] ?? ''),
      }));
    }

    if (dialect === 'postgres') {
      const sql = `
        SELECT con.conname,
               CASE con.contype
                 WHEN 'p' THEN 'PRIMARY KEY'
                 WHEN 'f' THEN 'FOREIGN KEY'
                 WHEN 'u' THEN 'UNIQUE'
                 ELSE 'CHECK'
               END AS kind,
               pg_get_constraintdef(con.oid) AS def_text
        FROM pg_constraint con
        INNER JOIN pg_class rel ON rel.oid = con.conrelid
        INNER JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        WHERE nsp.nspname = '${esc(args.schema || 'public')}'
          AND rel.relname = '${esc(args.table)}'
          AND con.contype IN ('p', 'f', 'u', 'c')
        ORDER BY kind ASC, con.conname ASC;
      `;
      const out = await api.query.execute({
        tabId: tempTabId,
        connectionId: args.connectionId,
        database: args.database,
        sql,
        rowLimit: null,
      });
      return (out.resultSets[0]?.rows ?? []).map((r) => ({
        name: String(r[0] ?? ''),
        kind: (String(r[1] ?? 'CHECK').toUpperCase() as TableConstraintInfo['kind']),
        definition: String(r[2] ?? ''),
      }));
    }

    if (dialect === 'mysql') {
      const dbEsc = esc(args.database || args.schema);
      const tblEsc = esc(args.table);
      const sql = `
        SELECT tc.CONSTRAINT_NAME, tc.CONSTRAINT_TYPE,
               COALESCE(GROUP_CONCAT(kcu.COLUMN_NAME ORDER BY kcu.ORDINAL_POSITION SEPARATOR ', '), '') AS cols
        FROM information_schema.TABLE_CONSTRAINTS tc
        LEFT JOIN information_schema.KEY_COLUMN_USAGE kcu
          ON kcu.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA
          AND kcu.TABLE_NAME = tc.TABLE_NAME
          AND kcu.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
        WHERE tc.TABLE_SCHEMA = '${dbEsc}' AND tc.TABLE_NAME = '${tblEsc}'
        GROUP BY tc.CONSTRAINT_NAME, tc.CONSTRAINT_TYPE
        ORDER BY tc.CONSTRAINT_TYPE ASC, tc.CONSTRAINT_NAME ASC;
      `;
      const out = await api.query.execute({
        tabId: tempTabId,
        connectionId: args.connectionId,
        database: args.database,
        sql,
        rowLimit: null,
      });
      return (out.resultSets[0]?.rows ?? []).map((r) => ({
        name: String(r[0] ?? ''),
        kind: (String(r[1] ?? 'CHECK').toUpperCase() as TableConstraintInfo['kind']),
        definition: String(r[2] ?? ''),
      }));
    }

    // SQLite: inspect sqlite_master DDL for CHECK / UNIQUE / PK / FK
    const tblEsc = esc(args.table);
    const out = await api.query.execute({
      tabId: tempTabId,
      connectionId: args.connectionId,
      database: args.database,
      sql: `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = '${tblEsc}';`,
      rowLimit: 10,
    });
    const ddl = String(out.resultSets[0]?.rows[0]?.[0] ?? '');
    const results: TableConstraintInfo[] = [];
    if (/\bPRIMARY\s+KEY\b/i.test(ddl)) {
      results.push({ name: `PK_${args.table}`, kind: 'PRIMARY KEY', definition: 'PRIMARY KEY' });
    }
    const checkRe = /\bCHECK\s*\(([^)]+)\)/gi;
    let cm: RegExpExecArray | null;
    let cIdx = 1;
    while ((cm = checkRe.exec(ddl)) !== null) {
      results.push({ name: `CK_${args.table}_${cIdx++}`, kind: 'CHECK', definition: cm[0] });
    }
    return results;
  } catch {
    return [];
  } finally {
    await api.query.closeTabSession(tempTabId).catch(() => undefined);
  }
}

export async function fetchSchemaTriggersWithFallback(
  api: DbVoltApi,
  dialect: DbDialect,
  args: {
    connectionId: string;
    database: string;
    schema: string;
  }
): Promise<SchemaTriggerInfo[]> {
  const tempTabId = nextTransientTabId();
  const sql = buildSchemaTriggersQuery(dialect, args.database, args.schema);
  try {
    const out = await api.query.execute({
      tabId: tempTabId,
      connectionId: args.connectionId,
      database: args.database,
      sql,
      rowLimit: null,
    });
    const rows = out.resultSets[0]?.rows ?? [];
    return rows.map((r) => ({
      name: String(r[0] ?? ''),
      tableName: String(r[1] ?? ''),
      status: String(r[2] ?? ''),
      ddl: String(r[3] ?? ''),
    }));
  } catch {
    return [];
  } finally {
    await api.query.closeTabSession(tempTabId).catch(() => undefined);
  }
}

export async function fetchDiagnosticResultWithFallback(
  api: DbVoltApi,
  dialect: DbDialect,
  args: {
    connectionId: string;
    database: string;
    kind: DiagnosticKind;
  }
): Promise<{ sql: string; resultSet: BatchResultSet | null; elapsedMs: number }> {
  const tempTabId = nextTransientTabId();
  const sql = buildDiagnosticQuery({
    dialect,
    kind: args.kind,
    database: args.database,
  });

  try {
    const out = await api.query.execute({
      tabId: tempTabId,
      connectionId: args.connectionId,
      database: args.database || undefined,
      sql,
      rowLimit: 1000,
    });
    const errMsg = out.messages.find((m) => m.level === 'error');
    if (errMsg) {
      throw new Error(errMsg.text);
    }
    return {
      sql,
      resultSet: out.resultSets[0] ?? null,
      elapsedMs: out.totalElapsedMs,
    };
  } finally {
    await api.query.closeTabSession(tempTabId).catch(() => undefined);
  }
}
