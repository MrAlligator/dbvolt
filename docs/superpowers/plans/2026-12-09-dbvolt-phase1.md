# DBVolt Phase 1 (Core Studio) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build DBVolt Phase 1—a secure, pure-desktop Windows SQL Studio (`.exe`) unifying DBX speed, SSMS batch/multi-result workflows, and DBeaver relational data inspection for SQL Server, PostgreSQL, MySQL, and SQLite.

**Architecture:** An `electron-vite` TypeScript application split strictly across a sandboxed React renderer (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, zero open network server ports) and an Electron Main/Worker backend connected solely via typed IPC (`window.dbvolt`). The backend separates pinned per-tab query sessions (preserving `#temp` tables, `USE <db>`, and manual transactions across `F5` runs) from a shared metadata pool powering the Object Explorer, schema autocomplete, and Foreign Key quick peeks, backed by `%APPDATA%/DBVolt/config.sqlite` and Windows DPAPI (`electron.safeStorage`).

**Tech Stack:** Electron 35+, `electron-vite`, TypeScript 5 (strict), React 19, Tailwind CSS 4, Zustand, CodeMirror 6 (`@codemirror/lang-sql`), `@tanstack/react-table` + `@tanstack/react-virtual`, `mssql` (`tedious` + `msnodesqlv8`), `pg`, `mysql2`, `better-sqlite3` (`worker_threads`), Vitest, `electron-builder`.

**Spec:** `D:/dbvolt/docs/superpowers/specs/2026-12-09-dbvolt-phase1-design.md`

## Global Constraints

- Target OS: Windows 10/11 (64-bit), packaged via `electron-builder` (`.exe`), developed on Node.js v24 LTS and TypeScript 5 (`strict: true`).
- Repository root: `D:/dbvolt`, licensed under the MIT License, containing zero personal credentials or hardcoded machine secrets.
- Zero Local Port Security: Never start an HTTP, HTTPS, or WebSocket server on `localhost`; all UI-to-DB communication flows over Electron IPC with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- Credential Storage: Encrypt all database passwords via Windows DPAPI (`electron.safeStorage`) before persisting to `%APPDATA%/DBVolt/config.sqlite`; never write plaintext passwords to disk.
- Dialect-Smart Batch Execution: Never split SQL naively with `.split(';')`. SQL Server splits only on standalone `GO [count]` lines with `SET ARITHABORT ON`; PostgreSQL/MySQL/SQLite preserve `$tag$...$tag$` dollar-quoted bodies and `BEGIN...END` procedural blocks.
- Row Safety Cap: Default row limit in query toolbar is `5000` rows per result set, configurable per run to `1000`, `5000`, `50000`, or `null` (No Limit).

## Review Focus

1. **`GO` token inside strings, comments, or identifiers (`'READY GO'`, `-- GO`, `/* GO */`, `SELECT [GO] FROM dbo.GO_Log`):** Must never split a T-SQL batch; only a standalone `GO` (or `GO <positive_int>`) on its own logical line splits batches (pinned in Task 1 `tests/sql/batch-lexer.test.ts`).
2. **Duplicate column names in `JOIN` result sets (`SELECT u.id, o.id FROM users u JOIN orders o ...`):** Rows must be stored positionally as `CellValue[][]` aligned with `ColumnMeta[]` rather than plain key-value objects so neither `id` column overwrites the other (pinned in Task 3 `tests/db/sqlite-driver.test.ts` and Task 4 `tests/db/dialect-adapters.test.ts`).
3. **64-bit `BIGINT` values above `Number.MAX_SAFE_INTEGER` (`9007199254740993`) and binary `BLOB`/`VARBINARY` payloads:** Must serialize losslessly as exact decimal strings and `[0x... (N bytes)]` previews without floating-point rounding or IPC clone errors (pinned in Task 3 `tests/db/sqlite-driver.test.ts` and Task 4 `tests/db/dialect-adapters.test.ts`).
4. **Closing or re-pointing a tab with an uncommitted transaction (`BEGIN TRAN` without `COMMIT`):** UI must prompt for confirmation unless forced, and `SessionManager.closeTabSession` must roll back and tear down the pinned session so server locks never leak (pinned in Task 5 `tests/db/session-manager.test.ts` and Task 7 `tests/renderer/workspace-store.test.ts`).
5. **Executing a mid-editor text selection (e.g., starting at line 42) that triggers a SQL error on its 3rd line:** Error diagnostics must report editor line `44` (`selectionStartLine + batchOffset + driverLine - 1`) rather than line `3` (pinned in Task 1 `tests/sql/batch-lexer.test.ts` and Task 7 `tests/renderer/workspace-store.test.ts`).

---

## File Structure

