---
session: "API Review & Browser Tests"
status: closed
opened: 2026-12-10
closed: 2026-12-10
outcome: success

summary: >
  Reviewed the public API for 1.0 and narrowed it in 0.14: the sub-components and pglite internals are no
  longer exported, ignored options are removed, global search is globalSearch everywhere, and core's README
  states what semver covers. A full browser suite (58 specs, Firefox and Chromium) found a pglite data-loss
  bug (saves never reached IndexedDB after a transaction), unreadable date and JSON cells, and a11y gaps,
  all fixed in the published core 0.14.0, pglite 0.10.0 and tanstack-db 0.11.3.

decisions:
  - what: "Stop exporting the 9 sub-components and pglite's internals in 0.14 (RecordPanel stays)"
    why: "The user rejected 'no fleet app uses them' as the test, since a public library may have outside users (1,063 downloads a month). The deciding argument: an export is a semver promise, and these props are GridLite's internal wiring, so documenting them would only freeze them"
    result: "pglite exports 4 names; core exports no sub-components; re-adding one later is a minor"
  - what: "Remove accepted-but-ignored options now, and plan them as 1.x features"
    why: "The user wanted them on the roadmap between 1.0 and 2.0, and a 1.0 type shouldn't promise a no-op. Adding an option later is non-breaking"
    result: "minWidth/maxWidth, presets, sortingMode, tfoot and the bar class names are listed in the roadmap's 1.x features"
  - what: "globalFilter becomes globalSearch everywhere; applyConfig accepts the old key at runtime"
    why: "There were three names for one thing; no fleet app used globalFilter; grid states saved by older versions must still apply"
    result: "GridState.globalSearch, setGlobalSearch(); a regression test covers the old key"
  - what: "Fix PGLite's missing sync in the adapter (durableTransaction), not by avoiding transactions"
    why: "The transactions from #57 prevent interleaved DELETE/INSERT saves; the bug is PGLite 0.5.5 skipping syncToFs while its transaction flag is set, COMMIT included"
    result: "All 3 transaction sites (saveColumnState, deleteView, migrations) sync after commit; tests fail without the fix"
  - what: "Default display of raw values via an exported displayValue(): DATE as YYYY-MM-DD, timestamps in local time, JSON compact"
    why: "Date.toString() (with timezone names) and [object Object] showed in every app that didn't pass a format"
    result: "Used by cells, group labels, the default row detail and the cell menu"
  - what: "Group header rows keep table semantics, with a button carrying aria-expanded inside"
    why: "The same role=button problem R7 fixed for data rows; it was found from the accessibility snapshot"
    result: "The row stays clickable for the mouse; the button handles the keyboard and screen readers"

metrics:
  tests: { core: 393, core_component: 77, pglite: 91, tanstack_db: 60, conformance: 103 }
  e2e: { specs: 58, firefox: "58/58", chromium: "58/58", new: "grid 14, persistence 1, screens +4" }
  api: { core_components_unexported: 9, pglite_exports_before: 17, pglite_exports_after: 4, dead_options_removed: 9, grid_lite_props_documented: "19/19 (was 9)" }
  bugs_found_by_browser: { product: 4, spec_mistakes: 4 }

lessons:
  - title: "PGLite (0.5.5) doesn't sync to IndexedDB/OPFS after transaction()"
    detail: "Queries inside a transaction, and its COMMIT, run with the transaction flag set, so syncToFs is skipped. The writes persist only when a later ordinary query runs. Call db.syncToFs() after every transaction on a persistent database. In-memory tests never show it."
    tag: adapter
  - title: "Debug probes can hide the bug they're probing"
    detail: "Every debug script queried the database (window.__db) before reloading. That query flushed the pending writes, so the scripts passed while the spec failed. The first probe without the query showed the loss, and I'd overlooked its output. Compare probe runs with and without the probe."
    tag: testing
  - title: "A seed with ON CONFLICT DO NOTHING can't prove persistence"
    detail: "The 'data persists' test passed whether or not anything persisted, because the reload re-seeded. Assert on state only the earlier session could have written."
    tag: testing
  - title: "An accessibility snapshot of a real page is a fast audit"
    detail: "One ariaSnapshot() of the main demo surfaced the Date.toString and [object Object] cells, an unnamed select, role=button group rows, an '×' button name and missing aria-expanded, before any spec was written. It's also how the role and label selectors were chosen."
    tag: testing
  - title: "Ask what an export promises, not who uses it"
    detail: "Fleet usage told us removing exports was cheap, not whether it was right. The user pointed out a public library has unknown users. The useful framing for the decision was the semver cost of each export."
    tag: packaging
  - title: "Playwright hangs clicking a very wide table row in Firefox"
    detail: "Clicking a 2040px colspan <tr> inside an overflow wrapper stalls at 'scrolling into view', though the element is visible and stable. Click a child control instead, which matches what a user does."
    tag: testing
  - title: "Line-based deletion of debug code breaks after Prettier reflows it"
    detail: "Prettier spread one-line debug statements over several lines, so deleting lines matching DBG left fragments and syntax errors. Remove debug code with exact Edit calls, or before formatting."
    tag: tooling

