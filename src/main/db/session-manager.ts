import { normalizeExplainResult, type ExplainPlanResult } from '../../shared/explain-plan';
import { isWriteSqlStatement } from '../../shared/sql-safety';
import type {
  BatchResultSet,
  ConnectionInput,
  ConnectionProfile,
  DbDialect,
  QueryExecutionRequest,
  QueryExecutionResult,
  QueryMessage,
} from '../../shared/types';
import { splitSqlBatches } from '../sql/batch-lexer';
import { quoteIdentifier } from '../sql/ddl-scripter';
import type { ConfigStore } from '../store/config-store';
import type { DatabaseDriver, TabSession } from './driver';
import { MssqlDriver } from './mssql-driver';
import { MysqlDriver } from './mysql-driver';
import { OracleDriver } from './oracle-driver';
import { MongoDbDriver } from './mongodb-driver';
import { ClickHouseDriver } from './clickhouse-driver';
import { DuckDbDriver } from './duckdb-driver';
import { OdbcDriver } from './odbc-driver';
import { PostgresDriver } from './postgres-driver';
import { SqliteDriver } from './sqlite-driver';
import { openSshTunnel, type ActiveSshTunnel } from './ssh-tunnel';

interface PinnedTabEntry {
  connectionId: string;
  dialect: DbDialect;
  database: string;
  session: TabSession;
  cancelRequested: boolean;
}

function defaultDriverFactory(profile: ConnectionProfile, password?: string): DatabaseDriver {
  switch (profile.dialect) {
    case 'mssql':
      return new MssqlDriver(profile, password);
    case 'postgres':
      return new PostgresDriver(profile, password);
    case 'mysql':
      return new MysqlDriver(profile, password);
    case 'sqlite':
      return new SqliteDriver(profile);
    case 'oracle':
      return new OracleDriver(profile, password);
    case 'mongodb':
      return new MongoDbDriver(profile, password);
    case 'clickhouse':
      return new ClickHouseDriver(profile, password);
    case 'duckdb':
      return new DuckDbDriver(profile);
    case 'odbc':
      return new OdbcDriver(profile, password);
  }
}

function extractSimpleFromTable(
  sql: string,
  dialect: DbDialect,
  fallbackSchema: string
): { schema: string; table: string } | null {
  // Avoid matching multi-table JOIN queries so FK attribution stays unambiguous
  if (/\bJOIN\b/i.test(sql)) {
    return null;
  }
  const ident = `(?:\\[[^\\]]+\\]|"[^"]+"|\`[^\`]+\`|[A-Za-z_][A-Za-z0-9_$]*)`;
  const re = new RegExp(`\\bFROM\\s+(${ident})(?:\\s*\\.\\s*(${ident}))?`, 'i');
  const match = re.exec(sql);
  if (!match) return null;

  const stripQuotes = (raw: string): string => {
    if (
      (raw.startsWith('[') && raw.endsWith(']')) ||
      (raw.startsWith('"') && raw.endsWith('"')) ||
      (raw.startsWith('`') && raw.endsWith('`'))
    ) {
      return raw.slice(1, -1);
    }
    return raw;
  };

  if (match[2]) {
    return {
      schema: stripQuotes(match[1]),
      table: stripQuotes(match[2]),
    };
  }
  return {
    schema: dialect === 'mssql' ? 'dbo' : dialect === 'postgres' ? 'public' : fallbackSchema,
    table: stripQuotes(match[1]),
  };
}

const DEAD_LINK_CLOSE_MS = 3000;

/** Closing over a dead link can wait forever for a reply; give up after a moment. */
async function settleQuickly(work: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    work.catch(() => undefined),
    new Promise((resolve) => {
      timer = setTimeout(resolve, DEAD_LINK_CLOSE_MS);
    }),
  ]);
  clearTimeout(timer);
}

