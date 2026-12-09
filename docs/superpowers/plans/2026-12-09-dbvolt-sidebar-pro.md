# DBVolt Phase 3: Sidebar Audit Hardening & Pro Explorer Interactions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix all 8 sidebar `/ponytail-audit` findings (startup deep tree hydration, PostgreSQL `DROP TRIGGER` syntax, chunked 50k-row export without silent cutoff, bottom status/error banner, real `F2`/keyboard tree shortcuts, bounded-concurrency exports, decomposing the 4,128-line `ObjectExplorer.tsx` with unit tests, and persisted sidebar width) while adding 3 daily pro workflows: HTML5 Drag-and-Drop to `SqlEditor` + keyboard navigation + Locate Active Tab, Global Catalog Search across schemas/objects/columns, and Connection Folder Groups + `LOCAL/DEV/STG/PROD` environment badges + Live Disconnect.

**Architecture:** We extend SQLite `ConfigStore` via backward-compatible `PRAGMA table_info` migration for `groupName` and `environment`, expose `connections:disconnect` backed by `SessionManager.invalidateConnection`, and enrich `PostgresDriver` and `MysqlDriver` `getDatabaseSchemaBundle` with routines (`procedure`/`function`). On the renderer side, we decompose `ObjectExplorer.tsx` into pure, unit-tested modules (`explorer-search.ts`, `explorer-export.ts`, `explorer-tree-model.ts`, and `explorer-menu-builder.tsx`) wired to a lean tree UI, CodeMirror 6 `posAtCoords` drop handling, and an explicit offline gate in `workspace-store.ts`.

