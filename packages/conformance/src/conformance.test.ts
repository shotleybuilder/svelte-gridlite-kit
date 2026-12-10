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

/** Errors only need to agree that the input was rejected, not on the wording. */
function comparable(o: Outcome): unknown {
  return o.ok ? o : { ok: false };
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

  it("every known difference names a real case", () => {
    const names = new Set(CASES.map((c) => c.name));
    expect(Object.keys(KNOWN_DIFFERENCES).filter((n) => !names.has(n))).toEqual(
      [],
    );
  });
});
