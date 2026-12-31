import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightCircle,
  BookOpen,
  Braces,
  Check,
  Clock,
  Code2,
  Columns3,
  Copy,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCode2,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Info,
  Layers,
  Link2,
  Lock,
  Network,
  Pin,
  PinOff,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Server,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Trash2,
  Unplug,
  Users,
  Wrench,
  Zap,
} from 'lucide-react';
import { buildConnectionUrl } from '../../../shared/connection-url';
import {
  buildDiagnosticQuery,
  formatConnectionSubtitle,
  getAdministerItemsForDialect,
  getSystemInfoItemsForDialect,
  type DiagnosticKind,
} from '../../../shared/db-diagnostics';
import {
  buildDropLinkedServerStatement,
  buildInspectLinkedServerPropertiesSql,
  buildLinkedObjectFourPartName,
  buildLinkedObjectOpenQuerySql,
  buildLinkedObjectSelectSql,
  buildNewLinkedServerTemplateSql,
  LINKED_DEFAULT_CATALOG_SENTINEL,
} from '../../../shared/linked-servers';
import { buildLimitClause, qualifyObject, quoteIdent } from '../../../shared/sql-mutations';
import type {
  ColumnMeta,
  ConnectionEnvironment,
  ConnectionProfile,
  DatabaseSchemaBundle,
  DbDialect,
  SchemaObjectSummary,
} from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';
import type { ObjectDetailSection, ObjectTabTarget, WorkspaceTab } from '../store/workspace-store';
import { confirmDialog } from '../utils/confirm-dialog';
import {
  buildCloneTableStatement,
  buildDdlActionStatement,
  buildRenameTableStatement,
  type CodeModelTarget,
  type TableCrudMode,
} from '../utils/explorer-actions';
import type { SchemaTriggerInfo, TableIndexInfo } from '../utils/object-data-client';
import type { ExplorerMenuEntry } from './ExplorerContextMenu';
import {
  dialectUsesSchemas,
  type ExplorerCategoryKind,
} from './explorer-tree';

export type ExplorerContextTarget =
  | {
      nodeType: 'connectionGroup';
      x: number;
      y: number;
      groupName: string;
      groupKey: string;
    }
  | { nodeType: 'connection'; x: number; y: number; connection: ConnectionProfile }
  | {
      nodeType: 'databasesGroup';
      x: number;
      y: number;
      connection: ConnectionProfile;
      groupKey: string;
    }
  | {
      nodeType: 'database';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
    }
  | {
      nodeType: 'schema';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
    }
  | {
      nodeType: 'category';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      category: ExplorerCategoryKind | 'trigger';
      nodeKey: string;
    }
  | {
      nodeType: 'object';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      object: SchemaObjectSummary;
    }
  | {
      nodeType: 'triggerItem';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      trigger: SchemaTriggerInfo;
    }
  | {
      nodeType: 'tableSubGroup';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      table: string;
      subKind: 'columns' | 'indexes' | 'foreignKeys';
      nodeKey: string;
    }
  | {
      nodeType: 'columnItem';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      table: string;
      column: ColumnMeta;
    }
  | {
      nodeType: 'indexItem';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      table: string;
      index: TableIndexInfo;
    }
  | {
      nodeType: 'fkItem';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      schema: string;
      table: string;
      column: ColumnMeta;
    }
  | {
      nodeType: 'adminGroup';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      groupKey: string;
    }
  | {
      nodeType: 'sysGroup';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      groupKey: string;
    }
  | {
      nodeType: 'diagnosticItem';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      diagKind: DiagnosticKind;
    }
  | {
      nodeType: 'linkedServersGroup';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      groupKey: string;
      onOpenCreateModal?: () => void;
      onRefresh?: () => void;
    }
  | {
      nodeType: 'linkedServer';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      serverName: string;
      nodeKey: string;
      onTestServer?: () => void;
      onRefresh?: () => void;
      onAfterDrop?: () => void;
    }
  | {
      nodeType: 'linkedCatalog';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      serverName: string;
      catalog: string;
      nodeKey: string;
      onRefresh?: () => void;
    }
  | {
      nodeType: 'linkedObject';
      x: number;
      y: number;
      connection: ConnectionProfile;
      database: string;
      serverName: string;
      catalog: string;
      schema: string;
      objectName: string;
      objectKind: 'table' | 'view';
      onRunSql?: (title: string, sql: string) => void;
    };

export interface ExplorerPromptConfig {
  title: string;
  placeholder: string;
  initialValue: string;
  submitLabel?: string;
  onSubmitName: (value: string) => void;
}

export interface PendingExplorerSqlPreview {
  connection: ConnectionProfile;
  database: string;
  statements: string[];
  transactional: boolean;
  nonTransactionalWarning?: boolean;
  onSuccess?: () => Promise<void> | void;
}

export interface ExplorerMenuBuilderDeps {
  t: TranslationDictionary;
  expanded: Record<string, boolean>;
  pinnedMap: Record<string, boolean>;
  databasesByConn: Record<string, string[]>;
  disconnectedConnectionIds: Record<string, boolean>;
  existingGroups: string[];
  activeQueryTab: WorkspaceTab | null;
  copyText: (text: string) => void;
  togglePin: (pinKey: string) => void;
  toggleNode: (key: string, onExpand?: () => void) => void;
  setExpanded: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  focusSidebarFilter: (seed?: string) => void;
  openPrompt: (cfg: ExplorerPromptConfig) => void;
  setPendingPreview: (preview: PendingExplorerSqlPreview) => void;
  openNewTab: (
    init?: Partial<Pick<WorkspaceTab, 'title' | 'connectionId' | 'database' | 'sql' | 'filePath'>>
  ) => string;
  openObjectTab: (
    target: Omit<ObjectTabTarget, 'activeSection'> & { activeSection?: ObjectDetailSection }
  ) => string;
  openDiagramTab?: (args: {
    mode: 'table' | 'schema' | 'query';
    connectionId: string | null;
    database: string | null;
    schema?: string | null;
    table?: string | null;
    sql?: string;
    title?: string;
  }) => string;
  openDbAdvisorModal?: (opts?: { connectionId?: string; database?: string }) => void;
  openMockDataModal?: (opts?: { connectionId?: string; database?: string; tableKey?: string }) => void;
  openAiWithContext?: (ctx: {
    sql?: string;
    label?: string;
    tableRefs?: string[];
    database?: string | null;
  }) => void;
  openDiagnosticView: (conn: ConnectionProfile, database: string, kind: DiagnosticKind) => void;
  openConnectionModal: (editing?: ConnectionProfile | null, presetGroup?: string) => void;
  duplicateConnection: (id: string) => Promise<ConnectionProfile | null>;
  deleteConnection: (id: string) => Promise<void>;
  handleRequestDisconnect: (conn: ConnectionProfile) => void;
  updateConnectionMeta: (
    id: string,
    patch: {
      database?: string;
      groupName?: string | null;
      environment?: ConnectionEnvironment | null;
    }
  ) => Promise<void>;
  updateTabTarget: (
    tabId: string,
    connectionId: string | null,
    database?: string | null
  ) => Promise<{ changed: boolean }>;
  loadDatabases: (connectionId: string, force?: boolean) => Promise<string[]>;
  loadSchemas: (connectionId: string, database: string, force?: boolean) => Promise<string[]>;
  loadObjects: (
    connectionId: string,
    database: string,
    schema: string,
    force?: boolean
  ) => Promise<SchemaObjectSummary[]>;
  loadSchemaBundle: (
    connectionId: string,
    database: string,
    force?: boolean
  ) => Promise<DatabaseSchemaBundle | null>;
  ensureTableColumns: (
    connId: string,
    database: string,
    schema: string,
    table: string
  ) => Promise<ColumnMeta[]>;
  loadTableMetadataForTree: (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string,
    force?: boolean
  ) => Promise<void>;
  loadSchemaTriggersForTree: (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    force?: boolean
  ) => Promise<void>;
  refreshConnectionTree: (conn: ConnectionProfile) => void;
  refreshDatabaseNode: (conn: ConnectionProfile, dbName: string) => Promise<void>;
  openTemplateTab: (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    kind: ExplorerCategoryKind
  ) => void;
  promptCreateDatabase: (conn: ConnectionProfile) => void;
  promptCreateSchema: (conn: ConnectionProfile, database: string) => void;
  handleExecuteSqlFileOnDb: (conn: ConnectionProfile, database: string) => Promise<void>;
  handleExportDatabaseDdl: (conn: ConnectionProfile, database: string) => Promise<void>;
  handleExportDatabaseDictionary: (
    conn: ConnectionProfile,
    database: string,
    onlySchema?: string
  ) => Promise<void>;
  handleExportSingleTableDictionary: (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string
  ) => Promise<void>;
  handleExportTableData: (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string,
    format: 'csv' | 'json' | 'sql'
  ) => Promise<void>;
  handleGenerateModelAction: (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string,
    lang: CodeModelTarget
  ) => Promise<void>;
  handleTableSqlAction: (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    table: string,
    mode: TableCrudMode,
    dest: 'tab' | 'copy' | 'download',
    autoExecute?: boolean
  ) => Promise<void>;
  handleScriptObjectToNewTab: (
    conn: ConnectionProfile,
    database: string,
    schema: string,
    name: string,
    kind: ExplorerCategoryKind
  ) => Promise<void>;
}