export class SessionManager {
  private readonly metadataDrivers = new Map<string, DatabaseDriver>();
  private readonly tabSessions = new Map<string, PinnedTabEntry>();
  private readonly sshTunnels = new Map<string, ActiveSshTunnel>();
  private readonly openingDrivers = new Map<string, Promise<DatabaseDriver>>();
  /** Tabs whose open transaction was lost with the SSH tunnel and that must be told so. */
  private readonly tabsWithLostTransaction = new Set<string>();
  private readonly driverFactory: (profile: ConnectionProfile, password?: string) => DatabaseDriver;

  constructor(
    private readonly store: ConfigStore,
    driverFactory?: (profile: ConnectionProfile, password?: string) => DatabaseDriver,
    private readonly openTunnel: typeof openSshTunnel = openSshTunnel
  ) {
    this.driverFactory = driverFactory ?? defaultDriverFactory;
  }

  async testConnectionInput(input: ConnectionInput): Promise<{ ok: true; serverVersion: string }> {
    let password = input.password;
    if (!password && input.keepExistingPassword && input.id) {
      password = this.store.getDecryptedPassword(input.id);
    }

    const tempProfile: ConnectionProfile = {
      id: input.id ?? 'ephemeral-test',
      name: input.name,
      dialect: input.dialect,
      host: input.host,
      port: input.port,
      database: input.database,
      username: input.username,
      domain: input.domain,
      authType: input.authType,
      ssl: input.ssl,
      sslCaCert: input.sslCaCert,
      sslRejectUnauthorized: input.sslRejectUnauthorized,
      sshEnabled: input.sshEnabled,
      sshHost: input.sshHost,
      sshPort: input.sshPort,
      sshUsername: input.sshUsername,
      sshKeyPath: input.sshKeyPath,
      sqlitePath: input.sqlitePath,
      readOnly: input.readOnly,
      hasPassword: Boolean(password),
      color: input.color,
      updatedAt: new Date().toISOString(),
    };

    let tunnel: ActiveSshTunnel | null = null;
    let effectiveProfile = tempProfile;
    if (tempProfile.sshEnabled && tempProfile.dialect !== 'sqlite') {
      tunnel = await this.openTunnel(tempProfile);
      effectiveProfile = { ...tempProfile, host: '127.0.0.1', port: tunnel.localPort };
    }

    const driver = this.driverFactory(effectiveProfile, password);
    try {
      return await driver.testConnection();
    } finally {
      await driver.closePool();
      if (tunnel) {
        await tunnel.close();
      }
    }
  }

  /** Returns the shared driver, reconnecting first if its SSH tunnel has died. */
  async getMetadataDriver(connectionId: string): Promise<DatabaseDriver> {
    const opening = this.openingDrivers.get(connectionId);
    if (opening) return opening;

    const tunnel = this.sshTunnels.get(connectionId);
    const tunnelDied = tunnel !== undefined && !tunnel.isAlive();
    const existing = this.metadataDrivers.get(connectionId);
    if (existing && !tunnelDied) {
      return existing;
    }

    const work = (async () => {
      if (tunnelDied) await this.dropDeadConnection(connectionId);
      return this.openMetadataDriver(connectionId);
    })();
    this.openingDrivers.set(connectionId, work);
    try {
      return await work;
    } finally {
      this.openingDrivers.delete(connectionId);
    }
  }

  private async dropDeadConnection(connectionId: string): Promise<void> {
    const driver = this.metadataDrivers.get(connectionId);
    this.metadataDrivers.delete(connectionId);
    this.sshTunnels.delete(connectionId);

    const closing: Promise<void>[] = [];
    for (const [tabId, entry] of [...this.tabSessions]) {
      if (entry.connectionId !== connectionId) continue;
      if (entry.session.hasOpenTransaction()) this.tabsWithLostTransaction.add(tabId);
      this.tabSessions.delete(tabId);
      closing.push(settleQuickly(entry.session.rollbackAndClose()));
    }
    await Promise.all(closing);
    if (driver) await settleQuickly(driver.closePool());
  }

