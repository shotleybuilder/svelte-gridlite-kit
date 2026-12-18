# Plan: Infinite scroll (#64), on the `infinite-scroll` branch (revised after a Fable 5.2 review)

## Context

With `features.pagination: false`, GridLite fetches at most `config.maxRows` (default 1000) and says "Showing the first 1000 of N rows" (R6, #60). #64 asks for the full solution: the scrollbar sized for every matching row, with only the rows near the viewport fetched and rendered. The target is that 100k rows scroll smoothly and the database is never asked for an unbounded result.

The work happens on a branch while 1.0 waits for SIF's panel report. After the 1.0 cut it merges into main and ships as **core 1.1**, opt-in, with no `QueryAdapter` contract change, plus a tanstack-db patch release (see step 2).

## How the review changed the plan

The review checked the draft against the code. The changes it led to:
- **No tiebreak in the sort.** Sorting on non-unique columns has no defined order, so separate `LIMIT/OFFSET` blocks would duplicate and drop rows (`builder.ts:493`).
- **TanStack would materialise and sort the full set once per block.** Each block builds its own live collection over the whole source (`tanstack-db/src/live.ts:128`).
- **Every scroll frame would queue PGLite view and trigger setups** that can't be cancelled.
- **Pinning a block didn't keep focus,** because its `<tr>` was still unmounted.
- **The `'left-view'` count was wrong under OR logic,** and it inherited `countRows()`'s swallow-errors-to-0 behaviour.
- **`'scroll'` is truthy, which breaks six `!== false` checks.**
- **A fixed `height` on a `td` is only a minimum.**
- **Auto table layout makes column widths jump.**
- **A rebuild would blank the body (a #44 regression),** and **`GridState.pageSize` would leak the block size** into saved views.
- **The jsdom tests can't do layout.**

## Design

**Mode.**
- `features.pagination?: boolean | 'scroll'`.
- One `$derived` mode, `'paged' | 'capped' | 'scroll'`, replaces the six checks at `GridLite.svelte:412, 454, 528, 588, 1758, 2406`. `lastPagination` compares the mode.
- `'scroll'` needs `config.rowKey`. Without one, it falls back to capped and logs a dev warning.
- When grouped, `'scroll'` behaves as **paged**, because group-detail queries have no limit, so capping buys nothing.
- `maxRows` is ignored in scroll mode.

**Deterministic order.** In scroll mode, the descriptor's `sorting` gets `{ column: rowKey, direction: 'asc' }` appended when it isn't already there. Blocks then tile the result exactly, ids are stable, and positional `#i` ids never occur.

**Blocks.**
- Block *k* = `createLiveQuery({ …, page: k, pageSize: BLOCK })` with `BLOCK = 100`.
- At most `LIVE_BLOCKS = 3` live blocks, plus pinned blocks, which are exempt from the limit.
- Scrolling renders placeholders at once. Blocks are created only after scrolling settles (about 100ms with no change to the wanted set), and a block that's no longer wanted when its turn comes is skipped.
- Evicted handles are detached, then destroyed. This keeps the existing `queryGen` stale-check pattern.

**Rendering.**
- The body is segments: a spacer, pinned rows (the focused row and the open detail row, when they're outside the window), a spacer, the loaded window (whole blocks; placeholders for blocks not yet loaded), and a spacer.
- Heights come from a pure module, `core/src/lib/utils/window.ts`.
- In scroll mode, `table-layout: fixed`, with widths from `getColumnWidth` (`GridLite.svelte:2174`).
- Cell content goes in a fixed-height `overflow: hidden` wrapper, so taller `cell` snippets clip instead of stretching the row.
- `aria-rowcount = total + 1`, and `aria-rowindex` starting at 2 (the header row is 1). This is valid on a native table.
- The "No data" state uses the total.

**Row height.**
- It's measured across several rendered rows (`(last.bottom - first.top) / n`, which handles fractional heights from `border-collapse`).
- A ResizeObserver re-measures it, covering fonts, `classNames.td`, `rowHeight` and `columnSpacing`.
- Re-measuring preserves the first visible row index, not `scrollTop`.
- There's a fallback height before the first measurement.

**Scroll container.**
- `.gridlite-table-wrap` in scroll mode gets `overflow: auto`, `max-height: var(--gl-scroll-height, 70vh)` and `overflow-anchor: none`.
- The stuck header's border is a `box-shadow`, because `border-collapse` drops it.
- The aggrid selector at `gridlite.css:308` needs checking for specificity.
- The spacer height is clamped below the browser limit (about 17.9M px in Firefox, roughly 480k rows at 37px). The docs state that limit.

**Rebuild without blanking (#44).**
- On a filter, sort or search change, the old blocks stay rendered until the new count and block 0 arrive. Then they swap and the scroll returns to the top.
- A live emission after the first triggers a debounced re-count, as `refreshTotals` does now, without its capped-mode early return. If the total shrinks past the scroll position, the position is clamped.

**Row detail.**
- **The open row has a live handle of its own:** `createLiveQuery({ filters: [{ id, logic: filterLogic, children: filters }, rowKey = id], filterLogic: 'and', globalSearch, page: 0, pageSize: 1 })`.
  - It reads the applied filters, not ones still waiting out the debounce.
  - An emission with 0 rows means `'left-view'` (fired once, as now); an error means unknown, and nothing is emitted.
  - Its emissions keep `detailSnapshot` live after the row's block is evicted. No polling.
  - A `rowKey` whose values don't survive `String()` (for example Dates) is documented as unsupported.
- **prev/next:**
  - derived from the loaded rows around the open row, whose block is pinned;
  - when the next row's block isn't loaded, navigation waits: the block loads, then `canChangeDetail` runs, then the row opens;
  - closing, changing a filter or pressing again cancels the wait;
  - when the open row isn't loaded (a deep link), `hasPrev` and `hasNext` are false.

**Keyboard.**
- In scroll mode, navigation is by absolute index, not DOM siblings (`dataRow()` skips placeholders).
- ArrowUp/Down at the window edge scrolls by one row and then focuses.
- PageUp/Down move by one viewport, and Ctrl+Home/End go to the first and last rows.
- The focused row is pinned, so it stays mounted and keeps focus.

**State API.**
- `onStateChange` reports the user's `pageSize` unchanged, with `page: 0`.
- In scroll mode, `setPage` and `applyConfig({ page })` do nothing; `setPageSize` stores the size for paged mode.

## Work order

1. **Performance spike** on 100k rows, measured and recorded in the session doc. It settles `LIVE_BLOCKS`, the settle delay and whether step 2 is required:
   - PGLite: a deep `OFFSET` with a sort, and 3 live handles re-running on a write;
   - TanStack: the cost per block.
2. **tanstack-db:** share one live collection and one sorted array per (filters, logic, search, sorting) key, reference-counted. Block handles only slice. This is adapter-internal and ships as a patch.
3. **Mode refactor,** with no change in behaviour (the existing tests stay green).
4. **`utils/window.ts`,** with pure tests: blocks for a range, segments and heights, eviction with pins, clamping, totals of 0 and 1 and a last partial block.
5. **The scroll branch:** blocks, settling, rendering, measurement and the container.
6. **Row detail and keyboard.**
7. **Demo, e2e, docs and CHANGELOG.**

## Files

- `packages/core/src/lib/GridLite.svelte`
- `utils/window.ts` (new), with tests
- `types.ts`
- `styles/gridlite.css`: `.gridlite-scroll-mode` rules and the `--gl-scroll-height` token
- `src/tests/r9.svelte.test.ts` (new)
- `packages/tanstack-db/src/live.ts` and `adapter.ts`: shared collections
- `packages/conformance/`:
  - a separate large generated fixture, because the existing 17-row one has exact-order cases;
  - window cases: the union of blocks under a non-unique sort plus the tiebreak equals the unpaged result, and a live insert or delete in block k shifts block k+1 identically on both adapters
- `packages/demo/src/routes/examples/infinite-scroll/+page.svelte` (100k rows, live edit)
- `packages/e2e/specs/infinite-scroll.spec.ts`, plus the route in `screens.spec.ts`
- Docs:
  - skills: pagination-search, props-api, styling (scroll mode, `rowKey` required, fixed row height, the row limit, `maxRows` ignored);
  - CLAUDE.md;
  - CHANGELOG "Unreleased (1.1)";
  - roadmap.

## Branch

- `git switch -c infinite-scroll` from main (3bb0288). Commits go on the branch; pushing is the user's call.
- `git merge main` whenever main gets 1.0 fixes.
- After the 1.0 cut: merge, then core 1.1.0 and tanstack-db 1.0.x.

## Verification

- **Unit, in jsdom with no layout.** Layout-free assertions use the FakeAdapter, and geometry goes through an injectable metrics seam or into e2e. They cover:
  - every scroll-mode query has `pageSize === BLOCK` and the rowKey tiebreak;
  - no handles leak after rapid scroll changes (`FakeAdapter.handles`);
  - grouping in scroll mode behaves as paged;
  - `true` ↔ `'scroll'` ↔ `false` switch cleanly;
  - `'left-view'` under OR logic;
  - a `canChangeDetail` veto on a cross-block `next`;
  - `GridState.pageSize` is untouched;
  - a missing `rowKey` falls back to capped with a warning.
- **Conformance:** the new window cases pass on both adapters.
- **e2e (Firefox and Chromium), on the demo:**
  - the scrollbar spans 100k rows;
  - scrolling to the bottom shows the last row;
  - the DOM holds at most about 300 `<tr>`;
  - PageDown and Ctrl+End work;
  - focus survives scrolling its row away;
  - a live edit on screen updates;
  - the open panel survives scrolling and shows `'left-view'` when its row is resolved;
  - columns don't jump;
  - the screens spec passes.
- **Performance, recorded:** time to the first block, a dragged thumb settling (no long tasks over 50ms in a trace), and the cost of a write with the live blocks.
- `pnpm lint`, `pnpm check`, `pnpm test:run` and `pnpm build` pass. e2e is green.

## Later (not in this session)

PGLite's `live.query` already has a native `offset/limit` window with `totalCount` (`pglite/src/live.ts:75, 104`). Behind an optional adapter capability, that could become one handle per grid with no separate count: a 1.2 follow-up, alongside keyset pagination.
