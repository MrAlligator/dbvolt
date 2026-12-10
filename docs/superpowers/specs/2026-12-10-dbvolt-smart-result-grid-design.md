# DBVolt Phase 4: Smart Virtualized Result Grid & JOIN-Aware Inline Editing — Design Spec

**Date:** 2026-12-10
**Branch:** `feat/phase1-core-studio`
**Status:** Ready for User Review

---

## 1. Intent & The Why

DBVolt's SQL Editor result panel (`StackedResultsPane.tsx`) currently renders every column at a rigid `176px` (`w-44`) fixed width without column auto-sizing, drag-resizing, sticky row numbers, type-aware alignment, client-side filtering/sorting, cell-level copy/context menus, or inline editing.

The user wants two things:
1. **A much neater, high-clarity Result Table** comfortable for scanning narrow IDs alongside wide text/JSON columns across thousands of rows.
2. **Double-click inline result editing like DBeaver and DBX, PLUS clear capabilities that set DBVolt apart from both tools**:
   - **JOIN-Aware Inline Editing:** DBeaver and DBX lock the entire result grid into read-only mode the moment a `SELECT` query contains a `JOIN`. DBVolt maps projected `SELECT` columns back to their underlying base tables (`FROM` and `JOIN` targets) so users can double-click and edit columns belonging to a chosen target table directly inside a `JOIN` query result.
   - **Live Foreign Key Lookup Picker:** Double-clicking a Foreign Key cell (e.g., `role_id`) offers a searchable dropdown of parent rows (`1 - Superadmin`, `2 - Staff`) fetched from the referenced table so users never have to memorize raw foreign key IDs.
   - **Portable SQL Patch (`Trial -> Live`) & Multi-Cell Batch Fill:** Staged cell edits (`old -> new`), row inserts, and row deletes can either be applied directly via `SqlPreviewModal` OR opened in one click as a clean portable SQL patch tab ready to execute against another database (such as `Live` or Multi-DB Run).

---

## 2. Goals, Non-Goals, & Anti-Goals

### Goals
1. **Precision Column Layout & Neat Visual Hierarchy (`SmartResultGrid.tsx`):**
   - **Smart Auto-Fit Widths:** Compute initial column width from header text + first 100 rows (`64px..340px`, compact numeric IDs ~`68-84px`, timestamps ~`168px`, text up to `340px`).
   - **Interactive Resize & Auto-Fit:** Drag any column header divider to resize (`min 56px`, `max 680px`); double-click a divider to auto-fit that column to its longest visible value (up to `520px`).
   - **Sticky `#` Gutter & Pinnable Columns:** Keep the `#` row-number gutter `position: sticky; left: 0` during horizontal scrolling, and support pinning/freezing user columns to the left edge (`Pin / Unpin Column`).
   - **Type-Aware Formatting & Calm Zebra Rows:** Right-align numeric types (`tabular-nums`, calm emerald/teal tint), tint booleans & dates softly, render `NULL` as a subtle muted italic badge, display compact `PK` (`KeyRound`) / `FK` (`Link2`) / read-only lock icons in headers, shorten noisy type names (e.g., `sql_variant` -> `variant`), and apply subtle low-glare alternating row striping.
2. **Instant In-Memory Result Exploration (Zero Re-Query Required):**
   - **Quick Filter Bar:** Real-time case-insensitive text search across visible columns with matched substring highlight and row counter (`Showing X of Y rows`).
   - **Client-Side Column Sorting:** Click column header (outside resize handle) to cycle `ASC -> DESC -> Original Order` while preserving each row's original `rowIdx` identity for accurate staging/editing.
   - **Column Visibility Picker & Maximize Result Toggle:** Hide/show columns in-place and toggle **Maximize Results Pane** (temporarily collapses the SQL editor area above so wide/tall result tables get full vertical workspace).
3. **Cell/Range Selection, Right-Click Context Menu, & Excel-Style Summary Footer:**
   - **Cell & Rectangular Range Selection:** Click focuses `(displayRowIdx, colIdx)`; `Shift+Click` (or click-drag across cells) selects a rectangular cell range; arrow keys navigate cells; `Ctrl+C` copies a single cell's raw text or TSV for multi-cell selections (pastes natively into Excel/Sheets).
   - **Right-Click Cell Context Menu (`ResultCellContextMenu.tsx`):**
     - `Edit Cell` (`Double-Click` / `Enter`) & `Set NULL` (enabled when cell is editable; if multiple editable cells in the same column are selected, `Fill Selected Cells...` applies one value across all selected cells in that column)
     - `View Full Value / Pretty JSON...` (modal/popover viewer with formatted JSON tree/code & 1-click Copy)
     - `Copy Cell Value` (`Ctrl+C`), `Copy Column Values`
     - `Copy Row As ▸` (`JSON`, `CSV`, `SQL INSERT`, `Markdown`)
     - `Filter = This Value`, `Filter != This Value`, `Clear Filter`
     - `Pin / Unpin Column`
   - **Excel-Style Aggregate Footer:** When 2+ cells are selected (or a numeric range is highlighted), displays live `Count`, `Nulls`, and (for numeric values) `Sum`, `Avg`, `Min`, `Max`.
