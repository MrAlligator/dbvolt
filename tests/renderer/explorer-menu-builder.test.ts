import { describe, expect, it, vi } from 'vitest';
import {
  buildExplorerMenuEntries,
  type ExplorerMenuBuilderDeps,
} from '../../src/renderer/src/components/explorer-menu-builder';
import { getTranslations } from '../../src/renderer/src/i18n/translations';
import type { ConnectionProfile } from '../../src/shared/types';

const pgConn: ConnectionProfile = {
  id: 'pg-1',
  name: 'Prod Postgres',
  dialect: 'postgres',
  host: 'db.prod.local',
  port: 5432,
  database: 'billing',
  groupName: 'Production',
  environment: 'production',
  hasPassword: true,
  updatedAt: '2026-12-09T00:00:00.000Z',
};

function createMenuDeps(overrides?: Partial<ExplorerMenuBuilderDeps>): ExplorerMenuBuilderDeps {
  return {
    t: getTranslations('en'),
    expanded: { 'conn:pg-1': true, 'dbsgroup:pg-1': true },
    pinnedMap: {},
    databasesByConn: { 'pg-1': ['billing'] },
    disconnectedConnectionIds: {},
    existingGroups: ['Production', 'Staging'],
    activeQueryTab: null,
    copyText: vi.fn(),
    togglePin: vi.fn(),
    toggleNode: vi.fn(),
    setExpanded: vi.fn(),
    focusSidebarFilter: vi.fn(),
    openPrompt: vi.fn(),
    setPendingPreview: vi.fn(),
    openNewTab: vi.fn(() => 'tab-1'),
    openObjectTab: vi.fn(() => 'tab-2'),
    openDiagnosticView: vi.fn(),
    openConnectionModal: vi.fn(),
    duplicateConnection: vi.fn(async () => null),
    deleteConnection: vi.fn(async () => undefined),
    handleRequestDisconnect: vi.fn(),
    updateConnectionMeta: vi.fn(async () => undefined),
    updateTabTarget: vi.fn(async () => ({ changed: true })),
    loadDatabases: vi.fn(async () => []),
    loadSchemas: vi.fn(async () => []),
    loadObjects: vi.fn(async () => []),
    loadSchemaBundle: vi.fn(async () => null),
    ensureTableColumns: vi.fn(async () => []),
    loadTableMetadataForTree: vi.fn(async () => undefined),
    loadSchemaTriggersForTree: vi.fn(async () => undefined),
    refreshConnectionTree: vi.fn(),
    refreshDatabaseNode: vi.fn(async () => undefined),
    openTemplateTab: vi.fn(),
    promptCreateDatabase: vi.fn(),
    promptCreateSchema: vi.fn(),
    handleExecuteSqlFileOnDb: vi.fn(async () => undefined),
    handleExportDatabaseDdl: vi.fn(async () => undefined),
    handleExportDatabaseDictionary: vi.fn(async () => undefined),
    handleExportSingleTableDictionary: vi.fn(async () => undefined),
    handleExportTableData: vi.fn(async () => undefined),
    handleGenerateModelAction: vi.fn(async () => undefined),
    handleTableSqlAction: vi.fn(async () => undefined),
    handleScriptObjectToNewTab: vi.fn(async () => undefined),
    ...overrides,
  };
}

