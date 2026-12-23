import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_AI_SETTINGS,
  type AiCustomHeader,
  type AiProviderKind,
  type AiSettingsConfig,
  type AiSettingsInput,
} from '../../shared/ai-assistant';
import type {
  ConnectionEnvironment,
  ConnectionInput,
  ConnectionProfile,
  DbDialect,
  MssqlAuthType,
  OpenTabDraft,
  QueryHistoryInput,
  QueryHistoryItem,
  SavedQueryInput,
  SavedQueryItem,
} from '../../shared/types';
import type { CredentialVault } from '../security/credential-vault';

interface ConnectionRow {
  id: string;
  name: string;
  dialect: DbDialect;
  host: string | null;
  port: number | null;
  database_name: string;
  username: string | null;
  domain: string | null;
  auth_type: MssqlAuthType | null;
  ssl: number;
  sqlite_path: string | null;
  read_only: number;
  encrypted_password: string | null;
  color: string | null;
  group_name?: string | null;
  environment?: string | null;
  ssl_ca_cert?: string | null;
  ssl_reject_unauthorized?: number | null;
  ssh_config_json?: string | null;
  updated_at: string;
}

const VALID_ENVIRONMENTS = new Set<ConnectionEnvironment>([
  'local',
  'dev',
  'staging',
  'production',
]);

interface TabDraftRow {
  id: string;
  title: string;
  connection_id: string | null;
  database_name: string | null;
  sql_text: string;
  file_path: string | null;
  saved_query_id?: string | null;
  is_dirty: number;
  order_index: number;
}

interface SavedQueryRow {
  id: string;
  title: string;
  collection: string | null;
  sql_text: string;
  connection_id: string | null;
  database_name: string | null;
  is_pinned: number;
  created_at: string;
  updated_at: string;
}

/** A saved key may only go to the service it was entered for. */
export function isSameAiEndpoint(
  a: { provider: string; baseUrl: string },
  b: { provider: string; baseUrl: string }
): boolean {
  if (a.provider !== b.provider) return false;
  try {
    return new URL(a.baseUrl.trim()).origin === new URL(b.baseUrl.trim()).origin;
  } catch {
    return a.baseUrl.trim() === b.baseUrl.trim();
  }
}

export class ConfigStore {
  private readonly db: DatabaseSync;
  private readonly vault: CredentialVault;

