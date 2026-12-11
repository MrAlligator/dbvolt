import { describe, expect, it } from 'vitest';
import {
  buildDatabaseDumpHeader,
  buildTableDumpSql,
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
});
