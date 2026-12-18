/**
 * engine.ts — SQL semantics in plain functions (#54, #55, #56).
 *
 * The TanStack DB adapter used to translate descriptors into TanStack DB
 * expression trees, which diverged from PGLite in many small ways: strict
 * typed equality, `in` hoisted out of OR, NULL ordering, LIKE wildcards,
 * group sorting and HAVING. This module evaluates descriptors with the same
 * semantics as the SQL that core's query builder generates for PGLite, so
 * the cross-adapter conformance suite (packages/conformance) can hold the
 * two adapters to the same results.
 *
 * - Three-valued logic: a comparison with NULL is unknown, NOT(unknown) is
 *   unknown, and only rows where the filter is true are kept. Negative
 *   operators (not_equals, not_contains, jsonb_not_has_key) are the exception
 *   since 0.11.0: they include NULL rows, as `IS DISTINCT FROM` /
 *   `(col IS NULL OR …)` do in core's SQL (#62).
 * - Filter values are coerced to the column's type, as Postgres coerces
 *   parameters: "95000" equals 95000 on a number column; "true" equals true.
 *   A value that can't be coerced is an error, as it is in Postgres.
 * - Text compares by code unit, matching PGLite's default "C" collation.
 * - ORDER BY puts NULLs last when ascending and first when descending.
 */
import type {
  AggregateFilter,
  AggregationConfig,
  ColumnDataType,
  ColumnMetadata,
  FilterCondition,
  FilterLogic,
  FilterNode,
  GroupConfig,
  SortConfig,
} from "@shotleybuilder/svelte-gridlite-kit/types";
import { isFilterGroup } from "@shotleybuilder/svelte-gridlite-kit/types";
import { aggregationAlias } from "@shotleybuilder/svelte-gridlite-kit/builder";
import {
  GridLiteQueryError,
  type QueryErrorCode,
} from "@shotleybuilder/svelte-gridlite-kit/errors";

export type Row = Record<string, unknown>;
/** SQL truth value: true, false, or unknown (null). */
type Truth = boolean | null;
export type Predicate = (row: Row) => boolean;

/** Kept for compatibility; a GridLiteQueryError with the same codes (#70). */
export class QueryError extends GridLiteQueryError {
  constructor(code: QueryErrorCode, message: string) {
    super(code, message);
    this.name = "QueryError";
  }
}

// ─── Column context ─────────────────────────────────────────────────────────

export interface Schema {
  types: Map<string, ColumnDataType>;
  allowed: Set<string>;
}

export function makeSchema(columns: ColumnMetadata[]): Schema {
  return {
    types: new Map(columns.map((c) => [c.name, c.dataType])),
    allowed: new Set(columns.map((c) => c.name)),
  };
}

function checkColumn(schema: Schema, column: string): void {
  if (!schema.allowed.has(column)) {
    throw new QueryError(
      "unknown_column",
      `Column "${column}" is not in the allowed columns list`,
    );
  }
}

// ─── Values ─────────────────────────────────────────────────────────────────

/** Kinds of comparison, by column type. */
type Kind = "number" | "boolean" | "date" | "json" | "text";

function kindOf(type: ColumnDataType | undefined): Kind {
  switch (type) {
    case "number":
    case "boolean":
    case "date":
    case "json":
      return type;
    default:
      return "text"; // text, select, unknown
  }
}

const TRUE_WORDS = new Set(["t", "true", "y", "yes", "on", "1"]);
const FALSE_WORDS = new Set(["f", "false", "n", "no", "off", "0"]);

/**
 * Coerce a filter value to the column's kind, as Postgres coerces a
 * parameter compared against a typed column. Throws on invalid input.
 */
function coerce(value: unknown, kind: Kind, column: string): unknown {
  if (value === null || value === undefined) return null;
  switch (kind) {
    case "number": {
      if (typeof value === "number") return value;
      const s = String(value).trim();
      const n = s === "" ? NaN : Number(s);
      if (!Number.isFinite(n)) {
        throw new QueryError(
          "invalid_descriptor",
          `Invalid number for column "${column}": ${JSON.stringify(value)}`,
        );
      }
      return n;
    }
    case "boolean": {
      if (typeof value === "boolean") return value;
      const s = String(value).trim().toLowerCase();
      if (TRUE_WORDS.has(s)) return true;
      if (FALSE_WORDS.has(s)) return false;
      throw new QueryError(
        "invalid_descriptor",
        `Invalid boolean for column "${column}": ${JSON.stringify(value)}`,
      );
    }
    case "date": {
      const t = toTime(value);
      if (t === null) {
        throw new QueryError(
          "invalid_descriptor",
          `Invalid date for column "${column}": ${JSON.stringify(value)}`,
        );
      }
      return t;
    }
    case "json":
      if (typeof value === "string") {
        try {
          return JSON.parse(value);
        } catch {
          throw new QueryError(
            "invalid_descriptor",
            `Invalid JSON for column "${column}": ${JSON.stringify(value)}`,
          );
        }
      }
      return value;
    default:
      return String(value);
  }
}