describe('explorer-menu-builder: pure multi-level context menus across all 15 tree node types', () => {
  it('includes Disconnect, Move to Group submenu, and Environment Tag submenu on connected connection nodes', () => {
    const deps = createMenuDeps();
    const entries = buildExplorerMenuEntries(
      { nodeType: 'connection', x: 0, y: 0, connection: pgConn },
      deps
    );

    const itemIds = entries
      .filter((e): e is Extract<typeof e, { kind: 'item' }> => e.kind === 'item')
      .map((e) => e.id);

    expect(itemIds).toContain('disconnect-conn');
    expect(itemIds).toContain('move-group');
    expect(itemIds).toContain('env-tag');

    const disconnectItem = entries.find(
      (e): e is Extract<typeof e, { kind: 'item' }> =>
        e.kind === 'item' && e.id === 'disconnect-conn'
    )!;
    disconnectItem.onSelect?.();
    expect(deps.handleRequestDisconnect).toHaveBeenCalledWith(pgConn);
  });

  it('passes parent tableName into PostgreSQL DROP TRIGGER preview DDL on triggerItem nodes', () => {
    const deps = createMenuDeps();
    const entries = buildExplorerMenuEntries(
      {
        nodeType: 'triggerItem',
        x: 0,
        y: 0,
        connection: pgConn,
        database: 'billing',
        schema: 'public',
        trigger: {
          name: 'trg_invoices_updated',
          tableName: 'invoices',
          status: 'ENABLED',
          ddl: 'CREATE TRIGGER ...',
        },
      },
      deps
    );

    const more = entries.find(
      (e): e is Extract<typeof e, { kind: 'item' }> =>
        e.kind === 'item' && e.id === 'more-trig'
    )!;
    const dropChild = more.children?.find(
      (c): c is Extract<typeof c, { kind: 'item' }> =>
        c.kind === 'item' && c.id === 'drop-trig'
    )!;
    dropChild.onSelect?.();

    expect(deps.setPendingPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        database: 'billing',
        statements: ['DROP TRIGGER "trg_invoices_updated" ON "public"."invoices";'],
      })
    );
  });

  it('builds connectionGroup folder menu with Expand/Collapse and New Connection in Group', () => {
    const deps = createMenuDeps();
    const entries = buildExplorerMenuEntries(
      {
        nodeType: 'connectionGroup',
        x: 0,
        y: 0,
        groupName: 'Production',
        groupKey: 'conngroup:Production',
      },
      deps
    );

    const ids = entries
      .filter((e): e is Extract<typeof e, { kind: 'item' }> => e.kind === 'item')
      .map((e) => e.id);
    expect(ids).toContain('toggle-conngroup');
    expect(ids).toContain('new-conn-in-group');
  });

  it('resolves full table ColumnMeta on MSSQL columnItem Drop Column so defaultConstraintName is dropped even from lightweight search hits', async () => {
    const mssqlConn: ConnectionProfile = {
      id: 'ms-1',
      name: 'Prod MSSQL',
      dialect: 'mssql',
      host: 'localhost',
      port: 1433,
      database: 'asset_db',
      hasPassword: false,
      updatedAt: '2026-12-09T00:00:00.000Z',
    };
    const deps = createMenuDeps({
      ensureTableColumns: vi.fn(async () => [
        {
          name: 'status',
          dataType: 'varchar(20)',
          defaultConstraintName: 'DF_assets_status',
        },
      ]),
    });

    const entries = buildExplorerMenuEntries(
      {
        nodeType: 'columnItem',
        x: 0,
        y: 0,
        connection: mssqlConn,
        database: 'asset_db',
        schema: 'dbo',
        table: 'assets',
        // Lightweight search-hit ColumnMeta without defaultConstraintName
        column: { name: 'status', dataType: 'varchar(20)' },
      },
      deps
    );

    const moreCol = entries.find(
      (e): e is Extract<typeof e, { kind: 'item' }> =>
        e.kind === 'item' && e.id === 'more-col'
    )!;
    const dropCol = moreCol.children?.find(
      (c): c is Extract<typeof c, { kind: 'item' }> =>
        c.kind === 'item' && c.id === 'drop-col'
    )!;
    dropCol.onSelect?.();
    await new Promise((r) => setTimeout(r, 10));

    expect(deps.ensureTableColumns).toHaveBeenCalledWith('ms-1', 'asset_db', 'dbo', 'assets');
    expect(deps.setPendingPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        statements: [
          'ALTER TABLE [dbo].[assets] DROP CONSTRAINT [DF_assets_status];',
          'ALTER TABLE [dbo].[assets] DROP COLUMN [status];',
        ],
      })
    );
  });

  it('builds Linked Server and Linked Object context menu actions including Test Linked Server, 4-part SELECT, and OPENQUERY', () => {
    const mssqlConn: ConnectionProfile = {
      id: 'ms-1',
      name: 'Local SQL Server',
      dialect: 'mssql',
      host: 'localhost',
      port: 1433,
      database: 'master',
      hasPassword: true,
      updatedAt: '2026-12-09T00:00:00.000Z',
    };
    const deps = createMenuDeps();
    const onTestServer = vi.fn();
    const onRefresh = vi.fn();
    const onRunSql = vi.fn();

    const serverEntries = buildExplorerMenuEntries(
      {
        nodeType: 'linkedServer',
        x: 0,
        y: 0,
        connection: mssqlConn,
        database: 'master',
        serverName: 'MMMTRIAL',
        nodeKey: 'linked:ms-1:MMMTRIAL',
        onTestServer,
        onRefresh,
      },
      deps
    );

    const testItem = serverEntries.find(
      (e): e is Extract<typeof e, { kind: 'item' }> =>
        e.kind === 'item' && e.id === 'test-linked-server'
    )!;
    expect(testItem).toBeDefined();
    testItem.onSelect?.();
    expect(onTestServer).toHaveBeenCalledTimes(1);

    const moreSrv = serverEntries.find(
      (e): e is Extract<typeof e, { kind: 'item' }> =>
        e.kind === 'item' && e.id === 'more-linked-srv'
    )!;
    const dropSrv = moreSrv.children?.find(
      (c): c is Extract<typeof c, { kind: 'item' }> =>
        c.kind === 'item' && c.id === 'drop-linked-server'
    )!;
    dropSrv.onSelect?.();
    expect(deps.setPendingPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        transactional: false,
        statements: [
          "EXEC master.dbo.sp_dropserver @server = N'MMMTRIAL', @droplogins = 'droplogins';",
        ],
      })
    );

    const onOpenCreateModal = vi.fn();
    const groupEntries = buildExplorerMenuEntries(
      {
        nodeType: 'linkedServersGroup',
        x: 0,
        y: 0,
        connection: mssqlConn,
        database: 'master',
        groupKey: 'linkedgroup:ms-1',
        onOpenCreateModal,
      },
      deps
    );
    const addModalItem = groupEntries.find(
      (e): e is Extract<typeof e, { kind: 'item' }> =>
        e.kind === 'item' && e.id === 'add-linked-server-modal'
    )!;
    addModalItem.onSelect?.();
    expect(onOpenCreateModal).toHaveBeenCalledTimes(1);

    const objEntries = buildExplorerMenuEntries(
      {
        nodeType: 'linkedObject',
        x: 0,
        y: 0,
        connection: mssqlConn,
        database: 'master',
        serverName: 'MMMTRIAL',
        catalog: 'orion2602',
        schema: 'dbo',
        objectName: 'tbvSalesDetail',
        objectKind: 'view',
        onRunSql,
      },
      deps
    );

    const selectTop = objEntries.find(
      (e): e is Extract<typeof e, { kind: 'item' }> =>
        e.kind === 'item' && e.id === 'select-linked-top100'
    )!;
    selectTop.onSelect?.();
    expect(onRunSql).toHaveBeenCalledWith(
      'MMMTRIAL.tbvSalesDetail.sql',
      'SELECT TOP (100) * FROM [MMMTRIAL].[orion2602].[dbo].[tbvSalesDetail];'
    );

    const openQueryItem = objEntries.find(
      (e): e is Extract<typeof e, { kind: 'item' }> =>
        e.kind === 'item' && e.id === 'select-linked-openquery'
    )!;
    openQueryItem.onSelect?.();
    expect(deps.openNewTab).toHaveBeenCalledWith(
      expect.objectContaining({
        sql: "SELECT * FROM OPENQUERY([MMMTRIAL], 'SELECT TOP (100) * FROM [orion2602].[dbo].[tbvSalesDetail]');",
      })
    );
  });
});