**Tech Stack:** Electron, TypeScript, React 19, Zustand vanilla store, CodeMirror 6 (`@codemirror/view`), Node `node:sqlite`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-dbvolt-sidebar-pro-design.md`

## Global Constraints

- Existing `connections` rows in `config.sqlite` must upgrade via `PRAGMA table_info(connections)` + `ALTER TABLE` without losing DPAPI-encrypted passwords or open tab drafts.
- Optional-chain `window.dbvolt.connections.disconnect?.(id)` so disconnecting in renderer works cleanly under Vite HMR even if Electron's preload script has not restarted.
- Bilingual UI parity (`en` default, `id` switchable): every key in `translations.ts` must exist in both locales with zero em-dash (`\u2014`) characters (`tests/renderer/translations.test.ts`).
- Pure JS / Node built-ins only (no `node-gyp` native addons); Windows PowerShell 5.1 shell command compatibility.
- No unprompted multi-database catalog storms on production servers and no silent row truncation on exports.

## Review Focus

1. **Legacy `config.sqlite` upgrade & partial connection updates:** Opening a `config.sqlite` created before `group_name`/`environment` existed must auto-add both columns cleanly, and partial updates (such as `setConnectionDefaultDatabase` or `updateConnectionMeta`) must preserve existing `groupName`, `environment`, and encrypted password (`Task 1`, `Task 3`).
2. **PostgreSQL `DROP TRIGGER` missing or special-character table name:** Generating `DROP TRIGGER` on `postgres` must emit `DROP TRIGGER "<trg>" ON "<schema>"."<table>";` and throw an explicit error if `tableName` is omitted (`Task 2`).
3. **Chunked export on empty tables vs. >50,000-row tables:** Exporting a 0-row table must complete in 1 page without infinite paging, while a table exceeding `maxRows` must stop at the cap, set `capped: true`, and prepend/report an explicit truncation warning (`Task 2`).
4. **Live Disconnect under HMR without Electron restart & background `SqlEditor` auto-reconnect:** Disconnecting when `api.connections.disconnect` is undefined must still close tab sessions, clear all 5 explorer caches for that `connectionId`, mark `disconnectedConnectionIds[id] = true`, and prevent `SqlEditor` from silently re-fetching `loadDatabases` until the user explicitly reconnects or runs a query (`Task 3`, `Task 4`).
5. **Startup hydration & keyboard navigation on collapsed/disconnected/empty trees:** Startup hydration must skip connections marked disconnected/collapsed and walk `dbnode:` -> `schnode:` -> `objnode:` in order, while `↑/↓/←/→/Enter/F2/Delete` on an empty or single-node tree must never throw out-of-bounds errors (`Task 5`).

---

### Task 1: Connection Groups, Environment Metadata, Disconnect IPC, & Driver Routine Bundles

**Files:**
- Modify: `src/shared/types.ts`
- Modify: `src/shared/ipc-channels.ts`
- Modify: `src/main/store/config-store.ts`
- Modify: `src/main/ipc.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/db/postgres-driver.ts`
- Modify: `src/main/db/mysql-driver.ts`
- Test: `tests/store/config-store.test.ts`
- Test: `tests/main/ipc.test.ts`
- Test: `tests/db/dialect-adapters.test.ts`

**Interfaces:**
- Produces:
  - `export type ConnectionEnvironment = 'local' | 'dev' | 'staging' | 'production';` in `src/shared/types.ts`
  - `ConnectionProfile.groupName?: string` and `ConnectionProfile.environment?: ConnectionEnvironment`
  - `IPC_CHANNELS.CONNECTIONS_DISCONNECT = 'connections:disconnect'`
  - `DbVoltApi['connections']['disconnect']?: (id: string) => Promise<void>`
  - `PostgresDriver.getDatabaseSchemaBundle` and `MysqlDriver.getDatabaseSchemaBundle` returning `procedure` and `function` objects alongside `table` and `view`

- [ ] **Step 1: Write failing tests for legacy SQLite migration, `connections:disconnect` IPC, and PG/MySQL routine bundles**

Add to `tests/store/config-store.test.ts`:
```ts
it('migrates legacy connections table without group_name/environment columns and persists both fields', () => {
  const { DatabaseSync } = require('node:sqlite');
  const legacyDb = new DatabaseSync(dbPath);
  legacyDb.exec(`
    CREATE TABLE connections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      dialect TEXT NOT NULL,
      host TEXT,
      port INTEGER,
      database_name TEXT NOT NULL,
      username TEXT,
      domain TEXT,
      auth_type TEXT,
      ssl INTEGER NOT NULL DEFAULT 0,
      sqlite_path TEXT,
      read_only INTEGER NOT NULL DEFAULT 0,
      encrypted_password TEXT,
      color TEXT,
      updated_at TEXT NOT NULL
    );
    INSERT INTO connections (id, name, dialect, host, port, database_name, ssl, read_only, updated_at)
    VALUES ('legacy-1', 'Legacy DB', 'postgres', '127.0.0.1', 5432, 'app', 0, 0, '2026-12-09T00:00:00.000Z');
  `);
  legacyDb.close();

  const store = new ConfigStore(dbPath, createXorTestVault());
  const migrated = store.listConnections();
  expect(migrated).toHaveLength(1);
  expect(migrated[0].groupName).toBeUndefined();

  const updated = store.saveConnection({
    id: 'legacy-1',
    name: 'Legacy DB',
    dialect: 'postgres',
    host: '127.0.0.1',
    port: 5432,
    database: 'app',
    groupName: 'Production',
    environment: 'production',
    keepExistingPassword: true,
  });
  expect(updated.groupName).toBe('Production');
  expect(updated.environment).toBe('production');
  expect(store.listConnections()[0].groupName).toBe('Production');
  expect(store.listConnections()[0].environment).toBe('production');
  store.close();
});
```

Add a test in `tests/main/ipc.test.ts` verifying `IPC_CHANNELS.CONNECTIONS_DISCONNECT` invokes `sessions.invalidateConnection(connectionId)`.

Add tests in `tests/db/dialect-adapters.test.ts` verifying `PostgresDriver.getDatabaseSchemaBundle` includes `pg_proc` (`procedure` and `function`) and `MysqlDriver.getDatabaseSchemaBundle` includes `INFORMATION_SCHEMA.ROUTINES` (`PROCEDURE` and `FUNCTION`) plus `COLUMN_TYPE`.

- [ ] **Step 2: Run tests to verify RED failure**

Run: `D:\dbvolt\node_modules\.bin\vitest.cmd run --root D:\dbvolt tests/store/config-store.test.ts tests/main/ipc.test.ts tests/db/dialect-adapters.test.ts`
Expected: FAIL (`groupName` undefined, missing `CONNECTIONS_DISCONNECT`, missing routines in PG/MySQL bundles).

- [ ] **Step 3: Implement schema migration, IPC disconnect handler, preload binding, and PG/MySQL routine bundle queries**

1. In `src/shared/types.ts`: define `ConnectionEnvironment`, add `groupName?: string` and `environment?: ConnectionEnvironment` to `ConnectionProfile`, and add `disconnect?: (id: string) => Promise<void>` to `DbVoltApi['connections']`.
2. In `src/shared/ipc-channels.ts`, `src/main/ipc.ts`, and `src/preload/index.ts`: add `CONNECTIONS_DISCONNECT: 'connections:disconnect'` calling `await deps.sessions.invalidateConnection(id)`.
3. In `src/main/store/config-store.ts`: inspect `PRAGMA table_info(connections)` in `initSchema()` and run `ALTER TABLE connections ADD COLUMN group_name TEXT;` / `ALTER TABLE connections ADD COLUMN environment TEXT;` when missing; persist trimmed non-empty `groupName` and validated `environment` in `saveConnection` and `mapConnectionRow`.
4. In `src/main/db/postgres-driver.ts` (`getDatabaseSchemaBundle`): include `NOT a.attnotnull AS is_nullable` on table/view attributes and query `pg_catalog.pg_proc p INNER JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND p.prokind IN ('p', 'f')` to append `procedure` (`prokind === 'p'`) and `function` (`prokind === 'f'`) entries with `columns: []`.
5. In `src/main/db/mysql-driver.ts` (`getDatabaseSchemaBundle`): select `c.COLUMN_TYPE AS data_type, c.IS_NULLABLE AS is_nullable, c.COLUMN_KEY AS col_key` from `INFORMATION_SCHEMA.COLUMNS` and query `SELECT ROUTINE_NAME AS obj_name, ROUTINE_TYPE AS routine_type FROM INFORMATION_SCHEMA.ROUTINES WHERE ROUTINE_SCHEMA = ? AND ROUTINE_TYPE IN ('PROCEDURE', 'FUNCTION') ORDER BY ROUTINE_NAME ASC` to append `procedure` and `function` entries.

- [ ] **Step 4: Run tests to verify GREEN**

Run: `D:\dbvolt\node_modules\.bin\vitest.cmd run --root D:\dbvolt tests/store/config-store.test.ts tests/main/ipc.test.ts tests/db/dialect-adapters.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 1**