/** A cell value in comparable form for its kind (dates as epoch ms). */
function cellValue(value: unknown, kind: Kind): unknown {
  if (value === null || value === undefined) return null;
  if (kind === "date") return toTime(value);
  if (kind === "number")
    return typeof value === "number" ? value : Number(value);
  if (kind === "boolean")
    return typeof value === "boolean"
      ? value
      : TRUE_WORDS.has(String(value).toLowerCase());
  if (kind === "text") return String(value);
  return value;
}

function toTime(value: unknown): number | null {
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === "number") return value;
  const s = String(value).trim();
  // Date-only strings parse as UTC midnight, like a Postgres DATE.
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s);
  return Number.isNaN(t) ? null : t;
}

/** Compare two non-null comparable values of the same kind. */
function compareValues(a: unknown, b: unknown, kind: Kind): number {
  if (kind === "json") return compareText(jsonbText(a), jsonbText(b));
  if (kind === "text") return compareText(String(a), String(b));
  if (kind === "boolean") return Number(a) - Number(b);
  const x = a as number;
  const y = b as number;
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Code-unit order, like Postgres's "C" collation (PGLite's default). */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function equalValues(a: unknown, b: unknown, kind: Kind): boolean {
  if (kind === "json") return jsonbText(a) === jsonbText(b);
  return compareValues(a, b, kind) === 0;
}

/**
 * Text form of a value, like Postgres's `value::text`: used by global search
 * and is_empty. JSON follows jsonb's output format (keys by length, then
 * bytes; `": "` and `", "` separators).
 */
export function sqlText(value: unknown, type?: ColumnDataType): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return type === "date" && isMidnightUTC(value)
      ? value.toISOString().slice(0, 10)
      : value.toISOString();
  }
  if (typeof value === "object") return jsonbText(value);
  return String(value);
}

function isMidnightUTC(d: Date): boolean {
  return (
    d.getUTCHours() === 0 &&
    d.getUTCMinutes() === 0 &&
    d.getUTCSeconds() === 0 &&
    d.getUTCMilliseconds() === 0
  );
}

function jsonbText(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) return `[${value.map(jsonbText).join(", ")}]`;
  if (typeof value === "object") {
    const keys = Object.keys(value as object).sort(
      (a, b) => a.length - b.length || compareText(a, b),
    );
    return `{${keys.map((k) => `${JSON.stringify(k)}: ${jsonbText((value as Row)[k])}`).join(", ")}}`;
  }
  return JSON.stringify(value);
}

// ─── Three-valued logic ─────────────────────────────────────────────────────

function and3(values: Truth[]): Truth {
  let unknown = false;
  for (const v of values) {
    if (v === false) return false;
    if (v === null) unknown = true;
  }
  return unknown ? null : true;
}

function or3(values: Truth[]): Truth {
  let unknown = false;
  for (const v of values) {
    if (v === true) return true;
    if (v === null) unknown = true;
  }
  return unknown ? null : false;
}

// ─── Filters ────────────────────────────────────────────────────────────────

/**
 * Whether a leaf takes part in the query. Unfilled UI rows (no field, or no
 * value for an operator that needs one) are skipped, as core's builder does.
 */
export function isValidLeaf(c: FilterCondition): boolean {
  return !!(
    c.field &&
    (c.operator === "is_empty" ||
      c.operator === "is_not_empty" ||
      c.valueColumn ||
      (c.value !== null && c.value !== undefined && c.value !== ""))
  );
}

type Test = (row: Row) => Truth;

/** `ILIKE` with `%`/`_` matched literally (core escapes them since 0.10.1). */
function ilike(
  text: string | null,
  needle: string,
  mode: "contains" | "starts" | "ends",
): Truth {
  if (text === null) return null;
  const t = text.toLowerCase();
  const n = needle.toLowerCase();
  if (mode === "starts") return t.startsWith(n);
  if (mode === "ends") return t.endsWith(n);
  return t.includes(n);
}

