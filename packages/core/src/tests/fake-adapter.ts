/**
 * In-memory QueryAdapter for GridLite component tests (#40).
 *
 * - Live handles start in `loading` (like the PGLite store) and deliver results
 *   in a microtask, or only when the test calls `handle.resolve()` in manual mode.
 * - Counts can be deferred and resolved in any order to reproduce races.
 * - Every handle is recorded with its descriptor and destroyed flag, so tests
 *   can assert on leaks and on which query is current.
 *
 * Filtering supports what the tests need: equals / contains leaves, nested
 * AND/OR groups, and global search over all columns. It is not a query engine.
 */
import type {
  QueryAdapter,
  LiveQueryHandle,
  LiveQueryState,
  QueryDescriptor,
  CountDescriptor,
  GroupSummaryDescriptor,
  GroupCountDescriptor,
  GroupDetailDescriptor,
  ColumnStateEntry,
} from "../lib/adapter.js";
import type {
  ColumnMetadata,
  FilterNode,
  FilterLogic,
  ViewPreset,
} from "../lib/types.js";
import { isFilterGroup } from "../lib/types.js";

export type Row = Record<string, unknown>;
export type HandleKind = "flat" | "groupSummary" | "groupDetail";

export class FakeHandle implements LiveQueryHandle {
  destroyed = false;
  state: LiveQueryState = { rows: [], fields: [], loading: true, error: null };
  private subs = new Set<(s: LiveQueryState) => void>();

  constructor(
    readonly kind: HandleKind,
    readonly descriptor: unknown,
    private readonly compute: () => Row[],
  ) {}

  subscribe(cb: (s: LiveQueryState) => void): () => void {
    this.subs.add(cb);
    cb(this.state);
    return () => this.subs.delete(cb);
  }

  /** Deliver the computed result (or the given rows) as a loaded state. */
  resolve(rows?: Row[]): void {
    this.emit({ rows: rows ?? this.compute(), loading: false, error: null });
  }

  /** Deliver an error state. */
  fail(message: string): void {
    this.emit({ rows: [], loading: false, error: new Error(message) });
  }

  /** Re-run the query, as a live query does after a table write. */
  rerun(): void {
    this.resolve();
  }

  emit(partial: Partial<LiveQueryState>): void {
    if (this.destroyed) return;
    this.state = { ...this.state, ...partial };
    for (const cb of [...this.subs]) cb(this.state);
  }

  async refresh(): Promise<void> {
    this.rerun();
  }

  async update(): Promise<void> {}

  async destroy(): Promise<void> {
    this.destroyed = true;
    this.subs.clear();
  }
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  descriptor: unknown;
}

export interface FakeAdapterOptions {
  columns?: ColumnMetadata[];
  rows?: Row[];
  /** When true, live handles stay loading until `handle.resolve()` is called. */
  manualLive?: boolean;
  /** When true, counts stay pending until `resolveCount(i)` is called. */
  manualCounts?: boolean;
  savedColumnState?: ColumnStateEntry[];
}

export class FakeAdapter implements QueryAdapter {
  columns: ColumnMetadata[];
  rows: Row[];
  manualLive: boolean;
  manualCounts: boolean;
  handles: FakeHandle[] = [];
  pendingCounts: Deferred<number>[] = [];
  savedColumnState: ColumnStateEntry[];
  savedColumnStateCalls: ColumnStateEntry[][] = [];

  constructor(opts: FakeAdapterOptions = {}) {
    this.rows = opts.rows ?? [];
    this.columns =
      opts.columns ??
      (Object.keys(this.rows[0] ?? { id: 0, name: "" }).map((name) => ({
        name,
        dataType: typeof this.rows[0]?.[name] === "number" ? "number" : "text",
        postgresType: "text",
        nullable: true,
        hasDefault: false,
      })) as ColumnMetadata[]);
    this.manualLive = opts.manualLive ?? false;
    this.manualCounts = opts.manualCounts ?? false;
    this.savedColumnState = opts.savedColumnState ?? [];
  }

  // ── Inspection helpers ──────────────────────────────────────────────────

  live(kind: HandleKind = "flat"): FakeHandle[] {
    return this.handles.filter((h) => h.kind === kind && !h.destroyed);
  }

  last(kind: HandleKind = "flat"): FakeHandle | undefined {
    return [...this.handles].reverse().find((h) => h.kind === kind);
  }

  resolveCount(index: number, value?: number): void {
    const d = this.pendingCounts[index];
    d.resolve(value ?? this.filterRows(d.descriptor as CountDescriptor).length);
  }

  /** Resolve every still-pending count, newest first, to reproduce out-of-order responses. */
  resolveAllCountsNewestFirst(): void {
    const pending = this.pendingCounts.splice(0);
    for (const d of pending.reverse()) {
      d.resolve(this.filterRows(d.descriptor as CountDescriptor).length);
    }
  }

  // ── QueryAdapter ────────────────────────────────────────────────────────

  async init(): Promise<void> {}
  destroy(): void {}

  async introspect(): Promise<ColumnMetadata[]> {
    return this.columns;
  }