const CATEGORY_COLOR: Record<ExplorerCategoryKind, string> = {
  table: '#60a5fa',
  view: '#c084fc',
  procedure: '#fbbf24',
  function: '#34d399',
};

export function renderObjectKindIcon(kind: ExplorerCategoryKind): React.JSX.Element {
  const color = CATEGORY_COLOR[kind];
  switch (kind) {
    case 'table':
      return <Table2 className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
    case 'view':
      return <Eye className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
    case 'procedure':
      return <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
    case 'function':
      return <Braces className="h-3.5 w-3.5 shrink-0" style={{ color }} />;
  }
}

export function getNewTemplateMenuLabel(
  kind: ExplorerCategoryKind,
  t: TranslationDictionary
): string {
  switch (kind) {
    case 'table':
      return t.ctxNewTableSql;
    case 'view':
      return t.ctxNewViewSql;
    case 'procedure':
      return t.ctxNewProcedureSql;
    case 'function':
      return t.ctxNewFunctionSql;
  }
}

export function getDiagnosticNodeLabel(
  dialect: DbDialect,
  kind: DiagnosticKind,
  t: TranslationDictionary
): string {
  switch (kind) {
    case 'databaseOverview':
      return t.treeDatabaseOverview;
    case 'sessions':
      return t.treeSessionManager;
    case 'locks':
      return t.treeLockManager;
    case 'jobs':
      return t.treeJobsEvents;
    case 'usersRoles':
      return 'Users & Roles';
    case 'permissions':
      return 'Permissions';
    case 'serverProperties':
      return t.treeServerProperties;
    case 'encodings':
      return t.treeEncodings;
    case 'collations':
      return t.treeCollations;
    case 'extensions':
      if (dialect === 'postgres') return t.treeExtensionsPg;
      if (dialect === 'mssql') return t.treeServerConfigsMssql;
      if (dialect === 'mysql') return t.treeStorageEnginesMysql;
      return t.treeCompileOptionsSqlite;
    case 'availableExtensions':
      if (dialect === 'postgres') return t.treeAvailableExtensionsPg;
      return t.treePluginsMysql;
  }
}

export function renderDiagnosticNodeIcon(kind: DiagnosticKind): React.JSX.Element {
  switch (kind) {
    case 'databaseOverview':
      return <HardDrive className="h-3.5 w-3.5 shrink-0" style={{ color: '#60a5fa' }} />;
    case 'sessions':
      return <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: '#38bdf8' }} />;
    case 'locks':
      return <Lock className="h-3.5 w-3.5 shrink-0" style={{ color: '#fbbf24' }} />;
    case 'jobs':
      return <Clock className="h-3.5 w-3.5 shrink-0" style={{ color: '#a78bfa' }} />;
    case 'usersRoles':
      return <Users className="h-3.5 w-3.5 shrink-0" style={{ color: '#38bdf8' }} />;
    case 'permissions':
      return <ShieldCheck className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />;
    case 'serverProperties':
      return <Server className="h-3.5 w-3.5 shrink-0" style={{ color: '#60a5fa' }} />;
    case 'encodings':
    case 'collations':
      return <Layers className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />;
    case 'extensions':
    case 'availableExtensions':
      return <Puzzle className="h-3.5 w-3.5 shrink-0" style={{ color: '#34d399' }} />;
  }
}