function compileLeaf(c: FilterCondition, schema: Schema): Test | null {
  if (!isValidLeaf(c)) return null;
  checkColumn(schema, c.field);
  const type = schema.types.get(c.field);
  const kind = kindOf(type);
  const field = c.field;
  const cell = (row: Row) => cellValue(row[field], kind);

  if (c.valueColumn) {
    checkColumn(schema, c.valueColumn);
    if (c.intervalOffset) {
      throw new QueryError(
        "unsupported",
        "TanStack DB adapter does not support interval offsets. Pre-compute date offsets in your collection data instead.",
      );
    }
    const other = c.valueColumn;
    const cmp = comparator(c.operator);
    if (!cmp)
      throw new QueryError(
        "invalid_descriptor",
        `Operator "${c.operator}" does not support column-to-column comparison`,
      );
    const distinct = c.operator === "not_equals"; // IS DISTINCT FROM (#62)
    return (row) => {
      const a = cell(row);
      const b = cellValue(row[other], kind);
      if (a === null || b === null)
        return distinct ? (a === null) !== (b === null) : null;
      return cmp(compareValues(a, b, kind));
    };
  }

  switch (c.operator) {
    case "equals":
    case "not_equals": {
      const v = coerce(c.value, kind, field);
      const negate = c.operator === "not_equals";
      return (row) => {
        const a = cell(row);
        // not_equals is IS DISTINCT FROM: NULL is distinct from any value (#62)
        if (a === null) return negate ? true : null;
        const eq = equalValues(a, v, kind);
        return negate ? !eq : eq;
      };
    }
    case "contains":
    case "not_contains":
    case "starts_with":
    case "ends_with": {
      const needle = String(c.value);
      const mode =
        c.operator === "starts_with"
          ? "starts"
          : c.operator === "ends_with"
            ? "ends"
            : "contains";
      const negate = c.operator === "not_contains";
      return (row) => {
        const t = ilike(sqlText(row[field], type), needle, mode);
        // not_contains is (col IS NULL OR col NOT ILIKE …) (#62)
        return negate ? (t === null ? true : !t) : t;
      };
    }
    case "greater_than":
    case "less_than":
    case "greater_or_equal":
    case "less_or_equal":
    case "is_after":
    case "is_before": {
      const v = coerce(c.value, kind, field);
      const cmp = comparator(c.operator)!;
      return (row) => {
        const a = cell(row);
        if (a === null) return null;
        return cmp(compareValues(a, v, kind));
      };
    }
    case "is_empty":
    case "is_not_empty": {
      const negate = c.operator === "is_not_empty";
      return (row) => {
        const t = sqlText(row[field], type);
        const empty = t === null || t === "";
        return negate ? !empty : empty;
      };
    }
    case "in": {
      const list = Array.isArray(c.value) ? c.value : [];
      if (list.length === 0) return () => false;
      const values = list.map((v) => coerce(v, kind, field));
      return (row) => {
        const a = cell(row);
        if (a === null) return null;
        let unknown = false;
        for (const v of values) {
          if (v === null) unknown = true;
          else if (equalValues(a, v, kind)) return true;
        }
        return unknown ? null : false;
      };
    }
    case "jsonb_has_key":
    case "jsonb_not_has_key": {
      const key = String(c.value);
      const negate = c.operator === "jsonb_not_has_key";
      return (row) => {
        const t = hasKey(row[field], key);
        // jsonb_not_has_key is (col IS NULL OR NOT (col ? key)) (#62)
        return negate ? (t === null ? true : !t) : t;
      };
    }
    default:
      throw new QueryError(
        "unknown_operator",
        `Unknown filter operator: ${(c as FilterCondition).operator}`,
      );
  }
}

/** jsonb `?`: top-level object key, string array element, or string scalar. */
function hasKey(value: unknown, key: string): Truth {
  if (value === null || value === undefined) return null;
  let v = value;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return v === key;
    }
  }
  if (Array.isArray(v)) return v.some((e) => e === key);
  if (typeof v === "object" && v !== null)
    return Object.prototype.hasOwnProperty.call(v, key);
  return v === key;
}

