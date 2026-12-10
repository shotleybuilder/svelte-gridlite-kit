/**
 * 0.14: what the first full browser run found. Readable dates and JSON without a
 * formatter, group headers keep row semantics, and controls have accessible names.
 */
import { describe, it, expect } from "vitest";
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import GridLite from "../lib/GridLite.svelte";
import { displayValue } from "../lib/utils/formatters.js";
import { FakeAdapter, type Row } from "./fake-adapter.js";
import type { GridConfig, GridFeatures } from "../lib/types.js";

async function settle(rounds = 10) {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
    await tick();
  }
}

const ROWS: Row[] = [
  {
    id: 1,
    dept: "A",
    hired: new Date("2019-11-01T00:00:00Z"),
    tags: { lead: true },
  },
  { id: 2, dept: "B", hired: null, tags: ["x", "y"] },
  { id: 3, dept: "A", hired: new Date("2020-01-02T00:00:00Z"), tags: null },
];

async function setup(
  config: Omit<GridConfig, "id"> = {},
  features: GridFeatures = {},
) {
  const adapter = new FakeAdapter({ rows: ROWS });
  const result = render(GridLite, {
    adapter,
    config: { id: "r8", ...config } as GridConfig,
    features,
  });
  await settle();
  return result;
}

describe("displayValue", () => {
  it("shows a SQL date as YYYY-MM-DD", () => {
    expect(displayValue(new Date("2019-11-01T00:00:00Z"))).toBe("2019-11-01");
  });

  it("shows a timestamp with its local time, seconds only when set", () => {
    const t = new Date(2021, 4, 6, 14, 30);
    expect(displayValue(t)).toBe("2021-05-06 14:30");
    expect(displayValue(new Date(2021, 4, 6, 14, 30, 9))).toBe(
      "2021-05-06 14:30:09",
    );
  });

  it("shows JSON compactly, and null, undefined and invalid dates as empty", () => {
    expect(displayValue({ a: 1, b: [2] })).toBe('{"a":1,"b":[2]}');
    expect(displayValue(["x"])).toBe('["x"]');
    expect(displayValue(null)).toBe("");
    expect(displayValue(undefined)).toBe("");
    expect(displayValue(new Date("nope"))).toBe("");
    expect(displayValue(0)).toBe("0");
    expect(displayValue(false)).toBe("false");
  });
});

describe("cells without a formatter", () => {
  it("render dates and JSON readably", async () => {
    const { container } = await setup();
    const cells = [
      ...container.querySelectorAll("tbody tr"),
    ][0].querySelectorAll("td");
    const text = [...cells].map((c) => c.textContent?.trim());
    expect(text).toContain("2019-11-01");
    expect(text).toContain('{"lead":true}');
    expect(container.textContent).not.toContain("[object Object]");
    expect(container.textContent).not.toContain("GMT");
  });
});

describe("group headers", () => {
  it("stay table rows, with a toggle button that reports aria-expanded", async () => {
    const { container } = await setup({
      defaultGrouping: [{ column: "dept" }],
    });
    const row = container.querySelector<HTMLElement>("tr.gridlite-group-row")!;
    expect(row.getAttribute("role")).toBeNull();
    expect(row.hasAttribute("tabindex")).toBe(false);

    const toggle = row.querySelector<HTMLButtonElement>(
      "button.gridlite-group-toggle",
    )!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await fireEvent.click(toggle);
    await settle();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelectorAll("tr.gridlite-group-child")).toHaveLength(
      2,
    );

    // One click on the button toggles once (it doesn't bubble to the row's handler)
    await fireEvent.click(toggle);
    await settle();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelectorAll("tr.gridlite-group-child")).toHaveLength(
      0,
    );
  });
});

describe("accessible names", () => {
  it("the page-size select is labelled", async () => {
    const { container } = await setup();
    expect(
      container
        .querySelector(".gridlite-page-size-select")
        ?.getAttribute("aria-label"),
    ).toBe("Rows per page");
  });

  it("the filter toggle reports aria-expanded", async () => {
    const { container } = await setup({}, { filtering: true });
    const btn =
      container.querySelector<HTMLButtonElement>(".filter-toggle-btn")!;
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    await fireEvent.click(btn);
    await settle();
    expect(btn.getAttribute("aria-expanded")).toBe("true");
  });
});
