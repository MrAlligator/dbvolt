# DBVolt Phase 2: Object Detail Tabs, Data Editor, Structure Designer & Routine Editor — Design Specification

- **Date:** 2026-12-09
- **Status:** Draft (Pending User Approval)
- **Repository:** `D:\dbvolt` (branch `feat/phase1-core-studio`)
- **Target Platforms & Engines:** Windows Desktop Electron App — SQL Server (`mssql`), PostgreSQL (`postgres`), MySQL/MariaDB (`mysql`), SQLite (`sqlite`)

---

## 1. Intent & Why

Currently in DBVolt, double-clicking an object in `ObjectExplorer` simply generates a static `.sql` script (`SELECT TOP 1000 ...` or `CREATE ...`) inside a generic SQL query tab. Users coming from DBeaver, DBX, and SSMS expect double-clicking any database object (**Table**, **View**, **Procedure**, or **Function**) to open a dedicated **Object Detail Tab** where they can:

1. **Inspect & Edit Table Data** directly in an interactive grid (edit cells, set `NULL`, insert new rows, delete rows, filter/sort rows) without writing manual `INSERT`/`UPDATE`/`DELETE` statements.
2. **Inspect & Alter Table Structure** (view columns, data types, nullability, PK/FK badges, default values; add new columns, rename columns, modify column types/nullability/defaults, or drop columns).
3. **Inspect & Update Views, Procedures, and Functions** (browse data and columns on Views; edit the SQL definition of Views, Procedures, and Functions with full syntax highlighting + autocomplete, then apply the updated definition back to the database).
4. **Always Preview SQL Before Execution:** Every data mutation, table structure alteration, and view/routine definition save displays the exact generated SQL script in a confirmation preview modal before executing against the database.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Unified Workspace Tab Bar (`QueryTabs`):** Support two tab discriminators (`kind: 'query' | 'object'`) in the existing tab strip. Double-clicking an object in `ObjectExplorer` opens an `object` tab (or focuses the existing `object` tab if already open for the same `connectionId + database + schema + objectType + name`).
- **Context Menu Parity:** Keep `Script as SELECT / CREATE / INSERT` in `ObjectExplorer`'s right-click menu so users can still generate raw `.sql` query tabs whenever desired, and add `Open Object Details` at the top of the right-click menu.
- **Table Object Tab (`Data` | `Structure` | `DDL`):**
  - **Data sub-tab:** Paginated/limited table browser (`200` / `1000` / `5000` rows), optional `WHERE` filter bar, click-header column sorting (`ASC` / `DESC`), inline cell editing, `+ Add Row`, `Delete Row`, `Set NULL`, `Discard Changes`, and `Preview & Apply`. Integration with existing `RecordInspector` and `ForeignKeyPopover` preserved.
  - **Structure sub-tab:** Column table showing ordinal, name, full data type (with length/precision/scale), `Primary Key`, `Nullable`, `Default`, and `Auto Increment / Identity` indicators. Supports `+ Add Column`, inline modification of existing columns (rename, type, nullable, default), `Drop Column` toggle, `Discard Changes`, and `Preview & Apply`.
  - **DDL sub-tab:** Read-only syntax-highlighted `CREATE TABLE` script with one-click `Copy DDL` and `Open in SQL Tab` actions.
- **View Object Tab (`Data` | `Columns` | `Definition`):**
  - **Data sub-tab:** Read-only interactive data grid with `WHERE` filter, column sorting, row limit, `RecordInspector`, and `ForeignKeyPopover`.
  - **Columns sub-tab:** Read-only column metadata list (`name`, `dataType`, `nullable`).
  - **Definition sub-tab:** CodeMirror 6 SQL editor preloaded with the view's `CREATE OR ALTER VIEW` / `CREATE OR REPLACE VIEW` definition, dialect autocomplete, `Reload from Server`, and `Preview & Apply`.
- **Procedure & Function Object Tabs (`Definition`):**
  - CodeMirror 6 SQL editor preloaded with the routine's SQL definition (`CREATE OR ALTER PROCEDURE/FUNCTION` on MSSQL, `CREATE OR REPLACE` on Postgres, `DROP ... IF EXISTS` + `CREATE` on MySQL), dialect autocomplete, `Reload from Server`, and `Preview & Apply`.
