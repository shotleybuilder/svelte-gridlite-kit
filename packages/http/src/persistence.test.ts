/**
 * HttpAdapter persistence (#70, plan step 14): saved views and column state
 * delegate to a svelte-gridlite-views ViewStorage. Checked three ways:
 * call-through to a fake storage, round trips through both real storages,
 * and parity with the PGLite adapter over the same operations.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { live } from "@electric-sql/pglite/live";
import {
  localStorageViewStorage,
  pgliteViewStorage,
  type ViewStorage,
} from "@shotleybuilder/svelte-gridlite-views";
import { createPGLiteAdapter } from "@shotleybuilder/gridlite-adapter-pglite";
import type {
  ColumnStateEntry,
  QueryAdapter,
} from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type { ViewPreset } from "@shotleybuilder/svelte-gridlite-kit/types";
import { createHttpAdapter, type HttpAdapter } from "./adapter.js";

/** Answers `introspect` only: enough for `init()`. */
const introspectFetch = (async () =>
  new Response(
    JSON.stringify({
      columns: [
        {
          name: "id",
          dataType: "number",
          postgresType: "integer",
          nullable: false,
          hasDefault: false,
        },
      ],
    }),
    { headers: { "content-type": "application/json" } },
  )) as unknown as typeof fetch;

/** Nested filter groups and aggregate filters: what views 0.3's types dropped. */
const RICH: ViewPreset = {
  id: "v1",
  name: "Big northern depts",
  description: "nested",
  filters: [
    { id: "c1", field: "dept", operator: "equals", value: "Sales" },
    {
      id: "g1",
      logic: "or",
      children: [
        { id: "c2", field: "region", operator: "equals", value: "North" },
        { id: "c3", field: "salary", operator: "greater_than", value: 50000 },
      ],
    },
  ],
  filterLogic: "and",
  sorting: [{ columnId: "salary", direction: "desc" }],
  grouping: [{ columnId: "dept" }],
  aggregateFilters: [
    { id: "a1", function: "count", operator: "greater_than", value: 2 },
  ],
  columnVisibility: { region: false },
  columnOrder: ["dept", "salary", "region"],
} as ViewPreset;

const COLS: ColumnStateEntry[] = [
  { name: "dept", visible: true, width: 120, position: 0, label: "Department" },
  { name: "salary", visible: false, width: null, position: 1, label: null },
];

function fakeStorage(): ViewStorage {
  const fn = () => vi.fn(async () => undefined as never);
  return {
    init: fn(),
    loadViews: vi.fn(async () => []),
    loadView: vi.fn(async () => null),
    insertView: vi.fn(async (_g, v) => v),
    updateView: fn(),
    touchView: fn(),
    deleteView: fn(),
    setDefaultView: fn(),
    loadDefaultView: vi.fn(async () => null),
    loadGroups: vi.fn(async () => []),
    insertGroup: fn(),
    renameGroup: fn(),
    updateGroupIcon: fn(),
    deleteGroup: fn(),
    reorderGroups: fn(),
    moveViewToGroup: fn(),
    loadColumnState: vi.fn(async () => COLS),
    saveColumnState: fn(),
  };
}

describe("HttpAdapter: construction", () => {
  it("requires a storage", () => {
    expect(() =>
      createHttpAdapter({ baseUrl: "/g", fetch: introspectFetch } as never),
    ).toThrow(/storage/);
  });

  it("init() prepares the storage, then introspects", async () => {
    const storage = fakeStorage();
    const a = createHttpAdapter({
      baseUrl: "/g",
      fetch: introspectFetch,
      storage,
    });
    await a.init();
    expect(storage.init).toHaveBeenCalledOnce();
    expect((await a.introspect()).map((c) => c.name)).toEqual(["id"]);
  });
});

describe("HttpAdapter: calls through to ViewStorage", () => {
  let storage: ViewStorage;
  let a: HttpAdapter;
  beforeEach(() => {
    storage = fakeStorage();
    a = createHttpAdapter({ baseUrl: "/g", fetch: introspectFetch, storage });
  });

  it("column state, both ways, with and without a view", async () => {
    expect(await a.loadColumnState("g", "v")).toBe(COLS);
    expect(storage.loadColumnState).toHaveBeenCalledWith("g", "v");
    await a.saveColumnState("g", COLS);
    expect(storage.saveColumnState).toHaveBeenCalledWith("g", COLS, undefined);
  });

  it("deleteView and setDefaultView", async () => {
    await a.deleteView("g", "v");
    await a.setDefaultView("g", "w");
    expect(storage.deleteView).toHaveBeenCalledWith("g", "v");
    expect(storage.setDefaultView).toHaveBeenCalledWith("g", "w");
  });

  it("saveView inserts a new view, not default, with zero usage", async () => {
    await a.saveView("g", RICH);
    expect(storage.updateView).not.toHaveBeenCalled();
    const [gridId, saved] = vi.mocked(storage.insertView).mock.calls[0];
    expect(gridId).toBe("g");
    expect(saved).toMatchObject({
      id: "v1",
      gridId: "g",
      name: RICH.name,
      description: "nested",
      isDefault: false,
      usageCount: 0,
      config: {
        filters: RICH.filters,
        aggregateFilters: RICH.aggregateFilters,
        columnWidths: {},
      },
    });
    expect(saved.createdAt).toBe(saved.updatedAt);
  });

  it("saveView updates an existing view and keeps what ViewPreset lacks", async () => {
    vi.mocked(storage.loadView).mockResolvedValue({
      id: "v1",
      gridId: "g",
      name: "old",
      config: {
        filters: [],
        filterLogic: "and",
        sorting: [],
        grouping: [],
        columnVisibility: {},
        columnOrder: [],
        columnWidths: { dept: 200 },
        pageSize: 50,
      },
      isDefault: true,
      usageCount: 3,
      lastUsed: "x",
      createdAt: "x",
      updatedAt: "x",
    });
    await a.saveView("g", { id: "v1", name: "new" });
    expect(storage.insertView).not.toHaveBeenCalled();
    expect(storage.updateView).toHaveBeenCalledWith("g", "v1", {
      name: "new",
      description: "",
      config: {
        filters: [],
        filterLogic: "and",
        sorting: [],
        grouping: [],
        columnVisibility: {},
        columnOrder: [],
        columnWidths: { dept: 200 },
        pageSize: 50,
      },
    });
  });
});

