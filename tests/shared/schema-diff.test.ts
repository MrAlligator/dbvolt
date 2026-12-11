import { describe, expect, it } from 'vitest';
import { buildCombinedSyncScript, compareSchemas } from '../../src/shared/schema-diff';
import type { DatabaseSchemaBundle } from '../../src/shared/types';

describe('schema-diff', () => {
  it('detects added, modified, dropped, and identical tables and generates MSSQL DDL', () => {
    const source: DatabaseSchemaBundle = {
      database: 'staging_db',
      defaultSchema: 'dbo',
      objects: [
        {
          schema: 'dbo',
          name: 'users',
          kind: 'table',
          columns: [
            { name: 'id', dataType: 'int', nullable: false, isPrimaryKey: true },
            { name: 'email', dataType: 'nvarchar(255)', nullable: false },
            { name: 'phone', dataType: 'varchar(30)', nullable: true },
          ],
        },
        {
          schema: 'dbo',
          name: 'audit_logs',
          kind: 'table',
          columns: [
            { name: 'id', dataType: 'bigint', nullable: false, isPrimaryKey: true },
            { name: 'action', dataType: 'varchar(50)', nullable: false },
          ],
        },
      ],
    };

    const target: DatabaseSchemaBundle = {
      database: 'prod_db',
      defaultSchema: 'dbo',
      objects: [
        {
          schema: 'dbo',
          name: 'users',
          kind: 'table',
          columns: [
            { name: 'id', dataType: 'int', nullable: false, isPrimaryKey: true },
            { name: 'email', dataType: 'nvarchar(100)', nullable: true },
            { name: 'legacy_col', dataType: 'int', nullable: true },
          ],
        },
        {
          schema: 'dbo',
          name: 'temp_old',
          kind: 'table',
          columns: [{ name: 'id', dataType: 'int', nullable: false, isPrimaryKey: true }],
        },
      ],
    };

    const result = compareSchemas(source, target, 'mssql');
    expect(result.summary).toEqual({ create: 1, alter: 1, drop: 1, same: 0 });

    const createItem = result.items.find((i) => i.name === 'audit_logs')!;
    expect(createItem.status).toBe('create');
    expect(createItem.defaultChecked).toBe(true);
    expect(createItem.sql).toContain('CREATE TABLE [dbo].[audit_logs]');
    expect(createItem.sql).toContain('PRIMARY KEY ([id])');

    const alterItem = result.items.find((i) => i.name === 'users')!;
    expect(alterItem.status).toBe('alter');
    expect(alterItem.defaultChecked).toBe(true);
    expect(alterItem.sql).toContain(
      'ALTER TABLE [dbo].[users] ALTER COLUMN [email] nvarchar(255) NOT NULL;'
    );
    expect(alterItem.sql).toContain('ALTER TABLE [dbo].[users] ADD [phone] varchar(30) NULL;');
    expect(alterItem.sql).toContain('ALTER TABLE [dbo].[users] DROP COLUMN [legacy_col];');

    const dropItem = result.items.find((i) => i.name === 'temp_old')!;
    expect(dropItem.status).toBe('drop');
    expect(dropItem.defaultChecked).toBe(false);
    expect(dropItem.sql).toBe('DROP TABLE [dbo].[temp_old];');

    const combined = buildCombinedSyncScript(
      result.items,
      new Set(result.items.filter((i) => i.defaultChecked).map((i) => i.id))
    );
    expect(combined).toContain('-- [CREATE] dbo.audit_logs');
    expect(combined).toContain('-- [ALTER] dbo.users');
    expect(combined).not.toContain('DROP TABLE [dbo].[temp_old]');
  });

  it('generates PostgreSQL ALTER COLUMN TYPE and SET/DROP NOT NULL statements', () => {
    const source: DatabaseSchemaBundle = {
      database: 'src',
      defaultSchema: 'public',
      objects: [
        {
          schema: 'public',
          name: 'items',
          kind: 'table',
          columns: [{ name: 'price', dataType: 'numeric(12,2)', nullable: false }],
        },
      ],
    };
    const target: DatabaseSchemaBundle = {
      database: 'tgt',
      defaultSchema: 'public',
      objects: [
        {
          schema: 'public',
          name: 'items',
          kind: 'table',
          columns: [{ name: 'price', dataType: 'integer', nullable: true }],
        },
      ],
    };

    const res = compareSchemas(source, target, 'postgres');
    expect(res.items[0].sql).toContain(
      'ALTER TABLE "public"."items" ALTER COLUMN "price" TYPE numeric(12,2);'
    );
    expect(res.items[0].sql).toContain(
      'ALTER TABLE "public"."items" ALTER COLUMN "price" SET NOT NULL;'
    );
  });
});