Run: `git -C D:\dbvolt add src/shared/types.ts src/shared/ipc-channels.ts src/main/store/config-store.ts src/main/ipc.ts src/preload/index.ts src/main/db/postgres-driver.ts src/main/db/mysql-driver.ts tests/store/config-store.test.ts tests/main/ipc.test.ts tests/db/dialect-adapters.test.ts; git -C D:\dbvolt commit -m "feat(core): add connection groups, environments, disconnect IPC, and routine schema bundles"`

---

### Task 2: Pure Explorer Actions (`DROP TRIGGER` + Drag Identifiers), Global Catalog Search, & Chunked/Batched Exporters

**Files:**
- Modify: `src/renderer/src/utils/explorer-actions.ts`
- Create: `src/renderer/src/utils/explorer-search.ts`
- Create: `src/renderer/src/utils/explorer-export.ts`
- Modify: `tests/renderer/explorer-actions.test.ts`
- Create: `tests/renderer/explorer-search.test.ts`
- Create: `tests/renderer/explorer-export.test.ts`

**Interfaces:**
- Produces:
  - In `explorer-actions.ts`:
    - `buildDdlActionStatement(dialect: DbDialect, action: DdlActionKind, args: { database?: string; schema?: string; tableName?: string; name: string }): string`
    - `export type DragSqlKind = 'database' | 'schema' | 'object' | 'column';`
    - `formatDragSqlIdentifier(args: { dialect: DbDialect; kind: DragSqlKind; database?: string; schema?: string; objectName?: string; columnName?: string }): string`
  - In `explorer-search.ts`:
    - `export interface CatalogSearchHit { key: string; connectionId: string; connectionName: string; dialect: DbDialect; database: string; schema: string; objectName: string; objectKind: SchemaObjectSummary['kind']; columnName?: string; columnType?: string; dragSql: string; }`
    - `searchCatalogBundles(args: { query: string; connections: ConnectionProfile[]; schemaBundles: Record<string, DatabaseSchemaBundle>; limit?: number }): CatalogSearchHit[]`
    - `listUnindexedDatabases(args: { connections: ConnectionProfile[]; databasesByConn: Record<string, string[]>; schemaBundles: Record<string, DatabaseSchemaBundle>; disconnectedIds?: Record<string, boolean> }): Array<{ connectionId: string; database: string }>`
  - In `explorer-export.ts`:
    - `exportFullObjectDataChunked(args: { dialect: DbDialect; schema: string; table: string; format: 'csv' | 'json' | 'sql'; pageSize?: number; maxRows?: number; fetchPage: (page: number, pageSize: number) => Promise<{ columns: ColumnMeta[]; rows: CellValue[][]; elapsedMs: number }>; onProgress?: (loadedRows: number) => void }): Promise<{ filename: string; mime: string; content: string; rowCount: number; capped: boolean }>`
    - `runBatchedWithProgress<T, R>(items: T[], concurrency: number, worker: (item: T, index: number) => Promise<R>, onProgress?: (done: number, total: number) => void): Promise<R[]>`