  private async openMetadataDriver(connectionId: string): Promise<DatabaseDriver> {
    const { profile, password } = this.store.getConnectionWithSecret(connectionId);
    let effectiveProfile = profile;
    if (profile.sshEnabled && profile.dialect !== 'sqlite') {
      let tunnel = this.sshTunnels.get(connectionId);
      if (!tunnel) {
        tunnel = await this.openTunnel(profile);
        this.sshTunnels.set(connectionId, tunnel);
      }
      effectiveProfile = { ...profile, host: '127.0.0.1', port: tunnel.localPort };
    }
    const driver = this.driverFactory(effectiveProfile, password);
    this.metadataDrivers.set(connectionId, driver);
    return driver;
  }

  private async ensurePinnedTabSession(
    tabId: string,
    connectionId: string,
    requestedDb?: string
  ): Promise<{ entry: PinnedTabEntry; profile: ConnectionProfile; metaDriver: DatabaseDriver }> {
    const { profile } = this.store.getConnectionWithSecret(connectionId);
    const metaDriver = await this.getMetadataDriver(connectionId);
    // Running the statement on the new session would commit it outside the lost transaction
    if (this.tabsWithLostTransaction.delete(tabId)) {
      throw new Error(
        'The SSH tunnel was disconnected, so the open transaction was lost and its changes were rolled back. The connection is back. Nothing was run; start the transaction again.'
      );
    }
    const targetDb =
      requestedDb !== undefined
        ? requestedDb
        : profile.database || (profile.dialect === 'sqlite' ? 'main' : '');

    const existing = this.tabSessions.get(tabId);
    if (existing) {
      const connectionChanged = existing.connectionId !== connectionId;
      const pgDbChanged =
        existing.dialect === 'postgres' &&
        Boolean(requestedDb) &&
        existing.database.toLowerCase() !== targetDb.toLowerCase();

      if (!connectionChanged && !pgDbChanged) {
        if (
          (existing.dialect === 'mssql' || existing.dialect === 'mysql') &&
          requestedDb &&
          existing.database !== requestedDb
        ) {
          await existing.session.executeBatch(
            `USE ${quoteIdentifier(existing.dialect, requestedDb)};`,
            { rowLimit: 1000, startLine: 1 }
          );
          existing.database = requestedDb;
        }
        return { entry: existing, profile, metaDriver };
      }

      await existing.session.rollbackAndClose();
      this.tabSessions.delete(tabId);
    }

    const session = await metaDriver.createTabSession(targetDb || undefined);
    const entry: PinnedTabEntry = {
      connectionId,
      dialect: profile.dialect,
      database: targetDb,
      session,
      cancelRequested: false,
    };
    this.tabSessions.set(tabId, entry);
    return { entry, profile, metaDriver };
  }

