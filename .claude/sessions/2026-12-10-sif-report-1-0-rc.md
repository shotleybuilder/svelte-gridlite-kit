---
session: "SIF Report Fixes (1.0.0-rc)"
status: closed
opened: 2026-12-10
closed: 2026-12-18
outcome: success

summary: >
  Fixed the two behaviour gaps from SIF's adoption report before 1.0 froze them ('set' from the
  detailRowId binding; onRowClick after canChangeDetail), the record-panel demo's deep link and a doc
  line, and published core 1.0.0-rc.0 with pglite 0.10.1 and tanstack-db 0.11.4 on `next`. main was
  merged into infinite-scroll.

decisions:
  - what: "Binding writes to detailRowId report onDetailChange with reason 'set', unguarded"
    why: "Apps had to watch detailRowId in an effect as well as handle the event; one handler should see every change"
    result: "reportedId tracks the last id reported, so each change is reported once"
  - what: "onRowClick runs after canChangeDetail allows the change, never on a refusal"
    why: "SIF loaded detail in onRowClick and got the wrong row when the guard refused"
    result: "requestDetail(nextId, allowed) runs the callback after the change"
  - what: "Publish the release candidate on `next`, with adapter peers ^1.0.0-rc.0"
    why: "A caret range on 0.14 doesn't match a 1.0 prerelease, and latest should stay on 0.14.0 until 1.0.0"
    result: "check-peers.mjs accepts a prerelease caret range; the peer also covers every 1.x"
  - what: "Additions from the report went to 1.x issues, not into the rc"
    why: "1.0 freezes the API; only gaps in existing behaviour were fixed"
    result: "#66, #67, #68"

metrics:
  tests: { core: 397, pglite: 91, tanstack_db: 60, conformance: 103 }
  e2e: { firefox: "58/58", record_panel_chromium: "7/7" }
  branch_after_merge: { core: 427, tanstack_db: 64, pglite: 91, conformance: 108, e2e_firefox: "70/70" }

lessons:
  - title: "A thrown error in a demo can mask the bug it should show"
    detail: "The record-panel demo's URL-sync effect threw 'Cannot call replaceState(...) before router is initialized', which happened to stop it deleting ?ticket=, so the deep-link bug SIF hit never showed in the demo. The e2e test now asserts the page threw nothing as well as the URL."
    tag: testing
  - title: "A mode that returns early skips effects added later"
    detail: "Merging 'set' into infinite-scroll: the detail effect returned early in scroll mode, so binding writes weren't reported there. The binding check had to move before the scroll branch."
    tag: component

artifacts:
  - packages/core/src/lib/GridLite.svelte
  - packages/core/src/tests/r7.svelte.test.ts
  - packages/demo/src/routes/examples/record-panel/+page.svelte
  - scripts/release/check-peers.mjs
  - CHANGELOG.md

depends_on:
  - 2026-12-10-api-review-browser-tests.md
  - 2026-12-10-issue-65-v1.md

enables:
  - 1.0.0 once the remaining criteria in the roadmap are met
  - Issues #66, #67, #68 (1.x)
---

# Session: SIF Report Fixes (1.0.0-rc) (CLOSED)

## Problem

SIF upgraded from core 0.10 to 0.14 and adopted the record panel on two grids. Its gap report found two behaviour gaps that 1.0 would otherwise freeze, a broken demo deep link and a missing doc line. These go into a 1.0.0-rc on main. The additions it asked for go to 1.x issues.

## Todo

- ✅ Raise 1.x issues: a panel title snippet or per-row label, shadow colour tokens, built-in row selection
- ✅ Setting `detailRowId` through the binding emits `onDetailChange` with reason `'set'`
- ✅ `onRowClick` fires only after `canChangeDetail` allows the change
- ✅ Record-panel demo keeps its `?ticket=` deep link
- ✅ Docs: the panel is an `<aside>` (`getByRole('complementary')`); `'set'` in the skills and README
- ✅ Component tests, lint, check, test:run, build, e2e
- ✅ CHANGELOG and versions for 1.0.0-rc.0
- ✅ Merge main into `infinite-scroll`

## Dependencies

- ✅ core 0.14.0 / pglite 0.10.0 published (`2026-12-10-api-review-browser-tests.md`)
- ✅ SIF's gap report (received 2026-12-10)

## Issues raised for 1.x

- #66 Record panel: a title from the open row (`detailTitle` snippet or per-row label)
- #67 Theme tokens for shadows and the modal backdrop
- #68 Built-in row selection (SIF's checkbox findings: Space toggles, arrows keep navigating)

## Fixes

- **`'set'`:** `GridLite` keeps `reportedId`, the last id given to `onDetailChange`. `requestDetail` sets it before writing `detailRowId`; the detail effect reports `'set'` when the id changed to anything else. So a user change is reported once, and a binding write (deep link, app close) once. `'set'` isn't guarded by `canChangeDetail`.
- **`onRowClick`:** `requestDetail(nextId, allowed)` runs `allowed` after the change is made, or at once when the row is already open; never on a refusal. Without row detail, `onRowClick` is called directly as before.
- **Demo:** `detailRowId` starts from `?ticket=`. In this demo the bug was masked: the URL-sync effect threw "Cannot call replaceState(...) before router is initialized", which happened to stop it deleting the parameter. SIF's app has no such throw, so the link was dropped. The e2e deep-link test now asserts the URL keeps `ticket=3` and that the page threw nothing; it fails on the old demo.

## Tests

- 4 new component tests in `r7.svelte.test.ts` (`'set'` from the binding and unguarded; a deep link at mount reported once and not doubled by later user changes; `onRowClick` after the guard and skipped on a refusal; the panel as a complementary landmark).
- core 397, pglite 91, tanstack-db 60, conformance 103; check, lint (src), build green; e2e 58/58 Firefox, record-panel 7/7 Chromium.

## Release

core 1.0.0-rc.0, with pglite 0.10.1 and tanstack-db 0.11.4 moving their peer to `^1.0.0-rc.0` (a caret range on 0.14 doesn't match a 1.0 prerelease, and `scripts/release/check-peers.mjs` only accepts a single caret range; it now accepts a prerelease one). Publish all three with `--tag next`, so `latest` stays on 0.14.0 until 1.0.0. The peer also covers 1.x, so 1.0.0 needs no adapter release.

## Merge into `infinite-scroll`

- Conflicts: the CHANGELOG (both entries kept, Unreleased 1.1 on top), CLAUDE.md test counts, and three hunks in `GridLite.svelte` (the scroll branch kept, plus `reportedId`).
- **Scroll mode needed `'set'` too:** the detail effect returns early in scroll mode, so the binding check now runs before that branch, taking the row from the loaded blocks. r9's cross-block guard test expected no event from the binding; it now expects the `'set'` with row 100.
- Branch: core 427, tanstack-db 64, pglite 91, conformance 108; check, lint, build green; e2e 70/70 Firefox.
