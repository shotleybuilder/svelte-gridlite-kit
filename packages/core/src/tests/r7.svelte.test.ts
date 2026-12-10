/**
 * R7: record panel (#65), row detail tracked by id, rows keep table semantics.
 */
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/svelte";
import { tick, createRawSnippet } from "svelte";
import GridLite from "../lib/GridLite.svelte";
import { FakeAdapter, type Row } from "./fake-adapter.js";
import type {
  DetailChangeEvent,
  GridConfig,
  GridFeatures,
  RowDetailContext,
} from "../lib/types.js";

async function settle(rounds = 10) {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
    await tick();
  }
}

const ROWS: Row[] = [
  { id: 1, name: "ann", secret: "s1" },
  { id: 2, name: "bob", secret: "s2" },
  { id: 3, name: "cat", secret: "s3" },
];

/** A rowDetail snippet that prints `id:name` and stays live as the context changes. */
const detail = createRawSnippet((ctx: () => RowDetailContext) => ({
  render: () => `<div class="test-detail"></div>`,
  setup(el: Element) {
    $effect(() => {
      const c = ctx();
      el.textContent = `${c.id}:${(c.row?.name as string) ?? "none"}`;
    });
  },
}));

type Extra = Record<string, unknown>;

async function setup(
  opts: {
    config?: Partial<GridConfig>;
    features?: GridFeatures;
    rows?: Row[];
  } & Extra = {},
) {
  const { config, features, rows, ...props } = opts;
  const adapter = new FakeAdapter({ rows: rows ?? ROWS });
  const events: DetailChangeEvent[] = [];
  const result = render(GridLite, {
    adapter,
    config: { id: "r7", rowKey: "id", ...config } as GridConfig,
    features: { rowDetail: true, rowDetailMode: "panel", ...features },
    onDetailChange: (e: DetailChangeEvent) => events.push(e),
    ...props,
  });
  await settle(20);
  return { ...result, adapter, events };
}

const rows = (c: HTMLElement) => [
  ...c.querySelectorAll<HTMLElement>("tbody tr.gridlite-tr"),
];
const rowByName = (c: HTMLElement, name: string) =>
  rows(c).find((r) => r.textContent!.includes(name))!;
const panel = (c: HTMLElement) =>
  c.querySelector<HTMLElement>(".gridlite-record-panel");
const text = (c: HTMLElement) => c.querySelector(".test-detail")?.textContent;

