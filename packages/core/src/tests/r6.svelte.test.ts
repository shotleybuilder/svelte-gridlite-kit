/**
 * R6: performance (#60), aggrid layout (#1), theming (#43), accessibility (#59).
 */
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/svelte";
import { tick } from "svelte";
import GridLite from "../lib/GridLite.svelte";
import { FakeAdapter, type Row } from "./fake-adapter.js";
import type { GridConfig, GridFeatures } from "../lib/types.js";

async function settle(rounds = 10) {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
    await tick();
  }
}

const many = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `n${i + 1}` }));

function mount(adapter: FakeAdapter, config: Partial<GridConfig> = {}, features: GridFeatures = {}) {
  return render(GridLite, { adapter, config: { id: "r6", ...config } as GridConfig, features });
}

const bodyRows = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>("tbody tr.gridlite-tr")];

describe("#60 unpaginated row cap", () => {
  it("renders at most maxRows and says how many match", async () => {
    const adapter = new FakeAdapter({ rows: many(30) });
    const { container } = mount(adapter, { maxRows: 10 }, { pagination: false });
    await settle(20);
    expect(adapter.last("flat")!.descriptor).toMatchObject({ page: 0, pageSize: 11 });
    expect(bodyRows(container)).toHaveLength(10);
    const notice = container.querySelector(".gridlite-row-cap");
    expect(notice?.getAttribute("role")).toBe("status");
    expect(notice?.textContent?.replace(/\s+/g, " ")).toContain("Showing the first 10 of 30 rows");
  });

  it("no notice when everything fits", async () => {
    const adapter = new FakeAdapter({ rows: many(5) });
    const { container } = mount(adapter, { maxRows: 10 }, { pagination: false });
    await settle(20);
    expect(bodyRows(container)).toHaveLength(5);
    expect(container.querySelector(".gridlite-row-cap")).toBeNull();
  });

  it("maxRows: false removes the cap", async () => {
    const adapter = new FakeAdapter({ rows: many(30) });
    const { container } = mount(adapter, { maxRows: false }, { pagination: false });
    await settle(20);
    expect((adapter.last("flat")!.descriptor as { pageSize?: number }).pageSize).toBeUndefined();
    expect(bodyRows(container)).toHaveLength(30);
  });

  it("paginated grids are unaffected", async () => {
    const adapter = new FakeAdapter({ rows: many(30) });
    mount(adapter, { maxRows: 10, pagination: { pageSize: 25 } });
    await settle(20);
    expect(adapter.last("flat")!.descriptor).toMatchObject({ page: 0, pageSize: 25 });
  });
});

describe("#60 keyed rows", () => {
  it("with rowKey, a row's DOM is reused when rows are inserted before it", async () => {
    const adapter = new FakeAdapter({ rows: [{ id: 2, name: "b" }, { id: 3, name: "c" }], manualLive: true });
    const { container } = mount(adapter, { rowKey: "id" }, { pagination: false });
    await settle();
    adapter.last("flat")!.resolve([{ id: 2, name: "b" }, { id: 3, name: "c" }]);
    await settle();
    const bRow = bodyRows(container)[0];
    expect(bRow.textContent).toContain("b");

    adapter.last("flat")!.resolve([{ id: 1, name: "a" }, { id: 2, name: "b" }, { id: 3, name: "c" }]);
    await settle();
    const rows = bodyRows(container);
    expect(rows.map((r) => r.textContent?.trim().replace(/\s+/g, " "))).toEqual(["1a", "2b", "3c"]);
    expect(rows[1]).toBe(bRow); // same element, moved
  });

  it("duplicate rowKey values don't crash", async () => {
    const adapter = new FakeAdapter({ rows: [{ id: 1, name: "a" }, { id: 1, name: "dup" }] });
    const { container } = mount(adapter, { rowKey: "id" }, { pagination: false });
    await settle(20);
    expect(bodyRows(container)).toHaveLength(2);
  });

  it("column formatters still apply (config map)", async () => {
    const adapter = new FakeAdapter({ rows: [{ id: 1, name: "a" }] });
    const { container } = mount(adapter, {
      columns: [{ name: "name", label: "Name!", format: (v) => `<${v}>` }],
    });
    await settle(20);
    expect(bodyRows(container)[0].textContent).toContain("<a>");
    expect(container.querySelector("thead")?.textContent).toContain("Name!");
  });
});
