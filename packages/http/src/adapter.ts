/**
 * HTTP adapter for GridLite (#70): sends each descriptor to a server that
 * implements the GridLite wire protocol (see the README and protocol.ts), so
 * the grid queries the server instead of holding the table.
 *
 * "Live" handles are single-shot: reference data doesn't change while a
 * page is open, so a handle fetches once and `refresh()` fetches again.
 *
 * Saved views and column state will be delegated to svelte-gridlite-views'
 * ViewStorage (views #6). Until then this adapter implements the query half
 * of `QueryAdapter` only ({@link HttpQueryAdapter}) and is not released.
 */
import type {
  CountDescriptor,
  GroupCountDescriptor,
  GroupDetailDescriptor,
  GroupSummaryDescriptor,
  LiveHandle,
  LiveQueryHandle,
  LiveQueryState,
  QueryAdapter,
  QueryDescriptor,
} from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type { ColumnMetadata } from "@shotleybuilder/svelte-gridlite-kit/types";
import {
  GridLiteQueryError,
  QUERY_ERROR_CODES,
  type QueryErrorCode,
} from "@shotleybuilder/svelte-gridlite-kit/errors";
import { RequestCache } from "./cache.js";
import {
  HttpAdapterError,
  requestPath,
  type Kind,
  type ResponseOf,
  type RowsResponse,
} from "./protocol.js";

/** The persistence methods, which come from views #6's ViewStorage (step 14). */
type PersistenceMethod =
  | "loadColumnState"
  | "saveColumnState"
  | "saveView"
  | "loadView"
  | "loadViews"
  | "deleteView"
  | "loadDefaultView"
  | "setDefaultView";

/** `QueryAdapter` without saved views and column state. */
export type HttpQueryAdapter = Omit<QueryAdapter, PersistenceMethod>;

export interface HttpAdapterOptions {
  /** The protocol's base URL, e.g. `/api/grid/legal_register` or an absolute URL. */
  baseUrl: string;
  /** Defaults to `globalThis.fetch`. Pass the app's `authFetch` to add credentials. */
  fetch?: typeof fetch;
  /** Parsed responses kept in memory, keyed by URL (default 100; 0 turns it off). */
  cacheSize?: number;
}

// ─── Single-shot handles ────────────────────────────────────────────────────

type Listener = (state: LiveQueryState) => void;
type Load<D> = (descriptor: D, fresh: boolean) => Promise<RowsResponse>;

function asError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

class FetchHandle<D> implements LiveQueryHandle {
  private state: LiveQueryState = {
    rows: [],
    fields: [],
    loading: true,
    error: null,
  };
  private listeners = new Set<Listener>();
  private seq = 0;
  private destroyed = false;

  constructor(
    private readonly load: Load<D>,
    private descriptor: D,
  ) {
    void this.run(false);
  }

  subscribe(callback: Listener): () => void {
    callback(this.state);
    if (this.destroyed) return () => {};
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  refresh(): Promise<void> {
    return this.run(true);
  }

  update(query: QueryDescriptor): Promise<void> {
    this.descriptor = query as D;
    return this.run(false);
  }

  async destroy(): Promise<void> {
    this.destroyed = true;
    this.seq++;
    this.listeners.clear();
  }

  private set(patch: Partial<LiveQueryState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }

  private async run(fresh: boolean): Promise<void> {
    if (this.destroyed) return;
    const mine = ++this.seq;
    if (!this.state.loading || this.state.error) {
      this.set({ loading: true, error: null });
    }
    try {
      const body = await this.load(this.descriptor, fresh);
      if (mine !== this.seq) return; // a newer request, or destroyed
      this.set({
        rows: body.rows,
        fields: body.fields,
        loading: false,
        error: null,
      });
    } catch (e) {
      if (mine !== this.seq) return;
      this.set({ loading: false, error: asError(e) });
    }
  }
}

// ─── Adapter ────────────────────────────────────────────────────────────────

export class HttpAdapter implements HttpQueryAdapter {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly cache: RequestCache;
  private columns: ColumnMetadata[] = [];
  private allowedColumns: string[] = [];
  private maxPageSize: number | null = null;

  constructor(options: HttpAdapterOptions) {
    if (!options?.baseUrl) {
      throw new Error("HttpAdapter requires a baseUrl");
    }
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    const f = options.fetch ?? globalThis.fetch;
    if (!f) throw new Error("HttpAdapter: no fetch available; pass `fetch`");
    this.fetchFn = (input, init) => f(input, init);
    this.cache = new RequestCache(options.cacheSize ?? 100);
  }

