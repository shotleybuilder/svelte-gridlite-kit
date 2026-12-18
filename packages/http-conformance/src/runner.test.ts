/**
 * The runner against the reference handler on a real node:http server:
 * a correct server passes everything; broken ones fail the right checks.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { live } from "@electric-sql/pglite/live";
import {
  createPGLiteAdapter,
  type PGliteWithLive,
} from "@shotleybuilder/gridlite-adapter-pglite";
import type { QueryAdapter } from "@shotleybuilder/svelte-gridlite-kit/adapter";
import { createGridLiteHandler } from "@shotleybuilder/gridlite-adapter-http/server";
import { fixtureSql, TABLE } from "./data.js";
import { CASES } from "./cases.js";
import { MIN_CAP, forCap, runConformance } from "./runner.js";
import { main, parseArgs } from "./cli.js";

type Handler = (r: Request) => Promise<Response>;

let db: PGliteWithLive;
let adapter: QueryAdapter;
const servers: Server[] = [];

/** Serve a Fetch API handler on an ephemeral port; returns the base URL. */
async function serve(handler: Handler): Promise<string> {
  const server = createServer(async (req, res) => {
    const request = new Request(`http://127.0.0.1${req.url}`, {
      method: req.method,
      headers: req.headers as Record<string, string>,
    });
    const response = await handler(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/grid`;
}

beforeAll(async () => {
  db = (await PGlite.create({
    extensions: { live },
  })) as unknown as PGliteWithLive;
  await db.exec(fixtureSql());
  adapter = createPGLiteAdapter({ db, table: TABLE });
  await adapter.init();
});

afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  adapter?.destroy();
  await db?.close();
});

const reference = (maxPageSize: number | null = null) =>
  createGridLiteHandler(adapter, { maxPageSize, dataVersion: "1" });

function failures(report: Awaited<ReturnType<typeof runConformance>>) {
  return [...report.cases, ...report.protocol]
    .filter((r) => !r.ok)
    .map((r) => `${r.name}: ${r.detail}`);
}

describe("runConformance", () => {
  it("passes the reference handler, uncapped", async () => {
    const report = await runConformance({ baseUrl: await serve(reference()) });
    expect(failures(report)).toEqual([]);
    expect(report.cases).toHaveLength(CASES.length);
    expect(report.protocol.length).toBeGreaterThanOrEqual(8);
  });

  it("passes the reference handler capped at MIN_CAP", async () => {
    expect(MIN_CAP).toBe(25); // two cases ask for pageSize 25
    const report = await runConformance({
      baseUrl: await serve(reference(MIN_CAP)),
    });
    expect(failures(report)).toEqual([]);
  });

  it("reports a cap below the fixture as a setup failure", async () => {
    const report = await runConformance({
      baseUrl: await serve(reference(MIN_CAP - 1)),
    });
    expect(report.cases).toEqual([
      expect.objectContaining({ name: "setup", ok: false }),
    ]);
  });

  it("a server without an ETag fails the caching checks", async () => {
    const h = reference();
    const noEtag: Handler = async (req) => {
      const res = await h(new Request(req.url)); // drops If-None-Match too
      const headers = new Headers(res.headers);
      headers.delete("etag");
      return new Response(res.body, { status: res.status, headers });
    };
    const report = await runConformance({ baseUrl: await serve(noEtag) });
    const failed = failures(report);
    expect(failed.some((f) => f.startsWith("a query sends ETag"))).toBe(true);
    expect(failed.some((f) => f.startsWith("If-None-Match"))).toBe(true);
    expect(report.cases.every((c) => c.ok)).toBe(true);
  });

  it("a server that answers wrongly fails the case", async () => {
    const h = reference();
    const wrongCount: Handler = async (req) =>
      new URL(req.url).pathname.endsWith("/count")
        ? new Response(JSON.stringify({ count: 999 }), {
            headers: { "content-type": "application/json" },
          })
        : h(req);
    const report = await runConformance({ baseUrl: await serve(wrongCount) });
    const bad = report.cases.filter((c) => !c.ok);
    expect(bad.length).toBeGreaterThan(0);
    expect(bad.every((c) => c.name.startsWith("count:"))).toBe(true);
  });

  it("sends the given headers on every request", async () => {
    const h = reference();
    const seen = new Set<string | null>();
    const authed: Handler = async (req) => {
      seen.add(req.headers.get("authorization"));
      return req.headers.get("authorization") === "Bearer t"
        ? h(req)
        : new Response(
            JSON.stringify({ error: { code: "auth", message: "no" } }),
            { status: 401 },
          );
    };
    const report = await runConformance({
      baseUrl: await serve(authed),
      headers: { Authorization: "Bearer t" },
    });
    expect(failures(report)).toEqual([]);
    expect([...seen]).toEqual(["Bearer t"]);
  });
});

describe("forCap", () => {
  it("pages a flat case without pageSize, leaves the rest", () => {
    const flat = CASES.find((c) => c.kind === "flat" && c.q.pageSize == null)!;
    expect(forCap(flat, 50)).toMatchObject({ q: { page: 0, pageSize: 50 } });
    expect(forCap(flat, null)).toBe(flat);
    const count = CASES.find((c) => c.kind === "count")!;
    expect(forCap(count, 50)).toBe(count);
  });
});

describe("cli", () => {
  it("parses --base-url and repeated --header, with = or a space", () => {
    expect(
      parseArgs([
        "--base-url",
        "http://h/g",
        "--header",
        "Authorization: Bearer x",
        "--header=X-A: 1",
      ]),
    ).toEqual({
      baseUrl: "http://h/g",
      headers: { Authorization: "Bearer x", "X-A": "1" },
    });
    expect(parseArgs([])).toMatch(/^Usage/);
    expect(parseArgs(["--base-url", "u", "--header", "nocolon"])).toMatch(
      /Bad --header/,
    );
    expect(parseArgs(["--nope"])).toMatch(/Unknown argument/);
  });

  it("exits 0 on a passing server and prints each check", async () => {
    const lines: string[] = [];
    const code = await main(["--base-url", await serve(reference())], (s) =>
      lines.push(s),
    );
    expect(code).toBe(0);
    expect(lines.join("\n")).toMatch(/✓ flat: no filters/);
    expect(lines.join("\n")).toMatch(/0 failed$/);
  });

  it("exits 1 on failures, 2 on usage or an unreachable server", async () => {
    const h = reference();
    const broken: Handler = async (req) => {
      const res = await h(req);
      const headers = new Headers(res.headers);
      headers.delete("vary");
      return new Response(res.body, { status: res.status, headers });
    };
    const out = () => {};
    expect(await main(["--base-url", await serve(broken)], out)).toBe(1);
    expect(await main([], out)).toBe(2);
    expect(await main(["--base-url", "http://127.0.0.1:9/grid"], out)).toBe(2);
  });
});
