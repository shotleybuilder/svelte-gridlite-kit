---
name: gridlite-recipes
description: "GridLite common integration patterns: custom cell formatters, rich cell rendering via snippets, toolbar snippets, row detail modal, raw query mode, tables outside public. Use for copy-paste examples."
user-invocable: true
---

# GridLite Recipes

## Custom Cell Formatters (Plain Text)

Use `format()` for simple text-only formatting:

```svelte
<GridLite
  {adapter}
  config={{
    id: 'grid',
    columns: [
      { name: 'salary', label: 'Salary',
        format: (v) => v ? `$${Number(v).toLocaleString()}` : '—' },
      { name: 'hire_date', label: 'Hired',
        format: (v) => v ? new Date(String(v)).toLocaleDateString() : '—' },
      { name: 'active', label: 'Status',
        format: (v) => v ? 'Active' : 'Inactive' },
      { name: 'rating', label: 'Rating',
        format: (v) => v ? `${Number(v).toFixed(1)} / 5.0` : 'N/A' }
    ]
  }}
/>
```

## Rich Cell Rendering (HTML via Snippet)

Pass a `cell` snippet for badges, links, buttons, or any HTML:

```svelte
<GridLite {adapter} config={{ id: 'grid' }}>
  {#snippet cell({ value, row, column })}
    {#if column === 'status'}
      <span class="badge" class:active={value === 'active'}>
        {value}
      </span>
    {:else if column === 'salary'}
      <span style="font-weight: 600">${Number(value).toLocaleString()}</span>
    {:else if column === 'name'}
      <a href="/employees/{row.id}">{value}</a>
    {:else}
      {value ?? ''}
    {/if}
  {/snippet}
</GridLite>
```

The `cell` snippet receives `{ value, row, column }`: the cell value, the full row object, and the column name. When no `cell` snippet is provided, `format()` is used as fallback.

## Custom Toolbar Buttons

Inject buttons into the toolbar with the `toolbarStart` and `toolbarEnd` snippets:

```svelte
<GridLite {adapter} config={{ id: 'grid' }}>
  {#snippet toolbarStart()}
    <button onclick={saveView}>Save View</button>
  {/snippet}
  {#snippet toolbarEnd()}
    <button onclick={exportCSV}>Export CSV</button>
    <button onclick={reparse}>Reparse</button>
  {/snippet}
</GridLite>
```

The hyphenated names (`toolbar-start`, `toolbar-end`, `row-detail`) were removed in 0.11.0; use the camelCase names above.

Works with all `toolbarLayout` presets including `aggrid`.

## Row Click Handler

```svelte
<GridLite
  {adapter}
  onRowClick={(row) => {
    selectedEmployee = row;
    showSidebar = true;
  }}
/>
```

## Row Detail Modal

Default (auto-generated key-value layout):

```svelte
<GridLite
  {adapter}
  features={{ rowDetail: true }}
  config={{
    id: 'grid',
    columns: [
      { name: 'name', label: 'Full Name' },
      { name: 'email', label: 'Email Address' }
    ]
  }}
/>
```

Custom row detail content via the `rowDetail` snippet:

```svelte
<GridLite {adapter} config={{ id: 'grid' }} features={{ rowDetail: true }}>
  {#snippet rowDetail({ row, close })}
    <h3>{row?.name}</h3>
    <dl>
      <dt>Email</dt><dd>{row?.email}</dd>
      <dt>Department</dt><dd>{row?.department}</dd>
    </dl>
    <button onclick={close}>Close</button>
  {/snippet}
</GridLite>
```

Click any row (or focus one of its cells and press Enter) to open a detail modal with prev/next navigation. The open row is tracked by `config.rowKey`, so a live update, sort or filter never swaps in a different row (since 0.13; set `rowKey`). This works in grouped views too (since 0.10.3): prev/next moves through the rows currently shown, across expanded groups.

Keyboard: Escape closes, the arrow keys move to the previous or next row (except while typing in a field in your `rowDetail` content), and Tab stays inside the dialog. Focus returns to the row when the modal closes.

## Record Panel (since 0.13)

