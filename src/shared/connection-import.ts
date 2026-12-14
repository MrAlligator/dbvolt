import { parseConnectionUrl } from './connection-url';
import type {
  ConnectionEnvironment,
  ConnectionInput,
  DbDialect,
  MssqlAuthType,
} from './types';

export interface ImportedConnectionDraft extends ConnectionInput {
  sourceTool: string;
}

function normalizeDialect(raw: unknown): DbDialect | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (
    s.includes('mssql') ||
    s.includes('sqlserver') ||
    s.includes('sql_server') ||
    s.includes('sql server')
  ) {
    return 'mssql';
  }
  if (s.includes('postgres') || s === 'pg' || s === 'pgsql') {
    return 'postgres';
  }
  if (s.includes('mysql') || s.includes('mariadb')) {
    return 'mysql';
  }
  if (s.includes('sqlite')) {
    return 'sqlite';
  }
  return null;
}

function normalizeEnvironment(raw: unknown): ConnectionEnvironment | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim().toLowerCase();
  if (s === 'prod' || s === 'production') return 'production';
  if (s === 'staging' || s === 'stage' || s === 'uat') return 'staging';
  if (s === 'dev' || s === 'development' || s === 'local' || s === 'test') return 'dev';
  return undefined;
}

function parsePort(raw: unknown, dialect: DbDialect): number | undefined {
  if (dialect === 'sqlite') return undefined;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string') {
    const n = Number.parseInt(raw.trim(), 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return dialect === 'mssql' ? 1433 : dialect === 'postgres' ? 5432 : 3306;
}

function toBoolean(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    return /^(?:true|1|yes|require|on)$/i.test(raw.trim());
  }
  return false;
}

function parseDbeaverJson(parsed: Record<string, unknown>): ImportedConnectionDraft[] {
  const connsObj = parsed.connections;
  if (!connsObj || typeof connsObj !== 'object' || Array.isArray(connsObj)) {
    return [];
  }

  const out: ImportedConnectionDraft[] = [];
  for (const [id, rawEntry] of Object.entries(connsObj as Record<string, unknown>)) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const entry = rawEntry as Record<string, unknown>;
    const cfg =
      entry.configuration && typeof entry.configuration === 'object'
        ? (entry.configuration as Record<string, unknown>)
        : {};

    const dialect =
      normalizeDialect(entry.provider) ??
      normalizeDialect(entry.driver) ??
      normalizeDialect(cfg.url);
    if (!dialect) continue;

    const name =
      (typeof entry.name === 'string' && entry.name.trim()) || id;
    const folder =
      typeof entry.folder === 'string' && entry.folder.trim()
        ? entry.folder.trim()
        : undefined;
    const env = normalizeEnvironment(cfg.type);

    if (dialect === 'sqlite') {
      const sqlitePath =
        (typeof cfg.database === 'string' && cfg.database.trim()) ||
        (typeof cfg.url === 'string' && cfg.url.replace(/^jdbc:sqlite:/i, '').trim()) ||
        '';
      if (!sqlitePath) continue;
      out.push({
        sourceTool: 'DBeaver',
        name,
        dialect: 'sqlite',
        database: 'main',
        sqlitePath,
        groupName: folder,
        environment: env,
      });
      continue;
    }

    const authModel = typeof cfg['auth-model'] === 'string' ? cfg['auth-model'] : '';
    const authType: MssqlAuthType | undefined =
      dialect === 'mssql' && /windows|integrated|sspi/i.test(authModel)
        ? 'windows'
        : dialect === 'mssql'
          ? 'sql'
          : undefined;

    const props =
      cfg.properties && typeof cfg.properties === 'object'
        ? (cfg.properties as Record<string, unknown>)
        : {};
    const ssl =
      toBoolean(props.ssl) ||
      toBoolean(props.useSSL) ||
      toBoolean(props.encrypt) ||
      (typeof props.sslMode === 'string' && !/disable/i.test(props.sslMode));

    out.push({
      sourceTool: 'DBeaver',
      name,
      dialect,
      host:
        (typeof cfg.host === 'string' && cfg.host.trim()) ||
        (typeof cfg.server === 'string' && cfg.server.trim()) ||
        '127.0.0.1',
      port: parsePort(cfg.port, dialect),
      database:
        (typeof cfg.database === 'string' && cfg.database.trim()) ||
        (dialect === 'mssql' ? 'master' : ''),
      username:
        authType === 'windows'
          ? undefined
          : (typeof cfg.user === 'string' && cfg.user.trim()) ||
            (typeof cfg.username === 'string' && cfg.username.trim()) ||
            undefined,
      authType,
      ssl,
      groupName: folder,
      environment: env,
    });
  }

  return out;
}

