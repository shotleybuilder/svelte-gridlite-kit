/**
 * Live behaviour of the TanStack DB adapter (R4). Result semantics are
 * covered against PGLite by packages/conformance; these tests cover what a
 * one-shot comparison can't: updates over time, partial pages on a stock
 * collection (#53), error reporting and row shape.
 */
import { describe, it, expect } from "vitest";
import { createCollection, localOnlyCollectionOptions } from "@tanstack/db";
import type {
  LiveQueryHandle,
  LiveQueryState,
} from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type { ColumnMetadata } from "@shotleybuilder/svelte-gridlite-kit/types";
import { createTanStackDBAdapter } from "./adapter.js";

interface Item {
  id: number;
  name: string;
  qty: number | null;
}

const COLUMNS: ColumnMetadata[] = [
  {
    name: "id",
    dataType: "number",
    postgresType: "integer",
    nullable: false,
    hasDefault: false,
  },
  {
    name: "name",
    dataType: "text",
    postgresType: "text",
    nullable: false,
    hasDefault: false,
  },
  {
    name: "qty",
    dataType: "number",
    postgresType: "integer",
    nullable: true,
    hasDefault: false,
  },
];

let seq = 0;
async function setup(rows: Item[]) {
  // Stock options: no autoIndex, no indexes (the quick-start setup)
  const collection = createCollection(
    localOnlyCollectionOptions<Item, number>({
      id: `live-${++seq}`,
      getKey: (r) => r.id,
      initialData: rows,
    }),
  );
  const adapter = createTanStackDBAdapter({ collection, columns: COLUMNS });
  await adapter.init();
  return { collection, adapter };
}

/** Collect states; `next()` resolves with the next settled (non-loading) state. */
function watch(handle: LiveQueryHandle) {
  const settled: LiveQueryState[] = [];
  const waiters: ((s: LiveQueryState) => void)[] = [];
  handle.subscribe((s) => {
    if (s.loading) return;
    const w = waiters.shift();
    if (w) w(s);
    else settled.push(s);
  });
  return {
    next: () =>
      new Promise<LiveQueryState>((resolve, reject) => {
        const queued = settled.shift();
        if (queued) return resolve(queued);
        const t = setTimeout(
          () => reject(new Error("no state within 2s")),
          2000,
        );
        waiters.push((s) => {
          clearTimeout(t);
          resolve(s);
        });
      }),
  };
}

const names = (s: LiveQueryState) => s.rows.map((r) => r.name);

describe("#53 pagination on a collection without indexes", () => {
  const rows = [1, 2, 3, 4, 5, 6].map((id) => ({
    id,
    name: `n${id}`,
    qty: id,
  }));

  it("a page larger than the data doesn't throw", async () => {
    const { adapter } = await setup(rows);
    const w = watch(adapter.createLiveQuery({ page: 0, pageSize: 25 }));
    const s = await w.next();
    expect(s.error).toBeNull();
    expect(s.rows).toHaveLength(6);
  });

  it("partial last page and pages past the end", async () => {
    const { adapter } = await setup(rows);
    const last = await watch(
      adapter.createLiveQuery({
        sorting: [{ column: "id", direction: "asc" }],
        page: 1,
        pageSize: 4,
      }),
    ).next();
    expect(names(last)).toEqual(["n5", "n6"]);
    const past = await watch(
      adapter.createLiveQuery({ page: 9, pageSize: 4 }),
    ).next();
    expect(past.rows).toEqual([]);
    expect(past.error).toBeNull();
  });

  it("paged group summaries don't throw", async () => {
    const { adapter } = await setup(rows);
    const s = await watch(
      adapter.createLiveGroupSummary({
        grouping: [{ column: "qty" }],
        page: 0,
        pageSize: 25,
      }),
    ).next();
    expect(s.error).toBeNull();
    expect(s.rows).toHaveLength(6);
  });
});

