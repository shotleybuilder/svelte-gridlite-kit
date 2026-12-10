/**
 * #64 infinite scroll: features.pagination 'scroll'. jsdom has no layout, so
 * these tests cover queries, state and events; geometry is covered by the
 * pure tests (utils/window.test.ts) and the browser e2e (infinite-scroll.spec).
 * With no layout the viewport is 0px high, so the window is the overscan
 * around the row at the scroll position (37px rows until measured).
 */
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import GridLite from "../lib/GridLite.svelte";
import { FakeAdapter, type FakeHandle, type Row } from "./fake-adapter.js";
import type {
  DetailChangeEvent,
  GridConfig,
  GridFeatures,
  GridState,
} from "../lib/types.js";
import { BLOCK_SIZE, FALLBACK_ROW_PX } from "../lib/utils/window.js";

async function settle(rounds = 10) {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
    await tick();
  }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Past the loader's settle delay (100ms), then let the blocks deliver. */
async function settleBlocks() {
  await wait(150);
  await settle(20);
}

const ROWS: Row[] = Array.from({ length: 250 }, (_, i) => ({
  id: i + 1,
  name: `n${i + 1}`,
  grp: i % 2 === 0 ? "a" : "b",
}));

type Extra = Record<string, unknown>;

async function setup(
  opts: {
    config?: Partial<GridConfig>;
    features?: GridFeatures;
    rows?: Row[];
    manualLive?: boolean;
  } & Extra = {},
) {
  const { config, features, rows, manualLive, ...props } = opts;
  const adapter = new FakeAdapter({
    rows: rows ?? ROWS.map((r) => ({ ...r })),
    manualLive,
  });
  const events: DetailChangeEvent[] = [];
  const states: GridState[] = [];
  const result = render(GridLite, {
    adapter,
    config: { id: "r9", rowKey: "id", ...config } as GridConfig,
    features: { pagination: "scroll", ...features },
    onDetailChange: (e: DetailChangeEvent) => events.push(e),
    onStateChange: (s: GridState) => states.push(s),
    ...props,
  });
  await settle(20);
  return { ...result, adapter, events, states };
}

type Desc = {
  page?: number;
  pageSize?: number;
  sorting?: { column: string; direction: string }[];
  filters?: unknown[];
  filterLogic?: string;
};
const desc = (h: FakeHandle) => h.descriptor as Desc;
/** Live block queries (not the open row's one-row watch) */
const blocks = (a: FakeAdapter) =>
  a.live().filter((h) => desc(h).pageSize === BLOCK_SIZE);
const pages = (a: FakeAdapter) => blocks(a).map((h) => desc(h).page);
const names = (c: HTMLElement) =>
  [
    ...c.querySelectorAll("tbody tr[data-index]:not(.gridlite-placeholder)"),
  ].map((tr) => tr.children[1].textContent!.trim());
const wrapOf = (c: HTMLElement) =>
  c.querySelector<HTMLElement>(".gridlite-scroll-wrap")!;

/** Scroll the grid so row `index` is at the top. */
async function scrollToRow(c: HTMLElement, index: number) {
  const el = wrapOf(c);
  Object.defineProperty(el, "scrollTop", {
    value: index * FALLBACK_ROW_PX,
    writable: true,
    configurable: true,
  });
  await fireEvent.scroll(el);
  await wait(40); // the scroll handler waits for an animation frame
  await settle();
}

