---
session: "API Review & Browser Tests"
status: active
opened: 2026-12-10
---

# Session: API Review & Browser Tests (ACTIVE)

## Problem

**1.0 has two gaps that don't depend on SIF.**

- **No stability promise (criterion 8).** The public API has never been reviewed as a whole, and nothing says what semver will cover. Awkward names, leftover exports and leaked internals are cheap to fix before 1.0 and expensive after.
- **The browser suite only smoke-tests most of the grid.** It drives only the record panel. Filtering, sorting, grouping, the column menus, pagination and saved views are only checked in jsdom, and the R7 run showed jsdom misses layout and real-browser behaviour.

1.0 itself waits on SIF's panel report; SIF is busy with other work.

## Todo

- ⬜ Inventory the public surface: every export of core, pglite and tanstack-db; GridLite props; `GridConfig`/`GridFeatures`; `QueryAdapter`; `--gl-*` tokens; `.gridlite-*` classes the docs mention
- ⬜ Review it: names, defaults, leftovers, internals that leak, inconsistencies between the two adapters
- ⬜ Decide each finding with the user: fix before 1.0 (0.14) or keep
- ⬜ Write the stability statement: what semver covers and what it doesn't (README, CHANGELOG)
- ⬜ e2e: filtering (FilterBar, operators, AND/OR, the cell menu, value suggestions)
- ⬜ e2e: sorting and grouping (SortBar, GroupBar, expand/collapse, aggregates)
- ⬜ e2e: columns (menu, hide/show, reorder, resize by mouse and keyboard, rename) and keyboard cell navigation
- ⬜ e2e: pagination, global search, and saved views or column layout persisting across a reload (IndexedDB PGLite)
- ⬜ Fix what the browser run finds; Firefox and Chromium green
- ⬜ Release the fixes and API changes as 0.14 if there are any

## Dependencies

- ✅ R7 published (core 0.13.0, pglite 0.9.2, tanstack-db 0.11.2); see `2026-12-10-issue-65-v1.md`
- ✅ `packages/e2e` on the fleet standard, with the browsers in the shared cache (the SSD is back)
- ⬜ SIF's record-panel report: doesn't block this session, but blocks the 1.0 cut