describe("live updates", () => {
  it("a sorted page re-sorts and re-slices when rows change", async () => {
    const { adapter, collection } = await setup([
      { id: 1, name: "b", qty: 2 },
      { id: 2, name: "d", qty: 4 },
      { id: 3, name: "f", qty: 6 },
    ]);
    const w = watch(
      adapter.createLiveQuery({
        sorting: [{ column: "name", direction: "asc" }],
        page: 0,
        pageSize: 2,
      }),
    );
    expect(names(await w.next())).toEqual(["b", "d"]);

    collection.insert({ id: 4, name: "a", qty: 1 });
    expect(names(await w.next())).toEqual(["a", "b"]);

    collection.delete(4);
    expect(names(await w.next())).toEqual(["b", "d"]);
  });

  it("a filtered query picks up rows that start matching", async () => {
    const { adapter, collection } = await setup([{ id: 1, name: "x", qty: 1 }]);
    const w = watch(
      adapter.createLiveQuery({
        filters: [
          { id: "f", field: "qty", operator: "greater_than", value: "5" },
        ],
      }),
    );
    expect((await w.next()).rows).toEqual([]);

    collection.update(1, (draft) => {
      draft.qty = 10;
    });
    expect(names(await w.next())).toEqual(["x"]);
  });

  it("group summaries update counts live", async () => {
    const { adapter, collection } = await setup([
      { id: 1, name: "a", qty: 1 },
      { id: 2, name: "a", qty: 2 },
    ]);
    const w = watch(
      adapter.createLiveGroupSummary({ grouping: [{ column: "name" }] }),
    );
    expect((await w.next()).rows).toEqual([{ name: "a", _count: 2 }]);

    collection.insert({ id: 3, name: "b", qty: null });
    expect((await w.next()).rows).toEqual([
      { name: "a", _count: 2 },
      { name: "b", _count: 1 },
    ]);
  });

  it("update() switches to the new descriptor", async () => {
    const { adapter } = await setup([
      { id: 1, name: "a", qty: 1 },
      { id: 2, name: "b", qty: 2 },
    ]);
    const handle = adapter.createLiveQuery({});
    const w = watch(handle);
    expect((await w.next()).rows).toHaveLength(2);
    await handle.update({
      filters: [{ id: "f", field: "name", operator: "equals", value: "b" }],
    });
    expect(names(await w.next())).toEqual(["b"]);
  });
});

describe("row shape and errors", () => {
  it("rows don't carry TanStack DB's virtual properties", async () => {
    const { adapter } = await setup([{ id: 1, name: "a", qty: null }]);
    const s = await watch(adapter.createLiveQuery({})).next();
    expect(s.rows).toEqual([{ id: 1, name: "a", qty: null }]);
  });

  it("invalid input is reported as state.error with its message", async () => {
    const { adapter } = await setup([{ id: 1, name: "a", qty: 1 }]);
    const bad = await watch(
      adapter.createLiveQuery({
        filters: [{ id: "f", field: "qty", operator: "equals", value: "abc" }],
      }),
    ).next();
    expect(bad.error?.message).toMatch(/Invalid number for column "qty"/);

    const unknown = await watch(
      adapter.createLiveQuery({
        sorting: [{ column: "nope", direction: "asc" }],
      }),
    ).next();
    expect(unknown.error?.message).toMatch(/not in the allowed columns/);
  });

  it("executeCount rejects unknown filter columns", async () => {
    const { adapter } = await setup([{ id: 1, name: "a", qty: 1 }]);
    await expect(
      adapter.executeCount({
        filters: [{ id: "f", field: "nope", operator: "equals", value: "x" }],
      }),
    ).rejects.toThrow(/not in the allowed columns/);
  });
});