describe("#64 scroll mode queries", () => {
  it("every block is a bounded page, tie-broken by the rowKey", async () => {
    const { container, adapter } = await setup({
      config: { defaultSorting: [{ column: "grp", direction: "asc" }] },
    });
    expect(pages(adapter)).toEqual([0]);
    for (const h of adapter.handles.filter((h) => h.kind === "flat")) {
      expect(desc(h).pageSize).toBe(BLOCK_SIZE);
      expect(desc(h).sorting).toEqual([
        { column: "grp", direction: "asc" },
        { column: "id", direction: "asc" },
      ]);
    }
    const table = container.querySelector("table")!;
    expect(table.getAttribute("aria-rowcount")).toBe("251");
    // The window: a handful of rows, then a spacer for the rest
    const rendered = container.querySelectorAll("tbody tr[data-index]");
    expect(rendered.length).toBeGreaterThan(0);
    expect(rendered.length).toBeLessThan(50);
    expect(rendered[0].getAttribute("aria-rowindex")).toBe("2");
    expect(container.querySelector("tr.gridlite-spacer")).not.toBeNull();
    // No pager, no row-cap notice
    expect(container.querySelector(".gridlite-pagination")).toBeNull();
    expect(container.querySelector(".gridlite-row-cap")).toBeNull();
  });

  it("the rowKey isn't added twice when the sort already has it", async () => {
    const { adapter } = await setup({
      config: { defaultSorting: [{ column: "id", direction: "desc" }] },
    });
    expect(desc(blocks(adapter)[0]).sorting).toEqual([
      { column: "id", direction: "desc" },
    ]);
  });

  it("scrolling shows placeholders, then loads the block once scrolling settles", async () => {
    const { container, adapter } = await setup();
    await scrollToRow(container, 150);
    // Block 0 is dropped at once; block 1 waits for the scroll to settle
    expect(pages(adapter)).toEqual([]);
    expect(
      container.querySelectorAll("tr.gridlite-placeholder[aria-busy]").length,
    ).toBeGreaterThan(0);
    await settleBlocks();
    expect(pages(adapter)).toEqual([1]);
    expect(names(container)).toContain("n151");
  });

  it("rapid scrolling creates only the block it stops on, and leaks nothing", async () => {
    const { container, adapter } = await setup();
    for (const row of [120, 160, 220, 140]) await scrollToRow(container, row);
    await settleBlocks();
    expect(pages(adapter)).toEqual([1]);
    const created = adapter.handles.filter(
      (h) => desc(h).pageSize === BLOCK_SIZE,
    );
    expect(created.map((h) => desc(h).page)).toEqual([0, 1]);
    expect(created[0].destroyed).toBe(true);
  });

  it("a search keeps the old rows until the new ones arrive, then returns to the top", async () => {
    const { container, adapter, component } = await setup({
      manualLive: true,
    });
    adapter.last()!.resolve();
    await settle();
    await scrollToRow(container, 150);
    await wait(150);
    adapter.last()!.resolve();
    await settle();
    expect(names(container)).toContain("n151");

    (
      component as unknown as { setGlobalSearch(s: string): void }
    ).setGlobalSearch("n2");
    await settle(20);
    expect(names(container)).toContain("n151"); // still the old rows
    adapter.last()!.resolve();
    await settle(20);
    expect(names(container)[0]).toBe("n2");
    expect(wrapOf(container).scrollTop).toBe(0);
    expect(
      container.querySelector("table")!.getAttribute("aria-rowcount"),
    ).toBe(
      String(ROWS.filter((r) => String(r.name).includes("n2")).length + 1),
    );
  });

  it("a live write updates the row count", async () => {
    const { container, adapter } = await setup();
    adapter.rows.push({ id: 251, name: "n251", grp: "a" });
    blocks(adapter)[0].rerun();
    await wait(60); // the data-change debounce
    await settle(20);
    expect(
      container.querySelector("table")!.getAttribute("aria-rowcount"),
    ).toBe("252");
  });
});

describe("#64 modes", () => {
  it("a grouped grid pages as before", async () => {
    const { container, adapter } = await setup({
      config: { defaultGrouping: [{ column: "grp" }] },
    });
    expect(container.querySelector(".gridlite-pagination")).not.toBeNull();
    expect(adapter.live("groupSummary")).toHaveLength(1);
    expect(blocks(adapter)).toHaveLength(0);
    expect(
      container.querySelector("table")!.hasAttribute("aria-rowcount"),
    ).toBe(false);
  });

  it("switches cleanly between paged, scroll and capped", async () => {
    const { container, adapter, rerender } = await setup();
    const props = {
      adapter,
      config: { id: "r9", rowKey: "id" } as GridConfig,
    };
    await rerender({ ...props, features: { pagination: true } });
    await settle(20);
    expect(container.querySelector(".gridlite-pagination")).not.toBeNull();
    expect(adapter.live()).toHaveLength(1);
    expect(desc(adapter.live()[0]).pageSize).toBe(25);

    await rerender({ ...props, features: { pagination: "scroll" } });
    await settle(20);
    expect(container.querySelector(".gridlite-pagination")).toBeNull();
    expect(pages(adapter)).toEqual([0]);
    expect(adapter.live()).toHaveLength(1);

    await rerender({ ...props, features: { pagination: false } });
    await settle(20);
    expect(adapter.live()).toHaveLength(1);
    expect(desc(adapter.live()[0]).pageSize).toBe(1001); // the cap, plus one
    expect(container.querySelectorAll("tbody tr.gridlite-tr")).toHaveLength(
      250,
    );
  });

  it("without a rowKey it shows capped rows and warns once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { adapter } = await setup({ config: { rowKey: undefined } });
    expect(desc(adapter.live()[0]).pageSize).toBe(1001);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toMatch(/rowKey/);
    warn.mockRestore();
  });

  it("GridState keeps the user's page size; pages don't apply", async () => {
    const { states, component } = await setup();
    const api = component as unknown as {
      applyConfig(o: { page?: number }): void;
      setPage(p: number): void;
    };
    api.applyConfig({ page: 3 });
    api.setPage(2);
    await settle(20);
    const last = states[states.length - 1];
    expect(last.pagination).toMatchObject({
      page: 0,
      pageSize: 25,
      totalRows: 250,
    });
  });
});

