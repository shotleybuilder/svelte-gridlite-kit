# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**svelte-gridlite-kit** is a SQL-native data grid component library for Svelte and SvelteKit. It is a purpose-built rewrite of `@shotleybuilder/svelte-table-kit`, replacing TanStack Table's in-memory row models with SQL-based filtering, sorting, grouping, and pagination.

**Status:** Beta — monorepo with pluggable adapter architecture.

### Packages

| Package | npm name | Description |
|---|---|---|
| `packages/core` | `@shotleybuilder/svelte-gridlite-kit` | Core grid component + query builder (no db dependency at runtime) |
| `packages/pglite` | `@shotleybuilder/gridlite-adapter-pglite` | PGLite adapter implementing `QueryAdapter` |
| `packages/tanstack-db` | `@shotleybuilder/gridlite-adapter-tanstack-db` | TanStack DB adapter implementing `QueryAdapter` |
| `packages/http` | `@shotleybuilder/gridlite-adapter-http` | HTTP adapter (wire protocol in its README) + `./server` reference handler; unreleased until svelte-gridlite-views#6 |
| `packages/http-conformance` | `@shotleybuilder/gridlite-http-conformance` | Conformance cases, fixture, `fixture.sql`/`expected.json`, and the `gridlite-http-conformance` CLI that checks a server |
| `packages/conformance` | (private) | Cross-adapter conformance suite: the same descriptors through PGLite (reference), TanStack DB and HTTP |
| `packages/demo` | (private) | Demo app with example pages |
| `packages/e2e` | (private) | Browser e2e against the demo (Sertantai fleet e2e standard; local only) |

## Development Commands

Uses **pnpm workspaces**. Run from the monorepo root.

pnpm is pinned via `packageManager` in the root `package.json` (currently `pnpm@12.28.0`; the lockfile also pins the pnpm binary). Install pnpm with `brew install pnpm`; any other pnpm hands off to the pinned version automatically. Don't use bare `npx pnpm` — it runs the latest major. pnpm settings live in `pnpm-workspace.yaml` (pnpm 11+ ignores pnpm keys in `.npmrc`). pnpm 12 asks before a dependency runs build scripts or installs agent skills: decisions are under `allowBuilds` and `permissions` in `pnpm-workspace.yaml` (`pnpm permissions list`); `@tanstack/db`'s skills are denied.

### Package Management
```bash
pnpm install                   # Install all workspace dependencies
```

### Development
```bash
pnpm dev                       # Start demo dev server
pnpm build                     # Build all packages
pnpm package                   # Package core (svelte-package + publint)
```

### Type Checking
```bash
pnpm check                     # Run svelte-check (core) + tsc (pglite)
pnpm --filter @shotleybuilder/svelte-gridlite-kit check    # Core only
pnpm --filter @shotleybuilder/gridlite-adapter-pglite check # PGLite only
pnpm --filter @shotleybuilder/gridlite-adapter-tanstack-db check # TanStack DB only
```

### Testing
```bash
pnpm test:run                  # Run all tests across all packages
pnpm --filter @shotleybuilder/svelte-gridlite-kit test:run  # Core only (450 tests)
pnpm --filter @shotleybuilder/gridlite-adapter-pglite test:run # PGLite only (94 tests)
pnpm --filter @shotleybuilder/gridlite-adapter-tanstack-db test:run # TanStack DB only (64 tests)
pnpm --filter @shotleybuilder/gridlite-adapter-http test:run # HTTP adapter + reference handler (56 tests)
pnpm --filter @shotleybuilder/gridlite-http-conformance test:run # Server runner (10 tests)
pnpm --filter gridlite-conformance test:run # PGLite vs TanStack DB vs HTTP conformance (233 tests)
pnpm --filter gridlite-conformance generate # Rewrite http-conformance's expected.json and fixture.sql
```

### Linting & Formatting
```bash
pnpm --filter @shotleybuilder/svelte-gridlite-kit lint      # Check with Prettier + ESLint
pnpm --filter @shotleybuilder/svelte-gridlite-kit format    # Format with Prettier
```

## Architecture

### Core Principle

The component accepts a **QueryAdapter** (e.g. `createPGLiteAdapter({ db, table })`), not a data array. All UI operations (filter, sort, group, paginate) translate to SQL query modifications. The adapter executes queries and pushes reactive updates to the UI.

### Adapter Architecture

