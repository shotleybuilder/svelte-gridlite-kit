/**
 * live.ts — Bridges TanStack DB live queries to GridLite's LiveQueryHandle.
 *
 * TanStack DB keeps the *filtered* row set live: a live query collection with
 * one `fn.where` predicate (compiled by engine.ts), maintained incrementally
 * as the source collection changes. Each emission is then passed through a
 * pure `derive` step (sort, group, HAVING, paginate) to produce the rows.
 *
 * Paging in `derive` rather than with TanStack DB's limit/offset avoids
 * TanStack DB 0.6's ordered-snapshot path, which throws "no index was found"
 * whenever a page isn't full and the collection has no matching index (#53).
 */
import { createLiveQueryCollection } from "@tanstack/db";
import type { Collection } from "@tanstack/db";
import type {
  LiveQueryHandle,
  LiveQueryState,
} from "@shotleybuilder/svelte-gridlite-kit/adapter";
import { cleanRow, type Predicate, type Row } from "./engine.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyCollection = Collection<any, any, any, any, any>;

/** A compiled query: which rows to keep, and how to shape the result. */
export interface CompiledQuery {
  predicate: Predicate;
  derive: (rows: Row[]) => Row[];
  /**
   * Optional: share the filtered, prepared (e.g. sorted) rows with every other
   * handle that has the same key, and only `slice` per handle. Infinite scroll
   * (#64) opens a handle per 100-row block over one result; without this, each
   * block filtered and sorted the whole collection on every change.
   */
  share?: {
    key: string;
    prepare: (rows: Row[]) => Row[];
    slice: (prepared: Row[]) => Row[];
    /** No filters or search: subscribe to the source collection itself. */
    unfiltered?: boolean;
  };
}

interface SharedEntry {
  key: string;
  coll: AnyCollection;
  refs: number;
  listeners: Set<() => void>;
  prepared: Row[] | null;
  prepare: (rows: Row[]) => Row[];
  unsubscribe: () => void;
}

/**
 * Live filtered collections shared by key and reference-counted. Each keeps
 * its prepared rows until the next change, so N handles cost one filter and
 * one sort per change instead of N.
 */
export class SharedSources {
  private entries = new Map<string, SharedEntry>();

  constructor(private collection: AnyCollection) {}

  acquire(
    key: string,
    predicate: Predicate,
    prepare: (rows: Row[]) => Row[],
    unfiltered = false,
  ): SharedEntry {
    let entry = this.entries.get(key);
    if (!entry) {
      // A live query collection over 100k rows takes over a second to build;
      // with nothing to filter, the source collection is the result.
      const coll = unfiltered
        ? this.collection
        : (createLiveQueryCollection((q) =>
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (q as any)
              .from({ source: this.collection })
              .fn.where((row: { source: Row }) =>
                predicate(cleanRow(row.source)),
              ),
          ) as AnyCollection);
      const created: SharedEntry = {
        key,
        coll,
        refs: 0,
        listeners: new Set(),
        prepared: null,
        prepare,
        unsubscribe: () => {},
      };
      const sub = coll.subscribeChanges(
        () => {
          created.prepared = null;
          for (const l of [...created.listeners]) l();
        },
        { includeInitialState: true },
      );
      created.unsubscribe = () => sub.unsubscribe();
      this.entries.set(key, created);
      entry = created;
    }
    entry.refs++;
    return entry;
  }

  release(entry: SharedEntry) {
    entry.refs--;
    if (entry.refs > 0) return;
    entry.unsubscribe();
    this.entries.delete(entry.key);
  }

  /** The prepared rows, computed once per change. The collection must be ready. */
  rows(entry: SharedEntry): Row[] {
    entry.prepared ??= entry.prepare(
      (entry.coll.toArray as Row[]).map(cleanRow),
    );
    return entry.prepared;
  }

  /** Live entries, for tests. */
  get size(): number {
    return this.entries.size;
  }
}

export interface DerivedHandleOptions<D> {
  collection: AnyCollection;
  fields: LiveQueryState["fields"];
  /** Compile a descriptor; may throw for invalid input, reported as state.error. */
  compile: (descriptor: D) => CompiledQuery;
  descriptor: D;
  /** Where `share` queries get their collection; without it, nothing is shared. */
  sources?: SharedSources;
}

/**
 * Wait for a collection to reach 'ready' status.
 * Uses toArrayWhenReady() which triggers preload() internally,
 * ensuring the D2 pipeline starts even without subscribers.
 */
export function waitForReady(collection: Collection): Promise<void> {
  if (collection.status === "ready") {
    return Promise.resolve();
  }
  return collection.toArrayWhenReady().then(() => {});
}