artifacts:
  - packages/core/src/lib/index.ts
  - packages/core/src/lib/types.ts
  - packages/core/src/lib/GridLite.svelte
  - packages/core/src/lib/utils/formatters.ts
  - packages/core/src/lib/components/FilterCondition.svelte
  - packages/core/src/lib/components/CellContextMenu.svelte
  - packages/core/src/lib/styles/gridlite.css
  - packages/core/src/tests/r8.svelte.test.ts
  - packages/core/README.md
  - packages/pglite/src/index.ts
  - packages/pglite/src/transaction.ts
  - packages/pglite/src/views.ts
  - packages/pglite/src/migrations.ts
  - packages/demo/src/routes/examples/persistence/+page.svelte
  - packages/e2e/specs/grid.spec.ts
  - packages/e2e/specs/persistence.spec.ts
  - CHANGELOG.md

depends_on:
  - 2026-12-10-issue-65-v1.md
  - 2026-12-09-release-roadmap.md

enables:
  - Cutting 1.0.0 once SIF reports on the record panel (SIF's pending session targets 0.14)
  - The 1.x features listed in the roadmap (minWidth/maxWidth, presets, sortingMode, tfoot, bar classes)
---

# Session: API Review & Browser Tests (CLOSED)

## Problem

**1.0 has two gaps that don't depend on SIF.**

- **No stability promise (criterion 8).** The public API has never been reviewed as a whole, and nothing says what semver will cover. Awkward names, leftover exports and leaked internals are cheap to fix before 1.0 and expensive after.
- **The browser suite only smoke-tests most of the grid.** It drives only the record panel. Filtering, sorting, grouping, the column menus, pagination and saved views are only checked in jsdom, and the R7 run showed jsdom misses layout and real-browser behaviour.

1.0 itself waits on SIF's panel report; SIF is busy with other work.

## Todo

- ✅ Inventory the public surface: every export of core, pglite and tanstack-db; GridLite props; `GridConfig`/`GridFeatures`; `QueryAdapter`; `--gl-*` tokens; `.gridlite-*` classes the docs mention
- ✅ Review it: names, defaults, leftovers, internals that leak, inconsistencies between the two adapters
- ✅ Decide each finding with the user: fix before 1.0 (0.14) or keep
- ✅ Write the stability statement: what semver covers and what it doesn't (README, CHANGELOG)
- ✅ e2e: filtering (FilterBar, operators, AND/OR, the cell menu, value suggestions)
- ✅ e2e: sorting and grouping (SortBar, GroupBar, expand/collapse, aggregates)
- ✅ e2e: columns (menu, hide/show, reorder, resize by mouse and keyboard, rename) and keyboard cell navigation
- ✅ e2e: pagination, global search, and saved views or column layout persisting across a reload (IndexedDB PGLite)
- ✅ Fix what the browser run finds; Firefox and Chromium green (58/58 each)
- ✅ Release the fixes and API changes as 0.14: published 2026-12-10 (core 0.14.0, pglite 0.10.0, tanstack-db 0.11.3)

## Dependencies

- ✅ R7 published (core 0.13.0, pglite 0.9.2, tanstack-db 0.11.2); see `2026-12-10-issue-65-v1.md`
- ✅ `packages/e2e` on the fleet standard, with the browsers in the shared cache (the SSD is back)
- ⏸️ SIF's record-panel report (deferred: it blocks the 1.0 cut, not this session. SIF's pending session targets 0.14)

## API inventory and review

**Surface:**
- core: about 95 root exports;
- 5 subpaths: `types`, `schema`, `adapter`, `builder`, `styles`;
- GridLite: 19 props and 8 instance methods;
- pglite: 17 exports; tanstack-db: 6 exports.

**What the consumers import.** Fleet apps on sgk: compliance, legal and SIF, all on core ^0.10 and pglite ^0.8. Between them they use:
- `GridLite`, `createPGLiteAdapter` and `/styles`;
- the types `QueryAdapter`, `ColumnMetadata`, `ColumnConfig`, `FilterCondition`, `FilterNode`, `GridState`, `SortConfig` and `GroupConfig`;
- `buildQuery` (legal);
- `applyConfig` (compliance and legal: filters, logic, sorting, grouping, visibility, order, pageSize);
- `onRowClick` (SIF).

Nobody imports the sub-components, pglite's internals, the fuzzy or formatter utilities, or `globalFilter`. (`svelte-gridlite-views` is a separate PGLite library and doesn't import sgk.)

