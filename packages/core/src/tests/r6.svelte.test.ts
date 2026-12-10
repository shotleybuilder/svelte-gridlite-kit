/**
 * R6: performance (#60), aggrid layout (#1), theming (#43), accessibility (#59).
 */
import { describe, it, expect } from "vitest";
import { render, fireEvent } from "@testing-library/svelte";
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

function mount(
  adapter: FakeAdapter,
  config: Partial<GridConfig> = {},
  features: GridFeatures = {},
) {
  return render(GridLite, {
    adapter,
    config: { id: "r6", ...config } as GridConfig,
    features,
  });
}

const bodyRows = (c: HTMLElement) => [
  ...c.querySelectorAll<HTMLElement>("tbody tr.gridlite-tr"),
];

describe("#60 unpaginated row cap", () => {
  it("renders at most maxRows and says how many match", async () => {
    const adapter = new FakeAdapter({ rows: many(30) });
    const { container } = mount(
      adapter,
      { maxRows: 10 },
      { pagination: false },
    );
    await settle(20);
    expect(adapter.last("flat")!.descriptor).toMatchObject({
      page: 0,
      pageSize: 11,
    });
    expect(bodyRows(container)).toHaveLength(10);
    const notice = container.querySelector(".gridlite-row-cap");
    expect(notice?.getAttribute("role")).toBe("status");
    expect(notice?.textContent?.replace(/\s+/g, " ")).toContain(
      "Showing the first 10 of 30 rows",
    );
  });

  it("no notice when everything fits", async () => {
    const adapter = new FakeAdapter({ rows: many(5) });
    const { container } = mount(
      adapter,
      { maxRows: 10 },
      { pagination: false },
    );
    await settle(20);
    expect(bodyRows(container)).toHaveLength(5);
    expect(container.querySelector(".gridlite-row-cap")).toBeNull();
  });

  it("maxRows: false removes the cap", async () => {
    const adapter = new FakeAdapter({ rows: many(30) });
    const { container } = mount(
      adapter,
      { maxRows: false },
      { pagination: false },
    );
    await settle(20);
    expect(
      (adapter.last("flat")!.descriptor as { pageSize?: number }).pageSize,
    ).toBeUndefined();
    expect(bodyRows(container)).toHaveLength(30);
  });

  it("paginated grids are unaffected", async () => {
    const adapter = new FakeAdapter({ rows: many(30) });
    mount(adapter, { maxRows: 10, pagination: { pageSize: 25 } });
    await settle(20);
    expect(adapter.last("flat")!.descriptor).toMatchObject({
      page: 0,
      pageSize: 25,
    });
  });
});