  getAllowedColumns(): string[] {
    return this.columns.map((c) => c.name);
  }

  createLiveQuery(query: QueryDescriptor): LiveQueryHandle {
    return this.track("flat", query, () => {
      let rows = this.filterRows(query);
      if (query.page !== undefined && query.pageSize !== undefined) {
        rows = rows.slice(
          query.page * query.pageSize,
          (query.page + 1) * query.pageSize,
        );
      }
      return rows;
    });
  }

  executeCount(query: CountDescriptor): Promise<number> {
    if (!this.manualCounts)
      return Promise.resolve(this.filterRows(query).length);
    let resolve!: (n: number) => void;
    const promise = new Promise<number>((r) => (resolve = r));
    this.pendingCounts.push({ promise, resolve, descriptor: query });
    return promise;
  }

  createLiveGroupSummary(query: GroupSummaryDescriptor): LiveQueryHandle {
    return this.track("groupSummary", query, () => {
      const col = query.grouping[0].column;
      const counts = new Map<unknown, number>();
      for (const r of this.filterRows(query))
        counts.set(r[col], (counts.get(r[col]) ?? 0) + 1);
      return [...counts].map(([value, n]) => ({ [col]: value, _count: n }));
    });
  }

  async executeGroupCount(query: GroupCountDescriptor): Promise<number> {
    const col = query.grouping[0].column;
    return new Set(this.filterRows(query).map((r) => r[col])).size;
  }

  createLiveGroupDetail(query: GroupDetailDescriptor): LiveQueryHandle {
    return this.track("groupDetail", query, () =>
      this.filterRows(query).filter((r) =>
        query.groupValues.every((gv) => r[gv.column] === gv.value),
      ),
    );
  }

  async loadColumnState(): Promise<ColumnStateEntry[]> {
    return this.savedColumnState;
  }

  async saveColumnState(
    _gridId: string,
    columns: ColumnStateEntry[],
  ): Promise<void> {
    this.savedColumnStateCalls.push(columns);
    this.savedColumnState = columns;
  }

  async saveView(_gridId: string, _view: ViewPreset): Promise<void> {}
  async loadView(): Promise<ViewPreset | null> {
    return null;
  }
  async loadViews(): Promise<ViewPreset[]> {
    return [];
  }
  async deleteView(): Promise<void> {}
  async loadDefaultView(): Promise<ViewPreset | null> {
    return null;
  }
  async setDefaultView(): Promise<void> {}

  async getDistinctValues(column: string): Promise<string[]> {
    return [...new Set(this.rows.map((r) => String(r[column])))].sort();
  }

  async getNumericRange(): Promise<{ min: number; max: number } | null> {
    return null;
  }

  // ── Internals ───────────────────────────────────────────────────────────

  /**
   * Returns a plain object, like the real adapters do: Svelte's $state
   * proxies plain objects (not class instances), so a FakeHandle instance
   * would hide identity bugs such as `store !== handle` (0.11.1).
   */
  private track(
    kind: HandleKind,
    descriptor: unknown,
    compute: () => Row[],
  ): LiveQueryHandle {
    const handle = new FakeHandle(kind, descriptor, compute);
    this.handles.push(handle);
    if (!this.manualLive) queueMicrotask(() => handle.resolve());
    return {
      subscribe: (cb) => handle.subscribe(cb),
      refresh: () => handle.refresh(),
      update: () => handle.update(),
      destroy: () => handle.destroy(),
    };
  }

  filterRows(q: {
    filters?: FilterNode[];
    filterLogic?: FilterLogic;
    globalSearch?: string;
  }): Row[] {
    return this.rows.filter(
      (r) =>
        matchNodes(r, q.filters ?? [], q.filterLogic ?? "and") &&
        (!q.globalSearch ||
          Object.values(r).some((v) =>
            String(v ?? "")
              .toLowerCase()
              .includes(q.globalSearch!.toLowerCase()),
          )),
    );
  }
}

function matchNodes(
  row: Row,
  nodes: FilterNode[],
  logic: FilterLogic,
): boolean {
  const results: boolean[] = [];
  for (const node of nodes) {
    if (isFilterGroup(node)) {
      if (node.children.length)
        results.push(matchNodes(row, node.children, node.logic));
      continue;
    }
    if (!node.field) continue;
    const v = node.value;
    if (node.operator === "in") {
      results.push(
        Array.isArray(v) && v.map(String).includes(String(row[node.field])),
      );
      continue;
    }
    if (node.operator === "is_empty") {
      results.push(row[node.field] == null || row[node.field] === "");
      continue;
    }
    if (v === null || v === undefined || v === "") continue; // unfilled UI row
    const cell = String(row[node.field] ?? "").toLowerCase();
    const needle = String(v).toLowerCase();
    if (node.operator === "equals") results.push(cell === needle);
    else if (node.operator === "contains") results.push(cell.includes(needle));
    else results.push(true);
  }
  if (results.length === 0) return true;
  return logic === "or" ? results.some(Boolean) : results.every(Boolean);
}
