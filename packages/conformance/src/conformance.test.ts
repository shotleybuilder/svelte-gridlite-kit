/**
 * Cross-adapter conformance (#56, #70): every case runs through PGLite (the
 * reference), TanStack DB, and the HTTP adapter talking to the reference
 * handler over PGLite, and the results must match.
 *
 * KNOWN_DIFFERENCES lists cases where an adapter is allowed to differ. Each
 * entry asserts that it *does* differ, so a stale entry fails and gets
 * removed rather than hiding a regression.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { QueryAdapter } from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type { PGliteWithLive } from "@shotleybuilder/gridlite-adapter-pglite";
import {
  createHttpQueryClient,
  type HttpQueryAdapter,
} from "@shotleybuilder/gridlite-adapter-http";
import { createGridLiteHandler } from "@shotleybuilder/gridlite-adapter-http/server";
import {
  CASES,
  comparable,
  runCase,
  type RunnableAdapter,
} from "@shotleybuilder/gridlite-http-conformance";
import { createPGLite, createTanStack } from "./fixture.js";

type Leg = "TanStack DB" | "HTTP";

/** Adapter → case name → why it may differ (and the issue tracking it). */
const KNOWN_DIFFERENCES: Record<Leg, Record<string, string>> = {
  "TanStack DB": {},
  HTTP: {},
};

let pg: QueryAdapter;
let db: PGliteWithLive;
let ts: QueryAdapter;
let http: HttpQueryAdapter;

/** The HTTP adapter, its fetch answered in process by the reference handler. */
async function createHttp(reference: QueryAdapter): Promise<HttpQueryAdapter> {
  const handler = createGridLiteHandler(reference, {
    maxPageSize: null,
    dataVersion: "1",
  });
  const adapter = createHttpQueryClient({
    baseUrl: "http://conformance.local/grid",
    fetch: async (input, init) => handler(new Request(String(input), init)),
    cacheSize: 0,
  });
  await adapter.init();
  return adapter;
}

beforeAll(async () => {
  ({ adapter: pg, db } = await createPGLite());
  ts = await createTanStack();
  http = await createHttp(pg);
});

afterAll(async () => {
  http?.destroy();
  pg?.destroy();
  ts?.destroy();
  await db?.close();
});

const legs: [Leg, () => RunnableAdapter][] = [
  ["TanStack DB", () => ts],
  ["HTTP", () => http],
];

for (const [leg, adapter] of legs) {
  describe(`conformance: ${leg} matches PGLite`, () => {
    for (const c of CASES) {
      const known = KNOWN_DIFFERENCES[leg][c.name];
      it(`${c.kind}: ${c.name}${known ? " (known difference)" : ""}`, async () => {
        const expected = comparable(await runCase(pg, c));
        const actual = comparable(await runCase(adapter(), c));
        if (known) {
          expect(
            actual,
            `listed as a known difference (${known}) but the adapters agree`,
          ).not.toEqual(expected);
        } else {
          expect(actual).toEqual(expected);
        }
      });
    }

    it("every known difference names a real case", () => {
      const names = new Set(CASES.map((c) => c.name));
      expect(
        Object.keys(KNOWN_DIFFERENCES[leg]).filter((n) => !names.has(n)),
      ).toEqual([]);
    });
  });
}

describe("conformance: the reference's rejections", () => {
  // The code each invalid-input case must get, so agreement can't hide a
  // case that every adapter accepts (#70).
  const EXPECTED_CODES: Record<string, string> = {
    "unknown filter column": "unknown_column",
    "unknown sort column": "unknown_column",
    "distinct unknown column": "unknown_column",
    "range unknown column": "unknown_column",
    "unknown grouping column": "unknown_column",
    "unknown filter operator": "unknown_operator",
    "number filter with a non-numeric value": "invalid_descriptor",
    "negative page": "invalid_descriptor",
  };

  for (const [name, code] of Object.entries(EXPECTED_CODES)) {
    it(`rejects "${name}" with ${code}`, async () => {
      const c = CASES.find((x) => x.name === name);
      expect(c, `no case named "${name}"`).toBeDefined();
      const o = await runCase(pg, c!);
      expect(o.ok ? "accepted" : o.code).toBe(code);
    });
  }

  it("every rejection in the suite carries a code", async () => {
    const uncoded: string[] = [];
    for (const c of CASES) {
      const o = await runCase(pg, c);
      if (!o.ok && o.code === null) uncoded.push(`${c.name}: ${o.error}`);
    }
    expect(uncoded).toEqual([]);
  });
});
