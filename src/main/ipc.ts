import { resolve } from 'node:path';
import { IPC_CHANNELS } from '../shared/ipc-channels';
import {
  buildObjectCountQuery,
  buildObjectDataQuery,
} from '../shared/sql-mutations';
import { isWriteSqlStatement } from '../shared/sql-safety';
import type {
  ApplyMutationsRequest,
  ApplyMutationsResult,
  CellValue,
  ColumnMeta,
  ConnectionInput,
  DbDialect,
  NativeBackupRequest,
  ObjectDataFetchRequest,
  ObjectDataFetchResult,
  ObjectRowCountRequest,
  OpenTabDraft,
  QueryExecutionRequest,
  QueryHistoryInput,
  SavedQueryInput,
  SchemaObjectSummary,
  ScriptKind,
} from '../shared/types';
import type { SessionManager } from './db/session-manager';
import { scanLocalDbaConnectionSources } from './import-connections';
import { executeNativeBackup } from './native-backup';
import { callAiAssistant, listAvailableAiModels } from './ai/ai-client';
import type { AiAskRequest, AiListModelsRequest, AiSettingsInput } from '../shared/ai-assistant';
import { buildTableScript } from './sql/ddl-scripter';
import type { ConfigStore } from './store/config-store';
import { isSameAiEndpoint } from './store/config-store';

export interface IpcMainLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handle(channel: string, listener: (event: unknown, ...args: any[]) => any): void;
}

export interface IpcDependencies {
  store: ConfigStore;
  sessions: SessionManager;
  pickSqliteFile: () => Promise<string | null>;
  pickImportConnectionsFile?: () => Promise<{ filePath: string; content: string } | null>;
  openSqlFile: () => Promise<{ filePath: string; content: string } | null>;
  saveSqlFile: (args: { filePath?: string | null; content: string }) => Promise<string | null>;
  pickBackupOutputFile?: (args: { defaultName: string; extension: string }) => Promise<string | null>;
  windowControls?: {
    minimize: () => void | Promise<void>;
    toggleMaximize: () => boolean | Promise<boolean>;
    isMaximized: () => boolean | Promise<boolean>;
    close: () => void | Promise<void>;
    restart?: () => void | Promise<void>;
  };
}

