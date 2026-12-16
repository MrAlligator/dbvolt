import { quoteIdent } from './sql-mutations';
import type { CellValue, ColumnMeta, DbDialect } from './types';

export const LINKED_DEFAULT_CATALOG_SENTINEL = '(default)';

export interface LinkedServerInfo {
  name: string;
  product: string;
  provider: string;
  dataSource: string;
  defaultCatalog: string;
}

export interface LinkedObjectSummary {
  catalog: string;
  schema: string;
  name: string;
  kind: 'table' | 'view';
}

function escapeSqlLiteral(val: string): string {
  return val.replace(/'/g, "''");
}

function findColIdx(columns: ColumnMeta[], candidates: string[]): number {
  const lower = columns.map((c) => c.name.toLowerCase());
  for (const cand of candidates) {
    const idx = lower.indexOf(cand.toLowerCase());
    if (idx !== -1) return idx;
  }
  return -1;
}

function asStr(val: CellValue | undefined): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

export function buildListLinkedServersQuery(dialect: DbDialect): string {
  switch (dialect) {
    case 'mssql':
      return `SELECT
  s.name AS server_name,
  ISNULL(s.product, N'') AS product,
  ISNULL(s.provider, N'') AS provider,
  ISNULL(s.data_source, N'') AS data_source,
  ISNULL(s.catalog, N'') AS default_catalog
FROM sys.servers s
WHERE s.is_linked = 1
ORDER BY s.name ASC;`;

    case 'postgres':
      return `SELECT
  srv.srvname AS server_name,
  'PostgreSQL FDW' AS product,
  fdw.fdwname AS provider,
  COALESCE(
    (SELECT option_value FROM pg_options_to_table(srv.srvoptions) WHERE option_name = 'host' LIMIT 1),
    ''
  ) AS data_source,
  COALESCE(
    (SELECT option_value FROM pg_options_to_table(srv.srvoptions) WHERE option_name = 'dbname' LIMIT 1),
    ''
  ) AS default_catalog
FROM pg_catalog.pg_foreign_server srv
JOIN pg_catalog.pg_foreign_data_wrapper fdw ON fdw.oid = srv.srvfdw
ORDER BY srv.srvname ASC;`;

    case 'mysql':
      return `SELECT DISTINCT
  TABLE_SCHEMA AS server_name,
  'MySQL FEDERATED' AS product,
  'FEDERATED' AS provider,
  '' AS data_source,
  TABLE_SCHEMA AS default_catalog
FROM INFORMATION_SCHEMA.TABLES
WHERE UPPER(ENGINE) = 'FEDERATED'
ORDER BY TABLE_SCHEMA ASC;`;

    case 'oracle':
      return `SELECT DB_LINK AS server_name, 'Oracle' AS product, '' AS provider, HOST AS data_source, USERNAME AS default_catalog FROM ALL_DB_LINKS ORDER BY DB_LINK ASC;`;
    case 'mongodb':
    case 'duckdb':
    case 'odbc':
    case 'clickhouse':
      return '';
    case 'sqlite':
      return `PRAGMA database_list;`;
  }
}

export function parseLinkedServersRows(
  dialect: DbDialect,
  columns: ColumnMeta[],
  rows: CellValue[][]
): LinkedServerInfo[] {
  if (dialect === 'sqlite') {
    const nameIdx = findColIdx(columns, ['name']);
    const fileIdx = findColIdx(columns, ['file']);
    const out: LinkedServerInfo[] = [];
    for (const row of rows) {
      const name = asStr(nameIdx >= 0 ? row[nameIdx] : row[1]);
      if (!name || name === 'main' || name === 'temp') continue;
      const file = asStr(fileIdx >= 0 ? row[fileIdx] : row[2]);
      out.push({
        name,
        product: 'SQLite',
        provider: 'ATTACH',
        dataSource: file,
        defaultCatalog: name,
      });
    }
    return out;
  }

  const nameIdx = findColIdx(columns, ['server_name', 'srvname', 'name']);
  const prodIdx = findColIdx(columns, ['product', 'srvtype']);
  const provIdx = findColIdx(columns, ['provider', 'fdwname']);
  const srcIdx = findColIdx(columns, ['data_source', 'host']);
  const catIdx = findColIdx(columns, ['default_catalog', 'catalog', 'dbname']);

  const out: LinkedServerInfo[] = [];
  for (const row of rows) {
    const name = asStr(nameIdx >= 0 ? row[nameIdx] : row[0]);
    if (!name) continue;
    out.push({
      name,
      product: prodIdx >= 0 ? asStr(row[prodIdx]) : '',
      provider: provIdx >= 0 ? asStr(row[provIdx]) : '',
      dataSource: srcIdx >= 0 ? asStr(row[srcIdx]) : '',
      defaultCatalog: catIdx >= 0 ? asStr(row[catIdx]) : '',
    });
  }
  return out;
}

export function buildListLinkedCatalogsQuery(dialect: DbDialect, serverName: string): string {
  if (dialect === 'mssql') {
    return `EXEC sys.sp_catalogs @server_name = N'${escapeSqlLiteral(serverName)}';`;
  }
  return '';
}

export function parseLinkedCatalogsRows(
  columns: ColumnMeta[],
  rows: CellValue[][]
): string[] {
  const catIdx = findColIdx(columns, ['CATALOG_NAME', 'catalog_name', 'name']);
  const seen = new Set<string>();
  for (const row of rows) {
    const name = asStr(catIdx >= 0 ? row[catIdx] : row[0]);
    if (name) {
      seen.add(name);
    }
  }
  return Array.from(seen).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

export function buildListLinkedObjectsQuery(
  dialect: DbDialect,
  serverName: string,
  catalog: string
): string {
  const escSrv = escapeSqlLiteral(serverName);
  const escCat = escapeSqlLiteral(catalog);

  switch (dialect) {
    case 'mssql':
      if (!catalog || catalog === LINKED_DEFAULT_CATALOG_SENTINEL) {
        return `EXEC sys.sp_tables_ex @table_server = N'${escSrv}';`;
      }
      return `EXEC sys.sp_tables_ex @table_server = N'${escSrv}', @table_catalog = N'${escCat}';`;

    case 'postgres':
      return `SELECT
  '' AS TABLE_CAT,
  n.nspname AS TABLE_SCHEM,
  c.relname AS TABLE_NAME,
  'TABLE' AS TABLE_TYPE
FROM pg_catalog.pg_foreign_table ft
JOIN pg_catalog.pg_foreign_server srv ON srv.oid = ft.ftserver
JOIN pg_catalog.pg_class c ON c.oid = ft.ftrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE srv.srvname = '${escSrv}'
ORDER BY n.nspname ASC, c.relname ASC;`;

    case 'mysql':
      return `SELECT
  TABLE_SCHEMA AS TABLE_CAT,
  '' AS TABLE_SCHEM,
  TABLE_NAME AS TABLE_NAME,
  'TABLE' AS TABLE_TYPE
FROM INFORMATION_SCHEMA.TABLES
WHERE UPPER(ENGINE) = 'FEDERATED' AND TABLE_SCHEMA = '${escSrv}'
ORDER BY TABLE_NAME ASC;`;

    case 'oracle':
    case 'mongodb':
    case 'duckdb':
    case 'odbc':
    case 'clickhouse':
      return '';
    case 'sqlite': {
      const qDb = quoteIdent('sqlite', serverName);
      return `SELECT
  '${escSrv}' AS TABLE_CAT,
  '' AS TABLE_SCHEM,
  name AS TABLE_NAME,
  UPPER(type) AS TABLE_TYPE
FROM ${qDb}.sqlite_master
WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'
ORDER BY name ASC;`;
    }
  }
}

export function parseLinkedObjectsRows(
  _dialect: DbDialect,
  columns: ColumnMeta[],
  rows: CellValue[][],
  fallbackCatalog = LINKED_DEFAULT_CATALOG_SENTINEL
): LinkedObjectSummary[] {
  const catIdx = findColIdx(columns, ['TABLE_CAT', 'table_cat', 'catalog']);
  const schemIdx = findColIdx(columns, ['TABLE_SCHEM', 'table_schem', 'schema_name', 'schema']);
  const nameIdx = findColIdx(columns, ['TABLE_NAME', 'table_name', 'object_name', 'name']);
  const typeIdx = findColIdx(columns, ['TABLE_TYPE', 'table_type', 'object_type', 'type']);

  const out: LinkedObjectSummary[] = [];
  for (const row of rows) {
    const name = asStr(nameIdx >= 0 ? row[nameIdx] : row[2]);
    if (!name) continue;

    const rawType = asStr(typeIdx >= 0 ? row[typeIdx] : row[3]).toUpperCase();
    if (rawType.includes('SYSTEM')) {
      continue;
    }
    const kind: 'table' | 'view' = rawType.includes('VIEW') ? 'view' : 'table';
    const catalog = asStr(catIdx >= 0 ? row[catIdx] : row[0]) || fallbackCatalog;
    const schema = asStr(schemIdx >= 0 ? row[schemIdx] : row[1]);

    out.push({ catalog, schema, name, kind });
  }

  return out.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'table' ? -1 : 1;
    const sCmp = a.schema.localeCompare(b.schema, undefined, { sensitivity: 'base' });
    if (sCmp !== 0) return sCmp;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

export function buildLinkedObjectFourPartName(
  dialect: DbDialect,
  serverName: string,
  catalog: string,
  schema: string,
  objectName: string
): string {
  if (dialect === 'mssql') {
    const srvQ = quoteIdent('mssql', serverName);
    const catQ =
      catalog && catalog !== LINKED_DEFAULT_CATALOG_SENTINEL ? quoteIdent('mssql', catalog) : '';
    const schQ = schema ? quoteIdent('mssql', schema) : '';
    const objQ = quoteIdent('mssql', objectName);
    return `${srvQ}.${catQ}.${schQ}.${objQ}`;
  }
  if (dialect === 'postgres') {
    return schema
      ? `${quoteIdent('postgres', schema)}.${quoteIdent('postgres', objectName)}`
      : quoteIdent('postgres', objectName);
  }
  if (dialect === 'mysql') {
    return `${quoteIdent('mysql', serverName)}.${quoteIdent('mysql', objectName)}`;
  }
  return `${quoteIdent('sqlite', serverName)}.${quoteIdent('sqlite', objectName)}`;
}

export function buildLinkedObjectSelectSql(
  dialect: DbDialect,
  serverName: string,
  catalog: string,
  schema: string,
  objectName: string
): string {
  const ref = buildLinkedObjectFourPartName(dialect, serverName, catalog, schema, objectName);
  if (dialect === 'mssql') {
    return `SELECT TOP (100) * FROM ${ref};`;
  }
  return `SELECT * FROM ${ref} LIMIT 100;`;
}

export function buildLinkedObjectOpenQuerySql(
  serverName: string,
  catalog: string,
  schema: string,
  objectName: string
): string {
  const srvQ = quoteIdent('mssql', serverName);
  const parts: string[] = [];
  if (catalog && catalog !== LINKED_DEFAULT_CATALOG_SENTINEL) {
    parts.push(quoteIdent('mssql', catalog));
  }
  if (schema) {
    parts.push(quoteIdent('mssql', schema));
  } else if (parts.length > 0) {
    parts.push('');
  }
  parts.push(quoteIdent('mssql', objectName));
  const remoteTarget = parts.join('.');
  const innerSql = `SELECT TOP (100) * FROM ${remoteTarget}`;
  return `SELECT * FROM OPENQUERY(${srvQ}, '${escapeSqlLiteral(innerSql)}');`;
}

export function buildTestLinkedServerQuery(serverName: string): string {
  return `EXEC sys.sp_testlinkedserver @servername = N'${escapeSqlLiteral(serverName)}';`;
}

export function buildInspectLinkedServerPropertiesSql(
  dialect: DbDialect,
  serverName?: string
): string {
  if (dialect === 'mssql') {
    const filter = serverName
      ? `AND s.name = N'${escapeSqlLiteral(serverName)}'`
      : '';
    return `SELECT
  s.name AS [Linked_Server],
  s.product AS [Product],
  s.provider AS [Provider],
  s.data_source AS [Data_Source],
  s.catalog AS [Default_Catalog],
  ll.uses_self_credential AS [Self_Credential],
  ISNULL(sp.name, N'(All Local Logins)') AS [Local_Login],
  ll.remote_name AS [Remote_Login],
  s.is_data_access_enabled AS [Data_Access],
  s.is_rpc_out_enabled AS [RPC_Out],
  s.modify_date AS [Modified_At]
FROM sys.servers s
LEFT JOIN sys.linked_logins ll ON ll.server_id = s.server_id
LEFT JOIN sys.server_principals sp ON sp.principal_id = ll.local_principal_id
WHERE s.is_linked = 1 ${filter}
ORDER BY s.name ASC;`;
  }
  return buildListLinkedServersQuery(dialect);
}

export function buildNewLinkedServerTemplateSql(dialect: DbDialect): string {
  switch (dialect) {
    case 'mssql':
      return `-- Register a new SQL Server Linked Server
EXEC master.dbo.sp_addlinkedserver
  @server = N'REMOTE_SERVER_ALIAS',
  @srvproduct = N'',
  @provider = N'MSOLEDBSQL',
  @datasrc = N'192.168.1.100,1433',
  @catalog = N'master';

EXEC master.dbo.sp_addlinkedsrvlogin
  @rmtsrvname = N'REMOTE_SERVER_ALIAS',
  @useself = N'False',
  @locallogin = NULL,
  @rmtuser = N'sa',
  @rmtpassword = N'YourStrongPassword!';

-- Verify connectivity:
EXEC sys.sp_testlinkedserver @servername = N'REMOTE_SERVER_ALIAS';
`;
    case 'postgres':
      return `-- Register a PostgreSQL Foreign Server (postgres_fdw)
CREATE EXTENSION IF NOT EXISTS postgres_fdw;

CREATE SERVER remote_pg_server
  FOREIGN DATA WRAPPER postgres_fdw
  OPTIONS (host '192.168.1.100', port '5432', dbname 'remote_db');

CREATE USER MAPPING FOR CURRENT_USER
  SERVER remote_pg_server
  OPTIONS (user 'postgres', password 'secret');
`;
    case 'oracle':
      return `-- Create an Oracle Database Link\nCREATE DATABASE LINK my_link CONNECT TO remote_user IDENTIFIED BY "password" USING 'host:1521/ORCLPDB1';\n`;
    case 'mongodb':
    case 'duckdb':
    case 'odbc':
    case 'clickhouse':
      return '';
    case 'sqlite':
      return `-- Attach an external SQLite database file into the current session
ATTACH DATABASE 'D:\\path\\to\\external.sqlite' AS external_db;
`;
    case 'mysql':
      return `-- Create a FEDERATED table pointing to a remote MySQL server
-- (Requires FEDERATED storage engine enabled on server)
SHOW ENGINES;
`;
  }
}

export type LinkedServerAuthMode = 'remote_credentials' | 'self_impersonate' | 'no_security';

export interface CreateLinkedServerInput {
  serverName: string;
  provider?: string;
  product?: string;
  host?: string;
  port?: string;
  defaultCatalog?: string;
  providerString?: string;
  authMode?: LinkedServerAuthMode;
  remoteUser?: string;
  remotePassword?: string;
  enableRpc?: boolean;
  createFdwExtension?: boolean;
  sqliteFilePath?: string;
}

const MSSQL_SQL_PROVIDERS = new Set([
  'MSOLEDBSQL',
  'MSOLEDBSQL19',
  'SQLNCLI11',
  'SQLNCLI10',
  'SQLNCLI',
  'SQLOLEDB',
]);

export function parseOleDbProvidersRows(
  columns: ColumnMeta[],
  rows: CellValue[][]
): string[] {
  const nameIdx = findColIdx(columns, ['Provider Name', 'provider_name', 'ParseName', 'name']);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const name = asStr(nameIdx >= 0 ? row[nameIdx] : row[0]);
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

export function pickBestMssqlOleDbProvider(installedProviders: string[]): string {
  const upperMap = new Map<string, string>();
  for (const p of installedProviders) {
    upperMap.set(p.toUpperCase(), p);
  }
  const preferredOrder = ['MSOLEDBSQL', 'MSOLEDBSQL19', 'SQLNCLI11', 'SQLOLEDB'];
  for (const candidate of preferredOrder) {
    const found = upperMap.get(candidate);
    if (found) return found;
  }
  return 'SQLOLEDB';
}

export function buildCreateLinkedServerStatements(
  dialect: DbDialect,
  input: CreateLinkedServerInput
): string[] {
  const name = input.serverName.trim();
  const host = (input.host ?? '').trim();
  const port = (input.port ?? '').trim();
  const catalog = (input.defaultCatalog ?? '').trim();
  const authMode: LinkedServerAuthMode = input.authMode ?? 'remote_credentials';
  const remoteUser = (input.remoteUser ?? '').trim();
  const remotePass = input.remotePassword ?? '';

  if (dialect === 'mssql') {
    const provider = (input.provider || 'SQLOLEDB').trim();
    const isSqlProvider = MSSQL_SQL_PROVIDERS.has(provider.toUpperCase());
    // When using an OLE DB provider with custom alias, @srvproduct MUST be empty string N'' for SQL Server providers
    const srvProduct = isSqlProvider ? '' : (input.product ?? '').trim();

    let dataSource = host;
    if (
      isSqlProvider &&
      host &&
      port &&
      !host.includes('\\') &&
      !host.includes(',')
    ) {
      dataSource = `${host},${port}`;
    }

    let provStr = (input.providerString ?? '').trim();
    if (!provStr && provider.toUpperCase() === 'MSOLEDBSQL19') {
      // Driver 19 enforces certificate validation by default unless TrustServerCertificate=yes
      provStr = 'TrustServerCertificate=yes;';
    }

    const addParams: string[] = [
      `  @server = N'${escapeSqlLiteral(name)}'`,
      `  @srvproduct = N'${escapeSqlLiteral(srvProduct)}'`,
      `  @provider = N'${escapeSqlLiteral(provider)}'`,
    ];
    if (dataSource) {
      addParams.push(`  @datasrc = N'${escapeSqlLiteral(dataSource)}'`);
    }
    if (provStr) {
      addParams.push(`  @provstr = N'${escapeSqlLiteral(provStr)}'`);
    }
    if (catalog) {
      addParams.push(`  @catalog = N'${escapeSqlLiteral(catalog)}'`);
    }

    const stmts: string[] = [
      `EXEC master.dbo.sp_addlinkedserver\n${addParams.join(',\n')};`,
    ];

    if (authMode === 'remote_credentials') {
      stmts.push(
        `EXEC master.dbo.sp_addlinkedsrvlogin\n` +
          `  @rmtsrvname = N'${escapeSqlLiteral(name)}',\n` +
          `  @useself = N'False',\n` +
          `  @locallogin = NULL,\n` +
          `  @rmtuser = N'${escapeSqlLiteral(remoteUser)}',\n` +
          `  @rmtpassword = N'${escapeSqlLiteral(remotePass)}';`
      );
    } else if (authMode === 'self_impersonate') {
      stmts.push(
        `EXEC master.dbo.sp_addlinkedsrvlogin\n` +
          `  @rmtsrvname = N'${escapeSqlLiteral(name)}',\n` +
          `  @useself = N'True',\n` +
          `  @locallogin = NULL;`
      );
    }

    stmts.push(
      `EXEC master.dbo.sp_serveroption @server = N'${escapeSqlLiteral(name)}', @optname = N'data access', @optvalue = N'true';`
    );
    if (input.enableRpc) {
      stmts.push(
        `EXEC master.dbo.sp_serveroption @server = N'${escapeSqlLiteral(name)}', @optname = N'rpc', @optvalue = N'true';`,
        `EXEC master.dbo.sp_serveroption @server = N'${escapeSqlLiteral(name)}', @optname = N'rpc out', @optvalue = N'true';`
      );
    }

    return stmts;
  }

  if (dialect === 'postgres') {
    const stmts: string[] = [];
    if (input.createFdwExtension !== false) {
      stmts.push('CREATE EXTENSION IF NOT EXISTS postgres_fdw;');
    }
    const opts: string[] = [];
    if (host) opts.push(`host '${escapeSqlLiteral(host)}'`);
    if (port) opts.push(`port '${escapeSqlLiteral(port)}'`);
    if (catalog) opts.push(`dbname '${escapeSqlLiteral(catalog)}'`);
    const qSrv = quoteIdent('postgres', name);
    stmts.push(
      `CREATE SERVER ${qSrv} FOREIGN DATA WRAPPER postgres_fdw${
        opts.length > 0 ? ` OPTIONS (${opts.join(', ')})` : ''
      };`
    );
    if (authMode === 'remote_credentials' && remoteUser) {
      stmts.push(
        `CREATE USER MAPPING FOR CURRENT_USER SERVER ${qSrv} OPTIONS (user '${escapeSqlLiteral(
          remoteUser
        )}', password '${escapeSqlLiteral(remotePass)}');`
      );
    }
    return stmts;
  }

  if (dialect === 'sqlite') {
    const filePath = (input.sqliteFilePath || host || '').trim();
    const qAlias = quoteIdent('sqlite', name);
    return [`ATTACH DATABASE '${escapeSqlLiteral(filePath)}' AS ${qAlias};`];
  }

  // MySQL / MariaDB CREATE SERVER
  const qMysqlSrv = quoteIdent('mysql', name);
  const parsedPort = Number.parseInt(port || '3306', 10) || 3306;
  return [
    `CREATE SERVER ${qMysqlSrv} FOREIGN DATA WRAPPER mysql OPTIONS (` +
      `HOST '${escapeSqlLiteral(host || 'localhost')}', ` +
      `DATABASE '${escapeSqlLiteral(catalog)}', ` +
      `USER '${escapeSqlLiteral(remoteUser)}', ` +
      `PASSWORD '${escapeSqlLiteral(remotePass)}', ` +
      `PORT ${parsedPort});`,
  ];
}

export function buildDropLinkedServerStatement(
  dialect: DbDialect,
  serverName: string
): string {
  switch (dialect) {
    case 'mssql':
      return `EXEC master.dbo.sp_dropserver @server = N'${escapeSqlLiteral(
        serverName
      )}', @droplogins = 'droplogins';`;
    case 'postgres':
      return `DROP SERVER IF EXISTS ${quoteIdent('postgres', serverName)} CASCADE;`;
    case 'mysql':
      return `DROP SERVER IF EXISTS ${quoteIdent('mysql', serverName)};`;
    case 'oracle':
      return `DROP DATABASE LINK ${quoteIdent('oracle', serverName)};`;
    case 'mongodb':
    case 'duckdb':
    case 'odbc':
    case 'clickhouse':
      return '';
    case 'sqlite':
      return `DETACH DATABASE ${quoteIdent('sqlite', serverName)};`;
  }
}
