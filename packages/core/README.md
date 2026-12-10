# @shotleybuilder/svelte-gridlite-kit

A SQL-native data grid for Svelte 5 and SvelteKit. The grid doesn't take an array of rows: it takes a **query adapter**, and every filter, sort, group and page becomes a query against your database (`WHERE`, `ORDER BY`, `GROUP BY`, `LIMIT`/`OFFSET`).

Install the grid and one adapter:

| Adapter | Package | Backed by |
|---|---|---|
| PGLite | [`@shotleybuilder/gridlite-adapter-pglite`](https://www.npmjs.com/package/@shotleybuilder/gridlite-adapter-pglite) | Postgres in WASM, live queries |
| TanStack DB | [`@shotleybuilder/gridlite-adapter-tanstack-db`](https://www.npmjs.com/package/@shotleybuilder/gridlite-adapter-tanstack-db) | TanStack DB collections |

The two adapters return the same results for the same grid state; a conformance suite checks it.

## Install

```bash
pnpm add @shotleybuilder/svelte-gridlite-kit @shotleybuilder/gridlite-adapter-pglite @electric-sql/pglite
```

## Use

```svelte
<script lang="ts">
	import { PGlite } from '@electric-sql/pglite';
	import { live } from '@electric-sql/pglite/live';
	import { GridLite } from '@shotleybuilder/svelte-gridlite-kit';
	import { createPGLiteAdapter } from '@shotleybuilder/gridlite-adapter-pglite';
	import '@shotleybuilder/svelte-gridlite-kit/styles';

	const db = new PGlite({ extensions: { live } });
	// ...create and fill the contacts table...
	const adapter = createPGLiteAdapter({ db, table: 'contacts' });
</script>

<GridLite
	{adapter}
	config={{ id: 'contacts', rowKey: 'id' }}
	features={{ filtering: true, sorting: true, grouping: true, globalSearch: true }}
/>
```

Columns are discovered from the schema when `config.columns` is omitted. PGLite needs the browser: in SvelteKit set `export const ssr = false` and add `optimizeDeps: { exclude: ['@electric-sql/pglite'] }` to `vite.config.ts`.

## Features

- **Filtering** with 14+ operators, AND/OR groups, value suggestions; a right-click (or Shift+F10) cell menu
- **Sorting, grouping** up to 3 levels with aggregates, **pagination** or a capped unpaginated view, **global search**
- **Columns:** show/hide, reorder, resize, rename; the layout is saved through the adapter
- **Saved views** per grid
- **Row detail** as a modal or a non-modal **record panel** beside the grid (`rowDetailMode: 'panel'`)
- **Theming** with `--gl-*` custom properties, and an opt-in dark palette (`theme="dark"`)
- **Keyboard and screen-reader access:** menus, header actions, cell navigation, `aria-sort`

## Docs

- [Guides](https://github.com/shotleybuilder/svelte-gridlite-kit/tree/main/.claude/skills): quick start, props API, filtering, sorting and grouping, columns, pagination and search, styling, state, recipes
- [Changelog](https://github.com/shotleybuilder/svelte-gridlite-kit/blob/main/CHANGELOG.md)
- [Repository](https://github.com/shotleybuilder/svelte-gridlite-kit), with a demo app of focused examples

MIT licence.
