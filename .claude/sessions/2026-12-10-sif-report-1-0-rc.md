---
session: "SIF Report Fixes (1.0.0-rc)"
status: active
opened: 2026-12-10
---

# Session: SIF Report Fixes (1.0.0-rc) (ACTIVE)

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
