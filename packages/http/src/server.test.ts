import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { live } from "@electric-sql/pglite/live";
import {
  createPGLiteAdapter,
  type PGliteWithLive,
} from "@shotleybuilder/gridlite-adapter-pglite";
import type { QueryAdapter } from "@shotleybuilder/svelte-gridlite-kit/adapter";
import { createGridLiteHandler, type ServedAdapter } from "./server.js";
import { encodeDescriptor } from "./protocol.js";

let db: PGliteWithLive;
let adapter: QueryAdapter;

beforeAll(async () => {
  db = (await PGlite.create({
    extensions: { live },
  })) as unknown as PGliteWithLive;
  await db.query(
    `CREATE TABLE emp (id INTEGER PRIMARY KEY, dept TEXT, salary NUMERIC(10,2), hired DATE)`,
  );
  for (let i = 1; i <= 12; i++) {
    await db.query(`INSERT INTO emp VALUES ($1, $2, $3, $4)`, [
      i,
      `d${i % 8}`, // 8 groups
      i * 1000 + 0.5,
      `2020-01-${String(i).padStart(2, "0")}`,
    ]);
  }
  adapter = createPGLiteAdapter({ db, table: "emp" });
  await adapter.init();
});

afterAll(async () => {
  adapter?.destroy();
  await db?.close();
});

const BASE = "http://app.test/api/grid/emp";

function get(
  handler: (r: Request) => Promise<Response>,
  kind: string,
  descriptor?: unknown,
  headers: Record<string, string> = {},
) {
  const q =
    descriptor === undefined ? "" : `?d=${encodeDescriptor(descriptor)}`;
  return handler(new Request(`${BASE}/${kind}${q}`, { headers }));
}

const open = () =>
  createGridLiteHandler(adapter, { maxPageSize: null, dataVersion: "v1" });
const capped = () =>
  createGridLiteHandler(adapter, { maxPageSize: 5, dataVersion: "v1" });

describe("every kind answers", () => {
  it("introspect", async () => {
    const res = await get(open(), "introspect");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.allowedColumns).toEqual(["id", "dept", "salary", "hired"]);
    expect(body.columns.map((c: { name: string }) => c.name)).toEqual(
      body.allowedColumns,
    );
    expect(body.maxPageSize).toBeNull();
  });

  it("flat, with values encoded", async () => {
    const res = await get(open(), "flat", {
      sorting: [{ column: "id", direction: "asc" }],
      page: 0,
      pageSize: 2,
    });
    const body = await res.json();
    expect(body.rows).toEqual([
      { id: 1, dept: "d1", salary: 1000.5, hired: "2020-01-01T00:00:00.000Z" },
      { id: 2, dept: "d2", salary: 2000.5, hired: "2020-01-02T00:00:00.000Z" },
    ]);
    expect(
      body.fields.find((f: { name: string }) => f.name === "salary").dataType,
    ).toBe("number");
    expect(body.truncated).toBeUndefined();
  });

  it("count, groupSummary, groupCount, groupDetail, distinct, range", async () => {
    const h = open();
    const grouping = [{ column: "dept" }];
    expect(
      await (await get(h, "count", { globalSearch: "d1" })).json(),
    ).toEqual({ count: 2 }); // ids 1 and 9
    const summary = await (
      await get(h, "groupSummary", {
        grouping,
        sorting: [{ column: "dept", direction: "asc" }],
      })
    ).json();
    expect(summary.rows[0]).toEqual({ dept: "d0", _count: 1 });
    expect(await (await get(h, "groupCount", { grouping })).json()).toEqual({
      count: 8,
    });
    const detail = await (
      await get(h, "groupDetail", {
        groupValues: [{ column: "dept", value: "d1" }],
      })
    ).json();
    expect(detail.rows.map((r: { id: number }) => r.id).sort()).toEqual([1, 9]);
    expect(
      (await (await get(h, "distinct", { column: "dept" })).json()).values,
    ).toHaveLength(8);
    expect(await (await get(h, "range", { column: "salary" })).json()).toEqual({
      min: 1000.5,
      max: 12000.5,
    });
    expect(await (await get(h, "range", { column: "dept" })).json()).toBeNull();
  });
});