- [ ] **Step 1: Write failing unit tests across `explorer-actions.test.ts`, `explorer-search.test.ts`, and `explorer-export.test.ts`**

1. In `tests/renderer/explorer-actions.test.ts`: assert `buildDdlActionStatement('postgres', 'DROP_TRIGGER', { schema: 'public', tableName: 'orders', name: 'trg_audit' })` equals `'DROP TRIGGER "trg_audit" ON "public"."orders";'`, throws when `tableName` is missing on `postgres`, emits `'DROP TRIGGER [dbo].[trg_audit];'` on `mssql`, and assert `formatDragSqlIdentifier` formats `[dbo].[orders]`, `"public"."orders"`, and `[orders].[total_amount]` / `[total_amount]`.
2. In `tests/renderer/explorer-search.test.ts`: assert `< 2` character queries return `[]`; exact/prefix object matches rank above column matches; column hits populate `columnName`, `columnType`, and `dragSql`; and `listUnindexedDatabases` excludes already-bundled DBs and `disconnectedIds`.
3. In `tests/renderer/explorer-export.test.ts`: assert `exportFullObjectDataChunked` loops across multiple pages (e.g. `pageSize: 2`, 5 rows total -> 3 page fetches, `capped: false`, `rowCount: 5`), handles 0-row tables in 1 fetch, and stops at `maxRows: 4` with `capped: true` (prepending `-- NOTE: Export capped at 4 rows` for SQL format); assert `runBatchedWithProgress` preserves input order while respecting `concurrency: 2` and reporting `onProgress(1..N, N)`.

- [ ] **Step 2: Run unit tests to verify RED failure**

Run: `D:\dbvolt\node_modules\.bin\vitest.cmd run --root D:\dbvolt tests/renderer/explorer-actions.test.ts tests/renderer/explorer-search.test.ts tests/renderer/explorer-export.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `explorer-actions.ts` updates, `explorer-search.ts`, and `explorer-export.ts`**

Implement the exact pure functions matching the signatures above using `qualifyObject`, `quoteIdent`, `formatResultSetCsv`, `formatResultSetJson`, and `formatRowsAsSqlInserts`.

- [ ] **Step 4: Run unit tests to verify GREEN**

Run: `D:\dbvolt\node_modules\.bin\vitest.cmd run --root D:\dbvolt tests/renderer/explorer-actions.test.ts tests/renderer/explorer-search.test.ts tests/renderer/explorer-export.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 2**

