import { describe, expect, it } from 'vitest';
import {
  buildDefinitionSearchQuery,
  buildDiagnosticQuery,
  buildKillSessionSql,
  buildSchemaTriggersQuery,
  findSessionIdColumnIndex,
  formatConnectionSubtitle,
  getAdministerItemsForDialect,
  getSystemInfoItemsForDialect,
} from '../../src/shared/db-diagnostics';

describe('db-diagnostics: connection subtitle and DBeaver-style tree sections', () => {
  it('formats host:port, named SQL Server instances, and SQLite filenames cleanly for connection headers', () => {
    expect(
      formatConnectionSubtitle({
        dialect: 'postgres',
        host: 'aws-0-ap-northeast-1.pooler.supabase.com',
        port: 5432,
        database: 'postgres',
      })
    ).toBe('aws-0-ap-northeast-1.pooler.supabase.com:5432');

    expect(
      formatConnectionSubtitle({
        dialect: 'mssql',
        host: 'localhost\\SQLEXPRESS',
        port: 1433,
        database: 'master',
      })
    ).toBe('localhost\\SQLEXPRESS');

    expect(
      formatConnectionSubtitle({
        dialect: 'sqlite',
        database: 'main',
        sqlitePath: 'D:\\data\\finance_tracker.sqlite',
      })
    ).toBe('finance_tracker.sqlite');
  });

  it('returns dialect-appropriate Administer and System Info diagnostic nodes (including Postgres extensions and MSSQL jobs)', () => {
    const pgSys = getSystemInfoItemsForDialect('postgres');
    expect(pgSys).toContain('extensions');
    expect(pgSys).toContain('availableExtensions');
    expect(pgSys).toContain('collations');
    expect(pgSys).toContain('encodings');

    const mssqlAdmin = getAdministerItemsForDialect('mssql');
    expect(mssqlAdmin).toEqual(['sessions', 'locks', 'jobs', 'usersRoles', 'permissions']);

    const sqliteAdmin = getAdministerItemsForDialect('sqlite');
    expect(sqliteAdmin).toEqual(['sessions', 'locks']);
  });

  it('builds valid read-only diagnostic SQL queries across MSSQL, Postgres, MySQL, and SQLite', () => {
    expect(
      buildDiagnosticQuery({
        dialect: 'mssql',
        kind: 'databaseOverview',
        database: 'asset_db',
      })
    ).toContain('[asset_db].sys.tables');

    expect(
      buildDiagnosticQuery({
        dialect: 'postgres',
        kind: 'sessions',
        database: 'postgres',
      })
    ).toContain('pg_stat_activity');

    expect(
      buildDiagnosticQuery({
        dialect: 'postgres',
        kind: 'extensions',
        database: 'postgres',
      })
    ).toContain('pg_extension');

    expect(
      buildDiagnosticQuery({
        dialect: 'mysql',
        kind: 'sessions',
        database: 'shop',
      })
    ).toContain('INFORMATION_SCHEMA.PROCESSLIST');

    expect(
      buildDiagnosticQuery({
        dialect: 'sqlite',
        kind: 'collations',
        database: 'main',
      })
    ).toContain('PRAGMA collation_list');

    expect(buildSchemaTriggersQuery('mssql', 'asset_db', 'dbo')).toContain(
      '[asset_db].sys.triggers'
    );
    expect(buildSchemaTriggersQuery('postgres', 'appdb', 'public')).toContain(
      'information_schema.triggers'
    );
  });

  it('locates session ID columns and builds validated KILL / terminate statements per dialect', () => {
    expect(findSessionIdColumnIndex('mssql', [{ name: 'Login' }, { name: 'SPID' }])).toBe(1);
    expect(findSessionIdColumnIndex('postgres', [{ name: 'PID' }, { name: 'User' }])).toBe(0);
    expect(findSessionIdColumnIndex('mysql', [{ name: 'ID' }])).toBe(0);
    expect(findSessionIdColumnIndex('sqlite', [{ name: 'PID' }])).toBe(-1);

    expect(buildKillSessionSql('mssql', 54)).toBe('KILL 54;');
    expect(buildKillSessionSql('postgres', '1284')).toBe('SELECT pg_terminate_backend(1284);');
    expect(buildKillSessionSql('mysql', 99)).toBe('KILL 99;');
    expect(buildKillSessionSql('mssql', '54; DROP TABLE x')).toBeNull();
    expect(buildKillSessionSql('sqlite', 1)).toBeNull();
  });

  it('builds Users & Roles and Permissions diagnostic queries for MSSQL, Postgres, and MySQL', () => {
    expect(
      buildDiagnosticQuery({ dialect: 'mssql', kind: 'usersRoles', database: 'app_db' })
    ).toContain('[app_db].sys.database_principals');
    expect(
      buildDiagnosticQuery({ dialect: 'mssql', kind: 'permissions', database: 'app_db' })
    ).toContain('[app_db].sys.database_permissions');
    expect(
      buildDiagnosticQuery({ dialect: 'postgres', kind: 'usersRoles', database: 'postgres' })
    ).toContain('pg_catalog.pg_roles');
    expect(
      buildDiagnosticQuery({ dialect: 'postgres', kind: 'permissions', database: 'postgres' })
    ).toContain('information_schema.role_table_grants');
    expect(
      buildDiagnosticQuery({ dialect: 'mysql', kind: 'permissions', database: 'shop' })
    ).toContain('INFORMATION_SCHEMA.TABLE_PRIVILEGES');
  });

  it('builds cross-object SQL definition search queries across MSSQL, Postgres, MySQL, and SQLite', () => {
    expect(buildDefinitionSearchQuery('mssql', 'orion2602', 'tbmMachine')).toContain(
      '[orion2602].sys.sql_modules'
    );
    expect(buildDefinitionSearchQuery('postgres', 'app', 'user_id')).toContain(
      "p.prosrc ILIKE '%user_id%'"
    );
    expect(buildDefinitionSearchQuery('mysql', 'shop', 'orders')).toContain(
      'INFORMATION_SCHEMA.ROUTINES'
    );
    expect(buildDefinitionSearchQuery('sqlite', 'main', 'audit')).toContain('sqlite_master');
  });
});
