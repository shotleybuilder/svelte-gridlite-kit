# @shotleybuilder/gridlite-adapter-tanstack-db

The [TanStack DB](https://tanstack.com/db) adapter for [`@shotleybuilder/svelte-gridlite-kit`](https://www.npmjs.com/package/@shotleybuilder/svelte-gridlite-kit). The grid runs over a TanStack DB collection with the same results as the SQL adapter. A live query keeps the filtered rows current; sorting, grouping, aggregates and pagination follow SQL's rules.

## Install

```bash
pnpm add @shotleybuilder/svelte-gridlite-kit @shotleybuilder/gridlite-adapter-tanstack-db @tanstack/db
```

## Use

```ts
import { createCollection, localOnlyCollectionOptions } from '@tanstack/db';
import { createTanStackDBAdapter, LocalStorageProvider } from '@shotleybuilder/gridlite-adapter-tanstack-db';

const collection = createCollection(
	localOnlyCollectionOptions<Order, number>({ id: 'orders', getKey: (o) => o.id, initialData: orders })
);

// Columns from a Zod schema (v3 or v4)...
const adapter = createTanStackDBAdapter({ collection, schema: OrderSchema });

// ...or listed explicitly
const explicit = createTanStackDBAdapter({
	collection,
	columns: [
		{ name: 'id', dataType: 'number', postgresType: 'integer', nullable: false, hasDefault: false },
		{ name: 'customer', dataType: 'text', postgresType: 'text', nullable: true, hasDefault: false }
	],
	// Column layout and saved views; the default is InMemoryStorage
	storage: new LocalStorageProvider()
});
```

Pass the adapter to `<GridLite {adapter} />`; the grid calls `init()`.

**How it matches SQL:**
- Filter values are converted to the column's type. A value that doesn't convert is an error, as in Postgres.
- Negative operators ("does not equal", "does not contain") include NULL rows.
- NULLs sort last when ascending.
- `%` and `_` match literally.
- Text sorts by code unit, like PGLite's default `C` collation.

A conformance suite runs the same grid states through both adapters.

Filtering runs in the client, so a collection in on-demand sync mode loads its full data set.

## Compatibility

- Peers: `@shotleybuilder/svelte-gridlite-kit` (the matching minor), `@tanstack/db` `>=0.6 <0.7`, and optionally `zod` 3 or 4.
- [Changelog](https://github.com/shotleybuilder/svelte-gridlite-kit/blob/main/CHANGELOG.md) · [Repository](https://github.com/shotleybuilder/svelte-gridlite-kit)

MIT licence.
