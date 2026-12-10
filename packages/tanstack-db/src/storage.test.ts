import { describe, it, expect, beforeEach } from "vitest";
import {
  InMemoryStorage,
  LocalStorageProvider,
  type StorageProvider,
} from "./storage.js";
import type { ViewPreset } from "@shotleybuilder/svelte-gridlite-kit/adapter";

describe("InMemoryStorage", () => {
  let storage: InMemoryStorage;

  beforeEach(() => {
    storage = new InMemoryStorage();
  });

  describe("column state", () => {
    it("saves and loads column state", async () => {
      const cols = [
        { name: "id", visible: true, width: 100, position: 0, label: null },
        {
          name: "name",
          visible: true,
          width: 200,
          position: 1,
          label: "Full Name",
        },
      ];
      await storage.saveColumnState("grid1", cols);
      const loaded = await storage.loadColumnState("grid1");
      expect(loaded).toEqual(cols);
    });

    it("returns empty array for unknown grid", async () => {
      const loaded = await storage.loadColumnState("unknown");
      expect(loaded).toEqual([]);
    });

    it("supports view-scoped state", async () => {
      const cols1 = [
        { name: "id", visible: true, width: 100, position: 0, label: null },
      ];
      const cols2 = [
        { name: "id", visible: false, width: 150, position: 0, label: null },
      ];
      await storage.saveColumnState("grid1", cols1);
      await storage.saveColumnState("grid1", cols2, "view1");

      expect(await storage.loadColumnState("grid1")).toEqual(cols1);
      expect(await storage.loadColumnState("grid1", "view1")).toEqual(cols2);
    });
  });

  describe("view persistence", () => {
    const makeView = (id: string, name: string): ViewPreset => ({
      id,
      name,
      filters: [],
      filterLogic: "and",
      sorting: [],
      grouping: [],
      columnVisibility: {},
      columnOrder: [],
    });

    it("saves and loads a view", async () => {
      const view = makeView("v1", "Default View");
      await storage.saveView("grid1", view);
      const loaded = await storage.loadView("grid1", "v1");
      expect(loaded).toEqual(view);
    });

    it("loads all views for a grid sorted by name", async () => {
      await storage.saveView("grid1", makeView("v2", "Zebra"));
      await storage.saveView("grid1", makeView("v1", "Alpha"));
      await storage.saveView("grid2", makeView("v3", "Other"));

      const views = await storage.loadViews("grid1");
      expect(views).toHaveLength(2);
      expect(views[0].name).toBe("Alpha");
      expect(views[1].name).toBe("Zebra");
    });

    it("deletes a view", async () => {
      await storage.saveView("grid1", makeView("v1", "Test"));
      await storage.deleteView("grid1", "v1");
      expect(await storage.loadView("grid1", "v1")).toBeNull();
      expect(await storage.loadViews("grid1")).toHaveLength(0);
    });

    it("sets and loads default view", async () => {
      const view = makeView("v1", "Default");
      await storage.saveView("grid1", view);
      await storage.setDefaultView("grid1", "v1");
      const loaded = await storage.loadDefaultView("grid1");
      expect(loaded).toEqual(view);
    });

    it("returns null for nonexistent data", async () => {
      expect(await storage.loadView("grid1", "nope")).toBeNull();
      expect(await storage.loadDefaultView("nope")).toBeNull();
      expect(await storage.loadViews("nope")).toEqual([]);
    });

    it("delete removes associated default", async () => {
      const view = makeView("v1", "Default");
      await storage.saveView("grid1", view);
      await storage.setDefaultView("grid1", "v1");
      await storage.deleteView("grid1", "v1");
      expect(await storage.loadDefaultView("grid1")).toBeNull();
    });
  });
});

// ─── #57: grid-scoped keys ───────────────────────────────────────────────────

/** Minimal Storage stand-in (vitest runs this package in Node). */
class MemoryLocalStorage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
  keys() {
    return [...this.m.keys()];
  }
}