function comparator(op: string): ((cmp: number) => boolean) | null {
  switch (op) {
    case "equals":
      return (x) => x === 0;
    case "not_equals":
      return (x) => x !== 0;
    case "greater_than":
    case "is_after":
      return (x) => x > 0;
    case "less_than":
    case "is_before":
      return (x) => x < 0;
    case "greater_or_equal":
      return (x) => x >= 0;
    case "less_or_equal":
      return (x) => x <= 0;
    default:
      return null;
  }
}

function compileNodes(
  nodes: FilterNode[],
  logic: FilterLogic,
  schema: Schema,
): Test | null {
  const tests: Test[] = [];
  for (const node of nodes) {
    const t = isFilterGroup(node)
      ? compileNodes(node.children, node.logic, schema)
      : compileLeaf(node, schema);
    if (t) tests.push(t);
  }
  if (tests.length === 0) return null;
  if (tests.length === 1) return tests[0];
  return logic === "or"
    ? (row) => or3(tests.map((t) => t(row)))
    : (row) => and3(tests.map((t) => t(row)));
}

export interface FilterInput {
  filters?: FilterNode[];
  filterLogic?: FilterLogic;
  globalSearch?: string;
  searchColumns?: string[];
}

/**
 * Compile filters and global search into one row predicate. Throws a
 * QueryError for unknown columns or values that don't fit the column type.
 */
export function compilePredicate(
  input: FilterInput,
  schema: Schema,
): Predicate {
  const filter = compileNodes(
    input.filters ?? [],
    input.filterLogic ?? "and",
    schema,
  );

  let search: Test | null = null;
  const term = input.globalSearch;
  if (term) {
    const cols = input.searchColumns?.length
      ? input.searchColumns
      : [...schema.allowed];
    for (const col of cols) checkColumn(schema, col);
    search = (row) =>
      or3(
        cols.map((col) =>
          ilike(sqlText(row[col], schema.types.get(col)), term, "contains"),
        ),
      );
  }

  if (!filter && !search) return () => true;
  if (!search) return (row) => filter!(row) === true;
  if (!filter) return (row) => search!(row) === true;
  return (row) => and3([filter(row), search!(row)]) === true;
}

// ─── Sorting ────────────────────────────────────────────────────────────────

interface SortKey {
  get: (row: Row) => unknown;
  kind: Kind;
  desc: boolean;
}

function sortRows(rows: Row[], keys: SortKey[]): Row[] {
  if (keys.length === 0) return rows;
  // Decorate once so each comparison doesn't re-parse dates
  const decorated = rows.map((row, i) => ({
    row,
    i,
    vals: keys.map((k) => cellValue(k.get(row), k.kind)),
  }));
  decorated.sort((a, b) => {
    for (let k = 0; k < keys.length; k++) {
      const x = a.vals[k];
      const y = b.vals[k];
      const { kind, desc } = keys[k];
      if (x === null && y === null) continue;
      // Postgres: NULLS LAST for ASC, NULLS FIRST for DESC — i.e. NULL is largest
      if (x === null) return desc ? -1 : 1;
      if (y === null) return desc ? 1 : -1;
      const c = compareValues(x, y, kind);
      if (c !== 0) return desc ? -c : c;
    }
    return a.i - b.i; // stable
  });
  return decorated.map((d) => d.row);
}

/** ORDER BY for flat queries. Unknown columns are an error, as in SQL. */
export function sortFlat(
  rows: Row[],
  sorting: SortConfig[] | undefined,
  schema: Schema,
): Row[] {
  if (!sorting?.length) return rows;
  const keys = sorting.map((s) => {
    checkColumn(schema, s.column);
    return {
      get: (row: Row) => row[s.column],
      kind: kindOf(schema.types.get(s.column)),
      desc: s.direction === "desc",
    };
  });
  return sortRows(rows, keys);
}

export function paginate<T>(rows: T[], page?: number, pageSize?: number): T[] {
  if (page == null || pageSize == null) return rows;
  if (
    !Number.isSafeInteger(pageSize) ||
    pageSize <= 0 ||
    !Number.isSafeInteger(page) ||
    page < 0
  ) {
    throw new QueryError(
      "invalid_descriptor",
      "page must be a non-negative integer and pageSize a positive integer",
    );
  }
  return rows.slice(page * pageSize, (page + 1) * pageSize);
}

// ─── Grouping ───────────────────────────────────────────────────────────────

interface AggSpec {
  alias: string;
  fn: AggregationConfig["function"];
  column: string | null; // null = COUNT(*)
}