  // ── Lifecycle and schema ──────────────────────────────────────────────

  async init(): Promise<void> {
    const body = await this.request("introspect", undefined, true);
    if (!Array.isArray(body?.columns) || body.columns.length === 0) {
      throw new Error(
        `HttpAdapter: ${this.baseUrl}/introspect returned no columns`,
      );
    }
    this.columns = body.columns;
    this.allowedColumns = Array.isArray(body.allowedColumns)
      ? body.allowedColumns
      : body.columns.map((c) => c.name);
    this.maxPageSize = body.maxPageSize ?? null;
  }

  destroy(): void {
    this.cache.clear();
  }

  async introspect(): Promise<ColumnMetadata[]> {
    return this.columns;
  }

  getAllowedColumns(): string[] {
    return this.allowedColumns;
  }

  /** The server's page-size cap from `introspect`; null when it has none. */
  getMaxPageSize(): number | null {
    return this.maxPageSize;
  }

  // ── Queries ───────────────────────────────────────────────────────────

  createLiveQuery(query: QueryDescriptor): LiveQueryHandle {
    return new FetchHandle<QueryDescriptor>(
      (d, fresh) => this.request("flat", d, fresh),
      query,
    );
  }

  async executeCount(query: CountDescriptor): Promise<number> {
    return (await this.request("count", query)).count;
  }

  createLiveGroupSummary(query: GroupSummaryDescriptor): LiveHandle {
    return new FetchHandle<GroupSummaryDescriptor>(
      (d, fresh) => this.request("groupSummary", d, fresh),
      query,
    );
  }

  async executeGroupCount(query: GroupCountDescriptor): Promise<number> {
    return (await this.request("groupCount", query)).count;
  }

  createLiveGroupDetail(query: GroupDetailDescriptor): LiveHandle {
    return new FetchHandle<GroupDetailDescriptor>(
      (d, fresh) => this.request("groupDetail", d, fresh),
      query,
    );
  }

  async getDistinctValues(column: string): Promise<string[]> {
    return (await this.request("distinct", { column })).values;
  }

  async getNumericRange(
    column: string,
  ): Promise<{ min: number; max: number } | null> {
    return await this.request("range", { column });
  }

  // ── Transport ─────────────────────────────────────────────────────────

  private request<K extends Kind>(
    kind: K,
    descriptor?: unknown,
    fresh = false,
  ): Promise<ResponseOf[K]> {
    let url: string;
    try {
      url = `${this.baseUrl}/${requestPath(kind, descriptor)}`;
    } catch (e) {
      return Promise.reject(e); // descriptor_too_large: no request made
    }
    return this.cache.get(url, () => this.fetchJson<K>(url, fresh), fresh);
  }

  private async fetchJson<K extends Kind>(
    url: string,
    fresh: boolean,
  ): Promise<ResponseOf[K]> {
    const res = await this.fetchFn(url, {
      method: "GET",
      headers: { accept: "application/json" },
      ...(fresh ? { cache: "no-cache" as RequestCache_ } : {}),
    });
    if (res.ok) {
      try {
        return (await res.json()) as ResponseOf[K];
      } catch {
        throw new HttpAdapterError(res.status, `${url}: response is not JSON`);
      }
    }
    const body = (await res.json().catch(() => null)) as {
      error?: { code?: unknown; message?: unknown };
    } | null;
    const code = typeof body?.error?.code === "string" ? body.error.code : null;
    const message =
      typeof body?.error?.message === "string"
        ? body.error.message
        : `${res.status} ${res.statusText}`.trim();
    if (
      res.status === 400 &&
      code !== null &&
      (QUERY_ERROR_CODES as readonly string[]).includes(code)
    ) {
      throw new GridLiteQueryError(code as QueryErrorCode, message);
    }
    throw new HttpAdapterError(res.status, message, code);
  }
}

/** The DOM's RequestCache type, renamed to avoid the clash with ./cache.js. */
type RequestCache_ = NonNullable<RequestInit["cache"]>;

/** Create an HTTP adapter. Call `init()` before passing it to GridLite. */
export function createHttpAdapter(options: HttpAdapterOptions): HttpAdapter {
  return new HttpAdapter(options);
}
