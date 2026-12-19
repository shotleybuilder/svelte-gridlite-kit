/**
 * HTTP adapter for GridLite (#70): sends each descriptor to a server that
 * implements the GridLite wire protocol (see the README and protocol.ts), so
 * the grid queries the server instead of holding the table.
 *
 * "Live" handles are single-shot: reference data doesn't change while a
 * page is open, so a handle fetches once and `refresh()` fetches again.
 *
 * Saved views and column state are delegated to a svelte-gridlite-views
 * `ViewStorage` (views 0.4.0), so they stay in the browser while queries go
 * to the server. {@link HttpQueryClient} is the query half alone, for code
 * that never saves (the conformance runner, scripts).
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
import type { ColumnStateEntry } from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type {
  ColumnMetadata,
  ViewPreset,
} from "@shotleybuilder/svelte-gridlite-kit/types";
import type {
  SavedView,
  ViewConfig,
  ViewStorage,
} from "@shotleybuilder/svelte-gridlite-views";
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

/** The persistence methods, which `HttpAdapter` delegates to a `ViewStorage`. */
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

export interface HttpQueryClientOptions {
  /** The protocol's base URL, e.g. `/api/grid/legal_register` or an absolute URL. */
  baseUrl: string;
  /** Defaults to `globalThis.fetch`. Pass the app's `authFetch` to add credentials. */
  fetch?: typeof fetch;
  /** Parsed responses kept in memory, keyed by URL (default 100; 0 turns it off). */
  cacheSize?: number;
}

export interface HttpAdapterOptions extends HttpQueryClientOptions {
  /**
   * Where saved views and column state live: a svelte-gridlite-views
   * `ViewStorage`, such as `pgliteViewStorage(db)` or
   * `localStorageViewStorage()`. Share it with the app's view store.
   */
  storage: ViewStorage;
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

// ─── Query client ───────────────────────────────────────────────────────────

/** The query half of the HTTP adapter: everything but saved views and column state. */
export class HttpQueryClient implements HttpQueryAdapter {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly cache: RequestCache;
  private columns: ColumnMetadata[] = [];
  private allowedColumns: string[] = [];
  private maxPageSize: number | null = null;

  constructor(options: HttpQueryClientOptions) {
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

// ─── Adapter ────────────────────────────────────────────────────────────────

/** A ViewPreset as the views kit stores it. Keeps the fields ViewPreset lacks. */
function toConfig(view: ViewPreset, prev?: ViewConfig): ViewConfig {
  const config: ViewConfig = {
    filters: view.filters ?? [],
    filterLogic: view.filterLogic ?? "and",
    sorting: view.sorting ?? [],
    grouping: view.grouping ?? [],
    columnVisibility: view.columnVisibility ?? {},
    columnOrder: view.columnOrder ?? [],
    columnWidths: prev?.columnWidths ?? {},
  };
  if (view.aggregateFilters?.length) {
    config.aggregateFilters = view.aggregateFilters;
  }
  if (prev?.pageSize !== undefined) config.pageSize = prev.pageSize;
  return config;
}

/** A stored view as core's ViewPreset, shaped as the PGLite adapter returns it. */
function toPreset(view: SavedView): ViewPreset {
  const c = view.config;
  return {
    id: view.id,
    name: view.name,
    description: view.description,
    filters: c.filters,
    filterLogic: c.filterLogic,
    sorting: c.sorting,
    grouping: c.grouping,
    aggregateFilters: c.aggregateFilters ?? [],
    columnVisibility: c.columnVisibility,
    columnOrder: c.columnOrder,
  };
}

/**
 * The full `QueryAdapter`: queries go to the server; saved views and column
 * state go to `options.storage`.
 */
export class HttpAdapter extends HttpQueryClient implements QueryAdapter {
  private readonly storage: ViewStorage;

  constructor(options: HttpAdapterOptions) {
    if (!options?.storage) {
      throw new Error(
        "HttpAdapter requires a storage (a svelte-gridlite-views ViewStorage); " +
          "use createHttpQueryClient for queries alone",
      );
    }
    super(options);
    this.storage = options.storage;
  }

  override async init(): Promise<void> {
    await this.storage.init?.();
    await super.init();
  }

  // ── Column state ──────────────────────────────────────────────────────

  loadColumnState(
    gridId: string,
    viewId?: string,
  ): Promise<ColumnStateEntry[]> {
    return this.storage.loadColumnState(gridId, viewId);
  }

  saveColumnState(
    gridId: string,
    columns: ColumnStateEntry[],
    viewId?: string,
  ): Promise<void> {
    return this.storage.saveColumnState(gridId, columns, viewId);
  }

  // ── Views ─────────────────────────────────────────────────────────────

  /** Upsert, as in the PGLite adapter: replaces the view's fields, keeps its default flag. */
  async saveView(gridId: string, view: ViewPreset): Promise<void> {
    const prev = await this.storage.loadView(gridId, view.id);
    const config = toConfig(view, prev?.config);
    if (prev) {
      await this.storage.updateView(gridId, view.id, {
        name: view.name,
        description: view.description ?? "", // "" clears it
        config,
      });
      return;
    }
    const at = new Date().toISOString();
    await this.storage.insertView(gridId, {
      id: view.id,
      gridId,
      name: view.name,
      ...(view.description?.trim() ? { description: view.description } : {}),
      config,
      isDefault: false,
      usageCount: 0,
      lastUsed: at,
      createdAt: at,
      updatedAt: at,
    });
  }

  async loadView(gridId: string, viewId: string): Promise<ViewPreset | null> {
    const view = await this.storage.loadView(gridId, viewId);
    return view ? toPreset(view) : null;
  }

  async loadViews(gridId: string): Promise<ViewPreset[]> {
    return (await this.storage.loadViews(gridId)).map(toPreset);
  }

  deleteView(gridId: string, viewId: string): Promise<void> {
    return this.storage.deleteView(gridId, viewId);
  }

  async loadDefaultView(gridId: string): Promise<ViewPreset | null> {
    const view = await this.storage.loadDefaultView(gridId);
    return view ? toPreset(view) : null;
  }

  setDefaultView(gridId: string, viewId: string): Promise<void> {
    return this.storage.setDefaultView(gridId, viewId);
  }
}

/** Create an HTTP adapter. Call `init()` before passing it to GridLite. */
export function createHttpAdapter(options: HttpAdapterOptions): HttpAdapter {
  return new HttpAdapter(options);
}

/** Create the query half alone (no saved views or column state). Call `init()` first. */
export function createHttpQueryClient(
  options: HttpQueryClientOptions,
): HttpQueryClient {
  return new HttpQueryClient(options);
}
