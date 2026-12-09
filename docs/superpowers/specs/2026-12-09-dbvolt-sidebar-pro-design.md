# DBVolt Phase 3: Sidebar Audit Hardening & Pro Explorer Interactions — Design Spec

**Date:** 2026-12-09
**Branch:** `feat/phase1-core-studio`
**Status:** Ready for User Review

---

## 1. Intent & The Why

DBVolt's Object Explorer sidebar now renders deep DBeaver-style catalog hierarchies (`Connections -> Databases -> Schemas -> Tables/Views/Procedures/Functions/Triggers -> Columns/Indexes/Foreign Keys`, plus `Administer` and `System Info`) with multi-level DBX-style context menus.

A targeted `/ponytail-audit` and `/brainstorming` review identified two priorities:
1. **Fix all 8 correctness, data-integrity, scale, and maintainability findings** in the sidebar implementation (empty hydrated folders on restart, invalid PostgreSQL `DROP TRIGGER` DDL, silent 5,000-row truncation on sidebar table export, swallowed async errors without progress UI, unwired `F2` shortcut, N+1 serial IPC awaits during full-DB exports, oversized 4,128-line single-file component without menu-wiring unit tests, and non-persisted sidebar resize width).
2. **Deliver 3 high-frequency daily DBA/developer sidebar workflows** inspired by SSMS, DBeaver, and DBX:
   - **Editor Drag-and-Drop, Keyboard Tree Navigation, & Locate Active Tab**
   - **Global Catalog Search Across Unloaded Schemas & Columns** (powered by `DatabaseSchemaBundle` indexing)
   - **Connection Folder Grouping, Environment Safety Badges (`LOCAL` / `DEV` / `STAGING` / `PROD`), & Live Disconnect**

---

## 2. Goals, Non-Goals, & Anti-Goals

### Goals
- **All 8 Audit Fixes Verified by Automated Tests:**
  1. Re-hydrate persisted `expanded` tree nodes (`conn:`, `dbnode:`, `schnode:`, `objnode:`) asynchronously on startup so open folders never render falsely `(empty)`.
  2. Emit valid PostgreSQL `DROP TRIGGER "<trigger>" ON "<schema>"."<table>";` DDL (while keeping `DROP TRIGGER [schema].[trigger];` for MSSQL, ``DROP TRIGGER `schema`.`trigger`;`` for MySQL, and `DROP TRIGGER "<trigger>";` for SQLite).
  3. Replace the silent 5,000-row cutoff in sidebar `Export Data` with multi-page chunked fetching up to an explicit cap (`50,000` rows per file export) with live row-progress status and an explicit notice if the table exceeded `50,000` rows.
  4. Provide a compact non-blocking **Explorer Status / Toast Banner** at the bottom of the sidebar showing in-flight background work (`Exporting DDL 12/48...`, `Indexing catalog...`) and surfacing actionable errors with a dismiss button instead of swallowing promise rejections.
  5. Wire real keyboard focus, `selectedNodeKey`, and `F2` rename on table nodes (plus `↑` / `↓` / `←` / `→` / `Enter` / `Delete`).
  6. Replace 1-by-1 serial export loops with bounded-concurrency batching (`5` concurrent catalog requests with live `done/total` progress) for `Export Data Dictionary` and `Export Database DDL`, preserving full PK/FK/default/comment `ColumnMeta` fidelity.
  7. Split `ObjectExplorer.tsx` cleanly by job into dedicated modules (`explorer-menu-builder.tsx`, `explorer-export.ts`, `explorer-search.ts`, and focused tree UI) with unit tests covering `buildExplorerMenuEntries`, `explorer-search`, and `explorer-export`.
  8. Persist `sidebarWidth` in `localStorage` (`dbvolt:sidebar-width`, clamped `195..480`).
- **Feature 1 — Drag-and-Drop to SQL Editor, Keyboard Tree Navigation, & Locate Active Tab:**
  - Every Database, Schema, Table, View, Procedure, Function, and Column row in the sidebar (and in Global Search hits) is HTML5-draggable (`draggable={true}`) carrying its dialect-quoted SQL identifier (`text/plain` + `application/x-dbvolt-sql-ident`).
  - Dropping onto CodeMirror 6 in `SqlEditor.tsx` resolves exact drop character coordinates via `view.posAtCoords({ x: event.clientX, y: event.clientY })`, inserts the identifier cleanly, moves the cursor to the end of the inserted identifier, and focuses the editor. Dropping onto the empty workspace when no tab is open creates a new query tab bound to that connection & database.
  - Clicking any tree row sets `selectedNodeKey` with a clear active highlight. When the tree has focus:
    - `↑` / `↓` moves selection across visible rows; `→` expands or enters children; `←` collapses or jumps to parent.
    - `Enter` runs the node's primary action (opens Object Detail Tab, Diagnostic Tab, or toggles folder).
    - `F2` opens Rename Table prompt when a table is selected.
    - `Delete` opens `SqlPreviewModal` drop confirmation for droppable objects.
  - **Locate Active Tab (`Locate in Explorer` crosshair button in sidebar header):** Expands parent group, connection, `Databases`, database, schema, and category folder of the active tab (`query`, `object`, or `diagnostic`), loads missing metadata if needed, sets `selectedNodeKey`, and scrolls the row into view.
