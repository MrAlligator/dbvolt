# DBVolt Phase 5: Flexible Row Limit, 10-Row Result Cap, and Split Editor & Results Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Change the default query row limit to `100` with full preset/custom editing (Query toolbar, Result toolbar, Settings, and Object Data Grid), cap un-maximized Result Grids to at most 10 visible data rows before vertical scrolling with auto-fit container sizing, and add VS Code-style Left|Right Split Editor Groups (each with its own tabs and results) plus Side-by-Side Split Results (`Result 1 | Result 2`).

**Architecture:** Extend `RowLimitOption` cleanly to `number | null` backed by a pure validation module (`src/shared/row-limit.ts`) and viewport height helper (`src/shared/result-grid-utils.ts`). Partition `WorkspaceTab` rendering into `left` and `right` Editor Groups via `activeTabByGroup` while keeping `activeTabId` derived from the focused group (`activeGroupId`) so existing single-active-tab callers stay intact, and add `splitResultTabId` + `resultsLayoutMode` inside `StackedResultsPane` for side-by-side result grids.

**Tech Stack:** Electron 35, React 19, TypeScript, Zustand, Tailwind CSS 4, CodeMirror 6, `@tanstack/react-virtual`, Lucide icons, Vitest.

**Spec:** [docs/superpowers/specs/2026-12-11-dbvolt-split-panes-and-result-cap-design.md](file:///D:/dbvolt/docs/superpowers/specs/2026-12-11-dbvolt-split-panes-and-result-cap-design.md)

## Global Constraints

- All commands run via `D:\dbvolt` in PowerShell 5.1 (`;` + `$LASTEXITCODE`, never `&&`).
- No new npm dependencies.
- Keep `translations.ts` 100% EN + ID parity with **zero Unicode em-dashes (`\u2014`)** (enforced by `tests/renderer/translations.test.ts`).
- Preserve existing `Ctrl+\` ("Run in New Result Tab"); bind **`Ctrl+Alt+\`** for Split Editor Right and **`Ctrl+1` / `Ctrl+2`** for focusing Left / Right group.
- Never share a single `tabId` across two open editors simultaneously (prevents CodeMirror document and `SessionManager` transaction collisions).
- Keep all toolbars and split panes container-responsive down to `640x450` minimum window bounds.

## Review Focus

- Custom row limit edge cases (`0`, `-5`, `NaN`, `10000000`, blank string on Blur/Enter) — normalized safely to valid `[1, 1_000_000]` or `null` without corrupting `localStorage` preferences.
- Changing limit from Result Grid toolbar while unsaved staged edits exist — must check `hasDirtyResultGridForTab` and prompt `resDirtyOverwriteConfirm` before replacing rows.
- Horizontal scrollbar clipping row 10 when `totalTableWidth > viewportWidth` — viewport height calculation must include `scrollbarAllowance` (`9px`) so all 10 rows remain unobstructed.
- Closing the last tab in `'right'` group or moving `'left'`'s only tab to `'right'` — must never strand `activeTabId = null` while tabs still exist or leave an empty split group dangling.
- Side-by-side results in a narrow viewport (`< 560px`, e.g. narrow window + Split Editor open) — must automatically fall back to vertical stacking so neither grid becomes unusable.

---

### Task 1: Flexible Row Limit (`100` Default, Validation, Custom Control, & Settings)

**Files:**
- Create: `src/shared/row-limit.ts`
- Create: `src/renderer/src/components/RowLimitControl.tsx`
- Create: `tests/shared/row-limit.test.ts`
- Modify: `src/shared/types.ts:13`
- Modify: `src/renderer/src/i18n/translations.ts`
- Modify: `src/renderer/src/store/workspace-store.ts`
- Modify: `src/renderer/src/components/SettingsModal.tsx`
- Modify: `src/renderer/src/components/SqlEditor.tsx`
- Modify: `src/renderer/src/components/ObjectDataGrid.tsx`
- Modify: `tests/renderer/workspace-store.test.ts:105-120`

**Interfaces:**
- Produces in `src/shared/types.ts`: `export type RowLimitOption = number | null;`
- Produces in `src/shared/row-limit.ts`: `DEFAULT_QUERY_ROW_LIMIT = 100`, `MAX_CUSTOM_ROW_LIMIT = 1_000_000`, `QUERY_ROW_LIMIT_PRESETS`, `OBJECT_PAGE_SIZE_PRESETS`, `normalizeRowLimit(raw: unknown, fallback?: RowLimitOption, opts?: { allowNull?: boolean; max?: number }): RowLimitOption`
- Produces in `src/renderer/src/store/workspace-store.ts`: `defaultRowLimit: RowLimitOption`, `setDefaultRowLimit(limit: RowLimitOption): void`
- Produces `RowLimitControl` props: `{ value: RowLimitOption; presets?: number[]; allowNoLimit?: boolean; maxLimit?: number; disabled?: boolean; compact?: boolean; align?: 'left' | 'right'; openUpward?: boolean; labelPrefix?: string; rowsUnit: string; noLimitLabel: string; customPlaceholder: string; applyLabel: string; ariaLabel: string; onChange: (next: RowLimitOption) => void }`

- [ ] **Step 1: Write failing tests for row limit normalization and `100` default**

Create `tests/shared/row-limit.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUERY_ROW_LIMIT,
  MAX_CUSTOM_ROW_LIMIT,
  normalizeRowLimit,
} from '../../src/shared/row-limit';

