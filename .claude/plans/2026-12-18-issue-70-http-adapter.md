# Plan: HTTP Adapter, Wire Protocol & Server Conformance (#70) — r3 (after two reviews)

## Context

sertantai-compliance syncs two read-only reference tables (`legal_register`, 19,782 rows; `legislative_definitions`, 82,850) whole into PGLite: 143.8 MB per cold load, 31–40 s to go live, 1.4–3.0 GB Firefox RSS (measured 2026-12-18, issue #70). The same queries take 8–208 ms on the server. GridLite already hands adapters plain descriptors (`packages/core/src/lib/adapter.ts`), so an adapter that sends them over HTTP lets the grid query the server. Jason chose this on 2026-12-18 (option A′). Compliance builds its Elixir server against the protocol and **won't start until the protocol is agreed on #70**, so posting it is step 1.

Session doc (created after approval): `.claude/sessions/2026-12-18-issue-70.md`, status active. Dependencies: ✅ core 1.0.0-rc.0 (`2026-12-10-sif-report-1-0-rc.md`); ⬜ views #6 (svelte-gridlite-views) published with `ViewStorage`, which blocks only step 14 and the adapter's release.

## Decisions taken (Jason, 2026-12-18)

- **Release:** `@shotleybuilder/gridlite-adapter-http` 0.1.0 with `--tag next`. Core changes ship as 1.0.0-rc.1 on `next`. Every package importing a new core export sets its peer to `^1.0.0-rc.1` (`check-peers.mjs` would accept `^1.0.0-rc.0` against rc.1 without the rc.0 consumer having the exports).
- **D1 — views and column state: wait for views #6.** The HTTP adapter's 8 persistence methods delegate to svelte-gridlite-views' `ViewStorage` (views #6), taken as `storage: ViewStorage`. Step 1 asks views #6 for what `QueryAdapter` needs: `loadView` and column state (`loadColumnState`, `saveColumnState`) in `ViewStorage`, besides the views and group methods #6 lists. The adapter's persistence step (14) and its release wait for views #6 to be published; everything else is built now. tanstack-db's `StorageProvider` is untouched.
- **D2 — runner: a new package `@shotleybuilder/gridlite-http-conformance`** (`packages/http-conformance`): peer core, dependency adapter-http, joins `check-peers.mjs`; compliance adds it as a dev dependency.
- **D3 — error codes: `GridLiteQueryError extends Error { code }`** in `packages/core/src/lib/errors.ts`, new runtime export `./errors` (`./adapter` stays types-only); thrown per the table below; tanstack's `QueryError` becomes a subclass; conformance compares codes. Core, pglite and tanstack-db release.
- **D4 — capped servers:** `introspect` gives `maxPageSize: number | null` (null = no cap; the reference default). GridLite sends no `pageSize` for an unpaginated, uncapped flat grid (`GridLite.svelte:500-501`) and never for nested sub-group summaries (`:758-789`); `groupDetail` has no page fields (`adapter.ts:121-128`). With a cap:
  - `flat` with no `pageSize`, or `pageSize > maxPageSize` → 400 `page_size_too_large`;
  - `groupSummary` with `pageSize > maxPageSize` → 400; with none → the first `maxPageSize` groups and `"truncated": true`;
  - `groupDetail` → at most `maxPageSize` rows and `"truncated": true`;
  - the client ignores `truncated` in 0.1. README: on a capped server use pagination with page sizes ≤ cap, or `maxRows < cap` (GridLite asks for `maxRows + 1`).

## Error codes (D3 = A)

| Code | Builder (`core/src/lib/query/builder.ts`) | TanStack DB |
|---|---|---|
| `unknown_column` | 93, 99, 102 | `engine.ts` 65; `adapter.ts` 188, 201 |
| `unknown_operator` | 334, 521 | 387, 690 |
| `invalid_descriptor` | 189, 230, 546, 556, 682, 694, 723, 728, 735, 834, 921, 1004 | 103, 114, 121, 132, 294, 551, 585, 686 |
| `unsupported` | — | 287 (interval offsets) |
| `page_size_too_large` | — (server cap) | — |
| `descriptor_too_large` | — (HTTP client) | — |

- Plain `Error` stays for adapter construction: builder 41, 45, 61.
- **PGLite:** `live.ts` (setup catch) and `executeCount`/`executeGroupCount` wrap Postgres errors of SQLSTATE class `22` as `invalid_descriptor`; other errors keep no code. `getNumericRange` now throws `unknown_column` for a column outside the allowlist (today it returns `null`, `pglite/src/adapter.ts:367-368`; CHANGELOG "Changed"). The `catch { return [] }` / `catch { return null }` around the suggestion queries (`:358`, `:383`) stay: suggestions are best-effort.
- Conformance compares `{ok:false, code: code ?? null}`. The HTTP handler sends an uncoded error as 500 `internal`.

## Wire protocol (fixed here; in `packages/http/README.md` and on #70)

- **Requests:** `GET {base}/{kind}?d=<descriptor>`; `kind` ∈ `flat`, `count`, `groupSummary`, `groupCount`, `groupDetail`, `distinct`, `range`, `introspect`. `d` = UTF-8 JSON, base64url without padding. `introspect` takes no `d`; `distinct`/`range` take `{"column": "<name>"}`.
- **Canonical descriptor:** keys sorted, `undefined` dropped, filter-node `id`s stripped. Servers must not require `id`.
- **Size:** encoded `d` over 6,000 characters → client error `descriptor_too_large`, no request. No POST fallback.
- **Responses (200, JSON):** `flat`: `{rows, fields}`; `groupSummary`, `groupDetail`: `{rows, fields, truncated?}`; `count`, `groupCount`: `{count}`; `distinct`: `{values: string[]}`, ≤ 200, sorted as text, NULLs excluded (as `pglite/src/adapter.ts:350-352`); `range`: `{min, max}` or `null`; `introspect`: `{columns: ColumnMetadata[], allowedColumns: string[], maxPageSize: number | null}`.
- **Values:** NULL → `null`; boolean → boolean; numbers and aggregates → JSON number when finite and (integers) safe, else a decimal string; `date` columns → ISO 8601 strings: `YYYY-MM-DD` for SQL DATE, full ISO 8601 for timestamps (`timestamptz` with offset, `timestamp` without). The reference handler sends a JS `Date` as `toISOString()` (it can't tell DATE from timestamp: `ColumnDataType` has only `date`, `types.ts:195-201`). JSON → embedded JSON. The client doesn't revive dates.
- **Caching:** `ETag: "<dataVersion>-<first 16 hex of SHA-256(kind + '\n' + d)>"` (Web Crypto), `Cache-Control: private, no-cache`, `Vary: Cookie, Authorization`; `If-None-Match` → 304. The adapter relies on the browser HTTP cache to revalidate.
- **Errors:** 400 `{error:{code, message}}`; 404 unknown `kind`; 500 `internal`; others pass through. Client: `GridLiteQueryError` for a 400 body, `HttpAdapterError {status}` otherwise; into `LiveQueryState.error` or a rejection.

## Client and reference server (`packages/http`, `@shotleybuilder/gridlite-adapter-http`)

- `createHttpAdapter({ baseUrl, fetch?, storage?, cacheSize? = 100 })` → `HttpAdapter implements QueryAdapter`; `fetch` defaults to `globalThis.fetch`.
- `init()`: GET `introspect`; rejects when `columns` is empty; `getAllowedColumns()` = `allowedColumns`.
- One `request(kind, d)`: in-flight dedupe (`Map<url, Promise>`) and an LRU of parsed bodies (`cacheSize`; 0 disables).
- Live handles single-shot: `subscribe` emits `{loading:true}` then the result; `refresh()` refetches past the LRU with `cache: "no-cache"`; flat `update(d)` refetches and a sequence number drops late responses; `destroy()` stops emissions.
- Persistence → `storage: ViewStorage` from svelte-gridlite-views (D1; step 14). Until then the methods are absent from the build, not stubbed: the package isn't released before step 14.
- `createGridLiteHandler(adapter, { maxPageSize: number | null, dataVersion: string | (() => string | Promise<string>) })` → `(req: Request) => Promise<Response>`, subpath `./server` (Fetch API: Node 18+, SvelteKit, Deno). `dataVersion` read per request. Decodes `d`, applies D4, calls the wrapped adapter (a live handle's first loaded state), encodes values, sets ETag/304/errors.
- Files: `src/{index,adapter,protocol,cache,server}.ts` + tests beside them; `README.md`; `package.json` (exports `.` and `./server`, peer `^1.0.0-rc.1`, `build: tsc`, `prepublishOnly` running check-peers); `tsconfig.json`; `vitest.config.ts` aliasing core's subpaths to source as `conformance/vitest.config.ts` does. Add to `adapters` in `scripts/release/check-peers.mjs`.

## Runner package (D2 = A: `packages/http-conformance`)

- **Moves in from `packages/conformance`:** `ROWS`, `COLUMNS`, `Employee` (from `fixture.ts`), `cases.ts`, `run.ts` (`Case`, `Outcome`, `runCase`). These import only core types. **Stays:** `createPGLite`, `createTanStack` in `packages/conformance/src/fixture.ts`, importing `ROWS`/`COLUMNS` from the runner package (workspace dependency).
- **New:** `src/cli.ts` (shebang), `src/protocol-checks.ts`, `fixture.sql`, `expected.json`, `README.md`.
- **package.json:** `build: tsc` → `dist/`; `bin: {"gridlite-http-conformance": "dist/cli.js"}`; `files: ["dist", "fixture.sql", "expected.json"]`; dependency `@shotleybuilder/gridlite-adapter-http`; peer core `^1.0.0-rc.1`; Node ≥ 18 (global `fetch`).
- **Generation:** `packages/conformance/src/expected.test.ts` runs every case through PGLite. With `UPDATE_EXPECTED=1` it writes `../http-conformance/expected.json` and `fixture.sql`; without, it fails if they differ. Script: `pnpm --filter gridlite-conformance generate` = `UPDATE_EXPECTED=1 vitest run src/expected.test.ts`. No `tsx` needed.
- **expected.json:** `{ "version": 1, "table": "gridlite_conformance_employees", "cases": { "<case name>": <Outcome after runCase> } }`, errors as `{ "ok": false, "code": "<code>" | null }`. `runCase` already sorts unsorted results, so the runner compares with deep equality.
- **Table rename:** `gridlite_conformance_employees` in `fixture.sql` and `createPGLite` (`fixture.ts:193`).
- **Dates:** `run.ts` `normaliseValue` also cuts a string matching `^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$` to its first 10 characters, so the HTTP leg's `"2020-01-15T00:00:00.000Z"` equals PGLite's DATE. A server sending `YYYY-MM-DD` passes too.

## Steps (each leaves `pnpm check` and `pnpm test:run` green)

0. **Save the two review reports** (from this conversation) to `.claude/sessions/reviews/2026-12-18-issue-70-plan-claude.md` and `…-r2.md`; the session doc links them.
1. **Post the protocol on #70**: protocol, codes, cap rule. **Comment on views #6** with the methods `QueryAdapter` needs from `ViewStorage` (D1). Building continues; later protocol changes go back to #70.
2. **Error codes (D3).** Files: `core/src/lib/errors.ts`, `builder.ts`, `core/package.json` (`./errors`), `core/src/lib/index.ts`; `tanstack-db/src/engine.ts`, `adapter.ts`; `pglite/src/live.ts`, `adapter.ts`; `conformance/src/run.ts`, `conformance.test.ts`; the `…/errors` alias in `pglite/`, `tanstack-db/`, `conformance/vitest.config.ts`. Tests: a builder test per table row asserting the code; `cases.ts:505-512` agree on `unknown_column`; new cases: unknown operator, negative page, unknown range column (all adapters `unknown_column`).
3. *(removed: D1 is views #6, see step 14)*
4. **Protocol module.** `protocol.test.ts`: round trip per kind; canonical form → one URL; 6,000-char limit; values: bigint beyond 2^53, NUMERIC string, Date, JSON, NULL.
5. **Client adapter.** `adapter.test.ts`, fake `fetch`: init rejects on no columns; dedupe; LRU hit and eviction; `refresh` bypasses LRU; late `update` response dropped; 400 → `GridLiteQueryError` with code; 401 → `HttpAdapterError`; `descriptor_too_large` makes no request; `destroy` stops emissions.
6. **Reference handler.** `server.test.ts` over PGLite: every kind answers; ETag stable for equal `d`, changes with `dataVersion`; 304; headers; 404; bad base64/JSON → `invalid_descriptor`; with `maxPageSize: 5`: flat over cap and flat without `pageSize` → 400, `groupSummary` without `pageSize` and `groupDetail` truncated to 5 with `truncated: true`; uncoded error → 500.
7. **Runner package and moves** (section above); `packages/conformance` imports from it; date normalisation; `generate` script; `expected.test.ts`.
8. **Conformance HTTP leg.** `conformance.test.ts` adds `createHttpAdapter` whose `fetch` calls `createGridLiteHandler(pgAdapter, {maxPageSize: null, dataVersion: "1"})`. Every case matches PGLite including codes; `KNOWN_DIFFERENCES` stays empty.
9. **CLI.** `gridlite-http-conformance --base-url <url> [--header "K: V"]…`: every case through the HTTP adapter vs `expected.json`, then protocol checks: `introspect` columns/allowlist match the fixture; ETag present and `If-None-Match` → 304; `Cache-Control`/`Vary`; unknown kind 404; unknown column → 400 `unknown_column`; bad base64 → `invalid_descriptor`; if `maxPageSize` is set, flat `pageSize: maxPageSize+1` → `page_size_too_large`. Pass/fail per check; non-zero exit on failure. Tested against the handler on a `node:http` server on an ephemeral port, and a handler without ETag that must fail.
10. **Docs.** CLAUDE.md (packages, architecture, test counts), `.claude/skills/quick-start` (HTTP adapter), `.claude/skills/publish/SKILL.md` (new packages, `--tag next`, order), CHANGELOG, READMEs.
11. **Full check:** `pnpm check`, `pnpm test:run`, `pnpm lint`, `pnpm package`, `pnpm build`; the CLI by hand against the handler on a local port.
12. **Commit** on main.
13. **Release core side — ask Jason first.** Publish skill, `--tag next`, in order: core 1.0.0-rc.1; then pglite 0.10.2, tanstack-db 0.11.5 (peers `^1.0.0-rc.1`). Tell compliance on #70 that codes and the reference handler's behaviour are fixed.
14. **Persistence via views #6 (blocked until views #6 is published).** `packages/http`: dependency (or peer) on svelte-gridlite-views at the released version; `storage: ViewStorage` required in `createHttpAdapter`; the 8 methods delegate. Tests: each method calls through to a fake `ViewStorage`. If views #6 ships without `loadView` or column state, stop and ask Jason. If this waits long, the session is suspended here with steps 1–13 done.
15. **Release the HTTP packages — ask Jason first.** adapter-http 0.1.0, then http-conformance 0.1.0, `--tag next`. Tell compliance on #70 (versions, runner command).

## Out of scope (pending sessions if wanted)

A demo route on the HTTP adapter; infinite scroll (#64) over HTTP; showing `truncated` in GridLite; views #6 itself.

## Review triage (plan standard, fresh Claude reviewer; reports saved in step 0)

**r1:** unbounded queries → Take (D4); throw-site mapping → Take (table); peer range → Take; runner checks → Take (step 9); D1–D3 costs → Take, with one **Contest**: views #6 *is* readable (`gh issue view 6 -R shotleybuilder/svelte-gridlite-views` returned it this session); publish skill and file lists → Take; order → Take (step 1); protocol gaps → Take.

**r2:** D4 rejects nested sub-group summaries and `maxRows = cap` → Take (truncate sub-groups; `maxRows < cap`); date comparison → Take (string normalisation in `run.ts`); unknown range column → Take (PGLite throws; suggestion catches stay); runner contents/build → Take (runner section); vitest aliases → Take (steps 2, 3); D1 vs views #6 mismatch → superseded: Jason chose to wait for views #6, and step 1 asks it for `loadView` and column state; nits → Take (694; 121-128; SHA-256; publish order; report paths).

**Accepted after the one re-review (no third review):** r3's fixes are unreviewed; the builder flags any new gap in the session doc.
