/**
 * Infinite scroll windows (#64): the grid reads a result as 100-row blocks,
 * each a separate paged live query. On a separate, larger fixture than the
 * main suite (whose cases depend on its exact rows):
 *
 * - blocks under a sort with ties, plus the rowKey tiebreak GridLite adds,
 *   tile the unpaged result exactly, on both adapters, in the same order;
 * - a write in one block shifts the next block's rows the same way on both.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { live } from "@electric-sql/pglite/live";
import { createCollection, localOnlyCollectionOptions } from "@tanstack/db";
import { createPGLiteAdapter } from "@shotleybuilder/gridlite-adapter-pglite";
import type { PGliteWithLive } from "@shotleybuilder/gridlite-adapter-pglite";
import { createTanStackDBAdapter } from "@shotleybuilder/gridlite-adapter-tanstack-db";
import type {
  LiveQueryHandle,
  LiveQueryState,
  QueryAdapter,
  QueryDescriptor,
} from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type { ColumnMetadata } from "@shotleybuilder/svelte-gridlite-kit/types";

interface Item {
  id: number;
  status: string;
  amount: number | null;
}

const N = 250;
const BLOCK = 100;
const STATUSES = ["open", "shipped", "paused"];
const rows: Item[] = Array.from({ length: N }, (_, i) => ({
  id: i + 1,
  status: STATUSES[(i * 7) % 3],
  amount: i % 11 === 0 ? null : (i * 37) % 50, // ties and NULLs
}));

const COLUMNS: ColumnMetadata[] = [
  {
    name: "id",
    dataType: "number",
    postgresType: "integer",
    nullable: false,
    hasDefault: false,
  },
  {
    name: "status",
    dataType: "text",
    postgresType: "text",
    nullable: false,
    hasDefault: false,
  },
  {
    name: "amount",
    dataType: "number",
    postgresType: "integer",
    nullable: true,
    hasDefault: false,
  },
];

let db: PGliteWithLive;
let pg: QueryAdapter;
let ts: QueryAdapter;
let collection: ReturnType<typeof makeCollection>;

function makeCollection() {
  return createCollection(
    localOnlyCollectionOptions<Item, number>({
      id: "window-items",
      getKey: (r) => r.id,
      initialData: rows.map((r) => ({ ...r })),
    }),
  );
}

beforeAll(async () => {
  db = (await PGlite.create({
    extensions: { live },
  })) as unknown as PGliteWithLive;
  await db.query(
    `CREATE TABLE items (id INTEGER PRIMARY KEY, status TEXT NOT NULL, amount INTEGER)`,
  );
  for (const r of rows)
    await db.query(`INSERT INTO items VALUES ($1, $2, $3)`, [
      r.id,
      r.status,
      r.amount,
    ]);
  pg = createPGLiteAdapter({ db, table: "items" });
  await pg.init();
  collection = makeCollection();
  ts = createTanStackDBAdapter({ collection, columns: COLUMNS });
  await ts.init();
});

afterAll(async () => {
  pg?.destroy();
  ts?.destroy();
  await db?.close();
});

/** Resolve with the next settled state; `skip` settled states are ignored first. */
function settled(h: LiveQueryHandle, skip = 0): Promise<LiveQueryState> {
  return new Promise((resolve, reject) => {
    let unsub: (() => void) | undefined;
    const t = setTimeout(() => reject(new Error("no state within 5s")), 5000);
    unsub = h.subscribe((s) => {
      if (s.loading) return;
      if (skip-- > 0) return;
      clearTimeout(t);
      queueMicrotask(() => unsub?.());
      resolve(s);
    });
  });
}

async function once(a: QueryAdapter, d: QueryDescriptor) {
  const h = a.createLiveQuery(d);
  const s = await settled(h);
  await h.destroy();
  expect(s.error).toBeNull();
  return s.rows.map((r) => Number(r.id));
}

const tiebroken = (column: string, direction: "asc" | "desc") => [
  { column, direction },
  { column: "id", direction: "asc" as const },
];

describe("#64 blocks tile the result", () => {
  for (const [column, direction] of [
    ["status", "asc"],
    ["amount", "desc"],
    ["amount", "asc"],
  ] as const) {
    it(`under a sort on ${column} ${direction} with ties (and NULLs)`, async () => {
      const sorting = tiebroken(column, direction);
      for (const a of [pg, ts]) {
        const whole = await once(a, { sorting });
        const blocks: number[] = [];
        for (let k = 0; k * BLOCK < N; k++)
          blocks.push(
            ...(await once(a, { sorting, page: k, pageSize: BLOCK })),
          );
        expect(blocks).toEqual(whole);
        expect(new Set(blocks).size).toBe(N);
      }
      expect(await once(ts, { sorting })).toEqual(await once(pg, { sorting }));
    });
  }

  it("under a filter and a search, last block partial", async () => {
    const d: QueryDescriptor = {
      filters: [
        { id: "f", field: "status", operator: "not_equals", value: "paused" },
      ],
      globalSearch: "1",
      sorting: tiebroken("amount", "asc"),
    };
    const whole = await once(pg, d);
    expect(whole.length).toBeGreaterThan(BLOCK);
    for (const k of [0, 1, 2])
      expect(await once(ts, { ...d, page: k, pageSize: BLOCK })).toEqual(
        whole.slice(k * BLOCK, (k + 1) * BLOCK),
      );
  });
});

describe("#64 live blocks follow writes the same way", () => {
  it("an insert into block 0 shifts block 1 by one row on both adapters", async () => {
    const sorting = tiebroken("id", "asc");
    const watch = async (a: QueryAdapter) => {
      const b1 = a.createLiveQuery({ sorting, page: 1, pageSize: BLOCK });
      const first = await settled(b1);
      return { b1, first: first.rows.map((r) => Number(r.id)) };
    };
    const p = await watch(pg);
    const t = await watch(ts);
    expect(t.first).toEqual(p.first);

    const pNext = settled(p.b1, 1); // skip the state subscribe replays
    const tNext = settled(t.b1, 1);
    await db.query(`INSERT INTO items VALUES (0, 'open', 1)`);
    collection.insert({ id: 0, status: "open", amount: 1 });
    const [pAfter, tAfter] = await Promise.all([pNext, tNext]);
    const ids = (s: LiveQueryState) => s.rows.map((r) => Number(r.id));
    expect(ids(pAfter)[0]).toBe(p.first[0] - 1);
    expect(ids(tAfter)).toEqual(ids(pAfter));

    const pDel = settled(p.b1, 1);
    const tDel = settled(t.b1, 1);
    await db.query(`DELETE FROM items WHERE id = 0`);
    collection.delete(0);
    const [pBack, tBack] = await Promise.all([pDel, tDel]);
    expect(ids(pBack)).toEqual(p.first);
    expect(ids(tBack)).toEqual(p.first);
    await p.b1.destroy();
    await t.b1.destroy();
  });
});