describe('row-limit helpers', () => {
  it('defaults query row limit to 100 and validates integer bounds + null', () => {
    expect(DEFAULT_QUERY_ROW_LIMIT).toBe(100);
    expect(normalizeRowLimit(250)).toBe(250);
    expect(normalizeRowLimit('500')).toBe(500);
    expect(normalizeRowLimit(null)).toBeNull();
    expect(normalizeRowLimit(0)).toBe(100);
    expect(normalizeRowLimit(-12)).toBe(100);
    expect(normalizeRowLimit('abc')).toBe(100);
    expect(normalizeRowLimit(9999999)).toBe(MAX_CUSTOM_ROW_LIMIT);
    expect(normalizeRowLimit(null, 100, { allowNull: false })).toBe(100);
  });
});
```
And update `tests/renderer/workspace-store.test.ts:105-112` to assert `expect(activeTab.rowLimit).toBe(100)` and add test:
```ts
it('persists defaultRowLimit changes via setDefaultRowLimit and inherits them on openNewTab', async () => {
  const store = createWorkspaceStore(harness.api);
  await store.getState().bootstrap();
  expect(store.getState().defaultRowLimit).toBe(100);
  store.getState().setDefaultRowLimit(250);
  expect(store.getState().defaultRowLimit).toBe(250);
  const tabId = store.getState().openNewTab();
  expect(store.getState().tabs.find((t) => t.id === tabId)?.rowLimit).toBe(250);
  store.getState().setDefaultRowLimit(null);
  const tabId2 = store.getState().openNewTab();
  expect(store.getState().tabs.find((t) => t.id === tabId2)?.rowLimit).toBeNull();
});
```

- [ ] **Step 2: Run tests to verify failure (RED)**

Run: `npx --prefix D:\dbvolt vitest run tests/shared/row-limit.test.ts tests/renderer/workspace-store.test.ts`
Expected: FAIL (`Cannot find module '../../src/shared/row-limit'` and `expected 5000 to be 100`).

- [ ] **Step 3: Implement `src/shared/types.ts`, `src/shared/row-limit.ts`, and `workspace-store.ts` default `100` preference**

- Update `src/shared/types.ts` line 13 to `export type RowLimitOption = number | null;`.
- Implement `src/shared/row-limit.ts` with `DEFAULT_QUERY_ROW_LIMIT = 100`, `MAX_CUSTOM_ROW_LIMIT = 1_000_000`, `QUERY_ROW_LIMIT_PRESETS = [100, 200, 500, 1000, 5000, 50000]`, `OBJECT_PAGE_SIZE_PRESETS = [100, 200, 500, 1000, 5000]`, and `normalizeRowLimit()`.
- Update `SavedUiPreferences`, `readSavedUiPreferences`, `createBlankTab`, and `updateTabRowLimit` in `src/renderer/src/store/workspace-store.ts` to persist `defaultRowLimit` (`100` fallback), initialize new query tabs from `get().defaultRowLimit`, and clamp custom `rowLimit` updates via `normalizeRowLimit`.

- [ ] **Step 4: Build `RowLimitControl.tsx`, add EN/ID translations, and wire into `SettingsModal.tsx`, `SqlEditor.tsx`, & `ObjectDataGrid.tsx`**

- Add EN + ID strings (no `\u2014`) in `src/renderer/src/i18n/translations.ts` for custom row limit input (`Custom...`, `Apply`, `Default Query Row Limit` section in Settings, plus upcoming split editor & split results labels).
- Create `src/renderer/src/components/RowLimitControl.tsx` using a theme-aware portal/dropdown with preset buttons, checkmark indicator, optional `No Limit`, and custom `<input type="number" min={1}>` + Apply button (`Enter` commits).
- Wire `RowLimitControl` into `SqlEditor.tsx` (replacing fixed 4-item `CustomSelect`), `SettingsModal.tsx` (Default Query Row Limit), and `ObjectDataGrid.tsx` footer (`allowNoLimit={false}`, `maxLimit={50000}`, presets `OBJECT_PAGE_SIZE_PRESETS`).

- [ ] **Step 5: Run tests & commit**

Run: `npx --prefix D:\dbvolt vitest run tests/shared/row-limit.test.ts tests/renderer/workspace-store.test.ts tests/renderer/translations.test.ts`
Expected: PASS.
Commit: `feat(limit): default query row limit to 100 with custom presets across editor, settings, and object grid`

---

### Task 2: Adaptive 10-Row Result Grid Viewport Height & Result Toolbar Row Limit Re-Run

**Files:**
- Modify: `src/shared/result-grid-utils.ts`
- Modify: `src/renderer/src/store/workspace-store.ts` (`QueryResultTabItem.lastRunRequest`, `reRunResultTab`)
- Modify: `src/renderer/src/components/SmartResultGrid.tsx`
- Modify: `src/renderer/src/components/StackedResultsPane.tsx`
- Modify: `tests/shared/result-grid-utils.test.ts`
- Modify: `tests/renderer/workspace-store.test.ts`

**Interfaces:**
- Consumes: `normalizeRowLimit`, `RowLimitControl` (Task 1)
- Produces in `src/shared/result-grid-utils.ts`: `MAX_AUTO_RESULT_ROWS = 10`, `getResultRowHeight(fontScale: UiFontScale): number`, `computeResultViewportHeight(opts: { rowCount: number; fontScale: UiFontScale; hasHorizontalOverflow: boolean; headerHeight?: number }): { viewportHeightPx: number; cappedAtMaxRows: boolean }`
- Produces in `workspace-store.ts`: `reRunResultTab(tabId: string, resultTabId?: string | null): Promise<void>`

- [ ] **Step 1: Write failing tests for 10-row viewport cap math and `reRunResultTab`**

Add to `tests/shared/result-grid-utils.test.ts`:
```ts
it('caps adaptive result viewport height at 10 data rows while shrinking tightly for smaller results', () => {
  const zero = computeResultViewportHeight({ rowCount: 0, fontScale: 'default', hasHorizontalOverflow: false });
  const three = computeResultViewportHeight({ rowCount: 3, fontScale: 'default', hasHorizontalOverflow: false });
  const ten = computeResultViewportHeight({ rowCount: 10, fontScale: 'default', hasHorizontalOverflow: false });
  const fiveHundred = computeResultViewportHeight({ rowCount: 500, fontScale: 'default', hasHorizontalOverflow: true });

  expect(three.cappedAtMaxRows).toBe(false);
  expect(three.viewportHeightPx).toBe(36 + 3 * 30);
  expect(ten.viewportHeightPx).toBe(36 + 10 * 30);
  expect(fiveHundred.cappedAtMaxRows).toBe(true);
  expect(fiveHundred.viewportHeightPx).toBe(36 + 10 * 30 + 9);
  expect(zero.viewportHeightPx).toBeGreaterThanOrEqual(72);
});
```
Add to `tests/renderer/workspace-store.test.ts`:
```ts
it('updates rowLimit and re-runs the exact SQL batch when reRunResultTab is invoked', async () => {
  const store = createWorkspaceStore(harness.api);
  await store.getState().bootstrap();
  const tabId = store.getState().openNewTab({ sql: 'SELECT * FROM dbo.Orders;\nSELECT 1;' });
  store.getState().updateTabSelection(tabId, { from: 0, to: 25 });
  await store.getState().runActiveQuery();
  expect(harness.executedRequests[0].rowLimit).toBe(100);

  store.getState().updateTabRowLimit(tabId, 250);
  await store.getState().reRunResultTab(tabId, store.getState().tabs[0].activeResultTabId);
  expect(harness.executedRequests[1].sql).toBe('SELECT * FROM dbo.Orders;');
  expect(harness.executedRequests[1].rowLimit).toBe(250);
});
```

- [ ] **Step 2: Run tests to verify failure (RED)**

Run: `npx --prefix D:\dbvolt vitest run tests/shared/result-grid-utils.test.ts tests/renderer/workspace-store.test.ts`
Expected: FAIL (`computeResultViewportHeight` and `reRunResultTab` not defined).

- [ ] **Step 3: Implement `computeResultViewportHeight` and `reRunResultTab`**

- Add `MAX_AUTO_RESULT_ROWS = 10`, `getResultRowHeight`, and `computeResultViewportHeight` to `src/shared/result-grid-utils.ts`.
- Store `lastRunRequest?: { sql: string; selectionStartLine: number; title?: string }` on `QueryResultTabItem` inside `runTabQuery` and implement `reRunResultTab(tabId, resultTabId)` in `workspace-store.ts`.

- [ ] **Step 4: Wire adaptive 10-row viewport height & inline `RowLimitControl` in `SmartResultGrid.tsx` and `StackedResultsPane.tsx`**

- Pass `resultsMaximized` + `isUserResized` (initially `false`, plus `rowLimit`, `isRunning`, `onChangeRowLimit`) into `SmartResultGrid`.
- When `!resultsMaximized && !isUserResized && !collapsed`: constrain `scrollParentRef` `height` / `maxHeight` via `computeResultViewportHeight({ rowCount: filteredRowIndices.length + (isSingleTableQuery ? stagedInserts.length : 0), fontScale, hasHorizontalOverflow })`. When `resultsMaximized` or `isUserResized`, fill `100%` (`flex: 1 1 0%`).
- Render `RowLimitControl` cleanly in `SmartResultGrid` toolbar (`onChangeRowLimit`: dirty confirmation if staged edits exist -> `updateTabRowLimit(tabId, next)` -> `void reRunResultTab(tabId, resultTabId)`).
- Set `FullGridSkeleton` `rowCount={6}` during loading in `StackedResultsPane.tsx`.

- [ ] **Step 5: Run tests & commit**

Run: `npx --prefix D:\dbvolt vitest run tests/shared/result-grid-utils.test.ts tests/renderer/workspace-store.test.ts`
Expected: PASS.
Commit: `feat(results): cap un-maximized result grid at 10 visible rows and add inline row limit control`

---

### Task 3: VS Code-Style Dual-Group Split Workspace (`Left | Right` Editor Groups + Auto-Fit Results)

**Files:**
- Create: `src/renderer/src/components/WorkspaceGroupPane.tsx`
- Modify: `src/renderer/src/store/workspace-store.ts`
- Modify: `src/renderer/src/components/QueryTabs.tsx`
- Modify: `src/renderer/src/components/SqlEditor.tsx`
- Modify: `src/renderer/src/components/StackedResultsPane.tsx`
- Modify: `src/renderer/src/App.tsx`
- Modify: `tests/renderer/workspace-store.test.ts`

**Interfaces:**
- Produces in `workspace-store.ts`: `EditorGroupId = 'left' | 'right'`, `WorkspaceTab.groupId?: EditorGroupId`, `splitGroupOpen: boolean`, `activeGroupId: EditorGroupId`, `activeTabByGroup: Record<EditorGroupId, string | null>`, `groupSplitRatio: number`, `resultsMaximizedByGroup: Record<EditorGroupId, boolean>`, `setActiveGroup(groupId)`, `setGroupSplitRatio(ratio)`, `splitEditorRight(sourceTabId?)`, `moveTabToGroup(tabId, targetGroupId)`, `duplicateQueryTabToRight(tabId)`, `closeSplitGroup()`, `runTabQuery(tabId, opts?)`, `runMultiTargetQueryForTab(tabId, opts)`
- Updates components: `QueryTabs({ groupId })`, `SqlEditor({ groupId })`, `StackedResultsPane({ groupId })`

- [ ] **Step 1: Write failing tests for Dual-Group Split Workspace state & per-tab concurrent execution**

Add to `tests/renderer/workspace-store.test.ts`:
```ts
it('splits editor right with move or companion blank tab, maintains activeTabId focus sync, and auto-closes split when right empties', async () => {
  const store = createWorkspaceStore(harness.api);
  await store.getState().bootstrap();

  const tab1 = store.getState().openNewTab({ title: 'Q1' });
  store.getState().splitEditorRight(tab1);
  expect(store.getState().splitGroupOpen).toBe(true);
  expect(store.getState().tabs).toHaveLength(2);
  expect(store.getState().activeGroupId).toBe('right');
  const rightTab = store.getState().activeTabByGroup.right!;
  expect(rightTab).not.toBe(tab1);
  expect(store.getState().activeTabId).toBe(rightTab);

  // Moving left's tab while both sides have tabs vs closing right tab collapses split cleanly
  await store.getState().closeTab(rightTab);
  expect(store.getState().splitGroupOpen).toBe(false);
  expect(store.getState().activeGroupId).toBe('left');
  expect(store.getState().activeTabId).toBe(tab1);
});