Core defines a `QueryAdapter` interface (`packages/core/src/lib/adapter.ts`). Adapters implement it:
- **PGLiteAdapter** (`packages/pglite/src/adapter.ts`) — PGLite (Postgres in WASM)
- **TanStackDBAdapter** (`packages/tanstack-db/src/adapter.ts`) — TanStack DB collections (in-memory, reactive)
- **HttpAdapter** (`packages/http/src/adapter.ts`) — sends descriptors to a server (`GET {base}/{kind}?d=…`); `packages/http/src/server.ts` serves the protocol over any adapter

GridLite receives the `adapter` prop and passes it **descriptors** (plain objects: filters, sorting, grouping, page, search), not SQL: `createLiveQuery`, `executeCount`, `createLiveGroupSummary`, `executeGroupCount`, `createLiveGroupDetail`. Each adapter compiles them: PGLite through core's query builder (pure functions → parameterized SQL), TanStack DB through `engine.ts`; the HTTP adapter sends them to a server. A rejected query throws `GridLiteQueryError` (`packages/core/src/lib/errors.ts`) with a `code`, the same in every adapter and in the protocol's 400s. `adapter.init()` discovers the columns in both table and query mode and rejects when it finds none.

### Key Dependencies

| Package | Role |
|---|---|
| `svelte` | Reactive UI framework |
| `@sveltejs/kit` | Dev server and packaging (dev only) |
| `@electric-sql/pglite` | Postgres WASM engine (pglite adapter only) |
| `@tanstack/db` | Reactive client-side database (tanstack-db adapter only) |

**No TanStack Table dependency.** The SQL engine IS the table engine.

### How Operations Map to SQL

| UI Operation | Implementation |
|---|---|
| Filtering | `WHERE` clauses via query builder |
| Sorting | `ORDER BY` |
| Grouping | `GROUP BY` with `SUM`, `AVG`, `COUNT` |
| Pagination | `LIMIT` / `OFFSET` + `SELECT COUNT(*)`; infinite scroll reads 100-row `LIMIT/OFFSET` blocks |
| Value suggestions | `SELECT DISTINCT` |
| Numeric range hints | `SELECT MIN(), MAX()` |
| Column type detection | Schema introspection (`information_schema`) |
| Config persistence | PGLite tables with IndexedDB backing; views keyed by `(grid_id, id)`, multi-statement saves in a transaction |
| Column labels | User-editable, persisted in `_gridlite_column_state` |
| Global search | `ILIKE` or full-text search |

### Project Structure

```
packages/
├── core/src/lib/                    # @shotleybuilder/svelte-gridlite-kit
│   ├── GridLite.svelte              # Main component (uses adapter prop)
│   ├── adapter.ts                   # QueryAdapter, descriptors, LiveHandle / LiveQueryHandle
│   ├── index.ts                     # Public API exports
│   ├── types.ts                     # Column metadata, view configs, feature flags
│   ├── query/
│   │   ├── builder.ts               # FilterCondition -> SQL WHERE clause builder
│   │   └── schema.ts                # Pure type-mapping functions only
│   ├── components/                  # FilterBar, SortBar, GroupBar, etc.
│   ├── utils/                       # fuzzy.ts, formatters.ts, filters.ts, menu.ts (ARIA menu keyboard),
│   │                                # window.ts + blocks.ts (infinite scroll geometry and live blocks)
│   └── styles/gridlite.css
├── pglite/src/                      # @shotleybuilder/gridlite-adapter-pglite
│   ├── adapter.ts                   # PGLiteAdapter class
│   ├── index.ts                     # Public exports
│   ├── live.ts                      # Svelte store wrapper for PGLite live queries
│   ├── schema.ts                    # introspectTable, getColumnNames
│   ├── migrations.ts                # Config table schema creation
│   └── views.ts                     # View/column state CRUD
├── tanstack-db/src/                 # @shotleybuilder/gridlite-adapter-tanstack-db
│   ├── adapter.ts                   # TanStackDBAdapter class
│   ├── index.ts                     # Public exports
│   ├── live.ts                      # LiveQueryHandle wrapper; SharedSources shares one live collection per filters+sort
│   ├── schema.ts                    # Derive ColumnMetadata from Zod schema
│   ├── storage.ts                   # StorageProvider + InMemoryStorage + LocalStorageProvider
│   └── engine.ts                    # SQL semantics as pure functions: filter predicate, sort, group, HAVING, paginate
├── http/src/                        # @shotleybuilder/gridlite-adapter-http (unreleased)
│   ├── protocol.ts                  # Wire protocol: kinds, canonical base64url descriptors, value encoding
│   ├── adapter.ts                   # HttpAdapter: fetch, dedupe + LRU (cache.ts), single-shot handles
│   └── server.ts                    # createGridLiteHandler: Fetch API reference server (ETag/304, cap, coded 400s)
├── http-conformance/                # @shotleybuilder/gridlite-http-conformance (unreleased)
│   ├── src/data.ts                  # Fixture rows/columns + fixtureSql()
│   ├── src/cases.ts                 # Descriptor table (all conformance cases)
│   ├── src/run.ts                   # runCase + normalisation shared by every leg
│   ├── src/runner.ts, cli.ts        # runConformance + protocol-checks.ts; the gridlite-http-conformance CLI
│   └── fixture.sql, expected.json   # Generated by packages/conformance (`generate`); never edit by hand
├── conformance/src/                 # (private) PGLite vs TanStack DB vs HTTP on one fixture
│   ├── fixture.ts                   # Loads the fixture into PGLite (from fixtureSql()) and TanStack DB
│   ├── expected.test.ts             # expected.json / fixture.sql staleness (UPDATE_EXPECTED=1 rewrites)
│   └── conformance.test.ts          # Every case through each adapter; codes pinned; KNOWN_DIFFERENCES allowlist
└── demo/src/routes/                 # Demo app (private)
```