Run: `git -C D:\dbvolt add src/renderer/src/utils/explorer-actions.ts src/renderer/src/utils/explorer-search.ts src/renderer/src/utils/explorer-export.ts tests/renderer/explorer-actions.test.ts tests/renderer/explorer-search.test.ts tests/renderer/explorer-export.test.ts; git -C D:\dbvolt commit -m "feat(explorer): add PG drop trigger fix, drag identifiers, global catalog search, and chunked exporters"`

---

### Task 3: Store Offline Disconnect & Group/Env Actions, Bilingual Translations, & Pure Menu Builder

**Files:**
- Modify: `src/renderer/src/store/workspace-store.ts`
- Modify: `src/renderer/src/i18n/translations.ts`
- Create: `src/renderer/src/components/explorer-menu-builder.tsx`
- Modify: `tests/renderer/workspace-store.test.ts`
- Modify: `tests/renderer/translations.test.ts`
- Create: `tests/renderer/explorer-menu-builder.test.ts`

**Interfaces:**
- Consumes: `ConnectionEnvironment`, `CodeModelTarget`, `TableCrudMode`, `ExplorerMenuEntry`
- Produces:
  - In `workspace-store.ts`:
    - `disconnectedConnectionIds: Record<string, boolean>`
    - `disconnectConnection: (id: string) => Promise<void>` (calls `api.connections.disconnect?.(id)`, closes open tab sessions for `id` via `api.query.closeTabSession` when `disconnect` is absent, clears `databasesByConn[id]` and `${id}::` entries in `schemasByDb`, `objectsBySchema`, `columnsByTable`, and `schemaBundles`, clears `hasOpenTransaction` on tabs for `id`, and sets `disconnectedConnectionIds[id] = true`)
    - `updateConnectionMeta: (id: string, patch: { database?: string; groupName?: string; environment?: ConnectionEnvironment | null }) => Promise<void>` (preserves existing password & fields while updating `database`, `groupName`, and/or `environment`)
    - Calling `loadDatabases(id)` or `runActiveQuery()` on a tab bound to `id` automatically clears `disconnectedConnectionIds[id]`
  - In `explorer-menu-builder.tsx`:
    - `export type ExplorerContextTarget = ...` (all 15 node types: `connectionGroup` + 14 tree node types)
    - `export function buildExplorerMenuEntries(ctx: ExplorerContextTarget, deps: ExplorerMenuBuilderDeps): ExplorerMenuEntry[]`

- [ ] **Step 1: Write failing tests in `workspace-store.test.ts` and `explorer-menu-builder.test.ts`**

1. In `tests/renderer/workspace-store.test.ts`: test `disconnectConnection` clears cached DBs/schemas/objects/bundles, sets `disconnectedConnectionIds[id] = true`, clears `hasOpenTransaction` on affected tabs, works when `api.connections.disconnect` is undefined, and clears `disconnectedConnectionIds[id]` when `loadDatabases(id)` is called again; test `updateConnectionMeta` updates `groupName` and `environment` while passing `keepExistingPassword: true`.
2. In `tests/renderer/explorer-menu-builder.test.ts`: test `buildExplorerMenuEntries` for `connection` (includes `disconnect`, `move-group` submenu, `env-tag` submenu), `database`, `object` (`table` vs `view`), `triggerItem` (passes `tableName` into `DROP_TRIGGER`), and `connectionGroup`.

- [ ] **Step 2: Run tests to verify RED failure**

