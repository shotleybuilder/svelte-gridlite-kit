/**
 * The runner package's generated files (#70): `expected.json` (every case's
 * outcome on PGLite) and `fixture.sql`. They fail this test when stale;
 * `pnpm --filter gridlite-conformance generate` rewrites them.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { QueryAdapter } from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type { PGliteWithLive } from "@shotleybuilder/gridlite-adapter-pglite";
import {
  CASES,
  TABLE,
  asJson,
  comparable,
  fixtureSql,
  runCase,
  type ExpectedFile,
} from "@shotleybuilder/gridlite-http-conformance";
import { createPGLite, ROWS } from "./fixture.js";

const RUNNER = path.resolve(__dirname, "../../http-conformance");
const EXPECTED = path.join(RUNNER, "expected.json");
const FIXTURE = path.join(RUNNER, "fixture.sql");
const UPDATE = process.env.UPDATE_EXPECTED === "1";

let pg: QueryAdapter;
let db: PGliteWithLive;

beforeAll(async () => {
  ({ adapter: pg, db } = await createPGLite());
});

afterAll(async () => {
  pg?.destroy();
  await db?.close();
});

async function generate(): Promise<ExpectedFile> {
  const cases: ExpectedFile["cases"] = {};
  for (const c of CASES) {
    if (c.name in cases) throw new Error(`Duplicate case name: ${c.name}`);
    cases[c.name] = asJson(comparable(await runCase(pg, c)));
  }
  return { version: 1, table: TABLE, cases };
}

async function readOrNull(file: string): Promise<string | null> {
  return readFile(file, "utf8").catch(() => null);
}

describe("runner files", () => {
  it("expected.json matches PGLite", async () => {
    const text = JSON.stringify(await generate(), null, 2) + "\n";
    if (UPDATE) await writeFile(EXPECTED, text);
    expect(
      await readOrNull(EXPECTED),
      "stale: run `pnpm --filter gridlite-conformance generate`",
    ).toBe(text);
  });

  it("fixture.sql matches the fixture", async () => {
    const sql = fixtureSql();
    if (UPDATE) await writeFile(FIXTURE, sql);
    expect(
      await readOrNull(FIXTURE),
      "stale: run `pnpm --filter gridlite-conformance generate`",
    ).toBe(sql);
  });

  it("fixture.sql loads into Postgres and gives the fixture's rows back", async () => {
    const res = await db.query<Record<string, unknown>>(
      `SELECT * FROM ${TABLE} ORDER BY id`,
    );
    const rows = res.rows.map((r) => ({
      ...r,
      hired:
        r.hired instanceof Date ? r.hired.toISOString().slice(0, 10) : r.hired,
    }));
    expect(rows).toEqual(ROWS);
  });
});
