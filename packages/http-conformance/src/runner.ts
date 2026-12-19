/**
 * Check a server against the GridLite wire protocol (#70): every conformance
 * case through the HTTP adapter, compared with `expected.json`, then the
 * protocol checks. The server must serve the fixture (`fixture.sql`).
 */
import { isDeepStrictEqual } from "node:util";
import { createHttpQueryClient } from "@shotleybuilder/gridlite-adapter-http";
import { CASES } from "./cases.js";
import { ROWS } from "./data.js";
import { asJson, loadExpected, type ExpectedFile } from "./expected.js";
import { runProtocolChecks, type CheckResult } from "./protocol-checks.js";
import { comparable, runCase, type Case } from "./run.js";

export interface ConformanceOptions {
  /** The protocol base URL serving the fixture table. */
  baseUrl: string;
  /** Extra request headers, e.g. Authorization. */
  headers?: Record<string, string>;
  /** Defaults to `globalThis.fetch`. */
  fetch?: typeof fetch;
  /** Defaults to the shipped `expected.json`. */
  expected?: ExpectedFile;
}

export interface ConformanceReport {
  cases: CheckResult[];
  protocol: CheckResult[];
  passed: number;
  failed: number;
}

/**
 * The smallest page-size cap a server may run the suite with: the fixture
 * must fit in one page, and no case may ask for more than the cap.
 */
export const MIN_CAP = Math.max(
  ROWS.length,
  ...CASES.map((c) =>
    "q" in c && "pageSize" in c.q && typeof c.q.pageSize === "number"
      ? c.q.pageSize
      : 0,
  ),
);

/**
 * A capped server rejects a flat query with no pageSize, so on one each such
 * case asks for the first page of `cap` rows. That changes no result while
 * the cap holds the whole fixture.
 */
export function forCap(c: Case, cap: number | null): Case {
  if (cap === null || c.kind !== "flat" || c.q.pageSize != null) return c;
  return { ...c, q: { ...c.q, page: 0, pageSize: cap } };
}

export async function runConformance(
  options: ConformanceOptions,
): Promise<ConformanceReport> {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const headers = options.headers ?? {};
  const base = options.fetch ?? globalThis.fetch;
  const fetchFn: typeof fetch = (input, init) =>
    base(input, {
      ...init,
      headers: { ...(init?.headers as Record<string, string>), ...headers },
    });
  const expected = options.expected ?? (await loadExpected());

  const adapter = createHttpQueryClient({
    baseUrl,
    fetch: fetchFn,
    cacheSize: 0,
  });
  await adapter.init();
  const cap = adapter.getMaxPageSize();

  const cases: CheckResult[] = [];
  if (cap !== null && cap < MIN_CAP) {
    cases.push({
      name: "setup",
      ok: false,
      detail: `maxPageSize ${cap} is below ${MIN_CAP}, the largest page the cases need; raise it for the conformance run`,
    });
  } else {
    for (const c of CASES) {
      const name = `${c.kind}: ${c.name}`;
      const want = expected.cases[c.name];
      if (want === undefined) {
        cases.push({
          name,
          ok: false,
          detail: "not in expected.json (regenerate it)",
        });
        continue;
      }
      const got = asJson(comparable(await runCase(adapter, forCap(c, cap))));
      cases.push(
        isDeepStrictEqual(got, want)
          ? { name, ok: true }
          : {
              name,
              ok: false,
              detail: `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
            },
      );
    }
  }
  adapter.destroy();

  const protocol = await runProtocolChecks({
    baseUrl,
    fetch: fetchFn,
    headers,
  });
  const all = [...cases, ...protocol];
  const failed = all.filter((r) => !r.ok).length;
  return { cases, protocol, passed: all.length - failed, failed };
}
