import { describe, it, expect, vi } from "vitest";
import type {
  LiveHandle,
  LiveQueryState,
} from "@shotleybuilder/svelte-gridlite-kit/adapter";
import { GridLiteQueryError } from "@shotleybuilder/svelte-gridlite-kit/errors";
import { createHttpQueryClient } from "./adapter.js";
import { HttpAdapterError, decodeDescriptor } from "./protocol.js";

const COLUMNS = [
  {
    name: "id",
    dataType: "number",
    postgresType: "integer",
    nullable: false,
    hasDefault: false,
  },
  {
    name: "dept",
    dataType: "text",
    postgresType: "text",
    nullable: true,
    hasDefault: false,
  },
];

type Reply = { status?: number; body?: unknown; delay?: number };
type Route = (
  kind: string,
  d: Record<string, unknown> | null,
  init?: RequestInit,
) => Reply;

/** A fake server: records each request and answers from `route`. */
function fakeFetch(route: Route) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://x");
    calls.push({ url: String(input), init });
    const kind = url.pathname.split("/").pop()!;
    const d = url.searchParams.get("d");
    const r =
      kind === "introspect"
        ? {
            body: {
              columns: COLUMNS,
              allowedColumns: ["id", "dept"],
              maxPageSize: 50,
            },
          }
        : route(kind, d === null ? null : decodeDescriptor(d), init);
    if (r.delay) await new Promise((res) => setTimeout(res, r.delay));
    return new Response(JSON.stringify(r.body ?? null), {
      status: r.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  });
  return {
    fn: fn as unknown as typeof fetch,
    calls,
    queries: () => calls.filter((c) => !c.url.endsWith("/introspect")),
  };
}

const rowsOf = (n: number) => ({
  rows: [{ id: n, dept: "Eng" }],
  fields: [
    { name: "id", dataType: "number" },
    { name: "dept", dataType: "text" },
  ],
});

async function ready(route: Route, opts: { cacheSize?: number } = {}) {
  const f = fakeFetch(route);
  const adapter = createHttpQueryClient({
    baseUrl: "http://x/api/grid/",
    fetch: f.fn,
    ...opts,
  });
  await adapter.init();
  return { adapter, ...f };
}

function settled(handle: LiveHandle): Promise<LiveQueryState> {
  return new Promise((resolve) => {
    let unsub: (() => void) | undefined;
    let done = false;
    unsub = handle.subscribe((s) => {
      if (s.loading || done) return;
      done = true;
      queueMicrotask(() => unsub?.());
      resolve(s);
    });
    if (done) unsub();
  });
}

describe("init", () => {
  it("reads columns, allowlist and cap from introspect", async () => {
    const { adapter, calls } = await ready(() => ({}));
    expect(calls[0].url).toBe("http://x/api/grid/introspect");
    expect(await adapter.introspect()).toEqual(COLUMNS);
    expect(adapter.getAllowedColumns()).toEqual(["id", "dept"]);
    expect(adapter.getMaxPageSize()).toBe(50);
  });

  it("rejects when the server has no columns", async () => {
    const fetchFn = (async () =>
      new Response(
        JSON.stringify({ columns: [], allowedColumns: [], maxPageSize: null }),
      )) as typeof fetch;
    await expect(
      createHttpQueryClient({ baseUrl: "/g", fetch: fetchFn }).init(),
    ).rejects.toThrow(/no columns/);
  });

  it("requires a baseUrl", () => {
    expect(() => createHttpQueryClient({ baseUrl: "" })).toThrow(/baseUrl/);
  });
});

describe("requests", () => {
  it("sends the descriptor as d and maps each kind's body", async () => {
    const { adapter, queries } = await ready((kind, d) => {
      if (kind === "count" || kind === "groupCount")
        return { body: { count: 7 } };
      if (kind === "distinct") return { body: { values: [String(d!.column)] } };
      if (kind === "range") return { body: { min: 1, max: 9 } };
      return { body: rowsOf(1) };
    });
    expect(await adapter.executeCount({ globalSearch: "x" })).toBe(7);
    expect(
      await adapter.executeGroupCount({ grouping: [{ column: "dept" }] }),
    ).toBe(7);
    expect(await adapter.getDistinctValues("dept")).toEqual(["dept"]);
    expect(await adapter.getNumericRange("id")).toEqual({ min: 1, max: 9 });
    expect(
      (
        await settled(
          adapter.createLiveGroupSummary({ grouping: [{ column: "dept" }] }),
        )
      ).rows,
    ).toEqual(rowsOf(1).rows);
    expect(
      (
        await settled(
          adapter.createLiveGroupDetail({
            groupValues: [{ column: "dept", value: "Eng" }],
          }),
        )
      ).fields,
    ).toEqual(rowsOf(1).fields);
    const kinds = queries().map((c) =>
      new URL(c.url).pathname.split("/").pop(),
    );
    expect(kinds).toEqual([
      "count",
      "groupCount",
      "distinct",
      "range",
      "groupSummary",
      "groupDetail",
    ]);
    expect(queries()[0].init?.headers).toEqual({ accept: "application/json" });
  });

  it("dedupes equal requests in flight", async () => {
    const { adapter, queries } = await ready(() => ({
      body: { count: 3 },
      delay: 10,
    }));
    const [a, b] = await Promise.all([
      adapter.executeCount({ globalSearch: "x" }),
      adapter.executeCount({ globalSearch: "x" }),
    ]);
    expect([a, b]).toEqual([3, 3]);
    expect(queries()).toHaveLength(1);
  });

  it("serves repeats from the LRU and evicts the oldest", async () => {
    const { adapter, queries } = await ready(() => ({ body: { count: 1 } }), {
      cacheSize: 2,
    });
    await adapter.executeCount({ globalSearch: "a" });
    await adapter.executeCount({ globalSearch: "b" });
    await adapter.executeCount({ globalSearch: "a" }); // hit; a is now newest
    expect(queries()).toHaveLength(2);
    await adapter.executeCount({ globalSearch: "c" }); // evicts b
    await adapter.executeCount({ globalSearch: "a" }); // still cached
    expect(queries()).toHaveLength(3);
    await adapter.executeCount({ globalSearch: "b" }); // evicted: fetched again
    expect(queries()).toHaveLength(4);
  });

  it("cacheSize 0 turns the LRU off", async () => {
    const { adapter, queries } = await ready(() => ({ body: { count: 1 } }), {
      cacheSize: 0,
    });
    await adapter.executeCount({});
    await adapter.executeCount({});
    expect(queries()).toHaveLength(2);
  });

  it("refuses a descriptor too large for a URL without a request", async () => {
    const { adapter, queries } = await ready(() => ({ body: { count: 1 } }));
    await expect(
      adapter.executeCount({ globalSearch: "x".repeat(7000) }),
    ).rejects.toMatchObject({
      code: "descriptor_too_large",
    });
    const state = await settled(
      adapter.createLiveQuery({ globalSearch: "x".repeat(7000) }),
    );
    expect(state.error).toMatchObject({ code: "descriptor_too_large" });
    expect(queries()).toHaveLength(0);
  });
});