- **Feature 2 — Global Catalog Search Across Schemas, Objects, & Columns:**
  - Typing in the sidebar search box filters visible tree items immediately AND searches cached `schemaBundles` across active/open connections for matching **Tables, Views, Procedures, Functions, and Columns** (even inside unexpanded schemas/tables).
  - Enriches `PostgresDriver.getDatabaseSchemaBundle` and `MysqlDriver.getDatabaseSchemaBundle` to include `procedure` and `function` routines (matching MSSQL) and full `COLUMN_TYPE` / nullability so search & autocomplete cover all 4 object categories across every dialect.
  - When `filterText.trim().length >= 2`, renders a collapsible **"Catalog Matches"** panel at the top of the tree with clickable, right-clickable, and draggable object & column hits, plus a one-click **"Index unloaded databases (N)"** button when secondary databases haven't been indexed yet.
- **Feature 3 — Connection Groups, Environment Safety Badges, & Live Disconnect:**
  - Extend `ConnectionProfile` & `ConnectionInput` (`src/shared/types.ts`) and SQLite `connections` table (`src/main/store/config-store.ts`, via safe `PRAGMA table_info(connections)` column migration) with:
    - `groupName?: string` (folder name, e.g., `Production`, `Staging`, `Local`; empty/undefined renders ungrouped).
    - `environment?: 'local' | 'dev' | 'staging' | 'production'`.
  - Editable in `ConnectionModal.tsx` (`Advanced` / main form) AND via right-click on any Connection node (`Move to Group ▸` and `Environment Tag ▸`).
  - Connections with `groupName` render inside collapsible group folders; connections with `environment` display a compact pill (`LOCAL` emerald, `DEV` sky, `STG` amber, `PROD` rose) and `production` connections show a high-contrast rose warning banner inside `SqlPreviewModal` before any DDL/mutation runs.
  - **Live Disconnect (`connections:disconnect` IPC + offline state gate):** Closes active pools & rolls back pinned sessions via `SessionManager.invalidateConnection`, collapses & clears tree caches for that connection, and sets `disconnectedConnectionIds[id] = true` so `SqlEditor` does not silently auto-reconnect in the background until the user explicitly expands the connection or runs a query.

### Non-Goals
- Visual ER Diagram canvas, CSV/Excel file importer wizard, or cross-server Schema/Data Compare tools.
- Virtualized infinite-scroll DOM rendering for 50,000+ tables in a single schema.

### Anti-Goals
- **No dead menu items or fake keyboard badges.**
- **No unprompted multi-database catalog storms on production servers.**
- **No silent row truncation on exports.**

---

## 3. Constraints

- **Backward-Compatible SQLite Migration:** Existing `connections` rows in `config.sqlite` must upgrade via `PRAGMA table_info(connections)` + `ALTER TABLE` without losing DPAPI-encrypted passwords or open tab drafts.
- **Live HMR Preload Fallback:** Optional-chain `window.dbvolt.connections.disconnect?.(id)` so disconnecting in renderer still clears caches, marks offline, and closes known tab sessions via `query.closeTabSession` even if Electron's preload script hasn't restarted during `electron-vite dev`.
- **Bilingual UI Parity (`en` default, `id` switchable):** Full `translations.test.ts` parity with zero em-dashes (`\u2014`).

---

## 4. Approaches Considered

### Approach 1: In-Memory `DatabaseSchemaBundle` Catalog Index + Modular Explorer Split *(Selected)*
- **Design:** Enrich and reuse each driver's `getDatabaseSchemaBundle(database)` to power instant cross-schema/column search (including routines on PG/MySQL), use bounded-concurrency batching + live progress for full-ColumnMeta Data Dictionary & DDL exports, split `ObjectExplorer.tsx` into tested modules, persist `groupName` & `environment` in SQLite `ConfigStore`, and wire `connections:disconnect` with an explicit offline gate in `workspace-store.ts`.
- **Trade-offs:** Instant 0ms search across indexed databases with zero keystroke network traffic; secondary unloaded databases on multi-DB servers use an explicit one-click *"Index unloaded databases"* button rather than background polling.
- **Why selected:** Selected by user because it reuses DBVolt's existing catalog bundle architecture cleanly while keeping production database servers safe from unprompted query storms.

