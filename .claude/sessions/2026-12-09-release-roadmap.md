---
session: "Release Roadmap (meta)"
status: active
opened: 2026-12-09
---

# Session: Release Roadmap (meta) (ACTIVE)

## Problem

The 2026-12-09 code review produced 17 new issues (#45–#61) plus root causes for 6 existing ones, grouped into 7 pending sessions. Those sessions aren't yet sequenced against package versions or the CHANGELOG. This meta session owns the roadmap: which issues ship in which release, in what order, under which version bump. It stays ACTIVE while the releases below are in flight, and closes when the last one is published.

## Todo

- ✅ Decide NULL semantics for negative operators: include NULLs, in R5 (#62)
- ✅ Decide R4 sequencing: strictly sequential, R1 → R6
- ✅ Create GitHub milestones R1–R6 and assign all 25 open issues
- ✅ R1 core 0.10.1 + pglite 0.8.1: security and hang fixes (published 2026-12-09)
- ✅ R2 core 0.10.2: grid query lifecycle (published 2026-12-09)
- ✅ R3 core 0.10.3: Svelte 5 regressions and grouped state (published 2026-12-09)
- ✅ R4 tanstack-db 0.10.0: adapter parity (published 2026-12-09)
- ✅ R5 core 0.11.0 + pglite 0.9.0 + tanstack-db 0.11.0: contract and persistence (breaking) (published 2026-12-09)
- ✅ R6 core 0.12.0: theming, accessibility, performance (published 2026-12-10)
- ✅ R7 core 0.13.0: record panel (#65), CI. Published 2026-12-10 (pglite 0.9.2, tanstack-db 0.11.2)
- ✅ Evaluate pnpm 12 (adopted 12.28.0, 2026-12-10) (bump the `packageManager` pin in its own commit, between releases)
- ⬜ Define 1.0 criteria and schedule; cut 1.0.0 (in `2026-12-10-issue-65-v1.md`)
- ✅ 1.0.0-rc.0 on `next` (core 1.0.0-rc.0, pglite 0.10.1, tanstack-db 0.11.4; `2026-12-10-sif-report-1-0-rc.md`, closed)
- ⬜ HTTP adapter (#70): built and pushed 2026-12-18, unreleased until svelte-gridlite-views#6; then core 1.0.0-rc.1 (typed error codes), pglite 0.10.2, tanstack-db 0.11.5, adapter-http 0.1.0, http-conformance 0.1.0 on `next` (`2026-12-18-issue-70.md`, suspended)

## Dependencies

- ✅ Code review done; issues #45–#61 filed (2026-12-09)
- ✅ pnpm pinned to 11.29.0; install, check, tests and build green (`7fc29b6`)
- ✅ Demo builds again (`66d464a`)
- ✅ Pending sessions committed (`4b2555c`)

---

## Versioning rules (as practised in CHANGELOG.md)

- **0.x semver:** a minor bump signals a breaking or behaviour-changing release; a patch is a fix or an additive change.
- **Packages are versioned independently.** Core is at 0.10.0, pglite at 0.8.0, tanstack-db at 0.9.0.
- **A core minor forces adapter releases.** Adapters declare the core peer as `^0.10.0`, so a core 0.11.0 needs adapter releases with `^0.11.0`, and `check-peers.mjs` enforces this.
- **A "behaviour change"** includes changed query results that a consumer could depend on, even when the old results were wrong in an arguable way (for example NULL handling).

## Roadmap

| Release | Packages | Issues | Session(s) | Bump |
|---|---|---|---|---|
| **R1** Security & hangs | core 0.10.1, pglite 0.8.1 | #45, #46, #47, #36 | `issue-36`, `issues-45-46-47` | patch |
| **R2** Grid lifecycle | core 0.10.2 | #40, #44, #49, #61 (camelCase aliases) | `issues-44-49` | patch |
| **R3** Svelte 5 regressions | core 0.10.3 | #50, #42, #51 | `issues-42-50-51` | patch |
| **R4** TanStack parity | tanstack-db 0.10.0 | #56, #53, #54, #55 | `issues-53-54-55-56` | minor |
| **R5** Contract & persistence | core 0.11.0, pglite 0.9.0, tanstack-db 0.11.0 | #48, #58, #52, #57, #62, #63 | `issues-48-58`, `issues-52-57` | minor |
| **R6** Theming, a11y, perf | core 0.12.0 | #43, #59, #60, #1 | `2026-12-09-issues-60-1-43-59.md` | minor |
| **R7** Record panel | core 0.13.0 (+ adapter peer patches) | #65; CI | `2026-12-10-issue-65-v1.md` | minor |
| **1.0** Stable | core, pglite, tanstack-db 1.0.0 | 1.0 criteria; pnpm 12 | `2026-12-10-issue-65-v1.md` | major |
| **rc.1** HTTP adapter | core 1.0.0-rc.1, pglite 0.10.2, tanstack-db 0.11.5, adapter-http 0.1.0, http-conformance 0.1.0 | #70 (waits for svelte-gridlite-views#6) | `2026-12-18-issue-70.md` | prerelease; new packages |

### R1: Security & hangs (patch)

The most important items: an injection path (#45), wrong results (#46) and a tab hang (#36). All are fixes that don't change the API.

- **#45** Parameterise LIMIT/OFFSET.
- **#46** Parenthesise OR filters; add a `groupValues` option to the summary builders. This is additive, but the GridLite call site changes.
- **#47, non-semantic parts only** (same file and session, so batch them):
  - LIKE escaping;
  - identifier quoting with the allowlist, plus `schema.table`;
  - raw-source wrapping;
  - ORDER BY tiebreaks;
  - HAVING value validation;
  - aggregate alias de-duplication.

  The NULL semantics change and removing `grouping` from `QueryOptions` were split out to #62 (R5).
- **#36** Live store `destroy()` awaits setup. The fix is already verified. Un-skip the 8 live tests.

Changelog note: LIKE escaping changes the results of searches containing `%` or `_`. Call this out as a bug fix.

### R2: Grid lifecycle (patch)

- **#40** Build the component harness first; every later UI fix lands with a test.
- **#44** First-load-only loader, plus a debounce on filter input.
- **#49** `queryGen` token; error banner; live totals.
- **#61** Add `toolbarStart`, `toolbarEnd` and `rowDetail` props, and keep the hyphenated names as deprecated aliases. This is additive. Fix the skills docs (they still show `slot=` syntax) in the same release, because they're broken today.

### R3: Svelte 5 regressions & grouped state (patch)

Depends on R2: it uses the same harness and touches the same `rebuildGroupedQuery` code.

- **#50** Fixes:
  - RowDetailModal effect;
  - `SvelteMap` suggestions;
  - ColumnMenu listener;
  - small items (NULL-cell "filter by value", group-level cap, pageSize capture).
- **#51** Extract a `grouping.svelte.ts` controller; prefix-aware cleanup.
- **#42** Row detail from grouped rows, via `detailRows`.

### R4: TanStack DB parity (minor)

Runs after R3; releases are strictly sequential (see Decisions).

- **Why minor:** the peer range tightens to `@tanstack/db >=0.6.0 <0.7`, query results change (they become correct), and an index is now required or auto-created.
- **#56** Build the conformance suite first. It's the acceptance test for the rest of this release.
- **#53** Index detection or creation (the quick-start is currently broken).
- **#54** Value coercion; OR with `in`; `isValidLeaf`; search columns; Zod 4.
- **#55** Group sort via `$selected`; HAVING before pagination; `_count`.

**NULL semantics:** the conformance suite encodes the *current* behaviour (NULLs dropped by negative operators, the same on both adapters) and marks those cases for flipping in R5 (#62).

### R5: Contract & persistence (minor ×3, coordinated)

The single breaking-change window. Everything that changes the `QueryAdapter` contract or the stored schema ships together, so consumers migrate once.

- **#48** Query-mode introspection inside the adapter; remove `setColumnsFromResult`.
- **#58** Contract changes:
  - `ColumnDataType` replaces OIDs in `fields`;
  - group handle types without the no-op `update`;
  - the `searchColumns` default is specified;
  - `schema` adapter option;
  - `init()` throws when it finds no columns;
  - peer upper bounds;
  - CLAUDE.md updates.
- **#57** pglite migration 4: views primary key becomes `(grid_id, id)`; `gridId` added to `loadView`/`deleteView`; transactions; TanStack storage key encoding.
- **#52** Persist all column state; react to `adapter` prop changes.
- **#62** (split from #47):
  - negative operators include NULLs (`IS DISTINCT FROM`), on both adapters, with the conformance suite flipped;
  - remove `grouping` from `QueryOptions`;
  - `in` reachable from the UI;
  - boolean `not_equals`.
- **#63** Remove the deprecated hyphenated snippet props (deprecated in R2 via #61).
- **Release order:** core 0.11.0, then pglite 0.9.0, then tanstack-db 0.11.0 (peer `^0.11.0`).
- **Changelog:** write a Migration section covering the contract, migration 4 and the snippet props.

### R6: Theming, a11y, perf (minor)

- **#43** `--gl-*` design tokens and a unified palette. Minor because the visual defaults change when the four accent blues merge.
- **#59** Keyboard paths and ARIA.
- **#60** Column config `Map`, keyed rows, toolbar extraction.
- **#1** aggrid layout; it overlaps with the toolbar extraction in #60.
- Create a pending session when R5 ships.

## Decisions

_(Record each decision here as it's made: what, why, result.)_

- **NULL semantics for negative operators: switch to including NULLs** (2026-12-09)
  - Why: grid users expect "does not equal A" to keep blank rows; SQL's three-valued logic hides them.
  - Result: `IS DISTINCT FROM` / `(col IS NULL OR col NOT ILIKE …)` in core and the matching TanStack semantics, shipped in R5 as a behaviour change (#62). R4's conformance suite encodes the current behaviour and flips in R5.
- **Release order: strictly sequential, R1 → R6** (2026-12-09)
  - Why: the user is the only known consumer of the packages, so there is no external pressure to ship TanStack parity (R4) early.
  - Result: R4 starts after R3 ships.
- **GitHub milestones R1–R6 created** (2026-12-09)
  - Every open issue is assigned. #47 and #61 were split so each milestone has a clean scope: #62 and #63 hold their R5 parts.

## Toward 1.0

Criteria, checked 2026-12-10 (session `2026-12-10-issue-65-v1.md`). 1.0.0 is a stability release with no new features; it is cut when every item is ✅.

| # | Criterion | Status |
|---|---|---|
| 1 | The `QueryAdapter` contract has been unchanged for at least one minor | ✅ unchanged since R5 (0.11); R6 and R7 touch only GridLite |
| 2 | CI runs on GitHub and is green: check, all four test suites, package, build | ✅ first run green (2026-12-10, 122 s), pnpm 12 included |
| 3 | No open `bug` issues | ✅ none open |
| 4 | Theming and keyboard accessibility | ✅ R6 (#43, #59) |
| 5 | The record panel (#65) has shipped in a minor and a real consumer (SIF) has used it | ⬜ 0.13.0 published 2026-12-10 and SIF briefed. SIF has a pending session, "GridLite record panel", to run when Jason schedules it: upgrade from core 0.10 / pglite 0.8 (crossing the R5 migration), replace both panels, fix the `tr[role=button]` e2e selectors, drop `{#key adapter}`. Gaps come back here (user: 1.0 waits for SIF) |
| 6 | The e2e specs pass locally on the fleet's Firefox | ✅ 39/39 in Firefox, and in Chromium (opt-in), after fixing four bugs the first run found |
| 7 | Every published package has a README on npm (install, minimal use, links) | ✅ README and MIT LICENSE (Spongl Ltd) in each package; npm includes both whatever `files` says. On npm from the next publish |
| 8 | The public API is reviewed and the stability promise written: what semver covers (props, `GridConfig`/`GridFeatures`, `QueryAdapter`, exported types, `--gl-*` tokens, documented `.gridlite-*` classes) and what it doesn't (internal markup) | ✅ reviewed 2026-12-10 (`2026-12-10-api-review-browser-tests.md`). The surface is trimmed for 0.14, and the statement is in core's README under Stability. 0.14 published 2026-12-10 |
| 9 | Lint is either green and gated in CI, or dropped | ✅ the repo is formatted, ESLint is configured, and `pnpm lint` is in CI (user: format all, gate in CI); not yet run on GitHub |
| 10 | Docs say stable: the README's Status, CLAUDE.md, the CHANGELOG's 1.0 notes | ⬜ part of the cut |

**Order:**
1. Cut R7 (0.13.0) once #6 passes, so the panel isn't released unseen in a real browser.
2. SIF adopts it (#5).
3. Meanwhile: the READMEs (#7), the API review (#8) and lint (#9).
4. Then cut 1.0.0: core, pglite and tanstack-db at 1.0.0, with peers `^1.0.0`.

## 1.1: infinite scroll (#64)

Built on the `infinite-scroll` branch (session `2026-12-10-issue-64.md`) while 1.0 waits for SIF. It merges after the 1.0 cut and ships as core 1.1.0, opt-in (`features.pagination: 'scroll'`), with no `QueryAdapter` change, plus a tanstack-db patch (shared live collections). A follow-up for 1.2: keyset pagination and PGLite's native live offset/limit window, behind an optional adapter capability.

## 1.x features (from the 1.0 API review)

These options were in the types but did nothing, so 0.14 removed them. Each returns as a minor release when implemented:
- `ColumnConfig.minWidth`/`maxWidth`: clamp mouse and keyboard resizing;
- `GridConfig.presets`: built-in views offered next to the saved ones;
- `GridFeatures.sortingMode` (`'header' | 'control'`): sort from the header only, or from the SortBar only;
- a table footer (`tfoot`), for example column aggregates, with a `classNames.tfoot` key;
- `classNames.filterBar`/`sortBar`/`groupBar`: classes on the toolbar panels.

Public, documented versions of the sub-components (FilterBar and the rest) could also come in 1.x, if someone asks for them.