- `package.json`, `tsconfig.json`, `tsconfig.node.json`, `tsconfig.web.json`, `electron.vite.config.ts`, `vitest.config.ts`, `electron-builder.yml`, `LICENSE`, `README.md`, `.gitignore` — Build, test, packaging, and open-source repo metadata.
- `src/shared/types.ts` — All shared domain types (`DbDialect`, `ConnectionProfile`, `BatchResultSet`, `QueryExecutionRequest`, `QueryExecutionResult`, `ColumnMeta`, `ForeignKeyRef`, `OpenTabDraft`, `DbVoltApi`).
- `src/shared/ipc-channels.ts` — String constants for all Electron IPC channels.
- `src/main/sql/batch-lexer.ts` — Dialect-aware SQL batch splitter (`GO [N]`, `$tag$...$tag$`, `BEGIN...END`, line offset mapping).
- `src/main/sql/ddl-scripter.ts` — Dialect-aware SQL generator for *Select Top 1000* and *Script as CREATE / INSERT / SELECT*.
- `src/main/security/credential-vault.ts` — `CredentialVault` abstraction and Electron `safeStorage` DPAPI implementation.
- `src/main/store/config-store.ts` — `better-sqlite3` store for encrypted connection profiles and auto-saved open query tab drafts.
- `src/main/db/driver.ts` — `DatabaseDriver`, `TabSession`, and cell serialization helpers (`serializeCellValue`).
- `src/main/db/sqlite-worker.ts` & `src/main/db/sqlite-driver.ts` — Non-blocking `worker_threads` SQLite engine and `DatabaseDriver` implementation.
- `src/main/db/mssql-driver.ts` — SQL Server driver (`tedious` SQL/NTLM Auth with `enableArithAbort: true`, `PRINT` info listener, multi-recordset normalization, cancellation + `msnodesqlv8` ODBC Integrated Windows Auth).
- `src/main/db/postgres-driver.ts` — PostgreSQL driver (`pg.Pool` + pinned `PoolClient`, multi-result support, `notice` capture, `pg_cancel_backend`).
- `src/main/db/mysql-driver.ts` — MySQL/MariaDB driver (`mysql2/promise` with `multipleStatements: true`, `supportBigNumbers: true`, `bigNumberStrings: true`, `KILL QUERY` cancellation).
- `src/main/db/session-manager.ts` — Coordinates shared metadata pools vs. pinned per-tab sessions, query execution across lexer batches, cancellation, and transaction cleanup.
- `src/main/ipc.ts` & `src/main/index.ts` — Electron main window lifecycle, close guards, native file dialogs, and IPC handler bindings.
- `src/preload/index.ts` — Sandboxed `contextBridge` exposing `window.dbvolt`.
- `src/renderer/index.html`, `src/renderer/src/main.tsx`, `src/renderer/src/styles.css` — Renderer entry and theme tokens.
- `src/renderer/src/store/workspace-store.ts` — Zustand state orchestration for connections, explorer tree, tabs, selection line calculation, query runs, and inspector/FK state.
- `src/renderer/src/components/ConnectionModal.tsx` — Connection CRUD & Test Connection UI (including SQL Server Windows Auth and SQLite file picker).
- `src/renderer/src/components/ObjectExplorer.tsx` — Sidebar tree browser + search filter + context menu (*Select Top 1000*, *Script as CREATE/INSERT/SELECT*).
- `src/renderer/src/components/QueryTabs.tsx` & `src/renderer/src/components/SqlEditor.tsx` — Multi-tab strip (with dirty & open-transaction badges) and CodeMirror 6 SQL editor with schema autocomplete and execution toolbar.
- `src/renderer/src/components/StackedResultsPane.tsx` — Vertically stacked virtualized grids (`@tanstack/react-table` + `@tanstack/react-virtual`), CSV/JSON export, and SSMS-style Messages view.
- `src/renderer/src/components/RecordInspector.tsx` & `src/renderer/src/components/ForeignKeyPopover.tsx` — Vertical row inspector with JSON pretty-printer and Foreign Key `↗` quick-peek popover.
- `src/renderer/src/App.tsx` — Resizable 3-pane workspace shell and global keyboard shortcut bindings.

---

### Task 1: Project Foundation, Shared Contracts, & Dialect-Smart SQL Batch Lexer

**Files:**
- Create: `D:/dbvolt/package.json`
- Create: `D:/dbvolt/.gitignore`
- Create: `D:/dbvolt/LICENSE`
- Create: `D:/dbvolt/README.md`
- Create: `D:/dbvolt/tsconfig.json`
- Create: `D:/dbvolt/tsconfig.node.json`
- Create: `D:/dbvolt/tsconfig.web.json`
- Create: `D:/dbvolt/electron.vite.config.ts`
- Create: `D:/dbvolt/vitest.config.ts`
- Create: `D:/dbvolt/electron-builder.yml`
- Create: `D:/dbvolt/src/shared/types.ts`
- Create: `D:/dbvolt/src/shared/ipc-channels.ts`
- Create: `D:/dbvolt/src/main/sql/batch-lexer.ts`
- Create: `D:/dbvolt/src/main/sql/ddl-scripter.ts`
- Test: `D:/dbvolt/tests/sql/batch-lexer.test.ts`
- Test: `D:/dbvolt/tests/sql/ddl-scripter.test.ts`