const view = (id: string, name = id): ViewPreset => ({
  id,
  name,
  filters: [],
  filterLogic: "and",
  sorting: [],
  grouping: [],
  columnVisibility: {},
  columnOrder: [],
});
const col = (name: string) => [
  { name, visible: true, width: null, position: 0, label: null },
];

describe.each([
  ["InMemoryStorage", () => new InMemoryStorage()],
  ["LocalStorageProvider", () => new LocalStorageProvider()],
])("%s grid scoping (#57)", (_name, make) => {
  let storage: StorageProvider;
  beforeEach(() => {
    (globalThis as { localStorage?: unknown }).localStorage =
      new MemoryLocalStorage();
    storage = make();
  });

  it("grids can use the same view id", async () => {
    await storage.saveView("a", view("v", "A"));
    await storage.saveView("b", view("v", "B"));
    expect((await storage.loadView("a", "v"))?.name).toBe("A");
    expect((await storage.loadView("b", "v"))?.name).toBe("B");
  });

  it("deleting view '1' leaves view '11', grid 'orders-1' and the base state of grid '1' alone", async () => {
    await storage.saveView("g", view("1"));
    await storage.saveView("g", view("11"));
    await storage.saveColumnState("g", col("one"), "1");
    await storage.saveColumnState("g", col("eleven"), "11");
    await storage.saveColumnState("orders-1", col("orders"));
    await storage.saveColumnState("1", col("grid-one"));
    await storage.setDefaultView("other", "1");
    await storage.saveView("other", view("1"));

    await storage.deleteView("g", "1");

    expect(await storage.loadView("g", "1")).toBeNull();
    expect(await storage.loadColumnState("g", "1")).toEqual([]);
    expect((await storage.loadViews("g")).map((v) => v.id)).toEqual(["11"]);
    expect((await storage.loadColumnState("g", "11"))[0].name).toBe("eleven");
    expect((await storage.loadColumnState("orders-1"))[0].name).toBe("orders");
    expect((await storage.loadColumnState("1"))[0].name).toBe("grid-one");
    expect((await storage.loadDefaultView("other"))?.id).toBe("1");
  });

  it("grid 'a:b' doesn't collide with grid 'a', view 'b'", async () => {
    await storage.saveColumnState("a:b", col("grid-ab"));
    await storage.saveColumnState("a", col("view-b"), "b");
    expect((await storage.loadColumnState("a:b"))[0].name).toBe("grid-ab");
    expect((await storage.loadColumnState("a", "b"))[0].name).toBe("view-b");
  });
});

describe("LocalStorageProvider robustness (#57)", () => {
  let ls: MemoryLocalStorage;
  beforeEach(() => {
    ls = new MemoryLocalStorage();
    (globalThis as { localStorage?: unknown }).localStorage = ls;
  });

  it("a corrupt view index reads as empty instead of throwing", async () => {
    ls.setItem("gridlite:viewindex:g", '{"not":"an array"}');
    const storage = new LocalStorageProvider();
    expect(await storage.loadViews("g")).toEqual([]);
    await storage.saveView("g", view("v"));
    expect((await storage.loadViews("g")).map((v) => v.id)).toEqual(["v"]);
  });

  it("reads views saved by 0.10 (keyed by view id alone) and keeps column state keys", async () => {
    ls.setItem("gridlite:view:old", JSON.stringify(view("old", "Old view")));
    ls.setItem("gridlite:viewindex:g", JSON.stringify(["old"]));
    ls.setItem("gridlite:colstate:g", JSON.stringify(col("kept")));
    const storage = new LocalStorageProvider();
    expect((await storage.loadViews("g")).map((v) => v.name)).toEqual([
      "Old view",
    ]);
    expect((await storage.loadView("g", "old"))?.name).toBe("Old view");
    expect(await storage.loadView("h", "old")).toBeNull(); // not in grid h's index
    expect((await storage.loadColumnState("g"))[0].name).toBe("kept");
  });
});
