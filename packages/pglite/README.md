# @shotleybuilder/gridlite-adapter-pglite

The [PGLite](https://pglite.dev) adapter for [`@shotleybuilder/svelte-gridlite-kit`](https://www.npmjs.com/package/@shotleybuilder/svelte-gridlite-kit). The grid's filters, sorts, groups and pages compile to parameterised SQL and run as PGLite live queries, so the grid updates when the data changes.

## Install

```bash
pnpm add @shotleybuilder/svelte-gridlite-kit @shotleybuilder/gridlite-adapter-pglite @electric-sql/pglite
```

## Use

PGLite needs the `live` extension.

```ts
import { PGlite } from '@electric-sql/pglite';
import { live } from '@electric-sql/pglite/live';
import { createPGLiteAdapter } from '@shotleybuilder/gridlite-adapter-pglite';

const db = new PGlite({ extensions: { live } });

// A table: columns and types come from information_schema
const adapter = createPGLiteAdapter({ db, table: 'orders' });

// A table outside `public`
const sales = createPGLiteAdapter({ db, table: 'orders', schema: 'sales' });

// Any query: joins, CTEs, aggregates. Its columns are discovered with LIMIT 0
const joined = createPGLiteAdapter({
	db,
	query: 'SELECT o.*, c.name AS customer FROM orders o JOIN customers c ON c.id = o.customer_id'
});
```

Pass the adapter to `<GridLite {adapter} />`; the grid calls `init()`. `init()` rejects when it finds no columns, for example a misspelt table.

**Saved state:** the column layout and saved views are stored in `_gridlite_*` tables in the same database. They are created on `init()` and migrated in transactions. With an IndexedDB-backed PGLite (`new PGlite('idb://app', …)`), they persist across reloads.

In SvelteKit, set `export const ssr = false` for pages that use PGLite, and add `optimizeDeps: { exclude: ['@electric-sql/pglite'] }` to `vite.config.ts`.

## Compatibility

- Peers: `@shotleybuilder/svelte-gridlite-kit` (the matching minor), `@electric-sql/pglite` `>=0.5 <0.7`.
- [Changelog](https://github.com/shotleybuilder/svelte-gridlite-kit/blob/main/CHANGELOG.md) · [Repository](https://github.com/shotleybuilder/svelte-gridlite-kit)

MIT licence.
