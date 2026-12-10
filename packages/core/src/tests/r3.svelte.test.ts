/**
 * R3 regressions: Svelte 5 idioms (#50), grouped state (#51), grouped row detail (#42).
 */
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import GridLite from "../lib/GridLite.svelte";
import ColumnMenu from "../lib/components/ColumnMenu.svelte";
import { FakeAdapter, type Row } from "./fake-adapter.js";
import type {
  GridState,
  GridConfig,
  GridFeatures,
  FilterNode,
} from "../lib/types.js";

const ROWS: Row[] = [
  { id: 1, name: "alice", dept: "A", city: "x" },
  { id: 2, name: "bob", dept: "B", city: "y" },
  { id: 3, name: "carol", dept: "A", city: null },
  { id: 4, name: "dave", dept: "C", city: "x" },
];

async function settle(rounds = 10) {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
    await tick();
  }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup(opts: {
  config?: Omit<GridConfig, "id">;
  features?: GridFeatures;
  adapter?: FakeAdapter;
}) {
  const adapter = opts.adapter ?? new FakeAdapter({ rows: ROWS });
  const states: GridState[] = [];
  const result = render(GridLite, {
    adapter,
    config: { id: "r3", ...opts.config } as GridConfig,
    features: opts.features ?? {},
    onStateChange: (s: GridState) => states.push(s),
  });
  await settle();
  return { ...result, adapter, states };
}

const groupRow = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll<HTMLElement>(".gridlite-group-row")].find(
    (tr) =>
      tr.querySelector(".gridlite-group-label")?.textContent?.trim() === label,
  )!;

const childRows = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLElement>(".gridlite-group-child"),
];

// ─── #51 grouped state ──────────────────────────────────────────────────────

describe("#51 expanded sub-groups", () => {
  const config = { defaultGrouping: [{ column: "dept" }, { column: "name" }] };

  async function expandA_alice() {
    const s = await setup({ config });
    await fireEvent.click(groupRow(s.container, "A"));
    await settle();
    await fireEvent.click(groupRow(s.container, "alice"));
    await settle();
    expect(childRows(s.container)).toHaveLength(1);
    return s;
  }

  it("stay open and live across a live update of the top-level summary", async () => {
    const { container, adapter } = await expandA_alice();
    const detail = adapter.live("groupDetail")[0];

    adapter.handles.find((h) => h.kind === "groupSummary")!.rerun();
    await settle();

    expect(detail.destroyed).toBe(false);
    expect(childRows(container)).toHaveLength(1);
  });

  it("collapsing a parent destroys its nested handles and forgets nested expansion", async () => {
    const { container, adapter } = await expandA_alice();

    await fireEvent.click(groupRow(container, "A")); // collapse
    await settle();
    expect(adapter.live("groupDetail")).toHaveLength(0);
    expect(adapter.live("groupSummary")).toHaveLength(1); // only the top level

    await fireEvent.click(groupRow(container, "A")); // re-expand
    await settle();
    // alice is shown collapsed, not as an open chevron with no rows
    expect(groupRow(container, "alice").querySelector(".expanded")).toBeNull();
    expect(childRows(container)).toHaveLength(0);
  });

  it("nested expanded groups are re-subscribed after a rebuild", async () => {
    const { container, adapter, component } = await expandA_alice();
    (component as unknown as { setSorting(s: unknown[]): void }).setSorting([]);
    await settle(20);

    expect(adapter.live("groupDetail")).toHaveLength(1);
    expect(childRows(container)).toHaveLength(1);
  });
});

// ─── #42 row detail from grouped rows ───────────────────────────────────────

describe("#42 row detail in grouped mode", () => {
  it("clicking a grouped child row opens row detail with prev/next over visible rows", async () => {
    const { container } = await setup({
      config: { defaultGrouping: [{ column: "dept" }] },
      features: { rowDetail: true },
    });
    await fireEvent.click(groupRow(container, "A"));
    await settle();
    const rows = childRows(container);
    expect(rows).toHaveLength(2);
    // Rows keep table semantics (#65): clickable by class, not role="button"
    expect(rows[0].getAttribute("role")).toBeNull();
    expect(rows[0].classList.contains("gridlite-row-clickable")).toBe(true);

    await fireEvent.click(rows[0]);
    await settle();
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain("alice");

    await fireEvent.click(document.querySelector('[aria-label="Next row"]')!);
    await settle();
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(
      "carol",
    );
    expect(
      document.querySelector<HTMLButtonElement>('[aria-label="Next row"]')!
        .disabled,
    ).toBe(true);
  });
});

// ─── #50 Svelte 5 regressions ───────────────────────────────────────────────

describe("#50 RowDetailModal keyboard handling", () => {
  it("Escape closes the modal and focus returns to the row", async () => {
    const { container } = await setup({ features: { rowDetail: true } });
    // Enter on a focused cell opens the row (#65; rows are no longer buttons)
    const row = container.querySelector<HTMLElement>("tbody tr td[data-cell]")!;
    row.focus();
    await fireEvent.keyDown(row, { key: "Enter" });
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();
    expect(document.body.style.overflow).toBe("hidden");

    await fireEvent.keyDown(document, { key: "ArrowRight" });
    await settle();
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(
      "bob",
    );

    await fireEvent.keyDown(document, { key: "Escape" });
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.overflow).toBe("");
    expect(document.activeElement).toBe(row);
  });
});