/** All rows of the source collection that match `predicate`, once it's ready. */
export async function snapshot(
  collection: AnyCollection,
  predicate: Predicate,
): Promise<Row[]> {
  const rows = (await collection.toArrayWhenReady()) as Row[];
  return rows.map(cleanRow).filter(predicate);
}

function errorOf(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

export function createDerivedHandle<D>(
  options: DerivedHandleOptions<D>,
): LiveQueryHandle {
  const { collection, fields, compile, sources } = options;
  const subscribers = new Set<(state: LiveQueryState) => void>();
  let destroyed = false;
  let state: LiveQueryState = { rows: [], fields, loading: true, error: null };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let live: AnyCollection | null = null;
  let unsubscribe: (() => void) | null = null;
  let compiled: CompiledQuery | null = null;
  let shared: SharedEntry | null = null;
  /**
   * The source (live collection or shared entry) whose result has been
   * delivered at least once. Unfiltered shared entries all wrap the source
   * collection, so compare entries, not collections.
   */
  let delivered: unknown = null;

  function emit(next: LiveQueryState) {
    if (destroyed) return;
    state = next;
    for (const cb of [...subscribers]) cb(state);
  }

  function recompute() {
    if (!live || !compiled) return;
    if (live.status === "error") {
      emit({
        rows: [],
        fields,
        loading: false,
        error: new Error("TanStack DB collection error"),
      });
      return;
    }
    if (live.status !== "ready") {
      if (!state.loading) emit({ ...state, loading: true });
      return;
    }
    try {
      const rows = shared
        ? compiled.share!.slice(sources!.rows(shared))
        : compiled.derive((live.toArray as Row[]).map(cleanRow));
      delivered = shared ?? live;
      emit({ rows, fields, loading: false, error: null });
    } catch (e) {
      emit({ rows: [], fields, loading: false, error: errorOf(e) });
    }
  }

  function teardown() {
    unsubscribe?.();
    unsubscribe = null;
    live = null;
    if (shared) sources!.release(shared);
    shared = null;
  }

  function start(descriptor: D) {
    teardown();
    try {
      compiled = compile(descriptor);
    } catch (e) {
      compiled = null;
      // Deliver asynchronously, like a query that failed to run
      queueMicrotask(() =>
        emit({ rows: [], fields, loading: false, error: errorOf(e) }),
      );
      return;
    }
    const predicate = compiled.predicate;
    if (compiled.share && sources) {
      const entry = sources.acquire(
        compiled.share.key,
        predicate,
        compiled.share.prepare,
        compiled.share.unfiltered,
      );
      shared = entry;
      live = entry.coll;
      const onChange = () => {
        if (shared === entry) recompute();
      };
      entry.listeners.add(onChange);
      unsubscribe = () => entry.listeners.delete(onChange);
      // An entry that's already ready reports no change for this handle
      entry.coll
        .toArrayWhenReady()
        .then(() => {
          if (shared === entry && delivered !== entry) recompute();
        })
        .catch((e: unknown) => {
          if (shared === entry)
            emit({ rows: [], fields, loading: false, error: errorOf(e) });
        });
      return;
    }
    const coll = createLiveQueryCollection((q) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (q as any)
        .from({ source: collection })
        .fn.where((row: { source: Row }) => predicate(cleanRow(row.source))),
    ) as AnyCollection;
    live = coll;
    const sub = coll.subscribeChanges(
      () => {
        if (live === coll) recompute();
      },
      { includeInitialState: true },
    );
    unsubscribe = () => sub.unsubscribe();
    // A live query with no matching rows may never report a change; deliver
    // the first (empty) result once it's ready. Skipped when the change
    // subscription already delivered it: GridLite treats every later emission
    // as a data change.
    coll
      .toArrayWhenReady()
      .then(() => {
        if (live === coll && delivered !== coll) recompute();
      })
      .catch((e: unknown) => {
        if (live === coll)
          emit({ rows: [], fields, loading: false, error: errorOf(e) });
      });
  }

  start(options.descriptor);

  return {
    subscribe(callback: (s: LiveQueryState) => void): () => void {
      subscribers.add(callback);
      callback(state);
      return () => {
        subscribers.delete(callback);
      };
    },
    async refresh(): Promise<void> {
      recompute();
    },
    async update(descriptor: D): Promise<void> {
      if (destroyed) return;
      state = { ...state, loading: true };
      start(descriptor);
    },
    async destroy(): Promise<void> {
      destroyed = true;
      teardown();
      subscribers.clear();
    },
  } as LiveQueryHandle;
}