Run: `D:\dbvolt\node_modules\.bin\vitest.cmd run --root D:\dbvolt tests/renderer/workspace-store.test.ts tests/renderer/translations.test.ts tests/renderer/explorer-menu-builder.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `workspace-store.ts` actions, bilingual keys in `translations.ts`, and `explorer-menu-builder.tsx`**

1. Add all new `en` and `id` strings (Group, Move to Group, New Group, Remove from Group, Environment Tag, Local/Dev/Staging/Production, Disconnect, Confirm Disconnect Open Transaction, Locate Active Tab, Catalog Matches, Index Unloaded Databases, Exporting Progress, Export Capped Warning, Production Warning Banner) to `src/renderer/src/i18n/translations.ts` with zero em-dashes.
2. Implement `disconnectedConnectionIds`, `disconnectConnection`, `updateConnectionMeta` (and delegate `setConnectionDefaultDatabase` through `updateConnectionMeta`) in `src/renderer/src/store/workspace-store.ts`.
3. Extract and enhance the full context-menu factory into `src/renderer/src/components/explorer-menu-builder.tsx`, fixing `triggerItem` to pass `tableName: tr.tableName` to `DROP_TRIGGER` and adding `Disconnect`, `Move to Group ▸`, and `Environment Tag ▸` on `connection` nodes.

- [ ] **Step 4: Run tests to verify GREEN**

Run: `D:\dbvolt\node_modules\.bin\vitest.cmd run --root D:\dbvolt tests/renderer/workspace-store.test.ts tests/renderer/translations.test.ts tests/renderer/explorer-menu-builder.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 3**

Run: `git -C D:\dbvolt add src/renderer/src/store/workspace-store.ts src/renderer/src/i18n/translations.ts src/renderer/src/components/explorer-menu-builder.tsx tests/renderer/workspace-store.test.ts tests/renderer/explorer-menu-builder.test.ts; git -C D:\dbvolt commit -m "feat(explorer): add disconnect store gate, group/env metadata updates, and unit-tested menu builder"`

---

### Task 4: ConnectionModal Group/Env Controls, SqlPreviewModal Production Warning, CodeMirror Drop, & Persisted Sidebar Width

**Files:**
- Modify: `src/renderer/src/components/ConnectionModal.tsx`
- Modify: `src/renderer/src/components/SqlPreviewModal.tsx`
- Modify: `src/renderer/src/components/SqlEditor.tsx`
- Modify: `src/renderer/src/App.tsx`

**Interfaces:**
- Consumes: `ConnectionEnvironment`, `disconnectedConnectionIds` from `workspace-store.ts`
- Produces:
  - Custom drag MIME constants exported from `src/renderer/src/utils/explorer-actions.ts`:
    - `export const DBVOLT_DRAG_SQL_MIME = 'application/x-dbvolt-sql-ident';`
    - `export const DBVOLT_DRAG_META_MIME = 'application/x-dbvolt-drag-meta';` (JSON `{ connectionId, database, sql, fullQuerySql? }`)
  - `SqlPreviewModalProps` optional `environment?: ConnectionEnvironment` and `connectionName?: string`

- [ ] **Step 1: Add `DBVOLT_DRAG_SQL_MIME` / `DBVOLT_DRAG_META_MIME` and update `ConnectionModal.tsx` + `SqlPreviewModal.tsx`**

1. In `ConnectionModal.tsx`: add `groupName` text input (with datalist of existing group names from `connections`) and `environment` selector (`None`, `Local`, `Dev`, `Staging`, `Production`) so creating/editing a connection saves both fields.
2. In `SqlPreviewModal.tsx`: accept `environment?: ConnectionEnvironment` and `connectionName?: string`; when `environment === 'production'`, render a rose safety banner above the SQL block warning that the target server is tagged `PRODUCTION`. Also forward `environment={connection?.environment}` and `connectionName={connection?.name}` from `ObjectDetailPane.tsx` if `connection` is available.

- [ ] **Step 2: Add offline gate & HTML5 `posAtCoords` drop handler in `SqlEditor.tsx`, plus empty-workspace drop & persisted `sidebarWidth` in `App.tsx`**

1. In `SqlEditor.tsx`:
   - Read `disconnectedConnectionIds = useWorkspaceStore((s) => s.disconnectedConnectionIds)` and skip the auto-`loadDatabases` / `loadSchemaBundle` `useEffect` hooks when `activeConn && disconnectedConnectionIds[activeConn.id]` is true.
   - Add `EditorView.domEventHandlers({ dragover, drop })` to CodeMirror extensions: when `event.dataTransfer?.types.includes(DBVOLT_DRAG_SQL_MIME)`, prevent default, resolve `pos = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head`, insert the identifier, place selection at `pos + text.length`, and `view.focus()`.
