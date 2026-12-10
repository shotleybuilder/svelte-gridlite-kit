import { describe, it, expect } from "vitest";
import { getOperatorsForType, parseInList, formatInList } from "./filters.js";

const ops = (t: Parameters<typeof getOperatorsForType>[0]) =>
  getOperatorsForType(t).map((o) => o.value);

describe("operator lists (#62)", () => {
  it("`in` is offered for text, number and select columns", () => {
    expect(ops("text")).toContain("in");
    expect(ops("number")).toContain("in");
    expect(ops("select")).toContain("in");
    expect(ops("boolean")).not.toContain("in");
  });

  it("boolean columns offer not_equals", () => {
    expect(ops("boolean")).toEqual([
      "equals",
      "not_equals",
      "is_empty",
      "is_not_empty",
    ]);
  });
});

describe("parseInList / formatInList", () => {
  it("splits on commas and trims", () => {
    expect(parseInList(" Eng, Sales ,,Marketing ")).toEqual([
      "Eng",
      "Sales",
      "Marketing",
    ]);
  });

  it("an empty list is '' so the row counts as unfilled", () => {
    expect(parseInList("")).toBe("");
    expect(parseInList(" , ")).toBe("");
  });

  it("formats lists and scalars for the input", () => {
    expect(formatInList(["a", "b"])).toBe("a, b");
    expect(formatInList("a")).toBe("a");
    expect(formatInList(null)).toBe("");
  });
});