### Core Components

**GridLite.svelte** (core) — Main data grid component
- Accepts a `QueryAdapter` via the `adapter` prop
- Builds SQL via query builder, executes through the adapter
- Subscribes to live queries for reactive updates
- Integrates FilterBar, GroupBar, SortBar, and column controls
- User-editable column labels (double-click header) with adapter-persisted state

**adapter.ts** (core) — Adapter interface definitions
- `QueryAdapter` — contract between GridLite and any database backend
- `LiveHandle` — reactive result subscription (Svelte store compatible); returned by the group queries
- `LiveQueryHandle` — `LiveHandle` plus `update(descriptor)`; returned by `createLiveQuery`
- `LiveQueryState` — rows, fields (`{ name, dataType }`, GridLite types, not OIDs), loading, error
- Omitted `searchColumns` means every allowed column, compared as text

**query/builder.ts** (core) — Pure SQL query builder
- Translates FilterCondition objects to parameterized `WHERE` clauses
- Builds complete queries with sorting, grouping, pagination
- All queries use parameterized values (no string interpolation) to prevent SQL injection

**PGLiteAdapter** (pglite) — PGLite implementation of QueryAdapter
- Wraps PGLite live queries, schema introspection, state persistence
- Created via `createPGLiteAdapter({ db, table })` or `createPGLiteAdapter({ db, query })`

**TanStackDBAdapter** (tanstack-db) — TanStack DB implementation of QueryAdapter
- A TanStack DB live query (`fn.where` with a compiled predicate) keeps the filtered rows live; `engine.ts` sorts, groups, applies HAVING and paginates with SQL semantics
- Uses `createLiveQueryCollection` (framework-agnostic); no indexes required
- Pluggable `StorageProvider` for state persistence (InMemoryStorage or LocalStorageProvider)
- Created via `createTanStackDBAdapter({ collection, columns })` or with `schema` (Zod) for auto column derivation

### UI Components (carried from svelte-table-kit)

**FilterBar.svelte** — Advanced filtering UI
- 12+ filter operators mapped to SQL WHERE clauses
- AND/OR logic between conditions
- Collapsible UI with active filter count badge

**GroupBar.svelte** — Multi-level grouping controls
- Up to 3 nested group levels
- Maps to SQL GROUP BY with aggregation functions
- Expand/collapse functionality

**SortBar.svelte** — Sort controls
- Maps to SQL ORDER BY
- Multi-column sort support

**CellContextMenu.svelte** — Right-click context menu
- Filter by value / Exclude value actions
- Numeric columns get greater than / less than options

**RowDetailModal.svelte** — Row detail overlay (`rowDetailMode: 'modal'`, default)
- Centered modal with backdrop, focus trap, scroll lock
- Prev/next row navigation
- Content via the `rowDetail` snippet

**RecordPanel.svelte** — Non-modal row detail beside the grid (`rowDetailMode: 'panel'`)
- No trap; Escape closes, Alt+↑/↓ prev/next, focus returns to the row's cell
- Both modes track the open row by `config.rowKey` (`detailRowId`, bindable) and report changes through `onDetailChange` / guard with `canChangeDetail`

### Styling System

**Row Height** (`rowHeight` prop):
- `'short'` | `'medium'` (default) | `'tall'` | `'extra_tall'`