2. In `App.tsx`:
   - Initialize `sidebarWidth` from `localStorage.getItem('dbvolt:sidebar-width')` (clamped `195..480`, fallback `258`) and persist on resize `mouseup`.
   - Support `onDragOver` / `onDrop` on the empty-workspace placeholder (`!hasOpenTabs`) reading `DBVOLT_DRAG_META_MIME` so dropping a table/object onto an empty workspace opens a new query tab bound to `{ connectionId, database }` with the dropped SQL.

- [ ] **Step 3: Typecheck renderer & run full test suite**

Run: `D:\dbvolt\node_modules\.bin\tsc.cmd --noEmit -p D:\dbvolt\tsconfig.web.json; if ($LASTEXITCODE -eq 0) { D:\dbvolt\node_modules\.bin\vitest.cmd run --root D:\dbvolt }`
Expected: Exit code `0`, all tests PASS.

- [ ] **Step 4: Commit Task 4**

Run: `git -C D:\dbvolt add src/renderer/src/utils/explorer-actions.ts src/renderer/src/components/ConnectionModal.tsx src/renderer/src/components/SqlPreviewModal.tsx src/renderer/src/components/ObjectDetailPane.tsx src/renderer/src/components/SqlEditor.tsx src/renderer/src/App.tsx; git -C D:\dbvolt commit -m "feat(ui): add connection group/env form, prod DDL warning, CodeMirror drag-drop, and persisted sidebar width"`

---

### Task 5: Visible Tree Model, Deep Startup Hydration, & Lean Pro `ObjectExplorer.tsx`

**Files:**
- Create: `src/renderer/src/utils/explorer-tree-model.ts`
- Create: `tests/renderer/explorer-tree-model.test.ts`
- Modify: `src/renderer/src/components/ObjectExplorer.tsx`

**Interfaces:**
- Consumes: `buildExplorerMenuEntries`, `searchCatalogBundles`, `listUnindexedDatabases`, `exportFullObjectDataChunked`, `runBatchedWithProgress`, `formatDragSqlIdentifier`, `DBVOLT_DRAG_SQL_MIME`, `DBVOLT_DRAG_META_MIME`, `disconnectConnection`, `updateConnectionMeta`
- Produces:
  - In `explorer-tree-model.ts`:
    - `planHydrationTargets(args: { connections: ConnectionProfile[]; expanded: Record<string, boolean>; disconnectedIds: Record<string, boolean> }): { connectionIds: string[]; databases: Array<{ connId: string; database: string }>; schemas: Array<{ connId: string; database: string; schema: string; includeTriggers: boolean }>; tables: Array<{ connId: string; database: string; schema: string; table: string }> }`
    - `groupConnectionsByFolder(connections: ConnectionProfile[]): { groups: Array<{ name: string; connections: ConnectionProfile[] }>; ungrouped: ConnectionProfile[] }`
    - `computeKeyboardTreeAction(args: { key: string; nodes: Array<{ key: string; parentKey: string | null; expandable: boolean; expanded: boolean }>; selectedKey: string | null }): { type: 'select' | 'expand' | 'collapse' | 'activate' | 'rename' | 'delete' | 'none'; targetKey?: string }`
    - `computeLocateTabExpansion(args: { tab: { tabType?: 'query' | 'object' | 'diagnostic'; connectionId: string | null; database: string | null; objectTarget?: { schema: string; name: string; kind: SchemaObjectSummary['kind'] }; diagnosticKind?: DiagnosticKind }; connection: ConnectionProfile }): { keysToExpand: string[]; targetNodeKey: string }`

- [ ] **Step 1: Write failing unit tests in `tests/renderer/explorer-tree-model.test.ts`**