  /** `allowOnReadOnly` is for app-built statements such as BACKUP, never for user SQL. */
  async executeTabQuery(
    req: QueryExecutionRequest,
    opts: { allowOnReadOnly?: boolean } = {}
  ): Promise<QueryExecutionResult> {
    const overallStarted = performance.now();
    const { entry, profile, metaDriver } = await this.ensurePinnedTabSession(
      req.tabId,
      req.connectionId,
      req.database
    );
    if (profile.readOnly && !opts.allowOnReadOnly && isWriteSqlStatement(req.sql, profile.dialect)) {
      throw new Error(
        `Connection "${profile.name}" is marked Read-Only. Write/DDL statements are blocked.`
      );
    }
    entry.cancelRequested = false;

    const batches = splitSqlBatches(req.sql, profile.dialect, req.selectionStartLine ?? 1);
    const allResultSets: BatchResultSet[] = [];
    const allMessages: QueryMessage[] = [];
    let totalAffectedRows = 0;
    let timedOut = false;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    if (req.queryTimeoutMs && req.queryTimeoutMs > 0) {
      timeoutHandle = setTimeout(() => {
        timedOut = true;
        entry.cancelRequested = true;
        void entry.session.cancelCurrent().catch(() => undefined);
      }, req.queryTimeoutMs);
    }

    try {
    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      const batch = batches[bIdx];
      let encounteredError = false;

      for (let rep = 0; rep < batch.repeatCount; rep++) {
        if (entry.cancelRequested) {
          break;
        }

        const out = await entry.session.executeBatch(batch.text, {
          rowLimit: req.rowLimit,
          startLine: batch.startLine,
        });

        if (out.activeDatabase) {
          entry.database = out.activeDatabase;
        }

        const sourceRef =
          profile.dialect !== 'sqlite'
            ? extractSimpleFromTable(batch.text, profile.dialect, entry.database)
            : null;
        let sourceColsMap: Map<string, { isPrimaryKey?: boolean; foreignKey?: BatchResultSet['columns'][number]['foreignKey'] }> | null =
          null;

        if (sourceRef && out.resultSets.length === 1) {
          try {
            const cols = await metaDriver.listColumns(
              entry.database,
              sourceRef.schema,
              sourceRef.table
            );
            if (cols.length > 0) {
              sourceColsMap = new Map(
                cols.map((c) => [
                  c.name.toLowerCase(),
                  { isPrimaryKey: c.isPrimaryKey, foreignKey: c.foreignKey },
                ])
              );
            }
          } catch {
            // Non-fatal metadata enrichment skip
          }
        }

        for (const rs of out.resultSets) {
          const enrichedCols = sourceColsMap
            ? rs.columns.map((c) => {
                const match = sourceColsMap?.get(c.name.toLowerCase());
                return match
                  ? {
                      ...c,
                      isPrimaryKey: c.isPrimaryKey ?? match.isPrimaryKey,
                      foreignKey: c.foreignKey ?? match.foreignKey,
                    }
                  : c;
              })
            : rs.columns;

          allResultSets.push({
            ...rs,
            index: allResultSets.length,
            columns: enrichedCols,
            executedSql: rs.executedSql ?? batch.text,
            sourceTable: rs.sourceTable ?? sourceRef ?? undefined,
          });
        }

        for (const msg of out.messages) {
          allMessages.push({
            ...msg,
            batchIndex: bIdx,
          });
          if (msg.level === 'error') {
            encounteredError = true;
          }
        }

        totalAffectedRows += out.affectedRows;

        if (encounteredError) {
          break;
        }
      }

      if (entry.cancelRequested || encounteredError) {
        break;
      }
    }
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }

    if (timedOut && req.queryTimeoutMs) {
      allMessages.push({
        level: 'error',
        text: `Query execution timed out after ${Math.round(req.queryTimeoutMs / 1000)}s.`,
        timestamp: new Date().toISOString(),
      });
    } else if (entry.cancelRequested) {
      allMessages.push({
        level: 'warning',
        text: 'Query execution cancelled by user.',
        timestamp: new Date().toISOString(),
      });
    }