**Column Spacing** (`columnSpacing` prop):
- `'narrow'` | `'normal'` (default) | `'wide'`

**Custom Classes** (`classNames` prop):
- Accepts partial ClassNameMap for container, table, thead, tbody, tr, th, td, etc.

**Theme tokens** (since 0.12): every colour is a `--gl-*` custom property whose light value is the `var()` fallback. Never hard-code a colour in a component `<style>`; a guard test in `r6.svelte.test.ts` fails if you do. Dark is opt-in (`theme="dark"`, `.gridlite-dark`, `[data-gridlite-theme=dark]`).

### Feature Flags

Features toggled via the `features` prop:
```typescript
features={{
  columnVisibility: boolean,
  columnResizing: boolean,
  columnReordering: boolean,
  filtering: boolean,
  sorting: boolean,
  pagination: boolean | 'scroll',   // 'scroll' = infinite scroll, needs config.rowKey
  grouping: boolean,
  globalSearch: boolean,
  rowDetail: boolean,
  rowDetailMode: 'modal' | 'panel',
  rowDetailCloseWhenHidden: boolean
}}
```

## Security

**SQL injection prevention is critical.** The query builder MUST use parameterized queries exclusively. Never interpolate user input into SQL strings. All filter values, sort columns, and pagination parameters must be parameterized or validated against schema metadata.

## Testing Strategy

- Test framework: Vitest
- **Core tests** (`packages/core/`): Query builder, pure functions — ~356 tests (`unit` project, Node); `builder-errors.test.ts` pins the error code of every builder throw
- **Component tests** (`packages/core/src/tests/*.svelte.test.ts`): GridLite against a fake `QueryAdapter` — 94 tests (`component` project, jsdom; see `vitest.workspace.ts`)
- **PGLite tests** (`packages/pglite/`): Adapter, live queries, query-mode introspection, schema, migrations, views, SQLSTATE error codes — ~94 tests
- **TanStack DB tests** (`packages/tanstack-db/`): Adapter, live behaviour, shared sources, Zod 3/4 schemas, storage — ~64 tests
- **HTTP tests** (`packages/http/`): protocol encoding, the client over a fake `fetch`, the reference handler over PGLite (ETag/304, the cap, error codes) — 56 tests
- **Conformance** (`packages/conformance/`): every case (from `packages/http-conformance/src/cases.ts`) through PGLite, TanStack DB and HTTP; results and error codes must match unless listed in `KNOWN_DIFFERENCES` — 233 tests (incl. `window.test.ts`: infinite-scroll blocks on a separate fixture). Add a case when changing any adapter's query semantics, then run `pnpm --filter gridlite-conformance generate` (the runner's `expected.json` is checked for staleness)
- **Server runner** (`packages/http-conformance/`): the CLI against the reference handler on a real `node:http` server — 10 tests
- PGLite can be instantiated in-memory for tests (no IndexedDB needed)
- TanStack DB uses `localOnlyCollectionOptions` with `initialData` for pure in-memory tests
- Query builder tests should verify parameterized output, not just results
- Run all: `pnpm -r test:run`
- **E2E** (`packages/e2e/`): Playwright against the demo, following the Sertantai fleet standard (`~/Desktop/sertantai-hub/devkit/e2e/README.md`):
  - `@playwright/test` is pinned **exactly** at the fleet's version (1.65.2), so it shares the fleet's browser cache (`~/.cache/ms-playwright`, a symlink to the offload SSD);
  - Firefox by default, `PW_BROWSER=chromium` to opt in; check the builds with `~/Desktop/sertantai-hub/devkit/e2e/browsers.sh --check`, and never install browsers into `/var`;
  - `sertantai/config.ts` and `sertantai/screens.ts` are verbatim copies of the fleet masters: re-copy them, don't edit them;
  - **local only:** start the demo (`pnpm prepare:core && pnpm dev --port 5199`), then `pnpm --filter gridlite-e2e e2e`. CI and `pnpm check` only type-check the specs, and there's no `test:run`, so `pnpm test:run` skips it;
  - specs: `grid` (filtering, cell menu, search, sorting, grouping, column menu, resizing, keyboard, pagination, row detail), `record-panel`, `persistence` (layout across a reload), `infinite-scroll` (100k rows: scrolling, keyboard, live edits, panel), `screens` (every route, phone and desktop, light and dark);
  - selectors: role and label first; `SCREENS_DIR` writes review screenshots (outside the repo).

## Build System

