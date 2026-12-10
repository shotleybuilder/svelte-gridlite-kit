import { describe, it, expect } from "vitest";
import {
  blocksFor,
  layout,
  reachableRows,
  scrollToShow,
  visibleRange,
  windowRange,
  MAX_SCROLL_PX,
} from "./window.js";

describe("visibleRange", () => {
  it("covers the rows the viewport intersects", () => {
    expect(visibleRange(0, 100, 20, 1000)).toEqual([0, 5]);
    expect(visibleRange(30, 100, 20, 1000)).toEqual([1, 7]);
  });
  it("clamps to the result, including past the end and when empty", () => {
    expect(visibleRange(10_000, 100, 20, 10)).toEqual([9, 10]);
    expect(visibleRange(-50, 100, 20, 10)).toEqual([0, 3]); // 50px of rows in view
    expect(visibleRange(0, 100, 20, 0)).toEqual([0, 0]);
    expect(visibleRange(0, 0, 20, 1)).toEqual([0, 1]);
  });
});

describe("windowRange", () => {
  it("adds overscan, clipped", () => {
    expect(windowRange([50, 60], 1000, 20)).toEqual([30, 80]);
    expect(windowRange([5, 10], 12, 20)).toEqual([0, 12]);
    expect(windowRange([0, 0], 0, 20)).toEqual([0, 0]);
  });
});

describe("blocksFor", () => {
  it("lists the blocks holding a range", () => {
    expect(blocksFor(0, 1, 100)).toEqual([0]);
    expect(blocksFor(0, 100, 100)).toEqual([0]);
    expect(blocksFor(90, 130, 100)).toEqual([0, 1]);
    expect(blocksFor(99_950, 100_000, 100)).toEqual([999]);
    expect(blocksFor(5, 5, 100)).toEqual([]);
  });
});

describe("layout", () => {
  it("spaces the window and sizes the spacers for every row", () => {
    const segs = layout([[30, 80]], 1000, 10);
    expect(segs).toEqual([
      { kind: "spacer", height: 300 },
      { kind: "rows", start: 30, end: 80 },
      { kind: "spacer", height: 9200 },
    ]);
  });
  it("adds a pinned row as its own run, and merges touching ranges", () => {
    expect(
      layout(
        [
          [30, 80],
          [5, 6],
        ],
        100,
        10,
      ),
    ).toEqual([
      { kind: "spacer", height: 50 },
      { kind: "rows", start: 5, end: 6 },
      { kind: "spacer", height: 240 },
      { kind: "rows", start: 30, end: 80 },
      { kind: "spacer", height: 200 },
    ]);
    expect(
      layout(
        [
          [30, 80],
          [80, 81],
          [50, 51],
        ],
        81,
        10,
      ),
    ).toEqual([
      { kind: "spacer", height: 300 },
      { kind: "rows", start: 30, end: 81 },
    ]);
  });
  it("drops ranges outside the result and handles an empty one", () => {
    expect(layout([[0, 10]], 0, 10)).toEqual([]);
    expect(layout([[200, 210]], 100, 10)).toEqual([
      { kind: "spacer", height: 1000 },
    ]);
  });
});

describe("reachableRows", () => {
  it("caps the rows at the scroll height browsers allow", () => {
    expect(reachableRows(1000, 37)).toBe(1000);
    expect(reachableRows(10_000_000, 37)).toBe(Math.floor(MAX_SCROLL_PX / 37));
    expect(reachableRows(0, 37)).toBe(0);
  });
});

describe("scrollToShow", () => {
  it("scrolls only as far as needed", () => {
    expect(scrollToShow(10, 0, 100, 20)).toBe(120); // below: bottom aligns
    expect(scrollToShow(1, 100, 100, 20)).toBe(20); // above: top aligns
    expect(scrollToShow(6, 100, 100, 20)).toBe(100); // already in view
  });
});