describe("#50 filter value suggestions", () => {
  it("render once distinct values load", async () => {
    // Values arrive only after the bar is open and the input focused, so nothing
    // else re-renders the list and the arrival itself must trigger the update.
    const adapter = new FakeAdapter({ rows: ROWS });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const original = adapter.getDistinctValues.bind(adapter);
    adapter.getDistinctValues = async (column: string) => {
      await gate;
      return original(column);
    };
    const { container, getByPlaceholderText } = await setup({
      adapter,
      config: {
        defaultFilters: [
          { id: "s", field: "dept", operator: "equals", value: "" },
        ],
      },
      features: { filtering: true },
    });
    await fireEvent.click(container.querySelector(".filter-toggle-btn")!);
    await settle();
    await fireEvent.focus(getByPlaceholderText("Enter value..."));
    await settle();
    expect(container.querySelectorAll(".suggestion-option")).toHaveLength(0);

    release();
    await settle();
    // The list opens on focus or typing once values exist
    const input = getByPlaceholderText("Enter value...");
    await fireEvent.blur(input);
    await fireEvent.focus(input);
    await settle();

    const options = [...container.querySelectorAll(".suggestion-option")].map(
      (b) => b.textContent?.trim(),
    );
    expect(options).toEqual(["A", "B", "C"]);
  });
});

describe("#50 ColumnMenu listeners", () => {
  it("closing before the listener timer fires leaves no document listeners", async () => {
    const onClose = vi.fn();
    const props = {
      columnName: "name",
      isOpen: true,
      sorting: [],
      onSort: () => {},
      onFilter: () => {},
      onGroup: () => {},
      onHide: () => {},
      onClose,
    };
    const { rerender } = render(ColumnMenu, props);
    await rerender({ ...props, isOpen: false }); // before setTimeout(0) fires
    await wait(10);

    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("#50 small items", () => {
  it("'Filter by value' on a NULL cell adds is_empty", async () => {
    const { container, adapter } = await setup({
      features: { filtering: true },
    });
    const nullCell = [
      ...container.querySelectorAll("tbody tr"),
    ][2].querySelectorAll("td")[3];
    await fireEvent.contextMenu(nullCell);
    await settle();
    await fireEvent.click(
      document.querySelectorAll(".cell-context-menu .menu-item")[0],
    );
    await settle();

    const filters = (
      adapter.last("flat")!.descriptor as { filters: FilterNode[] }
    ).filters;
    expect(filters).toEqual([
      expect.objectContaining({ field: "city", operator: "is_empty" }),
    ]);
  });

  it("the column menu can't add a fourth group level", async () => {
    const { container, states } = await setup({
      config: {
        defaultGrouping: [
          { column: "dept" },
          { column: "name" },
          { column: "id" },
        ],
      },
      features: { grouping: true },
    });
    // Only `city` is still a header when three columns are grouped
    await fireEvent.click(container.querySelector(".gridlite-th-menu-btn")!);
    await settle();
    const groupBtn = [
      ...container.querySelectorAll(".column-menu .menu-item"),
    ].find((b) => b.textContent?.includes("Group by"))!;
    await fireEvent.click(groupBtn);
    await settle();

    const grouping = states.at(-1)?.grouping ?? [];
    expect(grouping.length).toBeLessThanOrEqual(3);
  });

  it("config.pagination.pageSize changes after mount are applied", async () => {
    const adapter = new FakeAdapter({ rows: ROWS });
    const { rerender } = render(GridLite, {
      adapter,
      config: { id: "r3", pagination: { pageSize: 2 } },
      features: { pagination: true },
    });
    await settle();
    await rerender({
      adapter,
      config: { id: "r3", pagination: { pageSize: 3 } },
      features: { pagination: true },
    });
    await settle();

    expect(
      (adapter.last("flat")!.descriptor as { pageSize: number }).pageSize,
    ).toBe(3);
  });
});

describe("#62 'is any of' from the FilterBar", () => {
  it("typing a list sends an `in` filter with an array value", async () => {
    const { container, adapter } = await setup({
      config: {
        defaultFilters: [
          { id: "i", field: "dept", operator: "equals", value: "" },
        ],
      },
      features: { filtering: true },
    });
    await fireEvent.click(container.querySelector(".filter-toggle-btn")!);
    await settle();
    const select =
      container.querySelector<HTMLSelectElement>(".operator-select")!;
    expect([...select.options].map((o) => o.value)).toContain("in");
    await fireEvent.change(select, { target: { value: "in" } });
    await settle();

    const input = container.querySelector<HTMLInputElement>(
      'input[placeholder="value1, value2, ..."]',
    )!;
    await fireEvent.input(input, { target: { value: "A, C" } });
    await wait(300); // FilterBar debounce
    await settle();

    const filters = (
      adapter.last("flat")!.descriptor as { filters: FilterNode[] }
    ).filters;
    expect(filters).toEqual([
      expect.objectContaining({
        field: "dept",
        operator: "in",
        value: ["A", "C"],
      }),
    ]);
    expect([...container.querySelectorAll("tbody tr")]).toHaveLength(3);
  });
});
