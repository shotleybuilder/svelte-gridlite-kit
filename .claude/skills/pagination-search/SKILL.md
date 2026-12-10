---
name: gridlite-pagination-search
description: "GridLite pagination and global search: page size options, programmatic page control, global search setup. Use when configuring pagination or search."
user-invocable: true
---

# GridLite Pagination & Search

## Pagination

### Enable (On by Default)

```svelte
<GridLite
  features={{ pagination: true }}
  config={{
    id: 'grid',
    pagination: {
      pageSize: 25,
      pageSizeOptions: [10, 25, 50, 100]
    }
  }}
/>
```

`config.pagination.pageSize` can be bound to reactive state: when it changes after mount, the grid switches to it and returns to page 0 (since 0.10.3). Before 0.10.3, only the initial value was used.

### Disable Pagination

```svelte
<GridLite features={{ pagination: false }} />
```

One scrolling list capped at `config.maxRows` (default 1000), with a notice when there are more. For every row behind one scrollbar, use `pagination: 'scroll'` (below).

### Infinite Scroll (since 1.1)

```svelte
<GridLite {adapter} config={{ id: 'orders', rowKey: 'id' }} features={{ pagination: 'scroll' }} />
```

Every matching row sits behind one scrollbar, and only the rows near the viewport are fetched and rendered. The demo scrolls 100,000 rows.

- **Requires `config.rowKey`.** The grid appends it to the sort as a tiebreak, so rows can't repeat or go missing between blocks. Without one, the grid shows the capped rows of `pagination: false` and logs a warning.
- **Blocks:** the result is read in blocks of 100 rows, each an ordinary paged live query (`LIMIT 100 OFFSET k*100`). Any adapter works, with no extra methods. Blocks near the viewport stay live, so edits show; blocks scrolled away are dropped. While a scroll is in progress, grey placeholder rows show; blocks load once scrolling settles.
- **One-line rows.** Every row has the same measured height, cells clip to one line, and the table uses a fixed layout (widths come from `columns[].width` or resizing). A `cell` snippet taller than a line is clipped.
- **Its own viewport.** The grid scrolls inside a box `--gl-scroll-height` high (default `70vh`), and the header sticks to its top.
- **Keyboard:** the arrow keys, PageUp/PageDown and Ctrl+Home/End move through every row, loading as needed.
- **Row detail:** prev/next cross blocks. `'left-view'` fires when the open row leaves the *result*: scrolling it away doesn't count.
- **Not in scroll mode:**
  - grouped grids page as with `pagination: true`;
  - `maxRows` doesn't apply;
  - `setPage()` and `applyConfig({ page })` do nothing; `setPageSize()` stores the size for paged mode.
- **Limits:**
  - browsers cap element heights, so beyond about 400,000 rows (at the default row height) the grid shows the first ones and says so;
  - a block deep into a large table costs an `OFFSET` scan, so index the columns users sort by (PGLite runs on the main thread; a deep unindexed sort can take about 100ms per block at 100k rows).

### Programmatic Page Control

```typescript
grid.setPage(0);         // Go to first page
grid.setPage(5);         // Go to page 6 (0-indexed)
grid.setPageSize(50);    // Change page size (resets to page 0)
```

### SQL Implementation

```sql
-- Page 2, 25 per page
SELECT * FROM employees ORDER BY "id" LIMIT 25 OFFSET 25

-- Total count for pagination controls
SELECT COUNT(*) AS total FROM employees
```

### Pagination with Grouping

When grouping is active, pagination applies to **group count**, not row count:
- "Page 1 of 3 (50 groups)" instead of "Page 1 of 10 (250 rows)"

## Global Search

### Enable

```svelte
<GridLite features={{ globalSearch: true }} />
```

### Behaviour

- Search input appears in the toolbar
- 300ms debounce on input
- Searches **every column**, compared as text (`col::text ILIKE`), so numbers, booleans and dates match too
- `%` and `_` in the search term match literally
- Resets to page 0 on search
- Clear button appears when search is active

### Programmatic Search

```typescript
grid.setGlobalSearch('engineering');
grid.setGlobalSearch('');  // Clear search
```

### SQL Implementation

```sql
-- Searches every column (cast to text) with OR
WHERE ("name"::text ILIKE '%' || $1 || '%' ESCAPE '\'
   OR "salary"::text ILIKE '%' || $1 || '%' ESCAPE '\'
   OR "department"::text ILIKE '%' || $1 || '%' ESCAPE '\')
```

### Combined with Filters

Global search combines with FilterBar conditions using AND:

```sql
WHERE ("department" = $1)                    -- from FilterBar
  AND ("name" ILIKE '%' || $2 || '%'         -- from global search
       OR "email" ILIKE '%' || $2 || '%')
```