**Interfaces:**
- Consumes: none (root task).
- Produces:
  - `src/shared/types.ts`: `DbDialect`, `MssqlAuthType`, `RowLimitOption`, `ConnectionProfile`, `ConnectionInput`, `ColumnMeta`, `ForeignKeyRef`, `CellValue`, `BatchResultSet`, `QueryMessage`, `QueryExecutionRequest`, `QueryExecutionResult`, `SchemaObjectSummary`, `OpenTabDraft`, `ScriptKind`, `DbVoltApi`.
  - `src/shared/ipc-channels.ts`: `IPC_CHANNELS` constant object.
  - `src/main/sql/batch-lexer.ts`:
    - `export interface SqlBatch { text: string; startLine: number; repeatCount: number }`
    - `export function splitSqlBatches(sql: string, dialect: DbDialect, baseStartLine?: number): SqlBatch[]`
    - `export function mapErrorLine(driverLine: number | undefined, batchStartLine: number): number | undefined`
  - `src/main/sql/ddl-scripter.ts`:
    - `export function buildTableScript(dialect: DbDialect, schema: string, table: string, columns: ColumnMeta[], kind: ScriptKind): string`

- [ ] **Step 1: Initialize Git repo, scaffolding configs, shared types, and install dependencies**

Create `package.json` (with `electron`, `electron-vite`, `electron-builder`, `react`, `react-dom`, `zustand`, `tailwindcss`, `@tailwindcss/vite`, `lucide-react`, `@codemirror/state`, `@codemirror/view`, `@codemirror/lang-sql`, `@codemirror/autocomplete`, `@tanstack/react-table`, `@tanstack/react-virtual`, `mssql`, `msnodesqlv8`, `pg`, `mysql2`, `better-sqlite3`, `@electron/rebuild`, `typescript`, `vitest`), MIT `LICENSE`, `README.md`, `.gitignore`, `tsconfig*.json`, `electron.vite.config.ts`, `vitest.config.ts`, `electron-builder.yml` (`appId: com.dbvolt.app`, Windows NSIS target), `src/shared/types.ts`, and `src/shared/ipc-channels.ts`. Run `git init` and `npm install` (followed by `npx electron-rebuild -f -w better-sqlite3` if needed for Electron, keeping Node test compatibility).

- [ ] **Step 2: Write failing tests for the SQL Batch Lexer and DDL Scripter**

Create `tests/sql/batch-lexer.test.ts` and `tests/sql/ddl-scripter.test.ts` asserting:
```typescript
it('keeps T-SQL TRY...CATCH and CREATE PROCEDURE intact across semicolons and splits only on standalone GO / GO N', () => {
  const sql = [
    "CREATE OR ALTER PROC dbo.Test AS",
    "BEGIN",
    "  BEGIN TRY",
    "    SELECT 'READY GO' AS msg, [GO] FROM dbo.GO_Log; -- GO in comment",
    "    /* multi-line",
    "       GO",
    "    */",
    "  END TRY",
    "  BEGIN CATCH",
    "    THROW;",
    "  END CATCH",
    "END",
    "GO",
    "EXEC dbo.Test;",
    "GO 3",
  ].join('\n');

  const batches = splitSqlBatches(sql, 'mssql', 10);
  expect(batches).toHaveLength(2);
  expect(batches[0]).toMatchObject({ startLine: 10, repeatCount: 1 });
  expect(batches[0].text).toContain('END CATCH');
  expect(batches[1]).toMatchObject({ text: 'EXEC dbo.Test;', startLine: 23, repeatCount: 3 });
});

it('preserves PostgreSQL dollar-quoted function bodies and maps mid-selection error lines', () => {
  const pgSql = `CREATE FUNCTION add_one(x int) RETURNS int AS $body$\nBEGIN\n  RETURN x + 1;\nEND;\n$body$ LANGUAGE plpgsql;\nSELECT add_one(41);`;
  const batches = splitSqlBatches(pgSql, 'postgres', 42);
  expect(batches).toHaveLength(2);
  expect(mapErrorLine(3, 42)).toBe(44);
});

it('generates dialect-specific SELECT TOP 1000 vs LIMIT 1000 scripts', () => {
  const cols: ColumnMeta[] = [{ name: 'id', dataType: 'int', isPrimaryKey: true }, { name: 'name', dataType: 'nvarchar(100)' }];
  expect(buildTableScript('mssql', 'dbo', 'Users', cols, 'SELECT_TOP_1000')).toContain('SELECT TOP 1000 [id], [name] FROM [dbo].[Users];');
  expect(buildTableScript('postgres', 'public', 'users', cols, 'SELECT_TOP_1000')).toContain('SELECT "id", "name" FROM "public"."users" LIMIT 1000;');
  expect(buildTableScript('mysql', 'app', 'users', cols, 'SELECT_TOP_1000')).toContain('SELECT `id`, `name` FROM `app`.`users` LIMIT 1000;');
});
```