function parseGenericJsonRecord(
  item: Record<string, unknown>,
  sourceTool: string,
  defaultDialect?: DbDialect
): ImportedConnectionDraft | null {
  const urlCandidate =
    typeof item.url === 'string'
      ? item.url
      : typeof item.connectionString === 'string'
        ? item.connectionString
        : null;
  if (urlCandidate) {
    const fromUrl = parseConnectionUrl(urlCandidate);
    if (fromUrl) {
      return {
        sourceTool,
        name:
          (typeof item.name === 'string' && item.name.trim()) ||
          (typeof item.profileName === 'string' && item.profileName.trim()) ||
          `${fromUrl.dialect.toUpperCase()} (${fromUrl.host || fromUrl.sqlitePath || 'Imported'})`,
        ...fromUrl,
        database: fromUrl.database || (fromUrl.dialect === 'mssql' ? 'master' : ''),
        groupName:
          typeof item.groupName === 'string'
            ? item.groupName
            : typeof item.group === 'string'
              ? item.group
              : undefined,
        environment: normalizeEnvironment(item.environment ?? item.env),
      };
    }
  }

  const dialect =
    normalizeDialect(item.dialect) ??
    normalizeDialect(item.engine) ??
    normalizeDialect(item.driver) ??
    normalizeDialect(item.type) ??
    normalizeDialect(item.provider) ??
    defaultDialect ??
    null;
  if (!dialect) return null;

  const rawName =
    (typeof item.name === 'string' && item.name.trim()) ||
    (typeof item.profileName === 'string' && item.profileName.trim()) ||
    (typeof item.label === 'string' && item.label.trim()) ||
    '';

  if (dialect === 'sqlite') {
    const sqlitePath =
      (typeof item.sqlitePath === 'string' && item.sqlitePath.trim()) ||
      (typeof item.filePath === 'string' && item.filePath.trim()) ||
      (typeof item.database === 'string' && item.database.trim()) ||
      '';
    if (!sqlitePath) return null;
    return {
      sourceTool,
      name: rawName || sqlitePath.split(/[/\\]/).pop() || 'SQLite',
      dialect: 'sqlite',
      database: 'main',
      sqlitePath,
      groupName:
        typeof item.groupName === 'string'
          ? item.groupName
          : typeof item.group === 'string'
            ? item.group
            : undefined,
      environment: normalizeEnvironment(item.environment ?? item.env),
    };
  }

  const host =
    (typeof item.host === 'string' && item.host.trim()) ||
    (typeof item.server === 'string' && item.server.trim()) ||
    '127.0.0.1';
  const port = parsePort(item.port, dialect);
  const authRaw =
    typeof item.authenticationType === 'string'
      ? item.authenticationType
      : typeof item.authType === 'string'
        ? item.authType
        : '';
  const authType: MssqlAuthType | undefined =
    dialect === 'mssql' && /integrated|windows/i.test(authRaw)
      ? 'windows'
      : dialect === 'mssql'
        ? 'sql'
        : undefined;

  return {
    sourceTool,
    name: rawName || `${dialect.toUpperCase()} (${host}:${port ?? ''})`,
    dialect,
    host,
    port,
    database:
      (typeof item.database === 'string' && item.database.trim()) ||
      (typeof item.db === 'string' && item.db.trim()) ||
      (typeof item.initialCatalog === 'string' && item.initialCatalog.trim()) ||
      (dialect === 'mssql' ? 'master' : ''),
    username:
      authType === 'windows'
        ? undefined
        : (typeof item.username === 'string' && item.username.trim()) ||
          (typeof item.user === 'string' && item.user.trim()) ||
          undefined,
    password: typeof item.password === 'string' && item.password ? item.password : undefined,
    authType,
    ssl: toBoolean(item.ssl ?? item.encrypt),
    readOnly: toBoolean(item.readOnly),
    groupName:
      typeof item.groupName === 'string'
        ? item.groupName
        : typeof item.group === 'string'
          ? item.group
          : typeof item.folder === 'string'
            ? item.folder
            : undefined,
    environment: normalizeEnvironment(item.environment ?? item.env),
  };
}

function parseNavicatXml(raw: string): ImportedConnectionDraft[] {
  const out: ImportedConnectionDraft[] = [];
  const connTagRe = /<Connection\b([^>]+)\/?>/gi;
  let match: RegExpExecArray | null;

  while ((match = connTagRe.exec(raw)) !== null) {
    const attrsText = match[1];
    const attrs: Record<string, string> = {};
    const attrRe = /([A-Za-z0-9_]+)\s*=\s*"([^"]*)"/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRe.exec(attrsText)) !== null) {
      attrs[attrMatch[1]] = attrMatch[2];
    }

    const dialect = normalizeDialect(attrs.ConnType ?? attrs.Type);
    if (!dialect) continue;

    const name = attrs.ConnectionName?.trim() || attrs.Name?.trim() || 'Navicat Connection';
    if (dialect === 'sqlite') {
      const sqlitePath = attrs.DatabaseFileName?.trim() || attrs.Database?.trim() || '';
      if (!sqlitePath) continue;
      out.push({
        sourceTool: 'Navicat (.ncx)',
        name,
        dialect: 'sqlite',
        database: 'main',
        sqlitePath,
      });
      continue;
    }

    out.push({
      sourceTool: 'Navicat (.ncx)',
      name,
      dialect,
      host: attrs.Host?.trim() || '127.0.0.1',
      port: parsePort(attrs.Port, dialect),
      database: attrs.Database?.trim() || (dialect === 'mssql' ? 'master' : ''),
      username: attrs.UserName?.trim() || undefined,
      ssl: toBoolean(attrs.UseSSL ?? attrs.SSL),
    });
  }

  return out;
}