- **Monorepo:** pnpm workspaces
- **Core package:** `@sveltejs/package` (svelte-package) → `dist/`
- **PGLite adapter:** `tsc` → `dist/`
- **TanStack DB adapter:** `tsc` → `dist/`
- **Demo:** Vite dev server (not published)
- **Validation:** publint checks core package exports

## Common Patterns

### Adding a New Filter Operator
1. Add to FilterOperator type in `packages/core/src/lib/types.ts`
2. Add SQL mapping in `packages/core/src/lib/query/builder.ts`
3. Update FilterCondition.svelte operator dropdown
4. Add test for the SQL output

### Adding a New View State
1. Add a migration to `packages/pglite/src/migrations.ts` (each runs in a transaction with its version bump; don't use try/catch inside one, since a failed statement aborts the transaction)
2. Add load/save logic in `packages/pglite/src/views.ts`
3. Wire into GridLite.svelte state management
4. Add migration for existing databases

## Claude Code Skills

Structured reference files for integrating GridLite into a project. Located in `.claude/skills/`:

| Skill | Path | What it covers |
|---|---|---|
| Quick Start | `.claude/skills/quick-start/` | Install, PGLite init, minimal component, SvelteKit config |
| Props API | `.claude/skills/props-api/` | Complete prop reference with types, defaults, examples |
| Filtering | `.claude/skills/filtering/` | FilterBar, operators by type, programmatic filters |
| Sorting & Grouping | `.claude/skills/sorting-grouping/` | SortBar, GroupBar, multi-level grouping, aggregations |
| Column Management | `.claude/skills/column-management/` | Visibility, resizing, reordering, ColumnPicker |
| Pagination & Search | `.claude/skills/pagination-search/` | Page size, global search, SQL implementation |
| Styling | `.claude/skills/styling/` | Row height, column spacing, toolbar layouts, custom classes |
| State & Callbacks | `.claude/skills/state-callbacks/` | onStateChange, GridState, view persistence |
| Recipes | `.claude/skills/recipes/` | Custom formatters, raw query mode, common patterns |

**Usage from a consuming project:** Point Claude Code at this repository's `.claude/skills/` directory or copy the relevant SKILL.md files into your project's `.claude/skills/` folder.

## Reference Demos

Example pages in `packages/demo/src/routes/examples/` demonstrate focused, single-feature usage:

| Route | What it demonstrates |
|---|---|
| `/examples/minimal` | Zero-config setup with auto-detected schema |
| `/examples/filtering` | FilterBar + programmatic filter buttons |
| `/examples/grouping` | Hierarchical grouping with aggregations |
| `/examples/custom-cells` | Currency, date, boolean, rating formatters |
| `/examples/raw-query` | JOIN, aggregate, CTE queries via `query` prop with full toolbar |
| `/examples/record-panel` | Non-modal record panel: deep link, unsaved-work guard, left-view, sticky offset |
| `/examples/persistence` | IndexedDB-backed PGLite: data and column layout survive a reload |
| `/examples/infinite-scroll` | `pagination: 'scroll'`: 100k rows behind one scrollbar, live edits (#64) |

The main demo at `/` (root) shows all features together with interactive toggles.

## Common Integration Patterns

The top 5 things a Claude Code agent needs when integrating this library:

1. **Install both packages.** `pnpm add @shotleybuilder/svelte-gridlite-kit @shotleybuilder/gridlite-adapter-pglite`. Core has the component; the adapter connects it to PGLite.

2. **Create an adapter, pass it to GridLite.** PGLite must have the `live` extension. Create with `new PGlite({ extensions: { live } })`, then `createPGLiteAdapter({ db, table: 'employees' })` for single-table or `createPGLiteAdapter({ db, query: 'SELECT ...' })` for complex queries. Pass `<GridLite {adapter} />`.

3. **Disable SSR.** Add `export const ssr = false;` to `+layout.ts` or `+page.ts`. Add `optimizeDeps: { exclude: ['@electric-sql/pglite'] }` to `vite.config.ts`.

4. **Column config is optional.** If `config.columns` is omitted, GridLite introspects the schema and auto-generates columns. Provide `config.columns` when you need custom labels, formatting, or to control which columns appear.

5. **Features are opt-in via the `features` prop**, except pagination. Filtering, sorting, grouping, global search, column controls and row detail default to off; pagination is on unless `pagination: false`.

## Relationship to svelte-table-kit

This library is a sibling to `@shotleybuilder/svelte-table-kit`, not a replacement. svelte-table-kit remains the right choice for:
- Apps without PGLite
- Simple tables with small in-memory datasets
- Projects that want TanStack Table compatibility
