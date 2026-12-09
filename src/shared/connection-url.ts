import type { DbDialect, MssqlAuthType } from './types';

export interface ConnectionUrlFields {
  dialect: DbDialect;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  database?: string;
  ssl?: boolean;
  authType?: MssqlAuthType;
  sqlitePath?: string;
}

export function buildConnectionUrl(fields: ConnectionUrlFields): string {
  if (fields.dialect === 'sqlite') {
    const p = (fields.sqlitePath || '').trim() || 'database.sqlite';
    return `sqlite://${p}`;
  }

  const scheme =
    fields.dialect === 'postgres'
      ? 'postgresql'
      : fields.dialect === 'mssql'
        ? 'mssql'
        : 'mysql';

  const defaultPort =
    fields.dialect === 'mssql' ? 1433 : fields.dialect === 'postgres' ? 5432 : 3306;
  const host = (fields.host || '').trim() || '127.0.0.1';
  const port = fields.port || defaultPort;

  const isWinAuth = fields.dialect === 'mssql' && fields.authType === 'windows';
  const userPart =
    !isWinAuth && fields.username && fields.username.trim().length > 0
      ? `${encodeURIComponent(fields.username.trim())}@`
      : '';

  const dbTrimmed = (fields.database || '').trim();
  const dbPart = dbTrimmed.length > 0 ? `/${encodeURIComponent(dbTrimmed)}` : '';

  const queryParams: string[] = [];
  if (isWinAuth) {
    queryParams.push('trusted_connection=true');
  }
  if (fields.ssl) {
    queryParams.push(fields.dialect === 'postgres' ? 'sslmode=require' : 'ssl=true');
  }
  const queryPart = queryParams.length > 0 ? `?${queryParams.join('&')}` : '';

  return `${scheme}://${userPart}${host}:${port}${dbPart}${queryPart}`;
}

export function parseConnectionUrl(rawUrl: string): ConnectionUrlFields | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const sqliteMatch = /^sqlite:\/\/(.+)$/i.exec(trimmed);
  if (sqliteMatch) {
    return {
      dialect: 'sqlite',
      sqlitePath: sqliteMatch[1].trim(),
      database: 'main',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const proto = parsed.protocol.replace(/:$/, '').toLowerCase();
  let dialect: DbDialect;
  if (proto === 'mysql' || proto === 'mariadb') {
    dialect = 'mysql';
  } else if (proto === 'postgres' || proto === 'postgresql') {
    dialect = 'postgres';
  } else if (proto === 'mssql' || proto === 'sqlserver') {
    dialect = 'mssql';
  } else {
    return null;
  }

  const defaultPort =
    dialect === 'mssql' ? 1433 : dialect === 'postgres' ? 5432 : 3306;
  const port = parsed.port ? Number.parseInt(parsed.port, 10) : defaultPort;
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  const sslParam =
    parsed.searchParams.get('ssl') ||
    parsed.searchParams.get('sslmode') ||
    parsed.searchParams.get('encrypt');
  const ssl = Boolean(
    sslParam && /^(?:true|1|yes|require|verify-full|verify-ca)$/i.test(sslParam)
  );

  return {
    dialect,
    host: parsed.hostname || '127.0.0.1',
    port: Number.isFinite(port) ? port : defaultPort,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    database,
    ssl,
  };
}
