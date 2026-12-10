---
name: gridlite-props-api
description: "Complete prop reference for GridLite component: every prop with type, default, and usage. Use when you need to know what props GridLite accepts."
user-invocable: true
---

# GridLite Props API Reference

## Component Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `adapter` | `QueryAdapter` | required | Database adapter (PGLite or TanStack DB). Swapping it after mount re-initialises the grid against the new adapter (since 0.11); filters, sorting and grouping are kept, and the column layout is reloaded. |
| `config` | `GridConfig` | — | Grid configuration object |
| `features` | `GridFeatures` | `{}` | Feature toggle flags |
| `classNames` | `Partial<ClassNameMap>` | `{}` | Custom CSS class overrides |
| `rowHeight` | `RowHeight` | `'medium'` | Row height variant. Bindable (`bind:rowHeight`): the view menu changes it. |
| `columnSpacing` | `ColumnSpacing` | `'normal'` | Column spacing variant. Bindable (`bind:columnSpacing`). |
| `toolbarLayout` | `ToolbarLayout` | `'airtable'` | Toolbar arrangement preset |
| `theme` | `'light' \| 'dark'` | — | Built-in palette (since 0.12). Unset, the grid uses inherited `--gl-*` tokens, light by default. See the Styling skill. |
| `onRowClick` | `(row) => void` | — | Row click (or Enter on a cell) callback. With row detail on, it runs after `canChangeDetail` allows the change, and not at all on a refusal (since 1.0). |
| `onStateChange` | `(state) => void` | — | State change callback |
| `detailRowId` | `string \| null` | `null` | Bindable (since 0.13): the open row detail's id, the `config.rowKey` value (`#<index>` without one). Set it to open a row, e.g. from a `?id=` deep link; `null` closes. |
| `detailLabel` | `string` | `'Row details'` | Accessible name (and panel header) of the row detail. |
| `onDetailChange` | `(e: DetailChangeEvent) => void` | — | `{ id, row, reason }`, with reason `'open' \| 'navigate' \| 'close' \| 'set' \| 'left-view'`. `open`, `navigate` and `close` are user actions. `set` (since 1.0): your code changed `detailRowId`, e.g. a deep link; `row` is null until the row is on screen. `left-view`: the open row is no longer among the rows on screen (filtered out, paged away, deleted). |
| `canChangeDetail` | `(nextId) => boolean \| Promise<boolean>` | — | Guard against losing unsaved work: return false to keep the current row open. Called for close, prev/next and clicking another row; not for changes you make through `detailRowId`. |

## Creating an Adapter

**PGLite adapter:**
```typescript
import { createPGLiteAdapter } from '@shotleybuilder/gridlite-adapter-pglite';
const adapter = createPGLiteAdapter({ db, table: 'employees' });
// or: createPGLiteAdapter({ db, query: 'SELECT ...' })
// or: createPGLiteAdapter({ db, table: 'orders', schema: 'sales' })
```

**TanStack DB adapter:**
```typescript
import { createTanStackDBAdapter } from '@shotleybuilder/gridlite-adapter-tanstack-db';
const adapter = createTanStackDBAdapter({ collection, columns: [...] });
// or: createTanStackDBAdapter({ collection, schema: zodSchema })
```

## GridConfig

```typescript
interface GridConfig {
  id: string;                              // Unique grid identifier
  columns?: ColumnConfig[];                // Column display config
  defaultVisibleColumns?: string[];        // Columns visible by default
  defaultColumnOrder?: string[];           // Initial column order
  defaultColumnSizing?: Record<string, number>; // Initial column widths
  defaultFilters?: FilterCondition[];      // Filters applied on load
  filterLogic?: 'and' | 'or';             // Filter combination logic
  defaultSorting?: SortConfig[];           // Sort applied on load
  defaultGrouping?: GroupConfig[];         // Grouping applied on load (max 3 levels)
  rowKey?: string;                         // Column with a unique id per row; keys rendered rows (since 0.12)
  maxRows?: number | false;                // Row cap when pagination is off (default 1000; false = no cap)
  pagination?: {
    pageSize: number;                      // Rows per page (default: 25); followed after mount
    pageSizeOptions?: number[];            // Page size dropdown options
  };
}
```

The `default*` values and `filterLogic` are **initial values only**: changing them after mount does nothing, so a re-render of the parent can't wipe out the user's edits. Use `applyConfig()` or the setters to change them later. `pagination.pageSize` is the exception (since 0.10.3): when the prop changes, the grid switches to the new page size and resets to page 0.

**`rowKey`** names a column whose values identify rows (a primary key). Svelte then reuses each row's DOM when the data changes instead of re-rendering by position. Without it, rows are keyed by position. Repeated values are tolerated.

**`maxRows`** applies only with `features.pagination: false`. The grid asks the database for at most `maxRows` rows (a `LIMIT`, so an unbounded table is never fetched whole) and shows a notice: "Showing the first 1000 of 52,310 rows". Grouped views are not capped. For every row behind one scrollbar instead, use `features.pagination: 'scroll'` (since 1.1; needs `rowKey`), where `maxRows` doesn't apply.

