# Plan review r1 — #70 HTTP adapter (standard: plan, fresh Claude reviewer)

Reviewer: the sertantai-legal `reviewer` agent's instructions, standard `sertantai-legal/.claude/review-standards/plan.md`, run 2026-12-18 on the draft plan.

### Unbounded queries are left to each server — Blocker
- Where: Wire protocol, "Page size", "Requests"
- Finding: The protocol only rejects `pageSize > maxPageSize`. It does not say what a server does when `pageSize` is absent, which the grid sends in real use.
  - `packages/core/src/lib/GridLite.svelte:500-501` sends `pageSize: undefined` when pagination is off and no row cap is set.
  - `GroupDetailDescriptor` has no page fields at all (`adapter.ts:124-131`).
  - `distinct` has no limit in the protocol, though PGLite hard-codes `LIMIT 200` (`packages/pglite/src/adapter.ts:350-352`).
  - On an 82,850-row table, compliance's Elixir builder must choose between reject, clamp and return everything.
- Fix: State the rule for an omitted `pageSize`, for `groupDetail`, and for the `distinct` limit. Add a step-6 test and a runner case for each.

### Code mapping for throw sites is not given — Blocker
- Where: D3, Step 1
- Finding: Five codes are named, but only three builder sites are mapped (93–102, 334, 723–735). The builder has 20 `throw new Error` sites and the engine 12 `QueryError` sites, so the builder would assign the rest. Unmapped examples:
  - `builder.ts:93/99` "Invalid column name": `unknown_column` or `invalid_descriptor`?
  - `builder.ts:521` "Unknown aggregate filter operator": `unknown_operator` or `invalid_descriptor`?
  - `builder.ts:41`, `61`, `546`, `682`, `834`.
  - `packages/tanstack-db/src/adapter.ts:188,201` throw plain `Error` for an unknown distinct/range column. Step 1 does not list that file, yet claims the `distinct unknown column` case (`cases.ts:511`) "now agrees on `unknown_column`".
  - Postgres runtime errors (`packages/pglite/src/live.ts:165`) carry no code, and no rule covers them once conformance compares `{ok:false, code}`.
- Fix: Add a table of throw site to code for both packages, add `tanstack-db/src/adapter.ts` to step 1, and say which code (or none) a database-raised error gets.

### Peer range contradicts D1=A and D3=A — Major
- Where: Decisions taken; Step 10
- Finding: The peer is fixed at `^1.0.0-rc.0`, but the adapter would import `./storage` and `GridLiteQueryError`, which exist only in rc.1. The tanstack-db re-export has the same problem. `check-peers.mjs` (lines 20–31) passes `^1.0.0-rc.0` against core rc.1, so nothing catches a consumer on rc.0.
- Fix: Set the peer to `^1.0.0-rc.1` for http and tanstack-db when D1=A or D3=A, and say whether pglite needs a release.

### Runner checks less than the protocol — Major
- Where: Step 8; D2
- Finding: The CLI "runs every case through the HTTP adapter". `Case` (`run.ts:17-24`) has no `introspect` kind, and nothing checks ETag/304, `Cache-Control`/`Vary`, 404, `page_size_too_large` or the 400 body on the app's server. Those are tested only against the kit's own handler (step 6). An Elixir server could pass and still break caching or errors.
- Fix: List the protocol checks the runner makes beyond `CASES`, or state that they are out of scope and why.

### D1–D3 options: costs and picks — Major
- Where: Open decisions
- Finding:
  - **D1:** I would pick A. The interface matches the eight `QueryAdapter` methods (`storage.ts:12-27`). "Comment posted on views #6" could not be verified (`gh issue view 6 -R shotleybuilder/svelte-gridlite-views` returned nothing) and conflicts with step 11, which posts it later.
  - **D2:** I would pick A. B's cost is overstated: the fixture is 10 rows (`fixture.ts`, 231 lines). A's costs are not listed: a fourth published package, its dependencies, and whether it joins `check-peers`. No option covers a subpath plus bin with the fixture excluded from the browser entry.
  - **D3:** I would pick A. Its cost is not stated: `./adapter` is types-only today and becomes a runtime module, and codes become 1.0 public API.
- Fix: Add the missing costs and the omitted D2 option, and correct the views #6 wording.

### Publish skill and file lists are incomplete — Major
- Where: Steps 8–10
- Finding: Step 10 releases "via the `publish` skill", which names three packages and has no `--tag next` command (`.claude/skills/publish/SKILL.md`). Step 9 does not update it. Step 8 names no files for `packages/http-conformance`. Step 2 does not name the core `package.json` exports edit or the `tanstack-db/src/index.ts` change.
- Fix: Name those files, and add the publish skill to step 9.

### Order contradicts the context — Nit
- Where: Context vs Steps 1–4
- Finding: The context says the protocol is "posted before the client is built", and compliance is blocked on it. Posting is step 4, after three build steps, though the protocol text is already complete in the plan.
- Fix: Post first, or say why steps 1–3 must come before it.

### Small protocol gaps — Nit
- Where: Wire protocol; Client adapter
- Finding:
  - The offset for a `timestamp without time zone` is undefined.
  - `ColumnDataType` has only `date` (`types.ts:195-201`), so the handler cannot tell DATE from a timestamp using `fields`.
  - The type of `dataVersion` (string or function) is unstated.
  - The fixture table is renamed from `employees` (`fixture.ts:193`) to `gridlite_conformance_employees` without saying whether `createPGLite` changes too.
- Fix: State each.