- [ ] **Step 3: Run Vitest to verify the new tests fail**

Run: `npx vitest run tests/sql/batch-lexer.test.ts tests/sql/ddl-scripter.test.ts`
Expected: FAIL (missing `batch-lexer.ts` and `ddl-scripter.ts`).

- [ ] **Step 4: Implement `batch-lexer.ts` and `ddl-scripter.ts`**

Implement a character-by-character state-machine lexer in `src/main/sql/batch-lexer.ts` handling `'...'` (with escaped `''`), `"..."`, `[...]`, `` `...` ``, `--...\n`, `/*...*/`, Postgres `$tag$...$tag$`, `BEGIN...END` nesting depth for procedural routines in MySQL/SQLite, and standalone `^\s*GO(?:\s+(\d+))?\s*(?:--.*)?$` lines for `mssql`. Implement dialect identifier quoting and `SELECT_TOP_1000` / `CREATE` / `INSERT` / `SELECT` templates in `src/main/sql/ddl-scripter.ts`.

- [ ] **Step 5: Run Vitest to verify tests pass**

Run: `npx vitest run tests/sql/batch-lexer.test.ts tests/sql/ddl-scripter.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add .
git commit -m "feat: scaffold DBVolt project, shared IPC contracts, and dialect SQL batch lexer"
```

---

### Task 2: Encrypted Config & Workspace Draft Store (`config.sqlite` + DPAPI Vault)

**Files:**
- Create: `D:/dbvolt/src/main/security/credential-vault.ts`
- Create: `D:/dbvolt/src/main/store/config-store.ts`
- Test: `D:/dbvolt/tests/store/config-store.test.ts`

**Interfaces:**
- Consumes: `ConnectionProfile`, `ConnectionInput`, `OpenTabDraft` from `src/shared/types.ts`.
- Produces:
  - `src/main/security/credential-vault.ts`:
    - `export interface CredentialVault { encrypt(plain: string): string; decrypt(cipherBase64: string): string }`
    - `export function createElectronCredentialVault(): CredentialVault` (uses `safeStorage.isEncryptionAvailable()` and `safeStorage.encryptString`/`decryptString`, throwing an explicit security error if OS encryption is unavailable).
  - `src/main/store/config-store.ts`:
    - `export class ConfigStore` (`listConnections`, `saveConnection`, `deleteConnection`, `getDecryptedPassword`, `getConnectionWithSecret`, `listTabDrafts`, `saveTabDrafts`, `close`).

- [ ] **Step 1: Write failing tests for encrypted password storage and tab draft persistence**

Create `tests/store/config-store.test.ts` using a temp SQLite path and a deterministic test `CredentialVault` (verifying raw SQLite table bytes never contain the plaintext password `"SuperSecret!123"`, `keepExistingPassword: true` preserves the stored secret on profile edit, and `saveTabDrafts`/`listTabDrafts` round-trip ordered tabs).

- [ ] **Step 2: Run Vitest to verify failure**

