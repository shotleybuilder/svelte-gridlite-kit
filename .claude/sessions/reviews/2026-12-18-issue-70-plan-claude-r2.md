# Plan review r2 — #70 HTTP adapter (standard: plan, fresh Claude reviewer)

Reviewer: the sertantai-legal `reviewer` agent's instructions, standard `sertantai-legal/.claude/review-standards/plan.md`, run 2026-12-18 on the r2 plan (after r1's fixes).

### D4-A rejects queries GridLite always sends — Blocker
- Where: D4 option A; step 6; step 8 cap check
- Finding: Option A answers `groupSummary` without `pageSize` with 400 `page_size_too_large`, but GridLite sends exactly that in two places the option doesn't cost.
  - **Nested groups:** the sub-group summary never sends `page`/`pageSize`, even with pagination on (`GridLite.svelte:758-789`). Every nested-group expansion fails on a capped server.
  - **Capped mode:** it sends `pageSize: cap + 1` (`GridLite.svelte:501`), so the README advice "`maxRows ≤ cap`" gets a 400 at `maxRows = cap`.
  - Neither option says what a capped server does with these. The rule is posted to compliance in step 1.
- Fix: State the rule for sub-group summaries (truncate like `groupDetail`, or page them in core). Correct the advice to `maxRows < cap`, or make the limit `cap + 1`. Re-cost A and B before Jason chooses.

### Date comparison rests on a false claim — Major
- Where: Wire protocol "Values"; steps 7, 8
- Finding: The plan says conformance compares the first 10 characters "as `run.ts` `normaliseValue` already does". It slices only `Date` instances (`run.ts:62`); strings pass through.
  - The HTTP client "doesn't revive dates", so the HTTP leg returns `"2020-01-15T00:00:00.000Z"` against PGLite's `"2020-01-15"`.
  - Step 7 names no `run.ts` change and no way to tell which keys are dates.
- Fix: Specify the normalisation (for example, by `fields[].dataType === "date"`, which means `live()` must return fields) and list `run.ts` in step 7.

### "Unknown range column" case has no stated outcome — Major
- Where: Step 2 new cases; error-code table
- Finding: PGLite's `getNumericRange` returns `null` for an unknown column (`pglite/src/adapter.ts:367-368`, before `quoteIdentifier`). TanStack throws (`tanstack-db/src/adapter.ts:200-201`).
  - The case fails unless one adapter changes; the plan names neither the change nor the expected code.
  - PGLite's `distinct` and `range` also swallow database errors (`catch { return [] }` at 358, `catch { return null }` at 383). The SQLSTATE rule for "the adapter's one-shot queries" doesn't say whether these stay swallowed.
- Fix: State that PGLite throws `unknown_column` here (a behaviour change for the changelog) and whether the two catches stay.

### Published runner's contents and build are left to the builder — Major
- Where: D2-A; step 8
- Finding: `src/fixture.ts` moves into the published package, but today it imports `@electric-sql/pglite`, `@tanstack/db` and both adapters (`fixture.ts:7-12`). D2-A lists only adapter-http and core as dependencies.
  - Which parts move (`ROWS`/`COLUMNS`) and which stay (`createPGLite`/`createTanStack`) is not said.
  - Also unspecified: the build (tsc to `dist`?), the `bin` entry, `files` (`fixture.sql`, `expected.json`), how `scripts/generate.ts` runs (no `tsx` or `bin` in any `package.json`), and the script name.
  - `expected.json`'s shape is undefined, and unsorted cases are compared as sets only inside `run.ts`.
- Fix: Give the split of `fixture.ts`, the `package.json` fields, the generate command and the `expected.json` format.

### Test aliases for the new core subpaths are not listed — Major
- Where: Steps 2, 3 ("tanstack-db's tests pass unchanged"), 7
- Finding: The vitest configs for tanstack-db, pglite and conformance alias each core subpath explicitly (`types`, `schema`, `adapter`, `builder`), then the bare name to `index.ts` (`conformance/vitest.config.ts:11-15`).
  - `…/storage` and `…/errors` have no alias, so they fall to the bare-name prefix and will not resolve to source.
  - None of these config files is in a step's file list.
- Fix: Add the three `vitest.config.ts` files to steps 2 and 3, and the new packages' aliases to their file lists.

### D1 omits how `StorageProvider` differs from views #6 — Major
- Where: D1
- Finding: Views #6 asks for `ViewStorage` with group methods, no `loadView`, and column state only "if the views kit owns them" (`gh issue view 6 -R shotleybuilder/svelte-gridlite-views`).
  - `StorageProvider` has `loadView` and no group methods (`storage.ts:12-27`).
  - Option A freezes it as 1.0 core API and asks views to implement it, without costing the mismatch or settling who owns column state, which #6 leaves open.
- Fix: Add the mismatch to A's cost and say who owns column state.

### Smaller gaps — Nit
- Where: Error-code table; D4; step 12; Review triage
- Finding:
  - Builder throw is at 694, not 695.
  - `GroupDetailDescriptor` is at `adapter.ts:121-128`, not 124-131.
  - The ETag hash function for the reference handler is unnamed.
  - Step 12 gives no publish order (core first).
  - The triage cites an r1 report without its path.
- Fix: Correct the line numbers; name the hash and the order; link the r1 report.
