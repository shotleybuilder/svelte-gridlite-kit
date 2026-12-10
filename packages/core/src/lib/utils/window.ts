/**
 * window.ts — the geometry of infinite scroll (#64), as pure functions.
 *
 * Every row has the same measured height, so a row's position is its index
 * times the row height, and the body is a list of segments: spacer rows for
 * rows that aren't rendered, and runs of rendered rows (the window around the
 * viewport, plus single pinned rows such as the focused or open one).
 */

/** Rows per block: one live query each. */
export const BLOCK_SIZE = 100;

/** Rows rendered above and below the viewport. */
export const OVERSCAN = 20;

/**
 * Tallest scroll height used. Browsers cap element heights (about 17.9M px in
 * Firefox); rows past this are unreachable and the grid says so.
 */
export const MAX_SCROLL_PX = 15_000_000;

/** Height used until a row has been measured. */
export const FALLBACK_ROW_PX = 37;

/** How many rows fit in the scroll height. */
export function reachableRows(total: number, rowPx: number): number {
  if (total <= 0 || rowPx <= 0) return 0;
  return Math.min(total, Math.floor(MAX_SCROLL_PX / rowPx));
}

/**
 * The rows `[start, end)` intersecting the viewport. `offset` is the scroll
 * position measured from the first row (scrollTop minus the header).
 */
export function visibleRange(
  offset: number,
  viewportPx: number,
  rowPx: number,
  total: number,
): [number, number] {
  if (total <= 0 || rowPx <= 0) return [0, 0];
  const start = Math.min(Math.max(0, Math.floor(offset / rowPx)), total - 1);
  const end = Math.min(
    total,
    Math.max(start + 1, Math.ceil((offset + Math.max(0, viewportPx)) / rowPx)),
  );
  return [start, end];
}

/** The range with `overscan` rows either side, clipped to the result. */
export function windowRange(
  [start, end]: [number, number],
  total: number,
  overscan = OVERSCAN,
): [number, number] {
  if (total <= 0) return [0, 0];
  return [Math.max(0, start - overscan), Math.min(total, end + overscan)];
}

/** The blocks that hold the rows `[start, end)`. */
export function blocksFor(
  start: number,
  end: number,
  blockSize = BLOCK_SIZE,
): number[] {
  if (end <= start) return [];
  const out: number[] = [];
  const last = Math.floor((end - 1) / blockSize);
  for (let k = Math.floor(start / blockSize); k <= last; k++) out.push(k);
  return out;
}

export type Segment =
  | { kind: "spacer"; height: number }
  | { kind: "rows"; start: number; end: number };

/**
 * Lay out the body: the given row ranges (merged when they touch or overlap,
 * clipped to `[0, total)`), with spacers sized for the rows between them.
 * Zero-height spacers are left out.
 */
export function layout(
  ranges: [number, number][],
  total: number,
  rowPx: number,
): Segment[] {
  const clipped = ranges
    .map(([a, b]) => [Math.max(0, a), Math.min(total, b)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const merged: [number, number][] = [];
  for (const r of clipped) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  const out: Segment[] = [];
  let at = 0;
  for (const [a, b] of merged) {
    if (a > at) out.push({ kind: "spacer", height: (a - at) * rowPx });
    out.push({ kind: "rows", start: a, end: b });
    at = b;
  }
  if (total > at) out.push({ kind: "spacer", height: (total - at) * rowPx });
  return out;
}

/** The scroll offset that brings row `index` fully into view (or keeps it). */
export function scrollToShow(
  index: number,
  offset: number,
  viewportPx: number,
  rowPx: number,
): number {
  const top = index * rowPx;
  const bottom = top + rowPx;
  if (top < offset) return top;
  if (bottom > offset + viewportPx) return Math.max(0, bottom - viewportPx);
  return offset;
}