export function buildExplorerMenuEntries(
  ctx: ExplorerContextTarget,
  deps: ExplorerMenuBuilderDeps
): ExplorerMenuEntry[] {
  const { t } = deps;

  if (ctx.nodeType === 'connectionGroup') {
    const isOpen = deps.expanded[ctx.groupKey] ?? true;
    return [
      {
        kind: 'item',
        id: 'toggle-conngroup',
        label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
        icon: <Folder className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />,
        onSelect: () =>
          deps.setExpanded((prev) => ({ ...prev, [ctx.groupKey]: !isOpen })),
      },
      {
        kind: 'item',
        id: 'new-conn-in-group',
        label: t.newConnection,
        icon: <FolderPlus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
        bold: true,
        onSelect: () => deps.openConnectionModal(null, ctx.groupName),
      },
    ];
  }

  if (ctx.nodeType === 'connection') {
    const c = ctx.connection;
    const firstDb = c.database || deps.databasesByConn[c.id]?.[0] || '';
    const isConnected =
      deps.databasesByConn[c.id] !== undefined && !deps.disconnectedConnectionIds[c.id];
    const connUrl = buildConnectionUrl({
      dialect: c.dialect,
      host: c.host,
      port: c.port,
      username: c.username,
      database: c.database,
      ssl: c.ssl,
      authType: c.authType,
      sqlitePath: c.sqlitePath,
    });

    const groupChildren: ExplorerMenuEntry[] = [
      ...deps.existingGroups.map(
        (g): ExplorerMenuEntry => ({
          kind: 'item',
          id: `grp-${g}`,
          label: g,
          icon:
            c.groupName === g ? (
              <Check className="h-3.5 w-3.5" style={{ color: '#34d399' }} />
            ) : (
              <Folder className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />
            ),
          onSelect: () => void deps.updateConnectionMeta(c.id, { groupName: g }),
        })
      ),
      ...(deps.existingGroups.length > 0 ? [{ kind: 'separator' as const }] : []),
      {
        kind: 'item',
        id: 'grp-new',
        label: t.ctxNewGroup,
        icon: <FolderPlus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
        onSelect: () =>
          deps.openPrompt({
            title: `${t.ctxNewGroupPromptTitle} (${c.name})`,
            placeholder: t.ctxGroupPlaceholder,
            initialValue: c.groupName ?? '',
            submitLabel: t.done,
            onSubmitName: (grp) => {
              void deps.updateConnectionMeta(c.id, { groupName: grp });
            },
          }),
      },
      ...(c.groupName
        ? [
            {
              kind: 'item' as const,
              id: 'grp-clear',
              label: t.ctxRemoveFromGroup,
              onSelect: () => void deps.updateConnectionMeta(c.id, { groupName: null }),
            },
          ]
        : []),
    ];

    const envOptions: Array<{ id: ConnectionEnvironment | null; label: string; color?: string }> = [
      { id: null, label: t.ctxEnvNone },
      { id: 'local', label: t.ctxEnvLocal, color: '#34d399' },
      { id: 'dev', label: t.ctxEnvDev, color: '#38bdf8' },
      { id: 'staging', label: t.ctxEnvStaging, color: '#fbbf24' },
      { id: 'production', label: t.ctxEnvProduction, color: '#fb7185' },
    ];

    return [
      {
        kind: 'item',
        id: 'new-query',
        label: t.ctxNewQueryHere,
        icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
        shortcut: 'Ctrl+T',
        bold: true,
        onSelect: () => deps.openNewTab({ connectionId: c.id, database: firstDb || null }),
      },
      {
        kind: 'item',
        id: 'copy-conn-info',
        label: t.ctxCopyConnInfo,
        icon: <Link2 className="h-3.5 w-3.5" />,
        children: [
          {
            kind: 'item',
            id: 'copy-url',
            label: t.ctxCopyConnUrl,
            onSelect: () => deps.copyText(connUrl),
          },
          {
            kind: 'item',
            id: 'copy-host',
            label: t.ctxCopyPlainName,
            onSelect: () => deps.copyText(formatConnectionSubtitle(c)),
          },
        ],
      },
      {
        kind: 'item',
        id: 'move-group',
        label: t.ctxMoveToGroup,
        icon: <Folder className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />,
        children: groupChildren,
      },
      {
        kind: 'item',
        id: 'env-tag',
        label: t.ctxEnvironmentTag,
        icon: <ShieldAlert className="h-3.5 w-3.5" style={{ color: '#fb7185' }} />,
        compactHidden: true,
        children: envOptions.map(
          (opt): ExplorerMenuEntry => ({
            kind: 'item',
            id: `env-${opt.id ?? 'none'}`,
            label: opt.label,
            icon:
              (c.environment ?? null) === opt.id ? (
                <Check className="h-3.5 w-3.5" style={{ color: opt.color ?? 'var(--accent-text)' }} />
              ) : undefined,
            danger: opt.id === 'production',
            onSelect: () => void deps.updateConnectionMeta(c.id, { environment: opt.id }),
          })
        ),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'srv-props',
        label: t.treeServerProperties,
        icon: <Server className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
        onSelect: () => deps.openDiagnosticView(c, firstDb, 'serverProperties'),
      },
      {
        kind: 'item',
        id: 'srv-sessions',
        label: t.treeSessionManager,
        icon: <Activity className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />,
        compactHidden: true,
        onSelect: () => deps.openDiagnosticView(c, firstDb, 'sessions'),
      },
      {
        kind: 'item',
        id: 'srv-locks',
        label: t.treeLockManager,
        icon: <Lock className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />,
        compactHidden: true,
        onSelect: () => deps.openDiagnosticView(c, firstDb, 'locks'),
      },
      ...(c.dialect !== 'sqlite'
        ? [
            {
              kind: 'item' as const,
              id: 'create-db',
              label: t.ctxCreateDatabase,
              icon: <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
              onSelect: () => deps.promptCreateDatabase(c),
            },
          ]
        : []),
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'refresh-conn',
        label: t.ctxRefreshNode,
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        onSelect: () => {
          deps.setExpanded((prev) => ({
            ...prev,
            [`conn:${c.id}`]: true,
            [`dbsgroup:${c.id}`]: true,
          }));
          deps.refreshConnectionTree(c);
        },
      },
      ...(isConnected
        ? [
            {
              kind: 'item' as const,
              id: 'disconnect-conn',
              label: t.ctxDisconnect,
              icon: <Unplug className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />,
              onSelect: () => deps.handleRequestDisconnect(c),
            },
          ]
        : []),
      {
        kind: 'item',
        id: 'edit-conn',
        label: t.editConnectionTitle,
        icon: <Settings2 className="h-3.5 w-3.5" />,
        onSelect: () => deps.openConnectionModal(c),
      },
      {
        kind: 'item',
        id: 'dup-conn',
        label: t.duplicateBtn,
        icon: <Copy className="h-3.5 w-3.5" />,
        compactHidden: true,
        onSelect: () => void deps.duplicateConnection(c.id),
      },
      {
        kind: 'item',
        id: 'del-conn',
        label: t.deleteBtn,
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        onSelect: () => {
          if (confirmDialog(t.ctxConfirmDeleteConn, t.cancel)) {
            void deps.deleteConnection(c.id);
          }
        },
      },
    ];
  }

  if (ctx.nodeType === 'databasesGroup') {
    const c = ctx.connection;
    const isOpen = deps.expanded[ctx.groupKey] ?? true;
    return [
      {
        kind: 'item',
        id: 'toggle-dbs',
        label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
        icon: <HardDrive className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />,
        onSelect: () =>
          deps.setExpanded((prev) => ({ ...prev, [ctx.groupKey]: !isOpen })),
      },
      ...(c.dialect !== 'sqlite'
        ? [
            {
              kind: 'item' as const,
              id: 'create-db',
              label: t.ctxCreateDatabase,
              icon: <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
              bold: true,
              onSelect: () => deps.promptCreateDatabase(c),
            },
          ]
        : []),
      {
        kind: 'item',
        id: 'search-dbs',
        label: t.ctxSearchInTree,
        icon: <Search className="h-3.5 w-3.5" />,
        onSelect: () => deps.focusSidebarFilter(),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'refresh-dbs',
        label: t.ctxRefreshNode,
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        onSelect: () => void deps.loadDatabases(c.id, true),
      },
    ];
  }

  if (ctx.nodeType === 'database') {
    const { connection: c, database: db } = ctx;
    const pinKey = `pin:db:${c.id}::${db}`;
    const isPinned = Boolean(deps.pinnedMap[pinKey]);
    const isDefaultDb = c.database === db;
    const defaultSch =
      c.dialect === 'mssql'
        ? 'dbo'
        : c.dialect === 'postgres'
          ? 'public'
          : c.dialect === 'sqlite'
            ? 'main'
            : db;
    const connUrl = buildConnectionUrl({
      dialect: c.dialect,
      host: c.host,
      port: c.port,
      username: c.username,
      database: db,
      ssl: c.ssl,
      authType: c.authType,
      sqlitePath: c.sqlitePath,
    });

    return [
      {
        kind: 'item',
        id: 'pin-db',
        label: isPinned ? t.ctxUnpin : t.ctxPin,
        icon: isPinned ? (
          <PinOff className="h-3.5 w-3.5" />
        ) : (
          <Pin className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />
        ),
        onSelect: () => deps.togglePin(pinKey),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'copy-db-name',
        label: t.ctxCopyName,
        icon: <Copy className="h-3.5 w-3.5" />,
        children: [
          {
            kind: 'item',
            id: 'cp-plain',
            label: `${t.ctxCopyPlainName} (${db})`,
            onSelect: () => deps.copyText(db),
          },
          {
            kind: 'item',
            id: 'cp-quoted',
            label: `${t.ctxCopyQuotedName} (${quoteIdent(c.dialect, db)})`,
            onSelect: () => deps.copyText(quoteIdent(c.dialect, db)),
          },
        ],
      },
      {
        kind: 'item',
        id: 'copy-db-conn',
        label: t.ctxCopyConnInfo,
        icon: <Link2 className="h-3.5 w-3.5" />,
        compactHidden: true,
        children: [
          {
            kind: 'item',
            id: 'cp-url',
            label: t.ctxCopyConnUrl,
            onSelect: () => deps.copyText(connUrl),
          },
          {
            kind: 'item',
            id: 'cp-json',
            label: t.ctxCopyHostDbJson,
            onSelect: () =>
              deps.copyText(
                JSON.stringify(
                  {
                    connection: c.name,
                    dialect: c.dialect,
                    host: c.host || 'localhost',
                    port: c.port,
                    database: db,
                  },
                  null,
                  2
                )
              ),
          },
        ],
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'browse-db',
        label: t.ctxBrowseObjects,
        icon: <HardDrive className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />,
        bold: true,
        onSelect: () => {
          void deps.refreshDatabaseNode(c, db);
          deps.openDiagnosticView(c, db, 'databaseOverview');
        },
      },
      ...(deps.openDiagramTab
        ? [
            {
              kind: 'item' as const,
              id: 'show-diagram-db',
              label: t.showDiagramMenu,
              icon: <Network className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />,
              onSelect: () =>
                deps.openDiagramTab?.({
                  mode: 'schema',
                  connectionId: c.id,
                  database: db,
                }),
            },
          ]
        : []),
      ...(deps.openDbAdvisorModal
        ? [
            {
              kind: 'item' as const,
              id: 'db-advisor-db',
              label: 'Index Advisor & Table Sizes',
              icon: <Activity className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />,
              onSelect: () =>
                deps.openDbAdvisorModal?.({
                  connectionId: c.id,
                  database: db,
                }),
            },
          ]
        : []),
      ...(deps.openAiWithContext
        ? [
            {
              kind: 'item' as const,
              id: 'add-to-ai-db',
              label: t.ctxAddToAi,
              icon: <Sparkles className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />,
              onSelect: () => {
                void deps.loadSchemaBundle(c.id, db);
                deps.openAiWithContext?.({ database: db });
              },
            },
          ]
        : []),
      {
        kind: 'item',
        id: 'new-query-db',
        label: t.ctxNewQueryHere,
        icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
        shortcut: 'Ctrl+T',
        onSelect: () =>
          deps.openNewTab({ title: `${db}.sql`, connectionId: c.id, database: db }),
      },
      ...(deps.activeQueryTab
        ? [
            {
              kind: 'item' as const,
              id: 'use-in-active',
              label: t.ctxUseInActiveTab,
              icon: <ArrowRightCircle className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />,
              onSelect: () =>
                void deps.updateTabTarget(deps.activeQueryTab!.id, c.id, db),
            },
          ]
        : []),
      ...(c.dialect !== 'sqlite'
        ? [
            {
              kind: 'item' as const,
              id: 'toggle-default-db',
              label: isDefaultDb ? t.ctxClearDefaultDb : t.ctxSetDefaultDb,
              icon: <Database className="h-3.5 w-3.5" />,
              compactHidden: true,
              onSelect: () =>
                void deps.updateConnectionMeta(c.id, {
                  database: isDefaultDb ? '' : db,
                }),
            },
          ]
        : []),
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'create-tbl',
        label: t.ctxNewTableSql,
        icon: <Plus className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
        onSelect: () => deps.openTemplateTab(c, db, defaultSch, 'table'),
      },
      ...(c.dialect !== 'sqlite'
        ? [
            {
              kind: 'item' as const,
              id: 'create-db',
              label: t.ctxCreateDatabase,
              icon: <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
              compactHidden: true,
              onSelect: () => deps.promptCreateDatabase(c),
            },
          ]
        : []),
      ...(dialectUsesSchemas(c.dialect)
        ? [
            {
              kind: 'item' as const,
              id: 'create-sch',
              label: t.ctxCreateSchema,
              icon: <Plus className="h-3.5 w-3.5" />,
              compactHidden: true,
              onSelect: () => deps.promptCreateSchema(c, db),
            },
          ]
        : []),
      {
        kind: 'item',
        id: 'exec-sql-file',
        label: t.ctxExecuteSqlFile,
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        compactHidden: true,
        onSelect: () => void deps.handleExecuteSqlFileOnDb(c, db),
      },
      {
        kind: 'item',
        id: 'search-db',
        label: t.ctxSearchInTree,
        icon: <Search className="h-3.5 w-3.5" />,
        compactHidden: true,
        onSelect: () => deps.focusSidebarFilter(),
      },
      { kind: 'separator', compactHidden: true },
      {
        kind: 'item',
        id: 'exp-db-ddl',
        label: t.ctxExportDbStructure,
        icon: <Download className="h-3.5 w-3.5" />,
        compactHidden: true,
        onSelect: () => void deps.handleExportDatabaseDdl(c, db),
      },
      {
        kind: 'item',
        id: 'exp-db-dict',
        label: t.ctxExportDataDict,
        icon: <BookOpen className="h-3.5 w-3.5" />,
        compactHidden: true,
        onSelect: () => void deps.handleExportDatabaseDictionary(c, db),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'refresh-db',
        label: t.ctxRefreshNode,
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        onSelect: () => void deps.refreshDatabaseNode(c, db),
      },
      ...(c.dialect !== 'sqlite'
        ? [
            { kind: 'separator' as const, compactHidden: true },
            {
              kind: 'item' as const,
              id: 'more-db',
              label: t.ctxMoreDangerMenu,
              icon: <AlertTriangle className="h-3.5 w-3.5" />,
              danger: true,
              compactHidden: true,
              children: [
                {
                  kind: 'item' as const,
                  id: 'drop-db',
                  label: `${t.ctxDropObject} Database (${db})...`,
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  danger: true,
                  onSelect: () =>
                    deps.setPendingPreview({
                      connection: c,
                      database:
                        c.dialect === 'mssql'
                          ? 'master'
                          : c.dialect === 'postgres'
                            ? 'postgres'
                            : '',
                      statements: [
                        buildDdlActionStatement(c.dialect, 'DROP_DATABASE', {
                          name: db,
                        }),
                      ],
                      transactional: false,
                      nonTransactionalWarning: true,
                      onSuccess: async () => {
                        await deps.loadDatabases(c.id, true);
                      },
                    }),
                },
              ],
            },
          ]
        : []),
    ];
  }

  if (ctx.nodeType === 'schema') {
    const { connection: c, database: db, schema: sch } = ctx;
    return [
      {
        kind: 'item',
        id: 'new-q-sch',
        label: t.ctxNewQueryHere,
        icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
        shortcut: 'Ctrl+T',
        bold: true,
        onSelect: () =>
          deps.openNewTab({
            title: `${db}_${sch}.sql`,
            connectionId: c.id,
            database: db,
          }),
      },
      {
        kind: 'item',
        id: 'copy-sch',
        label: t.ctxCopyName,
        icon: <Copy className="h-3.5 w-3.5" />,
        children: [
          {
            kind: 'item',
            id: 'cp-sch-plain',
            label: `${t.ctxCopyPlainName} (${sch})`,
            onSelect: () => deps.copyText(sch),
          },
          {
            kind: 'item',
            id: 'cp-sch-q',
            label: `${t.ctxCopyQuotedName} (${quoteIdent(c.dialect, sch)})`,
            onSelect: () => deps.copyText(quoteIdent(c.dialect, sch)),
          },
        ],
      },
      { kind: 'separator' },
      ...(deps.openDiagramTab
        ? [
            {
              kind: 'item' as const,
              id: 'show-diagram-sch',
              label: t.showDiagramMenu,
              icon: <Network className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />,
              onSelect: () =>
                deps.openDiagramTab?.({
                  mode: 'schema',
                  connectionId: c.id,
                  database: db,
                  schema: sch,
                }),
            },
          ]
        : []),
      {
        kind: 'item',
        id: 'new-tbl-sch',
        label: t.ctxNewTableSql,
        icon: <Table2 className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
        onSelect: () => deps.openTemplateTab(c, db, sch, 'table'),
      },
      {
        kind: 'item',
        id: 'new-vw-sch',
        label: t.ctxNewViewSql,
        icon: <Eye className="h-3.5 w-3.5" style={{ color: '#c084fc' }} />,
        compactHidden: true,
        onSelect: () => deps.openTemplateTab(c, db, sch, 'view'),
      },
      {
        kind: 'item',
        id: 'new-proc-sch',
        label: t.ctxNewProcedureSql,
        icon: <FileCode2 className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />,
        compactHidden: true,
        onSelect: () => deps.openTemplateTab(c, db, sch, 'procedure'),
      },
      {
        kind: 'item',
        id: 'new-fn-sch',
        label: t.ctxNewFunctionSql,
        icon: <Braces className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
        compactHidden: true,
        onSelect: () => deps.openTemplateTab(c, db, sch, 'function'),
      },
      {
        kind: 'item',
        id: 'create-another-sch',
        label: t.ctxCreateSchema,
        icon: <Plus className="h-3.5 w-3.5" />,
        compactHidden: true,
        onSelect: () => deps.promptCreateSchema(c, db),
      },
      { kind: 'separator', compactHidden: true },
      {
        kind: 'item',
        id: 'exp-sch-dict',
        label: t.ctxExportDataDict,
        icon: <BookOpen className="h-3.5 w-3.5" />,
        compactHidden: true,
        onSelect: () => void deps.handleExportDatabaseDictionary(c, db, sch),
      },
      {
        kind: 'item',
        id: 'search-sch',
        label: t.ctxSearchInTree,
        icon: <Search className="h-3.5 w-3.5" />,
        compactHidden: true,
        onSelect: () => deps.focusSidebarFilter(),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'refresh-sch',
        label: t.ctxRefreshNode,
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        onSelect: () => {
          void deps.loadObjects(c.id, db, sch, true);
          void deps.loadSchemaTriggersForTree(c, db, sch, true);
          void deps.loadSchemaBundle(c.id, db, true);
        },
      },
      ...(sch.toLowerCase() !== 'dbo' && sch.toLowerCase() !== 'public'
        ? [
            { kind: 'separator' as const, compactHidden: true },
            {
              kind: 'item' as const,
              id: 'more-sch',
              label: t.ctxMoreDangerMenu,
              icon: <AlertTriangle className="h-3.5 w-3.5" />,
              danger: true,
              compactHidden: true,
              children: [
                {
                  kind: 'item' as const,
                  id: 'drop-sch',
                  label: `${t.ctxDropObject} Schema (${sch})...`,
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  danger: true,
                  onSelect: () =>
                    deps.setPendingPreview({
                      connection: c,
                      database: db,
                      statements: [
                        buildDdlActionStatement(c.dialect, 'DROP_SCHEMA', {
                          name: sch,
                        }),
                      ],
                      transactional: c.dialect !== 'mysql',
                      onSuccess: async () => {
                        await deps.loadSchemas(c.id, db, true);
                      },
                    }),
                },
              ],
            },
          ]
        : []),
    ];
  }

  if (ctx.nodeType === 'category') {
    const { connection: c, database: db, schema: sch, category, nodeKey } = ctx;
    const isOpen = Boolean(deps.expanded[nodeKey]);
    return [
      {
        kind: 'item',
        id: 'toggle-cat',
        label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
        icon:
          category === 'trigger' ? (
            <Zap className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />
          ) : (
            renderObjectKindIcon(category)
          ),
        onSelect: () => deps.toggleNode(nodeKey),
      },
      ...(category !== 'trigger'
        ? [
            {
              kind: 'item' as const,
              id: 'new-in-cat',
              label: getNewTemplateMenuLabel(category, t),
              icon: <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
              bold: true,
              onSelect: () => deps.openTemplateTab(c, db, sch, category),
            },
          ]
        : []),
      {
        kind: 'item',
        id: 'new-q-cat',
        label: t.ctxNewQueryHere,
        icon: <FilePlus2 className="h-3.5 w-3.5" />,
        onSelect: () =>
          deps.openNewTab({ title: `${db}.sql`, connectionId: c.id, database: db }),
      },
      {
        kind: 'item',
        id: 'filter-cat',
        label: t.ctxSearchInTree,
        icon: <Search className="h-3.5 w-3.5" />,
        compactHidden: true,
        onSelect: () => deps.focusSidebarFilter(),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'refresh-cat',
        label: t.ctxRefreshNode,
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        onSelect: () => {
          if (category === 'trigger') {
            void deps.loadSchemaTriggersForTree(c, db, sch, true);
          } else {
            void deps.loadObjects(c.id, db, sch, true);
            void deps.loadSchemaBundle(c.id, db, true);
          }
        },
      },
    ];
  }

  if (ctx.nodeType === 'object') {
    const { connection: c, database: db, schema: sch, object: obj } = ctx;
    const pinKey = `pin:obj:${c.id}::${db}::${sch}::${obj.kind}::${obj.name}`;
    const isPinned = Boolean(deps.pinnedMap[pinKey]);
    const qualified = qualifyObject(c.dialect, sch, obj.name);
    const threePart =
      c.dialect === 'mssql' || c.dialect === 'postgres'
        ? `${quoteIdent(c.dialect, db)}.${qualified}`
        : qualified;

    if (obj.kind === 'table') {
      return [
        {
          kind: 'item',
          id: 'pin-tbl',
          label: isPinned ? t.ctxUnpin : t.ctxPin,
          icon: isPinned ? (
            <PinOff className="h-3.5 w-3.5" />
          ) : (
            <Pin className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />
          ),
          onSelect: () => deps.togglePin(pinKey),
        },
        {
          kind: 'item',
          id: 'copy-tbl-names',
          label: t.ctxCopyName,
          icon: <Copy className="h-3.5 w-3.5" />,
          children: [
            {
              kind: 'item',
              id: 'cp-bare',
              label: `${t.ctxCopyPlainName} (${obj.name})`,
              onSelect: () => deps.copyText(obj.name),
            },
            {
              kind: 'item',
              id: 'cp-qual',
              label: `${t.ctxCopyQualifiedName} (${qualified})`,
              onSelect: () => deps.copyText(qualified),
            },
            {
              kind: 'item',
              id: 'cp-3part',
              label: threePart,
              onSelect: () => deps.copyText(threePart),
            },
            { kind: 'separator' },
            {
              kind: 'item',
              id: 'cp-all-cols',
              label: t.ctxCopyAllColumns,
              onSelect: () =>
                void deps.ensureTableColumns(c.id, db, sch, obj.name).then((cols) =>
                  deps.copyText(cols.map((col) => col.name).join(', '))
                ),
            },
          ],
        },
        {
          kind: 'item',
          id: 'new-q-tbl',
          label: t.ctxNewQueryHere,
          icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
          shortcut: 'Ctrl+T',
          onSelect: () =>
            deps.openNewTab({ title: `${obj.name}.sql`, connectionId: c.id, database: db }),
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'view-data',
          label: t.ctxViewData,
          icon: <Table2 className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
          bold: true,
          onSelect: () =>
            deps.openObjectTab({
              connectionId: c.id,
              database: db,
              schema: sch,
              name: obj.name,
              objectKind: 'table',
              activeSection: 'data',
            }),
        },
        {
          kind: 'item',
          id: 'view-ddl',
          label: t.ctxViewDdl,
          icon: <FileText className="h-3.5 w-3.5" />,
          onSelect: () =>
            deps.openObjectTab({
              connectionId: c.id,
              database: db,
              schema: sch,
              name: obj.name,
              objectKind: 'table',
              activeSection: 'ddl',
            }),
        },
        ...(deps.openDiagramTab
          ? [
              {
                kind: 'item' as const,
                id: 'show-diagram-tbl',
                label: t.showDiagramMenu,
                icon: <Network className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />,
                onSelect: () =>
                  deps.openDiagramTab?.({
                    mode: 'table',
                    connectionId: c.id,
                    database: db,
                    schema: sch,
                    table: obj.name,
                  }),
              },
            ]
          : []),
        ...(deps.openAiWithContext
          ? [
              {
                kind: 'item' as const,
                id: 'add-to-ai-tbl',
                label: t.ctxAddToAi,
                icon: <Sparkles className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />,
                onSelect: () => {
                  void deps.loadSchemaBundle(c.id, db);
                  deps.openAiWithContext?.({
                    database: db,
                    tableRefs: [`${sch}.${obj.name}`],
                  });
                },
              },
            ]
          : []),
        {
          kind: 'item',
          id: 'edit-struct',
          label: t.objEditStructure,
          icon: <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
          onSelect: () =>
            deps.openObjectTab({
              connectionId: c.id,
              database: db,
              schema: sch,
              name: obj.name,
              objectKind: 'table',
              activeSection: 'structure',
            }),
        },
        {
          kind: 'item',
          id: 'rename-tbl',
          label: t.ctxRenameTable,
          icon: <Edit3 className="h-3.5 w-3.5" />,
          shortcut: 'F2',
          compactHidden: true,
          onSelect: () =>
            deps.openPrompt({
              title: `${t.ctxRenameTable} (${obj.name})`,
              placeholder: obj.name,
              initialValue: obj.name,
              onSubmitName: (newName) => {
                if (newName.trim() === obj.name) return;
                deps.setPendingPreview({
                  connection: c,
                  database: db,
                  statements: [
                    buildRenameTableStatement(c.dialect, sch, obj.name, newName),
                  ],
                  transactional: c.dialect !== 'mysql',
                  onSuccess: async () => {
                    await deps.loadObjects(c.id, db, sch, true);
                    void deps.loadSchemaBundle(c.id, db, true);
                  },
                });
              },
            }),
        },
        {
          kind: 'item',
          id: 'gen-model',
          label: t.ctxGenerateModel,
          icon: <Code2 className="h-3.5 w-3.5" style={{ color: '#a78bfa' }} />,
          compactHidden: true,
          children: [
            {
              kind: 'item',
              id: 'gm-ts',
              label: 'TypeScript Interface',
              onSelect: () =>
                void deps.handleGenerateModelAction(c, db, sch, obj.name, 'typescript'),
            },
            {
              kind: 'item',
              id: 'gm-cs',
              label: 'C# Entity Class',
              onSelect: () =>
                void deps.handleGenerateModelAction(c, db, sch, obj.name, 'csharp'),
            },
            {
              kind: 'item',
              id: 'gm-php',
              label: 'PHP / Laravel Eloquent',
              onSelect: () =>
                void deps.handleGenerateModelAction(c, db, sch, obj.name, 'php'),
            },
            {
              kind: 'item',
              id: 'gm-go',
              label: 'Go Struct',
              onSelect: () =>
                void deps.handleGenerateModelAction(c, db, sch, obj.name, 'go'),
            },
          ],
        },
        {
          kind: 'item',
          id: 'gen-sql',
          label: t.ctxGenerateSqlMenu,
          icon: <FileCode2 className="h-3.5 w-3.5" />,
          children: [
            {
              kind: 'item',
              id: 'gs-top',
              label: t.selectTop1000,
              onSelect: () =>
                void deps.handleTableSqlAction(c, db, sch, obj.name, 'SELECT_TOP', 'tab', true),
            },
            {
              kind: 'item',
              id: 'gs-sel',
              label: 'SELECT',
              onSelect: () =>
                void deps.handleTableSqlAction(c, db, sch, obj.name, 'SELECT_ALL', 'tab'),
            },
            {
              kind: 'item',
              id: 'gs-ins',
              label: 'INSERT',
              onSelect: () =>
                void deps.handleTableSqlAction(c, db, sch, obj.name, 'INSERT', 'tab'),
            },
            {
              kind: 'item',
              id: 'gs-upd',
              label: 'UPDATE',
              onSelect: () =>
                void deps.handleTableSqlAction(c, db, sch, obj.name, 'UPDATE', 'tab'),
            },
            {
              kind: 'item',
              id: 'gs-del',
              label: 'DELETE',
              onSelect: () =>
                void deps.handleTableSqlAction(c, db, sch, obj.name, 'DELETE', 'tab'),
            },
            {
              kind: 'item',
              id: 'gs-ddl',
              label: 'CREATE TABLE (DDL)',
              onSelect: () =>
                void deps.handleTableSqlAction(c, db, sch, obj.name, 'CREATE', 'tab'),
            },
          ],
        },
        {
          kind: 'item',
          id: 'copy-gen-sql',
          label: t.ctxCopyGeneratedSqlMenu,
          icon: <Copy className="h-3.5 w-3.5" />,
          compactHidden: true,
          children: [
            {
              kind: 'item',
              id: 'cgs-sel',
              label: 'SELECT',
              onSelect: () =>
                void deps.handleTableSqlAction(c, db, sch, obj.name, 'SELECT_ALL', 'copy'),
            },
            {
              kind: 'item',
              id: 'cgs-ins',
              label: 'INSERT',
              onSelect: () =>
                void deps.handleTableSqlAction(c, db, sch, obj.name, 'INSERT', 'copy'),
            },
            {
              kind: 'item',
              id: 'cgs-upd',
              label: 'UPDATE',
              onSelect: () =>
                void deps.handleTableSqlAction(c, db, sch, obj.name, 'UPDATE', 'copy'),
            },
            {
              kind: 'item',
              id: 'cgs-ddl',
              label: 'CREATE TABLE (DDL)',
              onSelect: () =>
                void deps.handleTableSqlAction(c, db, sch, obj.name, 'CREATE', 'copy'),
            },
          ],
        },
        { kind: 'separator', compactHidden: true },
        {
          kind: 'item',
          id: 'exp-data',
          label: t.ctxExportDataMenu,
          icon: <Download className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />,
          compactHidden: true,
          children: [
            {
              kind: 'item',
              id: 'ed-csv',
              label: 'CSV (.csv)',
              onSelect: () => void deps.handleExportTableData(c, db, sch, obj.name, 'csv'),
            },
            {
              kind: 'item',
              id: 'ed-json',
              label: 'JSON (.json)',
              onSelect: () => void deps.handleExportTableData(c, db, sch, obj.name, 'json'),
            },
            {
              kind: 'item',
              id: 'ed-sql',
              label: t.ctxExportSqlInsert,
              onSelect: () => void deps.handleExportTableData(c, db, sch, obj.name, 'sql'),
            },
          ],
        },
        {
          kind: 'item',
          id: 'exp-struct',
          label: t.ctxExportStructureSql,
          icon: <FileCode2 className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () =>
            void deps.handleTableSqlAction(c, db, sch, obj.name, 'CREATE', 'download'),
        },
        {
          kind: 'item',
          id: 'exp-tbl-dict',
          label: t.ctxExportDataDict,
          icon: <BookOpen className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () =>
            void deps.handleExportSingleTableDictionary(c, db, sch, obj.name),
        },
        ...(deps.openMockDataModal
          ? [
              {
                kind: 'item' as const,
                id: 'gen-mock-data-tbl',
                label: 'Generate Mock Data',
                icon: <Sparkles className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
                onSelect: () =>
                  deps.openMockDataModal?.({
                    connectionId: c.id,
                    database: db,
                    tableKey: `${sch}.${obj.name}`,
                  }),
              },
            ]
          : []),
        { kind: 'separator', compactHidden: true },
        {
          kind: 'item',
          id: 'clone-empty',
          label: t.ctxCloneTableEmpty,
          icon: <Copy className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () =>
            deps.openPrompt({
              title: t.ctxCloneTableEmpty,
              placeholder: `${obj.name}_copy`,
              initialValue: `${obj.name}_copy`,
              onSubmitName: (targetName) =>
                deps.setPendingPreview({
                  connection: c,
                  database: db,
                  statements: [
                    buildCloneTableStatement(
                      c.dialect,
                      sch,
                      obj.name,
                      targetName,
                      false
                    ),
                  ],
                  transactional: c.dialect !== 'mysql',
                  onSuccess: async () => {
                    await deps.loadObjects(c.id, db, sch, true);
                    void deps.loadSchemaBundle(c.id, db, true);
                  },
                }),
            }),
        },
        {
          kind: 'item',
          id: 'clone-data',
          label: t.ctxCloneTableWithData,
          icon: <Copy className="h-3.5 w-3.5" />,
          compactHidden: true,
          onSelect: () =>
            deps.openPrompt({
              title: t.ctxCloneTableWithData,
              placeholder: `${obj.name}_backup`,
              initialValue: `${obj.name}_backup`,
              onSubmitName: (targetName) =>
                deps.setPendingPreview({
                  connection: c,
                  database: db,
                  statements: [
                    buildCloneTableStatement(
                      c.dialect,
                      sch,
                      obj.name,
                      targetName,
                      true
                    ),
                  ],
                  transactional: c.dialect !== 'mysql',
                  onSuccess: async () => {
                    await deps.loadObjects(c.id, db, sch, true);
                    void deps.loadSchemaBundle(c.id, db, true);
                  },
                }),
            }),
        },
        {
          kind: 'item',
          id: 'more-tbl',
          label: t.ctxMoreDangerMenu,
          icon: <AlertTriangle className="h-3.5 w-3.5" />,
          danger: true,
          compactHidden: true,
          children: [
            {
              kind: 'item',
              id: 'trunc-tbl',
              label: t.ctxTruncateTable,
              icon: <AlertTriangle className="h-3.5 w-3.5" />,
              danger: true,
              onSelect: () =>
                deps.setPendingPreview({
                  connection: c,
                  database: db,
                  statements: [
                    buildDdlActionStatement(c.dialect, 'TRUNCATE_TABLE', {
                      schema: sch,
                      name: obj.name,
                    }),
                  ],
                  transactional: c.dialect !== 'mysql',
                  nonTransactionalWarning: c.dialect === 'mysql',
                }),
            },
            {
              kind: 'item',
              id: 'drop-tbl',
              label: `${t.ctxDropObject} Table (${obj.name})...`,
              icon: <Trash2 className="h-3.5 w-3.5" />,
              danger: true,
              shortcut: 'Del',
              onSelect: () =>
                deps.setPendingPreview({
                  connection: c,
                  database: db,
                  statements: [
                    buildDdlActionStatement(c.dialect, 'DROP_TABLE', {
                      schema: sch,
                      name: obj.name,
                    }),
                  ],
                  transactional: c.dialect !== 'mysql',
                  nonTransactionalWarning: c.dialect === 'mysql',
                  onSuccess: async () => {
                    await deps.loadObjects(c.id, db, sch, true);
                    void deps.loadSchemaBundle(c.id, db, true);
                  },
                }),
            },
          ],
        },
        { kind: 'separator' },
        {
          kind: 'item',
          id: 'refresh-tbl',
          label: t.ctxRefreshNode,
          icon: <RefreshCw className="h-3.5 w-3.5" />,
          onSelect: () =>
            void deps.loadTableMetadataForTree(c, db, sch, obj.name, true),
        },
      ];
    }

    const dropKind =
      obj.kind === 'view'
        ? 'DROP_VIEW'
        : obj.kind === 'procedure'
          ? 'DROP_PROCEDURE'
          : 'DROP_FUNCTION';

    return [
      {
        kind: 'item',
        id: 'pin-obj',
        label: isPinned ? t.ctxUnpin : t.ctxPin,
        icon: isPinned ? (
          <PinOff className="h-3.5 w-3.5" />
        ) : (
          <Pin className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />
        ),
        onSelect: () => deps.togglePin(pinKey),
      },
      {
        kind: 'item',
        id: 'copy-obj-name',
        label: t.ctxCopyName,
        icon: <Copy className="h-3.5 w-3.5" />,
        children: [
          {
            kind: 'item',
            id: 'cp-o-bare',
            label: `${t.ctxCopyPlainName} (${obj.name})`,
            onSelect: () => deps.copyText(obj.name),
          },
          {
            kind: 'item',
            id: 'cp-o-qual',
            label: `${t.ctxCopyQualifiedName} (${qualified})`,
            onSelect: () => deps.copyText(qualified),
          },
        ],
      },
      { kind: 'separator' },
      ...(obj.kind === 'view'
        ? [
            {
              kind: 'item' as const,
              id: 'vw-data',
              label: t.ctxViewData,
              icon: <Eye className="h-3.5 w-3.5" style={{ color: '#c084fc' }} />,
              bold: true,
              onSelect: () =>
                deps.openObjectTab({
                  connectionId: c.id,
                  database: db,
                  schema: sch,
                  name: obj.name,
                  objectKind: 'view',
                  activeSection: 'data',
                }),
            },
            {
              kind: 'item' as const,
              id: 'vw-cols',
              label: t.ctxViewStructure,
              icon: <Columns3 className="h-3.5 w-3.5" />,
              compactHidden: true,
              onSelect: () =>
                deps.openObjectTab({
                  connectionId: c.id,
                  database: db,
                  schema: sch,
                  name: obj.name,
                  objectKind: 'view',
                  activeSection: 'columns',
                }),
            },
          ]
        : []),
      {
        kind: 'item',
        id: 'edit-def',
        label: t.objDefinition,
        icon: renderObjectKindIcon(obj.kind),
        bold: obj.kind !== 'view',
        onSelect: () =>
          deps.openObjectTab({
            connectionId: c.id,
            database: db,
            schema: sch,
            name: obj.name,
            objectKind: obj.kind,
            activeSection: 'definition',
          }),
      },
      {
        kind: 'item',
        id: 'script-create-tab',
        label: t.scriptAsCreate,
        icon: <ExternalLink className="h-3.5 w-3.5" />,
        onSelect: () =>
          void deps.handleScriptObjectToNewTab(c, db, sch, obj.name, obj.kind),
      },
      ...(obj.kind === 'view'
        ? [
            {
              kind: 'item' as const,
              id: 'exp-vw-data',
              label: t.ctxExportDataMenu,
              icon: <Download className="h-3.5 w-3.5" />,
              compactHidden: true,
              children: [
                {
                  kind: 'item' as const,
                  id: 'evw-csv',
                  label: 'CSV (.csv)',
                  onSelect: () =>
                    void deps.handleExportTableData(c, db, sch, obj.name, 'csv'),
                },
                {
                  kind: 'item' as const,
                  id: 'evw-json',
                  label: 'JSON (.json)',
                  onSelect: () =>
                    void deps.handleExportTableData(c, db, sch, obj.name, 'json'),
                },
              ],
            },
          ]
        : []),
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'more-obj',
        label: t.ctxMoreDangerMenu,
        icon: <AlertTriangle className="h-3.5 w-3.5" />,
        danger: true,
        compactHidden: true,
        children: [
          {
            kind: 'item',
            id: 'drop-obj',
            label: `${t.ctxDropObject} ${obj.name}...`,
            icon: <Trash2 className="h-3.5 w-3.5" />,
            danger: true,
            shortcut: 'Del',
            onSelect: () =>
              deps.setPendingPreview({
                connection: c,
                database: db,
                statements: [
                  buildDdlActionStatement(c.dialect, dropKind, {
                    schema: sch,
                    name: obj.name,
                  }),
                ],
                transactional: c.dialect !== 'mysql',
                nonTransactionalWarning: c.dialect === 'mysql',
                onSuccess: async () => {
                  await deps.loadObjects(c.id, db, sch, true);
                  void deps.loadSchemaBundle(c.id, db, true);
                },
              }),
          },
        ],
      },
      {
        kind: 'item',
        id: 'refresh-obj',
        label: t.ctxRefreshNode,
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        onSelect: () => void deps.loadObjects(c.id, db, sch, true),
      },
    ];
  }

  if (ctx.nodeType === 'triggerItem') {
    const { connection: c, database: db, schema: sch, trigger: tr } = ctx;
    return [
      {
        kind: 'item',
        id: 'open-trig-sql',
        label: t.scriptAsCreate,
        icon: <Zap className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />,
        bold: true,
        onSelect: () =>
          deps.openNewTab({
            title: `${tr.name}.sql`,
            connectionId: c.id,
            database: db,
            sql: tr.ddl || `-- Trigger ${tr.name} on ${tr.tableName}`,
          }),
      },
      {
        kind: 'item',
        id: 'open-parent-tbl',
        label: `${t.openObjectDetails} (${tr.tableName})`,
        icon: <Table2 className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
        onSelect: () =>
          deps.openObjectTab({
            connectionId: c.id,
            database: db,
            schema: sch,
            name: tr.tableName,
            objectKind: 'table',
          }),
      },
      {
        kind: 'item',
        id: 'cp-trig',
        label: t.ctxCopyName,
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => deps.copyText(tr.name),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'more-trig',
        label: t.ctxMoreDangerMenu,
        icon: <AlertTriangle className="h-3.5 w-3.5" />,
        danger: true,
        compactHidden: true,
        children: [
          {
            kind: 'item',
            id: 'drop-trig',
            label: `${t.ctxDropObject} Trigger (${tr.name})...`,
            icon: <Trash2 className="h-3.5 w-3.5" />,
            danger: true,
            shortcut: 'Del',
            onSelect: () =>
              deps.setPendingPreview({
                connection: c,
                database: db,
                statements: [
                  buildDdlActionStatement(c.dialect, 'DROP_TRIGGER', {
                    schema: sch,
                    tableName: tr.tableName,
                    name: tr.name,
                  }),
                ],
                transactional: c.dialect !== 'mysql',
                onSuccess: async () => {
                  await deps.loadSchemaTriggersForTree(c, db, sch, true);
                },
              }),
          },
        ],
      },
    ];
  }

  if (ctx.nodeType === 'tableSubGroup') {
    const { connection: c, database: db, schema: sch, table, subKind, nodeKey } = ctx;
    const isOpen =
      subKind === 'columns' ? deps.expanded[nodeKey] ?? true : Boolean(deps.expanded[nodeKey]);
    return [
      {
        kind: 'item',
        id: 'toggle-sub',
        label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
        icon: <Columns3 className="h-3.5 w-3.5" />,
        onSelect: () =>
          deps.setExpanded((prev) => ({ ...prev, [nodeKey]: !isOpen })),
      },
      {
        kind: 'item',
        id: 'open-struct',
        label: t.objEditStructure,
        icon: <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
        bold: true,
        onSelect: () =>
          deps.openObjectTab({
            connectionId: c.id,
            database: db,
            schema: sch,
            name: table,
            objectKind: 'table',
            activeSection: 'structure',
          }),
      },
      ...(subKind === 'columns'
        ? [
            {
              kind: 'item' as const,
              id: 'cp-cols',
              label: t.ctxCopyAllColumns,
              icon: <Copy className="h-3.5 w-3.5" />,
              onSelect: () =>
                void deps.ensureTableColumns(c.id, db, sch, table).then((cols) =>
                  deps.copyText(cols.map((col) => col.name).join(', '))
                ),
            },
          ]
        : []),
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'refresh-sub',
        label: t.ctxRefreshNode,
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        onSelect: () => void deps.loadTableMetadataForTree(c, db, sch, table, true),
      },
    ];
  }

  if (ctx.nodeType === 'columnItem') {
    const { connection: c, database: db, schema: sch, table, column } = ctx;
    const tblQual = qualifyObject(c.dialect, sch, table);
    const colQual = quoteIdent(c.dialect, column.name);
    return [
      {
        kind: 'item',
        id: 'edit-col-struct',
        label: t.objEditStructure,
        icon: <SlidersHorizontal className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
        bold: true,
        onSelect: () =>
          deps.openObjectTab({
            connectionId: c.id,
            database: db,
            schema: sch,
            name: table,
            objectKind: 'table',
            activeSection: 'structure',
          }),
      },
      {
        kind: 'item',
        id: 'filter-by-col',
        label: t.ctxFilterByColumn,
        icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
        onSelect: () =>
          deps.openNewTab({
            title: `${table}_${column.name}.sql`,
            connectionId: c.id,
            database: db,
            sql:
              c.dialect === 'mongodb'
                ? `db.${table}.find({ "${column.name}": { "$ne": null } })`
                : c.dialect === 'mssql'
                ? `SELECT TOP (100) *\nFROM ${tblQual}\nWHERE ${colQual} IS NOT NULL;`
                : `SELECT *\nFROM ${tblQual}\nWHERE ${colQual} IS NOT NULL\n${buildLimitClause(c.dialect, 100)};`,
          }),
      },
      {
        kind: 'item',
        id: 'cp-col',
        label: t.ctxCopyName,
        icon: <Copy className="h-3.5 w-3.5" />,
        children: [
          {
            kind: 'item',
            id: 'cpc-plain',
            label: column.name,
            onSelect: () => deps.copyText(column.name),
          },
          {
            kind: 'item',
            id: 'cpc-q',
            label: colQual,
            onSelect: () => deps.copyText(colQual),
          },
          {
            kind: 'item',
            id: 'cpc-type',
            label: `${column.name} ${column.dataType}`,
            onSelect: () => deps.copyText(`${column.name} ${column.dataType}`),
          },
        ],
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'more-col',
        label: t.ctxMoreDangerMenu,
        icon: <AlertTriangle className="h-3.5 w-3.5" />,
        danger: true,
        compactHidden: true,
        children: [
          {
            kind: 'item',
            id: 'drop-col',
            label: `${t.objDropColumn} (${column.name})...`,
            icon: <Trash2 className="h-3.5 w-3.5" />,
            danger: true,
            onSelect: () => {
              const openDropColPreview = (defaultConstraintName?: string): void => {
                const stmts: string[] = [];
                if (c.dialect === 'mssql' && defaultConstraintName) {
                  stmts.push(
                    `ALTER TABLE ${tblQual} DROP CONSTRAINT ${quoteIdent(
                      'mssql',
                      defaultConstraintName
                    )};`
                  );
                }
                stmts.push(`ALTER TABLE ${tblQual} DROP COLUMN ${colQual};`);
                deps.setPendingPreview({
                  connection: c,
                  database: db,
                  statements: stmts,
                  transactional: c.dialect !== 'mysql',
                  onSuccess: async () => {
                    await deps.loadTableMetadataForTree(c, db, sch, table, true);
                  },
                });
              };

              if (c.dialect === 'mssql' && column.defaultConstraintName === undefined) {
                void deps.ensureTableColumns(c.id, db, sch, table).then((cols) => {
                  const full = cols.find(
                    (item) => item.name.toLowerCase() === column.name.toLowerCase()
                  );
                  openDropColPreview(full?.defaultConstraintName);
                });
                return;
              }
              openDropColPreview(column.defaultConstraintName);
            },
          },
        ],
      },
    ];
  }

  if (ctx.nodeType === 'indexItem') {
    const { connection: c, database: db, schema: sch, table, index } = ctx;
    return [
      {
        kind: 'item',
        id: 'view-idx-struct',
        label: t.objEditStructure,
        icon: <Layers className="h-3.5 w-3.5" style={{ color: '#a78bfa' }} />,
        bold: true,
        onSelect: () =>
          deps.openObjectTab({
            connectionId: c.id,
            database: db,
            schema: sch,
            name: table,
            objectKind: 'table',
            activeSection: 'structure',
          }),
      },
      {
        kind: 'item',
        id: 'cp-idx',
        label: t.ctxCopyName,
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => deps.copyText(index.name),
      },
    ];
  }

  if (ctx.nodeType === 'fkItem') {
    const { connection: c, database: db, schema: sch, table, column } = ctx;
    const fk = column.foreignKey!;
    return [
      {
        kind: 'item',
        id: 'jump-fk-tbl',
        label: `${t.openObjectDetails} (${fk.referencedTable})`,
        icon: <Link2 className="h-3.5 w-3.5" style={{ color: 'var(--fk-link)' }} />,
        bold: true,
        onSelect: () =>
          deps.openObjectTab({
            connectionId: c.id,
            database: db,
            schema: fk.referencedSchema,
            name: fk.referencedTable,
            objectKind: 'table',
          }),
      },
      {
        kind: 'item',
        id: 'view-fk-struct',
        label: t.objEditStructure,
        icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
        onSelect: () =>
          deps.openObjectTab({
            connectionId: c.id,
            database: db,
            schema: sch,
            name: table,
            objectKind: 'table',
            activeSection: 'structure',
          }),
      },
      {
        kind: 'item',
        id: 'cp-fk-name',
        label: t.ctxCopyName,
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => deps.copyText(fk.constraintName),
      },
    ];
  }

  if (ctx.nodeType === 'adminGroup') {
    const { connection: c, database: db, groupKey } = ctx;
    const isOpen = Boolean(deps.expanded[groupKey]);
    return [
      {
        kind: 'item',
        id: 'toggle-admin',
        label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
        icon: <Wrench className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />,
        onSelect: () => deps.toggleNode(groupKey),
      },
      { kind: 'separator' },
      ...getAdministerItemsForDialect(c.dialect).map((kind) => ({
        kind: 'item' as const,
        id: `adm-${kind}`,
        label: getDiagnosticNodeLabel(c.dialect, kind, t),
        icon: renderDiagnosticNodeIcon(kind),
        onSelect: () => deps.openDiagnosticView(c, db, kind),
      })),
    ];
  }

  if (ctx.nodeType === 'sysGroup') {
    const { connection: c, database: db, groupKey } = ctx;
    const isOpen = Boolean(deps.expanded[groupKey]);
    return [
      {
        kind: 'item',
        id: 'toggle-sys',
        label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
        icon: <Info className="h-3.5 w-3.5" style={{ color: '#fb923c' }} />,
        onSelect: () => deps.toggleNode(groupKey),
      },
      { kind: 'separator' },
      ...getSystemInfoItemsForDialect(c.dialect).map((kind) => ({
        kind: 'item' as const,
        id: `sys-${kind}`,
        label: getDiagnosticNodeLabel(c.dialect, kind, t),
        icon: renderDiagnosticNodeIcon(kind),
        onSelect: () => deps.openDiagnosticView(c, db, kind),
      })),
    ];
  }

  if (ctx.nodeType === 'linkedServersGroup') {
    const { connection: c, database: db, groupKey } = ctx;
    const isOpen = Boolean(deps.expanded[groupKey]);
    return [
      {
        kind: 'item',
        id: 'add-linked-server-modal',
        label: t.ctxAddLinkedServerModal,
        icon: <Plus className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
        bold: true,
        onSelect: () => ctx.onOpenCreateModal?.(),
      },
      {
        kind: 'item',
        id: 'toggle-linked-group',
        label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
        icon: <Network className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
        onSelect: () => deps.toggleNode(groupKey),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'inspect-all-linked',
        label: t.ctxInspectLinkedServer,
        icon: <Info className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
        onSelect: () =>
          deps.openNewTab({
            title: 'linked_servers.sql',
            connectionId: c.id,
            database: db || null,
            sql: buildInspectLinkedServerPropertiesSql(c.dialect),
          }),
      },
      {
        kind: 'item',
        id: 'new-linked-server-sql',
        label: t.ctxNewLinkedServerSql,
        icon: <FileCode2 className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />,
        compactHidden: true,
        onSelect: () =>
          deps.openNewTab({
            title: 'add_linked_server.sql',
            connectionId: c.id,
            database: db || null,
            sql: buildNewLinkedServerTemplateSql(c.dialect),
          }),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'refresh-linked-group',
        label: t.ctxRefreshNode,
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        shortcut: 'F5',
        onSelect: () => ctx.onRefresh?.(),
      },
    ];
  }

  if (ctx.nodeType === 'linkedServer') {
    const { connection: c, database: db, serverName, nodeKey } = ctx;
    const isOpen = Boolean(deps.expanded[nodeKey]);
    const srvQuoted = quoteIdent(c.dialect, serverName);
    const items: ExplorerMenuEntry[] = [
      {
        kind: 'item',
        id: 'toggle-linked-srv',
        label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
        icon: <Server className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
        bold: true,
        onSelect: () => deps.toggleNode(nodeKey),
      },
    ];
    if (c.dialect === 'mssql' && ctx.onTestServer) {
      items.push({
        kind: 'item',
        id: 'test-linked-server',
        label: t.ctxTestLinkedServer,
        icon: <Activity className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
        onSelect: () => ctx.onTestServer?.(),
      });
      items.push({
        kind: 'item',
        id: 'openquery-linked-srv',
        label: t.ctxQueryViaOpenQuery,
        icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
        onSelect: () =>
          deps.openNewTab({
            title: `${serverName}_openquery.sql`,
            connectionId: c.id,
            database: db || null,
            sql: `SELECT * FROM OPENQUERY(${srvQuoted}, 'SELECT 1 AS [Ping]');`,
          }),
      });
    }
    items.push(
      {
        kind: 'item',
        id: 'inspect-linked-srv',
        label: t.ctxInspectLinkedServer,
        icon: <Info className="h-3.5 w-3.5" />,
        onSelect: () =>
          deps.openNewTab({
            title: `${serverName}_info.sql`,
            connectionId: c.id,
            database: db || null,
            sql: buildInspectLinkedServerPropertiesSql(c.dialect, serverName),
          }),
      },
      {
        kind: 'item',
        id: 'copy-linked-srv-name',
        label: t.ctxCopyName,
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => deps.copyText(srvQuoted),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'refresh-linked-srv',
        label: t.ctxRefreshNode,
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        shortcut: 'F5',
        onSelect: () => ctx.onRefresh?.(),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'more-linked-srv',
        label: t.moreActions,
        icon: <AlertTriangle className="h-3.5 w-3.5" />,
        danger: true,
        children: [
          {
            kind: 'item',
            id: 'drop-linked-server',
            label: `${t.ctxDropLinkedServer} (${serverName})`,
            icon: <Trash2 className="h-3.5 w-3.5" />,
            danger: true,
            onSelect: () =>
              deps.setPendingPreview({
                connection: c,
                database: db || (c.dialect === 'mssql' ? 'master' : ''),
                statements: [buildDropLinkedServerStatement(c.dialect, serverName)],
                transactional: false,
                nonTransactionalWarning: true,
                onSuccess: () => ctx.onAfterDrop?.(),
              }),
          },
        ],
      }
    );
    return items;
  }

  if (ctx.nodeType === 'linkedCatalog') {
    const { connection: c, database: db, serverName, catalog, nodeKey } = ctx;
    const isOpen = Boolean(deps.expanded[nodeKey]);
    const prefix =
      catalog && catalog !== LINKED_DEFAULT_CATALOG_SENTINEL
        ? `${quoteIdent(c.dialect, serverName)}.${quoteIdent(c.dialect, catalog)}`
        : quoteIdent(c.dialect, serverName);
    return [
      {
        kind: 'item',
        id: 'toggle-linked-cat',
        label: isOpen ? t.ctxCollapseFolder : t.ctxExpandFolder,
        icon: <Database className="h-3.5 w-3.5" style={{ color: '#60a5fa' }} />,
        bold: true,
        onSelect: () => deps.toggleNode(nodeKey),
      },
      {
        kind: 'item',
        id: 'new-query-linked-cat',
        label: t.ctxNewQueryHere,
        icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
        onSelect: () =>
          deps.openNewTab({
            title: `${serverName}.${catalog}.sql`,
            connectionId: c.id,
            database: db || null,
            sql: `-- Linked catalog ${prefix}\nSELECT TOP (100) * FROM ${prefix}.[dbo].[table_name];\n`,
          }),
      },
      {
        kind: 'item',
        id: 'copy-linked-cat',
        label: t.ctxCopyName,
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => deps.copyText(prefix),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'refresh-linked-cat',
        label: t.ctxRefreshNode,
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        shortcut: 'F5',
        onSelect: () => ctx.onRefresh?.(),
      },
    ];
  }

  if (ctx.nodeType === 'linkedObject') {
    const {
      connection: c,
      database: db,
      serverName,
      catalog,
      schema,
      objectName,
      objectKind,
    } = ctx;
    const fourPart = buildLinkedObjectFourPartName(
      c.dialect,
      serverName,
      catalog,
      schema,
      objectName
    );
    const selectSql = buildLinkedObjectSelectSql(
      c.dialect,
      serverName,
      catalog,
      schema,
      objectName
    );
    const title = `${serverName}.${objectName}.sql`;

    const entries: ExplorerMenuEntry[] = [
      {
        kind: 'item',
        id: 'select-linked-top100',
        label: t.ctxSelectTop100Linked,
        icon: renderObjectKindIcon(objectKind),
        bold: true,
        onSelect: () => {
          if (ctx.onRunSql) {
            ctx.onRunSql(title, selectSql);
          } else {
            deps.openNewTab({
              title,
              connectionId: c.id,
              database: db || null,
              sql: selectSql,
            });
          }
        },
      },
    ];

    if (c.dialect === 'mssql') {
      entries.push({
        kind: 'item',
        id: 'select-linked-openquery',
        label: t.ctxQueryViaOpenQuery,
        icon: <FileCode2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
        onSelect: () =>
          deps.openNewTab({
            title: `${serverName}_${objectName}_openquery.sql`,
            connectionId: c.id,
            database: db || null,
            sql: buildLinkedObjectOpenQuerySql(serverName, catalog, schema, objectName),
          }),
      });
    }

    entries.push(
      { kind: 'separator' },
      {
        kind: 'item',
        id: 'copy-linked-4part',
        label: c.dialect === 'mssql' ? t.ctxCopyFourPartName : t.ctxCopyName,
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => deps.copyText(fourPart),
      }
    );
    return entries;
  }

  const { connection: c, database: db, diagKind } = ctx;
  const diagLabel = getDiagnosticNodeLabel(c.dialect, diagKind, t);
  const diagSql = buildDiagnosticQuery({
    dialect: c.dialect,
    kind: diagKind,
    database: db,
  });
  return [
    {
      kind: 'item',
      id: 'open-diag',
      label: diagLabel,
      icon: renderDiagnosticNodeIcon(diagKind),
      bold: true,
      onSelect: () => deps.openDiagnosticView(c, db, diagKind),
    },
    {
      kind: 'item',
      id: 'open-diag-sql',
      label: t.ctxOpenDiagInQueryTab,
      icon: <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />,
      onSelect: () =>
        deps.openNewTab({
          title: `${diagKind}.sql`,
          connectionId: c.id,
          database: db || null,
          sql: diagSql,
        }),
    },
    {
      kind: 'item',
      id: 'copy-diag-sql',
      label: t.ctxCopyDiagSql,
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => deps.copyText(diagSql),
    },
  ];
}
