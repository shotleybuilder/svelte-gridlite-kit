/**
 * Run a case through an adapter and normalise the result, so PGLite's wire
 * types (Date for DATE, bigint/numeric strings for aggregates), the plain JS
 * values a TanStack DB collection holds, and the HTTP protocol's JSON all
 * compare equal.
 */
import type {
  QueryAdapter,
  LiveHandle,
  QueryDescriptor,
  CountDescriptor,
  GroupSummaryDescriptor,
  GroupCountDescriptor,
  GroupDetailDescriptor,
} from "@shotleybuilder/svelte-gridlite-kit/adapter";
import {
  isGridLiteQueryError,
  type QueryErrorCode,
} from "@shotleybuilder/svelte-gridlite-kit/errors";

/** The query half of QueryAdapter: all a case needs (#70). */
export type RunnableAdapter = Pick<
  QueryAdapter,
  | "createLiveQuery"
  | "executeCount"
  | "createLiveGroupSummary"
  | "executeGroupCount"
  | "createLiveGroupDetail"
  | "getDistinctValues"
  | "getNumericRange"
>;

export type Case =
  | { kind: "flat"; name: string; q: QueryDescriptor }
  | { kind: "count"; name: string; q: CountDescriptor }
  | { kind: "groupSummary"; name: string; q: GroupSummaryDescriptor }
  | { kind: "groupCount"; name: string; q: GroupCountDescriptor }
  | { kind: "groupDetail"; name: string; q: GroupDetailDescriptor }
  | { kind: "distinct"; name: string; column: string }
  | { kind: "range"; name: string; column: string };

/**
 * Errors are results too: both adapters must reject the same bad input, with
 * the same GridLiteQueryError code (null for an uncoded error) (#70).
 */
export type Outcome =
  | { ok: true; value: unknown }
  | { ok: false; code: QueryErrorCode | null; error: string };

function firstLoaded(handle: LiveHandle): Promise<Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("live query timed out")),
      10_000,
    );
    let unsub: (() => void) | undefined;
    let done = false;
    unsub = handle.subscribe((state) => {
      if (done || state.loading) return;
      done = true;
      clearTimeout(timer);
      queueMicrotask(() => unsub?.());
      if (state.error) reject(state.error);
      else resolve(state.rows);
    });
    if (done) unsub();
  });
}

async function live(
  make: () => LiveHandle,
): Promise<Record<string, unknown>[]> {
  const handle = make();
  try {
    return await firstLoaded(handle);
  } finally {
    await handle.destroy();
  }
}

/** A DATE sent over HTTP as midnight UTC, `2020-01-15T00:00:00.000Z` (#70). */
const MIDNIGHT_UTC = /^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/;

function normaliseValue(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "string" && MIDNIGHT_UTC.test(v)) return v.slice(0, 10);
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "number") return Math.round(v * 1e6) / 1e6;
  return v;
}

/** Aggregate columns: PGLite returns numeric/bigint as strings. */
function normaliseAggregate(v: unknown): unknown {
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) {
    return Math.round(Number(v) * 1e6) / 1e6;
  }
  return normaliseValue(v);
}

function normaliseRow(
  row: Record<string, unknown>,
  aggregateKeys: Set<string>,
) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = aggregateKeys.has(k) ? normaliseAggregate(v) : normaliseValue(v);
  }
  return out;
}

const ID_ONLY = (rows: Record<string, unknown>[]) => rows.map((r) => r.id);

export async function runCase(
  adapter: RunnableAdapter,
  c: Case,
): Promise<Outcome> {
  try {
    return { ok: true, value: await run(adapter, c) };
  } catch (e) {
    return {
      ok: false,
      code: isGridLiteQueryError(e) ? e.code : null,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

async function run(adapter: RunnableAdapter, c: Case): Promise<unknown> {
  switch (c.kind) {
    case "flat": {
      const rows = await live(() => adapter.createLiveQuery(c.q));
      // With no sorting, row order is unspecified in SQL: compare as a set.
      const ids = ID_ONLY(rows);
      return {
        ids: c.q.sorting?.length
          ? ids
          : [...ids].sort((a, b) => Number(a) - Number(b)),
        rows: rows
          .map((r) => normaliseRow(r, new Set()))
          .sort((a, b) => Number(a.id) - Number(b.id)),
      };
    }
    case "count":
      return Number(await adapter.executeCount(c.q));
    case "groupSummary": {
      const rows = await live(() => adapter.createLiveGroupSummary(c.q));
      const groupCols = new Set(c.q.grouping.map((g) => g.column));
      const aggKeys = new Set(
        rows.flatMap((r) => Object.keys(r)).filter((k) => !groupCols.has(k)),
      );
      const out = rows.map((r) => normaliseRow(r, aggKeys));
      // No sorting: the SQL has no ORDER BY, so only the set of groups is defined.
      return c.q.sorting?.length || c.q.pageSize != null
        ? out
        : out.map((r) => JSON.stringify(r)).sort();
    }
    case "groupCount":
      return Number(await adapter.executeGroupCount(c.q));
    case "groupDetail": {
      const rows = await live(() => adapter.createLiveGroupDetail(c.q));
      const ids = ID_ONLY(rows);
      return c.q.sorting?.length
        ? ids
        : [...ids].sort((a, b) => Number(a) - Number(b));
    }
    case "distinct":
      return await adapter.getDistinctValues(c.column);
    case "range": {
      const r = await adapter.getNumericRange(c.column);
      return r && { min: Number(r.min), max: Number(r.max) };
    }
  }
}

/** What must match between adapters: the value, or the error's code (not its wording). */
export type Comparable =
  | { ok: true; value: unknown }
  | { ok: false; code: QueryErrorCode | null };

export function comparable(o: Outcome): Comparable {
  return o.ok ? o : { ok: false, code: o.code };
}