    return {
      resultSets: allResultSets,
      messages: allMessages,
      totalAffectedRows,
      totalElapsedMs: Math.round(performance.now() - overallStarted),
      hasOpenTransaction: entry.session.hasOpenTransaction(),
      activeDatabase: entry.database,
      cancelled: entry.cancelRequested,
    };
  }

  async cancelTabQuery(tabId: string): Promise<void> {
    const entry = this.tabSessions.get(tabId);
    if (!entry) return;
    entry.cancelRequested = true;
    await entry.session.cancelCurrent();
  }

  getTabTransactionState(tabId: string): boolean {
    return this.tabSessions.get(tabId)?.session.hasOpenTransaction() ?? false;
  }

  getOpenTransactionTabIds(): string[] {
    const ids: string[] = [];
    for (const [tabId, entry] of this.tabSessions) {
      if (entry.session.hasOpenTransaction()) {
        ids.push(tabId);
      }
    }
    return ids;
  }

  async closeTabSession(tabId: string): Promise<void> {
    this.tabsWithLostTransaction.delete(tabId);
    const entry = this.tabSessions.get(tabId);
    if (!entry) return;
    this.tabSessions.delete(tabId);
    await entry.session.rollbackAndClose();
  }

  async explainQuery(req: {
    connectionId: string;
    database?: string;
    sql: string;
  }): Promise<ExplainPlanResult> {
    const started = performance.now();
    const { profile } = this.store.getConnectionWithSecret(req.connectionId);
    // EXPLAIN only covers the first statement; the database would execute the rest for real
    if (splitSqlBatches(req.sql, profile.dialect).length > 1) {
      throw new Error('Explain Plan works on one statement at a time. Select a single statement first.');
    }
    const metaDriver = await this.getMetadataDriver(req.connectionId);
    const targetDb =
      req.database !== undefined
        ? req.database
        : profile.database || (profile.dialect === 'sqlite' ? 'main' : '');

    const session = await metaDriver.createTabSession(targetDb || undefined);
    try {
      const cleanSql = req.sql.trim().replace(/;\s*$/, '');
      if (profile.dialect === 'mssql') {
        await session.executeBatch('SET SHOWPLAN_XML ON;', { rowLimit: 100, startLine: 1 });
        const out = await session.executeBatch(cleanSql, { rowLimit: 100, startLine: 1 });
        const errMsg = out.messages.find((m) => m.level === 'error');
        if (errMsg) {
          throw new Error(errMsg.text);
        }
        const xmlRaw = String(out.resultSets[0]?.rows[0]?.[0] ?? '');
        return normalizeExplainResult(
          'mssql',
          xmlRaw,
          Math.round(performance.now() - started)
        );
      }

      if (profile.dialect === 'postgres') {
        const out = await session.executeBatch(`EXPLAIN (FORMAT JSON) ${cleanSql}`, {
          rowLimit: 100,
          startLine: 1,
        });
        const errMsg = out.messages.find((m) => m.level === 'error');
        if (errMsg) {
          throw new Error(errMsg.text);
        }
        const rawCell = out.resultSets[0]?.rows[0]?.[0];
        const jsonText =
          typeof rawCell === 'string' ? rawCell : JSON.stringify(rawCell ?? []);
        return normalizeExplainResult(
          'postgres',
          jsonText,
          Math.round(performance.now() - started)
        );
      }

      const explainPrefix =
        profile.dialect === 'sqlite' ? 'EXPLAIN QUERY PLAN' : 'EXPLAIN';
      const out = await session.executeBatch(`${explainPrefix} ${cleanSql}`, {
        rowLimit: 500,
        startLine: 1,
      });
      const errMsg = out.messages.find((m) => m.level === 'error');
      if (errMsg) {
        throw new Error(errMsg.text);
      }
      const rs = out.resultSets[0];
      return normalizeExplainResult(
        profile.dialect,
        {
          columns: rs?.columns.map((c) => c.name) ?? [],
          rows: rs?.rows ?? [],
        },
        Math.round(performance.now() - started)
      );
    } finally {
      await session.rollbackAndClose();
    }
  }

  async invalidateConnection(connectionId: string): Promise<void> {
    const matchingTabs = [...this.tabSessions.entries()]
      .filter(([, entry]) => entry.connectionId === connectionId)
      .map(([tabId]) => tabId);

    for (const tabId of matchingTabs) {
      await this.closeTabSession(tabId);
    }

    const meta = this.metadataDrivers.get(connectionId);
    if (meta) {
      this.metadataDrivers.delete(connectionId);
      await meta.closePool();
    }
    const tunnel = this.sshTunnels.get(connectionId);
    if (tunnel) {
      this.sshTunnels.delete(connectionId);
      await tunnel.close();
    }
  }

  async disposeAll(): Promise<void> {
    const allTabs = [...this.tabSessions.keys()];
    for (const tabId of allTabs) {
      await this.closeTabSession(tabId);
    }
    for (const [, driver] of this.metadataDrivers) {
      await driver.closePool();
    }
    this.metadataDrivers.clear();
    for (const [, tunnel] of this.sshTunnels) {
      await tunnel.close();
    }
    this.sshTunnels.clear();
  }
}