describe("#65 record panel", () => {
  it("opens beside the grid on click; the row is highlighted; focus moves in", async () => {
    const { container, events } = await setup({ rowDetail: detail });
    expect(panel(container)).toBeNull();
    await fireEvent.click(rowByName(container, "bob"));
    await settle();

    const p = panel(container)!;
    expect(p).not.toBeNull();
    expect(p.tagName).toBe("ASIDE");
    expect(p.getAttribute("aria-label")).toBe("Row details");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    const body = container.querySelector(".gridlite-body")!;
    expect(body.classList.contains("gridlite-has-panel")).toBe(true);
    expect([...body.children].map((e) => e.className.split(" ")[0])).toEqual([
      "gridlite-main",
      "gridlite-record-panel",
    ]);
    expect(text(container)).toBe("2:bob");

    const open = rowByName(container, "bob");
    expect(open.classList.contains("gridlite-row-open")).toBe(true);
    expect(open.getAttribute("aria-current")).toBe("true");
    expect(
      rows(container).filter((r) => r.classList.contains("gridlite-row-open")),
    ).toHaveLength(1);
    expect(document.activeElement).toBe(p);
    expect(events).toEqual([{ id: "2", row: ROWS[1], reason: "open" }]);
  });

  it("follows the row by id when the data reorders", async () => {
    const { container, adapter } = await setup({ rowDetail: detail });
    await fireEvent.click(rowByName(container, "bob"));
    await settle();
    adapter.last("flat")!.resolve([...ROWS].reverse());
    await settle();
    expect(rows(container).map((r) => r.textContent!.includes("cat"))[0]).toBe(
      true,
    );
    expect(text(container)).toBe("2:bob");
    expect(
      rowByName(container, "bob").classList.contains("gridlite-row-open"),
    ).toBe(true);
  });

  it("keeps the snapshot and reports left-view when the row drops out", async () => {
    const { container, adapter, events } = await setup({ rowDetail: detail });
    await fireEvent.click(rowByName(container, "bob"));
    await settle();
    adapter.last("flat")!.resolve([ROWS[0], ROWS[2]]);
    await settle();
    expect(panel(container)).not.toBeNull();
    expect(text(container)).toBe("2:bob");
    expect(events.at(-1)).toEqual({
      id: "2",
      row: ROWS[1],
      reason: "left-view",
    });
    // Coming back doesn't re-fire; leaving again does
    adapter.last("flat")!.resolve(ROWS);
    await settle();
    expect(events.filter((e) => e.reason === "left-view")).toHaveLength(1);
  });

  it("rowDetailCloseWhenHidden closes it instead", async () => {
    const { container, adapter, events } = await setup({
      rowDetail: detail,
      features: {
        rowDetail: true,
        rowDetailMode: "panel",
        rowDetailCloseWhenHidden: true,
      },
    });
    await fireEvent.click(rowByName(container, "bob"));
    await settle();
    adapter.last("flat")!.resolve([ROWS[0]]);
    await settle();
    expect(panel(container)).toBeNull();
    expect(events.map((e) => e.reason)).toEqual(["open", "left-view", "close"]);
  });

  it("canChangeDetail can keep the current row (unsaved work)", async () => {
    let allow = false;
    const guard = vi.fn(async () => allow);
    const { container, events } = await setup({
      rowDetail: detail,
      canChangeDetail: guard,
    });
    allow = true;
    await fireEvent.click(rowByName(container, "ann"));
    await settle();
    allow = false;
    await fireEvent.click(rowByName(container, "cat"));
    await settle();
    expect(text(container)).toBe("1:ann");
    await fireEvent.keyDown(panel(container)!, { key: "Escape" });
    await settle();
    expect(panel(container)).not.toBeNull();
    expect(guard).toHaveBeenLastCalledWith(null);
    allow = true;
    await fireEvent.keyDown(panel(container)!, { key: "Escape" });
    await settle();
    expect(panel(container)).toBeNull();
    expect(events.map((e) => e.reason)).toEqual(["open", "close"]);
  });

  it("prev/next by buttons and Alt+arrows; ends disabled", async () => {
    const { container, events } = await setup({ rowDetail: detail });
    await fireEvent.click(rowByName(container, "ann"));
    await settle();
    const prevBtn = () =>
      container.querySelector<HTMLButtonElement>(
        'button[aria-label="Previous row"]',
      )!;
    const nextBtn = () =>
      container.querySelector<HTMLButtonElement>(
        'button[aria-label="Next row"]',
      )!;
    expect(prevBtn().disabled).toBe(true);
    await fireEvent.click(nextBtn());
    await settle();
    expect(text(container)).toBe("2:bob");
    await fireEvent.keyDown(panel(container)!, {
      key: "ArrowDown",
      altKey: true,
    });
    await settle();
    expect(text(container)).toBe("3:cat");
    expect(nextBtn().disabled).toBe(true);
    // Plain arrows don't navigate (they belong to form fields and cells)
    await fireEvent.keyDown(panel(container)!, { key: "ArrowUp" });
    await settle();
    expect(text(container)).toBe("3:cat");
    await fireEvent.keyDown(panel(container)!, {
      key: "ArrowUp",
      altKey: true,
    });
    await settle();
    expect(text(container)).toBe("2:bob");
    expect(events.map((e) => e.reason)).toEqual([
      "open",
      "navigate",
      "navigate",
      "navigate",
    ]);
  });

  it("from the grid: Enter on a cell opens, Alt+arrows move, Escape closes and focus returns to the row", async () => {
    const { container } = await setup({ rowDetail: detail });
    const cell = rowByName(container, "ann").querySelector<HTMLElement>(
      "td[data-cell]",
    )!;
    cell.focus();
    await fireEvent.keyDown(cell, { key: "Enter" });
    await settle();
    expect(text(container)).toBe("1:ann");
    await fireEvent.keyDown(cell, { key: "ArrowDown", altKey: true });
    await settle();
    expect(text(container)).toBe("2:bob");
    // Escape from inside the panel: focus goes back to the open row's first cell
    panel(container)!.focus();
    await fireEvent.keyDown(panel(container)!, { key: "Escape" });
    await settle();
    expect(panel(container)).toBeNull();
    const back = rowByName(container, "bob").querySelector("td[data-cell]");
    expect(document.activeElement).toBe(back);
  });

  it("default content is the back of the card: every column, hidden ones too", async () => {
    const { container } = await setup({
      config: { defaultVisibleColumns: ["id", "name"] },
    });
    expect(container.querySelector("thead")!.textContent).not.toContain(
      "secret",
    );
    await fireEvent.click(rowByName(container, "cat"));
    await settle();
    const dts = [...panel(container)!.querySelectorAll("dt")].map((d) =>
      d.textContent!.trim(),
    );
    expect(dts).toEqual(["id", "name", "secret"]);
    expect(panel(container)!.textContent).toContain("s3");
  });

  it("bind:detailRowId opens a row; an id not on screen gives row null", async () => {
    const { container, rerender } = await setup({ rowDetail: detail });
    await rerender({ detailRowId: "3" });
    await settle();
    expect(text(container)).toBe("3:cat");
    expect(
      rowByName(container, "cat").classList.contains("gridlite-row-open"),
    ).toBe(true);
    await rerender({ detailRowId: "99" });
    await settle();
    expect(text(container)).toBe("99:none");
    await rerender({ detailRowId: null });
    await settle();
    expect(panel(container)).toBeNull();
  });

  it("default content says so when the row isn't on screen", async () => {
    const { container, rerender } = await setup();
    await rerender({ detailRowId: "99" });
    await settle();
    expect(panel(container)!.textContent).toContain(
      "isn't among the rows on screen",
    );
  });
});

