# @shotleybuilder/gridlite-adapter-http

The HTTP adapter for [`@shotleybuilder/svelte-gridlite-kit`](https://www.npmjs.com/package/@shotleybuilder/svelte-gridlite-kit). The grid sends each query to a server instead of holding the table in the browser. It's meant for large tables that people only read, such as reference data. Every grid action (filter, sort, group, page, search) is already a plain descriptor, so the adapter sends it over a small GET protocol, documented below. Any server can implement it.

Queries go to the server; saved views and column state stay in the browser, in a [`svelte-gridlite-views`](https://www.npmjs.com/package/@shotleybuilder/svelte-gridlite-views) `ViewStorage` (0.4.0 or later, a peer dependency).

## Use

```bash
pnpm add @shotleybuilder/gridlite-adapter-http @shotleybuilder/svelte-gridlite-views
```

```ts
import { createHttpAdapter } from '@shotleybuilder/gridlite-adapter-http';
import { pgliteViewStorage } from '@shotleybuilder/svelte-gridlite-views';

const adapter = createHttpAdapter({
	baseUrl: '/api/grid/legal_register',
	storage: pgliteViewStorage(db), // or localStorageViewStorage()
	fetch: authFetch, // optional: your app's fetch with credentials
	cacheSize: 100 // optional: responses kept in memory (0 turns it off)
});
await adapter.init(); // prepares the storage; reads the columns, allowlist and page-size cap
```

- **Saved views and column state** are delegated to `storage`. Give the views kit's store the same storage, so `ViewSelector`/`ViewSidebar` and the grid share one set of views. Over `pgliteViewStorage` the adapter returns what the PGLite adapter would for the same saves (the tests check this).
- **Queries alone:** `createHttpQueryClient({ baseUrl, fetch, cacheSize })` is the query half without `storage`, for code that never saves, such as scripts and the conformance runner. It isn't a full `QueryAdapter`, so don't pass it to GridLite.

- **Single-shot "live" handles.** A handle fetches once; `refresh()` fetches again, past the in-memory cache. Reference data doesn't change while a page is open.
- **Caching:**
  - equal requests in flight share one fetch;
  - a small LRU, keyed by URL, keeps parsed responses;
  - the browser's HTTP cache revalidates with the server's ETags.
- **Errors:**
  - a 400 from the server becomes a `GridLiteQueryError` with the server's `code`;
  - any other failure becomes an `HttpAdapterError` with the HTTP `status`;
  - either one lands in the handle's `error`, or rejects the promise.
- **A server's page-size cap:** see [Page-size cap](#page-size-cap) for which queries it rejects. Use pagination with page sizes up to `adapter.getMaxPageSize()`, or set `maxRows` below the cap (GridLite asks for `maxRows + 1` rows).

## Reference server

`@shotleybuilder/gridlite-adapter-http/server` serves the protocol over any initialised `QueryAdapter`. For example, a PGLite or TanStack DB adapter in Node. It's a Fetch API handler, so it runs on Node 18+, in SvelteKit endpoints and on Deno:

```ts
// src/routes/api/grid/[kind]/+server.ts
import { createGridLiteHandler } from '@shotleybuilder/gridlite-adapter-http/server';

const handle = createGridLiteHandler(adapter, {
	maxPageSize: 500, // or null for no cap
	dataVersion: () => currentBundleVersion() // part of every ETag; change it when the data changes
});
export const GET = ({ request }) => handle(request);
```

The kit's conformance suite runs the HTTP adapter against this handler over PGLite, and every case must match PGLite. To check your own server, use [`@shotleybuilder/gridlite-http-conformance`](../http-conformance/README.md).

## Protocol

This section is the contract for servers. It was agreed on svelte-gridlite-kit#70.

### Requests

```
GET {base}/{kind}?d=<descriptor>
```

- `kind`: `flat`, `count`, `groupSummary`, `groupCount`, `groupDetail`, `distinct`, `range` or `introspect`.
- `d`: the descriptor as UTF-8 JSON, encoded as base64url **without padding**.
  - The descriptor types are core's `QueryDescriptor`, `CountDescriptor`, `GroupSummaryDescriptor`, `GroupCountDescriptor` and `GroupDetailDescriptor` (`@shotleybuilder/svelte-gridlite-kit/adapter`).
  - `introspect` takes no `d`.
  - `distinct` and `range` take `{"column": "<name>"}`.
- **Canonical form:** the client sorts keys, drops `undefined`, and strips the `id` of each filter node and aggregate filter (they're UI ids). So equal queries give equal URLs. **A server must not require `id`.**
- **Size:** the client refuses an encoded `d` over 6,000 characters (`descriptor_too_large`) without sending a request. There's no POST fallback.

### Responses (200, JSON)

| kind | body |
|---|---|
| `flat` | `{rows, fields}` |
| `groupSummary`, `groupDetail` | `{rows, fields, truncated?}` |
| `count`, `groupCount` | `{count}` |
| `distinct` | `{values: string[]}`: at most 200, sorted as text, NULLs left out |
| `range` | `{min, max}`, or `null` for a column with no numeric range |
| `introspect` | `{columns: ColumnMetadata[], allowedColumns: string[], maxPageSize: number \| null}` |

- `fields` is `[{name, dataType}]`, using GridLite's types (`text`, `number`, `date`, `boolean`, `select`, `json`), not database type ids.
- Group summary rows carry the group columns, `_count`, and each aggregation under its alias, as core's query builder names them.

### Values

- NULL → `null`; boolean → `true`/`false`; JSON and JSONB → embedded JSON; text → string.
- Numbers, including aggregates, are JSON numbers when finite and, for integers, within ±2^53. Anything else is a decimal string, e.g. a large `bigint` or a NUMERIC with more than 15 significant digits.
- `date` columns are ISO 8601 strings:
  - `YYYY-MM-DD` for a SQL DATE;
  - the full form for timestamps: `timestamptz` with an offset, `timestamp` without one.

  The conformance check accepts a DATE as `YYYY-MM-DD` or as midnight UTC (`2020-01-15T00:00:00.000Z`), which is what the reference handler sends.

### Page-size cap

`introspect.maxPageSize` is `null` (no cap) or a positive integer. With a cap:

| Request | Answer |
|---|---|
| `flat` with no `pageSize`, or `pageSize > maxPageSize` | 400 `page_size_too_large` |
| `groupSummary` with `pageSize > maxPageSize` | 400 `page_size_too_large` |
| `groupSummary` with no `pageSize` (GridLite's nested sub-groups) | the first `maxPageSize` groups, and `"truncated": true` if there were more |
| `groupDetail` (it has no page fields) | at most `maxPageSize` rows, and `"truncated": true` if there were more |

### Caching

- `ETag: "<dataVersion>-<first 16 hex digits of SHA-256(kind + "\n" + d)>"`.
- `Cache-Control: private, no-cache` and `Vary: Cookie, Authorization`.
- `If-None-Match` with a current ETag → 304, no body.
- Error responses aren't cached (`Cache-Control: no-store`).

### Errors

| Status | Body | When |
|---|---|---|
| 400 | `{"error": {"code", "message"}}` | the query is rejected; codes below |
| 404 | `{"error": {"code": "not_found", …}}` | unknown `kind` |
| 405 | `{"error": {"code": "method_not_allowed", …}}` | not GET |
| 500 | `{"error": {"code": "internal", "message": "Internal error"}}` | anything else (the reference handler doesn't send the real message) |

The 400 codes are core's `QueryErrorCode`s. Every adapter in the kit throws the same ones as `GridLiteQueryError`, and the conformance suite compares them:

| Code | Meaning |
|---|---|
| `unknown_column` | a column outside `allowedColumns` (filter, sort, group, search, distinct, range) |
| `unknown_operator` | a filter or aggregate-filter operator GridLite doesn't know |
| `invalid_descriptor` | a malformed descriptor: bad base64url or JSON, a missing `grouping`/`groupValues`/`column`, a negative page, a value the column's type can't take (Postgres SQLSTATE class 22) |
| `unsupported` | valid, but this backend can't run it |
| `page_size_too_large` | over the server's cap (above) |

## License

MIT
