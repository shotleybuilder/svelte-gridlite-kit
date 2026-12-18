/**
 * Checks of the wire protocol itself, beyond the query cases: introspect,
 * caching headers, ETag/304, and the error responses (#70). Each makes raw
 * requests, so it tests what a browser will see.
 */
import { encodeDescriptor } from "@shotleybuilder/gridlite-adapter-http";
import { COLUMNS } from "./data.js";

export interface CheckResult {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface CheckContext {
  baseUrl: string;
  fetch: typeof fetch;
  headers: Record<string, string>;
}

type Check = (ctx: CheckContext) => Promise<string | null>;

const BY_ID = {
  page: 0,
  pageSize: 2,
  sorting: [{ column: "id", direction: "asc" }],
};

function url(
  ctx: CheckContext,
  kind: string,
  descriptor?: unknown,
  rawD?: string,
): string {
  const d =
    rawD ??
    (descriptor === undefined ? undefined : encodeDescriptor(descriptor));
  return `${ctx.baseUrl}/${kind}${d === undefined ? "" : `?d=${d}`}`;
}

function get(
  ctx: CheckContext,
  target: string,
  extra: Record<string, string> = {},
) {
  return ctx.fetch(target, {
    headers: { accept: "application/json", ...ctx.headers, ...extra },
  });
}

async function errorCode(res: Response): Promise<string | null> {
  const body = (await res.json().catch(() => null)) as {
    error?: { code?: unknown };
  } | null;
  return typeof body?.error?.code === "string" ? body.error.code : null;
}

function tokens(header: string | null): string[] {
  return (header ?? "").split(",").map((t) => t.trim().toLowerCase());
}

async function introspect(ctx: CheckContext) {
  const res = await get(ctx, url(ctx, "introspect"));
  if (res.status !== 200) throw new Error(`introspect returned ${res.status}`);
  return (await res.json()) as {
    columns?: { name: string; dataType: string }[];
    allowedColumns?: string[];
    maxPageSize?: number | null;
  };
}

const CHECKS: Record<string, Check> = {
  "introspect lists the fixture's columns and types": async (ctx) => {
    const body = await introspect(ctx);
    const got = new Map((body.columns ?? []).map((c) => [c.name, c.dataType]));
    const wrong = COLUMNS.filter((c) => got.get(c.name) !== c.dataType).map(
      (c) => `${c.name}: ${got.get(c.name) ?? "missing"} (want ${c.dataType})`,
    );
    return wrong.length ? wrong.join("; ") : null;
  },
  "introspect allows every fixture column and reports maxPageSize": async (
    ctx,
  ) => {
    const body = await introspect(ctx);
    const allowed = new Set(body.allowedColumns ?? []);
    const missing = COLUMNS.filter((c) => !allowed.has(c.name)).map(
      (c) => c.name,
    );
    if (missing.length) return `allowedColumns lacks ${missing.join(", ")}`;
    const cap = body.maxPageSize;
    if (
      cap !== null &&
      !(typeof cap === "number" && Number.isSafeInteger(cap) && cap > 0)
    ) {
      return `maxPageSize must be null or a positive integer, got ${JSON.stringify(cap)}`;
    }
    return null;
  },
  "a query sends ETag, Cache-Control: private, no-cache and Vary: Cookie, Authorization":
    async (ctx) => {
      const res = await get(ctx, url(ctx, "flat", BY_ID));
      if (res.status !== 200) return `flat returned ${res.status}`;
      const problems: string[] = [];
      if (!res.headers.get("etag")) problems.push("no ETag");
      const cc = tokens(res.headers.get("cache-control"));
      if (!cc.includes("private") || !cc.includes("no-cache")) {
        problems.push(
          `Cache-Control is ${JSON.stringify(res.headers.get("cache-control"))}`,
        );
      }
      const vary = tokens(res.headers.get("vary"));
      if (!vary.includes("cookie") || !vary.includes("authorization")) {
        problems.push(`Vary is ${JSON.stringify(res.headers.get("vary"))}`);
      }
      return problems.length ? problems.join("; ") : null;
    },
  "If-None-Match with the ETag gives 304": async (ctx) => {
    const target = url(ctx, "flat", BY_ID);
    const etag = (await get(ctx, target)).headers.get("etag");
    if (!etag) return "no ETag to revalidate with";
    const res = await get(ctx, target, { "if-none-match": etag });
    return res.status === 304 ? null : `got ${res.status}`;
  },
  "an unknown kind is 404": async (ctx) => {
    const res = await get(ctx, url(ctx, "no_such_kind", {}));
    return res.status === 404 ? null : `got ${res.status}`;
  },
  "an unknown column is 400 unknown_column": async (ctx) => {
    const res = await get(
      ctx,
      url(ctx, "flat", {
        page: 0,
        pageSize: 2,
        sorting: [{ column: "nope", direction: "asc" }],
      }),
    );
    const code = await errorCode(res);
    return res.status === 400 && code === "unknown_column"
      ? null
      : `got ${res.status} ${code}`;
  },
  "a d that isn't base64url is 400 invalid_descriptor": async (ctx) => {
    const res = await get(ctx, url(ctx, "flat", undefined, "%2B%2F%2B"));
    const code = await errorCode(res);
    return res.status === 400 && code === "invalid_descriptor"
      ? null
      : `got ${res.status} ${code}`;
  },
  "a page over maxPageSize is 400 page_size_too_large (when capped)": async (
    ctx,
  ) => {
    const cap = (await introspect(ctx)).maxPageSize;
    if (cap == null) return null;
    const res = await get(
      ctx,
      url(ctx, "flat", { page: 0, pageSize: cap + 1 }),
    );
    const code = await errorCode(res);
    return res.status === 400 && code === "page_size_too_large"
      ? null
      : `got ${res.status} ${code}`;
  },
};

export async function runProtocolChecks(
  ctx: CheckContext,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const [name, check] of Object.entries(CHECKS)) {
    try {
      const problem = await check(ctx);
      results.push(
        problem === null
          ? { name, ok: true }
          : { name, ok: false, detail: problem },
      );
    } catch (e) {
      results.push({
        name,
        ok: false,
        detail: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return results;
}