4. **JOIN-Aware Inline Editing, FK Lookup Picker, & Portable SQL Patch:**
   - **Executed SQL Tracking:** Persist `executedSql?: string` on `BatchResultSet` (per batch in `SessionManager.execute`) so every result set carries the exact SQL statement that produced it.
   - **JOIN-Aware Lineage Mapper (`src/shared/result-edit-mapper.ts`):**
     - Parse top-level `SELECT` projections and `FROM` / `JOIN` table references (supporting aliases, `schema.table`, `alias.col`, `alias.col AS label`, `alias.*`, `*`, and unqualified unique columns).
     - Disable editing cleanly (read-only mode with clear tooltip reason) for queries with top-level `GROUP BY`, `HAVING`, `DISTINCT`, `UNION` / `INTERSECT` / `EXCEPT`, CTE-only derived `FROM (...)`, or non-column computed expressions (`COUNT(*)`, `a + b`).
     - Expose all referenced base tables in an **`Edit Target: <table (alias)> ▾`** selector in the result header (defaulting to the `FROM` table). Columns belonging to the active target table are editable once key columns exist (either formal `isPrimaryKey` columns present in the projection, or user-chosen **Virtual Key** columns from that target table); columns from other joined tables show a subtle lock icon.
     - **1-to-Many JOIN Deduplication & Sibling Sync:** Key staged cell edits by the target table's key tuple (`pkSignature`) rather than display row index alone. If a `1:N` `JOIN` repeats the same `users.id = 5` across 3 result rows, editing `u.username` updates all 3 matching display rows visually and compiles **one** deduplicated `UPDATE` statement for `users.id = 5`!
   - **Foreign Key Lookup Picker (`FkLookupPopover.tsx`):**
     - When editing a cell whose `ColumnMeta.foreignKey` is defined, render an interactive floating lookup list below the cell input (`fetchObjectDataWithFallback` on `referencedSchema.referencedTable`, `pageSize: 50`, with live search input).
     - Automatically pick the best display column (first text/name-like column different from `referencedColumn`) to render `<id> · <label>` and fill `<id>` on click or `Enter`.
   - **Apply In-Place OR Open Portable SQL Patch:**
     - Staged edits (`UPDATE`), added rows (`INSERT`, enabled when single-table or target table columns are projected), and deleted rows (`DELETE` against the active `Edit Target` table) compile via `buildDataMutationStatements`.
     - **`Open Patch SQL`** button opens a new `.sql` Query Tab containing the compiled `INSERT / UPDATE / DELETE` statements (ready to run on `Live` or via Multi-DB Compare!).
     - **`Preview & Apply (N)`** opens `SqlPreviewModal` (with `PROD` safety banner when applicable), executes transactionally via `applyObjectMutationsWithFallback`, and patches the in-memory `BatchResultSet` rows in `workspace-store.ts` immediately so scroll position, column widths, sort, and filter remain intact.

### Non-Goals
- Editing across multiple joined tables simultaneously in a single transaction without switching the `Edit Target` dropdown (each apply/patch batch targets one unambiguous table at a time to prevent accidental cascading deletes/updates across joined parent tables).
- Editing SQL aggregate (`GROUP BY`) or `UNION` result sets.

### Anti-Goals
- **Never silently generate an `UPDATE` or `DELETE` with an empty or non-unique `WHERE` clause** when key columns are missing or `NULL` (`buildDataMutationStatements` safety invariant remains strictly enforced).
- **Never break 60fps virtualized scrolling** on 10,000–50,000 row result sets (no heavy per-cell React subtrees or unvirtualized `<table>` DOM dumps).

---

## 3. Constraints

- **HMR-Safe IPC Reuse:** Reuse existing `explorer.listColumns`, `fetchObjectDataWithFallback`, and `applyObjectMutationsWithFallback` (`src/renderer/src/utils/object-data-client.ts`) so zero new IPC channels are required and live `electron-vite dev` sessions work without restarting Electron.
- **No CSS `transform` Ancestor Trap for Portals:** Portaled popovers (`ResultCellContextMenu`, `FkLookupPopover`, `CellValueViewerModal`) must mount on `document.body` with viewport clamping.
- **Bilingual UI Parity (`en` & `id`):** Maintain 100% key parity in `translations.ts` with zero em-dashes (`\u2014`).
- **Bundle & Startup Budget:** Keep `tests/main/performance-budget.test.ts` green.

