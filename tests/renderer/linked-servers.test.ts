import { describe, expect, it, vi } from 'vitest';
import {
  buildLinkedObjectFourPartName,
  buildLinkedObjectOpenQuerySql,
  buildLinkedObjectSelectSql,
  buildListLinkedCatalogsQuery,
  buildListLinkedObjectsQuery,
  buildListLinkedServersQuery,
  buildTestLinkedServerQuery,
  LINKED_DEFAULT_CATALOG_SENTINEL,
  parseLinkedCatalogsRows,
  parseLinkedObjectsRows,
  parseLinkedServersRows,
} from '../../src/shared/linked-servers';
import {
  fetchLinkedCatalogs,
  fetchLinkedObjects,
  fetchLinkedServers,
} from '../../src/renderer/src/utils/linked-servers-client';
import type { DbVoltApi } from '../../src/shared/types';

describe('Linked Servers SQL builders & parsers', () => {
  it('builds and parses SQL Server linked servers from sys.servers (is_linked = 1)', () => {
    const sql = buildListLinkedServersQuery('mssql');
    expect(sql).toContain('sys.servers');
    expect(sql).toContain('is_linked = 1');

    const servers = parseLinkedServersRows(
      'mssql',
      [
        { name: 'server_name', dataType: 'nvarchar' },
        { name: 'product', dataType: 'nvarchar' },
        { name: 'provider', dataType: 'nvarchar' },
        { name: 'data_source', dataType: 'nvarchar' },
        { name: 'default_catalog', dataType: 'nvarchar' },
      ],
      [
        ['MMMTRIAL', 'SQL Server', 'MSOLEDBSQL', '192.168.10.25', 'orion2602'],
        ['ERP_ORACLE', 'Oracle', 'OraOLEDB.Oracle', 'ORCLPROD', null],
      ]
    );

    expect(servers).toEqual([
      {
        name: 'MMMTRIAL',
        product: 'SQL Server',
        provider: 'MSOLEDBSQL',
        dataSource: '192.168.10.25',
        defaultCatalog: 'orion2602',
      },
      {
        name: 'ERP_ORACLE',
        product: 'Oracle',
        provider: 'OraOLEDB.Oracle',
        dataSource: 'ORCLPROD',
        defaultCatalog: '',
      },
    ]);
  });

  it('builds sp_catalogs and sp_tables_ex queries with safe N-string escaping and parses catalogs & objects', () => {
    const catSql = buildListLinkedCatalogsQuery('mssql', "MMM'TRIAL");
    expect(catSql).toBe("EXEC sys.sp_catalogs @server_name = N'MMM''TRIAL';");

    const catalogs = parseLinkedCatalogsRows(
      [{ name: 'CATALOG_NAME', dataType: 'nvarchar' }, { name: 'DESCRIPTION', dataType: 'nvarchar' }],
      [['orion2602', null], ['master', null], ['emeeting_db', null]]
    );
    expect(catalogs).toEqual(['emeeting_db', 'master', 'orion2602']);

    const objSql = buildListLinkedObjectsQuery('mssql', 'MMMTRIAL', 'orion2602');
    expect(objSql).toBe(
      "EXEC sys.sp_tables_ex @table_server = N'MMMTRIAL', @table_catalog = N'orion2602';"
    );

    // Single-catalog OLE DB fallback omits @table_catalog
    const defaultCatSql = buildListLinkedObjectsQuery(
      'mssql',
      'ERP_ORACLE',
      LINKED_DEFAULT_CATALOG_SENTINEL
    );
    expect(defaultCatSql).toBe("EXEC sys.sp_tables_ex @table_server = N'ERP_ORACLE';");

    const objects = parseLinkedObjectsRows(
      'mssql',
      [
        { name: 'TABLE_CAT', dataType: 'nvarchar' },
        { name: 'TABLE_SCHEM', dataType: 'nvarchar' },
        { name: 'TABLE_NAME', dataType: 'nvarchar' },
        { name: 'TABLE_TYPE', dataType: 'nvarchar' },
      ],
      [
        ['orion2602', 'dbo', 'tbvSalesDetail', 'VIEW'],
        ['orion2602', 'dbo', 'SalesHeader', 'TABLE'],
        ['orion2602', 'sys', 'spt_values', 'SYSTEM TABLE'],
      ]
    );

    expect(objects).toEqual([
      { catalog: 'orion2602', schema: 'dbo', name: 'SalesHeader', kind: 'table' },
      { catalog: 'orion2602', schema: 'dbo', name: 'tbvSalesDetail', kind: 'view' },
    ]);
  });

  it('generates 4-part identifiers, SELECT TOP 100 queries, OPENQUERY statements, and sp_testlinkedserver', () => {
    expect(
      buildLinkedObjectFourPartName('mssql', 'MMMTRIAL', 'orion2602', 'dbo', 'tbvSalesDetail')
    ).toBe('[MMMTRIAL].[orion2602].[dbo].[tbvSalesDetail]');

    expect(
      buildLinkedObjectFourPartName(
        'mssql',
        'ERP_ORACLE',
        LINKED_DEFAULT_CATALOG_SENTINEL,
        'SCOTT',
        'EMP'
      )
    ).toBe('[ERP_ORACLE]..[SCOTT].[EMP]');

    expect(
      buildLinkedObjectSelectSql('mssql', 'MMMTRIAL', 'orion2602', 'dbo', 'tbvSalesDetail')
    ).toBe('SELECT TOP (100) * FROM [MMMTRIAL].[orion2602].[dbo].[tbvSalesDetail];');

    expect(
      buildLinkedObjectOpenQuerySql('MMMTRIAL', 'orion2602', 'dbo', 'tbvSalesDetail')
    ).toBe(
      "SELECT * FROM OPENQUERY([MMMTRIAL], 'SELECT TOP (100) * FROM [orion2602].[dbo].[tbvSalesDetail]');"
    );

    expect(buildTestLinkedServerQuery('MMMTRIAL')).toBe(
      "EXEC sys.sp_testlinkedserver @servername = N'MMMTRIAL';"
    );
  });

  it('supports PostgreSQL foreign servers (FDW) and SQLite attached databases', () => {
    expect(buildListLinkedServersQuery('postgres')).toContain('pg_foreign_server');
    expect(buildListLinkedObjectsQuery('postgres', 'analytics_fdw', 'default')).toContain(
      'pg_foreign_table'
    );

    const sqliteLinked = parseLinkedServersRows(
      'sqlite',
      [
        { name: 'seq', dataType: 'INTEGER' },
        { name: 'name', dataType: 'TEXT' },
        { name: 'file', dataType: 'TEXT' },
      ],
      [
        [0, 'main', 'D:\\app.db'],
        [1, 'temp', ''],
        [2, 'archive_db', 'D:\\archive.db'],
      ]
    );
    expect(sqliteLinked).toEqual([
      {
        name: 'archive_db',
        product: 'SQLite',
        provider: 'ATTACH',
        dataSource: 'D:\\archive.db',
        defaultCatalog: 'archive_db',
      },
    ]);
  });

  it('executes transient queries and falls back to default catalog sentinel when OLE DB sp_catalogs returns empty', async () => {
    const closeTabSession = vi.fn().mockResolvedValue(undefined);
    const execute = vi
      .fn()
      // 1. fetchLinkedServers
      .mockResolvedValueOnce({
        resultSets: [
          {
            index: 0,
            columns: [
              { name: 'server_name', dataType: 'nvarchar' },
              { name: 'product', dataType: 'nvarchar' },
              { name: 'provider', dataType: 'nvarchar' },
              { name: 'data_source', dataType: 'nvarchar' },
              { name: 'default_catalog', dataType: 'nvarchar' },
            ],
            rows: [['MMMTRIAL', 'SQL Server', 'MSOLEDBSQL', '10.0.0.5', '']],
            truncated: false,
            elapsedMs: 12,
          },
        ],
        messages: [],
        totalAffectedRows: 0,
        totalElapsedMs: 12,
        hasOpenTransaction: false,
      })
      // 2. fetchLinkedCatalogs -> empty rows from single-catalog OLE DB provider
      .mockResolvedValueOnce({
        resultSets: [
          {
            index: 0,
            columns: [{ name: 'CATALOG_NAME', dataType: 'nvarchar' }],
            rows: [],
            truncated: false,
            elapsedMs: 8,
          },
        ],
        messages: [],
        totalAffectedRows: 0,
        totalElapsedMs: 8,
        hasOpenTransaction: false,
      })
      // 3. fetchLinkedObjects
      .mockResolvedValueOnce({
        resultSets: [
          {
            index: 0,
            columns: [
              { name: 'TABLE_CAT', dataType: 'nvarchar' },
              { name: 'TABLE_SCHEM', dataType: 'nvarchar' },
              { name: 'TABLE_NAME', dataType: 'nvarchar' },
              { name: 'TABLE_TYPE', dataType: 'nvarchar' },
            ],
            rows: [[null, 'dbo', 'RemoteOrders', 'TABLE']],
            truncated: false,
            elapsedMs: 15,
          },
        ],
        messages: [],
        totalAffectedRows: 0,
        totalElapsedMs: 15,
        hasOpenTransaction: false,
      });

    const mockApi = {
      query: { execute, closeTabSession },
    } as unknown as DbVoltApi;

    const servers = await fetchLinkedServers(mockApi, 'conn-1', 'mssql', 'master');
    expect(servers).toHaveLength(1);
    expect(servers[0].name).toBe('MMMTRIAL');

    const catalogs = await fetchLinkedCatalogs(mockApi, 'conn-1', 'mssql', 'master', 'MMMTRIAL');
    expect(catalogs).toEqual([LINKED_DEFAULT_CATALOG_SENTINEL]);

    const objects = await fetchLinkedObjects(
      mockApi,
      'conn-1',
      'mssql',
      'master',
      'MMMTRIAL',
      LINKED_DEFAULT_CATALOG_SENTINEL
    );
    expect(objects).toEqual([
      {
        catalog: LINKED_DEFAULT_CATALOG_SENTINEL,
        schema: 'dbo',
        name: 'RemoteOrders',
        kind: 'table',
      },
    ]);
    expect(closeTabSession).toHaveBeenCalledTimes(3);
  });
});