Run: `npx vitest run tests/store/config-store.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `credential-vault.ts` and `config-store.ts`**

Create SQLite schema (`connections` table with `encrypted_password TEXT`, `tab_drafts` table ordered by `order_index`) using `better-sqlite3` with WAL mode enabled.

- [ ] **Step 4: Run Vitest to verify pass**

Run: `npx vitest run tests/store/config-store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/security/credential-vault.ts src/main/store/config-store.ts tests/store/config-store.test.ts
git commit -m "feat: add DPAPI credential vault and SQLite config/draft store"
```

---

### Task 3: Database Driver Contract & SQLite Worker Driver

**Files:**
- Create: `D:/dbvolt/src/main/db/driver.ts`
- Create: `D:/dbvolt/src/main/db/sqlite-worker.ts`
- Create: `D:/dbvolt/src/main/db/sqlite-driver.ts`
- Test: `D:/dbvolt/tests/db/sqlite-driver.test.ts`

**Interfaces:**
- Consumes: `src/shared/types.ts`, `splitSqlBatches` from `src/main/sql/batch-lexer.ts`.
- Produces:
  - `src/main/db/driver.ts`:
    - `export interface TabSession { executeBatch(sql: string, options: { rowLimit: RowLimitOption; startLine: number }): Promise<{ resultSets: BatchResultSet[]; messages: QueryMessage[]; affectedRows: number; hasOpenTransaction: boolean; activeDatabase?: string }>; cancelCurrent(): Promise<void>; hasOpenTransaction(): boolean; rollbackAndClose(): Promise<void> }`
    - `export interface DatabaseDriver { readonly dialect: DbDialect; testConnection(): Promise<{ ok: true; serverVersion: string }>; listDatabases(): Promise<string[]>; listSchemas(database: string): Promise<string[]>; listObjects(database: string, schema: string): Promise<SchemaObjectSummary[]>; listColumns(database: string, schema: string, table: string): Promise<ColumnMeta[]>; getObjectDefinition(database: string, schema: string, name: string, kind: SchemaObjectSummary['kind']): Promise<string>; peekRowByColumn(database: string, schema: string, table: string, column: string, value: CellValue): Promise<BatchResultSet>; createTabSession(database?: string): Promise<TabSession>; closePool(): Promise<void> }`
    - `export function serializeCellValue(raw: unknown): CellValue` (formats `Buffer`/`Uint8Array` as `"[0x<first16hex>... (<N> bytes)]"`, `bigint` as exact decimal string, `Date` as ISO string).
  - `src/main/db/sqlite-driver.ts`: `export class SqliteDriver implements DatabaseDriver`.

- [ ] **Step 1: Write failing integration tests for `SqliteDriver`**

Create `tests/db/sqlite-driver.test.ts` against a real temporary `.sqlite` file seeded with `customers` and `orders` (with `FOREIGN KEY(customer_id) REFERENCES customers(id)`), testing:
1. Metadata listing (`listObjects`, `listColumns` with `isPrimaryKey` and `foreignKey` populated from `PRAGMA table_info` + `PRAGMA foreign_key_list`, `getObjectDefinition` from `sqlite_master`).
2. Duplicate column names in `SELECT c.id, o.id FROM customers c JOIN orders o ON o.customer_id = c.id` returning 2 distinct columns and positional `CellValue[][]` rows.
3. 64-bit `BIGINT` (`9007199254740993n` via `defaultSafeIntegers(true)`) and `BLOB` (`X'CAFEBABE'`) serialization via `serializeCellValue`.
4. `rowLimit: 1000` truncating a 1,500-row result set with `truncated: true`.
5. Pinned session `BEGIN TRANSACTION` reporting `hasOpenTransaction() === true` (`!db.inTransaction === false`) across separate `executeBatch` calls until `ROLLBACK` or `rollbackAndClose()`.
6. `peekRowByColumn('main', 'main', 'customers', 'id', 1)` returning the referenced parent customer row.

- [ ] **Step 2: Run Vitest to verify failure**

Run: `npx vitest run tests/db/sqlite-driver.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `driver.ts`, `sqlite-worker.ts`, and `sqlite-driver.ts`**

Use `better-sqlite3` with `.raw(true)` and `.defaultSafeIntegers(true)` inside `sqlite-worker.ts` (`worker_threads`) so duplicate column names, 64-bit integers, and UI responsiveness are guaranteed.

- [ ] **Step 4: Run Vitest to verify pass**

Run: `npx vitest run tests/db/sqlite-driver.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/db/driver.ts src/main/db/sqlite-worker.ts src/main/db/sqlite-driver.ts tests/db/sqlite-driver.test.ts
git commit -m "feat: add DatabaseDriver contract and worker-backed SQLite driver"
```

---

### Task 4: SQL Server, PostgreSQL, & MySQL Driver Adapters

**Files:**
- Create: `D:/dbvolt/src/main/db/mssql-driver.ts`
- Create: `D:/dbvolt/src/main/db/postgres-driver.ts`
- Create: `D:/dbvolt/src/main/db/mysql-driver.ts`
- Test: `D:/dbvolt/tests/db/dialect-adapters.test.ts`

**Interfaces:**
- Consumes: `DatabaseDriver`, `TabSession`, `serializeCellValue` from `src/main/db/driver.ts`; `ConnectionProfile` from `src/shared/types.ts`.
- Produces:
  - `src/main/db/mssql-driver.ts`: `export class MssqlDriver implements DatabaseDriver`
  - `src/main/db/postgres-driver.ts`: `export class PostgresDriver implements DatabaseDriver`
  - `src/main/db/mysql-driver.ts`: `export class MysqlDriver implements DatabaseDriver`

- [ ] **Step 1: Write failing adapter unit tests covering dialect specifics**

