/**
 * R5: column state persistence and prop changes after mount (#52).
 */
import { describe, it, expect } from "vitest";
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import GridLite from "../lib/GridLite.svelte";
import { FakeAdapter, type Row } from "./fake-adapter.js";
import type { GridConfig, GridFeatures } from "../lib/types.js";

const ROWS: Row[] = [
  { id: 1, name: "alice", city: "x" },
  { id: 2, name: "bob", city: "y" },
  { id: 3, name: "carol", city: null },
];

async function settle(rounds = 10) {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
    await tick();
  }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mount(
  adapter: FakeAdapter,
  features: GridFeatures = {},
  config: Partial<GridConfig> = {},
) {
  return render(GridLite, {
    adapter,
    config: { id: "r5", ...config } as GridConfig,
    features,
  });
}

const headers = (c: HTMLElement) =>
  [...c.querySelectorAll<HTMLElement>(".gridlite-th")].map((th) =>
    th.textContent?.trim(),
  );

describe("#52 column state is saved on every column change", () => {
  it("visibility, order and width round-trip through a remount", async () => {
    const adapter = new FakeAdapter({ rows: ROWS });
    const first = mount(adapter, { columnResizing: true });
    await settle();
    expect(headers(first.container)).toEqual(["id", "name", "city"]);

    first.component.applyConfig({
      columnVisibility: { id: false },
      columnOrder: ["city", "name", "id"],
      columnSizing: { name: 250 },
    });
    await settle();
    expect(adapter.savedColumnStateCalls).toHaveLength(0); // debounced
    await wait(350);
    expect(adapter.savedColumnStateCalls).toHaveLength(1);
    first.unmount();

    const second = mount(adapter, { columnResizing: true });
    await settle();
    expect(headers(second.container)).toEqual(["city", "name"]);
    const nameTh = [
      ...second.container.querySelectorAll<HTMLElement>(".gridlite-th"),
    ][1];
    expect(nameTh.getAttribute("style")).toContain("width: 250px");
  });

  it("the column picker's Hide All is saved, and a burst of changes is one write", async () => {
    const adapter = new FakeAdapter({ rows: ROWS });
    const { container, component } = mount(adapter, { columnVisibility: true });
    await settle();
    await fireEvent.click(
      container.querySelector<HTMLButtonElement>('button[title="Columns"]')!,
    );
    await settle();
    const hideAll = [
      ...container.querySelectorAll<HTMLButtonElement>(
        ".gridlite-column-picker-actions button",
      ),
    ].find((b) => b.textContent === "Hide All")!;
    await fireEvent.click(hideAll);
    component.applyConfig({ columnVisibility: { id: true } });
    await wait(350);
    expect(adapter.savedColumnStateCalls).toHaveLength(1);
    expect(adapter.savedColumnState.map((c) => [c.name, c.visible])).toEqual([
      ["id", true],
      ["name", true], // applyConfig replaced the whole visibility map
      ["city", true],
    ]);
  });

  it("a change made just before unmount is still saved", async () => {
    const adapter = new FakeAdapter({ rows: ROWS });
    const { component, unmount } = mount(adapter);
    await settle();
    component.applyConfig({ columnVisibility: { city: false } });
    unmount();
    await settle();
    expect(adapter.savedColumnStateCalls).toHaveLength(1);
    expect(
      adapter.savedColumnState.find((c) => c.name === "city")?.visible,
    ).toBe(false);
  });

  it("nothing is saved without config.id", async () => {
    const adapter = new FakeAdapter({ rows: ROWS });
    const { component } = render(GridLite, {
      adapter,
      config: {} as GridConfig,
      features: {},
    });
    await settle();
    component.applyConfig({ columnVisibility: { city: false } });
    await wait(350);
    expect(adapter.savedColumnStateCalls).toHaveLength(0);
  });
});

describe("#52 props after mount", () => {
  it("swapping the adapter re-initialises against the new one", async () => {
    const a = new FakeAdapter({ rows: ROWS });
    const b = new FakeAdapter({
      rows: [
        { code: "Z1", qty: 5 },
        { code: "Z2", qty: 7 },
      ],
    });
    const { container, rerender } = mount(a);
    await settle();
    expect(headers(container)).toEqual(["id", "name", "city"]);

    await rerender({ adapter: b });
    await settle(20);
    expect(headers(container)).toEqual(["code", "qty"]);
    expect([...container.querySelectorAll("tbody tr")]).toHaveLength(2);
    expect(a.live("flat")).toHaveLength(0); // old queries destroyed
  });

  it("a pending save goes to the adapter it was made on", async () => {
    const a = new FakeAdapter({ rows: ROWS });
    const b = new FakeAdapter({ rows: ROWS });
    const { component, rerender } = mount(a);
    await settle();
    component.applyConfig({ columnVisibility: { city: false } });
    await rerender({ adapter: b });
    await settle(20);
    expect(a.savedColumnStateCalls).toHaveLength(1);
    expect(b.savedColumnStateCalls).toHaveLength(0);
  });

  it("toggling features.pagination rebuilds the query", async () => {
    const adapter = new FakeAdapter({ rows: ROWS });
    const { rerender } = render(GridLite, {
      adapter,
      config: { id: "r5", pagination: { pageSize: 2 } } as GridConfig,
      features: {},
    });
    await settle();
    expect(adapter.last("flat")!.descriptor).toMatchObject({ pageSize: 2 });

    await rerender({ features: { pagination: false } });
    await settle();
    // Unpaginated: capped at maxRows (default 1000) + 1 to detect more (#60)
    expect(adapter.last("flat")!.descriptor).toMatchObject({
      page: 0,
      pageSize: 1001,
    });
  });
});