  constructor(dbFilePath: string, vault: CredentialVault) {
    if (dbFilePath !== ':memory:') {
      mkdirSync(dirname(dbFilePath), { recursive: true });
    }
    this.db = new DatabaseSync(dbFilePath);
    this.vault = vault;
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS connections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        dialect TEXT NOT NULL,
        host TEXT,
        port INTEGER,
        database_name TEXT NOT NULL,
        username TEXT,
        domain TEXT,
        auth_type TEXT,
        ssl INTEGER NOT NULL DEFAULT 0,
        sqlite_path TEXT,
        read_only INTEGER NOT NULL DEFAULT 0,
        encrypted_password TEXT,
        color TEXT,
        group_name TEXT,
        environment TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tab_drafts (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        connection_id TEXT,
        database_name TEXT,
        sql_text TEXT NOT NULL,
        file_path TEXT,
        saved_query_id TEXT,
        is_dirty INTEGER NOT NULL DEFAULT 0,
        order_index INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS saved_queries (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        collection TEXT,
        sql_text TEXT NOT NULL,
        connection_id TEXT,
        database_name TEXT,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS query_history (
        id TEXT PRIMARY KEY,
        sql_text TEXT NOT NULL,
        connection_id TEXT,
        connection_name TEXT,
        database_name TEXT,
        dialect TEXT,
        duration_ms INTEGER NOT NULL,
        row_count INTEGER NOT NULL,
        status TEXT NOT NULL,
        error_message TEXT,
        executed_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_query_history_executed_at
        ON query_history (executed_at DESC);

      CREATE TABLE IF NOT EXISTS ai_settings (
        id TEXT PRIMARY KEY,
        config_name TEXT,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        base_url TEXT NOT NULL,
        encrypted_api_key TEXT,
        include_schema_context INTEGER NOT NULL DEFAULT 1,
        max_output_tokens INTEGER,
        custom_headers_json TEXT,
        updated_at TEXT NOT NULL
      );
    `);

    const aiCols = this.db
      .prepare('PRAGMA table_info(ai_settings)')
      .all() as Array<{ name: string }>;
    const existingAiCols = new Set(aiCols.map((c) => c.name));
    if (!existingAiCols.has('config_name')) {
      this.db.exec('ALTER TABLE ai_settings ADD COLUMN config_name TEXT;');
    }

    const connCols = this.db
      .prepare('PRAGMA table_info(connections)')
      .all() as Array<{ name: string }>;
    const existingConnCols = new Set(connCols.map((c) => c.name));
    if (!existingConnCols.has('ssl_ca_cert')) {
      this.db.exec('ALTER TABLE connections ADD COLUMN ssl_ca_cert TEXT;');
    }
    if (!existingConnCols.has('ssl_reject_unauthorized')) {
      this.db.exec('ALTER TABLE connections ADD COLUMN ssl_reject_unauthorized INTEGER;');
    }
    if (!existingConnCols.has('ssh_config_json')) {
      this.db.exec('ALTER TABLE connections ADD COLUMN ssh_config_json TEXT;');
    }
    if (!existingAiCols.has('max_output_tokens')) {
      this.db.exec('ALTER TABLE ai_settings ADD COLUMN max_output_tokens INTEGER;');
    }
    if (!existingAiCols.has('custom_headers_json')) {
      this.db.exec('ALTER TABLE ai_settings ADD COLUMN custom_headers_json TEXT;');
    }

    const cols = this.db
      .prepare('PRAGMA table_info(connections)')
      .all() as Array<{ name: string }>;
    const existingColNames = new Set(cols.map((c) => c.name));
    if (!existingColNames.has('group_name')) {
      this.db.exec('ALTER TABLE connections ADD COLUMN group_name TEXT;');
    }
    if (!existingColNames.has('environment')) {
      this.db.exec('ALTER TABLE connections ADD COLUMN environment TEXT;');
    }

    const draftCols = this.db
      .prepare('PRAGMA table_info(tab_drafts)')
      .all() as Array<{ name: string }>;
    if (!draftCols.some((c) => c.name === 'saved_query_id')) {
      this.db.exec('ALTER TABLE tab_drafts ADD COLUMN saved_query_id TEXT;');
    }
  }

  private mapConnectionRow(row: ConnectionRow): ConnectionProfile {
    const cleanGroup = row.group_name?.trim() || undefined;
    const rawEnv = row.environment?.trim() as ConnectionEnvironment | undefined;
    const validEnv = rawEnv && VALID_ENVIRONMENTS.has(rawEnv) ? rawEnv : undefined;
    let sshCfg: {
      sshEnabled?: boolean;
      sshHost?: string;
      sshPort?: number;
      sshUsername?: string;
      sshKeyPath?: string;
    } = {};
    if (row.ssh_config_json) {
      try {
        sshCfg = JSON.parse(row.ssh_config_json) as typeof sshCfg;
      } catch {
        sshCfg = {};
      }
    }
    return {
      id: row.id,
      name: row.name,
      dialect: row.dialect,
      host: row.host ?? undefined,
      port: row.port ?? undefined,
      database: row.database_name,
      username: row.username ?? undefined,
      domain: row.domain ?? undefined,
      authType: row.auth_type ?? undefined,
      ssl: row.ssl === 1,
      sslCaCert: row.ssl_ca_cert ?? undefined,
      sslRejectUnauthorized:
        row.ssl_reject_unauthorized === null || row.ssl_reject_unauthorized === undefined
          ? undefined
          : row.ssl_reject_unauthorized === 1,
      sshEnabled: Boolean(sshCfg.sshEnabled),
      sshHost: sshCfg.sshHost,
      sshPort: sshCfg.sshPort,
      sshUsername: sshCfg.sshUsername,
      sshKeyPath: sshCfg.sshKeyPath,
      sqlitePath: row.sqlite_path ?? undefined,
      readOnly: row.read_only === 1,
      hasPassword: Boolean(row.encrypted_password),
      color: row.color ?? undefined,
      groupName: cleanGroup,
      environment: validEnv,
      updatedAt: row.updated_at,
    };
  }

  listConnections(): ConnectionProfile[] {
    const stmt = this.db.prepare('SELECT * FROM connections ORDER BY name COLLATE NOCASE ASC');
    const rows = stmt.all() as unknown as ConnectionRow[];
    return rows.map((row) => this.mapConnectionRow(row));
  }

  saveConnection(input: ConnectionInput): ConnectionProfile {
    const id = input.id ?? randomUUID();
    const now = new Date().toISOString();

    let encryptedPassword: string | null = null;
    if (input.password && input.password.length > 0) {
      encryptedPassword = this.vault.encrypt(input.password);
    } else if (input.id && input.keepExistingPassword) {
      const existing = this.db
        .prepare('SELECT encrypted_password FROM connections WHERE id = ?')
        .get(input.id) as { encrypted_password: string | null } | undefined;
      encryptedPassword = existing?.encrypted_password ?? null;
    } else if (input.copyPasswordFromId) {
      const source = this.db
        .prepare('SELECT encrypted_password FROM connections WHERE id = ?')
        .get(input.copyPasswordFromId) as { encrypted_password: string | null } | undefined;
      encryptedPassword = source?.encrypted_password ?? null;
    }

    const cleanGroup = input.groupName?.trim() || null;
    const cleanEnv =
      input.environment && VALID_ENVIRONMENTS.has(input.environment)
        ? input.environment
        : null;

    const cleanSslCa = input.sslCaCert?.trim() || null;
    const cleanSslReject =
      input.sslRejectUnauthorized === undefined ? null : input.sslRejectUnauthorized ? 1 : 0;
    const sshJson = input.sshEnabled
      ? JSON.stringify({
          sshEnabled: true,
          sshHost: input.sshHost?.trim() || '',
          sshPort: input.sshPort || 22,
          sshUsername: input.sshUsername?.trim() || '',
          sshKeyPath: input.sshKeyPath?.trim() || '',
        })
      : null;

    this.db
      .prepare(
        `
        INSERT INTO connections (
          id, name, dialect, host, port, database_name, username, domain,
          auth_type, ssl, sqlite_path, read_only, encrypted_password, color,
          group_name, environment, ssl_ca_cert, ssl_reject_unauthorized, ssh_config_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          dialect = excluded.dialect,
          host = excluded.host,
          port = excluded.port,
          database_name = excluded.database_name,
          username = excluded.username,
          domain = excluded.domain,
          auth_type = excluded.auth_type,
          ssl = excluded.ssl,
          sqlite_path = excluded.sqlite_path,
          read_only = excluded.read_only,
          encrypted_password = excluded.encrypted_password,
          color = excluded.color,
          group_name = excluded.group_name,
          environment = excluded.environment,
          ssl_ca_cert = excluded.ssl_ca_cert,
          ssl_reject_unauthorized = excluded.ssl_reject_unauthorized,
          ssh_config_json = excluded.ssh_config_json,
          updated_at = excluded.updated_at
      `
      )
      .run(
        id,
        input.name,
        input.dialect,
        input.host ?? null,
        input.port ?? null,
        input.database,
        input.username ?? null,
        input.domain ?? null,
        input.authType ?? null,
        input.ssl ? 1 : 0,
        input.sqlitePath ?? null,
        input.readOnly ? 1 : 0,
        encryptedPassword,
        input.color ?? null,
        cleanGroup,
        cleanEnv,
        cleanSslCa,
        cleanSslReject,
        sshJson,
        now
      );

    const savedRow = this.db
      .prepare('SELECT * FROM connections WHERE id = ?')
      .get(id) as unknown as ConnectionRow;
    return this.mapConnectionRow(savedRow);
  }

  deleteConnection(id: string): void {
    this.db.prepare('DELETE FROM connections WHERE id = ?').run(id);
  }

  getDecryptedPassword(id: string): string | undefined {
    const row = this.db
      .prepare('SELECT encrypted_password FROM connections WHERE id = ?')
      .get(id) as { encrypted_password: string | null } | undefined;
    if (!row?.encrypted_password) {
      return undefined;
    }
    return this.vault.decrypt(row.encrypted_password);
  }

  getConnectionWithSecret(id: string): { profile: ConnectionProfile; password?: string } {
    const row = this.db
      .prepare('SELECT * FROM connections WHERE id = ?')
      .get(id) as unknown as ConnectionRow | undefined;
    if (!row) {
      throw new Error(`Connection profile not found: ${id}`);
    }
    return {
      profile: this.mapConnectionRow(row),
      password: row.encrypted_password ? this.vault.decrypt(row.encrypted_password) : undefined,
    };
  }

  listTabDrafts(): OpenTabDraft[] {
    const rows = this.db
      .prepare('SELECT * FROM tab_drafts ORDER BY order_index ASC')
      .all() as unknown as TabDraftRow[];
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      connectionId: r.connection_id,
      database: r.database_name,
      sql: r.sql_text,
      filePath: r.file_path,
      savedQueryId: r.saved_query_id ?? null,
      isDirty: r.is_dirty === 1,
      orderIndex: r.order_index,
    }));
  }

  saveTabDrafts(tabs: OpenTabDraft[]): void {
    this.db.exec('BEGIN TRANSACTION;');
    try {
      this.db.exec('DELETE FROM tab_drafts;');
      const insert = this.db.prepare(`
        INSERT INTO tab_drafts (
          id, title, connection_id, database_name, sql_text, file_path, saved_query_id, is_dirty, order_index
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const tab of tabs) {
        insert.run(
          tab.id,
          tab.title,
          tab.connectionId ?? null,
          tab.database ?? null,
          tab.sql,
          tab.filePath ?? null,
          tab.savedQueryId ?? null,
          tab.isDirty ? 1 : 0,
          tab.orderIndex
        );
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  private mapSavedQueryRow(r: SavedQueryRow): SavedQueryItem {
    return {
      id: r.id,
      title: r.title,
      collection: r.collection?.trim() || undefined,
      sql: r.sql_text,
      connectionId: r.connection_id,
      database: r.database_name,
      pinned: r.is_pinned === 1,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  listSavedQueries(): SavedQueryItem[] {
    const rows = this.db
      .prepare('SELECT * FROM saved_queries ORDER BY is_pinned DESC, updated_at DESC')
      .all() as unknown as SavedQueryRow[];
    return rows.map((r) => this.mapSavedQueryRow(r));
  }

  saveQuery(input: SavedQueryInput): SavedQueryItem {
    const id = input.id ?? randomUUID();
    const now = new Date().toISOString();
    const cleanTitle = input.title.trim() || 'Untitled Query';
    const cleanCollection = input.collection?.trim() || null;

    const existing = input.id
      ? (this.db
          .prepare('SELECT created_at, is_pinned FROM saved_queries WHERE id = ?')
          .get(input.id) as { created_at: string; is_pinned: number } | undefined)
      : undefined;

    const createdAt = existing?.created_at ?? now;
    const isPinned =
      input.pinned !== undefined ? (input.pinned ? 1 : 0) : existing?.is_pinned ?? 0;

    this.db
      .prepare(
        `
        INSERT INTO saved_queries (
          id, title, collection, sql_text, connection_id, database_name, is_pinned, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          collection = excluded.collection,
          sql_text = excluded.sql_text,
          connection_id = excluded.connection_id,
          database_name = excluded.database_name,
          is_pinned = excluded.is_pinned,
          updated_at = excluded.updated_at
      `
      )
      .run(
        id,
        cleanTitle,
        cleanCollection,
        input.sql,
        input.connectionId ?? null,
        input.database ?? null,
        isPinned,
        createdAt,
        now
      );

    const saved = this.db
      .prepare('SELECT * FROM saved_queries WHERE id = ?')
      .get(id) as unknown as SavedQueryRow;
    return this.mapSavedQueryRow(saved);
  }

  deleteSavedQuery(id: string): void {
    this.db.prepare('DELETE FROM saved_queries WHERE id = ?').run(id);
  }

  listQueryHistory(limit = 300): QueryHistoryItem[] {
    const safeLimit = Math.max(1, Math.min(300, Math.floor(limit)));
    const rows = this.db
      .prepare('SELECT * FROM query_history ORDER BY executed_at DESC LIMIT ?')
      .all(safeLimit) as Array<{
      id: string;
      sql_text: string;
      connection_id: string | null;
      connection_name: string | null;
      database_name: string | null;
      dialect: DbDialect | null;
      duration_ms: number;
      row_count: number;
      status: 'ok' | 'error';
      error_message: string | null;
      executed_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      sql: r.sql_text,
      connectionId: r.connection_id,
      connectionName: r.connection_name,
      database: r.database_name,
      dialect: r.dialect,
      durationMs: r.duration_ms,
      rowCount: r.row_count,
      status: r.status === 'error' ? 'error' : 'ok',
      errorMessage: r.error_message ?? null,
      executedAt: r.executed_at,
    }));
  }

  addQueryHistory(input: QueryHistoryInput): QueryHistoryItem {
    const id = randomUUID();
    const executedAt = new Date().toISOString();
    this.db
      .prepare(
        `
        INSERT INTO query_history (
          id, sql_text, connection_id, connection_name, database_name, dialect,
          duration_ms, row_count, status, error_message, executed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        id,
        input.sql,
        input.connectionId ?? null,
        input.connectionName ?? null,
        input.database ?? null,
        input.dialect ?? null,
        Math.max(0, Math.round(input.durationMs)),
        Math.max(0, Math.round(input.rowCount)),
        input.status === 'error' ? 'error' : 'ok',
        input.errorMessage ?? null,
        executedAt
      );

    // Cap stored history at 300 entries (newest first)
    this.db
      .prepare(
        `
        DELETE FROM query_history
        WHERE id NOT IN (
          SELECT id FROM query_history ORDER BY executed_at DESC LIMIT 300
        )
      `
      )
      .run();

    return {
      id,
      sql: input.sql,
      connectionId: input.connectionId ?? null,
      connectionName: input.connectionName ?? null,
      database: input.database ?? null,
      dialect: input.dialect ?? null,
      durationMs: Math.max(0, Math.round(input.durationMs)),
      rowCount: Math.max(0, Math.round(input.rowCount)),
      status: input.status === 'error' ? 'error' : 'ok',
      errorMessage: input.errorMessage ?? null,
      executedAt,
    };
  }

  clearQueryHistory(): void {
    this.db.prepare('DELETE FROM query_history').run();
  }

  getAiSettings(): AiSettingsConfig {
    const row = this.db
      .prepare('SELECT * FROM ai_settings WHERE id = ?')
      .get('default') as
      | {
          config_name?: string | null;
          provider: AiProviderKind;
          model: string;
          base_url: string;
          encrypted_api_key: string | null;
          include_schema_context: number;
          max_output_tokens?: number | null;
          custom_headers_json?: string | null;
        }
      | undefined;

    if (!row) {
      return { ...DEFAULT_AI_SETTINGS };
    }
    let customHeaders: AiCustomHeader[] = [];
    if (row.custom_headers_json) {
      try {
        customHeaders = JSON.parse(row.custom_headers_json) as AiCustomHeader[];
      } catch {
        customHeaders = [];
      }
    }
    return {
      configName: row.config_name || 'Default',
      provider: row.provider,
      model: row.model,
      baseUrl: row.base_url,
      hasApiKey: Boolean(row.encrypted_api_key),
      includeSchemaContext: row.include_schema_context !== 0,
      maxOutputTokens: row.max_output_tokens ?? null,
      customHeaders,
    };
  }

  getAiSettingsWithSecret(): { config: AiSettingsConfig; apiKey?: string } {
    const row = this.db
      .prepare('SELECT * FROM ai_settings WHERE id = ?')
      .get('default') as
      | {
          encrypted_api_key: string | null;
        }
      | undefined;

    return {
      config: this.getAiSettings(),
      apiKey: row?.encrypted_api_key
        ? this.vault.decrypt(row.encrypted_api_key)
        : undefined,
    };
  }

  saveAiSettings(input: AiSettingsInput): AiSettingsConfig {
    const existing = this.db
      .prepare('SELECT encrypted_api_key FROM ai_settings WHERE id = ?')
      .get('default') as { encrypted_api_key: string | null } | undefined;

    let encryptedKey: string | null = null;
    if (input.apiKey && input.apiKey.trim()) {
      encryptedKey = this.vault.encrypt(input.apiKey.trim());
    } else if (
      input.keepExistingApiKey !== false &&
      existing?.encrypted_api_key &&
      isSameAiEndpoint(this.getAiSettings(), input)
    ) {
      encryptedKey = existing.encrypted_api_key;
    }

    const now = new Date().toISOString();
    this.db
      .prepare(
        `
        INSERT INTO ai_settings (
          id, config_name, provider, model, base_url, encrypted_api_key,
          include_schema_context, max_output_tokens, custom_headers_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          config_name = excluded.config_name,
          provider = excluded.provider,
          model = excluded.model,
          base_url = excluded.base_url,
          encrypted_api_key = excluded.encrypted_api_key,
          include_schema_context = excluded.include_schema_context,
          max_output_tokens = excluded.max_output_tokens,
          custom_headers_json = excluded.custom_headers_json,
          updated_at = excluded.updated_at
      `
      )
      .run(
        'default',
        input.configName?.trim() || 'Default',
        input.provider,
        input.model.trim(),
        input.baseUrl.trim(),
        encryptedKey,
        input.includeSchemaContext ? 1 : 0,
        input.maxOutputTokens ?? null,
        JSON.stringify(input.customHeaders ?? []),
        now
      );

    return this.getAiSettings();
  }

  close(): void {
    this.db.close();
  }
}
