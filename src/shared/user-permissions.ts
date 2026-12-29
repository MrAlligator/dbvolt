import { qualifyObject, quoteIdent } from './sql-mutations';
import type { DbDialect } from './types';

export type PermissionAction = 'GRANT' | 'REVOKE';
export type SqlPrivilege = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'EXECUTE' | 'ALL';

export function getListUsersSql(dialect: DbDialect): string | null {
  switch (dialect) {
    case 'mssql':
      return `SELECT
  name AS principal_name,
  type_desc AS principal_type,
  default_schema_name,
  create_date
FROM sys.database_principals
WHERE type IN ('S', 'U', 'G', 'R') AND principal_id > 4
ORDER BY type_desc, name;`;
    case 'postgres':
      return `SELECT
  rolname AS principal_name,
  CASE WHEN rolcanlogin THEN 'USER' ELSE 'ROLE' END AS principal_type,
  rolsuper AS is_superuser,
  rolcreatedb AS can_create_db
FROM pg_roles
WHERE rolname NOT LIKE 'pg_%'
ORDER BY rolname;`;
    case 'mysql':
      return `SELECT
  User AS principal_name,
  Host AS host,
  account_locked
FROM mysql.user
ORDER BY User, Host;`;
    default:
      return null;
  }
}

export function buildCreateUserSql(args: {
  dialect: DbDialect;
  username: string;
  password: string;
  host?: string;
}): string {
  const user = args.username.trim();
  const pwd = args.password.replace(/'/g, "''");
  if (!user) return '-- Enter a username.';

  switch (args.dialect) {
    case 'mssql':
      return `CREATE LOGIN ${quoteIdent('mssql', user)} WITH PASSWORD = N'${pwd}';\nCREATE USER ${quoteIdent('mssql', user)} FOR LOGIN ${quoteIdent('mssql', user)};`;
    case 'postgres':
      return `CREATE ROLE ${quoteIdent('postgres', user)} WITH LOGIN PASSWORD '${pwd}';`;
    case 'mysql': {
      const host = (args.host?.trim() || '%').replace(/'/g, "''");
      return `CREATE USER '${user.replace(/'/g, "''")}'@'${host}' IDENTIFIED BY '${pwd}';`;
    }
    default:
      return `-- User creation is not supported for ${args.dialect.toUpperCase()}.`;
  }
}

export function buildPermissionSql(args: {
  dialect: DbDialect;
  action: PermissionAction;
  privileges: SqlPrivilege[];
  schema: string;
  objectName: string;
  principal: string;
  host?: string;
}): string {
  const principal = args.principal.trim();
  const obj = args.objectName.trim();
  if (!principal || !obj || args.privileges.length === 0) {
    return '-- Select a principal, target object, and at least one privilege.';
  }

  const privList = args.privileges.includes('ALL')
    ? 'ALL PRIVILEGES'
    : args.privileges.join(', ');
  const qObj = qualifyObject(args.dialect, args.schema, obj);
  const prep = args.action === 'GRANT' ? 'TO' : 'FROM';

  if (args.dialect === 'mysql') {
    const host = (args.host?.trim() || '%').replace(/'/g, "''");
    return `${args.action} ${privList} ON ${qObj} ${prep} '${principal.replace(/'/g, "''")}'@'${host}';`;
  }

  return `${args.action} ${privList} ON ${qObj} ${prep} ${quoteIdent(args.dialect, principal)};`;
}
