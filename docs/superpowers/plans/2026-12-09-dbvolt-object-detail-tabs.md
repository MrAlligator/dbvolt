# Object Detail Tabs, Data Grid, Structure Designer & Routine Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable DBX-style Object Detail Tabs on double-clicking Tables, Views, Procedures, and Functions with live `WHERE`/`ORDER BY` filtering, column visibility picker, Virtual Key support, inline row editing, Table Structure editing, Routine/View definition editing, and transactional SQL Preview before execution.

**Architecture:** Extend `WorkspaceTab` with `tabType: 'query' | 'object'`. Compile all table data queries, row mutations (`INSERT`/`UPDATE`/`DELETE`), column structure mutations (`ALTER TABLE` / `sp_rename`), and routine saves (`CREATE OR ALTER` / `CREATE OR REPLACE` / `DROP + CREATE`) in a pure shared compiler (`src/shared/sql-mutations.ts`), preview them in `SqlPreviewModal`, and execute them on transient transactional sessions via `explorer:applyMutations`.

**Tech Stack:** Electron 35, React 19, TypeScript 5, Zustand, CodeMirror 6, Tailwind CSS v4, Vitest, `mssql`, `pg`, `mysql2`, `node:sqlite`.

**Spec:** `docs/superpowers/specs/2026-12-09-dbvolt-object-detail-tabs-design.md`

## Global Constraints
- Sandbox & preload boundary preserved (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, zero localhost ports).
- Zero new native `node-gyp` dependencies.
- 100% `en` / `id` translation parity in `src/renderer/src/i18n/translations.ts` with zero em-dashes (`\u2014`).
- Never execute writes without showing `SqlPreviewModal` first; never run object tab queries/mutations on a `.sql` query tab's pinned `TabSession`.

## Review Focus
1. **MSSQL `ALTER COLUMN` type truncation:** `MssqlDriver.listColumns` must format `nvarchar(100)`, `nvarchar(max)`, `decimal(18, 2)`, `datetime2(7)` rather than bare `nvarchar`/`decimal`.
2. **MSSQL `DROP COLUMN` / default modification blocked by `sys.default_constraints`:** Must emit `ALTER TABLE ... DROP CONSTRAINT [<dc_name>]` prior to dropping column or replacing default.
3. **Keyless tables (`tbvSalesDetail` / staging tables without PK):** Must block `UPDATE`/`DELETE` unless the user selects 1+ `virtualKeyColumns` (`Virtual Key`), and handle `NULL` key values using `IS NULL` in `WHERE`.
4. **MySQL `DEFINER=` privilege failure & multi-column `ALTER TABLE`:** Strip `DEFINER=...` on load and merge MySQL column edits into one atomic multi-clause `ALTER TABLE` statement.
5. **Dirty draft loss on pagination/filter/sort reload:** `ObjectDataGrid` must guard `WHERE` / `ORDER BY` / page / refresh reloads when staged row changes exist.

---

### Task 1: Pure Dialect SQL Query & Mutation Compiler (`src/shared/sql-mutations.ts`)
- [ ] Write failing unit tests in `tests/shared/sql-mutations.test.ts` covering `buildObjectDataQuery`, `buildObjectCountQuery`, `buildDataMutationStatements` (PK + Virtual Key + Unicode/backslash literals), `buildStructureMutationStatements` (`mssql`, `postgres`, `mysql` single-statement, `sqlite`), and `normalizeRoutineDefinitionForEdit` / `buildRoutineSaveStatements`.
- [ ] Run Vitest on `tests/shared/sql-mutations.test.ts` (verify RED).
- [ ] Implement `src/shared/sql-mutations.ts`.
- [ ] Run Vitest on `tests/shared/sql-mutations.test.ts` (verify GREEN) and commit.

### Task 2: Enriched Driver `listColumns` & Transactional Object IPC
- [ ] Write failing tests in `tests/db/dialect-adapters.test.ts` (full MSSQL column type formatting + default constraint extraction) and `tests/main/ipc.test.ts` (`explorer:fetchObjectData`, `explorer:countObjectRows`, and transactional `explorer:applyMutations` commit & rollback-on-error).
- [ ] Run Vitest on those test files (verify RED).
- [ ] Extend `src/shared/types.ts`, `src/shared/ipc-channels.ts`, `src/preload/index.ts`, all 4 drivers (`mssql-driver.ts`, `postgres-driver.ts`, `mysql-driver.ts`, `sqlite-driver.ts`), and `src/main/ipc.ts`.
- [ ] Run Vitest (verify GREEN) and commit.

### Task 3: Workspace Store `openObjectTab` & Bilingual Translations
- [ ] Write failing tests in `tests/renderer/workspace-store.test.ts` (opening & deduplicating `object` tabs, switching sections, excluding `object` tabs from `.sql` draft persistence).
- [ ] Run Vitest (verify RED).
- [ ] Update `src/renderer/src/store/workspace-store.ts` and `src/renderer/src/i18n/translations.ts`.
- [ ] Run `tests/renderer/workspace-store.test.ts` and `tests/renderer/translations.test.ts` (verify GREEN) and commit.

### Task 4: DBX-Style Object Detail UI (`ObjectDetailPane`, `ObjectDataGrid`, `TableStructureDesigner`, `ObjectDefinitionEditor`, `SqlPreviewModal`)
- [ ] Create `SqlPreviewModal.tsx`, `ObjectDataGrid.tsx` (matching DBX reference layout: breadcrumb + `Edit Structure` / `Columns` / `Table Info`, split `WHERE` & `ORDER BY` bar, `Virtual Key` picker, `Refresh`, 2-line column headers with data types, type-colored cells, hover `(i)` inspector trigger, inline cell editor, `+ Row` / `Delete Row`, bottom status bar with on-demand `(count total rows)`, SQL preview copy, pagination, and `.csv`/`.json` export), `TableStructureDesigner.tsx`, `ObjectDefinitionEditor.tsx`, and `ObjectDetailPane.tsx`.
- [ ] Wire `ObjectExplorer.tsx` (double-click + context menu), `QueryTabs.tsx` (object icons & clean titles), and `App.tsx`.

### Task 5: Full Verification, Build & Commit
- [ ] Run full Vitest suite, strict TypeScript checks (`tsconfig.node.json` & `tsconfig.web.json`), and `electron-vite build`, then commit cleanly.
