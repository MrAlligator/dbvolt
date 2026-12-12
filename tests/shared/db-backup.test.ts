import { describe, expect, it } from 'vitest';
import {
  buildDatabaseDumpHeader,
  buildNativeBackupPlan,
  buildTableDumpSql,
  defaultNativeBackupExtension,
  splitRestoreSqlBatches,
} from '../../src/shared/db-backup';

describe('db-backup', () => {
  it('builds SQL dump header, DROP/CREATE TABLE, and batched INSERT statements', () => {
    const header = buildDatabaseDumpHeader({
      database: 'orion2602',
      dialect: 'mssql',
      includeSchema: true,
      includeData: true,
      generatedAt: '2026-12-11 15:00:00',
    });
    expect(header).toContain('-- Database : orion2602');
    expect(header).toContain('-- Contents : Schema + Data');

    const dump = buildTableDumpSql({
      dialect: 'mssql',
      obj: {
        schema: 'dbo',
        name: 'roles',
        kind: 'table',
        columns: [
          { name: 'id', dataType: 'int', nullable: false, isPrimaryKey: true },
          { name: 'name', dataType: 'nvarchar(50)', nullable: false },
        ],
      },
      rows: [
        [1, 'Admin'],
        [2, 'Staff'],
      ],
      includeSchema: true,
      includeData: true,
      dropIfExists: true,
    });

    expect(dump).toContain('DROP TABLE IF EXISTS [dbo].[roles];');
    expect(dump).toContain('CREATE TABLE [dbo].[roles]');
    expect(dump).toContain('PRIMARY KEY ([id])');
    expect(dump).toContain('INSERT INTO [dbo].[roles] ([id], [name]) VALUES');
    expect(dump).toContain("(1, 'Admin')");
  });

  it('splits restore SQL scripts cleanly into executable batches', () => {
    const batches = splitRestoreSqlBatches(
      `CREATE TABLE t (id INT);\nINSERT INTO t VALUES (1);`,
      'postgres'
    );
    expect(batches).toEqual(['CREATE TABLE t (id INT);', 'INSERT INTO t VALUES (1);']);
  });

  it('builds native backup plans for pg_dump, mysqldump, MSSQL BACKUP DATABASE, and SQLite VACUUM INTO', () => {
    expect(defaultNativeBackupExtension('mssql')).toBe('bak');
    expect(defaultNativeBackupExtension('postgres', 'custom')).toBe('dump');
    expect(defaultNativeBackupExtension('postgres', 'plain')).toBe('sql');
    expect(defaultNativeBackupExtension('mysql')).toBe('sql');
    expect(defaultNativeBackupExtension('sqlite')).toBe('sqlite');

    const pgPlan = buildNativeBackupPlan({
      profile: {
        id: 'c1',
        name: 'PG',
        dialect: 'postgres',
        host: '10.0.0.5',
        port: 5432,
        database: 'app_db',
        username: 'postgres',
        hasPassword: true,
        updatedAt: '2026-12-12T00:00:00Z',
      },
      password: 'secret',
      database: 'app_db',
      outputPath: '/tmp/app.dump',
      format: 'custom',
      compression: true,
    });
    expect(pgPlan.kind).toBe('cli');
    expect(pgPlan.executable).toBe('pg_dump');
    expect(pgPlan.args).toEqual(['-h', '10.0.0.5', '-p', '5432', '-U', 'postgres', '-F', 'c', '-Z', '6', '-f', '/tmp/app.dump', 'app_db']);
    expect(pgPlan.env).toEqual({ PGPASSWORD: 'secret' });
    expect(pgPlan.commandPreview).not.toContain('secret');

    const myPlan = buildNativeBackupPlan({
      profile: {
        id: 'c2',
        name: 'MySQL',
        dialect: 'mysql',
        host: '127.0.0.1',
        port: 3306,
        database: 'shop',
        username: 'root',
        hasPassword: true,
        updatedAt: '2026-12-12T00:00:00Z',
      },
      password: 'pw',
      database: 'shop',
      outputPath: 'D:\\backups\\shop.sql',
    });
    expect(myPlan.kind).toBe('cli');
    expect(myPlan.executable).toBe('mysqldump');
    expect(myPlan.env).toEqual({ MYSQL_PWD: 'pw' });
    expect(myPlan.args).toContain('--single-transaction');

    const mssqlPlan = buildNativeBackupPlan({
      profile: {
        id: 'c3',
        name: 'MSSQL',
        dialect: 'mssql',
        database: 'orion',
        hasPassword: false,
        updatedAt: '2026-12-12T00:00:00Z',
      },
      database: 'orion',
      outputPath: "C:\\Backups\\o'rion.bak",
      compression: true,
    });
    expect(mssqlPlan.kind).toBe('sql');
    expect(mssqlPlan.sql).toContain("BACKUP DATABASE [orion]");
    expect(mssqlPlan.sql).toContain("TO DISK = N'C:\\Backups\\o''rion.bak'");
    expect(mssqlPlan.sql).toContain('COMPRESSION');

    const sqlitePlan = buildNativeBackupPlan({
      profile: {
        id: 'c4',
        name: 'SQLite',
        dialect: 'sqlite',
        database: 'main',
        sqlitePath: 'D:\\data\\app.db',
        hasPassword: false,
        updatedAt: '2026-12-12T00:00:00Z',
      },
      database: 'main',
      outputPath: 'D:\\backups\\copy.sqlite',
    });
    expect(sqlitePlan.kind).toBe('sql');
    expect(sqlitePlan.sql).toBe("VACUUM INTO 'D:\\backups\\copy.sqlite';");
  });
});