describe("#65 rows keep table semantics; modal tracks by id", () => {
  it("clickable rows have no role or tabindex; Enter on a cell calls onRowClick", async () => {
    const onRowClick = vi.fn();
    const { container } = await setup({
      features: { rowDetail: false },
      onRowClick,
    });
    for (const r of rows(container)) {
      expect(r.getAttribute("role")).toBeNull();
      expect(r.hasAttribute("tabindex")).toBe(false);
      expect(r.classList.contains("gridlite-row-clickable")).toBe(true);
    }
    const cell =
      rows(container)[1].querySelector<HTMLElement>("td[data-cell]")!;
    await fireEvent.keyDown(cell, { key: "Enter" });
    expect(onRowClick).toHaveBeenCalledWith(ROWS[1]);
  });

  it("keys from controls inside a cell don't activate the row", async () => {
    const onRowClick = vi.fn();
    const cell = createRawSnippet((ctx: () => { column: string }) => ({
      render: () =>
        ctx().column === "name"
          ? `<span><input class="in-cell" /></span>`
          : `<span></span>`,
    }));
    const { container } = await setup({
      features: { rowDetail: false },
      onRowClick,
      cell,
    });
    const input = container.querySelector<HTMLInputElement>(".in-cell")!;
    await fireEvent.keyDown(input, { key: "Enter", bubbles: true });
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("the modal follows its row by id across a reorder", async () => {
    const { container, adapter } = await setup({
      features: { rowDetail: true, rowDetailMode: "modal" },
      rowDetail: detail,
    });
    await fireEvent.click(rowByName(container, "bob"));
    await settle();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    adapter.last("flat")!.resolve([ROWS[2], ROWS[0], ROWS[1]]);
    await settle();
    expect(document.querySelector(".test-detail")!.textContent).toBe("2:bob");
  });
});

describe("1.0 rc: SIF's report", () => {
  it("setting detailRowId through the binding reports 'set', unguarded", async () => {
    const guard = vi.fn(() => false);
    const { container, rerender, events } = await setup({
      rowDetail: detail,
      canChangeDetail: guard,
    });
    await rerender({ detailRowId: "3" });
    await settle();
    await rerender({ detailRowId: "99" });
    await settle();
    await rerender({ detailRowId: null });
    await settle();
    expect(panel(container)).toBeNull();
    expect(guard).not.toHaveBeenCalled();
    expect(events.map((e) => [e.reason, e.id, e.row?.name ?? null])).toEqual([
      ["set", "3", "cat"],
      ["set", "99", null],
      ["set", null, null],
    ]);
  });

  it("a deep link at mount reports 'set' once; user changes after it aren't doubled", async () => {
    const { container, events } = await setup({
      rowDetail: detail,
      detailRowId: "2",
    });
    expect(text(container)).toBe("2:bob");
    await fireEvent.click(rowByName(container, "cat"));
    await settle();
    await fireEvent.keyDown(panel(container)!, { key: "Escape" });
    await settle();
    expect(events.map((e) => [e.reason, e.id])).toEqual([
      ["set", "2"],
      ["navigate", "3"],
      ["close", null],
    ]);
  });

  it("onRowClick waits for canChangeDetail and is skipped on a refusal", async () => {
    let allow = true;
    const order: string[] = [];
    const onRowClick = vi.fn((row: Row) => order.push(`click ${row.id}`));
    const { container } = await setup({
      rowDetail: detail,
      canChangeDetail: async () => {
        order.push("guard");
        return allow;
      },
      onDetailChange: (e: DetailChangeEvent) =>
        order.push(`${e.reason} ${e.id}`),
      onRowClick,
    });
    await fireEvent.click(rowByName(container, "ann"));
    await settle();
    allow = false;
    await fireEvent.click(rowByName(container, "cat"));
    await settle();
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["guard", "open 1", "click 1", "guard"]);
    // Clicking the open row again needs no change, so it isn't guarded
    await fireEvent.click(rowByName(container, "ann"));
    await settle();
    expect(onRowClick).toHaveBeenCalledTimes(2);
  });

  it("the panel is a complementary landmark named by detailLabel", async () => {
    const { container, getByRole } = await setup({
      rowDetail: detail,
      detailLabel: "Case",
    });
    await fireEvent.click(rowByName(container, "bob"));
    await settle();
    expect(getByRole("complementary", { name: "Case" })).toBe(panel(container));
  });
});