describe("live handles are single-shot", () => {
  it("emit loading, then the rows", async () => {
    const { adapter } = await ready(() => ({ body: rowsOf(1) }));
    const states: LiveQueryState[] = [];
    const handle = adapter.createLiveQuery({ pageSize: 10, page: 0 });
    handle.subscribe((s) => states.push(s));
    await settled(handle);
    expect(states[0].loading).toBe(true);
    expect(states.at(-1)).toMatchObject({
      loading: false,
      error: null,
      rows: rowsOf(1).rows,
    });
  });

  it("refresh refetches past the LRU with cache: no-cache", async () => {
    let n = 0;
    const { adapter, queries } = await ready(() => ({ body: rowsOf(++n) }));
    const handle = adapter.createLiveQuery({ pageSize: 10 });
    await settled(handle);
    await handle.refresh();
    const state = await settled(handle);
    expect(state.rows).toEqual(rowsOf(2).rows);
    expect(queries()).toHaveLength(2);
    expect(queries()[1].init?.cache).toBe("no-cache");
    expect(queries()[0].init?.cache).toBeUndefined();
  });

  it("update drops a response that arrives after a newer one", async () => {
    const { adapter } = await ready((_, d) =>
      d!.page === 0
        ? { body: rowsOf(0), delay: 40 }
        : { body: rowsOf(1), delay: 5 },
    );
    const handle = adapter.createLiveQuery({ page: 0, pageSize: 1 });
    const seen: unknown[] = [];
    handle.subscribe((s) => !s.loading && seen.push(s.rows));
    await handle.update({ page: 1, pageSize: 1 });
    await new Promise((r) => setTimeout(r, 60));
    expect(seen).toEqual([rowsOf(1).rows]);
  });

  it("destroy stops emissions", async () => {
    const { adapter } = await ready(() => ({ body: rowsOf(1), delay: 20 }));
    const handle = adapter.createLiveQuery({});
    const cb = vi.fn();
    handle.subscribe(cb);
    await handle.destroy();
    await new Promise((r) => setTimeout(r, 40));
    expect(cb).toHaveBeenCalledTimes(1); // only the initial loading state
  });
});

describe("errors", () => {
  it("a 400 body with a protocol code is a GridLiteQueryError", async () => {
    const { adapter } = await ready(() => ({
      status: 400,
      body: {
        error: {
          code: "unknown_column",
          message: 'Column "nope" is not allowed',
        },
      },
    }));
    const err = await adapter.executeCount({}).catch((e) => e);
    expect(err).toBeInstanceOf(GridLiteQueryError);
    expect(err).toMatchObject({
      code: "unknown_column",
      message: 'Column "nope" is not allowed',
    });
    const state = await settled(adapter.createLiveQuery({}));
    expect(state.error).toBeInstanceOf(GridLiteQueryError);
  });

  it("401 is an HttpAdapterError with the status", async () => {
    const { adapter } = await ready(() => ({
      status: 401,
      body: { error: { code: "auth", message: "Sign in" } },
    }));
    const err = await adapter.executeCount({}).catch((e) => e);
    expect(err).toBeInstanceOf(HttpAdapterError);
    expect(err).toMatchObject({
      status: 401,
      code: "auth",
      message: "Sign in",
    });
  });

  it("a 400 with an unknown code, or a 500 without a body, is an HttpAdapterError", async () => {
    const { adapter } = await ready((kind) =>
      kind === "count"
        ? { status: 400, body: { error: { code: "weird", message: "?" } } }
        : { status: 500, body: null },
    );
    await expect(adapter.executeCount({})).rejects.toBeInstanceOf(
      HttpAdapterError,
    );
    await expect(adapter.getDistinctValues("dept")).rejects.toMatchObject({
      status: 500,
    });
  });

  it("errors are not cached", async () => {
    let fail = true;
    const { adapter, queries } = await ready(() =>
      fail ? { status: 503 } : { body: { count: 2 } },
    );
    await expect(adapter.executeCount({})).rejects.toMatchObject({
      status: 503,
    });
    fail = false;
    expect(await adapter.executeCount({})).toBe(2);
    expect(queries()).toHaveLength(2);
  });
});
