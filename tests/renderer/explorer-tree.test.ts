import { describe, expect, it } from 'vitest';
import {
  buildCreateDatabaseStatement,
  buildNewObjectTemplateSql,
  dialectUsesSchemas,
  getCategoriesForDialect,
  groupSchemaObjectsByCategory,
} from '../../src/renderer/src/components/explorer-tree';
import type { SchemaObjectSummary } from '../../src/shared/types';

const sampleObjects: SchemaObjectSummary[] = [
  { schema: 'dbo', name: 'users', kind: 'table' },
  { schema: 'dbo', name: 'assets', kind: 'table' },
  { schema: 'dbo', name: 'vw_active_assets', kind: 'view' },
  { schema: 'dbo', name: 'sp_assign_asset', kind: 'procedure' },
  { schema: 'dbo', name: 'fn_calc_depreciation', kind: 'function' },
];

describe('explorer-tree categorization', () => {
  it('exposes Tables, Views, Procedures, and Functions categories for MSSQL, Postgres, and MySQL, and Tables + Views for SQLite', () => {
    expect(getCategoriesForDialect('mssql')).toEqual([
      'table',
      'view',
      'procedure',
      'function',
    ]);
    expect(getCategoriesForDialect('postgres')).toEqual([
      'table',
      'view',
      'procedure',
      'function',
    ]);
    expect(getCategoriesForDialect('mysql')).toEqual([
      'table',
      'view',
      'procedure',
      'function',
    ]);
    expect(getCategoriesForDialect('sqlite')).toEqual(['table', 'view']);
  });

  it('uses schema tree level for MSSQL and Postgres, and skips redundant duplicate schema level for MySQL and SQLite', () => {
    expect(dialectUsesSchemas('mssql')).toBe(true);
    expect(dialectUsesSchemas('postgres')).toBe(true);
    expect(dialectUsesSchemas('mysql')).toBe(false);
    expect(dialectUsesSchemas('sqlite')).toBe(false);
  });

  it('groups mixed schema objects into sorted Tables, Views, Procedures, and Functions buckets including empty categories', () => {
    const groups = groupSchemaObjectsByCategory(
      [{ schema: 'dbo', name: 'zebra', kind: 'table' }, { schema: 'dbo', name: 'alpha', kind: 'table' }],
      'mssql',
      ''
    );

    expect(groups.map((g) => g.kind)).toEqual(['table', 'view', 'procedure', 'function']);
    expect(groups[0].items.map((i) => i.name)).toEqual(['alpha', 'zebra']);
    expect(groups[0].count).toBe(2);
    expect(groups[1].count).toBe(0);
    expect(groups[2].count).toBe(0);
    expect(groups[3].count).toBe(0);
  });

  it('filters objects across all categories case-insensitively when search filter is active', () => {
    const groups = groupSchemaObjectsByCategory(sampleObjects, 'mssql', 'asset');

    expect(groups.find((g) => g.kind === 'table')?.items.map((i) => i.name)).toEqual(['assets']);
    expect(groups.find((g) => g.kind === 'view')?.items.map((i) => i.name)).toEqual([
      'vw_active_assets',
    ]);
    expect(groups.find((g) => g.kind === 'procedure')?.items.map((i) => i.name)).toEqual([
      'sp_assign_asset',
    ]);
    expect(groups.find((g) => g.kind === 'function')?.items).toEqual([]);
  });

  it('builds dialect-quoted CREATE DATABASE statements and new Table/View/Procedure/Function starter templates', () => {
    expect(buildCreateDatabaseStatement('mssql', 'hr_portal')).toBe(
      'CREATE DATABASE [hr_portal];'
    );
    expect(buildCreateDatabaseStatement('postgres', 'hr_portal')).toBe(
      'CREATE DATABASE "hr_portal";'
    );
    expect(buildCreateDatabaseStatement('mysql', 'hr_portal')).toBe(
      'CREATE DATABASE `hr_portal`;'
    );

    const mssqlTbl = buildNewObjectTemplateSql('mssql', 'dbo', 'table');
    expect(mssqlTbl).toContain('CREATE TABLE [dbo].[new_table]');

    const mssqlProc = buildNewObjectTemplateSql('mssql', 'dbo', 'procedure');
    expect(mssqlProc).toContain('CREATE OR ALTER PROCEDURE [dbo].[sp_new_procedure]');

    const pgView = buildNewObjectTemplateSql('postgres', 'public', 'view');
    expect(pgView).toContain('CREATE OR REPLACE VIEW "public"."vw_new_view"');

    const mysqlFn = buildNewObjectTemplateSql('mysql', 'shop', 'function');
    expect(mysqlFn).toContain('CREATE FUNCTION `shop`.`fn_new_function`');
  });

  it('filters category objects using Similar (users + user_access) vs Exact (users only) modes', () => {
    const objs: SchemaObjectSummary[] = [
      { schema: 'dbo', name: 'user_access', kind: 'table' },
      { schema: 'dbo', name: 'users', kind: 'table' },
      { schema: 'dbo', name: 'business_partners', kind: 'table' },
    ];

    const similarGroups = groupSchemaObjectsByCategory(objs, 'mssql', 'users', {
      mode: 'similar',
    });
    expect(similarGroups[0].items.map((i) => i.name)).toEqual(['users', 'user_access']);

    const exactGroups = groupSchemaObjectsByCategory(objs, 'mssql', 'users', {
      mode: 'exact',
    });
    expect(exactGroups[0].items.map((i) => i.name)).toEqual(['users']);
  });
});