function aggregateSpecs(grouping: GroupConfig[], schema: Schema): AggSpec[] {
  const specs = new Map<string, AggSpec>();
  for (const g of grouping) {
    for (const agg of g.aggregations ?? []) {
      const countAll =
        agg.function === "count" && (!agg.column || agg.column === "*");
      if (!countAll) checkColumn(schema, agg.column);
      const alias = aggregationAlias(agg);
      const spec: AggSpec = {
        alias,
        fn: agg.function,
        column: countAll ? null : agg.column,
      };
      const existing = specs.get(alias);
      if (
        alias === "_count" ||
        (existing &&
          (existing.fn !== spec.fn || existing.column !== spec.column))
      ) {
        throw new QueryError(
          "invalid_descriptor",
          `Duplicate aggregate alias: ${JSON.stringify(alias)}`,
        );
      }
      specs.set(alias, spec);
    }
  }
  return [...specs.values()];
}

function aggregate(
  rows: Row[],
  fn: AggSpec["fn"],
  column: string | null,
  schema: Schema,
): unknown {
  if (column === null) return rows.length; // COUNT(*)
  const kind = kindOf(schema.types.get(column));
  const values = rows
    .map((r) => r[column])
    .filter((v) => v !== null && v !== undefined);
  switch (fn) {
    case "count":
      return values.length;
    case "sum":
      return values.length
        ? values.reduce((s: number, v) => s + Number(v), 0)
        : null;
    case "avg":
      return values.length
        ? values.reduce((s: number, v) => s + Number(v), 0) / values.length
        : null;
    case "min":
    case "max": {
      if (!values.length) return null;
      let best = values[0];
      for (const v of values.slice(1)) {
        const c = compareValues(
          cellValue(v, kind),
          cellValue(best, kind),
          kind,
        );
        if (fn === "min" ? c < 0 : c > 0) best = v;
      }
      return best;
    }
  }
}

export interface GroupInput {
  grouping: GroupConfig[];
  sorting?: SortConfig[];
  aggregateFilters?: AggregateFilter[];
  page?: number;
  pageSize?: number;
}

/**
 * GROUP BY + aggregates + HAVING + ORDER BY + LIMIT/OFFSET over already
 * filtered rows, mirroring core's buildGroupSummaryQuery. Each result row
 * holds the group columns, `_count` (COUNT(*)) and the declared aggregations.
 */
export function groupRows(
  rows: Row[],
  input: GroupInput,
  schema: Schema,
): Row[] {
  const groupCols = input.grouping.map((g) => g.column);
  for (const col of groupCols) checkColumn(schema, col);
  const specs = aggregateSpecs(input.grouping, schema);

  // GROUP BY (NULLs form one group)
  const buckets = new Map<string, { values: unknown[]; rows: Row[] }>();
  for (const row of rows) {
    const values = groupCols.map((c) => row[c] ?? null);
    const key = JSON.stringify(
      values.map((v, i) => groupKeyPart(v, schema.types.get(groupCols[i]))),
    );
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { values, rows: [] }));
    b.rows.push(row);
  }

  let groups = [...buckets.values()].map((b) => {
    const out: Row = {};
    groupCols.forEach((c, i) => (out[c] = b.values[i]));
    for (const s of specs)
      out[s.alias] = aggregate(b.rows, s.fn, s.column, schema);
    out._count = b.rows.length;
    return { out, rows: b.rows };
  });

  // HAVING: incomplete or non-numeric values are skipped, as in core
  const having = (input.aggregateFilters ?? []).flatMap((af) => {
    const raw = af.value as unknown;
    if (raw === null || raw === undefined || raw === "") return [];
    const value = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(value)) return [];
    const countAll =
      af.function === "count" && (!af.column || af.column === "*");
    if (!countAll && !af.column)
      throw new QueryError(
        "invalid_descriptor",
        "Non-count aggregate filters require a column",
      );
    if (!countAll) checkColumn(schema, af.column!);
    const cmp = comparator(af.operator);
    if (!cmp)
      throw new QueryError(
        "unknown_operator",
        `Invalid aggregate operator: ${af.operator}`,
      );
    return [
      { fn: af.function, column: countAll ? null : af.column!, value, cmp },
    ];
  });
  if (having.length) {
    groups = groups.filter((g) =>
      having.every((h) => {
        const v = aggregate(g.rows, h.fn, h.column, schema);
        if (v === null) return false; // comparison with NULL is unknown
        return h.cmp(Number(v) - h.value);
      }),
    );
  }

  // ORDER BY: requested group columns / _count / aggregate aliases, then the
  // remaining group columns as a tiebreak. With no sorting, the SQL has no
  // ORDER BY; group-column order is used here so results are deterministic.
  const aliasKinds = new Map(specs.map((s) => [s.alias, aggKind(s, schema)]));
  const keys: SortKey[] = [];
  const sorted = new Set<string>();
  for (const s of input.sorting ?? []) {
    const desc = s.direction === "desc";
    if (s.column === "_count") {
      keys.push({ get: (r) => r._count, kind: "number", desc });
    } else if (aliasKinds.has(s.column) && !groupCols.includes(s.column)) {
      keys.push({
        get: (r) => r[s.column],
        kind: aliasKinds.get(s.column)!,
        desc,
      });
    } else if (groupCols.includes(s.column)) {
      sorted.add(s.column);
      keys.push({
        get: (r) => r[s.column],
        kind: kindOf(schema.types.get(s.column)),
        desc,
      });
    }
    // anything else is ignored, as in core
  }
  for (const c of groupCols) {
    if (!sorted.has(c))
      keys.push({
        get: (r) => r[c],
        kind: kindOf(schema.types.get(c)),
        desc: false,
      });
  }

  const ordered = sortRows(
    groups.map((g) => g.out),
    keys,
  );
  return paginate(ordered, input.page, input.pageSize);
}