Create `tests/db/dialect-adapters.test.ts` testing driver normalization & edge cases (using injected mock driver clients so tests run offline without external servers):
1. `MssqlDriver`: verifies `options.enableArithAbort === true`, captures `info` events (`PRINT 'hello'`) into `QueryMessage[]`, preserves duplicate columns via array/column metadata mode, probes `@@TRANCOUNT` & `DB_NAME()` for `hasOpenTransaction`/`activeDatabase`, cancels active `Request`, and for `authType === 'windows'` builds an `msnodesqlv8` ODBC connection string (`Driver={ODBC Driver 18 for SQL Server};Server=...;Database=...;Trusted_Connection=Yes;TrustServerCertificate=Yes;`) while throwing an actionable Indonesian/English error if no SQL Server ODBC driver is found.
2. `PostgresDriver`: sets `rowMode: 'array'` so duplicate `JOIN` columns are never lost, captures `notice` events (`RAISE NOTICE`), checks transaction status, and cancels via `SELECT pg_cancel_backend($1)` using the pinned client's backend PID.
3. `MysqlDriver`: configures `multipleStatements: true`, `rowsAsArray: true`, `supportBigNumbers: true`, `bigNumberStrings: true` (preserving `9007199254740993`), normalizes multi-statement array results into stacked `BatchResultSet[]`, and cancels via `KILL QUERY <threadId>` on a control connection.

- [ ] **Step 2: Run Vitest to verify failure**

Run: `npx vitest run tests/db/dialect-adapters.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `mssql-driver.ts`, `postgres-driver.ts`, and `mysql-driver.ts`**

Implement full metadata catalog queries (`sys.tables`/`sys.views`/`sys.procedures`/`sys.foreign_key_columns`/`OBJECT_DEFINITION` for SQL Server; `pg_catalog`/`pg_constraint`/`pg_get_functiondef`/`pg_get_viewdef` for Postgres; `INFORMATION_SCHEMA` + `SHOW CREATE` for MySQL), array-row result normalization with `rowLimit` slicing, and `peekRowByColumn` parameterized queries.

- [ ] **Step 4: Run Vitest to verify pass**

Run: `npx vitest run tests/db/dialect-adapters.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/db/mssql-driver.ts src/main/db/postgres-driver.ts src/main/db/mysql-driver.ts tests/db/dialect-adapters.test.ts
git commit -m "feat: add SQL Server, PostgreSQL, and MySQL database drivers"
```

---

### Task 5: Split Session Manager (Pinned Tab Sessions + Shared Metadata Pool)

**Files:**
- Create: `D:/dbvolt/src/main/db/session-manager.ts`
- Test: `D:/dbvolt/tests/db/session-manager.test.ts`

**Interfaces:**
- Consumes: `ConfigStore` from `src/main/store/config-store.ts`; `DatabaseDriver`, `TabSession` from `src/main/db/driver.ts`; `splitSqlBatches`, `mapErrorLine` from `src/main/sql/batch-lexer.ts`.
- Produces:
  - `src/main/db/session-manager.ts`: `export class SessionManager` (`testConnectionInput`, `getMetadataDriver`, `executeTabQuery`, `cancelTabQuery`, `getTabTransactionState`, `getOpenTransactionTabIds`, `closeTabSession`, `invalidateConnection`, `disposeAll`).

- [ ] **Step 1: Write failing tests for pinned tab sessions, `GO N` batch loops, metadata isolation, and transaction rollback on close**

Create `tests/db/session-manager.test.ts` (using a real SQLite connection + mock driver spy) verifying:
1. Two `executeTabQuery` runs on the same `tabId` share the same pinned `TabSession` (so a `CREATE TEMP TABLE t1(x int)` in run 1 is queryable in run 2), while `getMetadataDriver` uses the separate metadata driver instance.
2. `GO 3` executes that batch 3 times sequentially and aggregates all `BatchResultSet[]` with sequential `index` (`0, 1, 2`) and `QueryMessage[]`.
3. Closing a tab that left `BEGIN TRANSACTION` open calls `rollbackAndClose()` on its pinned session and clears `getTabTransactionState(tabId)`.
4. Switching a tab's `connectionId` automatically tears down and rolls back the old pinned session before opening the new one.

- [ ] **Step 2: Run Vitest to verify failure**

Run: `npx vitest run tests/db/session-manager.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `session-manager.ts`**

Wire `SessionManager` to instantiate `MssqlDriver`, `PostgresDriver`, `MysqlDriver`, or `SqliteDriver` by `profile.dialect`, keep a cached metadata driver per `connectionId`, and maintain a `Map<string, { connectionId: string; session: TabSession }>` for open tabs.

- [ ] **Step 4: Run Vitest to verify pass**

Run: `npx vitest run tests/db/session-manager.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/db/session-manager.ts tests/db/session-manager.test.ts
git commit -m "feat: add split SessionManager for pinned tab sessions and metadata pools"
```

---

### Task 6: Sandboxed Electron Shell, Typed Preload Bridge, & Main IPC Handlers

**Files:**
- Create: `D:/dbvolt/src/main/ipc.ts`
- Create: `D:/dbvolt/src/main/index.ts`
- Create: `D:/dbvolt/src/preload/index.ts`
- Test: `D:/dbvolt/tests/main/ipc.test.ts`

