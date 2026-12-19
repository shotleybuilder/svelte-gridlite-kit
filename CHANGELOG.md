# Changelog

## adapter-http 0.1.0, http-conformance 0.1.0 — 2026-12-19

The HTTP adapter (#70): the grid can query a server instead of holding the table. Saved views and column state stay in the browser, in a svelte-gridlite-views `ViewStorage`.

### Added

- **`@shotleybuilder/gridlite-adapter-http`** (new):
  - sends each grid query as `GET {base}/{kind}?d=<base64url descriptor>`, with in-flight dedupe, an LRU, single-shot handles and `refresh()`;
  - `createHttpAdapter({ baseUrl, storage })` is a full `QueryAdapter`: saved views and column state delegate to `storage`, a svelte-gridlite-views `ViewStorage` such as `pgliteViewStorage(db)` or `localStorageViewStorage()`. Over `pgliteViewStorage` it returns what the PGLite adapter would;
  - `createHttpQueryClient({ baseUrl })` is the query half alone, for code that never saves;
  - `./server` is a Fetch API reference handler over any `QueryAdapter`, with ETag/304, a page-size cap and coded 400s;
  - the protocol is in its README.
- **`@shotleybuilder/gridlite-http-conformance`** (new): the `gridlite-http-conformance` CLI checks a server against the protocol. It ships `fixture.sql` and `expected.json` (generated from PGLite).

### Affected packages

- `@shotleybuilder/gridlite-adapter-http` 0.1.0 (new): peers core `^1.0.0-rc.1` and `@shotleybuilder/svelte-gridlite-views` `^0.4.0`.
- `@shotleybuilder/gridlite-http-conformance` 0.1.0 (new): depends on adapter-http `^0.1.0`; peers core `^1.0.0-rc.1`.

Publish adapter-http first, both with `--tag next`, alongside core 1.0.0-rc.1.

### Migration

None required: both packages are new.

## core 1.0.0-rc.1, pglite 0.10.2, tanstack-db 0.11.5 — 2026-12-18

Typed query errors (#70): every adapter now rejects a bad query with the same error code, which the conformance suite compares. This is groundwork for the HTTP adapter, whose server answers with the same codes. Results of valid queries don't change.

### Added

- **`GridLiteQueryError`** (core, new export `./errors`, also from the root):
  - an `Error` with a `code`: `unknown_column`, `unknown_operator`, `invalid_descriptor`, `unsupported`, `page_size_too_large` or `descriptor_too_large`;
  - `isGridLiteQueryError` and `QUERY_ERROR_CODES` are exported too.

  The query builder throws it for every rejected query; adapter set-up errors (bad table or source) stay plain `Error`s.

### Changed

- **pglite:**
  - `getNumericRange` rejects a column outside the allowlist with `unknown_column`. It returned `null` before, unlike `getDistinctValues` and the TanStack DB adapter.
  - Postgres data exceptions (SQLSTATE class 22, e.g. `"abc"` in a number filter) reject with `invalid_descriptor` instead of the raw Postgres error.
- **tanstack-db:**
  - its query errors are `GridLiteQueryError`s with the same codes;
  - `getDistinctValues` and `getNumericRange` reject an unknown column with `unknown_column` (they threw a plain `Error`).

Error messages are unchanged apart from the Postgres ones' type.

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 1.0.0-rc.0 → 1.0.0-rc.1.
- `@shotleybuilder/gridlite-adapter-pglite` 0.10.1 → 0.10.2 (peer `^1.0.0-rc.1`, for `./errors`).
- `@shotleybuilder/gridlite-adapter-tanstack-db` 0.11.4 → 0.11.5 (peer `^1.0.0-rc.1`, for `./errors`).

Publish core first, all three with `--tag next`, so `latest` stays on core 0.14.0, pglite 0.10.0 and tanstack-db 0.11.3.

### Migration

- Code that matched error messages can match `err.code` (or `isGridLiteQueryError(err)`) instead.
- pglite: if you relied on `getNumericRange` returning `null` for an unknown column, catch the error or check `getAllowedColumns()` first.
- Update core and the adapters together: pglite 0.10.2 and tanstack-db 0.11.5 need core 1.0.0-rc.1.

## core 1.0.0-rc.0, pglite 0.10.1, tanstack-db 0.11.4 — 2026-12-10

The 1.0 release candidate: fixes from SIF's adoption report (core 0.10 → 0.14, the record panel on two grids). Nothing changes in the adapter contract or in results.

### Changed

- **Setting `detailRowId` from the app reports `onDetailChange` with reason `'set'`.** A deep link, or the app opening or closing the panel through the binding, changed the open row silently, so apps had to watch `detailRowId` with an effect as well as handle the event. Now one handler sees every change. `'open'`, `'navigate'` and `'close'` stay for user actions, which pass `canChangeDetail` first; `'set'` isn't guarded. `row` is null when the row isn't on screen yet.
- **`onRowClick` waits for `canChangeDetail`.** With row detail on, clicking a row (or pressing Enter on a cell) called `onRowClick` at once, even when the guard then refused, so an app loading detail there loaded the wrong row. It now runs after the change is allowed, and not at all on a refusal. Clicking the row that's already open isn't guarded and calls it as before. Without row detail nothing changes.

### Fixed

- **Demo: the record-panel example dropped its own `?ticket=` deep link.** Its URL-sync effect ran before the link was read. It now starts `detailRowId` from the URL.

### Docs

- The record panel is an `<aside>`, a complementary landmark named by `detailLabel`: find it in tests with `getByRole('complementary', { name })`, not `region` (README, recipes skill).

### Migration from 0.14

- If you handle `onDetailChange` with a `switch` on `reason`, handle `'set'` (or ignore it). If you watched `detailRowId` in an effect only to catch deep links, the event now covers it.
- If your `onRowClick` assumed it ran before `canChangeDetail`, it now runs after, and only when allowed.

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.14.0 → 1.0.0-rc.0.
- `@shotleybuilder/gridlite-adapter-pglite` 0.10.0 → 0.10.1 (peer `^1.0.0-rc.0`; no code changes).
- `@shotleybuilder/gridlite-adapter-tanstack-db` 0.11.3 → 0.11.4 (peer `^1.0.0-rc.0`; no code changes).

Publish core first. Publish all three with `--tag next`, so `latest` stays on core 0.14.0, pglite 0.10.0 and tanstack-db 0.11.3 until 1.0.0. The adapters' peer `^1.0.0-rc.0` covers the release candidates and every 1.x, so 1.0.0 won't need new adapter releases.

## core 0.14.0, pglite 0.10.0, tanstack-db 0.11.3 — 2026-12-10

The 1.0 API review, and fixes from the first full browser run. This narrows the public API to what 1.0 will promise; see **Stability** in core's README. Nothing changes in the adapter contract or in results.

### Removed

- **The sub-components are no longer exported:** `FilterBar`, `FilterConditionRow`, `SortBar`, `SortCondition`, `GroupBar`, `CellContextMenu`, `ColumnMenu`, `ColumnPicker` and `RowDetailModal`. Their props are GridLite's internal wiring, and exporting them at 1.0 would freeze those props. Use them through `<GridLite>`. `RecordPanel` stays exported, for custom layouts.
- **pglite exports only `createPGLiteAdapter`, `PGLiteAdapter`, `PGLiteAdapterOptions` and `PGliteWithLive`.** The live stores, `introspectTable`, `getColumnNames`, the migration functions and the standalone view functions (`saveView(db, …)` and so on) are internal. pglite's `LiveQueryState` went with them; its name clashed with core's, but the shape was different. Use the adapter's methods instead, for example `adapter.saveView(gridId, view)`.
- **Options that were accepted but did nothing:**
  - `ColumnConfig.minWidth` and `maxWidth`;
  - `GridConfig.presets`;
  - `GridFeatures.sortingMode`;
  - the `ClassNameMap` keys `tfoot`, `filterBar`, `sortBar` and `groupBar`.

  Passing them now fails type-checking, but behaviour is unchanged. They're planned as 1.x features.

### Changed

- **Global search is `globalSearch` everywhere.** It's `GridState.globalSearch` (was `globalFilter`), `applyConfig({ globalSearch })` and `setGlobalSearch()` (was `setGlobalFilter`). This matches `features.globalSearch` and `config.defaultGlobalSearch`. `applyConfig` still accepts `globalFilter` at runtime, so grid states saved by older versions apply unchanged.

### Fixed

- **pglite: the last layout change could be lost on reload** (since pglite 0.9.0). With an IndexedDB- or OPFS-backed PGLite, saved column state, views and migrations didn't reach storage until some later query ran. PGLite doesn't sync its filesystem after a `transaction()`, and since #57 these saves are transactions. The adapter now syncs after each one. In-memory databases weren't affected.
- **Dates and JSON without a `format` were unreadable.** A `DATE` cell showed `Fri Nov 01 2019 00:00:00 GMT+0000 (Greenwich Mean Time)`, and a JSONB cell showed `[object Object]`. Cells, group headers, the default row detail and the cell menu now show `2019-11-01`, `2021-05-06 14:30` (timestamps, local time) and compact JSON. The formatter is exported as `displayValue`.
- **Group header rows keep their table semantics.** They were `<tr role="button">`, as data rows were before 0.13. The row is still clickable, and a `<button class="gridlite-group-toggle" aria-expanded>` inside it is the keyboard and screen-reader control.
- **Accessible names:**
  - the page-size select ("Rows per page");
  - the filter condition's operator ("Operator"), value ("Value"), offset and field search;
  - its remove button ("Remove condition"; it was "×").

  The Filter, Sort and Group toggles report `aria-expanded`.
- **`GridLiteProps` lists every prop.** It used to list 9 of the 19. The component now declares its props with it, so the two can't drift.

### Migration from 0.13

- Replace `globalFilter` with `globalSearch` in `GridState` reads and `applyConfig` calls, and `setGlobalFilter` with `setGlobalSearch`. Saved states with `globalFilter` still apply.
- Remove any imports of the sub-components or of pglite's internals. Use `<GridLite>`, and the adapter's methods (`adapter.saveView(gridId, view)` and so on).
- Remove `minWidth`, `maxWidth`, `presets`, `sortingMode` and the `tfoot`/`filterBar`/`sortBar`/`groupBar` class names from configs. They did nothing.
- Styles or tests that targeted `tr.gridlite-group-row[role=button]` should target `.gridlite-group-toggle`.

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.13.0 → 0.14.0.
- `@shotleybuilder/gridlite-adapter-pglite` 0.9.2 → 0.10.0 (fewer exports; saves reach storage; peer `^0.14.0`).
- `@shotleybuilder/gridlite-adapter-tanstack-db` 0.11.2 → 0.11.3 (peer `^0.14.0`; no code changes).

Publish core first.

## core 0.13.0, pglite 0.9.2, tanstack-db 0.11.2 — 2026-12-10

Release R7: the record panel. Core only; the adapter contract is unchanged. The adapters get patch releases that widen their core peer to `^0.13.0` and add a README and LICENSE. This is the last 0.x minor planned before 1.0.

### Added

- **Record panel** (#65): `features.rowDetailMode: 'panel'` shows the row detail beside the grid instead of in a modal. It's the "back of the card": a few columns in the grid, every field in the panel.
  - It isn't modal: the grid stays usable, and clicking another row shows that row.
  - It sticks to the top of the viewport while the grid scrolls. Set `--gl-panel-top` to clear a sticky app header, and `--gl-panel-width` to resize it (default 40%).
  - When the grid is narrower than 640px, the panel stacks under it (a container query, so it follows the grid's width, not the window's).
  - Keyboard: Enter on a cell opens the row; Escape closes; Alt+↑/↓ moves to the previous or next row; on close, focus returns to the row's cell.
  - Without a `rowDetail` snippet, it lists every column, including hidden ones.
  - Exported as `RecordPanel` for your own layouts.
- **Open-row state in both modes:**
  - `detailRowId` (bindable) is the open row's `config.rowKey` value. Bind it to the URL for deep links.
  - `onDetailChange({ id, row, reason })`: the reason is `'open'`, `'navigate'`, `'close'` or `'left-view'`.
  - `canChangeDetail(nextId)`, which may be async, returns `false` to keep the current row open, for example while there's unsaved work.
  - `detailLabel` names the panel or modal for screen readers.
- **`features.rowDetailCloseWhenHidden`.** By default, when a filter or update removes the open row from the results, the detail keeps showing its last snapshot and emits `'left-view'` once. With this flag set, it closes instead.
- **`rowDetail` snippet context.** The snippet receives `{ row, id, close, prev, next, hasPrev, hasNext }`.
- **The open row is marked** with `aria-current="true"` and the `gridlite-row-open` class (`--gl-row-open-bg`, plus an accent bar).
- **The adapters have npm READMEs and every package ships a LICENSE** (MIT, Spongl Ltd).

### Changed

- **Rows keep their table semantics.** In 0.12, a row with row detail had `role="button"` and its own tab stop. That hid it from screen readers as a table row, and it took focus from the cell navigation. A row is now clickable (`gridlite-row-clickable`), and **Enter on a focused cell** opens it. Tests or styles that targeted `tr[role=button]` need updating.
- **The modal tracks its row by `config.rowKey`, not by position.** It used to hold a row index, so a live update or re-sort could swap the open row for another.
- **`rowDetailMode` is `'modal' | 'panel'`.** `'drawer'` and `'inline'` were listed in the type but never implemented, and are removed.

### Fixed

- **The pagination bar overflowed narrow screens.** On a 390px phone it was 10px too wide, so the whole page scrolled sideways. It now wraps.

### Tests

- 13 component tests for the panel and row-detail state (core: 384).
- New `packages/e2e` (private): Playwright specs for the record panel and for every demo route at phone and desktop width in light and dark. They follow the Sertantai fleet's e2e standard and run locally, not in CI. Their first run found the pagination overflow, and that the panel failed to stack under a narrow grid; both are fixed in this release.
- CI on GitHub Actions: type-check, tests, lint (Prettier and ESLint, now configured; the repo was formatted in one commit, listed in `.git-blame-ignore-revs`), package and build.

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.12.0 → 0.13.0.
- `@shotleybuilder/gridlite-adapter-pglite` 0.9.1 → 0.9.2 (peer `^0.13.0`; README and LICENSE; no code changes).
- `@shotleybuilder/gridlite-adapter-tanstack-db` 0.11.1 → 0.11.2 (peer `^0.13.0`; README and LICENSE; no code changes).

Publish core first.

## core 0.12.0, pglite 0.9.1, tanstack-db 0.11.1 — 2026-12-09

Release R6: theming, accessibility, performance and the aggrid layout. Core only; nothing changes in the adapter contract. The adapters get patch releases that only widen their core peer to `^0.12.0`.

### Changed

- **One accent colour** (#43). The components used five different blues, indigos and purples; they now share `--gl-accent` (`#4c6ef5`). Buttons, focus rings and highlights in the filter, sort and group panels look slightly different. Set `--gl-accent` to choose your own.
- **Unpaginated grids are capped at 1000 rows** (#60). With `features.pagination: false` the grid used to fetch and render every row. It now fetches at most `config.maxRows` (default 1000) and says "Showing the first 1000 of N rows". Set `maxRows: false` to restore the old behaviour. Infinite scroll is planned (#64).

### Added

- **Theming** (#43). Every colour reads a `--gl-*` custom property (24 tokens), with the old light colours as fallbacks. Map them to your app's tokens on any ancestor.
- **Built-in dark palette, opt-in.** Use `theme="dark"`, the `gridlite-dark` class or `data-gridlite-theme="dark"` on the grid or any ancestor. `theme="light"` / `gridlite-light` forces light inside a dark ancestor. The OS colour scheme is never consulted. The token table is in the styling skill.
- **Keyboard and screen-reader access** (#59):
  - Menus take focus when they open; the arrow keys, Home and End move through them; Escape closes them and returns focus.
  - The column menu has **Rename** and **Move left / Move right**.
  - Resize handles are focusable and respond to the arrow keys.
  - Data cells are one tab stop with arrow-key navigation, and Shift+F10 or the Menu key opens the cell menu.
  - Sorted headers have `aria-sort`, and icon-only buttons have labels and `aria-expanded`.
- **`config.rowKey`** (#60): a column with a unique id per row. Rows are keyed by it, so their DOM is reused when the data changes.
- **`FilterBar` `inline` prop**: an always-open, static panel for narrow containers (used by the aggrid sidebar).

### Fixed

- **The `aggrid` layout** (#1): pagination sat between the table and the sidebar, the table shrank to its content, and the sidebar's filter panel was clipped. The table and pagination now fill the space beside the sidebar, and the sidebar's filters are inline.
- **The first drag-to-reorder ignored `defaultColumnOrder`** and reshuffled columns back to schema order.
- **Faster wide tables** (#60): column config lookups are a map instead of a linear search per cell, and rows are keyed.

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.11.1 → 0.12.0.
- `@shotleybuilder/gridlite-adapter-pglite` 0.9.0 → 0.9.1 (peer `^0.12.0`; no code changes).
- `@shotleybuilder/gridlite-adapter-tanstack-db` 0.11.0 → 0.11.1 (peer `^0.12.0`; no code changes).

Publish core first.

## core 0.11.1 — 2026-12-09

### Fixed

- **The grid stayed on "Loading..." with the PGLite and TanStack DB adapters**, and grouped views never showed their groups. Since 0.10.2, GridLite ignored results from a replaced live query with a check like `store !== handle`. The handle was kept in `$state`, and Svelte wraps plain objects in `$state` in a proxy. Both built-in adapters return their handles as plain objects, so the proxy never equalled the handle and every result was dropped as stale. The handles are now kept in `$state.raw`. Affected: core 0.10.2, 0.10.3 and 0.11.0.

### Tests

- The component tests' fake adapter now returns plain-object handles, like the real adapters. 24 of the 36 component tests fail on 0.11.0 with this change, so this class of bug is caught from now on.

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.11.0 → 0.11.1. The adapters are unchanged; their `^0.11.0` peer includes 0.11.1.

## core 0.11.0, pglite 0.9.0, tanstack-db 0.11.0 — 2026-12-09

Release R5: the adapter contract, persistence and filter semantics. This is the one breaking-change window in the roadmap: everything that changes the `QueryAdapter` contract, the stored schema or result sets ships together, so you migrate once. The three packages must be upgraded together (the adapters' core peer is now `^0.11.0`). Read **Migration** below.

### Changed: filter results

- **Negative operators include NULL rows** (#62). "Does not equal", "does not contain" and "does not have key" now match rows where the cell is NULL, which is what grid users expect. Core compiles them to `IS DISTINCT FROM` and `(col IS NULL OR …)`. The TanStack DB adapter does the same, and the conformance suite checks the two agree.

### Added

- **"is any of" (`in`) in the FilterBar** (#62) for text, number and select columns. Type a comma-separated list; an empty list counts as unfilled and is skipped.
- **"does not equal" for boolean columns** (#62).
- **Column layout is saved automatically** (#52). With `config.id` set, visibility, order, width and labels are saved whenever any of them changes: the column picker, drag to reorder, resize, a header rename, or `applyConfig`. Saves are debounced (300 ms) and flushed on unmount. Before, the layout was restored on load but saved only when a header was renamed.
- **The `adapter` prop can change after mount** (#52). GridLite drops the old queries, saves any pending layout to the old adapter, and initialises against the new one. Filters, sorting and grouping are kept.
- **Toggling `features.pagination` after mount** rebuilds the query (#52).
- **`rowHeight` and `columnSpacing` are bindable** (#52), so the view menu's changes can flow back to the parent.
- **pglite: raw `query` mode is introspected** (#48). `init()` runs the query with `LIMIT 0` to learn its columns, so global search, the column allowlist, value suggestions, numeric ranges and column types all work in query mode. Before, search silently did nothing and any identifier-shaped column name was accepted.
- **pglite: `schema` option** (#58), for tables outside `public`: `createPGLiteAdapter({ db, table: 'orders', schema: 'sales' })`. `table: 'sales.orders'` also works.
- **Contract types** exported from core: `LiveHandle`, `GroupLiveQueryHandle` and `LiveQueryField`.

### Fixed

- **pglite: `init()` rejects when no columns are found** (#58), with a message naming the table and schema, instead of showing an empty grid that fails later with a confusing error. The same applies to tanstack-db (no `columns` or `schema`).
- **pglite: concurrent `saveColumnState` calls failed** with a unique-constraint error (#57). Column state saves, `deleteView` and migrations now run in transactions, and `setDefaultView` is a single statement.
- **pglite: views collided across grids** (#57). Saving view `default` from one grid overwrote another grid's `default`. Migration 4 keys views by `(grid_id, id)`.
- **tanstack-db storage deleted the wrong entries** (#57). `LocalStorageProvider.deleteView('1')` also removed view `11`'s column state and grid `orders-1`'s, and `InMemoryStorage.deleteView` wiped the base state of a grid with the same id. Deletes now touch exact keys only, and every view is scoped to its grid.
- **tanstack-db: `LocalStorageProvider` keys collided** (#57): grid `a:b` and grid `a` with view `b` shared a key. Key parts are now URI-encoded. Ids made of letters, digits, `-`, `_` and `.` encode to themselves, so existing column state is still found, and views saved by 0.10 are read and moved under their grid on first load.
- **tanstack-db: a corrupt view index threw** (`ids.includes is not a function`) (#57); it now reads as empty.
- **pglite: distinct values for a jsonb column holding arrays or scalars** returned `[]` (#58). Only object rows are read for keys now.
- **`pnpm check` and `pnpm test:run` failed on a fresh clone** until core was packaged (#58). Both now prepare core first.

### Removed

- **The hyphenated snippet props** `toolbar-start`, `toolbar-end` and `row-detail` (#63), deprecated since 0.10.2.
- **`QueryOptions.grouping`** in core's `buildQuery` (#62). It produced invalid SQL, and `buildCountQuery` ignored it. Grouped queries use `buildGroupSummaryQuery`, `buildGroupCountQuery` and `buildGroupDetailQuery`.
- **pglite: `PGLiteAdapter.setColumnsFromResult`** (#48). It wasn't part of the contract and nothing called it; `init()` does this now.

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.10.3 → 0.11.0
- `@shotleybuilder/gridlite-adapter-pglite` 0.8.1 → 0.9.0: peers `@electric-sql/pglite >=0.5.0 <0.7.0` (was `>=0.2.0`; tested on 0.5 and 0.6.3) and core `^0.11.0`
- `@shotleybuilder/gridlite-adapter-tanstack-db` 0.10.0 → 0.11.0: peer core `^0.11.0`

### Migration

- **Upgrade all three packages together.**
- **Snippet props:** replace `toolbar-start={…}`, `toolbar-end={…}` and `row-detail={…}` with `toolbarStart`, `toolbarEnd` and `rowDetail`, or declare them inline: `{#snippet toolbarEnd()}…{/snippet}`.
- **Filter results change:** "does not equal", "does not contain" and "does not have key" now include rows with an empty (NULL) cell. To exclude them, add an "is not empty" condition with AND.
- **View methods take the grid id:** `loadView(viewId)` → `loadView(gridId, viewId)` and `deleteView(viewId)` → `deleteView(gridId, viewId)`, on adapters, on pglite's standalone `loadView(db, gridId, viewId)` / `deleteView(db, gridId, viewId)`, and on custom tanstack-db `StorageProvider`s. TypeScript flags every call site.
- **pglite migration 4** runs automatically on `init()`. It changes `_gridlite_views`' primary key to `(grid_id, id)` and keeps existing views. If two grids already saved the same view id, the second save overwrote the first before this release, so there is nothing to merge.
- **Custom adapters** (implementing `QueryAdapter` yourself):
  - `LiveQueryState.fields` is `{ name, dataType }[]`, using GridLite's `ColumnDataType`, instead of `{ name, dataTypeID }` with a Postgres OID.
  - `createLiveGroupSummary` and `createLiveGroupDetail` return `LiveHandle` (no `update`).
  - `init()` should reject when it finds no columns, and `getAllowedColumns()` returns the full list after it.
  - When `searchColumns` is omitted, search every allowed column, compared as text.
  - `loadView` and `deleteView` take `gridId` first.
- **pglite `table` with a dot** (`'sales.orders'`) is now read as schema-qualified, and can't be combined with the `schema` option.
- **`buildQuery({ grouping })`** callers: use the group builders.

## tanstack-db 0.10.0 — 2026-12-09

Release R4: TanStack DB adapter parity with PGLite. The adapter now returns the same results as the PGLite adapter for the same grid state, which a new cross-adapter conformance suite (100 cases) enforces. This is a minor release: the `@tanstack/db` peer range tightens, and many query results change, because they were wrong before. Core and pglite are unchanged.

### How it works now

The adapter used to translate each descriptor into a TanStack DB expression tree, with limit/offset paging. Now TanStack DB keeps the filtered row set live (one `fn.where` predicate per query, maintained incrementally), and a new `engine.ts` sorts, groups, aggregates, applies HAVING and pages that result. The engine follows the rules of the SQL the PGLite adapter runs.

### Fixed

- **Paginated queries threw on any page that wasn't full** (#53). On @tanstack/db 0.6, an ordered and limited query over a collection without an index failed with "Ordered snapshot was requested but no index was found". That covered the documented quick-start, the last page, any page past the end, and paged group summaries. Pages are now sliced from the sorted result, so no index or `autoIndex` setting is needed.
- **`equals` / `not_equals` on number, boolean and date columns matched nothing** (#54) with values from the FilterBar, which always sends strings. Filter values are now converted to the column's type, as Postgres does: `"95000"` matches 95000, `"true"` matches true, and dates compare as dates. A value that can't be converted is reported as a query error, as on PGLite.
- **`in` and `jsonb_*` conditions ignored OR logic** (#54): they were pulled out of the filter tree and ANDed at the top level. They now take part in AND/OR like any other condition. `jsonb_not_has_key` no longer matches NULL cells.
- **Incomplete filter rows blanked the grid** (#54). Picking a column before typing a value returned no rows (`equals ''`), or dropped rows with NULLs (`contains ''`). Unfilled rows are now skipped, as on PGLite.
- **NULL handling follows SQL** (#54): negative operators (`not_equals`, `not_contains`, `jsonb_not_has_key`) never match NULL, ascending sorts put NULLs last and descending sorts put them first, `SUM`/`AVG` over all-NULL values is `null` (not 0), and `getNumericRange` on an all-NULL column is `null` (not `{0, 0}`).
- **LIKE metacharacters match literally** (#54), as on PGLite since core 0.10.1: `contains "100%"` no longer matches "1000", and a search for `_` no longer matches every row.
- **Global search covers every column, compared as text** (#54), not just text columns. Searching "120000" or "true" now finds number and boolean cells.
- **Text sorts by code unit**, like PGLite's default `C` collation. Sorting with no pagination used to return rows unsorted.
- **Group sorting was ignored** (#55). Sorting by `_count`, a group column or an aggregate alias now works, with the group columns as a tiebreak, so the right groups land on each page.
- **HAVING was applied after pagination, and looked aggregates up by alias** (#55). An aggregate filter on an aggregate that wasn't selected, or that had a custom alias, read as 0, and filtered pages came back short or empty. Aggregate filters now run on the aggregate itself, before pagination, and `executeGroupCount` counts the groups that pass them.
- **`_count` counted the first column, not rows** (#55), so groups were undercounted when that column held NULLs. It is now `COUNT(*)`.
- **Unknown filter, sort or search columns are rejected** (#54), as on PGLite, instead of being silently accepted.
- **Errors carry their message** (#54) instead of always being `new Error("Collection error")`.
- **Distinct values** match PGLite (#54): JSON columns list their top-level keys instead of `"[object Object]"`, and values are text sorted by code unit.
- **Zod 4 schemas** (#54): column types and nullability are read from Zod 4's `_zod.def` as well as Zod 3's `_def`. Before, every Zod 4 column came out as non-nullable `text`. `.default()` now sets `hasDefault`, and refinements, transforms and pipes use their input type.

### Changed

- **Rows no longer carry TanStack DB's virtual properties** (`$synced`, `$origin`, `$key`, `$collectionId`), so `onRowClick` and row detail get plain rows.
- **Peer dependencies:** `@tanstack/db` is now `>=0.6.0 <0.7.0` (was `>=0.5.0`), `@shotleybuilder/svelte-gridlite-kit` is now `^0.10.1` (was `^0.10.0`), and `zod` (`^3.23.0 || ^4.0.0`) is declared as an optional peer.
- **Filtering is evaluated on the client.** A collection in on-demand sync mode loads its full data set rather than pushing filters down to its sync layer.

### Removed

- The internal `query-translator.ts` and `operator-map.ts` modules (not exported).

### Added

- `packages/conformance` (private): one fixture loaded into PGLite and TanStack DB, with NULLs, `''`, a nullable first column, booleans, dates, JSON, an all-NULL column and LIKE metacharacters. It runs 100 descriptors through `createLiveQuery`, `executeCount`, `createLiveGroupSummary`, `executeGroupCount`, `createLiveGroupDetail`, `getDistinctValues` and `getNumericRange`. Results must match, except for cases listed in `KNOWN_DIFFERENCES`, which is currently empty. On the 0.9.0 adapter, 82 of the cases fail.

### Affected packages

- `@shotleybuilder/gridlite-adapter-tanstack-db` 0.9.0 → 0.10.0

### Migration

- Upgrade `@tanstack/db` to 0.6.x if you're on 0.5.
- Indexes you created only to work around #53 can stay, but they're no longer needed.
- If you relied on any of the old results (for example, NULLs matching `not_equals`, or `%` as a wildcard), they were bugs and have changed.

## core 0.10.3 — 2026-12-09

Release R3: Svelte 5 regressions and grouped-view state. Core only; both adapters are unchanged and work with core 0.10.3.

### Fixed

- **Row detail keyboard handling never worked** (#50). A Svelte 4 `mounted` flag stopped the modal's effect from ever re-running, so Escape, arrow-key navigation, focus handling and the body scroll lock all did nothing, and a keyboard user was stuck behind the backdrop. The effect now runs on open and cleans up on close and unmount. Tab is trapped inside the dialog, focus returns to the row on close, and the dialog has an accessible name (new optional `label` prop on `RowDetailModal`, default "Row details"). Arrow keys are left alone while typing in a field inside custom `rowDetail` content.
- **Filter value suggestions and numeric range hints never appeared** (#50). The `Map` self-assignment used to trigger an update is a no-op in Svelte 5. FilterBar and FilterGroup now share one suggestion cache built on `SvelteMap`. If a condition's field changes while its suggestions are loading, the late result is dropped instead of showing the previous field's values. Concurrent conditions on the same column share one query.
- **The column menu could leave document listeners behind** (#50) when it was closed or unmounted within a tick of opening.
- **"Filter by value" on an empty or NULL cell did nothing** (#50). It added `equals null`, which the query builder drops as unfilled. It now adds `is_empty` (or `is_not_empty` for "Exclude value").
- **The column menu's "Group by" could add a fourth level** (#50), past the GroupBar's limit of three.
- **Changing `config.pagination.pageSize` after mount was ignored** (#50). GridLite now switches to the new page size. Other `config.default*` values are still initial values only (use `applyConfig()` to change them); this is now explicit in the code, and svelte-check reports no warnings.
- **Expanded sub-groups snapped shut on any live update** (#51). The cleanup after each group-summary refresh only knew top-level keys, so it destroyed every nested subscription. Groups that still exist, and everything under them, now stay open and live. Sub-groups that disappear take their nested subscriptions with them.
- **Collapsing a group leaked its sub-groups' live queries** (#51), and re-expanding it showed an open chevron with no rows. Collapsing now closes the group and everything inside it.
- **Expanded sub-groups went stale after a filter, sort or search change** (#51). Only top-level groups were re-subscribed after a rebuild. Nested expanded groups are now restored level by level.
- **Row detail didn't open from rows inside groups** (#42). Clicking a grouped row, or pressing Enter or Space on it, now opens row detail. Prev/next moves through the visible rows in display order across expanded groups. Grouped rows get `role="button"` and `tabindex` when `features.rowDetail` is on.

### Internal

- Group keys are now encoded, so a value containing `::` or `=` can't be mistaken for a nested level, and NULL can't collide with a string. The key helpers are in `src/lib/grouping.ts`, with unit tests.
- `MAX_GROUP_LEVELS` is shared by GroupBar and GridLite (exported from `types.ts`, not from the package index).
- 18 new tests: 8 unit tests for the group-key helpers and 10 component tests, all of which fail on 0.10.2.

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.10.2 → 0.10.3

### Migration

None required.

## core 0.10.2 — 2026-12-09

Release R2: GridLite query lifecycle. Typing in filters and search no longer remounts the grid, overlapping queries no longer leak or show stale rows, and GridLite now has component tests. Core only; both adapters are unchanged and work with core 0.10.2.

### Fixed

- **Filter and search inputs keep focus while results reload** (#44). Every reload replaced the whole grid, toolbar included, with "Loading...", so the input being typed in was destroyed and the page scrolled back to the top. The full-screen loader now shows only until the first result. Later reloads keep the previous rows on screen, dimmed, with `aria-busy="true"` on `<tbody>`.
- **Filter edits from the FilterBar are debounced** (#44): typing "car" runs one query after 250ms instead of three. Programmatic `setFilters()` and `applyConfig()` still run immediately.
- **Overlapping changes leaked live queries and could show stale results** (#49). Each change starts a rebuild without waiting for the previous one. Two rebuilds could each create a live query (one never destroyed), and a slow count could finish last and win. Every rebuild now takes a generation number and stops after each await if a newer one has started. Handles are detached before they're destroyed, and a replaced handle's late emissions (e.g. after a table write) are ignored.
- **Unmounting during a rebuild left a live query running** (#49). In-flight rebuilds now stop when the component is destroyed.
- **A query error removed the toolbar** (#49), so the filter that caused it couldn't be undone. Query errors now show as a banner (`role="alert"`, class `gridlite-error`) above the table with the toolbar still usable, and clear on the next successful query. Grouped-query errors no longer stick until remount. (Initialisation errors, where there is no schema to build a grid from, still replace the grid.)
- **Totals didn't follow live data changes** (#49). When rows are inserted or deleted, the row (or group) count is refreshed, and the current page is clamped if it no longer exists. `onStateChange` fires again when the count settles with a different total, so `pagination.totalRows` is no longer one change behind.

### Added

- **`toolbarStart`, `toolbarEnd` and `rowDetail` snippet props** (#61). The hyphenated names couldn't be declared as inline snippets in Svelte 5, so they had to be defined elsewhere and passed as props. Now:

  ```svelte
  <GridLite {adapter}>
    {#snippet toolbarEnd()}<button onclick={exportCSV}>Export</button>{/snippet}
  </GridLite>
  ```

- **Component tests** (#40): a jsdom vitest project with `@testing-library/svelte` and an in-memory fake `QueryAdapter` (`packages/core/src/tests/`). 18 tests cover the `config.default*` initialisers, an `applyConfig()` round-trip, and regressions for #44, #49 and #61. Core now runs on vitest 3.

### Deprecated

- **`toolbar-start`, `toolbar-end` and `row-detail`** still work, but they will be removed in 0.11 (#63). Use `toolbarStart`, `toolbarEnd` and `rowDetail`.

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.10.1 → 0.10.2

### Migration

None required. Rename the hyphenated snippet props before 0.11. If your tests waited for the "Loading..." text to come back after a filter change, wait for `tbody[aria-busy="false"]` instead.

## core 0.10.1, pglite 0.8.1 — 2026-12-09

Release R1: security and correctness fixes from the 2026-12-09 code review. No API changes; tanstack-db is unchanged and works with core 0.10.1.

### Security

- **LIMIT/OFFSET are validated before reaching SQL** (#45). `buildPaginationClause` interpolated `page`/`pageSize` unchecked, so a string such as `"1; DROP TABLE t; --"` passed through `setPageSize()`, `applyConfig()` or `config.pagination` ended up in the query. Only safe integers are now accepted; anything else (strings, `NaN`, fractions, `Infinity`, out-of-range offsets) throws.

### Fixed

- **OR filters combined with global search or group constraints** (#46). `a OR b` was joined with a bare `AND`, so `a OR b AND search` returned every `a` row regardless of the search, and expanding a group with OR filters showed rows from other groups. Multi-part OR filters are now parenthesised in all five query builders (one shared helper replaces five copies).
- **Sub-groups under an empty-string parent were unfiltered** (#46). GridLite sent parent-group constraints as `equals` filters, and `equals ''` is skipped as an unfilled row, so a `''` parent's sub-group summary covered the whole table. GridLite now nests the user's filters in their own group and sends parent values as `in [value]`. Both adapters already support this shape.
- **`buildGroupDetailQuery` with an `undefined` group value** now emits `IS NULL` instead of a `= $n` that never matched.
- **pglite: live query store could hang `db.close()` and leak subscriptions** (#36). PGLite 0.5 delivers results before `live.query()` resolves. A store destroyed straight after loading therefore released its subscription late, racing `db.close()`, which never settled. Concurrent `update()` calls could also leave orphaned live queries that re-emitted stale rows. `createLiveQueryStore` now serialises setup, ignores superseded results, waits for in-flight setup in `destroy()`, and emits initial results once rather than twice. The 8 previously skipped live-query tests run again.

### Changed (bug fixes that change results)

- **LIKE metacharacters in filter values and global search match literally** (#47). `contains "100%"` no longer matches "1000", `a_b` no longer matches "axb", and a search for `_` no longer matches every row. Applies to `contains`, `not_contains`, `starts_with`, `ends_with` and global search, on PGLite. (The TanStack DB adapter still treats them as wildcards; parity is tracked in #54 for R4.)
- **Grouped queries always end with a group-column tiebreak** (#47). `ORDER BY COUNT(*) DESC` is now `ORDER BY COUNT(*) DESC, "dept" ASC`, so groups with equal counts no longer repeat or disappear across pages. When every requested sort is ignored (a non-group column), the groups fall back to group-column order rather than no ORDER BY.
- **Grouped views can sort by a declared aggregation** (#47), e.g. `{ column: "avg_salary" }` for `{ function: "avg", column: "salary" }`. Previously this sort was silently dropped.
- **Aggregate filters (HAVING) skip incomplete values** (#47). `NaN`, `undefined`, `""` or a non-numeric string (a cleared input) used to produce `COUNT(*) > NULL`, which returned no groups; such filters are now ignored, as incomplete WHERE filters already were. Numeric strings are converted to numbers.

### Hardened

- **Column names from the schema no longer need to be simple identifiers** (#47). Columns such as `"First Name"`, `café` or `order-id` are accepted when they are in the introspected allowlist (embedded `"` is escaped). Previously any filter, sort or global search touching such a column threw. Names outside the allowlist are still held to the strict pattern.
- **Schema-qualified tables**: `table: "public.employees"` now resolves to `"public"."employees"` in the query builder. (PGLite introspection of non-`public` schemas is tracked in #58.)
- **Raw `query` sources** (#47): a trailing `;` is stripped, and a trailing `-- comment` can no longer swallow the closing parenthesis. A source containing `$n` placeholders now throws: there is no way to bind them, and they collided with the filter parameters.
- **Aggregations** (#47): identical aggregations are de-duplicated, conflicting aliases (including `_count`, which is reserved) throw a clear error, and `count` over `*` now works in grouped `SELECT` as it already did in HAVING (default alias `count_all`).

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.10.0 → 0.10.1
- `@shotleybuilder/gridlite-adapter-pglite` 0.8.0 → 0.8.1

### Migration

None required. If you relied on `%` or `_` acting as wildcards in filter values, that was unintended and no longer works.

## Adapters: pglite 0.8.0, tanstack-db 0.9.0 — 2026-09-27

### Fixed

- **Peer range for svelte-gridlite-kit 0.10** (#41). `@shotleybuilder/gridlite-adapter-pglite@0.8.0` and `@shotleybuilder/gridlite-adapter-tanstack-db@0.9.0` declare `"@shotleybuilder/svelte-gridlite-kit": "^0.10.0"`. The previous releases (0.7.3, 0.8.0) declared `^0.7.0`, so installing them with kit 0.10 failed. The code is unchanged; it was already built and tested against 0.10. Kit 0.9 and earlier (Svelte 4) stay on pglite 0.7.3 / tanstack-db 0.8.0.

### Added

- `scripts/release/check-peers.mjs` fails if an adapter's peer range doesn't include the core version or contains `workspace:`. It runs in `pnpm check` and in each adapter's `prepublishOnly`.

## 0.10.0 — 2026-08-16

### Breaking

- **Svelte 5 only** — All components migrated to Svelte 5 runes (`$props()`, `$derived`, `$effect`, `$state()`). Svelte 4 is no longer supported. Pin `@shotleybuilder/svelte-gridlite-kit@^0.9.0` if you need Svelte 4 compatibility — a frozen `svelte-4` branch is available.
- **Slots → Snippets** — Named slots (`slot="cell"`, `slot="toolbar-start"`, `slot="toolbar-end"`, `slot="row-detail"`) are now Svelte 5 snippets. Migration:
  ```svelte
  <!-- Before (Svelte 4) -->
  <svelte:fragment slot="cell" let:value let:row let:column>
    {value}
  </svelte:fragment>

  <!-- After (Svelte 5) -->
  {#snippet cell({ value, row, column })}
    {value}
  {/snippet}
  ```
- **Peer dependency** — `svelte` peer dep changed from `^4.0.0 || ^5.0.0` to `^5.0.0`

### Changed

- All `on:event` directives replaced with `onevent` attributes
- `$$slots` checks replaced with snippet existence checks
- `<svelte:self>` replaced with self-import in FilterGroup
- Dev dependencies updated: vite ^6.0.0, @sveltejs/vite-plugin-svelte ^5.0.0, svelte-check ^4.0.0

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.9.0 → 0.10.0

### Migration

- Update `svelte` to `^5.0.0`
- Update `vite` to `^6.0.0` and `@sveltejs/vite-plugin-svelte` to `^5.0.0`
- Convert named slot usage to snippet syntax (see Breaking section above)
- No adapter changes required — PGLite and TanStack DB adapters are unaffected

## 0.9.0 — 2026-08-16

### Added

- **Aggregate filter operators (HAVING clause)** — New `AggregateFilter` type enables filtering grouped views by aggregate values. Supports `COUNT(*)`, `SUM`, `AVG`, `MIN`, `MAX` with all comparison operators. Translates to parameterized `HAVING` clauses in SQL. Set via `applyConfig({ aggregateFilters })`, `setAggregateFilters()`, `config.defaultAggregateFilters`, or view presets. TanStack DB adapter uses post-grouping JavaScript filter as HAVING equivalent. (#37)
- **Sort grouped views by `_count`** — The virtual `_count` column can now be used in `sorting` when grouping is active, mapping to `ORDER BY COUNT(*)` in SQL. Non-group, non-virtual columns are automatically filtered out of grouped sort. (#37)
- **`buildHavingClause()` and `buildGroupOrderByClause()`** — New query builder functions exported from the public API for custom adapter implementations.

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.8.0 → 0.9.0

### Migration

- PGLite adapter: migration v3 adds `aggregate_filters` column to `_gridlite_views` (runs automatically on init)
- Fully backward-compatible — existing views and configs work unchanged

## 0.8.0 — 2026-08-16

### Added

- **`config.defaultGlobalSearch`** — Set the initial global search term when the grid mounts. Enables URL state persistence: read the search param on page load and pass it as the default. `applyConfig({ globalFilter })` was already supported for runtime updates; this completes the write path. (#34)

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.7.2 → 0.8.0

## 0.7.2 — 2026-08-16

### Fixed

- **ILIKE `%` breaks PGLite `live.query()` format()** — The `contains`, `not_contains`, `starts_with`, and `ends_with` filter operators emitted literal `'%'` in ILIKE patterns. PGLite's `live.query()` wraps SQL in PostgreSQL `format()`, which treats `%` as a format specifier, causing `unrecognized format() type specifier "'"` errors. All text search filters and global search were broken with PGLite live queries. Fixed by escaping `%` as `%%` in all ILIKE patterns. (#38)

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.7.1 → 0.7.2

## 0.7.3 — 2026-08-14 (adapter packages only)

### Fixed

- **PGLite 0.5.x compatibility** — Updated `@electric-sql/pglite` devDependency from `^0.2.0` to `^0.5.0` across core, pglite adapter, and demo packages. Hardcoded `svelte-gridlite-kit` peer dep to `^0.7.0` (replacing `workspace:^` which leaked into 0.7.2 via `npm publish`). (#35)

### Affected packages

- `@shotleybuilder/gridlite-adapter-pglite` 0.7.1 → 0.7.3

## 0.7.1 — 2026-05-17

### Fixed

- **Columns marked visible don't render when added after initial grid state creation** — `init()` only restored custom labels from persisted column state, discarding visibility, order, and widths. Columns added to the schema after initial state persistence appeared checked in the ColumnPicker but were excluded from the render list because they weren't in the persisted `columnOrder`. Now `init()` restores the full column state and appends new columns to the end of the order. (#33)

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.7.0 → 0.7.1

## 0.7.0 / 0.8.0 — 2026-05-16

### Added

- **`in` filter operator for set membership filtering** — New `in` operator checks whether a column value is a member of a provided array of values. Applied programmatically via `gridRef.setFilters()` (no FilterBar UI widget). SQL emits parameterized `WHERE "col" IN ($1, $2, ...)`. TanStack DB adapter uses `Set<string>` for O(1) per-row lookups. (#32)

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.6.1 → 0.7.0
- `@shotleybuilder/gridlite-adapter-tanstack-db` 0.7.1 → 0.8.0

## 0.6.1 — 2026-05-14

### Fixed

- **Temporal dead zone error on synchronous subscribe callback** — `GridLite.svelte` crashed with `can't access lexical declaration 'unsub' before initialization` when `createLiveGroupSummary` returned a handle whose initial state had `loading: false`, causing the subscribe callback to fire synchronously before the `const unsub` assignment completed. Fixed by using `let` with optional chaining (`unsub?.()`) (#31)

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.6.0 → 0.6.1

## 0.7.1 — 2026-05-14 (adapter packages only)

### Fixed

- **Adapter packages publish `workspace:^` as peerDependency** — `npm install` in consuming projects failed with `EUNSUPPORTEDPROTOCOL` because v0.7.0 was published with `npm publish`, which doesn't resolve pnpm's `workspace:` protocol. Publish tooling now uses `pnpm publish` so `workspace:^` is correctly resolved to a real semver range (e.g. `^0.6.0`) (#30)

### Affected packages

- `@shotleybuilder/gridlite-adapter-pglite` 0.7.0 → 0.7.1
- `@shotleybuilder/gridlite-adapter-tanstack-db` 0.7.0 → 0.7.1

## 0.7.0 / 0.6.0 — 2026-05-05

### Breaking Changes

- **`executeGroupSummary()` → `createLiveGroupSummary()`** — Group summary queries now return a `LiveQueryHandle` instead of `Promise<{ rows }>`. Grouped views are reactive: mutations to the underlying data automatically update group counts, aggregations, and detail rows in the UI (#29)
- **`executeGroupDetail()` → `createLiveGroupDetail()`** — Group detail queries now return a `LiveQueryHandle` instead of `Promise<{ rows }>`. Expanded groups stay in sync with data changes (#29)
- `executeGroupCount()` remains unchanged (returns `Promise<number>`)

### Migration

Custom adapter implementations must rename and change the return type of two methods:

```diff
- async executeGroupSummary(query: GroupSummaryDescriptor): Promise<{ rows: Record<string, unknown>[] }> { ... }
+ createLiveGroupSummary(query: GroupSummaryDescriptor): LiveQueryHandle { ... }

- async executeGroupDetail(query: GroupDetailDescriptor): Promise<{ rows: Record<string, unknown>[] }> { ... }
+ createLiveGroupDetail(query: GroupDetailDescriptor): LiveQueryHandle { ... }
```

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.5.2 → 0.6.0
- `@shotleybuilder/gridlite-adapter-pglite` 0.6.0 → 0.7.0
- `@shotleybuilder/gridlite-adapter-tanstack-db` 0.6.0 → 0.7.0

## 0.5.2 — 2026-05-05

### Fixed

- **`applyConfig()` does not support column state** — `applyConfig()` now accepts `columnVisibility`, `columnOrder`, and `columnSizing` options, making it possible to programmatically switch full view configurations including column layout. Previously, only filters, sorting, grouping, globalFilter, pageSize, and page were supported — column state was silently ignored (#28)

### Affected packages

- `@shotleybuilder/svelte-gridlite-kit` 0.5.1 → 0.5.2

## 0.6.0 — 2026-04-11 (adapter packages only)

### Fixed

- **Adapter peer dependencies use caret range** — `gridlite-adapter-pglite` and `gridlite-adapter-tanstack-db` now declare `"@shotleybuilder/svelte-gridlite-kit": "^0.5.x"` instead of pinning an exact version. Previously, `npm ci` (strict mode) failed with `ERESOLVE` when the installed core version was a newer patch than the pinned peer dep (#27)

### Affected packages

- `@shotleybuilder/gridlite-adapter-pglite` 0.5.1 → 0.6.0
- `@shotleybuilder/gridlite-adapter-tanstack-db` 0.5.1 → 0.6.0

## 0.5.1 — 2026-03-30

### Fixed

- **`applyConfig()` group labels show `(Empty)` due to stale reactive state** — `rebuildGroupedQuery()` and `fetchGroupChildren()` now derive valid grouping directly from the `grouping` variable instead of the `$: validGrouping` reactive declaration, which hasn't re-run yet when called synchronously from `applyConfig()`. Previously, switching between views with different grouping columns would read the previous view's grouping, producing `(Empty)` labels (#26)
- **`gridlite-adapter-tanstack-db` 0.5.0 published without `dist/`** — Rebuilt and republished as 0.5.1 (#25)

## 0.5.1-pglite — 2026-03-30 (`@shotleybuilder/gridlite-adapter-pglite` only)

### Fixed

- **Stale PGLite adapter instance** — Version bump to resolve stale adapter dependency in consuming projects

## 0.5.0 — 2026-03-29

### Breaking Changes

- **Monorepo with pluggable adapter architecture** — The project is now a pnpm workspaces monorepo with three packages: `@shotleybuilder/svelte-gridlite-kit` (core), `@shotleybuilder/gridlite-adapter-pglite` (PGLite adapter), and a private demo app (#23)
- **`adapter` prop replaces `db`/`table`/`query`** — `GridLite` now accepts a single `adapter: QueryAdapter` prop instead of `db: PGliteWithLive`, `table: string`, and `query: string`
- **PGLite-specific code moved to separate package** — `createLiveQueryStore`, `introspectTable`, `getColumnNames`, `runMigrations`, `saveView`, `loadView`, `saveColumnState`, `loadColumnState`, and all other PGLite-specific functions are now exported from `@shotleybuilder/gridlite-adapter-pglite` instead of the core package
- **Core has no `@electric-sql/pglite` runtime dependency** — PGLite is now a peer dependency of the adapter package only
- **Adapter interface uses structured descriptors instead of SQL strings** — `createLiveQuery()`, `executeCount()`, `executeGroupSummary()`, `executeGroupCount()`, and `executeGroupDetail()` now accept typed descriptor objects (`QueryDescriptor`, `CountDescriptor`, etc.) instead of raw SQL. Custom adapter implementations must be updated.

### Added

- **`QueryAdapter` interface** (`packages/core/src/lib/adapter.ts`) — Database-agnostic contract for grid data operations using structured descriptors: `init()`, `introspect()`, `createLiveQuery(QueryDescriptor)`, `executeCount(CountDescriptor)`, `executeGroupSummary()`, `executeGroupCount()`, `executeGroupDetail()`, `loadColumnState()`, `saveColumnState()`, `getDistinctValues()`, `getNumericRange()`
- **Structured query descriptors** — `QueryDescriptor`, `CountDescriptor`, `GroupSummaryDescriptor`, `GroupCountDescriptor`, `GroupDetailDescriptor` replace raw SQL strings in the adapter interface, enabling non-SQL backends
- **`LiveQueryHandle` / `LiveQueryState` interfaces** — Svelte store-compatible reactive query subscription types
- **`PGLiteAdapter` class** (`packages/pglite/src/adapter.ts`) — Full implementation of `QueryAdapter` for PGLite, created via `createPGLiteAdapter({ db, table })` or `createPGLiteAdapter({ db, query })`
- **`TanStackDBAdapter` class** (`packages/tanstack-db/src/adapter.ts`) — Full implementation of `QueryAdapter` for TanStack DB collections, created via `createTanStackDBAdapter({ collection, columns })` or `createTanStackDBAdapter({ collection, schema })` with Zod schema support
- **`@shotleybuilder/gridlite-adapter-tanstack-db` package** — New adapter package with pluggable `StorageProvider` for state persistence (`InMemoryStorage`, `LocalStorageProvider`), operator mapping, query translation, and `createLiveQueryCollection`-based reactive queries
- **68 adapter integration tests** in the pglite package, **74 tests** in the tanstack-db package

### Changed

- **Skills / documentation updated for adapter architecture** — All `.claude/skills/` files updated to use `adapter` prop instead of `db`/`table`. Quick-start skill now covers both PGLite and TanStack DB setup paths.

### Migration from 0.4.x

```diff
- import { GridLite } from '@shotleybuilder/svelte-gridlite-kit';
+ import { GridLite } from '@shotleybuilder/svelte-gridlite-kit';
+ import { createPGLiteAdapter } from '@shotleybuilder/gridlite-adapter-pglite';

+ const adapter = createPGLiteAdapter({ db, table: 'employees' });

- <GridLite {db} table="employees" ... />
+ <GridLite {adapter} ... />
```

For raw query mode:
```diff
- <GridLite {db} query="SELECT * FROM ..." ... />
+ const adapter = createPGLiteAdapter({ db, query: 'SELECT * FROM ...' });
+ <GridLite {adapter} ... />
```

For TanStack DB (new backend option):
```typescript
import { GridLite } from '@shotleybuilder/svelte-gridlite-kit';
import { createTanStackDBAdapter } from '@shotleybuilder/gridlite-adapter-tanstack-db';

const adapter = createTanStackDBAdapter({ collection: myCollection, columns: [...] });

<GridLite {adapter} ... />
```

## 0.4.18 — 2026-03-29

### Fixed

- **Stale `isGrouped` reactive when removing grouping** — `rebuildQuery()` now computes grouped state from the `grouping` variable directly instead of the Svelte `$: isGrouped` reactive, which is stale during the same synchronous tick. Previously, `setGrouping([])` or `applyConfig()` would see `isGrouped = true` (stale), enter the grouped path, hit an early return, and leave the grid showing stale data (#22)

## 0.4.17 — 2026-03-29

### Added

- **`applyConfig()` batch API** — New method to set filters, sorting, grouping, global search, and pagination atomically in a single call, triggering one `rebuildQuery()` instead of multiple independent rebuilds. Prevents async race conditions when switching views programmatically (#21)

## 0.4.16 — 2026-03-28

### Fixed

- **Filter dropdown regression** — The `overflow: hidden` fix from 0.4.15 clipped the column picker and value suggestion dropdowns. Replaced with `width: 0` on flex inputs/selects so they yield space to the remove button without clipping positioned descendants (#20)

## 0.4.15 — 2026-03-28

### Fixed

- **JSONB filter type errors** — Context menu "Filter by value" on JSONB cells now uses `jsonb_has_key`/`jsonb_not_has_key` operators instead of `equals`/`not_equals`, which caused "invalid input syntax for type json". `is_empty`/`is_not_empty` operators now use `::text` cast so they work on JSONB columns. JSONB `?` operator params cast to `::text` for type safety (#20)
- **Filter remove button visibility** — The × button to remove a filter condition was hidden behind the value input. Restyled as a clean × character. Filter panel capped at `max-width: calc(100vw - 2rem)` (#20)

## 0.4.14 — 2026-03-28

### Fixed

- **JSONB filter suggestions show individual keys instead of raw JSON objects** — For columns with `json` data type (e.g. multi-select fields stored as JSONB), filter value suggestions now use `SELECT DISTINCT jsonb_object_keys(col)` to extract individual keys rather than `SELECT DISTINCT col::TEXT` which returned whole serialised JSON objects. Affects both `FilterBar.svelte` and `FilterGroup.svelte` (#20)

## 0.4.13 — 2026-03-28

### Added

- **Column-to-column comparison with interval offset** — Filter conditions can now compare one column against another instead of a literal value. New optional `valueColumn` and `intervalOffset` fields on `FilterCondition` enable expressions like `WHERE "updated_at" > "created_at" + INTERVAL '6 months'`. The FilterCondition UI adds a toggle button to switch between literal value and column comparison modes; column mode shows a fuzzy-search column picker for the RHS and an optional interval offset input for date-compatible operators. Interval strings are validated against a strict regex pattern to prevent SQL injection. The `valueColumn` is validated through `quoteIdentifier()` with the same allowedColumns check as the LHS field. Fully backwards-compatible — existing conditions without `valueColumn` behave unchanged (#19)

## 0.4.12 — 2026-03-28

### Added

- **JSONB key containment filter operators** — New `jsonb_has_key` and `jsonb_not_has_key` filter operators generate PostgreSQL `?` operator SQL (`"col" ? $1` / `NOT ("col" ? $1)`). Added `"json"` to `ColumnDataType` with automatic detection for `json`/`jsonb` columns via schema introspection and OID mapping. The FilterBar shows "has key" and "does not have key" operators for JSON columns (#18)

## 0.4.11 — 2026-03-28

### Added

- **Nested filter groups** — Filter conditions can now be grouped with independent AND/OR logic, enabling complex expressions like `A AND (B OR C)`. New `FilterGroup` and `FilterNode` types form a discriminated union with the existing `FilterCondition`. The query builder recursively generates parenthesised WHERE clauses with correct `$N` parameter numbering. A new `FilterGroup.svelte` recursive component renders nested groups with visual indentation (up to 3 levels). The FilterBar now has an "Add group" button alongside "Add condition". Fully backwards-compatible — existing flat `FilterCondition[]` usage works unchanged (#17)

## 0.4.10 — 2026-03-27

### Added

- **Hidden column count badge on Columns button** — Shows the number of hidden columns as an indigo badge on the Columns toolbar button, matching the Sort (orange) and Group (green) badge pattern. Badge only appears when columns are hidden (#16)

## 0.4.9 — 2026-03-27

### Fixed

- **notifyStateChange reports stale columnVisibility** — `notifyStateChange()` now builds `columnVisibility` from the synchronous `columnVisibility` state via `isColumnVisible()` instead of the batched `$: visibleColumns` reactive. Also emits all columns (visible and hidden) rather than only visible ones, so consumers saving view state get accurate visibility data (#15)

## 0.4.8 — 2026-03-27

### Fixed

- **TypeError when removing all groups** — `rebuildGroupedQuery()` and `fetchGroupChildren()` now snapshot `validGrouping` at call time and re-check after each `await`, preventing stale reactive state from causing `validGrouping[0] is undefined` when grouping is cleared while an async query is in flight (#14)

## 0.4.7 — 2026-03-27

### Fixed

- **Column resize handles not updating width** — Svelte's reactivity didn't track `columnSizing` changes through the `getColumnWidth()` helper function. Inlined the `columnSizing` lookup directly in the `<th>` style binding so reassignments trigger re-renders. Also added a `gridlite-th-wrapper` div (matching the proven svelte-table-kit pattern) to provide a reliable `position: relative` containing block for the resize handle (#13)

## 0.4.6 — 2026-03-27 [YANKED]

_Published with incomplete fix. Use 0.4.7._

## 0.4.5 — 2026-03-14

### Fixed

- **Crash when removing all grouping** — `rebuildGroupedQuery()` now guards against empty `validGrouping`, preventing `validGrouping[0] is undefined` error when clearing the GroupBar (#12)
- **Column resize handles not working** — Added `position: relative` to `.gridlite-th` so resize handles position correctly within their header cell (#11)
- **Column menu button clipped on narrow columns** — Label now truncates with ellipsis (`min-width: 0; overflow: hidden`) and menu button uses `flex-shrink: 0` to stay visible (#10)

## 0.4.4 — 2026-03-14

### Fixed

- **Grouped mode: loading state stuck forever with `defaultGrouping`** — `rebuildGroupedQuery()` now sets `storeState.loading = false` on completion. Previously, grouped mode skipped creating a live store, so the loading gate never opened and the template showed "Loading..." indefinitely.

## 0.4.3 — 2026-03-14

### Fixed

- **Grouped mode: top-level ORDER BY includes deeper-level group columns** — Follow-up to 0.4.2. Top-level summary queries now filter sorting to only the top-level group column. Sub-group queries filter sorting to parent + current level columns only. Previously, all group level columns were included, causing Postgres errors on multi-level grouping.

## 0.4.2 — 2026-03-14

### Fixed

- **Grouped mode: ORDER BY on non-grouped columns crashes** — Summary queries now filter `sorting` to only include columns present in `GROUP BY`. Detail rows (expanded groups) keep the full sort order. Fixes Postgres error: `column must appear in the GROUP BY clause or be used in an aggregate function`.

## 0.4.1 — 2026-03-14

### Fixed

- **`setFilters`/`setSorting`/`setGrouping` throw before first query result** — `quoteIdentifier()` now skips allowlist validation when `allowedColumns` is empty (e.g. before columns are derived from the first query result in query mode). The regex identifier check still prevents SQL injection.

## 0.4.0 — 2026-03-14

### Added

- **Full toolbar in query mode** — Filter, sort, group, search, pagination, column visibility, column menu, and toolbar slots now work with the `query` prop. The consumer's SQL is wrapped as a subquery (`SELECT * FROM (...) AS _gridlite_sub WHERE/ORDER BY/LIMIT`) so all UI controls apply clauses on top.
- **`source` option in query builder** — `buildQuery`, `buildCountQuery`, `buildGroupSummaryQuery`, `buildGroupCountQuery`, and `buildGroupDetailQuery` accept an optional `source` (raw SQL string) as an alternative to `table`. Exported `resolveFrom()` helper.
- **FilterBar `source` prop** — `SELECT DISTINCT` value suggestions and `MIN/MAX` range hints work in query mode via the `source` prop.

### Changed

- Removed `{#if table}` guards on toolbar, aggrid layout, and column header menu — all render in both table and query modes.
- Raw query demo (`/examples/raw-query`) updated with all features enabled (filter, sort, group, pagination, search, column controls).

### Migration from 0.3.x

No breaking changes. Existing `table` prop usage is unchanged. The `query` prop now gets full feature parity with `table` mode automatically.

## 0.3.1 — 2026-03-13

### Fixed

- **`query` prop renders empty grid** — When using raw SQL via the `query` prop, columns were never derived from result fields, causing the grid to show "No data" even with rows present. Columns are now auto-derived from `storeState.fields` using a new OID-to-ColumnDataType mapper.

### Added

- `mapOidToDataType()` — Maps Postgres type OIDs (from live query result fields) to GridLite `ColumnDataType`. Exported from the public API.

## 0.3.0 — 2026-03-13

### Added

- **User-editable column labels** — Double-click any column header to rename it inline. Commit with Enter or blur, cancel with Escape. Reverts to the default label when cleared.
- **Label persistence** — Custom labels are saved to `_gridlite_column_state` via a new `label TEXT` column (migration v2) and restored on init.
- **Label propagation** — Custom labels flow through to FilterBar, SortBar, GroupBar, ColumnPicker, CellContextMenu, and RowDetailModal via a merged `columnConfigs` object.

### Migration from 0.2.x

No breaking changes. The v2 migration (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS label TEXT`) runs automatically on init. Existing column state is preserved with `label` defaulting to `NULL`.

## 0.2.1 — 2026-03-13

- Widened `@electric-sql/pglite` peer dependency from `^0.2.0` to `>=0.2.0` for 0.3.x compatibility.

## 0.2.0 — 2026-03-13

### Added

- **`<slot name="cell">`** — Rich HTML cell rendering with `let:value`, `let:row`, `let:column`. Supports badges, links, buttons, colored tags, and any HTML/component content. Falls back to `format()` string functions when no slot is provided.
- **`<slot name="toolbar-start">` / `<slot name="toolbar-end">`** — Inject custom buttons and controls into the grid toolbar (both standard and aggrid layouts).
- **`<slot name="row-detail">`** — Override the default row detail modal content with `let:row`, `let:close`. Uses `$$slots` detection to fall back to the built-in definition list when not provided.
- Updated `/examples/custom-cells` demo with rich cell rendering: stock badges, star ratings, category tags, status badges, edit buttons, and a toolbar export button.

### Migration from 0.1.0

No breaking changes. Existing `format()` functions continue to work. The new slots are purely additive — use them only when you need HTML beyond plain text.

## 0.1.0

Initial release. SQL-native data grid with filtering, sorting, grouping, pagination, column management, and toolbar layout presets.
