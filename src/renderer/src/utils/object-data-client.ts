import {
  buildObjectCountQuery,
  buildObjectDataQuery,
} from '../../../shared/sql-mutations';
import type {
  ApplyMutationsRequest,
  ApplyMutationsResult,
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
