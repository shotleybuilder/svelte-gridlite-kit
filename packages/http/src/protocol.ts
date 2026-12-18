/**
 * The GridLite HTTP wire protocol (#70), shared by the client adapter and
 * the reference handler. The README's "Protocol" section is the contract for
 * other servers; this module is its executable form.
 *
 *   GET {base}/{kind}?d=<descriptor>
 *
 * `d` is the descriptor as UTF-8 JSON in canonical form (keys sorted,
 * `undefined` dropped, filter and aggregate-filter `id`s stripped), encoded
 * as base64url without padding.
 */
import type {
  CountDescriptor,
  GroupCountDescriptor,
  GroupDetailDescriptor,
  GroupSummaryDescriptor,
  LiveQueryField,
  QueryDescriptor,
} from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type { ColumnMetadata } from "@shotleybuilder/svelte-gridlite-kit/types";
import {
  GridLiteQueryError,
  type QueryErrorCode,
} from "@shotleybuilder/svelte-gridlite-kit/errors";

// ─── Kinds and their descriptors ────────────────────────────────────────────

/** The request kinds that carry a descriptor. */
export const QUERY_KINDS = [
  "flat",
  "count",
  "groupSummary",
  "groupCount",
  "groupDetail",
  "distinct",
  "range",
] as const;
export type QueryKind = (typeof QUERY_KINDS)[number];
export type Kind = QueryKind | "introspect";

export interface ColumnDescriptor {
  column: string;
}

export interface DescriptorOf {
  flat: QueryDescriptor;
  count: CountDescriptor;
  groupSummary: GroupSummaryDescriptor;
  groupCount: GroupCountDescriptor;
  groupDetail: GroupDetailDescriptor;
  distinct: ColumnDescriptor;
  range: ColumnDescriptor;
}

export function isKind(s: string): s is Kind {
  return s === "introspect" || (QUERY_KINDS as readonly string[]).includes(s);
}

// ─── Responses ──────────────────────────────────────────────────────────────

export interface RowsResponse {
  rows: Record<string, unknown>[];
  fields: LiveQueryField[];
  /** Set by a capped server that returned only the first `maxPageSize` rows. */
  truncated?: boolean;
}

export interface CountResponse {
  count: number;
}

export interface DistinctResponse {
  values: string[];
}

export type RangeResponse = { min: number; max: number } | null;

export interface IntrospectResponse {
  columns: ColumnMetadata[];
  allowedColumns: string[];
  /** The largest page a query may ask for; null when the server has no cap. */
  maxPageSize: number | null;
}

export interface ResponseOf {
  flat: RowsResponse;
  count: CountResponse;
  groupSummary: RowsResponse;
  groupCount: CountResponse;
  groupDetail: RowsResponse;
  distinct: DistinctResponse;
  range: RangeResponse;
  introspect: IntrospectResponse;
}

export interface ErrorBody {
  error: { code: string; message: string };
}

// ─── Canonical form and encoding ────────────────────────────────────────────

/** The longest encoded `d` the client sends; past it, `descriptor_too_large`. */
export const MAX_ENCODED_DESCRIPTOR = 6000;

/** Arrays whose items carry UI ids that don't change the query. */
const ID_LISTS = new Set(["filters", "children", "aggregateFilters"]);

function canonical(value: unknown, stripIds: boolean): unknown {
  if (Array.isArray(value)) return value.map((v) => canonical(v, stripIds));
  if (value === null || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v === undefined || (stripIds && key === "id")) continue;
    out[key] = Array.isArray(v)
      ? v.map((item) => canonical(item, ID_LISTS.has(key)))
      : canonical(v, false);
  }
  return out;
}

/**
 * A descriptor in canonical form: keys sorted, `undefined` dropped, and the
 * `id` of each filter node and aggregate filter removed. Equal queries give
 * equal JSON, so equal URLs and cache hits.
 */
export function canonicalDescriptor<T>(descriptor: T): T {
  return canonical(descriptor, false) as T;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) {
    throw new GridLiteQueryError("invalid_descriptor", "d is not base64url");
  }
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Canonical JSON, UTF-8, base64url without padding. */
export function encodeDescriptor(descriptor: unknown): string {
  const json = JSON.stringify(canonicalDescriptor(descriptor));
  return toBase64Url(new TextEncoder().encode(json));
}

/** Decode `d`. Throws `invalid_descriptor` unless it is a JSON object. */
export function decodeDescriptor(d: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(fromBase64Url(d)),
    );
  } catch (e) {
    if (e instanceof GridLiteQueryError) throw e;
    throw new GridLiteQueryError("invalid_descriptor", "d is not JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new GridLiteQueryError("invalid_descriptor", "d is not an object");
  }
  return parsed as Record<string, unknown>;
}

/**
 * The request path below the base URL: `introspect`, or `{kind}?d=…`.
 * Throws `descriptor_too_large` when `d` is longer than
 * {@link MAX_ENCODED_DESCRIPTOR}.
 */
export function requestPath(kind: Kind, descriptor?: unknown): string {
  if (kind === "introspect") return kind;
  const d = encodeDescriptor(descriptor ?? {});
  if (d.length > MAX_ENCODED_DESCRIPTOR) {
    throw new GridLiteQueryError(
      "descriptor_too_large",
      `The ${kind} descriptor is ${d.length} characters encoded; the limit is ${MAX_ENCODED_DESCRIPTOR}`,
    );
  }
  return `${kind}?d=${d}`;
}

// ─── Values ─────────────────────────────────────────────────────────────────

/** Integers safe as JSON numbers, and decimals with no more than 15 significant digits. */
function numericString(s: string): number | string {
  const n = Number(s);
  if (s.trim() === "" || !Number.isFinite(n)) return s;
  if (Number.isInteger(n)) return Number.isSafeInteger(n) ? n : s;
  const mantissa = s
    .trim()
    .replace(/^[-+]/, "")
    .replace(/[eE].*$/, "")
    .replace(".", "");
  const significant = mantissa.replace(/^0+/, "").replace(/0+$/, "");
  return significant.length <= 15 ? n : s;
}

/**
 * One value as the protocol sends it. `numeric` marks a column GridLite
 * types as `number`, whose values a database may return as strings (Postgres
 * NUMERIC and aggregates).
 */
export function encodeValue(value: unknown, numeric = false): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") {
    return Number.isSafeInteger(Number(value)) ? Number(value) : String(value);
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : String(value);
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (numeric && typeof value === "string") return numericString(value);
  return value;
}

/** Rows as the protocol sends them, typed by `fields`. */
export function encodeRows(
  rows: Record<string, unknown>[],
  fields: LiveQueryField[],
): Record<string, unknown>[] {
  const numeric = new Set(
    fields.filter((f) => f.dataType === "number").map((f) => f.name),
  );
  return rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = encodeValue(v, numeric.has(k));
    }
    return out;
  });
}

// ─── Errors ─────────────────────────────────────────────────────────────────

export function errorBody(
  code: QueryErrorCode | string,
  message: string,
): ErrorBody {
  return { error: { code, message } };
}

/** A response that isn't a protocol 400: 401, 403, 404, 5xx, or a broken body. */
export class HttpAdapterError extends Error {
  readonly status: number;
  /** The `error.code` from the body, when the server sent one. */
  readonly code: string | null;

  constructor(status: number, message: string, code: string | null = null) {
    super(message);
    this.name = "HttpAdapterError";
    this.status = status;
    this.code = code;
  }
}