describe("emissions", () => {
  it("the first result is delivered once", async () => {
    const { adapter } = await setup([{ id: 1, name: "a", qty: 1 }]);
    const states: LiveQueryState[] = [];
    const handle = adapter.createLiveQuery({});
    handle.subscribe((s) => {
      if (!s.loading) states.push(s);
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(states).toHaveLength(1);

    const empty: LiveQueryState[] = [];
    adapter
      .createLiveQuery({
        filters: [{ id: "f", field: "name", operator: "equals", value: "zzz" }],
      })
      .subscribe((s) => {
        if (!s.loading) empty.push(s);
      });
    await new Promise((r) => setTimeout(r, 50));
    expect(empty).toHaveLength(1);
    expect(empty[0].rows).toEqual([]);
  });
});

describe("contract (#58)", () => {
  it("fields carry GridLite data types", async () => {
    const { adapter } = await setup([{ id: 1, name: "a", qty: 1 }]);
    const s = await watch(adapter.createLiveQuery({})).next();
    expect(s.fields).toEqual([
      { name: "id", dataType: "number" },
      { name: "name", dataType: "text" },
      { name: "qty", dataType: "number" },
    ]);
  });

  it("init() rejects when there are no columns", async () => {
    const collection = createCollection(
      localOnlyCollectionOptions<Item, number>({
        id: `live-${++seq}`,
        getKey: (r) => r.id,
        initialData: [],
      }),
    );
    await expect(
      createTanStackDBAdapter({ collection, columns: [] }).init(),
    ).rejects.toThrow(/no columns/);
  });
});

describe("#64 blocks over one result share a live collection", () => {
  const rows = [1, 2, 3, 4, 5, 6].map((id) => ({
    id,
    name: `n${id}`,
    qty: id % 2,
  }));
  const SORT = [
    { column: "qty", direction: "asc" as const },
    { column: "id", direction: "asc" as const },
  ];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const shared = (adapter: unknown) => (adapter as any).sources.size as number;

  it("blocks with the same filters and sort share one source; it's released with the last", async () => {
    const { adapter } = await setup(rows);
    const b0 = adapter.createLiveQuery({ sorting: SORT, page: 0, pageSize: 2 });
    const b1 = adapter.createLiveQuery({ sorting: SORT, page: 1, pageSize: 2 });
    expect(names(await watch(b0).next())).toEqual(["n2", "n4"]);
    expect(names(await watch(b1).next())).toEqual(["n6", "n1"]);
    expect(shared(adapter)).toBe(1);

    const other = adapter.createLiveQuery({
      filters: [{ id: "f", field: "qty", operator: "equals", value: 1 }],
      sorting: SORT,
      page: 0,
      pageSize: 2,
    });
    expect(names(await watch(other).next())).toEqual(["n1", "n3"]);
    expect(shared(adapter)).toBe(2);

    await b0.destroy();
    expect(shared(adapter)).toBe(2);
    await b1.destroy();
    await other.destroy();
    expect(shared(adapter)).toBe(0);
  });

  it("a write shifts rows across block boundaries in every block", async () => {
    const { adapter, collection } = await setup(rows);
    const w0 = watch(
      adapter.createLiveQuery({ sorting: SORT, page: 0, pageSize: 2 }),
    );
    const w1 = watch(
      adapter.createLiveQuery({ sorting: SORT, page: 1, pageSize: 2 }),
    );
    await w0.next();
    await w1.next();
    collection.insert({ id: 0, name: "n0", qty: 0 });
    expect(names(await w0.next())).toEqual(["n0", "n2"]);
    expect(names(await w1.next())).toEqual(["n4", "n6"]);
  });

  it("filtered blocks follow rows leaving the filter", async () => {
    const { adapter, collection } = await setup(rows);
    const filters = [
      { id: "f", field: "qty", operator: "equals" as const, value: 1 },
    ];
    const w0 = watch(
      adapter.createLiveQuery({ filters, sorting: SORT, page: 0, pageSize: 2 }),
    );
    const w1 = watch(
      adapter.createLiveQuery({ filters, sorting: SORT, page: 1, pageSize: 2 }),
    );
    expect(names(await w0.next())).toEqual(["n1", "n3"]);
    expect(names(await w1.next())).toEqual(["n5"]);
    collection.update(1, (d) => {
      d.qty = 0;
    });
    expect(names(await w0.next())).toEqual(["n3", "n5"]);
    expect(names(await w1.next())).toEqual([]);
  });

  it("update() moves a handle to another source and releases the old one", async () => {
    const { adapter } = await setup(rows);
    const h = adapter.createLiveQuery({ sorting: SORT, page: 0, pageSize: 2 });
    const w = watch(h);
    await w.next();
    await h.update({
      sorting: [{ column: "id", direction: "desc" }],
      page: 0,
      pageSize: 2,
    });
    expect(names(await w.next())).toEqual(["n6", "n5"]);
    expect(shared(adapter)).toBe(1);
    await h.destroy();
    expect(shared(adapter)).toBe(0);
  });
});