describe("#60 keyed rows", () => {
  it("with rowKey, a row's DOM is reused when rows are inserted before it", async () => {
    const adapter = new FakeAdapter({
      rows: [
        { id: 2, name: "b" },
        { id: 3, name: "c" },
      ],
      manualLive: true,
    });
    const { container } = mount(
      adapter,
      { rowKey: "id" },
      { pagination: false },
    );
    await settle();
    adapter.last("flat")!.resolve([
      { id: 2, name: "b" },
      { id: 3, name: "c" },
    ]);
    await settle();
    const bRow = bodyRows(container)[0];
    expect(bRow.textContent).toContain("b");

    adapter.last("flat")!.resolve([
      { id: 1, name: "a" },
      { id: 2, name: "b" },
      { id: 3, name: "c" },
    ]);
    await settle();
    const rows = bodyRows(container);
    expect(rows.map((r) => r.textContent?.trim().replace(/\s+/g, " "))).toEqual(
      ["1a", "2b", "3c"],
    );
    expect(rows[1]).toBe(bRow); // same element, moved
  });

  it("duplicate rowKey values don't crash", async () => {
    const adapter = new FakeAdapter({
      rows: [
        { id: 1, name: "a" },
        { id: 1, name: "dup" },
      ],
    });
    const { container } = mount(
      adapter,
      { rowKey: "id" },
      { pagination: false },
    );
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

describe("#1 aggrid layout", () => {
  it("sidebar beside a main column holding the table and pagination; inline filter panel", async () => {
    const adapter = new FakeAdapter({ rows: many(30) });
    const { container } = render(GridLite, {
      adapter,
      config: { id: "r6", pagination: { pageSize: 10 } } as GridConfig,
      features: { filtering: true, columnVisibility: true, sorting: true },
      toolbarLayout: "aggrid",
    });
    await settle(20);
    const body = container.querySelector(".gridlite-aggrid-body")!;
    const kids = [...body.children].map((e) => e.className.split(" ")[0]);
    expect(kids).toEqual(["gridlite-main", "gridlite-aggrid-sidebar"]);
    const main = body.querySelector(".gridlite-main")!;
    expect(main.querySelector(".gridlite-table-wrap")).not.toBeNull();
    expect(main.querySelector(".gridlite-pagination")).not.toBeNull();

    const sidebar = body.querySelector(".gridlite-aggrid-sidebar")!;
    expect(sidebar.querySelector(".filter-panel.inline")).not.toBeNull();
    expect(sidebar.querySelector(".filter-toggle-btn")).toBeNull();
    expect(sidebar.querySelector(".add-condition-btn")).not.toBeNull();

    // Top bar: no column picker or filter toggle (they're in the sidebar)
    const top = container.querySelector(".gridlite-toolbar-aggrid-top")!;
    expect(top.querySelector('button[title="Columns"]')).toBeNull();
    expect(top.querySelector(".filter-toggle-btn")).toBeNull();
  });

  it("other layouts keep the toolbar controls and a popover filter", async () => {
    const adapter = new FakeAdapter({ rows: many(3) });
    const { container } = render(GridLite, {
      adapter,
      config: { id: "r6" } as GridConfig,
      features: { filtering: true, columnVisibility: true },
    });
    await settle(20);
    const bar = container.querySelector(".gridlite-toolbar")!;
    expect(bar.querySelector('button[title="Columns"]')).not.toBeNull();
    expect(bar.querySelector(".filter-toggle-btn")).not.toBeNull();
    expect(container.querySelector(".gridlite-aggrid-sidebar")).toBeNull();
  });
});

describe("#43 theme", () => {
  it("theme prop adds the palette class; unset adds none", async () => {
    const adapter = new FakeAdapter({ rows: many(2) });
    const dark = render(GridLite, {
      adapter,
      config: { id: "r6" } as GridConfig,
      theme: "dark",
    });
    await settle();
    expect(
      dark.container
        .querySelector(".gridlite-container")!
        .classList.contains("gridlite-dark"),
    ).toBe(true);
    dark.unmount();
    const plain = render(GridLite, {
      adapter: new FakeAdapter({ rows: many(2) }),
      config: { id: "r6" } as GridConfig,
    });
    await settle();
    const cls = plain.container.querySelector(".gridlite-container")!.className;
    expect(cls).not.toMatch(/gridlite-(dark|light)\b/);
  });

  it("no hard-coded colours remain in component styles (all via --gl-* tokens)", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    // vitest runs from packages/core; import.meta.url isn't a file URL under jsdom
    const dir = resolve("src/lib/components");
    const files = [
      ...readdirSync(dir)
        .filter((f) => f.endsWith(".svelte"))
        .map((f) => resolve(dir, f)),
      resolve("src/lib/GridLite.svelte"),
    ];
    const offenders: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const style of src.match(/<style[^>]*>[\s\S]*?<\/style>/g) ?? []) {
        for (const line of style.split("\n")) {
          const bare = line.replace(/var\(--gl-[a-z-]+, [^)]*\)+/g, "");
          if (/#[0-9a-f]{3,8}\b|:\s*white\b/i.test(bare))
            offenders.push(`${f.split("/").pop()}: ${line.trim()}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("#59 accessibility", () => {
  const headers = (c: HTMLElement) =>
    [...c.querySelectorAll<HTMLElement>(".gridlite-th-label")].map((e) =>
      e.textContent!.trim(),
    );
  const menuBtn = (c: HTMLElement, i = 0) =>
    c.querySelectorAll<HTMLButtonElement>(".gridlite-th-menu-btn")[i];
  const key = (el: Element, k: string, extra: KeyboardEventInit = {}) =>
    fireEvent.keyDown(el, { key: k, bubbles: true, ...extra });

  it("aria-sort on the sorted header only", async () => {
    const adapter = new FakeAdapter({ rows: many(3) });
    const { container } = mount(
      adapter,
      { defaultSorting: [{ column: "name", direction: "desc" }] },
      { sorting: true },
    );
    await settle(20);
    const ths = [...container.querySelectorAll("th.gridlite-th")];
    expect(ths.map((t) => t.getAttribute("aria-sort"))).toEqual([
      null,
      "descending",
    ]);
  });

  it("column menu: focus moves in, arrows move, Escape closes and returns focus", async () => {
    const adapter = new FakeAdapter({ rows: many(3) });
    const { container } = mount(adapter, {}, { sorting: true });
    await settle(20);
    const btn = menuBtn(container);
    expect(btn.getAttribute("aria-haspopup")).toBe("menu");
    expect(btn.getAttribute("aria-label")).toMatch(/column options/);
    btn.focus();
    await fireEvent.click(btn);
    await settle();
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    const menu = container.querySelector('[role="menu"]')!;
    const items = [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
    expect(document.activeElement).toBe(items[0]);
    await key(menu, "ArrowDown");
    expect(document.activeElement).toBe(items[1]);
    await key(menu, "ArrowUp");
    await key(menu, "ArrowUp");
    expect(document.activeElement).toBe(items[items.length - 1]);
    await key(menu, "Escape");
    await settle();
    expect(container.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("false");
  });

  it("Rename from the menu focuses the label input", async () => {
    const adapter = new FakeAdapter({ rows: many(3) });
    const { container } = mount(adapter);
    await settle(20);
    await fireEvent.click(menuBtn(container));
    await settle();
    const rename = [
      ...container.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find((b) => b.textContent!.includes("Rename"))!;
    await fireEvent.click(rename);
    await settle();
    const input = container.querySelector<HTMLInputElement>(
      ".gridlite-th-label-input",
    )!;
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("aria-label")).toBe("Rename column id");
  });

  it("Move right/left reorders columns; offered only with columnReordering", async () => {
    const adapter = new FakeAdapter({ rows: many(3) });
    const { container } = mount(adapter, {}, { columnReordering: true });
    await settle(20);
    expect(headers(container)).toEqual(["id", "name"]);
    await fireEvent.click(menuBtn(container));
    await settle();
    const labels = () =>
      [
        ...container.querySelectorAll(
          '[role="menuitem"] span:not([aria-hidden])',
        ),
      ].map((b) => b.textContent!.trim());
    expect(labels()).toContain("Move right");
    expect(labels()).not.toContain("Move left");
    const right = [
      ...container.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find((b) => b.textContent!.includes("Move right"))!;
    await fireEvent.click(right);
    await settle();
    expect(headers(container)).toEqual(["name", "id"]);

    const plain = mount(new FakeAdapter({ rows: many(3) }));
    await settle(20);
    await fireEvent.click(menuBtn(plain.container));
    await settle();
    const plainLabels = [
      ...plain.container.querySelectorAll(
        '[role="menuitem"] span:not([aria-hidden])',
      ),
    ].map((b) => b.textContent!.trim());
    expect(plainLabels.some((l) => l.startsWith("Move"))).toBe(false);
  });

  it("Move starts from defaultColumnOrder, not schema order", async () => {
    const adapter = new FakeAdapter({ rows: [{ a: 1, b: 2, c: 3 }] });
    const { container } = mount(
      adapter,
      { defaultColumnOrder: ["c", "a", "b"] },
      { columnReordering: true },
    );
    await settle(20);
    expect(headers(container)).toEqual(["c", "a", "b"]);
    await fireEvent.click(menuBtn(container, 1)); // "a"
    await settle();
    const right = [
      ...container.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find((b) => b.textContent!.includes("Move right"))!;
    await fireEvent.click(right);
    await settle();
    expect(headers(container)).toEqual(["c", "b", "a"]);
  });

  it("resize handle is a focusable splitter driven by arrow keys", async () => {
    const adapter = new FakeAdapter({ rows: many(3) });
    const { container } = mount(adapter, {}, { columnResizing: true });
    await settle(20);
    const handle = container.querySelector<HTMLElement>(
      ".gridlite-resize-handle",
    )!;
    expect(handle.getAttribute("role")).toBe("separator");
    expect(handle.tabIndex).toBe(0);
    const before = Number(handle.getAttribute("aria-valuenow"));
    await key(handle, "ArrowRight");
    await settle();
    expect(Number(handle.getAttribute("aria-valuenow"))).toBe(before + 10);
    await key(handle, "ArrowLeft", { shiftKey: true });
    await settle();
    expect(Number(handle.getAttribute("aria-valuenow"))).toBe(before - 40);
    await key(handle, "Home");
    await settle();
    expect(handle.getAttribute("aria-valuenow")).toBe(
      handle.getAttribute("aria-valuemin"),
    );
  });

  it("cells: one tab stop, arrow keys move, Shift+F10 opens the cell menu, Escape returns", async () => {
    const adapter = new FakeAdapter({ rows: many(3) });
    const { container } = mount(adapter, {}, { filtering: true });
    await settle(20);
    const cells = () => [
      ...container.querySelectorAll<HTMLElement>("td[data-cell]"),
    ];
    expect(cells().filter((c) => c.tabIndex === 0)).toHaveLength(1);
    const first = cells()[0];
    first.focus();
    await key(first, "ArrowRight");
    await settle();
    expect(document.activeElement).toBe(cells()[1]);
    await key(cells()[1], "ArrowDown");
    await settle();
    const target = cells()[3];
    expect(document.activeElement).toBe(target);
    expect(cells().filter((c) => c.tabIndex === 0)).toEqual([target]);

    await key(target, "F10", { shiftKey: true });
    await settle();
    const menu = document.querySelector<HTMLElement>(".cell-context-menu")!;
    expect(menu).not.toBeNull();
    expect(menu.getAttribute("aria-label")).toBe("Filter by name");
    expect(document.activeElement).toBe(
      menu.querySelector('[role="menuitem"]'),
    );
    await key(menu, "Escape");
    await settle();
    expect(document.querySelector(".cell-context-menu")).toBeNull();
    expect(document.activeElement).toBe(target);
  });

  it("icon-only view buttons are labelled and report their popup state", async () => {
    const adapter = new FakeAdapter({ rows: many(3) });
    const { container } = mount(adapter, {}, { columnVisibility: true });
    await settle(20);
    for (const label of ["Columns", "Row height", "Column spacing"]) {
      const b = container.querySelector<HTMLButtonElement>(
        `button[aria-label="${label}"]`,
      )!;
      expect(b, label).not.toBeNull();
      expect(b.getAttribute("aria-expanded")).toBe("false");
    }
  });
});