describe("caching", () => {
  const d = { page: 0, pageSize: 3 };

  it("sends ETag, Cache-Control and Vary", async () => {
    const res = await get(open(), "flat", d);
    expect(res.headers.get("etag")).toMatch(/^"v1-[0-9a-f]{16}"$/);
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    expect(res.headers.get("vary")).toBe("Cookie, Authorization");
  });

  it("the ETag is stable for equal d and changes with the data version or the query", async () => {
    const a = (await get(open(), "flat", d)).headers.get("etag");
    const b = (await get(open(), "flat", { pageSize: 3, page: 0 })).headers.get(
      "etag",
    );
    const v2 = createGridLiteHandler(adapter, {
      maxPageSize: null,
      dataVersion: async () => "v2",
    });
    const c = (await get(v2, "flat", d)).headers.get("etag");
    const other = (await get(open(), "count", d)).headers.get("etag");
    expect(a).toBe(b);
    expect(c).toMatch(/^"v2-/);
    expect(c!.slice(4)).toBe(a!.slice(4));
    expect(other).not.toBe(a);
  });

  it("If-None-Match gives 304 with no body", async () => {
    const h = open();
    const etag = (await get(h, "flat", d)).headers.get("etag")!;
    const res = await get(h, "flat", d, {
      "if-none-match": `"other", ${etag}`,
    });
    expect(res.status).toBe(304);
    expect(await res.text()).toBe("");
    expect(res.headers.get("etag")).toBe(etag);
    expect(
      (await get(h, "flat", d, { "if-none-match": '"stale"' })).status,
    ).toBe(200);
  });
});

describe("errors", () => {
  async function error(res: Response) {
    return { status: res.status, ...(await res.json()).error };
  }

  it("unknown kind is 404", async () => {
    expect((await get(open(), "rows", {})).status).toBe(404);
  });

  it("only GET", async () => {
    const res = await open()(
      new Request(`${BASE}/flat`, { method: "POST", body: "{}" }),
    );
    expect(res.status).toBe(405);
  });

  it("bad base64 or JSON is invalid_descriptor", async () => {
    const h = open();
    for (const d of ["a+b", btoa("{nope").replace(/=+$/, ""), ""]) {
      const res = await h(
        new Request(`${BASE}/flat?d=${encodeURIComponent(d)}`),
      );
      expect(await error(res)).toMatchObject({
        status: 400,
        code: "invalid_descriptor",
      });
    }
  });

  it("missing grouping, groupValues or column is invalid_descriptor", async () => {
    const h = open();
    for (const kind of [
      "groupSummary",
      "groupCount",
      "groupDetail",
      "distinct",
      "range",
    ]) {
      expect(await error(await get(h, kind, {}))).toMatchObject({
        status: 400,
        code: "invalid_descriptor",
      });
    }
  });

  it("adapter errors keep their codes", async () => {
    const h = open();
    expect(
      await error(
        await get(h, "flat", {
          sorting: [{ column: "nope", direction: "asc" }],
        }),
      ),
    ).toMatchObject({
      status: 400,
      code: "unknown_column",
    });
    expect(
      await error(
        await get(h, "count", {
          filters: [
            { id: "x", field: "dept", operator: "sounds_like", value: "a" },
          ],
        }),
      ),
    ).toMatchObject({ code: "unknown_operator" });
    expect(
      await error(
        await get(h, "flat", {
          filters: [
            {
              id: "x",
              field: "salary",
              operator: "greater_than",
              value: "abc",
            },
          ],
        }),
      ),
    ).toMatchObject({ code: "invalid_descriptor" });
    expect(
      await error(await get(h, "flat", { page: -1, pageSize: 2 })),
    ).toMatchObject({ code: "invalid_descriptor" });
  });

  it("an uncoded error is 500 internal, without its message", async () => {
    const broken = {
      ...adapter,
      executeCount: async () => {
        throw new Error("secret detail");
      },
    } as ServedAdapter;
    const res = await get(
      createGridLiteHandler(broken, { maxPageSize: null, dataVersion: "v" }),
      "count",
      {},
    );
    expect(await error(res)).toEqual({
      status: 500,
      code: "internal",
      message: "Internal error",
    });
  });
});

describe("a capped server (maxPageSize 5)", () => {
  it("introspect reports the cap", async () => {
    expect((await (await get(capped(), "introspect")).json()).maxPageSize).toBe(
      5,
    );
  });

  it("flat: over the cap, or with no pageSize, is page_size_too_large", async () => {
    const h = capped();
    for (const d of [{ page: 0, pageSize: 6 }, {}]) {
      const res = await get(h, "flat", d);
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("page_size_too_large");
    }
    expect(
      (await (await get(h, "flat", { page: 0, pageSize: 5 })).json()).rows,
    ).toHaveLength(5);
  });

  it("groupSummary over the cap is rejected; without pageSize it is truncated", async () => {
    const h = capped();
    const grouping = [{ column: "dept" }];
    expect(
      (await get(h, "groupSummary", { grouping, page: 0, pageSize: 6 })).status,
    ).toBe(400);
    const body = await (await get(h, "groupSummary", { grouping })).json();
    expect(body.rows).toHaveLength(5);
    expect(body.truncated).toBe(true);
    const paged = await (
      await get(h, "groupSummary", { grouping, page: 0, pageSize: 5 })
    ).json();
    expect(paged.truncated).toBeUndefined();
  });

  it("groupDetail is truncated to the cap", async () => {
    await db.query(`UPDATE emp SET dept = 'big' WHERE id <= 7`);
    try {
      const body = await (
        await get(capped(), "groupDetail", {
          groupValues: [{ column: "dept", value: "big" }],
        })
      ).json();
      expect(body.rows).toHaveLength(5);
      expect(body.truncated).toBe(true);
    } finally {
      await db.query(`UPDATE emp SET dept = 'd' || (id % 8)`);
    }
  });
});
