# DBVolt Phase 4: Smart Virtualized Result Grid & JOIN-Aware Inline Editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the rigid `176px` `SingleStackedGrid` in SQL Editor results with a virtualized `SmartResultGrid` featuring auto-fit/resizable/pinnable columns, type-aware formatting, Quick Filter, client-side sorting, Excel-style selection aggregates, right-click cell utilities, JOIN-aware inline editing, live Foreign Key Lookup Picker, and 1-click Portable SQL Patch export.

**Architecture:** Enrich `BatchResultSet` with `executedSql` in `SessionManager.execute`, compute column layout/filtering/sorting/aggregates in `src/shared/result-grid-utils.ts`, and map `SELECT` projections (`alias.col AS label`, `alias.*`, `*`, cross-DB `db.schema.table`) back to base tables in `src/shared/result-edit-mapper.ts` with `pkSignature`-deduplicated staging. Persist per-grid layout and staged edits across tab switches in `result-grid-state-cache.ts`, reuse `fetchObjectDataWithFallback` / `applyObjectMutationsWithFallback` (or the tab's pinned session when `hasOpenTransaction` is `true`), and render virtualized rows via `@tanstack/react-virtual` in `SmartResultGrid.tsx`.

**Tech Stack:** Electron 35, React 19, TypeScript, Zustand, `@tanstack/react-virtual`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-dbvolt-smart-result-grid-design.md`

## Global Constraints

- Reuse existing `explorer.listColumns`, `fetchObjectDataWithFallback`, and `applyObjectMutationsWithFallback` (`src/renderer/src/utils/object-data-client.ts`) with zero new IPC channels required.
- Portaled popovers (`ResultCellContextMenu`, `FkLookupPopover`, `CellValueViewerModal`) must mount on `document.body` with viewport clamping.
- Maintain 100% `en` / `id` key parity in `src/renderer/src/i18n/translations.ts` with zero em-dashes (`\u2014`).
- Keep `tests/main/performance-budget.test.ts` green and preserve 60fps virtualized scrolling on 10,000-50,000 row result sets.
- Never generate `UPDATE` or `DELETE` when formal PK columns contain `NULL` or when all selected Virtual Key columns are `NULL`.

## Review Focus

- Unmatched `LEFT JOIN` rows where the secondary `Edit Target`'s primary key is `NULL` must lock those cells read-only and never group multiple `NULL`-key rows under one `pkSignature` or emit `WHERE id IS NULL`.
- Projected column aliases (`SELECT u.username AS login_name FROM users u`) must compile `UPDATE [dbo].[users] SET [username] = ...` using the real DB column `username`, not the display alias `login_name`.
- `1:N` `JOIN` results (`users u LEFT JOIN bookings b`) where `u.id = 5` appears on 3 rows must sync staged edits visually across all 3 rows and emit exactly 1 deduplicated `UPDATE` statement.
- Duplicate column names in `SELECT u.id, ur.id FROM users u JOIN user_role ur ...` must map `colIdx 0` to `users.id` and `colIdx 1` to `user_role.id` by ordinal position rather than colliding by display name.
- BigInt strings (`'9007199254740993'`) and non-finite strings in selection aggregates must not lose precision or poison `Sum`/`Avg` with `NaN`.

---

### Task 1: Result Grid Layout, Filter/Sort, & Selection Aggregate Utilities

**Files:**
- Create: `src/shared/result-grid-utils.ts`
- Test: `tests/shared/result-grid-utils.test.ts`

**Interfaces:**
- Consumes: `CellValue`, `ColumnMeta` from `src/shared/types.ts`
- Produces:
  - `ResultValueCategory = 'null' | 'number' | 'boolean' | 'date' | 'json' | 'string'`
  - `ResultSortState = { colIdx: number; dir: 'asc' | 'desc' } | null`
  - `SelectionAggregates = { count: number; nonNullCount: number; nullCount: number; numericCount: number; sum: number | null; avg: number | null; min: number | null; max: number | null }`
  - `computeAutoColumnWidths(columns: ColumnMeta[], rows: CellValue[][], opts?: { sampleLimit?: number; minWidth?: number; maxWidth?: number }): number[]`
  - `computeFullFitColumnWidth(column: ColumnMeta, rows: CellValue[][], colIdx: number, maxWidth?: number): number`
  - `classifyResultCellValue(val: CellValue, dataType: string): ResultValueCategory`
  - `formatCompactDataType(dataType: string): string`
  - `filterAndSortResultRows(rows: CellValue[][], visibleColIndices: number[], columns: ColumnMeta[], filterText: string, sort: ResultSortState): number[]`
  - `computeSelectionAggregates(values: CellValue[]): SelectionAggregates`

- [ ] **Step 1: Write the failing unit tests in `tests/shared/result-grid-utils.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import {
  classifyResultCellValue,
  computeAutoColumnWidths,
  computeSelectionAggregates,
  filterAndSortResultRows,
  formatCompactDataType,
} from '../../src/shared/result-grid-utils';

describe('result-grid-utils', () => {
  it('sizes narrow numeric ID columns compactly and wide text columns up to maxWidth', () => {
    const cols = [
      { name: 'id', dataType: 'int', isPrimaryKey: true },
      { name: 'description', dataType: 'nvarchar(500)' },
      { name: 'meta', dataType: 'sql_variant' },
    ];
    const rows = [
      [1, 'A long project description explaining Trial vs Live database migration steps', 'ok'],
      [2, 'Short', null],
    ];
    const widths = computeAutoColumnWidths(cols, rows);
    expect(widths[0]).toBeGreaterThanOrEqual(64);
    expect(widths[0]).toBeLessThan(110);
    expect(widths[1]).toBeGreaterThan(220);
    expect(widths[1]).toBeLessThanOrEqual(340);
    expect(formatCompactDataType('sql_variant')).toBe('variant');
    expect(formatCompactDataType('character varying(255)')).toBe('varchar(255)');
  });

  it('classifies cell types including JSON objects/arrays and filters + sorts original row indices stably', () => {
    const cols = [
      { name: 'id', dataType: 'int' },
      { name: 'payload', dataType: 'nvarchar' },
    ];
    const rows = [
      [10, '{"role":"admin"}'],
      [2, 'plain text'],
      [25, '{"role":"staff"}'],
    ];
    expect(classifyResultCellValue('{"role":"admin"}', 'nvarchar')).toBe('json');
    expect(classifyResultCellValue(25, 'int')).toBe('number');
    expect(classifyResultCellValue(null, 'int')).toBe('null');

    const filtered = filterAndSortResultRows(rows, [0, 1], cols, 'role', {
      colIdx: 0,
      dir: 'desc',
    });
    expect(filtered).toEqual([2, 0]);
  });

  it('computes Excel-style aggregates while skipping unsafe >53-bit integer strings from floating-point sum', () => {
    const agg = computeSelectionAggregates([10, '20.5', null, 'hello', '9007199254740993']);
    expect(agg).toEqual({
      count: 5,
      nonNullCount: 4,
      nullCount: 1,
      numericCount: 2,
      sum: 30.5,
      avg: 15.25,
      min: 10,
      max: 20.5,
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx --prefix D:\dbvolt vitest run tests/shared/result-grid-utils.test.ts`
Expected: FAIL (`Cannot find module '../../src/shared/result-grid-utils'`)

- [ ] **Step 3: Implement `src/shared/result-grid-utils.ts`**

Implement pure helpers matching the `Produces` signatures above (`sampleLimit = 100`, `minWidth = 64`, `maxWidth = 340`, `fullFit maxWidth = 520`; numeric strings exceeding `Number.MAX_SAFE_INTEGER` digits excluded from float `sum`/`avg`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx --prefix D:\dbvolt vitest run tests/shared/result-grid-utils.test.ts`
Expected: PASS (3/3 tests)

- [ ] **Step 5: Commit**

Run: `git -C D:\dbvolt add src/shared/result-grid-utils.ts tests/shared/result-grid-utils.test.ts; if ($LASTEXITCODE -eq 0) { git -C D:\dbvolt commit -m "feat(results): add smart column auto-sizing, filter/sort index mapping, and selection aggregates" }`

---

### Task 2: `executedSql` Tracking & JOIN-Aware Lineage + Mutation Mapper

**Files:**
- Modify: `src/shared/types.ts:104-115`
- Modify: `src/shared/sql-mutations.ts:272-355`
- Modify: `src/main/db/session-manager.ts:250-262`
- Create: `src/shared/result-edit-mapper.ts`
- Test: `tests/shared/result-edit-mapper.test.ts`

**Interfaces:**
- Consumes: `BatchResultSet`, `CellValue`, `ColumnMeta`, `DbDialect`, `DatabaseSchemaBundle` from `src/shared/types.ts`; `buildDataMutationStatements` from `src/shared/sql-mutations.ts`
- Produces:
  - `BatchResultSet.executedSql?: string` in `src/shared/types.ts` (populated from `batch.text` in `SessionManager.execute`)
  - `EditableTableTarget = { id: string; database?: string; schema: string; table: string; alias: string | null; isPrimaryFrom: boolean; isOuterJoined: boolean; readOnlyReason?: 'view' }`
  - `ResultColumnLineage = { colIdx: number; resultName: string; targetId: string | null; dbColumnName: string | null; readOnlyReason?: 'expression' | 'ambiguous' | 'computed' | 'non_target' | 'view' }`
  - `QueryEditAnalysis = { canEdit: boolean; queryReadOnlyReason?: 'non_select' | 'group_by' | 'distinct' | 'set_op' | 'derived_table'; targets: EditableTableTarget[]; columns: ResultColumnLineage[] }`
  - `analyzeEditableQueryTargets(args: { sql: string; dialect: DbDialect; activeDatabase: string; resultColumns: ColumnMeta[]; catalogColumnsByTargetId?: Record<string, ColumnMeta[]>; viewTargetIds?: Set<string> }): QueryEditAnalysis`
  - `computeRowPkSignature(args: { row: CellValue[]; targetId: string; keyDbColumns: string[]; formalPkMode: boolean; columnsLineage: ResultColumnLineage[] }): { signature: string; keyValues: Record<string, CellValue> } | null`
  - `compileResultGridMutations(args: { dialect: DbDialect; activeDatabase: string; target: EditableTableTarget; targetCatalogColumns: ColumnMeta[]; keyDbColumns: string[]; formalPkMode: boolean; stagedUpdatesBySignature: Record<string, { keyValues: Record<string, CellValue>; changesByDbCol: Record<string, CellValue> }>; stagedDeleteSignatures: Record<string, Record<string, CellValue>>; stagedInserts: Array<{ valuesByDbCol: Record<string, CellValue | undefined> }> }): string[]`

- [ ] **Step 1: Write the failing unit tests in `tests/shared/result-edit-mapper.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import {
  analyzeEditableQueryTargets,
  compileResultGridMutations,
  computeRowPkSignature,
} from '../../src/shared/result-edit-mapper';

describe('result-edit-mapper (JOIN-aware lineage & deduplicated SQL compilation)', () => {
  const usersCols = [
    { name: 'id', dataType: 'int', isPrimaryKey: true, isAutoIncrement: true },
    { name: 'username', dataType: 'varchar(50)' },
    { name: 'role_id', dataType: 'int' },
  ];
  const rolesCols = [
    { name: 'id', dataType: 'int', isPrimaryKey: true },
    { name: 'role_name', dataType: 'varchar(50)' },
  ];

  it('maps duplicate projected names, aliased projections (u.username AS login_name), expressions, and cross-DB tables across JOINs', () => {
    const sql = `
      SELECT u.id, u.username AS login_name, ur.id, ur.role_name, UPPER(u.username) AS upper_name
      FROM TrialDb.dbo.users u
      LEFT JOIN dbo.user_role ur ON u.role_id = ur.id
      WHERE u.id > 0;
    `;
    const resultColumns = [
      { name: 'id', dataType: 'int' },
      { name: 'login_name', dataType: 'varchar' },
      { name: 'id', dataType: 'int' },
      { name: 'role_name', dataType: 'varchar' },
      { name: 'upper_name', dataType: 'varchar' },
    ];
    const analysis = analyzeEditableQueryTargets({
      sql,
      dialect: 'mssql',
      activeDatabase: 'MainDb',
      resultColumns,
      catalogColumnsByTargetId: {
        'TrialDb.dbo.users::u': usersCols,
        'MainDb.dbo.user_role::ur': rolesCols,
      },
    });

    expect(analysis.canEdit).toBe(true);
    expect(analysis.targets.map((t) => [t.database, t.schema, t.table, t.alias])).toEqual([
      ['TrialDb', 'dbo', 'users', 'u'],
      ['MainDb', 'dbo', 'user_role', 'ur'],
    ]);
    expect(analysis.columns[0]).toMatchObject({ targetId: analysis.targets[0].id, dbColumnName: 'id' });
    expect(analysis.columns[1]).toMatchObject({ targetId: analysis.targets[0].id, dbColumnName: 'username' });
    expect(analysis.columns[2]).toMatchObject({ targetId: analysis.targets[1].id, dbColumnName: 'id' });
    expect(analysis.columns[4]).toMatchObject({ targetId: null, readOnlyReason: 'expression' });
  });

  it('locks unmatched LEFT JOIN rows with NULL PKs and compiles 1 deduplicated UPDATE using real dbColumnName', () => {
    const sql = 'SELECT u.id, u.username AS login_name, ur.id, ur.role_name FROM dbo.users u LEFT JOIN dbo.user_role ur ON u.role_id = ur.id';
    const analysis = analyzeEditableQueryTargets({
      sql,
      dialect: 'mssql',
      activeDatabase: 'AppDb',
      resultColumns: [
        { name: 'id', dataType: 'int' },
        { name: 'login_name', dataType: 'varchar' },
        { name: 'id', dataType: 'int' },
        { name: 'role_name', dataType: 'varchar' },
      ],
    });
    const usersTarget = analysis.targets[0];
    const rolesTarget = analysis.targets[1];

    // Unmatched LEFT JOIN row where ur.id is NULL -> computeRowPkSignature returns null!
    const unmatchedRoleSig = computeRowPkSignature({
      row: [5, 'budi', null, null],
      targetId: rolesTarget.id,
      keyDbColumns: ['id'],
      formalPkMode: true,
      columnsLineage: analysis.columns,
    });
    expect(unmatchedRoleSig).toBeNull();

    // Two 1:N JOIN rows sharing u.id = 5 produce identical pkSignature -> 1 single UPDATE on [username]
    const row1Sig = computeRowPkSignature({
      row: [5, 'budi', 1, 'Admin'],
      targetId: usersTarget.id,
      keyDbColumns: ['id'],
      formalPkMode: true,
      columnsLineage: analysis.columns,
    })!;
    const row2Sig = computeRowPkSignature({
      row: [5, 'budi', 2, 'Auditor'],
      targetId: usersTarget.id,
      keyDbColumns: ['id'],
      formalPkMode: true,
      columnsLineage: analysis.columns,
    })!;
    expect(row1Sig.signature).toBe(row2Sig.signature);

    const stmts = compileResultGridMutations({
      dialect: 'mssql',
      activeDatabase: 'AppDb',
      target: usersTarget,
      targetCatalogColumns: usersCols,
      keyDbColumns: ['id'],
      formalPkMode: true,
      stagedUpdatesBySignature: {
        [row1Sig.signature]: {
          keyValues: row1Sig.keyValues,
          changesByDbCol: { username: 'budi.updated' },
        },
      },
      stagedDeleteSignatures: {},
      stagedInserts: [],
    });
    expect(stmts).toEqual([
      "UPDATE [dbo].[users] SET [username] = 'budi.updated' WHERE [id] = 5;",
    ]);
  });

  it('marks GROUP BY, DISTINCT, and UNION queries read-only cleanly', () => {
    expect(
      analyzeEditableQueryTargets({
        sql: 'SELECT DISTINCT role_id FROM users',
        dialect: 'postgres',
        activeDatabase: 'app',
        resultColumns: [{ name: 'role_id', dataType: 'int4' }],
      })
    ).toMatchObject({ canEdit: false, queryReadOnlyReason: 'distinct' });

    expect(
      analyzeEditableQueryTargets({
        sql: 'SELECT role_id, COUNT(*) FROM users GROUP BY role_id',
        dialect: 'postgres',
        activeDatabase: 'app',
        resultColumns: [
          { name: 'role_id', dataType: 'int4' },
          { name: 'count', dataType: 'int8' },
        ],
      })
    ).toMatchObject({ canEdit: false, queryReadOnlyReason: 'group_by' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx --prefix D:\dbvolt vitest run tests/shared/result-edit-mapper.test.ts`
Expected: FAIL (`Cannot find module '../../src/shared/result-edit-mapper'`)

- [ ] **Step 3: Add `executedSql` to `BatchResultSet`, optional cross-DB `database` to `buildDataMutationStatements`, and implement `src/shared/result-edit-mapper.ts`**

1. In `src/shared/types.ts`, add `executedSql?: string;` to `BatchResultSet`.
2. In `src/main/db/session-manager.ts`, set `executedSql: batch.text` on each pushed `BatchResultSet`.
3. In `src/shared/sql-mutations.ts`, add optional `database?: string` to `buildDataMutationStatements` (when `dialect === 'mssql'` or `'postgres'` and `args.database` is non-empty, prefix `${quoteIdent(dialect, args.database)}.${qualified}`; on `'mysql'`, pass `args.database || schema` to `qualifyObject`).
4. Implement `src/shared/result-edit-mapper.ts` with depth-aware `SELECT` projection + `FROM`/`JOIN` parsing (`alias.*`, `*`, `alias.col [AS label]`, unique unqualified columns, 3-part `db.schema.table` / MySQL `db.table`, `NULL`-PK rejection in `computeRowPkSignature`, and `compileResultGridMutations`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx --prefix D:\dbvolt vitest run tests/shared/result-edit-mapper.test.ts tests/db/session-manager.test.ts tests/shared/sql-mutations.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

Run: `git -C D:\dbvolt add src/shared/types.ts src/shared/sql-mutations.ts src/main/db/session-manager.ts src/shared/result-edit-mapper.ts tests/shared/result-edit-mapper.test.ts; if ($LASTEXITCODE -eq 0) { git -C D:\dbvolt commit -m "feat(results): add JOIN-aware result lineage mapper and executedSql tracking" }`

---

### Task 3: Persistent Result Grid Cache, Store In-Memory Patching, & Maximize Results State

**Files:**
- Create: `src/renderer/src/utils/result-grid-state-cache.ts`
- Modify: `src/renderer/src/store/workspace-store.ts`
- Test: `tests/renderer/result-grid-state-cache.test.ts`

**Interfaces:**
- Consumes: `BatchResultSet`, `CellValue` from `src/shared/types.ts`; `ResultSortState` from `src/shared/result-grid-utils.ts`
- Produces:
  - `ResultGridPersistedState` (`columnWidths`, `pinnedColIndices`, `hiddenColIndices`, `sort`, `quickFilter`, `selectedTargetId`, `virtualKeyColsByTarget`, `stagedUpdatesByTarget`, `stagedDeletesByTarget`, `stagedInserts`)
  - `buildResultGridCacheKey(tabId: string, resultTabId: string | null | undefined, resultSetIndex: number): string`
  - `getResultGridState(key: string): ResultGridPersistedState | undefined`
  - `setResultGridState(key: string, state: ResultGridPersistedState): void`
  - `clearResultGridStatesForPrefix(prefix: string): void`
  - `hasDirtyResultGridForTab(tabId: string, resultTabId?: string): boolean`
  - `WorkspaceState.resultsMaximized: boolean` + `WorkspaceState.toggleResultsMaximized(): void`
  - `WorkspaceState.patchTabResultSet(tabId: string, resultTabId: string | null, resultSetIndex: number, updater: (prev: BatchResultSet) => BatchResultSet): void`

- [ ] **Step 1: Write the failing unit tests in `tests/renderer/result-grid-state-cache.test.ts`**

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildResultGridCacheKey,
  clearResultGridStatesForPrefix,
  getResultGridState,
  hasDirtyResultGridForTab,
  setResultGridState,
} from '../../src/renderer/src/utils/result-grid-state-cache';
import { createWorkspaceStore } from '../../src/renderer/src/store/workspace-store';

describe('result-grid-state-cache & store patching', () => {
  beforeEach(() => {
    clearResultGridStatesForPrefix('');
  });

  it('persists staged edits across tab switches and detects dirty result grids per tab/resultTab', () => {
    const key = buildResultGridCacheKey('tab-1', 'rt-2', 0);
    setResultGridState(key, {
      columnWidths: { 0: 76, 1: 220 },
      pinnedColIndices: [0],
      hiddenColIndices: [],
      sort: null,
      quickFilter: 'admin',
      selectedTargetId: 'dbo.users::u',
      virtualKeyColsByTarget: {},
      stagedUpdatesByTarget: {
        'dbo.users::u': {
          '5': { keyValues: { id: 5 }, changesByDbCol: { username: 'admin2' } },
        },
      },
      stagedDeletesByTarget: {},
      stagedInserts: [],
    });

    expect(getResultGridState(key)?.quickFilter).toBe('admin');
    expect(hasDirtyResultGridForTab('tab-1')).toBe(true);
    expect(hasDirtyResultGridForTab('tab-1', 'rt-2')).toBe(true);
    expect(hasDirtyResultGridForTab('tab-1', 'rt-99')).toBe(false);

    clearResultGridStatesForPrefix('tab-1::rt-2::');
    expect(hasDirtyResultGridForTab('tab-1')).toBe(false);
  });

  it('toggles resultsMaximized and patches BatchResultSet rows in-place on workspace-store', () => {
    const store = createWorkspaceStore();
    const tabId = store.getState().openNewTab({ title: 'q.sql', sql: 'SELECT id, name FROM users' });
    store.setState((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              result: {
                resultSets: [
                  {
                    index: 0,
                    columns: [{ name: 'id', dataType: 'int' }, { name: 'name', dataType: 'varchar' }],
                    rows: [[1, 'Old']],
                    truncated: false,
                    elapsedMs: 4,
                  },
                ],
                messages: [],
                totalAffectedRows: 1,
                totalElapsedMs: 4,
                hasOpenTransaction: false,
              },
            }
          : t
      ),
    }));

    expect(store.getState().resultsMaximized).toBe(false);
    store.getState().toggleResultsMaximized();
    expect(store.getState().resultsMaximized).toBe(true);

    store.getState().patchTabResultSet(tabId, null, 0, (rs) => ({
      ...rs,
      rows: [[1, 'Updated']],
    }));
    expect(store.getState().tabs.find((t) => t.id === tabId)?.result?.resultSets[0].rows).toEqual([
      [1, 'Updated'],
    ]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx --prefix D:\dbvolt vitest run tests/renderer/result-grid-state-cache.test.ts`
Expected: FAIL (`Cannot find module '../../src/renderer/src/utils/result-grid-state-cache'`)

- [ ] **Step 3: Implement `result-grid-state-cache.ts` and update `workspace-store.ts`**

1. Implement `src/renderer/src/utils/result-grid-state-cache.ts` with LRU cap (`60` result grids) and dirty detection.
2. In `src/renderer/src/store/workspace-store.ts`:
   - Include `hasDirtyResultGridForTab(tab.id)` in `hasUnsavedTabChanges(tab)` so closing a tab or exiting DBVolt with unapplied result-grid edits triggers DBVolt's existing unsaved confirmation dialog.
   - Clear cached grid state for a target `resultTabId` when a query overwrites that `resultTab` or when `closeResultTab` / `closeTab` discards it.
   - Add `resultsMaximized: boolean` (auto-reset to `false` if active tab has no result pane) + `toggleResultsMaximized()` and `patchTabResultSet(...)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx --prefix D:\dbvolt vitest run tests/renderer/result-grid-state-cache.test.ts tests/renderer/workspace-store.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

Run: `git -C D:\dbvolt add src/renderer/src/utils/result-grid-state-cache.ts src/renderer/src/store/workspace-store.ts tests/renderer/result-grid-state-cache.test.ts; if ($LASTEXITCODE -eq 0) { git -C D:\dbvolt commit -m "feat(results): add persistent result grid state cache, in-place row patching, and maximize toggle" }`

---

### Task 4: Translations, FK Lookup Picker, Cell Context Menu, & Pretty JSON/Text Viewer

**Files:**
- Modify: `src/renderer/src/i18n/translations.ts`
- Modify: `src/renderer/src/components/SqlPreviewModal.tsx`
- Create: `src/renderer/src/components/FkLookupPopover.tsx`
- Create: `src/renderer/src/components/CellValueViewerModal.tsx`
- Create: `src/renderer/src/components/ResultCellContextMenu.tsx`

**Interfaces:**
- Consumes: `ForeignKeyRef`, `CellValue`, `ColumnMeta`, `DbDialect`, `BatchResultSet` from `src/shared/types.ts`; `fetchObjectDataWithFallback` from `src/renderer/src/utils/object-data-client.ts`
- Produces:
  - `FkLookupPopover` (`open`, `anchorRect`, `connectionId`, `database`, `dialect`, `fk`, `currentText`, `t`, `onSelectValue`, `onClose`)
  - `CellValueViewerModal` (`open`, `columnName`, `dataType`, `value`, `t`, `onClose`)
  - `ResultCellContextMenu` (`open`, `x`, `y`, `cellValue`, `columnName`, `canEditCell`, `multiSameColCount`, `isPinned`, `hasActiveFilter`, `t`, callbacks for `onEdit`, `onSetNull`, `onFillSelected`, `onViewFull`, `onCopyCell`, `onCopyColumn`, `onCopyRowAs`, `onFilterEquals`, `onFilterNotEquals`, `onClearFilter`, `onTogglePin`, `onClose`)
  - `SqlPreviewModalProps.openTransactionNotice?: boolean` (amber banner when applying inside `activeTab.hasOpenTransaction`)

- [ ] **Step 1: Add `en` & `id` translations in `src/renderer/src/i18n/translations.ts` and verify parity**

Add result-grid keys (`resQuickFilterPlaceholder`, `resShowingRows`, `resEditTargetLabel`, `resReadOnlyBadge`, `resReadOnlyGroupReason`, `resReadOnlyJoinRowNullKey`, `resOpenPatchSqlBtn`, `resMaximizeBtn`, `resRestoreBtn`, `resPinColumn`, `resUnpinColumn`, `resEditCell`, `resFillSelectedCells`, `resFillPromptTitle`, `resViewFullValue`, `resCopyCell`, `resCopyColumn`, `resCopyRowAsMenu`, `resFilterEquals`, `resFilterNotEquals`, `resClearFilter`, `resFkLookupPlaceholder`, `resFkLoading`, `resFkNoMatches`, `resAggCount`, `resAggSum`, `resAggAvg`, `resAggMin`, `resAggMax`, `resOpenTxApplyNotice`, `resDirtyOverwriteConfirm`, `resGeneratedKeyLockHint`) with zero em-dashes.

- [ ] **Step 2: Implement `FkLookupPopover.tsx`, `CellValueViewerModal.tsx`, `ResultCellContextMenu.tsx`, and `openTransactionNotice` on `SqlPreviewModal.tsx`**

- `FkLookupPopover`: portaled to `document.body`, fetches up to `50` rows from `fk.referencedSchema.fk.referencedTable` via `fetchObjectDataWithFallback`, auto-selects display label column (`name`, `title`, `username`, `code`, `label`, or first string column != `fk.referencedColumn`), filters options as user types, and commits `fkValue` on click.
- `CellValueViewerModal`: auto-detects & pretty-prints valid JSON (`JSON.stringify(JSON.parse(str), null, 2)`) with a `Raw / Pretty JSON` toggle and 1-click Copy.
- `ResultCellContextMenu`: portaled with viewport clamping and `Copy Row As ▸` submenu (`JSON`, `CSV`, `SQL INSERT`, `Markdown`).

- [ ] **Step 3: Run translation and TypeScript checks**

Run: `npx --prefix D:\dbvolt vitest run tests/renderer/translations.test.ts; if ($LASTEXITCODE -eq 0) { npx --prefix D:\dbvolt tsc --noEmit -p D:\dbvolt\tsconfig.web.json }`
Expected: PASS with 0 errors

- [ ] **Step 4: Commit**

Run: `git -C D:\dbvolt add src/renderer/src/i18n/translations.ts src/renderer/src/components/SqlPreviewModal.tsx src/renderer/src/components/FkLookupPopover.tsx src/renderer/src/components/CellValueViewerModal.tsx src/renderer/src/components/ResultCellContextMenu.tsx; if ($LASTEXITCODE -eq 0) { git -C D:\dbvolt commit -m "feat(results): add FK lookup picker, cell context menu, JSON value viewer, and i18n keys" }`

---

### Task 5: Virtualized `SmartResultGrid` Integration & Full Studio Verification

**Files:**
- Create: `src/renderer/src/components/SmartResultGrid.tsx`
- Modify: `src/renderer/src/components/StackedResultsPane.tsx`
- Modify: `src/renderer/src/App.tsx`

**Interfaces:**
- Consumes: Tasks 1-4 modules (`result-grid-utils.ts`, `result-edit-mapper.ts`, `result-grid-state-cache.ts`, `FkLookupPopover`, `ResultCellContextMenu`, `CellValueViewerModal`, `SqlPreviewModal`, `ResultExportMenu`)
- Produces: `SmartResultGrid` mounted inside `StackedResultsPane.tsx` + `resultsMaximized` split collapse in `App.tsx`

- [ ] **Step 1: Build `src/renderer/src/components/SmartResultGrid.tsx`**

Implement:
- Header bar: collapse toggle, table/result title, `Showing X of Y rows · ms`, **Quick Filter** input (`useDeferredValue` for large sets), **`Edit Target ▾`** pill (when editable tables exist) or subtle `Read-Only` reason badge, **`Virtual Key ▾`** pill (when active target lacks projected PK), `+ Row` (single-table), `Delete Row`, `Discard`, **`Open Patch SQL`** (opens new `.sql` tab without clearing cache), **`Preview & Apply (N)`**, **Columns Picker**, and `ResultExportMenu` (exports filtered/visible slice).
- Virtualized grid (`@tanstack/react-virtual`): sticky left `#` gutter + sticky pinned columns (cumulative `left` offsets), drag-resize divider + double-click divider `computeFullFitColumnWidth`, click-to-sort (`▲`/`▼`), calm zebra striping, type-aware cell alignment & coloring, `old -> new` staged edit display with `1:N` `pkSignature` sibling sync, double-click inline editor + `FkLookupPopover`, rectangular cell selection (`Shift+Click` / mouse drag + `Ctrl+C` TSV copy), and right-click `ResultCellContextMenu` (including `Fill Selected Cells` prompt and `CellValueViewerModal`).
- Execution & in-memory patching: when `activeTab.hasOpenTransaction` is `true`, execute statements via `window.dbvolt.query.execute({ tabId: activeTab.id, ... })` with `openTransactionNotice`; otherwise use `applyObjectMutationsWithFallback`, then patch `BatchResultSet.rows` via `patchTabResultSet` per `[Builder Call 3]`.
- Excel-style aggregate summary footer (`Count`, `Nulls`, `Sum`, `Avg`, `Min`, `Max` on 2+ selected cells).

- [ ] **Step 2: Wire `SmartResultGrid` into `StackedResultsPane.tsx` and `resultsMaximized` into `App.tsx`**

1. In `StackedResultsPane.tsx`: replace `SingleStackedGrid` with `SmartResultGrid`, add the compact **Maximize / Restore Results** icon button in the pane top bar, and confirm before `F5` / `closeResultTab` when `hasDirtyResultGridForTab` is `true`.
2. In `App.tsx`: when `resultsMaximized && !activeTab.resultsHidden`, hide the top `SqlEditor` pane and give `StackedResultsPane` `100%` of the vertical workspace (`Escape` or clicking Restore returns to split view).

- [ ] **Step 3: Run full TypeScript checks, production Electron build, and full Vitest suite**

Run: `npx --prefix D:\dbvolt tsc --noEmit -p D:\dbvolt\tsconfig.node.json; if ($LASTEXITCODE -eq 0) { npx --prefix D:\dbvolt tsc --noEmit -p D:\dbvolt\tsconfig.web.json }; if ($LASTEXITCODE -eq 0) { npm --prefix D:\dbvolt test }; if ($LASTEXITCODE -eq 0) { npm --prefix D:\dbvolt run build }`
Expected: 0 TypeScript errors, all Vitest suites PASS (including `performance-budget.test.ts` and `translations.test.ts`), and `electron-vite build` exits `0`.

- [ ] **Step 4: Commit**

Run: `git -C D:\dbvolt add src/renderer/src/components/SmartResultGrid.tsx src/renderer/src/components/StackedResultsPane.tsx src/renderer/src/App.tsx; if ($LASTEXITCODE -eq 0) { git -C D:\dbvolt commit -m "feat(results): ship SmartResultGrid with JOIN-aware editing, FK lookup picker, and portable SQL patch" }`