---

## 4. Approaches Considered

### Approach 1: Dedicated Virtualized `SmartResultGrid` + JOIN-Aware Lineage Mapper + FK Picker + Portable Patch *(Selected)*
- **Design:** Keep `@tanstack/react-virtual` row virtualization in a dedicated `SmartResultGrid` component, share value formatting & mutation compilation with `ObjectDataGrid`, add `src/shared/result-edit-mapper.ts` to map `SELECT` projections (`alias.col AS label`) to real DB column names on `FROM`/`JOIN` tables, add `FkLookupPopover` via `fetchObjectDataWithFallback`, and support both transactional `Preview & Apply` (with in-memory result patching) and 1-click `Open Patch SQL`.
- **Trade-offs:** Requires a SQL projection-to-table mapper, but keeps 50,000-row virtualized performance intact while unlocking editing inside `JOIN` queries.
- **Why selected:** Chosen by user (`"Iya ambil cara no 1 aja"`) because it makes the result table visually neat while delivering clear daily advantages over DBeaver and DBX.

### Approach 2: Single-Table-Only Result Editing + Column Value Profiler *(Rejected)*
- **Trade-offs:** Simpler metadata mapping, but locks results to read-only whenever a query uses `JOIN`, offering no editing advantage over DBeaver/DBX.

### Approach 3: Merge `ObjectDataGrid` and `StackedResultsPane` Into One Component *(Rejected)*
- **Trade-offs:** `ObjectDataGrid` is coupled to server-side `WHERE`/`ORDER BY`/page queries, whereas `StackedResultsPane` renders in-memory multi-statement batch results requiring row virtualization.

---

## 5. Technical Architecture, Settled Builder Calls, & Module Plan

### 5.1 Settled Engineering Calls (From Builder Review)
- **`[Builder Call 1]` Outer-Join `NULL` Keys & Safe `pkSignature` Deduplication:**
  - In `LEFT` / `RIGHT` / `FULL JOIN` results, if a display row has `NULL` for *any* formal `isPrimaryKey` column of the active `Edit Target` (or `NULL` for *all* selected `Virtual Key` columns of that target), that display row's cells for that target are **locked read-only** (and `Delete Row` is disabled on that row). Such rows are excluded from `1:N` `pkSignature` sibling grouping so DBVolt never groups unmatched outer-join rows together or emits `UPDATE ... WHERE [id] IS NULL`.
- **`[Builder Call 2]` Open Tab Transaction Safety (`activeTab.hasOpenTransaction`):**
  - When `activeTab.hasOpenTransaction === true`, `Preview & Apply` executes the compiled statements **directly on `activeTab.id`'s pinned session** (`query.execute`) without wrapping in a separate connection's auto-commit transaction (preventing `SQLITE_BUSY` / MSSQL lock self-deadlocks), and `SqlPreviewModal` displays an amber notice explaining that the edits will run inside the tab's active uncommitted transaction. When `hasOpenTransaction === false`, it uses transactional `applyObjectMutationsWithFallback`.
- **`[Builder Call 3]` `+ Row` (`INSERT`) Scope & In-Memory Row Patching Rules:**
  - `+ Row` (`INSERT`) is enabled on single-table result sets; on multi-table `JOIN` result sets, `UPDATE` and `DELETE` remain enabled per `Edit Target` while `+ Row` is disabled with a tooltip (`"Add Row is available on single-table queries"`).
  - After `Preview & Apply` succeeds in-place:
    - Applied `UPDATE`s patch all matching `pkSignature` rows in `BatchResultSet.rows` immediately.
    - Applied `INSERT`s append to `BatchResultSet.rows`; if an inserted row omitted an `isAutoIncrement` / server-default key column, that in-memory row is marked read-only (`Re-run F5 to refresh generated key`) until the query is re-executed.
    - Applied `DELETE`s remove matching rows from `BatchResultSet.rows` when editing a single table or the primary `FROM` table, and null out only the `Edit Target`'s projected columns when deleting from a `LEFT JOIN`ed secondary table.
- **`[Builder Call 4]` Persistent Result Grid View & Staging Cache Across Tab Switches:**
  - Store per-grid view & staging state (column widths, pinned columns, hidden columns, sort state, Quick Filter text, `Edit Target`, `Virtual Key`, and staged edits/inserts/deletes) in `src/renderer/src/utils/result-grid-state-cache.ts` keyed by `${tabId}::${resultTabId ?? 'default'}::${resultSetIndex}`.
  - Clicking **`Open Patch SQL`** switches to the newly created `.sql` patch tab **without losing** staged edits or column layout on the original result grid (so a user can test/apply on `Trial` and run the patch tab on `Live`). Re-running `F5` or closing a tab/result-tab while staged grid edits exist prompts before discarding unapplied grid edits.
