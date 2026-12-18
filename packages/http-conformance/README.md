# @shotleybuilder/gridlite-http-conformance

Checks a server against the GridLite HTTP wire protocol (see [`@shotleybuilder/gridlite-adapter-http`](../http/README.md#protocol)). It runs the kit's conformance cases through the HTTP adapter and compares each result with the reference: PGLite over the same fixture. It then checks the protocol itself: introspect, ETag/304, the caching headers and the error responses.

> **Status: not yet released.** It ships with the HTTP adapter's 0.1.0.

## Use

1. **Load the fixture** into your server's test database. `fixture.sql` (in this package) drops, creates and fills `gridlite_conformance_employees`: eight rows with NULLs, `''`, JSON, dates, booleans, an all-NULL column, LIKE metacharacters and mixed case. It's plain Postgres SQL.
2. **Serve that table** at a protocol base URL, with every column allowed.
3. **Run the check:**

```bash
pnpm add -D @shotleybuilder/gridlite-http-conformance
pnpm exec gridlite-http-conformance --base-url http://localhost:4000/api/grid/conformance \
  --header "Authorization: Bearer $TOKEN"
```

It prints ✓ or ✗ for each case and check, with what differed. It exits 0 when everything passes, 1 when anything fails, and 2 on a usage error or when the server can't be reached.

### A capped server

On a server with a `maxPageSize`, the runner asks for `page: 0, pageSize: <cap>` in each flat case that has no `pageSize`. With the cap at 25 or more, this changes no result. Two cases ask for 25 rows, so a cap below 25 is reported as a setup failure. Run the check with the cap at 25 or more, or with no cap.

## What's compared

- **Results:**
  - rows, with exact order where the case sorts, and as a set where it doesn't;
  - counts, group summaries with their aggregates, distinct values and ranges;
  - for a rejected query, the error **code** (`unknown_column`, `invalid_descriptor`, …), not the message.
- **Normalisation:** values are compared after the same normalisation the kit's own suite uses. Numbers are rounded to 6 decimal places, numeric strings in aggregates become numbers, and a DATE may be sent as `YYYY-MM-DD` or as midnight UTC.
- **Protocol checks:**
  - `introspect` lists the fixture's columns with their GridLite types, allows them all, and reports `maxPageSize` as null or a positive integer;
  - a query sends an `ETag`, `Cache-Control: private, no-cache` and `Vary: Cookie, Authorization`, and `If-None-Match` gives 304;
  - an unknown kind is 404; an unknown column is 400 `unknown_column`; a `d` that isn't base64url is 400 `invalid_descriptor`;
  - when capped, a page over the cap is 400 `page_size_too_large`.

## Programmatic use

```ts
import { runConformance } from '@shotleybuilder/gridlite-http-conformance';

const report = await runConformance({ baseUrl, headers: { Authorization: `Bearer ${token}` } });
expect(report.failed).toBe(0);
```

The package also exports the fixture (`ROWS`, `COLUMNS`, `TABLE`, `fixtureSql()`), the cases (`CASES`, `runCase`), and `expected.json` (`loadExpected()`).

## Keeping it current (kit maintainers)

The kit's conformance suite (`packages/conformance`) generates `expected.json` and `fixture.sql` from PGLite, and fails when either is stale. After changing a case or the fixture, run:

```bash
pnpm --filter gridlite-conformance generate
```

## License

MIT