function aggKind(s: AggSpec, schema: Schema): Kind {
  if (s.fn === "count" || s.fn === "sum" || s.fn === "avg" || s.column === null)
    return "number";
  return kindOf(schema.types.get(s.column));
}

function groupKeyPart(v: unknown, type?: ColumnDataType): unknown {
  if (v === null || v === undefined) return { null: true };
  if (v instanceof Date) return { d: v.getTime() };
  if (typeof v === "object") return { j: jsonbText(v) };
  return { [typeof v]: type === "date" ? toTime(v) : v };
}

/** Group detail: rows whose group columns equal the given values (NULL = IS NULL). */
export function compileGroupValues(
  groupValues: { column: string; value: unknown }[],
  schema: Schema,
): Predicate {
  const tests = groupValues.map(({ column, value }) => {
    checkColumn(schema, column);
    const kind = kindOf(schema.types.get(column));
    if (value === null || value === undefined) {
      return (row: Row) => row[column] === null || row[column] === undefined;
    }
    const v = coerce(value, kind, column);
    return (row: Row) => {
      const a = cellValue(row[column], kind);
      return a !== null && equalValues(a, v, kind);
    };
  });
  return (row) => tests.every((t) => t(row));
}

// ─── Suggestions ────────────────────────────────────────────────────────────

/**
 * Distinct non-NULL values as text, sorted, at most 200, like the PGLite
 * adapter's `SELECT DISTINCT col::text`. JSON columns list their top-level keys.
 */
export function distinctValues(
  rows: Row[],
  column: string,
  schema: Schema,
): string[] {
  checkColumn(schema, column);
  const type = schema.types.get(column);
  const out = new Set<string>();
  for (const row of rows) {
    const v = row[column];
    if (v === null || v === undefined) continue;
    if (type === "json") {
      const obj = typeof v === "string" ? safeParse(v) : v;
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        for (const k of Object.keys(obj)) out.add(k);
      }
    } else {
      out.add(sqlText(v, type)!);
    }
  }
  return [...out].sort(compareText).slice(0, 200);
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/** MIN/MAX of a number column; null when it isn't numeric or has no values. */
export function numericRange(
  rows: Row[],
  column: string,
  schema: Schema,
): { min: number; max: number } | null {
  checkColumn(schema, column);
  if (schema.types.get(column) !== "number") return null;
  let min = Infinity;
  let max = -Infinity;
  for (const row of rows) {
    const v = row[column];
    if (v === null || v === undefined) continue;
    const n = Number(v);
    if (n < min) min = n;
    if (n > max) max = n;
  }
  return min === Infinity ? null : { min, max };
}

// ─── Rows out ───────────────────────────────────────────────────────────────

/** Virtual properties TanStack DB adds to live query results. */
const VIRTUAL_PROPS = ["$synced", "$origin", "$key", "$collectionId"];

/** Copy a row without TanStack DB's virtual properties. */
export function cleanRow(row: Row): Row {
  if (!VIRTUAL_PROPS.some((p) => p in row)) return row;
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (!VIRTUAL_PROPS.includes(k)) out[k] = v;
  }
  return out;
}
