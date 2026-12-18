/**
 * Reference server for the GridLite wire protocol (#70): a Fetch API handler
 * over any QueryAdapter, so Node 18+, SvelteKit endpoints and Deno can serve
 * a grid. The conformance suite runs the HTTP adapter against it over PGLite.
 *
 *   const handle = createGridLiteHandler(adapter, { maxPageSize: 500, dataVersion: "v1" });
 *   // SvelteKit: export const GET = ({ request }) => handle(request);
 *
 * The adapter must be initialised. The handler serves the last path segment
 * as the kind, so mount it at `{base}/[kind]`.
 */
import type {
  LiveHandle,
  LiveQueryState,
  QueryAdapter,
} from "@shotleybuilder/svelte-gridlite-kit/adapter";
import { isGridLiteQueryError } from "@shotleybuilder/svelte-gridlite-kit/errors";
import {
  decodeDescriptor,
  encodeRows,
  encodeValue,
  errorBody,
  isKind,
  type IntrospectResponse,
  type Kind,
  type RowsResponse,
} from "./protocol.js";
import { GridLiteQueryError } from "@shotleybuilder/svelte-gridlite-kit/errors";

/** The query half of QueryAdapter: all the handler calls. */
export type ServedAdapter = Pick<
  QueryAdapter,
  | "introspect"
  | "getAllowedColumns"
  | "createLiveQuery"
  | "executeCount"
  | "createLiveGroupSummary"
  | "executeGroupCount"
  | "createLiveGroupDetail"
  | "getDistinctValues"
  | "getNumericRange"
>;

export interface GridLiteHandlerOptions {
  /** The largest page a query may ask for; null for no cap. */
  maxPageSize: number | null;
  /**
   * The data's version, part of every ETag: change it when the data changes
   * (e.g. when a reference bundle is applied). Read on every request.
   */
  dataVersion: string | (() => string | Promise<string>);
}

const CACHE_HEADERS = {
  "cache-control": "private, no-cache",
  vary: "Cookie, Authorization",
};

function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