it('executes left and right group queries against their explicit tabIds independently', async () => {
  const store = createWorkspaceStore(harness.api);
  await store.getState().bootstrap();

  const leftId = store.getState().openNewTab({ sql: 'SELECT 111;' });
  store.getState().splitEditorRight(leftId);
  const rightId = store.getState().activeTabByGroup.right!;
  store.getState().updateTabSql(rightId, 'SELECT 222;');

  // Even while right is focused, running leftId targets SELECT 111
  await store.getState().runTabQuery(leftId);
  expect(harness.executedRequests[0].tabId).toBe(leftId);
  expect(harness.executedRequests[0].sql).toBe('SELECT 111;');
});
```

- [ ] **Step 2: Run test to verify failure (RED)**

Run: `npx --prefix D:\dbvolt vitest run tests/renderer/workspace-store.test.ts`
Expected: FAIL (`splitEditorRight` / `runTabQuery` not defined).

- [ ] **Step 3: Implement Dual-Group state and actions in `workspace-store.ts`**

- Add `EditorGroupId`, `splitGroupOpen`, `activeGroupId`, `activeTabByGroup`, `groupSplitRatio`, `resultsMaximizedByGroup`, and keep `activeTabId === activeTabByGroup[activeGroupId]` + `resultsMaximized === resultsMaximizedByGroup[activeGroupId]` in sync across all tab lifecycle mutations (`bootstrap`, `openNewTab`, `openObjectTab`, `openDiagnosticTab`, `setActiveTab`, `closeTab`, `splitEditorRight`, `moveTabToGroup`, `duplicateQueryTabToRight`, `closeSplitGroup`, `toggleResultsMaximized`).
- Refactor `runActiveQuery` / `runMultiTargetQuery` to delegate cleanly to `runTabQuery(tabId, opts)` and `runMultiTargetQueryForTab(tabId, opts)`.

- [ ] **Step 4: Build `WorkspaceGroupPane.tsx` and update `QueryTabs.tsx`, `SqlEditor.tsx`, `StackedResultsPane.tsx`, & `App.tsx`**

- Extract `<WorkspaceGroupPane groupId="left" | "right" />` with:
  - Subtle focus indicator when `splitGroupOpen` is true and `onMouseDownCapture={() => setActiveGroup(groupId)}`.
  - Default **Auto-Fit Results Mode** (`manualEditorRatio === null`): `<SqlEditor />` has `flex: 1 1 0%; min-height: 150px;` and `<StackedResultsPane />` has `flex: 0 1 auto; max-height: 62%;` so 10-row grids fit tightly without empty bottom void; dragging the splitter sets `manualEditorRatio` (`0.2..0.8`), double-clicking resets to `null`.
- Update `QueryTabs.tsx` (`groupId` prop, `Split Right` icon button `Ctrl+Alt+\`, `Close Split` on right group, right-click tab context menu with Split/Move/Duplicate/Close).
- Update `SqlEditor.tsx` & `StackedResultsPane.tsx` to read their own `groupId` tab (`activeTabByGroup[groupId]`) and call `runTabQuery(activeTab.id)` / `runMultiTargetQueryForTab(activeTab.id)`.
- Update `App.tsx` to render `<WorkspaceGroupPane groupId="left" />` (+ draggable divider + `<WorkspaceGroupPane groupId="right" />` when `splitGroupOpen`), plus `Ctrl+Alt+\`, `Ctrl+1`, `Ctrl+2` shortcuts.

- [ ] **Step 5: Run tests & typecheck, then commit**

Run: `npx --prefix D:\dbvolt tsc --noEmit -p D:\dbvolt\tsconfig.web.json; if ($LASTEXITCODE -eq 0) { npx --prefix D:\dbvolt vitest run tests/renderer/workspace-store.test.ts }`
Expected: PASS.
Commit: `feat(workspace): add VS Code-style dual-group split editor with independent results and auto-fit 10-row split`

---

### Task 4: Side-by-Side Split Results (`Result 1 | Result 2`) in `StackedResultsPane`

**Files:**
- Modify: `src/renderer/src/store/workspace-store.ts` (`resultsLayoutMode`, `splitSecondaryResultTabId`, `setTabResultsLayoutMode`, `toggleSplitResultTab`)
- Modify: `src/renderer/src/components/StackedResultsPane.tsx`
- Modify: `src/renderer/src/components/SmartResultGrid.tsx` (`splitColumnMode?: boolean`)
- Modify: `tests/renderer/workspace-store.test.ts`

**Interfaces:**
- Consumes: `useElementWidth`, `WorkspaceGroupPane` (`groupId`), `SmartResultGrid` (Tasks 1–3)
- Produces in `workspace-store.ts`: `WorkspaceTab.resultsLayoutMode?: 'stacked' | 'split'`, `WorkspaceTab.splitSecondaryResultTabId?: string | null`, `setTabResultsLayoutMode(tabId: string, mode: 'stacked' | 'split'): void`, `toggleSplitResultTab(tabId: string, targetResultTabId?: string | null): void`

- [ ] **Step 1: Write failing tests for Side-by-Side Result Tabs & Multi-ResultSet layout toggles**

Add to `tests/renderer/workspace-store.test.ts`:
```ts
it('toggles side-by-side results layout and secondary result tab selection safely across closes', async () => {
  const store = createWorkspaceStore(harness.api);
  await store.getState().bootstrap();
  const tabId = store.getState().openNewTab({ sql: 'SELECT 1; SELECT 2;' });

  await store.getState().runTabQuery(tabId);
  const rt1 = store.getState().tabs[0].activeResultTabId!;
  await store.getState().runTabQuery(tabId, { inNewResultTab: true });
  const rt2 = store.getState().tabs[0].activeResultTabId!;

  expect(rt1).not.toBe(rt2);
  store.getState().toggleSplitResultTab(tabId, rt1);
  let tab = store.getState().tabs.find((t) => t.id === tabId)!;
  expect(tab.resultsLayoutMode).toBe('split');
  expect(tab.splitSecondaryResultTabId).toBe(rt1);

  // Closing the secondary result tab automatically exits stale split pointer
  store.getState().closeResultTab(tabId, rt1);
  tab = store.getState().tabs.find((t) => t.id === tabId)!;
  expect(tab.splitSecondaryResultTabId).toBeNull();
});
```

- [ ] **Step 2: Run test to verify failure (RED)**

Run: `npx --prefix D:\dbvolt vitest run tests/renderer/workspace-store.test.ts`
Expected: FAIL (`toggleSplitResultTab` not defined).

- [ ] **Step 3: Implement `setTabResultsLayoutMode` & `toggleSplitResultTab` in `workspace-store.ts`**

- Implement `setTabResultsLayoutMode` & `toggleSplitResultTab` (ensuring `splitSecondaryResultTabId` can never point to `activeResultTabId` or a closed result tab).
- Clean up stale `splitSecondaryResultTabId` inside `closeResultTab` and `setActiveResultTab` (if user clicks the right-split tab to focus left, swap cleanly to another remaining tab or clear when none left).

- [ ] **Step 4: Render side-by-side Result 1 | Result 2 panes in `StackedResultsPane.tsx` & `SmartResultGrid.tsx`**

- In `StackedResultsPane.tsx` header: when `result.resultSets.length >= 2 || resultTabs.length >= 2`, show the **`Side-by-Side / Stacked`** layout button (`Columns2` / `Rows2` icon) + on hover over Result Tab chips show a quick split-side icon when `resultTabs.length >= 2`.
- When `resultsLayoutMode === 'split'` AND pane width `>= 560px`:
  - **Dual Result Tab Mode** (when `splitSecondaryResultTab` resolves to another `QueryResultTabItem`): render Left Sub-Pane (`activeResultEntry`) + draggable divider + Right Sub-Pane (`splitSecondaryResultTab` with compact header switcher to pick any other Result Tab + close-split `×`).
  - **Multi-ResultSet Side-by-Side Mode** (when `result.resultSets.length >= 2` and no separate secondary ResultTab): for `2` result sets render Left | Right resizable split (`50/50` default); for `3+` render `grid-cols-2` responsive columns.
  - When pane width `< 560px`, automatically stack vertically (`flex-col`) so tables stay legible.
- Update `SmartResultGrid.tsx` to honor `splitColumnMode` (disables single-grid `2-column` compression, retains the 10-row viewport height cap, right-border/clean separation).

- [ ] **Step 5: Run full TypeScript check, Vitest suite, & production build, then commit**

Run:
`npx --prefix D:\dbvolt tsc --noEmit -p D:\dbvolt\tsconfig.node.json; if ($LASTEXITCODE -eq 0) { npx --prefix D:\dbvolt tsc --noEmit -p D:\dbvolt\tsconfig.web.json }; if ($LASTEXITCODE -eq 0) { npm --prefix D:\dbvolt test }; if ($LASTEXITCODE -eq 0) { npm --prefix D:\dbvolt run build }`
Expected: 0 TS errors, all test files pass, build exits `0`.
Commit: `feat(results): support side-by-side split layout for multi-query result sets and dual result tabs`