- **`[Builder Call 5]` Cross-Database Table References & Read-Only Views:**
  - `analyzeEditableQueryTargets` parses 3-part (`db.schema.table` on MSSQL/Postgres) and 2-part MySQL (`db.table`) qualifiers so `listColumns`, `FkLookupPopover`, and `applyObjectMutationsWithFallback` route to `target.database || activeTab.database`.
  - If `schemaBundles` identifies a referenced `FROM` / `JOIN` object as `kind === 'view'`, that target is marked read-only (`View results are read-only`).

### 5.2 Module Plan
1. **`src/shared/types.ts` & `src/main/db/session-manager.ts`**:
   - Add optional `executedSql?: string` to `BatchResultSet` and populate `executedSql: batch.text` in `SessionManager.execute` (plus fallback from `activeTab.sql` in renderer if older cached results lack `executedSql`).
2. **`src/shared/result-grid-utils.ts` *(new + unit tests)***:
   - `computeAutoColumnWidths(columns, rows)`: smart sampling of header + first 100 rows.
   - `classifyResultCellValue(val, dataType)` & `formatCompactDataType(dataType)`: clean alignment/tint categories & compact type labels (`sql_variant` -> `variant`, `character varying(255)` -> `varchar(255)`).
   - `computeSelectionAggregates(values)`: returns `{ count, nonNullCount, numericCount, sum, avg, min, max }`.
   - `filterAndSortResultRows(rows, columns, filterText, sortState)`: returns `{ rowIndices: number[] }` mapping visible virtual rows back to original `resultSet.rows` indices without copying row arrays.
3. **`src/shared/result-edit-mapper.ts` *(new + unit tests)***:
   - `analyzeEditableQueryTargets(sql, dialect, defaultSchema, resultColumns)`: extracts `FROM` and `JOIN` table references (`{ id, schema, table, alias }`), maps each `resultColIndex` to `{ targetId, dbColumnName, readOnlyReason? }`, and detects read-only query constructs (`GROUP BY`, `DISTINCT`, `UNION`, etc.).
   - `compileResultGridMutations(...)`: translates staged edits (mapping result column aliases back to real `dbColumnName`!), deduplicated by key tuple across `1:N` `JOIN` rows, plus staged inserts/deletes into dialect-accurate SQL statements via `buildDataMutationStatements`.
4. **`src/renderer/src/store/workspace-store.ts`**:
   - Add `resultsMaximized: boolean` + `toggleResultsMaximized()` (used by `App.tsx` to hide the top editor split when maximized).
   - Add `patchTabResultSet(tabId, resultTabId, resultSetIndex, updater)` so applying mutations updates `BatchResultSet.rows` in-memory cleanly on both `tab.result` and `tab.resultTabs`.
5. **`src/renderer/src/components/FkLookupPopover.tsx` *(new)***:
   - Portaled searchable FK parent-row picker powered by `fetchObjectDataWithFallback` (with client/WHERE search and auto-detected display label column).
6. **`src/renderer/src/components/ResultCellContextMenu.tsx` & `CellValueViewerModal.tsx` *(new)***:
   - Right-click cell menu (`Edit`, `Set NULL`, `Fill Selected Cells`, `View Pretty JSON / Text`, `Copy Cell`, `Copy Column`, `Copy Row As ▸`, `Filter = / !=`, `Pin Column`) + pretty JSON / multiline viewer modal.
7. **`src/renderer/src/components/SmartResultGrid.tsx` *(new)* & `StackedResultsPane.tsx` & `App.tsx`**:
   - Replace `SingleStackedGrid` with `SmartResultGrid` featuring sticky `#` & pinned columns, drag-resize + double-click auto-fit headers, click-to-sort, Quick Filter bar, Column Visibility picker, `Edit Target` / `Virtual Key` / `+ Row` / `Delete` / `Open Patch SQL` / `Preview & Apply` bar, multi-cell range selection (`Shift+Click` / drag + `Ctrl+C` TSV), `FkLookupPopover`, and the Excel-style aggregate summary footer.

---

## 6. Left to the Builder

- Exact pixel thresholds for column auto-fit (`~7.8px` per monospace character + header icon allowance), debounce threshold if needed on 25,000+ row Quick Filter (`useDeferredValue`), and subtle zebra row opacity (`rgba(255,255,255,0.018)` dark / `rgba(15,23,42,0.02)` light) so it stays calm and low-glare.
