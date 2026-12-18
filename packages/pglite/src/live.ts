/**
 * Svelte Store Wrapper for PGLite Live Queries
 *
 * Bridges PGLite's live.query() API with Svelte's store contract.
 * Provides loading/error/data states and handles subscription lifecycle.
 *
 * Usage:
 *   const store = createLiveQueryStore(db, 'SELECT * FROM users WHERE active = $1', [true]);
 *   // In Svelte: $store.rows, $store.loading, $store.error
 *   // Call store.destroy() on component unmount
 */

import type { PGlite, Results } from "@electric-sql/pglite";
import type {
  LiveNamespace,
  LiveQueryResults,
} from "@electric-sql/pglite/live";
import type { ParameterizedQuery } from "@shotleybuilder/svelte-gridlite-kit/types";
import { toQueryError } from "./errors.js";

// ─── Store Types ────────────────────────────────────────────────────────────

export interface LiveQueryState<T = Record<string, unknown>> {
  rows: T[];
  fields: { name: string; dataTypeID: number }[];
  totalCount?: number;
  loading: boolean;
  error: Error | null;
}

export interface LiveQueryStore<T = Record<string, unknown>> {
  subscribe: (callback: (state: LiveQueryState<T>) => void) => () => void;
  refresh: () => Promise<void>;
  update: (query: string, params?: unknown[]) => Promise<void>;
  destroy: () => Promise<void>;
}

// ─── PGlite with Live Extension ─────────────────────────────────────────────

/** A PGLite instance that has the live extension loaded */
export type PGliteWithLive = PGlite & { live: LiveNamespace };

// ─── Store Factory ──────────────────────────────────────────────────────────

/**
 * Create a Svelte-compatible store backed by a PGLite live query.
 *
 * The store follows Svelte's store contract (has a `subscribe` method that
 * returns an unsubscribe function). It also exposes `refresh`, `update`,
 * and `destroy` methods.
 *
 * @param db - PGLite instance with the live extension loaded
 * @param query - SQL query string with $1, $2, ... parameters
 * @param params - Parameter values for the query
 */
export function createLiveQueryStore<T = Record<string, unknown>>(
  db: PGliteWithLive,
  query: string,
  params: unknown[] = [],
): LiveQueryStore<T> {
  let state: LiveQueryState<T> = {
    rows: [],
    fields: [],
    loading: true,
    error: null,
  };

  const subscribers = new Set<(state: LiveQueryState<T>) => void>();

  // Internal unsubscribe from PGLite live query
  let liveUnsubscribe:
    | ((cb?: (results: LiveQueryResults<T>) => void) => Promise<void>)
    | null = null;
  let liveRefresh:
    | ((options?: { offset?: number; limit?: number }) => Promise<void>)
    | null = null;
  let destroyed = false;

  // Setups run one at a time through this chain. destroy() and refresh() await it,
  // so they never act on a half-created subscription. PGLite 0.5 fires the results
  // callback before live.query() resolves, so "loaded" can be observed while setup
  // is still in flight (#36).
  let pending: Promise<void> = Promise.resolve();
  // Bumped on every update(); a setup or callback from an older generation is stale.
  let generation = 0;
  // Generation whose results have been delivered, to avoid emitting them twice.
  let deliveredGeneration = -1;

  function notify() {
    for (const cb of subscribers) {
      cb(state);
    }
  }

  function setState(partial: Partial<LiveQueryState<T>>) {
    state = { ...state, ...partial };
    notify();
  }

  function handleResults(results: LiveQueryResults<T>) {
    setState({
      rows: results.rows as T[],
      fields: results.fields,
      totalCount: results.totalCount,
      loading: false,
      error: null,
    });
  }

  async function teardown() {
    const unsub = liveUnsubscribe;
    liveUnsubscribe = null;
    liveRefresh = null;
    if (unsub) {
      try {
        await unsub();
      } catch {
        // Already torn down or db closed; nothing left to release.
      }
    }
  }

  function isStale(gen: number) {
    return destroyed || gen !== generation;
  }

  async function setupLiveQuery(
    sql: string,
    queryParams: unknown[],
    gen: number,
  ) {
    await teardown();

    // A newer update() was queued, or the store was destroyed, while we waited.
    if (isStale(gen)) return;

    setState({ loading: true, error: null });

    const onResults = (results: LiveQueryResults<T>) => {
      if (isStale(gen)) return;
      deliveredGeneration = gen;
      handleResults(results);
    };

    try {
      const liveQuery = await db.live.query<T>(
        sql,
        queryParams as any[],
        onResults,
      );

      if (isStale(gen)) {
        await liveQuery.unsubscribe();
        return;
      }

      liveUnsubscribe = liveQuery.unsubscribe;
      liveRefresh = liveQuery.refresh;

      // Older PGLite versions may not have called back yet; deliver once.
      if (deliveredGeneration !== gen) onResults(liveQuery.initialResults);
    } catch (err) {
      if (isStale(gen)) return;
      setState({
        loading: false,
        error: toQueryError(err),
      });
    }
  }

  function enqueueSetup(sql: string, queryParams: unknown[]): Promise<void> {
    const gen = ++generation;
    pending = pending.then(() => setupLiveQuery(sql, queryParams, gen));
    return pending;
  }

  // Start the initial live query
  enqueueSetup(query, params);

  return {
    subscribe(callback: (state: LiveQueryState<T>) => void) {
      subscribers.add(callback);
      // Immediately deliver current state (Svelte store contract)
      callback(state);

      return () => {
        subscribers.delete(callback);
      };
    },

    async refresh() {
      await pending;
      if (liveRefresh) {
        await liveRefresh();
      }
    },

    async update(newQuery: string, newParams: unknown[] = []) {
      await enqueueSetup(newQuery, newParams);
    },

    async destroy() {
      destroyed = true;
      subscribers.clear();
      // Wait for any in-flight setup so its subscription can't be released late,
      // racing a db.close() and hanging it (#36).
      await pending;
      await teardown();
    },
  };
}

/**
 * Convenience: create a live query store from a ParameterizedQuery object.
 */
export function createLiveQueryStoreFromQuery<T = Record<string, unknown>>(
  db: PGliteWithLive,
  parameterizedQuery: ParameterizedQuery,
): LiveQueryStore<T> {
  return createLiveQueryStore<T>(
    db,
    parameterizedQuery.sql,
    parameterizedQuery.params,
  );
}