**Interfaces:**
- Consumes: `IPC_CHANNELS` (`src/shared/ipc-channels.ts`), `DbVoltApi` (`src/shared/types.ts`), `ConfigStore` (`src/main/store/config-store.ts`), `SessionManager` (`src/main/db/session-manager.ts`), `buildTableScript` (`src/main/sql/ddl-scripter.ts`).
- Produces:
  - `src/main/ipc.ts`: `export function registerIpcHandlers(ipcMain: Electron.IpcMain, deps: { store: ConfigStore; sessions: SessionManager; pickSqliteFile: () => Promise<string | null>; openSqlFile: () => Promise<{ filePath: string; content: string } | null>; saveSqlFile: (args: { filePath?: string | null; content: string }) => Promise<string | null> }): void`
  - `src/preload/index.ts`: exposes `window.dbvolt` implementing `DbVoltApi`.
  - `src/main/index.ts`: initializes `%APPDATA%/DBVolt/config.sqlite`, creates `BrowserWindow` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`), intercepts window `close` if `sessions.getOpenTransactionTabIds().length > 0` to confirm rollback with `dialog.showMessageBox`, and calls `sessions.disposeAll()` on quit.

- [ ] **Step 1: Write failing unit tests for IPC handler routing and table scripting orchestration**

Create `tests/main/ipc.test.ts` using a lightweight `ipcMain.handle` harness verifying connection CRUD never leaks `encrypted_password` over IPC, `explorer:scriptObject` returns `buildTableScript` for tables and `getObjectDefinition` for views/procedures/functions, and `files:openSql`/`files:saveSql` delegate cleanly.

- [ ] **Step 2: Run Vitest to verify failure**

Run: `npx vitest run tests/main/ipc.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `ipc.ts`, `preload/index.ts`, and `main/index.ts`**

Ensure `BrowserWindow` blocks arbitrary external navigation (`will-navigate` / `setWindowOpenHandler`) and opens zero network listeners.

- [ ] **Step 4: Run Vitest to verify pass**

Run: `npx vitest run tests/main/ipc.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/ipc.ts src/main/index.ts src/preload/index.ts tests/main/ipc.test.ts
git commit -m "feat: wire sandboxed Electron shell, preload bridge, and IPC handlers"
```

---

### Task 7: Workspace State & Core Desktop UI (Connections, Object Explorer, & CodeMirror 6 SQL Editor)

**Files:**
- Create: `D:/dbvolt/src/renderer/index.html`
- Create: `D:/dbvolt/src/renderer/src/main.tsx`
- Create: `D:/dbvolt/src/renderer/src/styles.css`
- Create: `D:/dbvolt/src/renderer/src/store/workspace-store.ts`
- Create: `D:/dbvolt/src/renderer/src/components/ConnectionModal.tsx`
- Create: `D:/dbvolt/src/renderer/src/components/ObjectExplorer.tsx`
- Create: `D:/dbvolt/src/renderer/src/components/QueryTabs.tsx`
- Create: `D:/dbvolt/src/renderer/src/components/SqlEditor.tsx`
- Test: `D:/dbvolt/tests/renderer/workspace-store.test.ts`

**Interfaces:**
- Consumes: `window.dbvolt` (`DbVoltApi` from `src/shared/types.ts`).
- Produces:
  - `src/renderer/src/store/workspace-store.ts`: `useWorkspaceStore` Zustand store managing `connections`, `explorerTree`, `tabs`, `activeTabId`, `tabResults`, `selectedRowInspect`, `fkPeek`, `theme` (`'dark' | 'light'`), and actions (`bootstrap`, `runActiveQuery`, `cancelActiveQuery`, `openNewTab`, `closeTab`, `openSqlFromDisk`, `saveActiveSqlToDisk`, `runSelectTop1000`, `scriptExplorerObject`).
  - Components: `ConnectionModal`, `ObjectExplorer`, `QueryTabs`, `SqlEditor`.

- [ ] **Step 1: Write failing tests for `workspace-store.ts` execution & tab lifecycle logic**

Create `tests/renderer/workspace-store.test.ts` (mocking `window.dbvolt`) asserting:
1. When a user highlights text starting at line `42`, `runActiveQuery` sends only the selected text with `selectionStartLine: 42`; when nothing is selected, it sends the full tab buffer with `selectionStartLine: 1`.
2. Default `rowLimit` on new tabs is `5000`.
3. Closing a tab where `hasOpenTransaction === true` returns `{ requiresConfirmation: true }` until confirmed (`force: true`), at which point it calls `window.dbvolt.query.closeTabSession(tabId)` and persists updated `OpenTabDraft[]`.

- [ ] **Step 2: Run Vitest to verify failure**

