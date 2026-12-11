# DBVolt Phase 5 Design: Flexible Row Limit (Default 100), 10-Row Result Cap, and VS Code-Style Split Editor & Results

**Date:** 2026-12-11
**Status:** Draft (Pending Builder Check & User Approval)
**Selected Approach:** Pendekatan 1 — Dual-Group Focused Split (`Left | Right`) + Auto-Fit 10-Row Result Viewport + Flexible Row Limit (Default `100`)

---

## 1. Intent & Why

User feedback on the Smart Result Grid highlighted three daily ergonomics bottlenecks compared to DBX, DBeaver, and VS Code:

1. **Unbounded or oversized initial fetches (`5,000` rows by default):** Opening/running `SELECT * FROM table` currently fetches up to `5,000` rows by default (`createBlankTab`) and only allows fixed presets (`1000 | 5000 | 50000 | null`). Users want a fast default of **`100` rows** (like DBX/DBeaver) with full freedom to pick presets or enter any custom row limit from either the Query Editor, Result Grid, or Settings.
2. **Result pane consumes too much vertical space (~14–16 rows visible):** When results appear, the static ~54% height split shows 14+ rows and leaves the SQL Editor cramped, or shows empty blank space for tiny results. Normally (`!resultsMaximized`), a Result Grid should display **at most 10 data rows** before showing a vertical scrollbar, and shrink cleanly when fewer than 10 rows exist.
3. **No side-by-side comparison for Queries or Results:** Users want VS Code-style **Split Editor (`Left | Right`)** where each side has its own tab strip, SQL editor, and results pane below it, **plus** the ability to **place Result 1 and Result 2 side-by-side** (both for multi-query scripts returning 2+ result sets and for two Result Tabs).

---

## 2. Goals, Non-Goals, and Constraints

