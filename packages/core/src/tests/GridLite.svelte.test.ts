/**
 * GridLite component tests (#40) and R2 regressions (#44, #49, #61).
 * Runs in the `component` vitest project (jsdom), see vitest.workspace.ts.
 */
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import GridLite from "../lib/GridLite.svelte";
import { FakeAdapter, type Row } from "./fake-adapter.js";
import type {
  GridState,
  GridConfig,
  GridFeatures,
  FilterNode,
} from "../lib/types.js";

const ROWS: Row[] = [
  { id: 1, name: "alice", dept: "A" },
  { id: 2, name: "bob", dept: "B" },
  { id: 3, name: "carol", dept: "A" },
  { id: 4, name: "dave", dept: "C" },
];

/** Let promises, microtasks and Svelte updates settle. */
async function settle(rounds = 10) {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
    await tick();
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Setup {
  adapter?: FakeAdapter;
  /** `id` is filled in by setup(). */
  config?: Omit<GridConfig, "id"> & { id?: string };
  features?: GridFeatures;
  props?: Record<string, unknown>;
}

async function setup({ adapter, config, features, props }: Setup = {}) {
  const a = adapter ?? new FakeAdapter({ rows: ROWS });
  const states: GridState[] = [];
  const result = render(GridLite, {
    adapter: a,
    config: config ? ({ id: "test-grid", ...config } as GridConfig) : undefined,
    features: features ?? { globalSearch: true, filtering: true },
    onStateChange: (s: GridState) => states.push(s),
    ...props,
  });
  await settle();
  // GridLite exports its public methods (setFilters, applyConfig, ...)
  const grid = result.component as unknown as {
    setFilters(f: FilterNode[], logic?: "and" | "or"): void;
    setSorting(s: { column: string; direction: "asc" | "desc" }[]): void;
    applyConfig(o: Record<string, unknown>): void;
    setGlobalSearch(s: string): void;
  };
  return { ...result, adapter: a, grid, states };
}

const bodyNames = (container: HTMLElement) =>
  [...container.querySelectorAll("tbody tr td:nth-child(2)")].map((td) =>
    td.textContent?.trim(),
  );

const f = (field: string, value: string): FilterNode => ({
  id: `f-${field}-${value}`,
  field,
  operator: "contains",
  value,
});

// ─── Harness smoke test ─────────────────────────────────────────────────────

describe("harness", () => {
  it("renders rows from the adapter", async () => {
    const { container } = await setup();
    expect(bodyNames(container)).toEqual(["alice", "bob", "carol", "dave"]);
  });
});

// ─── #40 config.default* initialisers ───────────────────────────────────────

describe("#40 config.default* initialisers", () => {
  it("defaultFilters, filterLogic, defaultSorting and defaultGlobalSearch reach the first query", async () => {
    const { adapter } = await setup({
      config: {
        defaultFilters: [f("dept", "A")],
        filterLogic: "or",
        defaultSorting: [{ column: "name", direction: "desc" }],
        defaultGlobalSearch: "a",
      },
    });
    const d = adapter.last("flat")!.descriptor as Record<string, unknown>;
    expect(d.filters).toEqual([f("dept", "A")]);
    expect(d.filterLogic).toBe("or");
    expect(d.sorting).toEqual([{ column: "name", direction: "desc" }]);
    expect(d.globalSearch).toBe("a");
  });

  it("defaultGrouping starts in grouped mode", async () => {
    const { adapter } = await setup({
      config: { defaultGrouping: [{ column: "dept" }] },
    });
    expect(adapter.live("groupSummary")).toHaveLength(1);
    expect(adapter.live("flat")).toHaveLength(0);
  });

  it("defaultVisibleColumns and defaultColumnOrder shape the header", async () => {
    const { container } = await setup({
      config: {
        defaultVisibleColumns: ["name", "id"],
        defaultColumnOrder: ["name", "id"],
      },
    });
    const headers = [...container.querySelectorAll("thead th")].map((th) =>
      th.textContent?.trim(),
    );
    expect(headers).toEqual(["name", "id"]);
  });

  it("defaultColumnSizing is reported in state", async () => {
    const { grid, states } = await setup({
      config: { defaultColumnSizing: { name: 240 } },
    });
    grid.setSorting([]);
    expect(states.at(-1)!.columnSizing).toEqual({ name: 240 });
  });

  it("pagination.pageSize reaches the query", async () => {
    const { adapter } = await setup({
      config: { pagination: { pageSize: 2 } },
    });
    expect(
      (adapter.last("flat")!.descriptor as { pageSize: number }).pageSize,
    ).toBe(2);
  });
});

// ─── #40 applyConfig round-trip ─────────────────────────────────────────────

describe("#40 applyConfig round-trip", () => {
  it("applies filters, sorting, search and paging in one query and reports them", async () => {
    const { adapter, grid, states } = await setup();
    const before = adapter.handles.length;
    grid.applyConfig({
      filters: [f("dept", "A")],
      filterLogic: "and",
      sorting: [{ column: "id", direction: "desc" }],
      globalSearch: "o",
      pageSize: 10,
    });
    await settle();

    // One rebuild, one live query
    expect(adapter.handles.length - before).toBe(1);
    const last = states.at(-1)!;
    expect(last.filters).toEqual([f("dept", "A")]);
    expect(last.sorting).toEqual([{ column: "id", direction: "desc" }]);
    expect(last.globalSearch).toBe("o");
    expect(last.pagination.pageSize).toBe(10);
    expect(last.pagination.page).toBe(0);
  });

  it("still applies a state saved before 0.14 (globalFilter)", async () => {
    const { grid, states } = await setup();
    grid.applyConfig({ globalFilter: "o" } as never);
    await settle();
    expect(states.at(-1)!.globalSearch).toBe("o");
  });

  it("setGlobalSearch sets the search", async () => {
    const { grid, states } = await setup();
    grid.setGlobalSearch("x");
    await settle();
    expect(states.at(-1)!.globalSearch).toBe("x");
  });
});

// ─── #44 inputs keep focus across reloads ───────────────────────────────────

describe("#44 inputs keep focus while the query reloads", () => {
  it("global search input survives the reload and keeps focus", async () => {
    const { getByPlaceholderText, adapter } = await setup({
      adapter: new FakeAdapter({ rows: ROWS, manualLive: true }),
    });
    adapter.last("flat")!.resolve();
    await settle();

    const input = getByPlaceholderText(
      "Search all columns...",
    ) as HTMLInputElement;
    input.focus();
    await fireEvent.input(input, { target: { value: "al" } });
    await wait(350); // past the search debounce: a new live query starts loading
    await settle();

    expect(adapter.last("flat")!.state.loading).toBe(true);
    expect(input.isConnected).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it("filter value input survives the reload and keeps focus", async () => {
    const { container, getByPlaceholderText, adapter } = await setup({
      adapter: new FakeAdapter({ rows: ROWS, manualLive: true }),
      config: {
        defaultFilters: [
          { id: "v", field: "name", operator: "contains", value: "" },
        ],
      },
    });
    adapter.last("flat")!.resolve();
    await settle();
    await fireEvent.click(container.querySelector(".filter-toggle-btn")!);
    await settle();

    const input = getByPlaceholderText("Enter value...") as HTMLInputElement;
    input.focus();
    await fireEvent.input(input, { target: { value: "a" } });
    await wait(300); // past any filter debounce
    await settle();

    expect(input.isConnected).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it("keeps showing the previous rows while reloading, marked busy", async () => {
    const { container, grid, adapter } = await setup({
      adapter: new FakeAdapter({ rows: ROWS, manualLive: true }),
    });
    adapter.last("flat")!.resolve();
    await settle();

    grid.setFilters([f("dept", "A")]);
    await settle();

    expect(bodyNames(container)).toEqual(["alice", "bob", "carol", "dave"]);
    expect(container.querySelector("tbody")!.getAttribute("aria-busy")).toBe(
      "true",
    );

    adapter.last("flat")!.resolve();
    await settle();
    expect(bodyNames(container)).toEqual(["alice", "carol"]);
    expect(container.querySelector("tbody")!.getAttribute("aria-busy")).toBe(
      "false",
    );
  });

  it("filter edits from the UI are debounced into one query", async () => {
    const { container, getByPlaceholderText, adapter } = await setup({
      config: {
        defaultFilters: [
          { id: "v", field: "name", operator: "contains", value: "" },
        ],
      },
    });
    await fireEvent.click(container.querySelector(".filter-toggle-btn")!);
    await settle();
    const before = adapter.handles.length;

    const input = getByPlaceholderText("Enter value...") as HTMLInputElement;
    for (const v of ["c", "ca", "car"])
      await fireEvent.input(input, { target: { value: v } });
    await wait(400);
    await settle();

    expect(adapter.handles.length - before).toBe(1);
    expect(bodyNames(container)).toEqual(["carol"]);
  });
});

// ─── #49 overlapping rebuilds ───────────────────────────────────────────────

describe("#49 overlapping rebuilds", () => {
  it("the last change wins and exactly one live query survives", async () => {
    const adapter = new FakeAdapter({ rows: ROWS, manualCounts: true });
    const { grid, container } = await setup({ adapter });
    adapter.resolveCount(0);
    await settle();

    grid.setFilters([f("name", "alice")]);
    grid.setFilters([f("name", "bob")]);
    await settle();
    // Resolve whatever counts are pending out of order: the newer one first.
    // (On the old code both rebuilds reached the count; now the first exits early.)
    adapter.resolveAllCountsNewestFirst();
    await settle();

    const live = adapter.live("flat");
    expect(live).toHaveLength(1);
    expect((live[0].descriptor as { filters: FilterNode[] }).filters).toEqual([
      f("name", "bob"),
    ]);
    expect(bodyNames(container)).toEqual(["bob"]);
  });

  it("a superseded query can't overwrite the current rows", async () => {
    const adapter = new FakeAdapter({ rows: ROWS, manualLive: true });
    const { grid, container } = await setup({ adapter });
    const first = adapter.last("flat")!;
    first.resolve();
    await settle();

    grid.setFilters([f("name", "carol")]);
    await settle();
    adapter.last("flat")!.resolve();
    await settle();

    // A late emission from the replaced handle (e.g. a table write) is ignored.
    first.emit({ rows: [{ id: 9, name: "ghost", dept: "Z" }], loading: false });
    await settle();
    expect(bodyNames(container)).toEqual(["carol"]);
  });

  it("unmounting mid-rebuild leaves no live queries", async () => {
    const adapter = new FakeAdapter({ rows: ROWS, manualCounts: true });
    const { grid, unmount } = await setup({ adapter });
    adapter.resolveCount(0);
    await settle();

    grid.setFilters([f("name", "a")]);
    await settle();
    unmount();
    adapter.resolveCount(1);
    await settle();

    expect(adapter.live("flat")).toHaveLength(0);
  });

  it("a query error shows a banner and keeps the toolbar usable", async () => {
    const adapter = new FakeAdapter({ rows: ROWS, manualLive: true });
    const { grid, container, getByPlaceholderText } = await setup({ adapter });
    adapter.last("flat")!.fail("relation does not exist");
    await settle();

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "relation does not exist",
    );
    expect(getByPlaceholderText("Search all columns...")).toBeTruthy();

    grid.setFilters([]);
    await settle();
    adapter.last("flat")!.resolve();
    await settle();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(bodyNames(container)).toHaveLength(4);
  });

  it("totals follow live data changes and are reported after the count settles", async () => {
    const adapter = new FakeAdapter({ rows: ROWS });
    const { container, states } = await setup({
      adapter,
      features: { pagination: true },
    });
    // Normalise whitespace, as the browser does when it renders the text
    expect(
      container
        .querySelector(".gridlite-pagination")
        ?.textContent?.replace(/\s+/g, " "),
    ).toContain("(4 rows)");
    expect(states.at(-1)?.pagination.totalRows).toBe(4);

    adapter.rows = [...ROWS, { id: 5, name: "erin", dept: "B" }];
    adapter.last("flat")!.rerun();
    await settle();

    // Normalise whitespace, as the browser does when it renders the text
    expect(
      container
        .querySelector(".gridlite-pagination")
        ?.textContent?.replace(/\s+/g, " "),
    ).toContain("(5 rows)");
    expect(states.at(-1)?.pagination.totalRows).toBe(5);
  });

  it("page is clamped when rows are deleted from under it", async () => {
    const adapter = new FakeAdapter({ rows: ROWS });
    const { grid, states } = await setup({
      adapter,
      config: { pagination: { pageSize: 2 } },
      features: { pagination: true },
    });
    grid.applyConfig({ page: 1 });
    await settle();
    expect(states.at(-1)!.pagination.page).toBe(1);

    adapter.rows = ROWS.slice(0, 2);
    adapter.last("flat")!.rerun();
    await settle();
    expect(states.at(-1)!.pagination.page).toBe(0);
  });
});

// ─── #61 camelCase snippet props ────────────────────────────────────────────

describe("#61/#63 snippet props", () => {
  it("accepts toolbarEnd; the hyphenated alias is gone", async () => {
    const { createRawSnippet } = await import("svelte");
    const snip = (text: string) =>
      createRawSnippet(() => ({
        render: () => `<span class="snip">${text}</span>`,
      }));

    const camel = await setup({ props: { toolbarEnd: snip("camel") } });
    expect(camel.container.querySelector(".snip")?.textContent).toBe("camel");
    camel.unmount();

    const legacy = await setup({ props: { "toolbar-end": snip("legacy") } });
    expect(legacy.container.querySelector(".snip")).toBeNull();
  });
});

vi.setConfig({ testTimeout: 10_000 });