// ─── Real storages ──────────────────────────────────────────────────────────

/** A Map-backed window.localStorage for Node. */
function stubLocalStorage(): void {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  });
}

const storages: [string, () => Promise<ViewStorage>][] = [
  [
    "pgliteViewStorage",
    async () =>
      pgliteViewStorage(await PGlite.create({ extensions: { live } })),
  ],
  [
    "localStorageViewStorage",
    async () => {
      stubLocalStorage();
      return localStorageViewStorage("test");
    },
  ],
];

describe.each(storages)("HttpAdapter over %s", (_name, make) => {
  let a: HttpAdapter;
  beforeEach(async () => {
    a = createHttpAdapter({
      baseUrl: "/g",
      fetch: introspectFetch,
      storage: await make(),
    });
    await a.init();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("nested filters and aggregate filters come back unchanged", async () => {
    await a.saveView("g", RICH);
    expect(await a.loadView("g", "v1")).toEqual(RICH);
    expect(await a.loadViews("g")).toEqual([RICH]);
  });

  it("views are scoped to their grid", async () => {
    await a.saveView("g", RICH);
    expect(await a.loadView("other", "v1")).toBeNull();
    expect(await a.loadViews("other")).toEqual([]);
  });

  it("a re-save replaces fields, clears the description and keeps the default", async () => {
    await a.saveView("g", RICH);
    await a.setDefaultView("g", "v1");
    await a.saveView("g", { id: "v1", name: "Renamed" });
    expect(await a.loadDefaultView("g")).toEqual({
      id: "v1",
      name: "Renamed",
      description: undefined,
      filters: [],
      filterLogic: "and",
      sorting: [],
      grouping: [],
      aggregateFilters: [],
      columnVisibility: {},
      columnOrder: [],
    });
  });

  it("column state per grid and per view; deleteView removes the view's", async () => {
    await a.saveView("g", RICH);
    await a.saveColumnState("g", COLS);
    await a.saveColumnState("g", [COLS[1]], "v1");
    expect(await a.loadColumnState("g")).toEqual(COLS);
    expect(await a.loadColumnState("g", "v1")).toEqual([COLS[1]]);
    await a.deleteView("g", "v1");
    expect(await a.loadView("g", "v1")).toBeNull();
    expect(await a.loadColumnState("g", "v1")).toEqual([]);
    expect(await a.loadColumnState("g")).toEqual(COLS);
  });
});

// ─── Parity with the PGLite adapter ─────────────────────────────────────────

describe("HttpAdapter over pgliteViewStorage matches the PGLite adapter", () => {
  async function run(adapter: QueryAdapter) {
    const plain: ViewPreset = { id: "v2", name: "Alpha" };
    await adapter.saveView("g", RICH);
    await adapter.saveView("g", plain);
    await adapter.setDefaultView("g", "v2");
    await adapter.saveView("g", {
      ...RICH,
      name: "Zulu",
      aggregateFilters: [],
    });
    await adapter.saveColumnState("g", COLS);
    await adapter.saveColumnState("g", [...COLS].reverse(), "v1");
    return {
      views: await adapter.loadViews("g"),
      one: await adapter.loadView("g", "v1"),
      missing: await adapter.loadView("g", "nope"),
      def: await adapter.loadDefaultView("g"),
      cols: await adapter.loadColumnState("g"),
      viewCols: await adapter.loadColumnState("g", "v1"),
    };
  }

  it("gives the same results for the same operations", async () => {
    const pgDb = await PGlite.create({ extensions: { live } });
    await pgDb.exec("CREATE TABLE t (id integer)");
    const pg = createPGLiteAdapter({ db: pgDb, table: "t" });
    await pg.init();

    const http = createHttpAdapter({
      baseUrl: "/g",
      fetch: introspectFetch,
      storage: pgliteViewStorage(await PGlite.create({ extensions: { live } })),
    });
    await http.init();

    const expected = await run(pg);
    expect(expected.views.map((v) => v.name)).toEqual(["Alpha", "Zulu"]);
    expect(await run(http)).toEqual(expected);
  });
});