For work queues, where people read a record, act on it, and go to the next while keeping the grid in view: the detail opens **beside** the grid, non-modal. The grid shows the key columns; the panel shows the rest (Airtable's "expanded record").

```svelte
<script lang="ts">
  let openId: string | null = $state(page.url.searchParams.get('case'));
  let note = $state('');
</script>

<GridLite
  {adapter}
  bind:detailRowId={openId}
  detailLabel="Case"
  config={{ id: 'cases', rowKey: 'id', columns, defaultVisibleColumns: ['id', 'title', 'status'] }}
  features={{ rowDetail: true, rowDetailMode: 'panel' }}
  canChangeDetail={() => !note || confirm('Discard the unsaved note?')}
  onDetailChange={(e) => { if (e.reason === 'left-view') {/* e.g. it was resolved */} }}
>
  {#snippet rowDetail({ row, id })}
    {#if row}
      <h2>{row.title}</h2>
      <!-- load more by id here: async content, an audited fetch, a form -->
      <textarea bind:value={note}></textarea>
    {:else}
      <p>Case {id} isn't on this page.</p>
    {/if}
  {/snippet}
</GridLite>
```

- **Requires `config.rowKey`**: the open row is tracked by its id across pages, sorts, filters and live updates.
- **The open row is highlighted** (`.gridlite-row-open`, `aria-current="true"`).
- **Keyboard:** Escape closes. Alt+↑ and Alt+↓ move to the previous and next row, from the panel or the grid. Focus moves into the panel when it opens and back to the row when it closes. Nothing is trapped: Tab leaves the panel.
- **Events:** `onDetailChange` reports every change of the open row. User actions are `'open'`, `'navigate'` and `'close'`, and pass `canChangeDetail` first. Setting `detailRowId` yourself (a deep link, closing from your code) reports `'set'` and isn't guarded (since 1.0).
- **The panel is an `<aside>`** (a complementary landmark) named by `detailLabel`. In tests, find it with `getByRole('complementary', { name: 'Case' })`, not `region`.
- **Out of view:** when the open row leaves the rows on screen, the panel keeps its last snapshot and fires `onDetailChange({ reason: 'left-view' })`. Set `features.rowDetailCloseWhenHidden: true` to close it instead.
- **Layout:**
  - `--gl-panel-width` sets the panel's width (default 40%).
  - `--gl-panel-top` sets the sticky offset, e.g. the height of a sticky app header.
  - `--gl-row-open-bg` sets the open row's background.
  - When the grid is narrower than 640px, the panel stacks underneath it.
- **Swapping the adapter keeps the panel open** (since 0.11 the `adapter` prop can change after mount), so you don't need a `{#key adapter}`.

See `/examples/record-panel` in the demo.

## Raw SQL Query Mode (PGLite Only)

Use `query` instead of `table` when creating a PGLite adapter for joins, CTEs, or custom SQL:

```typescript
import { createPGLiteAdapter } from '@shotleybuilder/gridlite-adapter-pglite';

const adapter = createPGLiteAdapter({
  db,
  query: `
    SELECT e.name, e.salary, d.name AS department_name
    FROM employees e
    JOIN departments d ON e.department_id = d.id
    WHERE e.active = true
  `,
});
```

```svelte
<GridLite {adapter} config={{ id: 'joined-grid' }} />
```

Since pglite 0.9.0, `init()` discovers the query's columns (it runs the query with `LIMIT 0`), so filtering, sorting, grouping, global search, value suggestions and numeric ranges all work in query mode, and only the query's columns are accepted. Nullability isn't known for query columns, so every column is treated as nullable.

The query can't use `$1`-style parameters, and `init()` rejects a query that fails to run.

## Tables Outside `public`

```typescript
createPGLiteAdapter({ db, table: 'orders', schema: 'sales' });
// or
createPGLiteAdapter({ db, table: 'sales.orders' });
```

`init()` rejects with a clear message when the table can't be found, rather than showing an empty grid.

## TanStack DB with Zod Schema

Use a Zod schema instead of explicit columns for automatic type derivation:

```typescript
import { z } from 'zod';
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db';
import { createTanStackDBAdapter } from '@shotleybuilder/gridlite-adapter-tanstack-db';

const employeeSchema = z.object({
  id: z.number(),
  name: z.string(),
  department: z.string(),
  salary: z.number(),
  active: z.boolean(),
  hired_date: z.string(),
});

const collection = createCollection(
  localOnlyCollectionOptions({
    id: 'employees',
    getKey: (item) => item.id,
    initialData: employeesFromApi,
  }),
);

const adapter = createTanStackDBAdapter({
  collection,
  schema: employeeSchema,
});
```

## TanStack DB with LocalStorage Persistence

Persist view/column state across page reloads using `LocalStorageProvider`:

```typescript
import { createTanStackDBAdapter, LocalStorageProvider } from '@shotleybuilder/gridlite-adapter-tanstack-db';

const adapter = createTanStackDBAdapter({
  collection,
  columns: [...],
  storage: new LocalStorageProvider(),
});
```

View names, column visibility, widths, and ordering persist to `localStorage` under namespaced keys.

## Connecting to Existing PGLite Instance

```svelte
<script>
  import { getContext } from 'svelte';
  import { createPGLiteAdapter } from '@shotleybuilder/gridlite-adapter-pglite';

  const db = getContext('pglite');
  const adapter = createPGLiteAdapter({ db, table: 'my_table' });
</script>

<GridLite {adapter} config={{ id: 'grid' }} />
```

## External Data Loading (PGLite)

```typescript
onMount(async () => {
  const db = new PGlite({ extensions: { live } });
  await db.exec(`CREATE TABLE products (...)`);

  const response = await fetch('/api/products');
  const products = await response.json();

  for (const p of products) {
    await db.query(
      'INSERT INTO products (name, price, category) VALUES ($1, $2, $3)',
      [p.name, p.price, p.category]
    );
  }

  adapter = createPGLiteAdapter({ db, table: 'products' });
});
```

## Using Built-in Formatters

```typescript
import {
  formatDate,
  formatCurrency,
  formatNumber,
  formatPercent
} from '@shotleybuilder/svelte-gridlite-kit';

const columns = [
  { name: 'created_at', format: (v) => formatDate(v, 'short') },
  { name: 'price', format: (v) => formatCurrency(v, 'USD') },
  { name: 'quantity', format: (v) => formatNumber(v, 0) },
  { name: 'growth', format: (v) => formatPercent(v, 1) }
];
```

## Fuzzy Search Utility

```typescript
import { fuzzySearch } from '@shotleybuilder/svelte-gridlite-kit';

const results = fuzzySearch(items, 'query', {
  keys: ['name', 'description'],
  threshold: 0.3
});
```
