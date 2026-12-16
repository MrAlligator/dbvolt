import { quoteIdent } from './sql-mutations';
import type { ColumnMeta, ConnectionProfile, DbDialect } from './types';

export type DiagnosticKind =
  | 'databaseOverview'
  | 'sessions'
  | 'locks'
  | 'jobs'
  | 'usersRoles'
  | 'permissions'
  | 'serverProperties'
  | 'encodings'
  | 'collations'
  | 'extensions'
  | 'availableExtensions';

export function formatConnectionSubtitle(
  conn: Pick<ConnectionProfile, 'dialect' | 'host' | 'port' | 'database' | 'sqlitePath'>
): string {
  if (conn.dialect === 'sqlite') {
    const raw = conn.sqlitePath || conn.database || 'sqlite';
    const parts = raw.split(/[/\\]/);
    return parts[parts.length - 1] || raw;
  }
  const host = (conn.host || 'localhost').trim();
  if (conn.dialect === 'mssql' && host.includes('\\')) {
    return host;
  }
  const defaultPort =
    conn.dialect === 'mssql' ? 1433 : conn.dialect === 'postgres' ? 5432 : 3306;
  const port = conn.port || defaultPort;
  return `${host}:${port}`;
}

export function getAdministerItemsForDialect(dialect: DbDialect): DiagnosticKind[] {
  if (dialect === 'sqlite') {
    return ['sessions', 'locks'];
  }
  return ['sessions', 'locks', 'jobs', 'usersRoles', 'permissions'];
}

export function getSystemInfoItemsForDialect(dialect: DbDialect): DiagnosticKind[] {
  switch (dialect) {
    case 'postgres':
      return [
        'serverProperties',
        'encodings',
        'collations',
        'extensions',
        'availableExtensions',
      ];
    case 'mysql':
      return [
        'serverProperties',
        'encodings',
        'collations',
        'extensions',
        'availableExtensions',
      ];
    case 'mssql':
      return ['serverProperties', 'encodings', 'collations', 'extensions'];
    case 'sqlite':
      return ['serverProperties', 'encodings', 'collations', 'extensions'];
    case 'oracle':
    case 'mongodb':
    case 'duckdb':
    case 'odbc':
    case 'clickhouse':
      return ['serverProperties', 'encodings', 'collations'];
  }
}

