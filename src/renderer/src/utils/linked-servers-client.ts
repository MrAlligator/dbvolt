import {
  buildListLinkedCatalogsQuery,
  buildListLinkedObjectsQuery,
  buildListLinkedServersQuery,
  buildTestLinkedServerQuery,
  LINKED_DEFAULT_CATALOG_SENTINEL,
  parseLinkedCatalogsRows,
  parseLinkedObjectsRows,
  parseLinkedServersRows,
  parseOleDbProvidersRows,
  type LinkedObjectSummary,
  type LinkedServerInfo,
} from '../../../shared/linked-servers';
import type { BatchResultSet, DbDialect, DbVoltApi } from '../../../shared/types';

let linkedTransientSeq = 1;
function nextLinkedTransientTabId(): string {
  return `__linked_transient_${Date.now()}_${linkedTransientSeq++}`;
}

async function runTransientLinkedQuery(
  api: DbVoltApi,
  connectionId: string,
  database: string,
  sql: string
): Promise<BatchResultSet | null> {
  const tempTabId = nextLinkedTransientTabId();
  try {
    const out = await api.query.execute({
      tabId: tempTabId,
      connectionId,
      database: database || undefined,
      sql,
      rowLimit: null,
    });
    const errMsg = out.messages.find((m) => m.level === 'error');
    if (errMsg) {
      throw new Error(errMsg.text);
    }
    return out.resultSets[0] ?? null;
  } finally {
    await api.query.closeTabSession(tempTabId).catch(() => undefined);
  }
}

export async function fetchLinkedServers(
  api: DbVoltApi,
  connectionId: string,
  dialect: DbDialect,
  database: string
): Promise<LinkedServerInfo[]> {
  const sql = buildListLinkedServersQuery(dialect);
  const firstSet = await runTransientLinkedQuery(api, connectionId, database, sql);
  if (!firstSet) return [];
  return parseLinkedServersRows(dialect, firstSet.columns, firstSet.rows);
}

export async function fetchLinkedCatalogs(
  api: DbVoltApi,
  connectionId: string,
  dialect: DbDialect,
  database: string,
  serverName: string
): Promise<string[]> {
  if (dialect !== 'mssql') {
    return [LINKED_DEFAULT_CATALOG_SENTINEL];
  }
  const sql = buildListLinkedCatalogsQuery(dialect, serverName);
  try {
    const firstSet = await runTransientLinkedQuery(api, connectionId, database, sql);
    const catalogs = firstSet ? parseLinkedCatalogsRows(firstSet.columns, firstSet.rows) : [];
    return catalogs.length > 0 ? catalogs : [LINKED_DEFAULT_CATALOG_SENTINEL];
  } catch {
    // Non-catalog OLE DB providers (Excel, Access, single-schema ODBC) may reject sp_catalogs;
    // gracefully fall back to the default catalog sentinel so sp_tables_ex can still list tables.
    return [LINKED_DEFAULT_CATALOG_SENTINEL];
  }
}

export async function fetchLinkedObjects(
  api: DbVoltApi,
  connectionId: string,
  dialect: DbDialect,
  database: string,
  serverName: string,
  catalog: string
): Promise<LinkedObjectSummary[]> {
  const sql = buildListLinkedObjectsQuery(dialect, serverName, catalog);
  const firstSet = await runTransientLinkedQuery(api, connectionId, database, sql);
  if (!firstSet) return [];
  return parseLinkedObjectsRows(dialect, firstSet.columns, firstSet.rows, catalog);
}

export async function testLinkedServerReachability(
  api: DbVoltApi,
  connectionId: string,
  database: string,
  serverName: string
): Promise<void> {
  const sql = buildTestLinkedServerQuery(serverName);
  await runTransientLinkedQuery(api, connectionId, database, sql);
}

export async function fetchInstalledOleDbProviders(
  api: DbVoltApi,
  connectionId: string,
  database: string
): Promise<string[]> {
  try {
    const firstSet = await runTransientLinkedQuery(
      api,
      connectionId,
      database || 'master',
      'EXEC master.dbo.sp_enum_oledb_providers;'
    );
    if (!firstSet) return [];
    return parseOleDbProvidersRows(firstSet.columns, firstSet.rows);
  } catch {
    return [];
  }
}

export async function executeLinkedServerStatements(
  api: DbVoltApi,
  connectionId: string,
  database: string,
  statements: string[]
): Promise<void> {
  const tempTabId = nextLinkedTransientTabId();
  try {
    for (const stmt of statements) {
      if (!stmt.trim()) continue;
      const out = await api.query.execute({
        tabId: tempTabId,
        connectionId,
        database: database || undefined,
        sql: stmt,
        rowLimit: null,
      });
      const errMsg = out.messages.find((m) => m.level === 'error');
      if (errMsg) {
        throw new Error(errMsg.text);
      }
    }
  } finally {
    await api.query.closeTabSession(tempTabId).catch(() => undefined);
  }
}