**Findings:**
1. **Accepted but never read:**
   - `ColumnConfig.minWidth` and `maxWidth` (the props-api and column-management skills advertise them);
   - `GridConfig.presets`;
   - `GridFeatures.sortingMode`;
   - the `ClassNameMap` keys `tfoot`, `filterBar`, `sortBar` and `groupBar`. There is no `<tfoot>`.
2. **`GridLiteProps` is stale.** It lists 9 of the 19 props, and the component declares its props inline instead of using it.
3. **The sub-components are exported but undocumented:** FilterBar, FilterConditionRow, SortBar, SortCondition, GroupBar, CellContextMenu, ColumnMenu, ColumnPicker and RowDetailModal. They have 6–15 internal props each. Once exported at 1.0, each prop is under semver.
4. **pglite re-exports its internals** ("for advanced usage"): the live stores, `introspectTable`, the migration functions and the standalone view CRUD. Its `LiveQueryState` has the same name as core's but a different shape (`dataTypeID` OIDs instead of `dataType`).
5. **Global search has three names:**
   - `globalSearch`: the feature flag and the descriptors;
   - `defaultGlobalSearch`: config;
   - `globalFilter`: `GridState`, `ApplyConfigOptions` and `setGlobalFilter`.
6. **`ColumnMetadata` is documented as "internal",** but it's public: the consumers import it, and tanstack-db's `columns` option takes it.

**Fine as is:**
- the `QueryAdapter` contract and the descriptors;
- the filter, sort, group and aggregate types;
- the query builder (the adapter-author API; legal uses `buildQuery`);
- the formatters;
- the `--gl-*` tokens.

## Decisions (user, 2026-12-10)

- **Ignored options:** remove them from the types in 0.14, so 1.0 promises nothing that does nothing. They return as 1.x features, which the roadmap lists:
  - `minWidth`/`maxWidth`, which clamp resizing;
  - `presets`;
  - `sortingMode`;
  - a footer (`tfoot`);
  - class names for the bars.
- **Sub-components and pglite internals:** stop exporting them in 0.14. `RecordPanel` stays. The user's point: the test isn't fleet usage, because a public library could have outside users (1,063 core downloads in the last month). The argument that decided it: an export is a semver promise, and these components' props are GridLite's internal wiring. Documenting them would only make the freeze explicit.
- **Global search is `globalSearch` everywhere:**
  - `GridState.globalSearch`;
  - `applyConfig({ globalSearch })`, which still accepts the old `globalFilter` at runtime;
  - `setGlobalSearch()`.
- **Fixed without a decision:** `GridLiteProps` covers every prop, and the component uses it; `ColumnMetadata` loses the "internal" note.

## Browser tests

**New specs:**
- `grid.spec.ts`: 14 tests on the main demo, covering:
  - the filter bar, the cell menu (mouse and Shift+F10) and global search;
  - sorting with `aria-sort`;
  - group and expand;
  - hide, move, rename and resize (keyboard and mouse);
  - arrow-key cells, pagination and page size;
  - date and JSON cells;
  - the row detail modal.
- `persistence.spec.ts`: on the new `/examples/persistence` route (`idb://`), the column layout survives a reload.
- The screens spec covers the new route.

**Result:** 58/58 in Firefox and Chromium.

**What it found:**
1. **pglite: saves never reached IndexedDB until a later query.** PGLite 0.5.5's `transaction()` skips `syncToFs` for the queries inside it and for the COMMIT (they run while its transaction flag is set). Since #57 (0.9.0), `saveColumnState`, `deleteView` and the migrations are transactions, so the last layout change before a reload was lost. Fixed with `durableTransaction()`: a transaction, then `db.syncToFs()`.
   - Tests: 2 call-order tests fail without the fix and pass with it.
   - How it was found: my debug scripts queried the database before reloading, and that flushed the writes. They passed while the spec failed, until a run without the extra query lost the state.
2. **Date cells showed `Date.toString()`** (with timezone names), and **JSONB showed `[object Object]`.** Fixed with `displayValue()`, used in cells, group labels, the default row detail and the cell menu.
3. **Group header rows were `<tr role="button">`** with no `aria-expanded`, the same bug R7 fixed for data rows. They now have a toggle button inside the row.
4. **Missing names:**
   - the page-size select had no accessible name;
   - the filter operator had no name, and the value box was named only by its placeholder;
   - the remove button was named "×";
   - the Filter, Sort and Group toggles had no `aria-expanded`.

**Spec mistakes, not product bugs:**
- the Filter button's name gains a count ("Filter 1");
- filtering from a cell opens the panel itself;
- the search test checked before the search applied;
- the group detail rows are `.gridlite-group-child`.

**Playwright quirk:** clicking the 2040px-wide group `<tr>` hangs while scrolling it into view in Firefox. The spec clicks the toggle instead.

**Known limits, not fixed:**
- Column saves are debounced (300ms) and flushed when the grid is destroyed, but a page reload doesn't destroy it. A change made in the last 300ms before a reload is lost.
- Escape doesn't close the inline filter panel.