### Approach 2: Live Debounced `INFORMATION_SCHEMA` SQL Queries on Every Keystroke *(Rejected)*
- **Design:** Query every database over the network on every 300ms search keystroke instead of indexing `SchemaBundle` in memory.
- **Trade-offs:** Reflects external DDL changes without manual refresh, but introduces network lag on every keystroke and heavy cross-DB catalog load.

---

## 5. Technical Architecture & Builder Calls

### 5.1 Settled Engineering Calls (From Builder Review)
- **`[Builder Call 1]` `getDatabaseSchemaBundle` Routines + Full-Fidelity Batched Dictionary Export:**
  - Add `pg_proc` (`procedure` / `function`) to `PostgresDriver.getDatabaseSchemaBundle` and `INFORMATION_SCHEMA.ROUTINES` + `COLUMN_TYPE` to `MysqlDriver.getDatabaseSchemaBundle` so Global Catalog Search and SQL Autocomplete cover tables, views, procedures, functions, and columns uniformly across all 4 dialects without slowing down bundle queries with heavy FK/comment joins.
  - Keep `Export Data Dictionary` using `loadColumns` (which returns complete PK, FK, default, auto-increment, and comment `ColumnMeta` across all 4 drivers and works immediately over HMR), executed in bounded-concurrency batches of `5` tables (`Promise.all`) with live `done/total` progress in the sidebar status banner instead of 1-by-1 serial awaits.
- **`[Builder Call 2]` Safe Disconnect Confirmation & `SqlEditor` Offline Gate:**
  - Before disconnecting a connection, check if any open tab for that `connectionId` has `hasOpenTransaction === true` or (`tabType === 'object' && isDirty`). If so, prompt for confirmation warning that open transactions will be rolled back.
  - Keep open tabs open (never destroy user SQL or inspector context on disconnect), clear `hasOpenTransaction` on rolled-back tabs, collapse the connection in the sidebar, clear its explorer caches, and set `disconnectedConnectionIds[connectionId] = true` in `workspace-store.ts`.
  - Gate `SqlEditor.tsx`'s auto-introspection `useEffect` on `!disconnectedConnectionIds[activeConn.id]` so an open query tab does not silently reconnect a disconnected server; expanding the connection in the sidebar or pressing `Run (F5)` clears `disconnectedConnectionIds[id]` and reconnects intentionally.

### 5.2 Module Decomposition
1. `src/main/store/config-store.ts` & `src/shared/types.ts` & `src/main/ipc.ts` & `src/preload/index.ts`:
   - Add `ConnectionEnvironment = 'local' | 'dev' | 'staging' | 'production'`, `groupName?: string`, `environment?: ConnectionEnvironment`, SQLite `ALTER TABLE` migration, and `CONNECTIONS_DISCONNECT` IPC handler.
2. `src/main/db/postgres-driver.ts` & `src/main/db/mysql-driver.ts`:
   - Include routines (`procedure` & `function`) and formatted column types in `getDatabaseSchemaBundle`.
3. `src/renderer/src/utils/explorer-actions.ts`:
   - Fix PostgreSQL `DROP TRIGGER "<name>" ON "<schema>"."<table>";` (`tableName` parameter) and add `formatDragSqlIdentifier(...)`.
4. `src/renderer/src/utils/explorer-search.ts` *(new + unit tests)*:
   - `searchCatalogBundles(...)` and `listUnindexedDatabases(...)`.
5. `src/renderer/src/utils/explorer-export.ts` *(new + unit tests)*:
   - `exportFullObjectDataChunked(...)` (5,000-row pages up to 50,000 rows with progress & explicit cap notice) and bounded-concurrency `runBatchedWithProgress(...)` for Data Dictionary & Database DDL exports.
6. `src/renderer/src/components/explorer-menu-builder.tsx` *(new + unit tests)*:
   - Pure `buildExplorerMenuEntries(target, deps)` covering all 15 node types (`connectionGroup` + 14 existing tree node types), including `Disconnect`, `Move to Group ▸`, and `Environment Tag ▸`.
7. `src/renderer/src/components/ObjectExplorer.tsx`, `SqlEditor.tsx`, `SqlPreviewModal.tsx`, `ConnectionModal.tsx`, `App.tsx`:
   - Deep startup tree re-hydration, Connection Group folders & Environment pills, Global Catalog Search hits panel, Locate Active Tab button, HTML5 drag-and-drop into CodeMirror `posAtCoords` (and empty workspace drop), keyboard tree navigation (`↑/↓/←/→/Enter/F2/Delete`), bottom Explorer Status/Error banner, production warning banner in `SqlPreviewModal`, and persisted `sidebarWidth` in `App.tsx`.

---

## 6. Left to the Builder

- Exact Tailwind spacing, icon choices (`LocateFixed` for Locate Active Tab, `Unplug` for Disconnect, `Folder` for Connection Groups), and status toast auto-dismiss timer (`4s` for info/success, manual dismiss for errors and truncation warnings).