## GridFeatures

```typescript
interface GridFeatures {
  columnVisibility?: boolean;    // Show/hide columns via picker
  columnResizing?: boolean;      // Drag to resize column widths
  columnReordering?: boolean;    // Drag to reorder column headers
  filtering?: boolean;           // FilterBar with 14+ operators
  sorting?: boolean;             // SortBar with multi-column sort
  pagination?: boolean | 'scroll'; // Page controls (default: true); false = capped list; 'scroll' = infinite scroll (needs rowKey, since 1.1)
  grouping?: boolean;            // GroupBar with hierarchical groups
  globalSearch?: boolean;        // Search across all columns
  rowDetail?: boolean;           // Click a row (or Enter on a cell) to open its detail
  rowDetailMode?: 'modal' | 'panel'; // 'panel' (since 0.13): non-modal, beside the grid
  rowDetailCloseWhenHidden?: boolean; // Close when the open row leaves the rows on screen
}
```

## ColumnConfig

```typescript
interface ColumnConfig {
  name: string;                  // Must match database column name
  label?: string;                // Display label (defaults to name)
  dataType?: ColumnDataType;     // Override auto-detected type
  format?: (value: unknown) => string;  // Plain-text cell formatter
  visible?: boolean;             // Default visibility
  width?: number;                // Default width in pixels
}
```

> **Note:** `format()` returns plain strings only. For rich HTML (badges, links, buttons), use the `cell` snippet instead. See [Snippets](#snippets) below.

## RowHeight

`'short'` | `'medium'` | `'tall'` | `'extra_tall'`

## ColumnSpacing

`'narrow'` | `'normal'` | `'wide'`

## ToolbarLayout

| Value | Description |
|---|---|
| `'airtable'` | Right-aligned: Columns, Filter, Group, Sort, View, Search |
| `'excel'` | Two rows: data controls top, view controls bottom |
| `'shadcn'` | Search left, data controls middle, view controls right |
| `'aggrid'` | Search bar on top; the table on the left; a sidebar on the right with the column list and an always-open filter panel (fixed in 0.12, issue #1) |

## Snippets

GridLite takes Svelte 5 snippet props for rich content. Declare them inside the `<GridLite>` tag, or pass a snippet defined elsewhere as a prop:

| Snippet | Argument | Purpose |
|---|---|---|
| `cell` | `{ value, row, column }` | Rich HTML cell content (badges, links, buttons) |
| `toolbarStart` | — | Custom controls at the start of the toolbar |
| `toolbarEnd` | — | Custom controls at the end of the toolbar |
| `rowDetail` | `RowDetailContext`: `{ row, id, close, prev, next, hasPrev, hasNext }` | Custom row detail content (modal or panel). `row` is null when the open row isn't on screen. |

The hyphenated names `toolbar-start`, `toolbar-end` and `row-detail` were removed in 0.11.0 (deprecated since 0.10.2).

**`cell`** overrides all cell rendering. Use `column` to branch per column:

```svelte
<GridLite {adapter} config={...}>
  {#snippet cell({ value, row, column })}
    {#if column === 'status'}
      <span class="badge">{value}</span>
    {:else}
      {value ?? ''}
    {/if}
  {/snippet}
</GridLite>
```

When no `cell` snippet is provided, `format()` functions are used as fallback, then raw values.

**`toolbarStart` / `toolbarEnd`** inject custom buttons into both the standard and aggrid toolbar layouts:

```svelte
<GridLite {adapter} config={...}>
  {#snippet toolbarStart()}
    <button onclick={saveView}>Save View</button>
  {/snippet}
  {#snippet toolbarEnd()}
    <button onclick={exportCSV}>Export</button>
  {/snippet}
</GridLite>
```

**`rowDetail`** overrides the default content of the detail modal or panel. When it isn't provided, the detail lists every column, hidden ones included (the "back of the card"):

```svelte
<GridLite {adapter} config={...} features={{ rowDetail: true }}>
  {#snippet rowDetail({ row, close })}
    <h3>{row?.name}</h3>
    <p>Price: ${row?.price}</p>
    <button onclick={close}>Close</button>
  {/snippet}
</GridLite>
```

## Public Methods

Access via `bind:this`:

```svelte
<GridLite bind:this={grid} ... />

<script>
  let grid: GridLite;
  grid.setFilters(filters, logic);
  grid.setSorting(sorting);
  grid.setGrouping(grouping);
  grid.setPage(pageNumber);
  grid.setPageSize(size);
  grid.setGlobalSearch(searchTerm);

  // Batch update — applies all state atomically (single query rebuild)
  grid.applyConfig({
    filters, sorting, grouping,
    columnVisibility: { name: true, id: false },
    columnOrder: ['name', 'email'],
    columnSizing: { name: 250 },
    globalSearch: '', page: 0, pageSize: 50,
  });
</script>
```
