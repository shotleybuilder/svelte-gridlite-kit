---
session: "API Review & Browser Tests"
status: active
opened: 2026-12-10
---

# Session: API Review & Browser Tests (ACTIVE)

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
- ⬜ e2e: filtering (FilterBar, operators, AND/OR, the cell menu, value suggestions)
- ⬜ e2e: sorting and grouping (SortBar, GroupBar, expand/collapse, aggregates)
- ⬜ e2e: columns (menu, hide/show, reorder, resize by mouse and keyboard, rename) and keyboard cell navigation
- ⬜ e2e: pagination, global search, and saved views or column layout persisting across a reload (IndexedDB PGLite)
- ⬜ Fix what the browser run finds; Firefox and Chromium green
- ⬜ Release the fixes and API changes as 0.14 if there are any

## Dependencies

- ✅ R7 published (core 0.13.0, pglite 0.9.2, tanstack-db 0.11.2); see `2026-12-10-issue-65-v1.md`
- ✅ `packages/e2e` on the fleet standard, with the browsers in the shared cache (the SSD is back)
- ⬜ SIF's record-panel report: doesn't block this session, but blocks the 1.0 cut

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