async function sha256Hex(text: string): Promise<string> {
  const subtle =
    globalThis.crypto?.subtle ?? (await import("node:crypto")).webcrypto.subtle;
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** The protocol's ETag: `"<dataVersion>-<first 16 hex of SHA-256(kind \n d)>"`. */
export async function protocolETag(
  dataVersion: string,
  kind: Kind,
  d: string,
): Promise<string> {
  const hash = (await sha256Hex(`${kind}\n${d}`)).slice(0, 16);
  return `"${dataVersion}-${hash}"`;
}

/** The first state a live handle settles on, then the handle is destroyed. */
function firstLoaded(make: () => LiveHandle): Promise<LiveQueryState> {
  return new Promise((resolve, reject) => {
    let handle: LiveHandle;
    try {
      handle = make();
    } catch (e) {
      reject(e);
      return;
    }
    let done = false;
    let unsub: (() => void) | undefined;
    unsub = handle.subscribe((state) => {
      if (done || state.loading) return;
      done = true;
      queueMicrotask(() => {
        unsub?.();
        void handle.destroy();
      });
      if (state.error) reject(state.error);
      else resolve(state);
    });
    if (done) unsub();
  });
}

function rows(state: LiveQueryState, cap: number | null): RowsResponse {
  const fields = state.fields;
  const all = state.rows as Record<string, unknown>[];
  if (cap !== null && all.length > cap) {
    return {
      rows: encodeRows(all.slice(0, cap), fields),
      fields,
      truncated: true,
    };
  }
  return { rows: encodeRows(all, fields), fields };
}

function requireArray(d: Record<string, unknown>, key: string): void {
  if (!Array.isArray(d[key])) {
    throw new GridLiteQueryError(
      "invalid_descriptor",
      `\`${key}\` must be an array`,
    );
  }
}

function requireColumn(d: Record<string, unknown>): string {
  if (typeof d.column !== "string") {
    throw new GridLiteQueryError(
      "invalid_descriptor",
      "`column` must be a string",
    );
  }
  return d.column;
}

function checkPageSize(
  kind: string,
  pageSize: unknown,
  cap: number | null,
  required: boolean,
): void {
  if (cap === null) return;
  if (pageSize == null) {
    if (required) {
      throw new GridLiteQueryError(
        "page_size_too_large",
        `${kind} needs a pageSize of at most ${cap} on this server`,
      );
    }
    return;
  }
  if (typeof pageSize === "number" && pageSize > cap) {
    throw new GridLiteQueryError(
      "page_size_too_large",
      `pageSize ${pageSize} is over this server's cap of ${cap}`,
    );
  }
}

async function answer(
  adapter: ServedAdapter,
  kind: Kind,
  d: Record<string, unknown>,
  cap: number | null,
): Promise<unknown> {
  switch (kind) {
    case "introspect": {
      const body: IntrospectResponse = {
        columns: await adapter.introspect(),
        allowedColumns: adapter.getAllowedColumns(),
        maxPageSize: cap,
      };
      return body;
    }
    case "flat":
      checkPageSize(kind, d.pageSize, cap, true);
      return rows(await firstLoaded(() => adapter.createLiveQuery(d)), null);
    case "count":
      return { count: await adapter.executeCount(d) };
    case "groupSummary": {
      requireArray(d, "grouping");
      checkPageSize(kind, d.pageSize, cap, false);
      // No pageSize (GridLite's nested sub-groups): the first `cap` groups.
      const q =
        cap !== null && d.pageSize == null
          ? { ...d, page: 0, pageSize: cap + 1 }
          : d;
      const state = await firstLoaded(() =>
        adapter.createLiveGroupSummary(q as never),
      );
      return rows(state, cap);
    }
    case "groupCount":
      requireArray(d, "grouping");
      return { count: await adapter.executeGroupCount(d as never) };
    case "groupDetail": {
      requireArray(d, "groupValues");
      const state = await firstLoaded(() =>
        adapter.createLiveGroupDetail(d as never),
      );
      return rows(state, cap);
    }
    case "distinct": {
      const values = await adapter.getDistinctValues(requireColumn(d));
      return { values: values.map((v) => String(v)) };
    }
    case "range": {
      const r = await adapter.getNumericRange(requireColumn(d));
      return (
        r && { min: encodeValue(r.min, true), max: encodeValue(r.max, true) }
      );
    }
  }
}

/**
 * A Fetch API handler serving the protocol over `adapter`. Unknown kinds get
 * 404; GridLiteQueryErrors 400 with their code; anything else 500 `internal`
 * (the message isn't sent).
 */
export function createGridLiteHandler(
  adapter: ServedAdapter,
  options: GridLiteHandlerOptions,
): (request: Request) => Promise<Response> {
  const cap = options.maxPageSize;
  const version = async () =>
    typeof options.dataVersion === "function"
      ? await options.dataVersion()
      : options.dataVersion;

  return async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json(405, errorBody("method_not_allowed", "Use GET"), {
        allow: "GET",
      });
    }
    const url = new URL(request.url);
    const kind = url.pathname.replace(/\/+$/, "").split("/").pop() ?? "";
    if (!isKind(kind)) {
      return json(404, errorBody("not_found", `Unknown kind: ${kind}`));
    }
    const d = kind === "introspect" ? "" : (url.searchParams.get("d") ?? "");

    try {
      const descriptor = kind === "introspect" ? {} : decodeDescriptor(d);
      const etag = await protocolETag(await version(), kind, d);
      const headers = { ...CACHE_HEADERS, etag };
      const match = request.headers.get("if-none-match");
      if (match && match.split(",").some((t) => t.trim() === etag)) {
        return new Response(null, { status: 304, headers });
      }
      return json(200, await answer(adapter, kind, descriptor, cap), headers);
    } catch (e) {
      if (isGridLiteQueryError(e)) {
        return json(400, errorBody(e.code, e.message), {
          "cache-control": "no-store",
        });
      }
      return json(500, errorBody("internal", "Internal error"), {
        "cache-control": "no-store",
      });
    }
  };
}