export function buildDiagnosticQuery(args: {
  dialect: DbDialect;
  kind: DiagnosticKind;
  database: string;
}): string {
  const { dialect, kind, database } = args;
  const esc = (s: string) => s.replace(/'/g, "''");

  if (dialect === 'mssql') {
    const dbName = database || 'master';
    const dbQ = quoteIdent('mssql', dbName);
    switch (kind) {
      case 'databaseOverview':
        return `SELECT
  s.name AS [Schema],
  t.name AS [Table],
  SUM(CASE WHEN i.index_id IN (0, 1) THEN p.rows ELSE 0 END) AS [Row_Count],
  CAST(ROUND(SUM(a.total_pages) * 8.0 / 1024, 2) AS DECIMAL(18, 2)) AS [Total_MB],
  CAST(ROUND(SUM(a.used_pages) * 8.0 / 1024, 2) AS DECIMAL(18, 2)) AS [Used_MB],
  t.create_date AS [Created_At],
  t.modify_date AS [Modified_At]
FROM ${dbQ}.sys.tables t
INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = t.schema_id
INNER JOIN ${dbQ}.sys.indexes i ON t.object_id = i.object_id
INNER JOIN ${dbQ}.sys.partitions p ON i.object_id = p.object_id AND i.index_id = p.index_id
INNER JOIN ${dbQ}.sys.allocation_units a ON p.partition_id = a.container_id
WHERE t.is_ms_shipped = 0
GROUP BY s.name, t.name, t.create_date, t.modify_date
ORDER BY SUM(a.total_pages) DESC, t.name ASC;`;

      case 'sessions':
        return `SELECT
  es.session_id AS [SPID],
  es.login_name AS [Login],
  es.host_name AS [Host],
  es.program_name AS [Program],
  DB_NAME(es.database_id) AS [Database],
  es.status AS [Status],
  er.command AS [Command],
  er.blocking_session_id AS [Blocked_By],
  es.cpu_time AS [CPU_ms],
  es.last_request_start_time AS [Last_Request],
  SUBSTRING(st.text, 1, 500) AS [Current_SQL]
FROM sys.dm_exec_sessions es
LEFT JOIN sys.dm_exec_requests er ON er.session_id = es.session_id
OUTER APPLY sys.dm_exec_sql_text(er.sql_handle) st
WHERE es.is_user_process = 1
ORDER BY es.session_id ASC;`;

      case 'locks':
        return `SELECT
  tl.request_session_id AS [SPID],
  DB_NAME(tl.resource_database_id) AS [Database],
  tl.resource_type AS [Resource_Type],
  tl.request_mode AS [Lock_Mode],
  tl.request_status AS [Status],
  er.blocking_session_id AS [Blocked_By],
  er.wait_type AS [Wait_Type],
  er.wait_time AS [Wait_ms]
FROM sys.dm_tran_locks tl
LEFT JOIN sys.dm_exec_requests er ON er.session_id = tl.request_session_id
WHERE tl.request_session_id <> @@SPID
ORDER BY tl.request_status DESC, tl.request_session_id ASC;`;

      case 'jobs':
        return `IF OBJECT_ID('msdb.dbo.sysjobs') IS NOT NULL
  SELECT
    j.name AS [Job_Name],
    CASE WHEN j.enabled = 1 THEN 'Enabled' ELSE 'Disabled' END AS [State],
    j.description AS [Description],
    j.date_created AS [Created_At],
    j.date_modified AS [Modified_At]
  FROM msdb.dbo.sysjobs j
  ORDER BY j.name ASC;
ELSE
  SELECT 'msdb.dbo.sysjobs unavailable or insufficient permission' AS [Notice];`;

      case 'usersRoles':
        return `SELECT
  dp.name AS [Principal_Name],
  dp.type_desc AS [Type],
  dp.default_schema_name AS [Default_Schema],
  dp.authentication_type_desc AS [Auth_Type],
  dp.create_date AS [Created_At]
FROM ${dbQ}.sys.database_principals dp
WHERE dp.type IN ('S', 'U', 'G', 'R', 'A', 'E', 'X')
  AND dp.principal_id > 0
ORDER BY dp.type_desc ASC, dp.name ASC;`;

      case 'permissions':
        return `SELECT
  grantee.name AS [Grantee],
  perm.class_desc AS [Class],
  ISNULL(OBJECT_SCHEMA_NAME(perm.major_id, DB_ID('${esc(dbName)}')) + '.' + OBJECT_NAME(perm.major_id, DB_ID('${esc(dbName)}')), DB_NAME(DB_ID('${esc(dbName)}'))) AS [Object],
  perm.permission_name AS [Permission],
  perm.state_desc AS [State],
  grantor.name AS [Grantor]
FROM ${dbQ}.sys.database_permissions perm
INNER JOIN ${dbQ}.sys.database_principals grantee ON grantee.principal_id = perm.grantee_principal_id
LEFT JOIN ${dbQ}.sys.database_principals grantor ON grantor.principal_id = perm.grantor_principal_id
ORDER BY grantee.name ASC, perm.permission_name ASC;`;

      case 'serverProperties':
        return `SELECT
  CAST(SERVERPROPERTY('ServerName') AS NVARCHAR(256)) AS [Server_Name],
  CAST(SERVERPROPERTY('Edition') AS NVARCHAR(256)) AS [Edition],
  CAST(SERVERPROPERTY('ProductVersion') AS NVARCHAR(128)) AS [Version],
  CAST(SERVERPROPERTY('ProductLevel') AS NVARCHAR(128)) AS [Level],
  CAST(SERVERPROPERTY('Collation') AS NVARCHAR(128)) AS [Server_Collation],
  (SELECT sqlserver_start_time FROM sys.dm_os_sys_info) AS [Start_Time];`;

      case 'encodings':
        return `SELECT
  d.name AS [Database],
  d.collation_name AS [Collation],
  CAST(COLLATIONPROPERTY(d.collation_name, 'CodePage') AS INT) AS [Code_Page],
  d.state_desc AS [State],
  d.recovery_model_desc AS [Recovery_Model]
FROM sys.databases d
ORDER BY d.name ASC;`;

      case 'collations':
        return `SELECT TOP (300)
  name AS [Collation],
  description AS [Description]
FROM sys.fn_helpcollations()
ORDER BY name ASC;`;

      case 'extensions':
      case 'availableExtensions':
        return `SELECT
  name AS [Configuration],
  CAST(value AS NVARCHAR(128)) AS [Configured_Value],
  CAST(value_in_use AS NVARCHAR(128)) AS [In_Use],
  description AS [Description]
FROM sys.configurations
ORDER BY name ASC;`;
    }
  }

  if (dialect === 'postgres') {
    switch (kind) {
      case 'databaseOverview':
        return `SELECT
  n.nspname AS "Schema",
  c.relname AS "Table",
  c.reltuples::bigint AS "Est_Rows",
  pg_size_pretty(pg_total_relation_size(c.oid)) AS "Total_Size",
  pg_size_pretty(pg_relation_size(c.oid)) AS "Data_Size",
  pg_size_pretty(pg_indexes_size(c.oid)) AS "Indexes_Size"
FROM pg_catalog.pg_class c
INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'p')
  AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND n.nspname NOT LIKE 'pg_toast%'
ORDER BY pg_total_relation_size(c.oid) DESC, c.relname ASC;`;

      case 'sessions':
        return `SELECT
  pid AS "PID",
  usename AS "User",
  datname AS "Database",
  client_addr::text AS "Client_IP",
  application_name AS "Application",
  state AS "State",
  wait_event_type AS "Wait_Type",
  backend_start AS "Connected_At",
  LEFT(query, 500) AS "Query"
FROM pg_catalog.pg_stat_activity
ORDER BY state ASC NULLS LAST, pid ASC;`;

      case 'locks':
        return `SELECT
  l.pid AS "PID",
  a.usename AS "User",
  l.locktype AS "Lock_Type",
  c.relname AS "Relation",
  l.mode AS "Mode",
  l.granted AS "Granted",
  LEFT(a.query, 300) AS "Query"
FROM pg_catalog.pg_locks l
LEFT JOIN pg_catalog.pg_class c ON c.oid = l.relation
LEFT JOIN pg_catalog.pg_stat_activity a ON a.pid = l.pid
WHERE l.pid <> pg_backend_pid()
ORDER BY l.granted ASC, l.pid ASC;`;

      case 'jobs':
        return `SELECT
  pid AS "PID",
  backend_type AS "Worker_Type",
  backend_start AS "Started_At",
  state AS "State",
  wait_event AS "Wait_Event"
FROM pg_catalog.pg_stat_activity
WHERE backend_type <> 'client backend'
ORDER BY pid ASC;`;

      case 'usersRoles':
        return `SELECT
  rolname AS "Role_Name",
  rolsuper AS "Superuser",
  rolcanlogin AS "Can_Login",
  rolcreatedb AS "Create_DB",
  rolcreaterole AS "Create_Role",
  rolvaliduntil AS "Valid_Until"
FROM pg_catalog.pg_roles
ORDER BY rolcanlogin DESC, rolname ASC;`;

      case 'permissions':
        return `SELECT
  grantee AS "Grantee",
  table_schema AS "Schema",
  table_name AS "Table",
  privilege_type AS "Privilege",
  is_grantable AS "Grantable",
  grantor AS "Grantor"
FROM information_schema.role_table_grants
WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY grantee ASC, table_schema ASC, table_name ASC;`;

      case 'serverProperties':
        return `SELECT
  version() AS "Server_Version",
  current_database() AS "Current_Database",
  pg_size_pretty(pg_database_size(current_database())) AS "Database_Size",
  current_setting('server_encoding') AS "Encoding",
  current_setting('max_connections') AS "Max_Connections",
  pg_postmaster_start_time() AS "Started_At";`;

      case 'encodings':
        return `SELECT
  datname AS "Database",
  pg_catalog.pg_encoding_to_char(encoding) AS "Encoding",
  datcollate AS "Collate",
  datctype AS "Ctype"
FROM pg_catalog.pg_database
WHERE datistemplate = false
ORDER BY datname ASC;`;

      case 'collations':
        return `SELECT
  collname AS "Collation",
  collprovider AS "Provider",
  pg_catalog.pg_encoding_to_char(collencoding) AS "Encoding",
  collcollate AS "LC_Collate"
FROM pg_catalog.pg_collation
ORDER BY collname ASC
LIMIT 300;`;

      case 'extensions':
        return `SELECT
  e.extname AS "Extension",
  e.extversion AS "Version",
  n.nspname AS "Schema",
  e.extrelocatable AS "Relocatable"
FROM pg_catalog.pg_extension e
INNER JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
ORDER BY e.extname ASC;`;

      case 'availableExtensions':
        return `SELECT
  name AS "Extension",
  default_version AS "Default_Version",
  installed_version AS "Installed_Version",
  comment AS "Description"
FROM pg_catalog.pg_available_extensions
ORDER BY (installed_version IS NOT NULL) DESC, name ASC;`;
    }
  }

  if (dialect === 'mysql') {
    const dbLit = esc(database || '');
    switch (kind) {
      case 'databaseOverview':
        return `SELECT
  TABLE_NAME AS \`Table\`,
  ENGINE AS \`Engine\`,
  TABLE_ROWS AS \`Est_Rows\`,
  ROUND((DATA_LENGTH + INDEX_LENGTH) / 1024 / 1024, 2) AS \`Total_MB\`,
  ROUND(DATA_LENGTH / 1024 / 1024, 2) AS \`Data_MB\`,
  ROUND(INDEX_LENGTH / 1024 / 1024, 2) AS \`Index_MB\`,
  TABLE_COLLATION AS \`Collation\`,
  CREATE_TIME AS \`Created_At\`
FROM INFORMATION_SCHEMA.TABLES
WHERE TABLE_SCHEMA = '${dbLit}'
ORDER BY (DATA_LENGTH + INDEX_LENGTH) DESC, TABLE_NAME ASC;`;

      case 'sessions':
        return `SELECT
  ID AS \`ID\`,
  USER AS \`User\`,
  HOST AS \`Host\`,
  DB AS \`Database\`,
  COMMAND AS \`Command\`,
  TIME AS \`Time_s\`,
  STATE AS \`State\`,
  LEFT(INFO, 500) AS \`Query\`
FROM INFORMATION_SCHEMA.PROCESSLIST
ORDER BY TIME DESC, ID ASC;`;

      case 'locks':
        return `SELECT
  trx_id AS \`Trx_ID\`,
  trx_state AS \`State\`,
  trx_started AS \`Started_At\`,
  trx_mysql_thread_id AS \`Thread_ID\`,
  trx_rows_locked AS \`Rows_Locked\`,
  trx_rows_modified AS \`Rows_Modified\`,
  LEFT(trx_query, 400) AS \`Query\`
FROM INFORMATION_SCHEMA.INNODB_TRX
ORDER BY trx_started ASC;`;

      case 'jobs':
        return `SELECT
  EVENT_SCHEMA AS \`Database\`,
  EVENT_NAME AS \`Event_Name\`,
  EVENT_TYPE AS \`Type\`,
  INTERVAL_VALUE AS \`Interval\`,
  INTERVAL_FIELD AS \`Unit\`,
  STATUS AS \`Status\`,
  LAST_EXECUTED AS \`Last_Executed\`
FROM INFORMATION_SCHEMA.EVENTS
ORDER BY EVENT_SCHEMA ASC, EVENT_NAME ASC;`;

      case 'usersRoles':
        return `SELECT DISTINCT
  GRANTEE AS \`User_Host\`,
  MAX(IS_GRANTABLE) AS \`Grant_Option\`,
  COUNT(*) AS \`Global_Privileges\`
FROM INFORMATION_SCHEMA.USER_PRIVILEGES
GROUP BY GRANTEE
ORDER BY GRANTEE ASC;`;

      case 'permissions':
        return `SELECT
  GRANTEE AS \`Grantee\`,
  TABLE_SCHEMA AS \`Schema\`,
  TABLE_NAME AS \`Table\`,
  PRIVILEGE_TYPE AS \`Privilege\`,
  IS_GRANTABLE AS \`Grantable\`
FROM INFORMATION_SCHEMA.TABLE_PRIVILEGES
ORDER BY GRANTEE ASC, TABLE_SCHEMA ASC, TABLE_NAME ASC;`;

      case 'serverProperties':
        return `SELECT
  VERSION() AS \`Server_Version\`,
  @@hostname AS \`Host_Name\`,
  @@character_set_server AS \`Server_Charset\`,
  @@collation_server AS \`Server_Collation\`,
  @@max_connections AS \`Max_Connections\`,
  @@sql_mode AS \`SQL_Mode\`;`;

      case 'encodings':
        return `SELECT
  CHARACTER_SET_NAME AS \`Charset\`,
  DEFAULT_COLLATE_NAME AS \`Default_Collation\`,
  DESCRIPTION AS \`Description\`,
  MAXLEN AS \`Max_Bytes\`
FROM INFORMATION_SCHEMA.CHARACTER_SETS
ORDER BY CHARACTER_SET_NAME ASC;`;

      case 'collations':
        return `SELECT
  COLLATION_NAME AS \`Collation\`,
  CHARACTER_SET_NAME AS \`Charset\`,
  IS_DEFAULT AS \`Is_Default\`,
  IS_COMPILED AS \`Is_Compiled\`
FROM INFORMATION_SCHEMA.COLLATIONS
ORDER BY COLLATION_NAME ASC
LIMIT 300;`;

      case 'extensions':
        return `SELECT
  ENGINE AS \`Storage_Engine\`,
  SUPPORT AS \`Support\`,
  TRANSACTIONS AS \`Transactions\`,
  COMMENT AS \`Description\`
FROM INFORMATION_SCHEMA.ENGINES
ORDER BY ENGINE ASC;`;

      case 'availableExtensions':
        return `SELECT
  PLUGIN_NAME AS \`Plugin\`,
  PLUGIN_VERSION AS \`Version\`,
  PLUGIN_STATUS AS \`Status\`,
  PLUGIN_TYPE AS \`Type\`,
  PLUGIN_DESCRIPTION AS \`Description\`
FROM INFORMATION_SCHEMA.PLUGINS
ORDER BY PLUGIN_NAME ASC;`;
    }
  }

  // SQLite
  switch (kind) {
    case 'databaseOverview':
      return `SELECT
  type AS "Object_Type",
  name AS "Name",
  tbl_name AS "Target_Table"
FROM sqlite_master
WHERE name NOT LIKE 'sqlite_%'
ORDER BY type ASC, name COLLATE NOCASE ASC;`;
    case 'sessions':
      return 'PRAGMA database_list;';
    case 'locks':
      return 'PRAGMA locking_mode;';
    case 'jobs':
      return 'SELECT sqlite_version() AS "SQLite_Version";';
    case 'usersRoles':
    case 'permissions':
      return 'SELECT \'SQLite does not manage database users or permissions\' AS "Notice";';
    case 'serverProperties':
      return 'SELECT sqlite_version() AS "SQLite_Version";';
    case 'encodings':
      return 'PRAGMA encoding;';
    case 'collations':
      return 'PRAGMA collation_list;';
    case 'extensions':
    case 'availableExtensions':
      return 'PRAGMA compile_options;';
  }
}

export function buildSchemaTriggersQuery(
  dialect: DbDialect,
  database: string,
  schema: string
): string {
  const esc = (s: string) => s.replace(/'/g, "''");
  if (dialect === 'mssql') {
    const dbQ = quoteIdent('mssql', database || 'master');
    return `SELECT
  tr.name AS trigger_name,
  tbl.name AS table_name,
  CASE WHEN tr.is_disabled = 1 THEN 'DISABLED' ELSE 'ENABLED' END AS status,
  m.definition AS ddl
FROM ${dbQ}.sys.triggers tr
INNER JOIN ${dbQ}.sys.objects tbl ON tbl.object_id = tr.parent_id
INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = tbl.schema_id
LEFT JOIN ${dbQ}.sys.sql_modules m ON m.object_id = tr.object_id
WHERE s.name = N'${esc(schema || 'dbo')}' AND tr.is_ms_shipped = 0
ORDER BY tr.name ASC;`;
  }
  if (dialect === 'postgres') {
    return `SELECT
  trigger_name,
  event_object_table AS table_name,
  action_timing || ' ' || string_agg(event_manipulation, '/') AS status,
  action_statement AS ddl
FROM information_schema.triggers
WHERE trigger_schema = '${esc(schema || 'public')}'
GROUP BY trigger_name, event_object_table, action_timing, action_statement
ORDER BY trigger_name ASC;`;
  }
  if (dialect === 'mysql') {
    return `SELECT
  TRIGGER_NAME AS trigger_name,
  EVENT_OBJECT_TABLE AS table_name,
  CONCAT(ACTION_TIMING, ' ', EVENT_MANIPULATION) AS status,
  ACTION_STATEMENT AS ddl
FROM INFORMATION_SCHEMA.TRIGGERS
WHERE TRIGGER_SCHEMA = '${esc(database)}'
ORDER BY TRIGGER_NAME ASC;`;
  }
  return `SELECT
  name AS trigger_name,
  tbl_name AS table_name,
  'ENABLED' AS status,
  sql AS ddl
FROM sqlite_master
WHERE type = 'trigger'
ORDER BY name COLLATE NOCASE ASC;`;
}

/** Finds the column index representing the session/process ID for killing queries. */
export function findSessionIdColumnIndex(
  dialect: DbDialect,
  columns: Pick<ColumnMeta, 'name'>[]
): number {
  if (dialect === 'sqlite') return -1;
  const targetNames =
    dialect === 'mssql'
      ? ['spid', 'session_id']
      : dialect === 'postgres'
        ? ['pid']
        : ['id', 'trx_mysql_thread_id'];

  for (const name of targetNames) {
    const idx = columns.findIndex((c) => c.name.trim().toLowerCase() === name);
    if (idx >= 0) return idx;
  }
  return -1;
}

/** Builds a dialect-specific KILL / terminate-backend statement for a validated positive integer session ID. */
export function buildKillSessionSql(
  dialect: DbDialect,
  sessionId: unknown
): string | null {
  if (dialect === 'sqlite') return null;
  const num = typeof sessionId === 'number' ? sessionId : Number(String(sessionId ?? '').trim());
  if (!Number.isInteger(num) || num <= 0) return null;

  switch (dialect) {
    case 'mssql':
      return `KILL ${num};`;
    case 'postgres':
      return `SELECT pg_terminate_backend(${num});`;
    case 'mysql':
      return `KILL ${num};`;
    case 'oracle':
    case 'mongodb':
    case 'duckdb':
    case 'odbc':
    case 'clickhouse':
      return null;
  }
}

/** Builds a cross-object SQL definition search query (Views, Procedures, Functions, Triggers). */
export function buildDefinitionSearchQuery(
  dialect: DbDialect,
  database: string,
  keyword: string
): string {
  const esc = (s: string) => s.replace(/'/g, "''");
  const likeTerm = `%${esc(keyword.trim().replace(/%/g, ''))}%`;

  if (dialect === 'mssql') {
    const dbQ = quoteIdent('mssql', database || 'master');
    return `SELECT TOP 200
  s.name AS [Schema],
  o.name AS [Object_Name],
  o.type_desc AS [Object_Type],
  LEFT(m.definition, 4000) AS [Definition]
FROM ${dbQ}.sys.sql_modules m
INNER JOIN ${dbQ}.sys.objects o ON o.object_id = m.object_id
INNER JOIN ${dbQ}.sys.schemas s ON s.schema_id = o.schema_id
WHERE m.definition LIKE '${likeTerm}'
ORDER BY o.type_desc ASC, s.name ASC, o.name ASC;`;
  }

  if (dialect === 'postgres') {
    return `SELECT
  n.nspname AS "Schema",
  p.proname AS "Object_Name",
  'FUNCTION' AS "Object_Type",
  pg_get_functiondef(p.oid) AS "Definition"
FROM pg_catalog.pg_proc p
INNER JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND p.prosrc ILIKE '${likeTerm}'
UNION ALL
SELECT
  schemaname AS "Schema",
  viewname AS "Object_Name",
  'VIEW' AS "Object_Type",
  definition AS "Definition"
FROM pg_catalog.pg_views
WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
  AND definition ILIKE '${likeTerm}'
LIMIT 200;`;
  }

  if (dialect === 'mysql') {
    const dbEsc = esc(database);
    return `SELECT
  ROUTINE_SCHEMA AS \`Schema\`,
  ROUTINE_NAME AS \`Object_Name\`,
  ROUTINE_TYPE AS \`Object_Type\`,
  ROUTINE_DEFINITION AS \`Definition\`
FROM INFORMATION_SCHEMA.ROUTINES
WHERE ROUTINE_SCHEMA = '${dbEsc}'
  AND ROUTINE_DEFINITION LIKE '${likeTerm}'
UNION ALL
SELECT
  TABLE_SCHEMA AS \`Schema\`,
  TABLE_NAME AS \`Object_Name\`,
  'VIEW' AS \`Object_Type\`,
  VIEW_DEFINITION AS \`Definition\`
FROM INFORMATION_SCHEMA.VIEWS
WHERE TABLE_SCHEMA = '${dbEsc}'
  AND VIEW_DEFINITION LIKE '${likeTerm}'
LIMIT 200;`;
  }

  return `SELECT
  'main' AS "Schema",
  name AS "Object_Name",
  UPPER(type) AS "Object_Type",
  sql AS "Definition"
FROM sqlite_master
WHERE type IN ('view', 'trigger')
  AND sql LIKE '${likeTerm}'
ORDER BY name COLLATE NOCASE ASC
LIMIT 200;`;
}