### Goals
- Default query execution `rowLimit` is **`100`** (persisted preference in `SettingsModal` and `localStorage`, editable per-tab and directly from `SmartResultGrid` and `SqlEditor`).
- Support custom arbitrary row limits (`1 .. 1,000,000`) plus `No Limit` (`null`), and extend `ObjectDataGrid` page size with custom input too (keeping its existing `100` default).
- Default (un-maximized) Result Grid viewport displays **up to 10 data rows** cleanly; `<= 10` rows auto-fit tightly without empty void, `> 10` rows cap at 10 rows and scroll vertically; **Maximize Results** still expands to 100% pane height.
- Support **Split Workspace (`Left | Right` Editor Groups)** like VS Code with independent tab strips, active tabs, resizable horizontal divider, and **per-group Results pane** underneath.
- Support **Side-by-Side Results (`Result 1 | Result 2`)** inside a Results pane for both:
  1. Multi-query batches (`result.resultSets.length >= 2`), and
  2. Multi-result tabs (`resultTabs.length >= 2`, e.g., pinned `Result 1` + `Ctrl+\` `Result 2`).
- Maintain full responsive behavior down to `640x450` window size, full `en` + `id` translations with zero em-dashes (`\u2014`), and preserve `SessionManager` transaction pinning & dirty-edit protections.

### Non-Goals / Anti-Goals
- **No recursive N-pane arbitrary dock tree** (no 3+ column splits or nested horizontal-inside-vertical editor trees; max 2 Editor Groups `left | right` and max 2 side-by-side Result Tab slots).
- **No sharing the same `tabId` across two open editors simultaneously** (avoid CodeMirror dual-doc state conflicts and `SessionManager` transaction ownership collisions). Moving/splitting opens or moves distinct tabs cleanly.
- **No new npm dependencies.**

---

## 3. Feature Architecture

### Part A: Flexible Row Limit (Default `100` + Presets + Custom Input)

#### 1. Shared Type & Preferences
- Update `RowLimitOption` in `src/shared/types.ts`:
  ```ts
  export type RowLimitOption = number | null;
  ```
- Extend `SavedUiPreferences` & `WorkspaceState` in `src/renderer/src/store/workspace-store.ts`:
  - Add `defaultRowLimit: RowLimitOption` with initial fallback **`100`** (validates positive integer `>= 1` or `null`, clamped cleanly at `1 .. 1_000_000`).
  - Add `setDefaultRowLimit(limit: RowLimitOption)` action persisted to `dbvolt:ui-preferences`.
  - Update `createBlankTab()` to default `rowLimit: defaultRowLimit` (which is `100` out of the box) instead of hardcoded `5000`.
  - In `SettingsModal.tsx`: add a **Default Query Row Limit** setting section using a reusable `RowLimitControl` (`100`, `200`, `500`, `1,000`, `5,000`, `No Limit`, plus numeric custom input).

#### 2. Reusable `RowLimitControl.tsx`
- Renders a compact dropdown/popover (`height: 26px` / `28px`, theme-aware tokens, container-responsive):
  - **Presets:** `100`, `200`, `500`, `1,000`, `5,000`, `50,000`, `No Limit`.
  - **Custom row input:** Numeric `<input type="number" min={1} max={1000000} />` + `Apply` / `Enter` key at the bottom of the popover so users can type e.g. `25`, `150`, `2500`, `10000` and apply immediately.
  - Note: For `ObjectDataGrid`, reuse the same custom-input pattern for page size (`100`, `200`, `500`, `1,000`, `5,000`, custom `1..50000`, without `No Limit` since `ObjectDataGrid` uses offset/top pagination).

#### 3. Query Editor & Result Grid Integration
- **In `SqlEditor.tsx`:** Replace the fixed 4-item `CustomSelect` row limit dropdown with `RowLimitControl` (`Limit: 100 ▾`).
- **In `SmartResultGrid.tsx`:** Show a compact interactive limit pill (`Limit: 100 ▾`) in the Result toolbar when an `onChangeRowLimit` callback is wired (`StackedResultsPane` provides it for the query tab; when `tab.isRunning` it is disabled).
  - Changing the limit from `SmartResultGrid`:
    1. Checks `hasDirtyResultGridForTab` if mutating — prompts `t.resDirtyOverwriteConfirm` before overwriting staged edits;
    2. Calls `updateTabRowLimit(tabId, nextLimit)`;
    3. Re-runs the query that produced the current `resultTab` (`reRunResultTab(tabId, resultTabId)`) using stored `lastRunRequest` (`sqlToRun`, `selectionStartLine`, `mode`, `overrideTitle`) on `QueryResultTabItem` so the grid immediately refreshes with the requested `100` / `200` / custom rows!
    4. *(Left to builder / fallback)*: if `lastRunRequest` is unavailable (e.g., synthetic/restored result), fall back to `resultSet.executedSql` or `tab.sql`.

---

### Part B: Adaptive 10-Row Result Grid Viewport Height

#### 1. 10-Row Cap Math (`SmartResultGrid.tsx` & `result-grid-utils.ts`)
- Export `MAX_AUTO_RESULT_ROWS = 10` and helper `computeResultViewportMaxHeight(opts)` in `src/shared/result-grid-utils.ts`:
  - `rowHeight` by `fontScale`: `compact: 27`, `default: 30`, `large: 33`, `xlarge: 36`.
  - `headerHeight = 36` (column header height).
  - `scrollbarAllowance = hasHorizontalOverflow ? 9 : 0`.
  - `visibleRows = Math.max(1, Math.min(10, totalDisplayRows))` (`totalDisplayRows = filteredRowIndices.length + stagedDraftInsertCount`; if `0`, use `44px` empty-state min height).
  - **Normal (un-maximized) mode:**
    - Single grid (or each side-by-side grid): viewport `height` / `maxHeight` caps strictly at `headerHeight + 10 * rowHeight + scrollbarAllowance` (~`336px`–`345px` at default font scale), and shrinks down cleanly when `totalDisplayRows < 10` (e.g., 3 rows = `36 + 90` = `126px` + toolbar `34px` + optional footer `26px`).
    - When `totalDisplayRows > 10`: grid stays fixed at **10 rows tall** and shows the vertical scrollbar inside `scrollParentRef`.
  - **Maximized (`resultsMaximized`) mode or User-Dragged Height (`manualResultsHeight`):**
    - `SmartResultGrid` switches to `flex: 1 1 0%; maxHeight: '100%'` so it fills the entire maximized or user-stretched area!

#### 2. Dynamic Editor / Results Split Container
- Per Editor Group (`'left' | 'right'`), track optional `manualEditorRatio: number | null` (initially `null` = **Auto-Fit Results Mode**):
  - **When `manualEditorRatio === null` (Default Auto-Fit Mode) and `!resultsMaximized`:**
    - Editor container: `flex: 1 1 0%; min-height: 150px;`
    - Results container (`StackedResultsPane`): `flex: 0 1 auto; max-height: 62%; overflow: hidden;` with `SmartResultGrid` naturally capped at `<= 10` rows!
    - Result: running a 2-row query keeps the Results panel ultra-compact; running an 827-row query shows **10 rows + vertical scroll** with zero wasted space below the grid and generous editor height above it.
    - While `isSelectedEntryRunning` is `true`, `FullGridSkeleton` defaults `rowCount={6}` so there is no layout jump.
  - **When the user drags the horizontal splitter (`startVerticalResize`):**
    - Sets `manualEditorRatio` (`0.2 .. 0.8`) for that group, and passes `isUserResized` so the grid fills the chosen split height.
    - **Double-clicking the horizontal splitter** resets `manualEditorRatio` back to `null` (Auto-Fit 10 rows).
  - **When `resultsMaximized` is toggled `true` (on that group):**
    - Editor gets `display: none`; Results container gets `flex: 1 1 0%; max-height: 100%` and grid expands to all available height. `Escape` restores split view.

---

### Part C: VS Code-Style Dual-Group Split Workspace (`Left | Right`)

#### 1. Store Model (`workspace-store.ts`)
- Add `EditorGroupId = 'left' | 'right'`.
- Extend `WorkspaceTab` with `groupId?: EditorGroupId` (default `'left'`).
- Add group layout state to `WorkspaceState`:
  - `splitGroupOpen: boolean` (default `false`).
  - `activeGroupId: EditorGroupId` (default `'left'`).
  - `activeTabByGroup: Record<EditorGroupId, string | null>`.
  - `groupSplitRatio: number` (default `0.5`, clamped `0.25 .. 0.75`).
  - `resultsMaximizedByGroup: Record<EditorGroupId, boolean>` (default `{ left: false, right: false }`), with `resultsMaximized` kept synchronized/derived for the active group so existing shortcuts (`Escape`) and props remain compatible!
- **Active Group Focus Invariant:**
  - Whenever `activeGroupId` or `activeTabByGroup[groupId]` changes, `state.activeTabId` is always kept synchronized to `activeTabByGroup[activeGroupId] ?? null`.
  - Consequently, existing store actions (`runActiveQuery`, `triggerPrimarySave`, `formatActiveTabSql`, `updateConnection`, TopBar export, Explorer double-click into focused group) automatically target the currently focused editor group!
- **New / Updated Store Actions:**
  - `setActiveGroup(groupId: EditorGroupId)` — switches focus (`activeGroupId` + `activeTabId`).
  - `setGroupSplitRatio(ratio: number)`
  - `splitEditorRight(sourceTabId?: string)`:
    - Target source tab = `sourceTabId ?? activeTabId`.
    - If `!splitGroupOpen`:
      - If `'left'` group has `>= 2` tabs and a source tab exists: moves `sourceTabId` to `'right'`, picks the nearest neighbor tab as `'left'`'s active tab, opens `splitGroupOpen = true`, focuses `'right'`.
      - If `'left'` group has `<= 1` tab (or no tab): opens `splitGroupOpen = true`, creates a fresh blank Query tab in `'right'` inheriting `sourceTab`'s `connectionId` & `database`, and focuses `'right'`.
    - If `splitGroupOpen` is already `true` and source tab is in `'left'`: moves it to `'right'` (provided `'left'` keeps `>= 1` tab, or opens a blank query if needed; simpler: if `leftTabs.length > 1`, move to `'right'`, else focus `'right'`).
  - `moveTabToGroup(tabId: string, targetGroupId: EditorGroupId)` — moves tab between `'left'` and `'right'`; if the source group becomes `'right'` with 0 tabs, closes `splitGroupOpen = false` and focuses `'left'`; if `'left'` becomes empty while `'right'` has tabs, promotes `'right'` tabs into `'left'` and sets `splitGroupOpen = false`.
  - `duplicateQueryTabToRight(tabId: string)` — creates a clean new Query tab in `'right'` copying `sql`, `connectionId`, `database`, `rowLimit` (never shares `tabId`, `isRunning`, or DB transaction session).
  - `closeSplitGroup()` — merges all `'right'` tabs back onto `'left'` and sets `splitGroupOpen = false`.
  - `setActiveTab(tabId)` — activates the tab inside its own `groupId` AND focuses that `groupId`.
  - `openNewTab(init?: ... & { groupId?: EditorGroupId })` — opens in `init?.groupId ?? activeGroupId`.
  - `openObjectTab` & `openDiagnosticTab` — opens/focuses in `activeGroupId` unless already open in either group (if already open in the other group, focuses that tab's group so duplicate Object Detail tabs aren't created!).
  - `closeTab(tabId)` — when `'right'` reaches 0 tabs after closing, automatically collapses `splitGroupOpen = false` and sets `activeGroupId = 'left'`.
  - `toggleResultsMaximized(groupId?: EditorGroupId)` — toggles maximization on `groupId ?? activeGroupId` and keeps `resultsMaximized` synced with active group.
  - Update `runTabQuery(tabId, opts)` & `runMultiTargetQueryForTab(tabId, opts)` so **`SqlEditor` executes strictly for its own group's `tabId`** — allowing users to run a slow query in `'left'` and run another query in `'right'` concurrently without cross-contamination!

#### 2. Component Plumbing (`App.tsx`, `QueryTabs.tsx`, `SqlEditor.tsx`, `StackedResultsPane.tsx`)
- Extract a focused `<WorkspaceGroupPane groupId="left" | "right" />` component rendered inside `App.tsx`:
  - When `!splitGroupOpen`: renders a single `<WorkspaceGroupPane groupId="left" />`.
  - When `splitGroupOpen`: renders `<WorkspaceGroupPane groupId="left" />`, a draggable 4px vertical splitter (`Double-click` resets `50/50`), and `<WorkspaceGroupPane groupId="right" />`.
  - Each `WorkspaceGroupPane` gets an subtle active-focus top bar highlight (`border-t` or active tab accent) when `activeGroupId === groupId` (especially visible when `splitGroupOpen === true`), and captures `onMouseDownCapture={() => setActiveGroup(groupId)}` so clicking inside either side focuses it naturally.
- `QueryTabs` receives `groupId: EditorGroupId`:
  - Filters `tabs` to `tab.groupId === groupId` (default `'left'`).
  - Right-side controls on the tab strip:
    - **`Split Right` button** (`Columns2` icon, tooltip `Ctrl+Alt+\`) to split/move tab right.
    - When `splitGroupOpen && groupId === 'right'`: **`Merge / Close Split` button** (`X` / `PanelLeftClose`) to collapse `'right'` back into `'left'`.
  - **Tab Right-Click Context Menu** on each tab: `Split Right`, `Move to Left/Right Group`, `Duplicate to Right Group`, `Close Tab`, `Close Others in Group`.
- `SqlEditor` and `StackedResultsPane` each accept `groupId?: EditorGroupId` (defaulting to `activeGroupId` for safety) and resolve `groupTab = activeTabByGroup[groupId]` instead of blindly using global `activeTabId`.

#### 3. Keyboard Shortcuts (`App.tsx`)
- Preserve existing `Ctrl+\` = **Run Query in New Result Tab** (already established & tested).
- Add **`Ctrl+Alt+\`** = **Split Editor Right** (`splitEditorRight()`).
- Add **`Ctrl+1`** / **`Ctrl+2`** = **Focus Left Group / Right Group** (when `splitGroupOpen`).
- `Escape` = restores `resultsMaximizedByGroup[activeGroupId]` when maximized.

---

### Part D: Side-by-Side Split Results (`Result 1 | Result 2`)

Inside `StackedResultsPane.tsx`, both result-level cases work seamlessly inside the same clean UX:

#### 1. State on `WorkspaceTab`
- `resultsLayoutMode?: 'stacked' | 'split'` (default `'stacked'`).
- `splitSecondaryResultTabId?: string | null` (for comparing two `QueryResultTabItem`s side-by-side when `resultTabs.length >= 2`).

#### 2. Header Toggle & Behavior (`StackedResultsPane.tsx`)
- Show a compact segmented/toggle button in the right utility cluster of `StackedResultsPane` whenever `result.resultSets.length >= 2 || resultTabs.length >= 2`:
  - **`Split Results (Side-by-Side)`** (`Columns2` icon).
- **When `resultsLayoutMode === 'split'`:**
  1. **Dual Result Tabs (`splitSecondaryResultTabId` set, e.g., Result 1 on left & Result 2 on right):**
     - `StackedResultsPane` renders two side-by-side result viewports separated by a resizable split handle (`min 25% .. 75%`, double-click resets `50/50`):
       - **Left Sub-Pane:** Displays `activeResultEntry` (`Result 1` + its own grid toolbar & messages switcher).
       - **Right Sub-Pane:** Displays the secondary `ResultTab` (`Result 2`) with a compact header showing a quick selector dropdown to switch which Result Tab appears on the right (`Result 2`, `Result 3`, ...) plus a close-split (`×`) button!
       - If the pane width is `< 560px` (e.g., narrow window + split editor open), automatically stacks cleanly vertically (`flex-col`) so tables stay usable without horizontal crushing!
  2. **Multi-Query Result Sets inside 1 Result Tab (`result.resultSets.length >= 2` and no separate `splitSecondaryResultTabId`):**
     - Displays `result.resultSets` **side-by-side**!
     - Specifically: for `2` result sets, renders Left | Right flex/split panes with a draggable divider (`50/50` default); for `3+` result sets, renders a clean 2-column responsive grid (`grid-cols-1 md:grid-cols-2`).
     - Each `SmartResultGrid` retains its own `Quick Filter`, `Sort`, `JOIN-Aware Edit Target`, `Row Limit`, `Columns`, `Copy`, `Export`, and **10-row adaptive height cap** (`totalGrids` passed appropriately or `gridLayoutMode="split"` so it adapts cleanly).
- **Result Tab Chip Micro-Action:**
  - When `resultTabs.length >= 2`, hovering a Result Tab chip shows a small `Split` (`Columns2`) icon next to `Pin` & `Close`, letting the user pick *any* tab to dock right beside the active Result Tab with 1 click (`toggleSplitResultTab(tabId, rtId)`).

---

## 4. Key Files to Modify / Create

| File | Purpose |
|------|---------|
| `src/shared/types.ts` | Widen `RowLimitOption = number \| null` |
| `src/shared/result-grid-utils.ts` | Add `MAX_AUTO_RESULT_ROWS = 10` & `computeResultViewportMaxHeight` |
| `src/renderer/src/store/workspace-store.ts` | `defaultRowLimit: 100`, custom limit validation, Dual Editor Group state/actions, per-tab execution isolation, Result split state/actions |
| `src/renderer/src/i18n/translations.ts` | EN + ID labels for custom row limit, split editor, split results, merge/move group (zero em-dashes) |
| `src/renderer/src/components/RowLimitControl.tsx` | New reusable preset + custom number input control (`100` default) |
| `src/renderer/src/components/SettingsModal.tsx` | Add Default Query Row Limit preference selector (`100` default + custom) |
| `src/renderer/src/components/SqlEditor.tsx` | Accept `groupId`, use `RowLimitControl`, execute via `runTabQuery(tab.id)` |
| `src/renderer/src/components/ObjectDataGrid.tsx` | Allow custom page size input alongside `100 / 200 / 500 / 1,000` |
| `src/renderer/src/components/SmartResultGrid.tsx` | Enforce 10-row adaptive height cap (`!resultsMaximized && !userStretched`), inline `RowLimitControl`, responsive split grid mode |
| `src/renderer/src/components/StackedResultsPane.tsx` | Side-by-side `Result 1 \| Result 2` split view (for multi-ResultSets and dual Result Tabs) + per-group support |
| `src/renderer/src/components/QueryTabs.tsx` | Group-filtered tab strip, `Split Right` / `Merge Split` buttons, tab right-click context menu |
| `src/renderer/src/components/WorkspaceGroupPane.tsx` | Extracted Editor + Auto-Fit/Manual Split + Results container per Editor Group (`left` / `right`) |
| `src/renderer/src/App.tsx` | Render 1 or 2 `WorkspaceGroupPane`s with draggable divider + `Ctrl+Alt+\`, `Ctrl+1/2`, `Escape` shortcuts |
| `tests/...` | Unit tests for `RowLimit` normalization/default `100`, `computeResultViewportMaxHeight`, Dual Editor Group store transitions, Result Tab split & `reRunResultTab` |

---

## 5. Open Decisions / Items Verified for Builder

1. **Draft Persistence on Restart:** `OpenTabDraft` in `config.sqlite` does not currently store `groupId`; tabs restored after app restart open cleanly in `'left'` (`splitGroupOpen: false`) unless persisted in `localStorage` (`dbvolt:split-layout` optional or fresh `'left'` — left to builder).
2. **`SmartResultGrid` `totalGrids` vs `splitSideBySide`:** When two `ResultSet`s are stacked vertically (`totalGrids > 1` & `stacked`), keep stacked spacing/height compact; when in `splitSideBySide`, each grid sits in its own column and still honors the 10-row height cap before scrolling.