function parseAdoNetConnectionString(line: string): ImportedConnectionDraft | null {
  if (!/=/.test(line) || !/;/.test(line)) return null;
  const kv: Record<string, string> = {};
  for (const part of line.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim().toLowerCase();
    const v = part.slice(eqIdx + 1).trim();
    if (k) kv[k] = v;
  }

  const serverRaw = kv['server'] || kv['data source'] || kv['addr'] || kv['address'];
  if (!serverRaw) return null;

  let host = serverRaw;
  let port: number | undefined;
  const commaIdx = serverRaw.lastIndexOf(',');
  if (commaIdx > 0) {
    const maybePort = Number.parseInt(serverRaw.slice(commaIdx + 1).trim(), 10);
    if (Number.isFinite(maybePort)) {
      host = serverRaw.slice(0, commaIdx).trim();
      port = maybePort;
    }
  }

  const database = kv['database'] || kv['initial catalog'] || 'master';
  const username = kv['user id'] || kv['uid'] || kv['user'];
  const password = kv['password'] || kv['pwd'];
  const integrated = toBoolean(kv['trusted_connection'] || kv['integrated security']);
  const encrypt = toBoolean(kv['encrypt']);

  return {
    sourceTool: 'Connection String',
    name: `${host} / ${database}`,
    dialect: 'mssql',
    host,
    port: port ?? 1433,
    database,
    username: integrated ? undefined : username,
    password: integrated ? undefined : password,
    authType: integrated ? 'windows' : 'sql',
    ssl: encrypt,
  };
}

/**
 * Parses connection settings exported from DBeaver (`data-sources.json`), DBX / VS Code
 * (`settings.json` / `connections.json`), Navicat (`.ncx`), Connection URLs, or ADO.NET strings.
 */
export function parseExternalConnections(rawText: string): ImportedConnectionDraft[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('<')) {
    const ncx = parseNavicatXml(trimmed);
    if (ncx.length > 0) return ncx;
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        if (obj.connections && typeof obj.connections === 'object' && !Array.isArray(obj.connections)) {
          const dbeaver = parseDbeaverJson(obj);
          if (dbeaver.length > 0) return dbeaver;
        }

        const listCandidates: Array<{ key: string; label: string; defaultDialect?: DbDialect }> = [
          { key: 'mssql.connections', label: 'VS Code MSSQL', defaultDialect: 'mssql' },
          { key: 'sqltools.connections', label: 'VS Code SQLTools' },
          { key: 'connections', label: 'DBX / JSON' },
          { key: 'servers', label: 'JSON Export' },
          { key: 'datasources', label: 'JSON Export' },
        ];
        for (const cand of listCandidates) {
          const arr = obj[cand.key];
          if (Array.isArray(arr)) {
            return arr
              .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
              .map((x) => parseGenericJsonRecord(x, cand.label, cand.defaultDialect))
              .filter((x): x is ImportedConnectionDraft => x !== null);
          }
        }

        const single = parseGenericJsonRecord(obj, 'JSON');
        if (single) return [single];
      }

      if (Array.isArray(parsed)) {
        return parsed
          .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
          .map((x) => parseGenericJsonRecord(x, 'DBX / JSON'))
          .filter((x): x is ImportedConnectionDraft => x !== null);
      }
    } catch {
      // Fall through to line-based URL / connection-string parsing
    }
  }

  const out: ImportedConnectionDraft[] = [];
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('--')) continue;

    const fromUrl = parseConnectionUrl(line);
    if (fromUrl) {
      out.push({
        sourceTool: 'Connection URL',
        name:
          fromUrl.dialect === 'sqlite'
            ? fromUrl.sqlitePath?.split(/[/\\]/).pop() || 'SQLite'
            : `${fromUrl.dialect.toUpperCase()} (${fromUrl.host}:${fromUrl.port ?? ''})`,
        ...fromUrl,
        database: fromUrl.database || (fromUrl.dialect === 'mssql' ? 'master' : ''),
      });
      continue;
    }

    const fromAdo = parseAdoNetConnectionString(line);
    if (fromAdo) {
      out.push(fromAdo);
    }
  }

  return out;
}