Run: `npx vitest run tests/renderer/workspace-store.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `workspace-store.ts` and the 4 core studio components**

Build `ConnectionModal.tsx` (dialect presets for `1433`/`5432`/`3306`/SQLite file, SQL Server Windows Auth toggle, *Test Connection* badge), `ObjectExplorer.tsx` (expandable connection → database → schema → Tables/Views/Procedures/Functions tree with search filter and right-click menu for *Select Top 1000 Rows* & *Script as CREATE / INSERT / SELECT*), `QueryTabs.tsx` (dirty dot, uncommitted transaction warning pill, `+` new tab), and `SqlEditor.tsx` (CodeMirror 6 `@codemirror/lang-sql` configured dynamically with `MSSQL`/`PostgreSQL`/`MySQL`/`SQLite` dialect + live `schema` completion map from loaded explorer columns, plus Run/Cancel/Database/Row-Limit `1,000 | 5,000 | 50,000 | No Limit` toolbar).

- [ ] **Step 4: Run Vitest to verify pass**

Run: `npx vitest run tests/renderer/workspace-store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer tests/renderer/workspace-store.test.ts
git commit -m "feat: implement workspace store, connection modal, object explorer, and CodeMirror SQL editor"
```

---

### Task 8: Stacked Virtual Result Grids, Record Inspector, Foreign Key Quick Jump, & Windows Packaging Verification

**Files:**
- Create: `D:/dbvolt/src/renderer/src/components/StackedResultsPane.tsx`
- Create: `D:/dbvolt/src/renderer/src/components/RecordInspector.tsx`
- Create: `D:/dbvolt/src/renderer/src/components/ForeignKeyPopover.tsx`
- Create: `D:/dbvolt/src/renderer/src/App.tsx`
- Create: `D:/dbvolt/src/shared/export-formatters.ts`
- Test: `D:/dbvolt/tests/renderer/export-formatters.test.ts`

**Interfaces:**
- Consumes: `useWorkspaceStore` (`src/renderer/src/store/workspace-store.ts`), `BatchResultSet`, `ColumnMeta`, `CellValue` (`src/shared/types.ts`).
- Produces:
  - `src/shared/export-formatters.ts`: `export function formatResultSetCsv(result: BatchResultSet): string` and `export function formatResultSetJson(result: BatchResultSet): string` (preserving duplicate column names by suffixing `_2`, `_3` in JSON keys while keeping exact headers in CSV).
  - Complete `App.tsx` assembling `ObjectExplorer`, `QueryTabs`, `SqlEditor`, `StackedResultsPane`, `RecordInspector`, `ForeignKeyPopover`, and `ConnectionModal`.

- [ ] **Step 1: Write failing tests for CSV/JSON export formatting with duplicate columns and special characters**

Create `tests/renderer/export-formatters.test.ts` testing RFC-4180 CSV escaping (commas, quotes, newlines, `NULL` as empty, `BIGINT` strings preserved) and JSON export with duplicate column disambiguation (`id`, `id_2`).

- [ ] **Step 2: Run Vitest to verify failure**

Run: `npx vitest run tests/renderer/export-formatters.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `export-formatters.ts`, `StackedResultsPane.tsx`, `RecordInspector.tsx`, `ForeignKeyPopover.tsx`, and `App.tsx`**

- `StackedResultsPane.tsx`: Renders all `BatchResultSet[]` stacked vertically top-to-bottom in one scrollable area; each grid uses `@tanstack/react-table` + `@tanstack/react-virtual` (fixed row height virtualization so 50,000 rows scroll at 60 fps), collapsible header with row count / truncation notice / elapsed ms / Copy & Save CSV/JSON buttons, inline `↗` button on cells whose `ColumnMeta.foreignKey` is defined, plus the **Messages** sub-tab displaying `QueryMessage[]` with clickable line numbers that jump the CodeMirror cursor to `msg.line`.
- `RecordInspector.tsx`: Collapsible right-hand panel displaying every column of the active row vertically (`Column | Type | Value`), `NULL` badge, one-click value copy, and automatic indented JSON formatting when a string parses as a JSON object/array.
- `ForeignKeyPopover.tsx`: Invokes `window.dbvolt.explorer.peekForeignKeyRow(...)` to display the referenced parent row immediately with an *"Open in New Tab"* button that opens a dedicated `SELECT` query tab for that foreign key filter.
- `App.tsx`: Resizable 3-pane desktop layout + dark/light theme toggle + global shortcuts (`F5`, `Ctrl+Enter`, `Ctrl+T`, `Ctrl+N`, `Ctrl+W`, `Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S`).

- [ ] **Step 4: Run full test suite, TypeScript typecheck, and Electron production build**

Run:
1. `npx vitest run`
2. `npx tsc --noEmit`
3. `npm run build` (`electron-vite build`)
Expected: All tests PASS, zero TypeScript errors, clean `out/main`, `out/preload`, and `out/renderer` bundles ready for Windows desktop execution (`npm run dev` / `npm run package:win`).

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat: complete stacked virtual result grids, record inspector, FK quick jump, and DBVolt Phase 1 shell"
```