export function registerIpcHandlers(ipcMain: IpcMainLike, deps: IpcDependencies): void {
  // WHERE / ORDER BY filters are free text, so they need the same read-only guard as queries
  const assertReadAllowed = (connectionId: string, sql: string, dialect: DbDialect): void => {
    const profile = deps.store.listConnections().find((c) => c.id === connectionId);
    if (profile?.readOnly && isWriteSqlStatement(sql, dialect)) {
      throw new Error(
        `Connection "${profile.name}" is marked Read-Only. Write/DDL statements are blocked.`
      );
    }
  };

  const normalizeSqlPath = (p: string): string => {
    const abs = resolve(p);
    return process.platform === 'win32' ? abs.toLowerCase() : abs;
  };

  const authorizedSqlPaths = new Set<string>();
  for (const draft of deps.store.listTabDrafts()) {
    if (draft.filePath) {
      authorizedSqlPaths.add(normalizeSqlPath(draft.filePath));
    }
  }
  ipcMain.handle(IPC_CHANNELS.CONNECTIONS_LIST, async () => {
    return deps.store.listConnections();
  });

  ipcMain.handle(IPC_CHANNELS.CONNECTIONS_SAVE, async (_evt, input: ConnectionInput) => {
    if (input.id) {
      const existing = deps.store.listConnections().find((c) => c.id === input.id);
      const passwordChanged =
        Boolean(input.password && input.password.length > 0) ||
        Boolean(input.copyPasswordFromId) ||
        Boolean(existing?.hasPassword && !input.keepExistingPassword);
      const transportChanged =
        !existing ||
        passwordChanged ||
        existing.dialect !== input.dialect ||
        (existing.host ?? '') !== (input.host ?? '') ||
        (existing.port ?? undefined) !== (input.port ?? undefined) ||
        existing.database !== input.database ||
        (existing.username ?? '') !== (input.username ?? '') ||
        (existing.domain ?? '') !== (input.domain ?? '') ||
        (existing.authType ?? undefined) !== (input.authType ?? undefined) ||
        Boolean(existing.ssl) !== Boolean(input.ssl) ||
        (existing.sslCaCert ?? '') !== (input.sslCaCert ?? '') ||
        Boolean(existing.sslRejectUnauthorized) !== Boolean(input.sslRejectUnauthorized) ||
        Boolean(existing.sshEnabled) !== Boolean(input.sshEnabled) ||
        (existing.sshHost ?? '') !== (input.sshHost ?? '') ||
        (existing.sshPort ?? undefined) !== (input.sshPort ?? undefined) ||
        (existing.sshUsername ?? '') !== (input.sshUsername ?? '') ||
        (existing.sshKeyPath ?? '') !== (input.sshKeyPath ?? '') ||
        (existing.sqlitePath ?? '') !== (input.sqlitePath ?? '') ||
        Boolean(existing.readOnly) !== Boolean(input.readOnly);

      if (transportChanged) {
        await deps.sessions.invalidateConnection(input.id);
      }
    }
    return deps.store.saveConnection(input);
  });

  ipcMain.handle(IPC_CHANNELS.CONNECTIONS_DELETE, async (_evt, id: string) => {
    await deps.sessions.invalidateConnection(id);
    deps.store.deleteConnection(id);
  });

  ipcMain.handle(IPC_CHANNELS.CONNECTIONS_DISCONNECT, async (_evt, id: string) => {
    await deps.sessions.invalidateConnection(id);
  });

  ipcMain.handle(IPC_CHANNELS.CONNECTIONS_TEST, async (_evt, input: ConnectionInput) => {
    return deps.sessions.testConnectionInput(input);
  });

  ipcMain.handle(IPC_CHANNELS.CONNECTIONS_PICK_SQLITE, async () => {
    return deps.pickSqliteFile();
  });

  ipcMain.handle(IPC_CHANNELS.CONNECTIONS_SCAN_LOCAL, async () => {
    return scanLocalDbaConnectionSources();
  });

  ipcMain.handle(IPC_CHANNELS.CONNECTIONS_PICK_IMPORT_FILE, async () => {
    if (!deps.pickImportConnectionsFile) return null;
    return deps.pickImportConnectionsFile();
  });

  ipcMain.handle(IPC_CHANNELS.SAVED_QUERIES_LIST, async () => {
    return deps.store.listSavedQueries();
  });

  ipcMain.handle(IPC_CHANNELS.SAVED_QUERIES_SAVE, async (_evt, input: SavedQueryInput) => {
    return deps.store.saveQuery(input);
  });

  ipcMain.handle(IPC_CHANNELS.SAVED_QUERIES_DELETE, async (_evt, id: string) => {
    deps.store.deleteSavedQuery(id);
  });

  ipcMain.handle(IPC_CHANNELS.QUERY_HISTORY_LIST, async (_evt, limit?: number) => {
    return deps.store.listQueryHistory(limit);
  });

  ipcMain.handle(IPC_CHANNELS.QUERY_HISTORY_ADD, async (_evt, input: QueryHistoryInput) => {
    return deps.store.addQueryHistory(input);
  });

  ipcMain.handle(IPC_CHANNELS.QUERY_HISTORY_CLEAR, async () => {
    deps.store.clearQueryHistory();
  });

  ipcMain.handle(IPC_CHANNELS.AI_GET_CONFIG, async () => {
    return deps.store.getAiSettings();
  });

  ipcMain.handle(IPC_CHANNELS.AI_SAVE_CONFIG, async (_evt, input: AiSettingsInput) => {
    return deps.store.saveAiSettings(input);
  });

  ipcMain.handle(IPC_CHANNELS.AI_ASK, async (_evt, req: AiAskRequest) => {
    const { config, apiKey } = deps.store.getAiSettingsWithSecret();
    return callAiAssistant({ config, apiKey, req });
  });

  ipcMain.handle(IPC_CHANNELS.AI_LIST_MODELS, async (_evt, req?: AiListModelsRequest) => {
    const stored = deps.store.getAiSettingsWithSecret();
    const effectiveConfig = {
      ...stored.config,
      ...(req?.provider ? { provider: req.provider } : {}),
      ...(req?.baseUrl ? { baseUrl: req.baseUrl } : {}),
      ...(req?.customHeaders ? { customHeaders: req.customHeaders } : {}),
    };
    const effectiveKey =
      req?.apiKey?.trim() ||
      (isSameAiEndpoint(stored.config, effectiveConfig) ? stored.apiKey : undefined);
    return listAvailableAiModels({ config: effectiveConfig, apiKey: effectiveKey });
  });

  ipcMain.handle(IPC_CHANNELS.EXPLORER_LIST_DATABASES, async (_evt, connectionId: string) => {
    const driver = await deps.sessions.getMetadataDriver(connectionId);
    return driver.listDatabases();
  });

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_LIST_SCHEMAS,
    async (_evt, connectionId: string, database: string) => {
      const driver = await deps.sessions.getMetadataDriver(connectionId);
      return driver.listSchemas(database);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_LIST_OBJECTS,
    async (_evt, connectionId: string, database: string, schema: string) => {
      const driver = await deps.sessions.getMetadataDriver(connectionId);
      return driver.listObjects(database, schema);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_LIST_COLUMNS,
    async (_evt, connectionId: string, database: string, schema: string, table: string) => {
      const driver = await deps.sessions.getMetadataDriver(connectionId);
      return driver.listColumns(database, schema, table);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_GET_SCHEMA_BUNDLE,
    async (_evt, connectionId: string, database: string) => {
      const driver = await deps.sessions.getMetadataDriver(connectionId);
      if (driver.getDatabaseSchemaBundle) {
        return driver.getDatabaseSchemaBundle(database);
      }
      return { database, defaultSchema: 'dbo', objects: [] };
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_SCRIPT_OBJECT,
    async (
      _evt,
      args: {
        connectionId: string;
        database: string;
        schema: string;
        name: string;
        kind: SchemaObjectSummary['kind'];
        scriptKind: ScriptKind;
      }
    ) => {
      const driver = await deps.sessions.getMetadataDriver(args.connectionId);
      if (args.kind === 'table' || args.scriptKind === 'SELECT_TOP_1000' || args.scriptKind === 'SELECT') {
        if (args.kind === 'table' || args.kind === 'view') {
          const cols = await driver.listColumns(args.database, args.schema, args.name);
          return buildTableScript(driver.dialect, args.schema, args.name, cols, args.scriptKind);
        }
      }
      return driver.getObjectDefinition(args.database, args.schema, args.name, args.kind);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_PEEK_FK_ROW,
    async (
      _evt,
      args: {
        connectionId: string;
        database: string;
        schema: string;
        table: string;
        column: string;
        value: CellValue;
      }
    ) => {
      const driver = await deps.sessions.getMetadataDriver(args.connectionId);
      return driver.peekRowByColumn(args.database, args.schema, args.table, args.column, args.value);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_FETCH_OBJECT_DATA,
    async (_evt, req: ObjectDataFetchRequest): Promise<ObjectDataFetchResult> => {
      const driver = await deps.sessions.getMetadataDriver(req.connectionId);
      const metaCols = await driver.listColumns(req.database, req.schema, req.table);
      const metaByLower = new Map<string, ColumnMeta>();
      for (const mc of metaCols) {
        metaByLower.set(mc.name.toLowerCase(), mc);
      }

      if (driver.dialect === 'mongodb' && driver.fetchObjectData) {
        const data = await driver.fetchObjectData(req);
        return {
          sql: `db.${req.table}.find(${req.whereClause?.trim() || '{}'})`,
          columns: (data.columns.length > 0 ? data.columns : metaCols).map((c) => ({
            ...c,
            ...metaByLower.get(c.name.toLowerCase()),
            name: c.name,
          })),
          rows: data.rows,
          elapsedMs: data.elapsedMs,
        };
      }

      const sql = buildObjectDataQuery({
        dialect: driver.dialect,
        schema: req.schema,
        table: req.table,
        page: req.page,
        pageSize: req.pageSize,
        whereClause: req.whereClause,
        orderByClause: req.orderByClause,
      });
      assertReadAllowed(req.connectionId, sql, driver.dialect);

      const session = await driver.createTabSession(req.database);
      const started = performance.now();
      try {
        const out = await session.executeBatch(sql, {
          rowLimit: null,
          startLine: 1,
          binaryMode: req.binaryMode,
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
          elapsedMs: Math.round((performance.now() - started) * 10) / 10,
        };
      } finally {
        await session.rollbackAndClose();
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_COUNT_OBJECT_ROWS,
    async (_evt, req: ObjectRowCountRequest): Promise<number> => {
      const driver = await deps.sessions.getMetadataDriver(req.connectionId);
      if (driver.dialect === 'mongodb' && driver.countObjectRows) {
        return driver.countObjectRows(req);
      }
      const sql = buildObjectCountQuery({
        dialect: driver.dialect,
        schema: req.schema,
        table: req.table,
        whereClause: req.whereClause,
      });
      assertReadAllowed(req.connectionId, sql, driver.dialect);

      const session = await driver.createTabSession(req.database);
      try {
        const out = await session.executeBatch(sql, { rowLimit: null, startLine: 1 });
        const errMsg = out.messages.find((m) => m.level === 'error');
        if (errMsg) {
          throw new Error(errMsg.text);
        }
        const rawVal = out.resultSets[0]?.rows?.[0]?.[0];
        const parsed = Number(rawVal ?? 0);
        return Number.isFinite(parsed) ? parsed : 0;
      } finally {
        await session.rollbackAndClose();
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_APPLY_MUTATIONS,
    async (_evt, req: ApplyMutationsRequest): Promise<ApplyMutationsResult> => {
      if (!req.statements || req.statements.length === 0) {
        return { affectedRows: 0, elapsedMs: 0 };
      }

      const { profile } = deps.store.getConnectionWithSecret(req.connectionId);
      if (profile.readOnly) {
        throw new Error(
          `Connection "${profile.name}" is marked Read-Only. Table mutations are blocked.`
        );
      }

      const driver = await deps.sessions.getMetadataDriver(req.connectionId);
      if (driver.dialect === 'mongodb') {
        throw new Error('Editing MongoDB documents in the grid is not supported yet.');
      }
      if (driver.dialect === 'clickhouse' && driver.applyTableMutations) {
        const applyStarted = performance.now();
        const { affectedRows } = await driver.applyTableMutations(req);
        return {
          affectedRows,
          elapsedMs: Math.round((performance.now() - applyStarted) * 10) / 10,
        };
      }
      const session = await driver.createTabSession(req.database);
      const useTx = req.transactional !== false;
      const beginSql =
        driver.dialect === 'mssql'
          ? 'BEGIN TRANSACTION;'
          : driver.dialect === 'mysql'
            ? 'START TRANSACTION;'
            : 'BEGIN;';
      const started = performance.now();

      try {
        // Oracle starts a transaction by itself; BEGIN there opens a PL/SQL block
        if (useTx && driver.dialect !== 'oracle') {
          const beginOut = await session.executeBatch(beginSql, {
            rowLimit: null,
            startLine: 1,
          });
          const beginErr = beginOut.messages.find((m) => m.level === 'error');
          if (beginErr) {
            throw new Error(beginErr.text);
          }
        }

        let affectedRows = 0;
        for (const stmt of req.statements) {
          const out = await session.executeBatch(stmt, {
            rowLimit: null,
            startLine: 1,
          });
          const stmtErr = out.messages.find((m) => m.level === 'error');
          if (stmtErr) {
            throw new Error(stmtErr.text);
          }
          affectedRows += out.affectedRows;
        }

        if (useTx) {
          const commitOut = await session.executeBatch('COMMIT;', {
            rowLimit: null,
            startLine: 1,
          });
          const commitErr = commitOut.messages.find((m) => m.level === 'error');
          if (commitErr) {
            throw new Error(commitErr.text);
          }
        }

        return {
          affectedRows,
          elapsedMs: Math.round((performance.now() - started) * 10) / 10,
        };
      } finally {
        await session.rollbackAndClose();
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.QUERY_EXECUTE, async (_evt, req: QueryExecutionRequest) => {
    return deps.sessions.executeTabQuery(req);
  });

  ipcMain.handle(
    IPC_CHANNELS.QUERY_EXPLAIN,
    async (_evt, req: { connectionId: string; database?: string; sql: string }) => {
      return deps.sessions.explainQuery(req);
    }
  );

  ipcMain.handle(IPC_CHANNELS.QUERY_CANCEL, async (_evt, tabId: string) => {
    await deps.sessions.cancelTabQuery(tabId);
  });

  ipcMain.handle(IPC_CHANNELS.QUERY_CLOSE_TAB_SESSION, async (_evt, tabId: string) => {
    await deps.sessions.closeTabSession(tabId);
  });

  ipcMain.handle(IPC_CHANNELS.TABS_LIST_DRAFTS, async () => {
    return deps.store.listTabDrafts();
  });

  ipcMain.handle(IPC_CHANNELS.TABS_SAVE_DRAFTS, async (_evt, tabs: OpenTabDraft[]) => {
    deps.store.saveTabDrafts(tabs);
  });

  ipcMain.handle(IPC_CHANNELS.FILES_OPEN_SQL, async () => {
    const opened = await deps.openSqlFile();
    if (opened?.filePath) {
      authorizedSqlPaths.add(normalizeSqlPath(opened.filePath));
    }
    return opened;
  });

  ipcMain.handle(
    IPC_CHANNELS.FILES_SAVE_SQL,
    async (_evt, args: { filePath?: string | null; content: string }) => {
      if (args.filePath && !authorizedSqlPaths.has(normalizeSqlPath(args.filePath))) {
        throw new Error(
          'Unauthorized SQL file path: target file must be approved via file dialog first.'
        );
      }
      const savedPath = await deps.saveSqlFile(args);
      if (savedPath) {
        authorizedSqlPaths.add(normalizeSqlPath(savedPath));
      }
      return savedPath;
    }
  );

  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, async () => {
    await deps.windowControls?.minimize();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, async () => {
    return (await deps.windowControls?.toggleMaximize()) ?? false;
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_IS_MAXIMIZED, async () => {
    return (await deps.windowControls?.isMaximized()) ?? false;
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, async () => {
    await deps.windowControls?.close();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_RESTART, async () => {
    await deps.windowControls?.restart?.();
  });

  ipcMain.handle(
    IPC_CHANNELS.BACKUP_PICK_OUTPUT,
    async (_evt, args: { defaultName: string; extension: string }) => {
      if (!deps.pickBackupOutputFile) return null;
      return deps.pickBackupOutputFile(args);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.BACKUP_RUN_NATIVE,
    async (evt, req: NativeBackupRequest) => {
      const sender = (evt as { sender?: { send?: (ch: string, data: unknown) => void } })?.sender;
      return executeNativeBackup({
        store: deps.store,
        sessions: deps.sessions,
        req,
        onLog: (line) => {
          sender?.send?.(IPC_CHANNELS.BACKUP_LOG, line);
        },
      });
    }
  );
}
