import { describe, it, expect } from "vitest";
import {
  groupKeyOf,
  isWithin,
  keyDepth,
  keyPrefix,
  staleKeys,
} from "./grouping.js";

const eng = groupKeyOf({ dept: "Eng" });
const engA = groupKeyOf({ dept: "Eng", team: "A" });
const engB = groupKeyOf({ dept: "Eng", team: "B" });
const engAx = groupKeyOf({ dept: "Eng", team: "A", site: "x" });
const ops = groupKeyOf({ dept: "Ops" });
const opsA = groupKeyOf({ dept: "Ops", team: "A" });

describe("groupKeyOf", () => {
  it("separates NULL from the string 'null' and from ''", () => {
    const keys = [null, undefined, "null", "", "__null__"].map((v) =>
      groupKeyOf({ c: v }),
    );
    expect(new Set(keys).size).toBe(4); // null and undefined are both NULL
  });

  it("a value containing the separator doesn't fake a level", () => {
    const tricky = groupKeyOf({ dept: "Eng::team=s:A" });
    expect(keyDepth(tricky)).toBe(1);
    expect(isWithin(tricky, eng)).toBe(false);
  });
});

describe("isWithin / keyPrefix", () => {
  it("matches the key itself and descendants only", () => {
    expect(isWithin(engA, eng)).toBe(true);
    expect(isWithin(engAx, eng)).toBe(true);
    expect(isWithin(eng, eng)).toBe(true);
    expect(isWithin(opsA, eng)).toBe(false);
    // "Eng" must not match "Engineering"
    expect(isWithin(groupKeyOf({ dept: "Engineering" }), eng)).toBe(false);
  });

  it("keyPrefix walks up levels", () => {
    expect(keyPrefix(engAx, 1)).toBe(eng);
    expect(keyPrefix(engAx, 2)).toBe(engA);
  });
});

describe("staleKeys (#51)", () => {
  const all = [eng, engA, engB, engAx, ops, opsA];

  it("top-level emit keeps nested keys under surviving groups", () => {
    expect(staleKeys(all, null, new Set([eng, ops]))).toEqual([]);
  });

  it("top-level emit drops a vanished group and everything under it", () => {
    expect(staleKeys(all, null, new Set([eng]))).toEqual([ops, opsA]);
  });

  it("sub-group emit only touches keys under that parent", () => {
    // Eng's sub-summary now has only team B: team A and below are stale; Ops untouched.
    expect(staleKeys(all, eng, new Set([engB]))).toEqual([engA, engAx]);
  });

  it("never reports the emitting parent itself", () => {
    expect(staleKeys(all, eng, new Set())).toEqual([engA, engB, engAx]);
  });
});