Test:
1. `planHydrationTargets` extracts expanded connections, databases, schemas (with `includeTriggers`), and tables while skipping connections in `disconnectedIds` or connections whose `conn:<id>` is not expanded.
2. `groupConnectionsByFolder` groups connections alphabetically by `groupName` while keeping ungrouped connections separate.
3. `computeKeyboardTreeAction` handles empty `nodes` (`type: 'none'`), `ArrowDown`/`ArrowUp` boundary clamping, `ArrowRight` (expand closed -> select first child when open), `ArrowLeft` (collapse open -> jump to `parentKey` when closed), `Enter` (`activate`), `F2` (`rename`), and `Delete` (`delete`).
4. `computeLocateTabExpansion` returns all ancestor expansion keys (`group:`, `conn:`, `dbsgroup:`, `dbnode:`, `schnode:`, `catnode:`) and exact `targetNodeKey` for `object`, `query`, and `diagnostic` tabs across schema-based (`mssql`/`postgres`) and schema-less (`mysql`/`sqlite`) dialects.

- [ ] **Step 2: Run unit tests to verify RED failure**

Run: `D:\dbvolt\node_modules\.bin\vitest.cmd run --root D:\dbvolt tests/renderer/explorer-tree-model.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/renderer/src/utils/explorer-tree-model.ts` and refactor `src/renderer/src/components/ObjectExplorer.tsx`**

1. Implement `explorer-tree-model.ts` with the 4 pure functions above.
2. Refactor `ObjectExplorer.tsx` cleanly (~1,100–1,350 lines instead of 4,128 lines) to wire:
   - **Startup deep re-hydration** via `planHydrationTargets` so expanded DBs, schemas, categories, triggers, and table columns/indexes reload automatically on startup.
   - **Connection Group collapsible folders** (`groupConnectionsByFolder`), **Environment safety badges** (`LOCAL`/`DEV`/`STG`/`PROD` + rose left border on `production`), and **Hover/Menu Disconnect** (with open-transaction / dirty-object confirmation before calling `disconnectConnection`).
   - **Locate Active Tab** crosshair button in the 36px Explorer sub-header using `computeLocateTabExpansion`, loading intermediate metadata if missing, setting `selectedNodeKey`, and scrolling `[data-tree-key="..."]` into view.
   - **Global Catalog Search Panel** above the tree when `filterText.trim().length >= 2` using `searchCatalogBundles` + one-click *"Index unloaded databases (N)"* button using `listUnindexedDatabases` and `runBatchedWithProgress`.
   - **HTML5 Drag-and-Drop** (`draggable` + `onDragStart` setting `DBVOLT_DRAG_SQL_MIME`, `DBVOLT_DRAG_META_MIME`, and `text/plain`) on Database, Schema, Object, Column, and Search Hit rows.
   - **Keyboard Tree Navigation** (`tabIndex={0}` on tree container + `onKeyDown` delegating to `computeKeyboardTreeAction` so `↑/↓/←/→/Enter/F2/Delete` all work live).
   - **Chunked & Batched Exports + Bottom Explorer Status/Error Banner** wrapping every async sidebar action (`try / catch / finally`) with progress text and dismissible error/truncation alerts, and passing `environment={pendingPreview?.connection.environment}` + `connectionName={pendingPreview?.connection.name}` into `SqlPreviewModal`.

- [ ] **Step 4: Run full verification suite (Vitest + Node/Web TypeScript + Production Electron Build)**

Run: `D:\dbvolt\node_modules\.bin\vitest.cmd run --root D:\dbvolt; if ($LASTEXITCODE -eq 0) { D:\dbvolt\node_modules\.bin\tsc.cmd --noEmit -p D:\dbvolt\tsconfig.node.json }; if ($LASTEXITCODE -eq 0) { D:\dbvolt\node_modules\.bin\tsc.cmd --noEmit -p D:\dbvolt\tsconfig.web.json }; if ($LASTEXITCODE -eq 0) { npm --prefix D:\dbvolt run build }`
Expected: All test suites PASS, zero TypeScript errors, clean `electron-vite build` output.

- [ ] **Step 5: Commit Task 5**

Run: `git -C D:\dbvolt add src/renderer/src/utils/explorer-tree-model.ts tests/renderer/explorer-tree-model.test.ts src/renderer/src/components/ObjectExplorer.tsx; git -C D:\dbvolt commit -m "feat(explorer): decompose ObjectExplorer and ship deep hydration, global search, drag-drop, keyboard nav, groups, and disconnect"`