- **SQL Preview & Transactional Execution Modal:**
  - Shows the exact SQL statements to be executed in a read-only monospace code block (with `Copy SQL` and `Open in Query Tab` escape hatches, `Cancel`, and `Execute Changes`).
  - Executes via a dedicated transient driver session (`explorer:executeObjectMutation` IPC) wrapped in a transaction where supported, returning structured error messages inside the modal without losing staged UI edits if execution fails.
  - Automatically refreshes the tab's data/columns/DDL and invalidates/reloads `ObjectExplorer` + autocomplete `schemaBundles` on success.

### Non-Goals (Out of Scope for This Iteration)
- Creating brand-new tables from scratch via a visual wizard (`CREATE TABLE` designer); users alter existing tables in `Structure` or run `CREATE TABLE` in a `.sql` tab.
- Visual index, trigger, check-constraint, or foreign-key constraint builder tabs (existing PK/FK badges remain visible in `Structure` and `DDL`).
- Editing `BLOB` / binary file uploads inline (binary cells remain read-only hex previews in the data grid).
- Altering column data types/nullability/defaults in-place on **SQLite** (SQLite only natively supports `ADD COLUMN`, `RENAME COLUMN`, and `DROP COLUMN` without full table rebuilds; type/nullability/default fields for existing SQLite columns are disabled with an explanatory tooltip).
- Disambiguating overloaded PostgreSQL functions/procedures that share the same routine name with different argument signatures in the same schema (*Builder's Call*: Phase 2 scopes routine lookup and `CREATE OR REPLACE` editing to unique `schema + name` routines).

### Anti-Goals (Failure Conditions Even If Technically Functional)
- **Silent unconfirmed writes:** Never execute `INSERT`, `UPDATE`, `DELETE`, `ALTER TABLE`, or `CREATE OR ALTER` on the server without showing the SQL Preview confirmation modal first.
- **Unsafe keyless `UPDATE`/`DELETE`:** Never emit `UPDATE` or `DELETE` without a Primary Key `WHERE` clause. If a table has zero primary key columns, existing rows are read-only for update/delete (a clear info banner explains why; `+ Add Row` `INSERT` remains permitted).
- **Truncating SQL Server types on `ALTER COLUMN`:** Never emit bare `nvarchar` or `decimal` without preserving `(length)` / `(precision, scale)` when altering column nullability or types in SQL Server.
- **Colliding with user query transactions:** Object tab mutations must never execute on a `.sql` query tab's pinned `TabSession`.

---

## 3. Constraints

1. **Electron Security Boundary Preserved:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, zero localhost ports, all DB mutations go through typed IPC channels (`src/shared/ipc-channels.ts`).
2. **No Native `node-gyp` Dependencies:** Build strictly with existing packages (`React 19`, `Zustand`, `CodeMirror 6`, `Tailwind v4`, `lucide-react`, `mssql`, `pg`, `mysql2`, `node:sqlite`).
3. **i18n & Theme Compliance:** All new UI labels must exist in both English (`en`, default) and Bahasa Indonesia (`id`) in `src/renderer/src/i18n/translations.ts` with **zero em-dashes (`\u2014`)**, and respect all 3 themes (`Midnight Slate`, `Ocean Graphite`, `Daylight Soft`) and 4 font scales.
4. **Draft Persistence Compatibility:** `config-store.ts` persists `.sql` `OpenTabDraft` rows for `query` tabs. `object` tabs are live database views and do not need to be stored in `open_tab_drafts` (saving drafts filters to `tab.kind === 'query'`), avoiding SQLite config schema breakage.

---

## 4. Approaches Considered

### Approach 1 (Selected): Unified Object Detail Tabs (`Data` | `Structure` | `DDL` / `Definition`) + Dialect SQL Mutation Compiler & Transactional Preview Modal
- Extend `WorkspaceTab` to a discriminated union (`QueryWorkspaceTab | ObjectWorkspaceTab`) rendered in `QueryTabs.tsx` and switched in `App.tsx`.
- Build pure, unit-tested dialect SQL compilers (`src/shared/sql-mutations.ts`) that compile staged data diffs, staged column diffs, and routine definition updates into deterministic SQL statement batches for `mssql`, `postgres`, `mysql`, and `sqlite`.
- Preview the exact compiled SQL statements in a modal; upon confirmation, execute them through a dedicated IPC mutation handler that runs inside a transaction on a transient connection, then refreshes metadata caches.
- **Trade-off:** Requires building a cohesive `ObjectDetailPane` component tree and enriching `listColumns` metadata, but gives a true DBeaver/DBX experience without tab clutter and guarantees 100% fidelity between previewed SQL and executed SQL.

### Approach 2 (Rejected): Keep `.sql` Query Tabs + Separate "Alter Table" Modal Popup
- Keep double-click opening `SELECT TOP 1000` in `.sql` tabs, bolt inline editing onto `StackedResultsPane`, and put column editing in a separate right-click modal.
- **Why rejected:** Splits data, column structure, and routine definition across disconnected UI surfaces and floods the tab bar with duplicate `.sql` tabs on repeated double-clicks.

---

## 5. Architecture & Detailed Design

### 5.1 Enriched `ColumnMeta` & Driver Introspection

Extend `ColumnMeta` in `src/shared/types.ts` with optional backwards-compatible fields:
```ts
export interface ColumnMeta {
  name: string;
  dataType: string;               // Full formatted type, e.g. 'nvarchar(100)', 'decimal(18,2)', 'integer'
  nullable?: boolean;
  isPrimaryKey?: boolean;
  defaultValue?: string | null;   // Raw SQL default expression, e.g. '0', 'getdate()', "'active'"
  defaultConstraintName?: string; // MSSQL sys.default_constraints.name (needed to drop/replace defaults)
  isAutoIncrement?: boolean;      // Identity / SERIAL / GENERATED / AUTO_INCREMENT
  isComputed?: boolean;           // Computed/generated column (read-only in Data grid)
  foreignKey?: ForeignKeyRef;
}
```

Driver updates in `listColumns(database, schema, table)`:
- **`MssqlDriver` (`src/main/db/mssql-driver.ts`):**
  - Format full SQL Server type from `t.name`, `c.max_length`, `c.precision`, `c.scale`:
    - `nvarchar` / `nchar`: `max_length === -1 ? 'max' : max_length / 2`, e.g. `nvarchar(100)`, `nvarchar(max)`.
    - `varchar` / `char` / `varbinary` / `binary`: `max_length === -1 ? 'max' : max_length`, e.g. `varchar(255)`.
    - `decimal` / `numeric`: `${t.name}(${c.precision}, ${c.scale})`.
    - `datetime2` / `datetimeoffset` / `time`: `${t.name}(${c.scale})`.
    - All other types (`int`, `bigint`, `bit`, `datetime`, `uniqueidentifier`, `text`, etc.): `t.name`.
  - Join `sys.default_constraints dc ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id` to populate `defaultValue: dc.definition` and `defaultConstraintName: dc.name`.
  - Populate `isAutoIncrement: Boolean(c.is_identity)` and `isComputed: Boolean(c.is_computed)`.
- **`PostgresDriver` (`src/main/db/postgres-driver.ts`):**
  - Already uses `pg_catalog.format_type(a.atttypid, a.atttypmod)`.
  - Add `pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) AS col_default`, `a.attidentity`, and `a.attgenerated` via `LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = c.oid AND ad.adnum = a.attnum`.
  - Mark `isAutoIncrement` when `a.attidentity != ''` or `col_default` starts with `nextval(`. Mark `isComputed` when `a.attgenerated != ''`.
- **`MysqlDriver` (`src/main/db/mysql-driver.ts`):**
  - Already selects `c.COLUMN_TYPE` (full type e.g. `varchar(100)`).
  - Add `c.COLUMN_DEFAULT` (`defaultValue`, formatting string defaults vs SQL expressions/NULL cleanly) and `c.EXTRA` (`isAutoIncrement: /auto_increment/i.test(extra)`, `isComputed: /generated/i.test(extra)`).
- **`SqliteDriver` (`src/main/db/sqlite-driver.ts`):**
  - `PRAGMA table_info` already returns `dflt_value` column! Read `dflt_value` into `defaultValue`, and mark `isAutoIncrement` when `pk > 0 && /^INTEGER$/i.test(type)`.

---

### 5.2 Pure SQL Mutation Compiler (`src/shared/sql-mutations.ts`)

All SQL generation lives in a pure, deterministic module shared by renderer preview and unit tests:

#### A. Data Grid Mutations (`buildDataMutationStatements`)
Input:
- `dialect: DbDialect`, `schema: string`, `table: string`, `columns: ColumnMeta[]`
- `inserts: Array<{ valuesByCol: Record<string, CellValue | undefined> }>` (omitted/undefined columns with defaults or auto-increment are omitted from `INSERT` column list so DB defaults/identities fire naturally!)
- `updates: Array<{ pkValues: Record<string, CellValue>; changesByCol: Record<string, CellValue> }>`
- `deletes: Array<{ pkValues: Record<string, CellValue> }>`

Rules:
- Throws a descriptive error if `updates.length > 0 || deletes.length > 0` and the table has zero `isPrimaryKey` columns.
- Literal serialization (`formatSqlLiteral(dialect, value, dataType?)`):
  - `null` -> `NULL`
  - `boolean` -> `1` / `0` on `mssql` and `sqlite`; `TRUE` / `FALSE` on `postgres` and `mysql`.
  - `number` (finite) -> numeric literal; otherwise single-quoted string.
  - `string` -> single-quoted with `' -> ''` (and backslash escaping `\\` on `mysql` unless `NO_BACKSLASH_ESCAPES`, wait: in MySQL default mode `\` is an escape character in string literals! Escaping `\` as `\\` and `'` as `''` on `mysql`, and `N'...'` prefix on `mssql` when string contains non-ASCII characters or target column is `nvarchar`/`nchar`/`ntext`!).
- `WHERE` clause on `pkValues`: matches `col = literal` (or `col IS NULL` defensively).
- Order of statements in batch: `DELETE`s -> `UPDATE`s -> `INSERT`s (prevents unique-key collisions when replacing a row).

#### B. Table Structure Mutations (`buildStructureMutationStatements`)
Input:
- `dialect: DbDialect`, `schema: string`, `table: string`
- `originalColumns: ColumnMeta[]`
- `draftColumns: StructureColumnDraft[]`:
  ```ts
  export interface StructureColumnDraft {
    id: string;                 // stable UI key
    isNew: boolean;
    markedForDrop?: boolean;
    originalName?: string;
    name: string;
    dataType: string;
    nullable: boolean;
    defaultValue: string;       // trimmed; empty string means no default
    isPrimaryKey: boolean;
    isAutoIncrement?: boolean;
    defaultConstraintName?: string;
  }
  ```

Dialect compilation rules per column diff:
1. **Dropped existing columns (`!isNew && markedForDrop`):**
   - `mssql`: If `defaultConstraintName` is present, emit `ALTER TABLE <q> DROP CONSTRAINT [<dc>];` first, then `ALTER TABLE <q> DROP COLUMN [<originalName>];`.
   - `postgres` / `mysql` / `sqlite`: `ALTER TABLE <q> DROP COLUMN <col>;`.
2. **Modified existing columns (`!isNew && !markedForDrop`):**
   - **`mssql`:**
     - If `name !== originalName`: emit `EXEC sp_rename N'<schema>.<table>.<originalName>', N'<name>', N'COLUMN';` (with internal single quotes doubled).
     - If `dataType` or `nullable` changed: emit `ALTER TABLE <q> ALTER COLUMN [<name>] <dataType> <NULL|NOT NULL>;`.
     - If `defaultValue` changed: if `defaultConstraintName` exists, emit `ALTER TABLE <q> DROP CONSTRAINT [<dc>];`; if new `defaultValue` is non-empty, emit `ALTER TABLE <q> ADD DEFAULT (<defaultValue>) FOR [<name>];`.
   - **`postgres`:**
     - If `name !== originalName`: `ALTER TABLE <q> RENAME COLUMN "<originalName>" TO "<name>";`.
     - If `dataType` changed: `ALTER TABLE <q> ALTER COLUMN "<name>" TYPE <dataType>;`.
     - If `nullable` changed: `ALTER TABLE <q> ALTER COLUMN "<name>" <DROP NOT NULL | SET NOT NULL>;`.
     - If `defaultValue` changed: `ALTER TABLE <q> ALTER COLUMN "<name>" <SET DEFAULT expr | DROP DEFAULT>;`.
   - **`mysql` (*Builder's Call — Single Atomic `ALTER TABLE`*):**
     - Combine all column drops, renames/modifications, and additions on the table into a **single multi-clause `ALTER TABLE <q> ...;`** statement (`DROP COLUMN ...`, `CHANGE COLUMN <old> <new> ...`, `MODIFY COLUMN <col> ...`, `ADD COLUMN ...`) so InnoDB (MySQL 8.0+) executes multi-column structure edits atomically in one statement rather than partially committing column-by-column.
   - **`sqlite`:**
     - If `name !== originalName`: `ALTER TABLE <q> RENAME COLUMN "<originalName>" TO "<name>";`.
     - (Type/nullable/default changes on existing SQLite columns are blocked in the UI and rejected by compiler if attempted).
3. **Newly added columns (`isNew && !markedForDrop`):**
   - `mssql`: `ALTER TABLE <q> ADD [<name>] <dataType> <NULL|NOT NULL>[ DEFAULT (<expr>)];` (if `isPrimaryKey` on new column: `PRIMARY KEY` inline).
   - `postgres` / `mysql` / `sqlite`: `ALTER TABLE <q> ADD COLUMN <col> <dataType> <NULL|NOT NULL>[ DEFAULT <expr>];`.

#### C. View, Procedure, and Function Definition Normalization (`buildRoutineSaveStatements`)
When loading a View, Procedure, or Function into the `Definition` editor, we normalize its header for painless saving (while keeping the user in full control of the editor text):
- **`mssql`:** Convert leading `CREATE (VIEW|PROC|PROCEDURE|FUNCTION)\b` (when not already `CREATE OR ALTER` or `ALTER`) to `CREATE OR ALTER $1` on load so pressing `Preview & Apply` updates in-place as a single statement `[editedSql]`.
- **`postgres`:** `getObjectDefinition` already produces `CREATE OR REPLACE VIEW / FUNCTION / PROCEDURE`; executed as `[editedSql]`.
- **`mysql` (*Builder's Call — `DEFINER` Stripping & Non-Transactional DDL Warning*):**
  - Strip `DEFINER=\`...\`@\`...\`` clauses when normalizing `SHOW CREATE VIEW/PROCEDURE/FUNCTION` for editing so non-`SUPER` users do not hit privilege failures on save.
  - `VIEW`: Convert leading `CREATE (... )?VIEW\b` (if not `OR REPLACE`) to `CREATE OR REPLACE $1VIEW` on load; executed as `[editedSql]`.
  - `PROCEDURE` / `FUNCTION`: `buildRoutineSaveStatements` prepends ``DROP PROCEDURE IF EXISTS `<db>`.`<name>`;`` (or `DROP FUNCTION IF EXISTS`) before the `CREATE PROCEDURE/FUNCTION` statement (unless the user already included a `DROP` statement), returning `[dropSql, createSql]`. Both statements appear in `SqlPreviewModal` together with a warning banner noting that MySQL DDL auto-commits (`DROP` cannot auto-rollback if `CREATE` has a syntax error).
- **`sqlite`:**
  - `VIEW`: `buildRoutineSaveStatements` returns `[`DROP VIEW IF EXISTS "${name}";`, editedSql]` (executed inside a SQLite transaction so if `CREATE VIEW` fails, the `DROP VIEW` rolls back automatically!).

---

### 5.3 Transactional Mutation Execution IPC (`explorer:applyMutations`)

Add one focused IPC channel `EXPLORER_APPLY_MUTATIONS = 'explorer:applyMutations'` and driver/session execution helper:
```ts
export interface ApplyMutationsRequest {
  connectionId: string;
  database: string;
  statements: string[];
  transactional?: boolean; // default true
}

export interface ApplyMutationsResult {
  affectedRows: number;
  elapsedMs: number;
}
```
Execution flow in `main`:
1. Creates a **fresh transient `TabSession`** via `driver.createTabSession(database)` (isolated from any open query tab!).
2. `try`:
   - If `transactional !== false` and `statements.length > 0`:
     - Begins transaction (`BEGIN TRANSACTION;` on `mssql`, `BEGIN;` on `postgres` and `sqlite`, `START TRANSACTION;` on `mysql`).
   - Executes each statement sequentially via `session.executeBatch(stmt, { rowLimit: null, startLine: 1 })`.
   - If any statement produces an `error`-level message (because `TabSession.executeBatch` catches driver errors and records them in `out.messages`!), immediately issue `ROLLBACK` via `session.rollbackAndClose()` and throw an `Error` with that database error message so the renderer displays it cleanly in the Preview Modal!
   - Otherwise, if transaction is open, execute `COMMIT;`, then close the transient session.
3. `finally`: always ensure the transient session is closed (`rollbackAndClose()`), leaking zero pooled connections or locks!

*(Note on SQL Server `CREATE OR ALTER VIEW/PROCEDURE/FUNCTION`: T-SQL requires `CREATE/ALTER VIEW/PROC/FUNCTION` to be the only statement in its batch — executing `BEGIN TRANSACTION;` as statement 1, `<CREATE OR ALTER ...>` as statement 2, and `COMMIT;` as statement 3 via sequential `executeBatch` calls satisfies SQL Server's first-statement-in-batch rule AND keeps the DDL transactional!)*

---

### 5.4 Workspace Store & UI Components

#### 1. Tab Union (`src/renderer/src/store/workspace-store.ts`)
- Extend `WorkspaceTab` with optional/defaulted `tabType: 'query' | 'object'` (keeping all existing `query` tab tests 100% backwards-compatible!) and `objectTarget?: ObjectTabTarget`:
  ```ts
  export type ObjectDetailSubTab = 'data' | 'structure' | 'ddl' | 'columns' | 'definition';

  export interface ObjectTabTarget {
    connectionId: string;
    database: string;
    schema: string;
    name: string;
    objectKind: SchemaObjectSummary['kind']; // 'table' | 'view' | 'procedure' | 'function'
    activeSection: ObjectDetailSubTab;
  }
  ```
- Add `openObjectTab(target: Omit<ObjectTabTarget, 'activeSection'> & { activeSection?: ObjectDetailSubTab }): string`:
  - Searches `state.tabs` for an existing `tabType === 'object'` matching `connectionId + database + schema + objectKind + name`.
  - If found, activates it (and switches `activeSection` if explicitly passed) and returns its `id`.
  - Otherwise creates a new `WorkspaceTab` with `tabType: 'object'`, title `${schema && dialectUsesSchemas ? `${schema}.${name}` : name}`, default `activeSection`:
    - `'table'` -> `'data'`
    - `'view'` -> `'data'`
    - `'procedure' | 'function'` -> `'definition'`
- Update `persistDrafts` to only persist `tabs.filter((t) => t.tabType !== 'object')`.

#### 2. `QueryTabs.tsx` & `ObjectExplorer.tsx`
- In `QueryTabs.tsx`:
  - Render object-specific icon (`Table2` blue, `Eye` purple, `FileCode2` amber, `Braces` green) for `tab.tabType === 'object'`, and do **not** append `.sql` to `tab.title` on object tabs!
  - Show dirty dot (`•`) when an object tab has unsaved staged data/structure/definition changes (`tab.isDirty`).
- In `ObjectExplorer.tsx`:
  - **Double-click** on any `table`, `view`, `procedure`, or `function` calls `openObjectTab({ connectionId, database, schema, name, objectKind })`!
  - Right-click context menu adds **`Open Details`** (or **`Edit Structure`** directly jumping to `activeSection: 'structure'` for tables!) above `Select Top 1000 Rows` / `Script as CREATE`.

#### 3. New Components
- **`src/renderer/src/components/ObjectDetailPane.tsx`**:
  - Top header bar showing object icon, breadcrumb (`Connection / Database / schema.object`), sub-tab pills (`Data`, `Structure`, `DDL` for tables; `Data`, `Columns`, `Definition` for views; `Definition` for procedures/functions), `Refresh`, and `Open as SQL Query` shortcut.
  - Switches between:
    - **`ObjectDataGrid.tsx`** (for `table` and `view` `Data` section):
      - Filter bar (`WHERE` expression input + `Apply` / `Enter`, `Prev` / `Next` offset pagination with page size selector `200` / `5000` / `1000`, using `ORDER BY (SELECT NULL)` fallback on unsorted SQL Server `OFFSET ... FETCH` queries), `+ Add Row`, `Delete Row`, `Set NULL`, `Discard (N)`, `Preview & Apply (N)`.
      - *Builder's Call — Dirty Draft Guard on Reload:* Staged row edits/inserts/deletes live on the current loaded data slice; changing `WHERE` filter, server-side `ORDER BY` sort, page, or clicking `Refresh` while staged row edits exist prompts the user to apply or discard staged changes first so edits never silently disappear.
      - Read-only banner if `objectKind === 'view'` or if `table` has no Primary Key columns (still allowing `+ Add Row` on keyless tables).
      - Double-click cell to edit inline; `Enter` commits cell draft, `Escape` cancels cell edit, `Tab` moves to next editable cell.
      - Clicking a row updates `setInspectedRow` for `RecordInspector`; clicking FK link badge opens `ForeignKeyPopover`.
    - **`TableStructureDesigner.tsx`** (for `table` `Structure` and `view` `Columns` section):
      - Clean tabular designer: `#`, `Column Name`, `Data Type` (combobox/datalist with common dialect types like `int`, `bigint`, `nvarchar(100)`, `varchar(255)`, `decimal(18,2)`, `bit`, `boolean`, `datetime2`, `timestamptz`, `text`, `uuid`), `PK` badge, `Nullable` checkbox, `Default Value` input, `Extra` (`IDENTITY`/`AUTO_INCREMENT`), and `Delete / Restore` button.
      - `+ Add Column` appends a new column draft row; modified rows show amber indicator, new rows emerald, dropped rows rose strikethrough.
      - Footer/header bar with `Discard (N)` and `Preview & Apply (N)`.
    - **`ObjectDefinitionEditor.tsx`** (for `table` `DDL`, `view` `Definition`, `procedure` `Definition`, `function` `Definition`):
      - CodeMirror 6 editor with dialect syntax highlighting + `createSmartSqlCompletionSource` autocomplete!
      - Read-only with `Copy DDL` + `Open in Query Tab` when `objectKind === 'table'` (`DDL` view).
      - Editable with `Reset` + `Preview & Apply` when `objectKind` is `'view' | 'procedure' | 'function'`.
- **`src/renderer/src/components/SqlPreviewModal.tsx`**:
  - Displays the generated SQL script before execution.
  - Buttons: `Copy SQL`, `Open in Query Tab` (opens the generated script in a regular `.sql` tab if the user prefers to tweak it manually), `Cancel`, and `Execute Now` (with loading state and inline error banner if the database rejects a statement).

---

## 6. Left to the Builder

- Exact Tailwind spacing, badge colors, and common data-type autocomplete suggestions per dialect inside `TableStructureDesigner.tsx`.
- Keyboard navigation ergonomics inside `ObjectDataGrid.tsx` (`Enter`, `Escape`, `Tab`).
- Choosing whether `ObjectDataGrid` fetches rows via `query.execute` on a dedicated query string (`SELECT * FROM <qualified> [WHERE ...] [ORDER BY ...] LIMIT/TOP N`) or a dedicated IPC read helper (using a stateless read or transient query execution so it never mutates tab sessions).