describe("#64 row detail in scroll mode", () => {
  const panelFeatures: GridFeatures = {
    pagination: "scroll",
    rowDetail: true,
    rowDetailMode: "panel",
  };
  const rowNamed = (c: HTMLElement, name: string) =>
    [...c.querySelectorAll<HTMLElement>("tbody tr[data-index]")].find(
      (tr) => tr.children[1].textContent!.trim() === name,
    )!;
  const watch = (a: FakeAdapter) =>
    a.live().find((h) => desc(h).pageSize === 1)!;

  it("scrolling the open row away doesn't report left-view; the row stays", async () => {
    const { container, events } = await setup({ features: panelFeatures });
    await fireEvent.click(rowNamed(container, "n5"));
    await settle();
    await scrollToRow(container, 220);
    await settleBlocks();
    expect(events.map((e) => e.reason)).toEqual(["open"]);
    expect(container.querySelector(".gridlite-record-panel")).not.toBeNull();
    // The open row stays rendered (pinned) while far from the window
    expect(rowNamed(container, "n5")?.getAttribute("aria-current")).toBe(
      "true",
    );
  });

  it("left-view comes from the open row's own query, correct under OR filters", async () => {
    const { container, adapter, events, component } = await setup({
      features: panelFeatures,
    });
    await fireEvent.click(rowNamed(container, "n5"));
    await settle(20);
    expect(desc(watch(adapter))).toMatchObject({
      page: 0,
      pageSize: 1,
      filterLogic: "and",
      filters: [{ field: "id", operator: "equals", value: "5" }],
    });

    // n5 is in group "a": neither OR branch matches it
    (
      component as unknown as {
        setFilters(f: unknown[], logic: "and" | "or"): void;
      }
    ).setFilters(
      [
        { id: "f1", field: "grp", operator: "equals", value: "b" },
        { id: "f2", field: "name", operator: "equals", value: "n7" },
      ],
      "or",
    );
    await settle(30);
    const filters = desc(watch(adapter)).filters as {
      logic?: string;
      children?: unknown[];
    }[];
    expect(filters[0]).toMatchObject({ logic: "or" });
    expect(filters[0].children).toHaveLength(2);
    expect(events.map((e) => e.reason)).toEqual(["open", "left-view"]);
    expect(events[1].row).toMatchObject({ id: 5 });
  });

  it("next across a block boundary waits for the block, then asks the guard", async () => {
    const guard = vi.fn(async () => false);
    const { container, events, rerender, adapter } = await setup({
      features: panelFeatures,
      canChangeDetail: guard,
    });
    await rerender({ detailRowId: "100" }); // the last row of block 0
    await settle(20);
    const next = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Next row"]',
    )!;
    expect(next.disabled).toBe(false);
    await fireEvent.click(next);
    await settle();
    expect(guard).not.toHaveBeenCalled(); // block 1 isn't loaded yet
    await settleBlocks();
    expect(pages(adapter)).toContain(1);
    expect(guard).toHaveBeenCalledWith("101");
    // Vetoed: only the binding's 'set' was reported
    expect(events.map((e) => [e.reason, e.id])).toEqual([["set", "100"]]);
    expect(events[0].row).toMatchObject({ id: 100 });

    guard.mockResolvedValue(true);
    await fireEvent.click(next);
    await settle(20);
    expect(events.at(-1)).toMatchObject({ id: "101", reason: "navigate" });
  });
});
