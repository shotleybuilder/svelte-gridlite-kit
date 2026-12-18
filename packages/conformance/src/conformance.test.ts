/**
 * Cross-adapter conformance (#56): every case runs through PGLite (the
 * reference) and TanStack DB, and the results must match.
 *
 * KNOWN_DIFFERENCES lists cases where the adapters are allowed to differ.
 * Each entry asserts that they *do* differ, so a stale entry fails and gets
 * removed rather than hiding a regression.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { QueryAdapter } from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type { PGliteWithLive } from "@shotleybuilder/gridlite-adapter-pglite";
import { createPGLite, createTanStack } from "./fixture.js";
import { CASES } from "./cases.js";
import { runCase, type Outcome } from "./run.js";

/** Case name → why the adapters may differ (and the issue tracking it). */
const KNOWN_DIFFERENCES: Record<string, string> = {};

let pg: QueryAdapter;
let db: PGliteWithLive;
let ts: QueryAdapter;

beforeAll(async () => {
  ({ adapter: pg, db } = await createPGLite());
  ts = await createTanStack();
});

afterAll(async () => {
  pg?.destroy();
  ts?.destroy();
  await db?.close();
});

/** Errors must agree on the code (#70), not on the wording. */
function comparable(o: Outcome): unknown {
  return o.ok ? o : { ok: false, code: o.code };
}

describe("conformance: TanStack DB matches PGLite", () => {
  for (const c of CASES) {
    const known = KNOWN_DIFFERENCES[c.name];
    it(`${c.kind}: ${c.name}${known ? " (known difference)" : ""}`, async () => {
      const expected = await runCase(pg, c);
      const actual = await runCase(ts, c);
      if (known) {
        expect(
          comparable(actual),
          `listed as a known difference (${known}) but the adapters agree`,
        ).not.toEqual(comparable(expected));
      } else {
        expect(comparable(actual)).toEqual(comparable(expected));
      }
    });
  }

  // The code each invalid-input case must get, so agreement can't hide a
  // case that both adapters accept (#70).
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

  it("every known difference names a real case", () => {
    const names = new Set(CASES.map((c) => c.name));
    expect(Object.keys(KNOWN_DIFFERENCES).filter((n) => !names.has(n))).toEqual(
      [],
    );
  });
});
