/**
 * SQL Query Builder for GridLite
 *
 * Translates FilterCondition[], SortConfig[], GroupConfig[], and pagination
 * into parameterized SQL queries. All user input is parameterized — never
 * interpolated into SQL strings.
 *
 * Column names are validated against an allowlist (from schema introspection)
 * to prevent SQL injection via identifier manipulation.
 */

import type {
  AggregateFilter,
  AggregateFilterOperator,
  FilterCondition,
  FilterLogic,
  FilterNode,
  SortConfig,
  GroupConfig,
  ParameterizedQuery,
  AggregateFunction,
  AggregationConfig,
} from "../types.js";
import { isFilterGroup, isValidInterval } from "../types.js";
import { GridLiteQueryError } from "../errors.js";

// ─── Source Resolution ──────────────────────────────────────────────────────

/**
 * Resolve a FROM clause from either a table name or a raw SQL source.
 * When `source` is provided, it's used as a subquery: `(source) AS _gridlite_sub`.
 * When `table` is provided, it's quoted as an identifier: `"table"`.
 */
export function resolveFrom(table?: string, source?: string): string {
  if (source) {
    return `(${normaliseSource(source)}) AS _gridlite_sub`;
  }
  if (table) {
    // Optional schema qualification: "schema.table" -> "schema"."table"
    const parts = table.split(".");
    if (parts.length > 2) {
      throw new Error(`Invalid table name: ${JSON.stringify(table)}`);
    }
    return parts.map((part) => quoteIdentifier(part)).join(".");
  }
  throw new Error("Either `table` or `source` must be provided");
}

/**
 * Prepare a raw SQL source for use as a subquery.
 * - Strips trailing semicolons/whitespace (`SELECT ...;` would be a syntax error).
 * - Ends with a newline when the source has a `--` comment, so a trailing
 *   comment can't swallow the closing parenthesis and alias.
 * - Rejects `$n` placeholders: there is no way to bind source parameters, and
 *   they would silently collide with the filter parameters numbered from $1.
 */
function normaliseSource(source: string): string {
  const trimmed = source.replace(/[\s;]+$/, "");
  // Ignore $n inside single-quoted string literals ('Price: $5').
  const withoutLiterals = trimmed.replace(/'(?:[^']|'')*'/g, "''");
  if (/\$\d/.test(withoutLiterals)) {
    throw new Error(
      "Raw query source must not contain $n parameter placeholders; inline the values or use filters",
    );
  }
  return trimmed.includes("--") ? `${trimmed}\n` : trimmed;
}

// ─── Column Name Validation ─────────────────────────────────────────────────

/**
 * Valid SQL identifier pattern: letters, digits, underscores.
 * Rejects anything that could be used for SQL injection via identifiers.
 */
const VALID_IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/**
 * Validate and quote a column name as a SQL identifier.
 * Throws if the name is not a valid identifier.
 *
 * When `allowedColumns` is provided, also checks the name is in the allowlist.
 */
export function quoteIdentifier(
  name: string,
  allowedColumns?: string[],
): string {
  const hasAllowlist = !!allowedColumns && allowedColumns.length > 0;

  // Names from the allowlist come from schema introspection, so legal Postgres
  // identifiers like "First Name" or "café" are accepted. Quoting doubles any
  // embedded double quote, which keeps them injection-safe.
  if (hasAllowlist && allowedColumns!.includes(name)) {
    if (name.length === 0 || name.includes("\0")) {
      throw new GridLiteQueryError(
        "unknown_column",
        `Invalid column name: ${JSON.stringify(name)}`,
      );
    }
    return `"${name.replace(/"/g, '""')}"`;
  }

  if (!VALID_IDENTIFIER.test(name)) {
    throw new GridLiteQueryError(
      "unknown_column",
      `Invalid column name: ${JSON.stringify(name)}`,
    );
  }
  if (hasAllowlist) {
    throw new GridLiteQueryError(
      "unknown_column",
      `Column not found: ${JSON.stringify(name)}`,
    );
  }
  return `"${name}"`;
}

// ─── WHERE Clause Builder ───────────────────────────────────────────────────

/**
 * Build a WHERE clause from filter conditions.
 *
 * Returns `{ sql: string, params: unknown[] }` where sql is empty string
 * if there are no valid conditions.
 *
 * @param conditions - Filter conditions from the UI
 * @param logic - 'and' or 'or' between conditions
 * @param paramOffset - Starting parameter index (for $1, $2, ...) when composing with other clauses
 * @param allowedColumns - Optional allowlist of column names from schema introspection
 */
export function buildWhereClause(
  conditions: FilterCondition[],
  logic: FilterLogic = "and",
  paramOffset: number = 0,
  allowedColumns?: string[],
): ParameterizedQuery {
  // Filter out invalid conditions
  const valid = conditions.filter(
    (c) =>
      c.field &&
      (c.operator === "is_empty" ||
        c.operator === "is_not_empty" ||
        c.valueColumn ||
        (c.value !== null && c.value !== undefined && c.value !== "")),
  );

  if (valid.length === 0) {
    return { sql: "", params: [] };
  }

  const parts: string[] = [];
  const params: unknown[] = [];
  let paramIndex = paramOffset + 1; // PostgreSQL params are 1-indexed

  for (const condition of valid) {
    const col = quoteIdentifier(condition.field, allowedColumns);
    const result = buildConditionSQL(
      col,
      condition,
      paramIndex,
      allowedColumns,
    );
    parts.push(result.sql);
    params.push(...result.params);
    paramIndex += result.params.length;
  }

  const joiner = logic === "or" ? " OR " : " AND ";
  const sql = `WHERE ${parts.join(joiner)}`;

  return { sql, params };
}

/**
 * Build a comparison SQL fragment for column-to-column mode.
 * Maps the operator to the appropriate SQL comparison.
 */
function buildComparisonSQL(
  lhs: string,
  operator: FilterCondition["operator"],
  rhs: string,
): ParameterizedQuery {
  switch (operator) {
    case "equals":
      return { sql: `${lhs} = ${rhs}`, params: [] };
    case "not_equals":
      // Negative operators include NULLs (#62)
      return { sql: `${lhs} IS DISTINCT FROM ${rhs}`, params: [] };
    case "greater_than":
    case "is_after":
      return { sql: `${lhs} > ${rhs}`, params: [] };
    case "less_than":
    case "is_before":
      return { sql: `${lhs} < ${rhs}`, params: [] };
    case "greater_or_equal":
      return { sql: `${lhs} >= ${rhs}`, params: [] };
    case "less_or_equal":
      return { sql: `${lhs} <= ${rhs}`, params: [] };
    default:
      throw new GridLiteQueryError(
        "invalid_descriptor",
        `Operator "${operator}" does not support column-to-column comparison`,
      );
  }
}

// ─── LIKE Escaping ──────────────────────────────────────────────────────────

/** ESCAPE clause paired with escapeLike(): backslash is the escape character. */
const LIKE_ESCAPE = "ESCAPE '\\'";

/**
 * Escape LIKE metacharacters so a user's value matches literally:
 * `100%` matches "100%", not "1000"; `a_b` doesn't match "axb".
 * Must be used together with LIKE_ESCAPE.
 */
function escapeLike(value: unknown): string {
  return String(value).replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Build SQL for a single filter condition.
 *
 * When `condition.valueColumn` is set, compares against another column
 * instead of a parameterized literal value.
 */
function buildConditionSQL(
  quotedCol: string,
  condition: FilterCondition,
  paramIndex: number,
  allowedColumns?: string[],
): ParameterizedQuery {
  const p = (offset: number = 0) => `$${paramIndex + offset}`;

  // Column-to-column comparison mode
  if (condition.valueColumn) {
    const rhsCol = quoteIdentifier(condition.valueColumn, allowedColumns);
    let rhs = rhsCol;
    if (condition.intervalOffset) {
      const trimmed = condition.intervalOffset.trim();
      if (!isValidInterval(trimmed)) {
        throw new GridLiteQueryError(
          "invalid_descriptor",
          `Invalid interval: ${JSON.stringify(condition.intervalOffset)}`,
        );
      }
      rhs = `${rhsCol} + INTERVAL '${trimmed}'`;
    }
    return buildComparisonSQL(quotedCol, condition.operator, rhs);
  }

  switch (condition.operator) {
    // String operators
    case "equals":
      return { sql: `${quotedCol} = ${p()}`, params: [condition.value] };

    // Negative operators include NULL rows (#62): a NULL cell is "not equal
    // to", "doesn't contain" and "doesn't have" any value.
    case "not_equals":
      return {
        sql: `${quotedCol} IS DISTINCT FROM ${p()}`,
        params: [condition.value],
      };

    case "contains":
      return {
        sql: `${quotedCol} ILIKE '%%' || ${p()} || '%%' ${LIKE_ESCAPE}`,
        params: [escapeLike(condition.value)],
      };

    case "not_contains":
      return {
        sql: `(${quotedCol} IS NULL OR ${quotedCol} NOT ILIKE '%%' || ${p()} || '%%' ${LIKE_ESCAPE})`,
        params: [escapeLike(condition.value)],
      };

    case "starts_with":
      return {
        sql: `${quotedCol} ILIKE ${p()} || '%%' ${LIKE_ESCAPE}`,
        params: [escapeLike(condition.value)],
      };

    case "ends_with":
      return {
        sql: `${quotedCol} ILIKE '%%' || ${p()} ${LIKE_ESCAPE}`,
        params: [escapeLike(condition.value)],
      };

    case "is_empty":
      return {
        sql: `(${quotedCol} IS NULL OR ${quotedCol}::text = '')`,
        params: [],
      };

    case "is_not_empty":
      return {
        sql: `(${quotedCol} IS NOT NULL AND ${quotedCol}::text != '')`,
        params: [],
      };

    // Numeric operators
    case "greater_than":
      return { sql: `${quotedCol} > ${p()}`, params: [condition.value] };

    case "less_than":
      return { sql: `${quotedCol} < ${p()}`, params: [condition.value] };

    case "greater_or_equal":
      return { sql: `${quotedCol} >= ${p()}`, params: [condition.value] };

    case "less_or_equal":
      return { sql: `${quotedCol} <= ${p()}`, params: [condition.value] };

    // Date operators
    case "is_before":
      return { sql: `${quotedCol} < ${p()}`, params: [condition.value] };

    case "is_after":
      return { sql: `${quotedCol} > ${p()}`, params: [condition.value] };

    // Set membership
    case "in": {
      const values = condition.value as unknown[];
      if (!Array.isArray(values) || values.length === 0) {
        return { sql: `FALSE`, params: [] };
      }
      const placeholders = values
        .map((_, i) => `$${paramIndex + i}`)
        .join(", ");
      return {
        sql: `${quotedCol} IN (${placeholders})`,
        params: [...values],
      };
    }

    // JSONB operators
    case "jsonb_has_key":
      return { sql: `${quotedCol} ? ${p()}::text`, params: [condition.value] };

    case "jsonb_not_has_key":
      return {
        sql: `(${quotedCol} IS NULL OR NOT (${quotedCol} ? ${p()}::text))`,
        params: [condition.value],
      };

    default:
      throw new GridLiteQueryError(
        "unknown_operator",
        `Unknown filter operator: ${(condition as FilterCondition).operator}`,
      );
  }
}

// ─── WHERE Clause Builder (FilterNode[] — supports nested groups) ────────────

/**
 * Validate whether a leaf condition has a usable value.
 */
function isValidLeaf(c: FilterCondition): boolean {
  return !!(
    c.field &&
    (c.operator === "is_empty" ||
      c.operator === "is_not_empty" ||
      c.valueColumn ||
      (c.value !== null && c.value !== undefined && c.value !== ""))
  );
}

/**
 * Build a WHERE clause from a tree of FilterNode[].
 *
 * Supports nested FilterGroup nodes (recursive). Leaf FilterCondition
 * nodes are handled identically to the flat buildWhereClause.
 *
 * @param nodes - Array of FilterNode (conditions or groups)
 * @param logic - Logic to join the top-level nodes ('and' or 'or')
 * @param paramOffset - Starting parameter index (for $1, $2, ...)
 * @param allowedColumns - Optional allowlist of column names
 */
export function buildWhereClauseFromNodes(
  nodes: FilterNode[],
  logic: FilterLogic = "and",
  paramOffset: number = 0,
  allowedColumns?: string[],
): ParameterizedQuery {
  const result = buildNodeList(nodes, logic, paramOffset, allowedColumns);
  if (!result.sql) {
    return { sql: "", params: [] };
  }
  return { sql: `WHERE ${result.sql}`, params: result.params };
}

/**
 * Internal recursive builder. Returns the SQL fragment (without WHERE prefix)
 * and collected params.
 */
function buildNodeList(
  nodes: FilterNode[],
  logic: FilterLogic,
  paramOffset: number,
  allowedColumns?: string[],
): ParameterizedQuery & { partCount: number } {
  const parts: string[] = [];
  const params: unknown[] = [];
  let paramIndex = paramOffset + 1; // PostgreSQL params are 1-indexed

  for (const node of nodes) {
    if (isFilterGroup(node)) {
      // Recursive: build the group's children with the group's own logic
      if (node.children.length === 0) continue;
      const groupResult = buildNodeList(
        node.children,
        node.logic,
        paramIndex - 1, // convert back to offset (0-based)
        allowedColumns,
      );
      if (groupResult.sql) {
        parts.push(`(${groupResult.sql})`);
        params.push(...groupResult.params);
        paramIndex += groupResult.params.length;
      }
    } else {
      // Leaf condition
      if (!isValidLeaf(node)) continue;
      const col = quoteIdentifier(node.field, allowedColumns);
      const result = buildConditionSQL(col, node, paramIndex, allowedColumns);
      parts.push(result.sql);
      params.push(...result.params);
      paramIndex += result.params.length;
    }
  }

  if (parts.length === 0) {
    return { sql: "", params: [], partCount: 0 };
  }

  const joiner = logic === "or" ? " OR " : " AND ";
  return { sql: parts.join(joiner), params, partCount: parts.length };
}

// ─── WHERE Composition ──────────────────────────────────────────────────────

interface FilterAndSearchInputs {
  filters: FilterNode[];
  filterLogic: FilterLogic;
  allowedColumns?: string[];
  globalSearch?: string;
  searchColumns?: string[];
}

/**
 * Build the AND-able parts of a WHERE clause: the user's filter tree and the
 * global search clause. A multi-part OR filter is parenthesised so that ANDing
 * it with search (or any other constraint) can't change its meaning:
 * `(a OR b) AND search`, never `a OR b AND search`.
 */
function buildFilterAndSearchParts(
  inputs: FilterAndSearchInputs,
  paramOffset: number = 0,
): { parts: string[]; params: unknown[] } {
  const { filters, filterLogic, allowedColumns, globalSearch, searchColumns } =
    inputs;
  const parts: string[] = [];
  const params: unknown[] = [];

  const filter = buildNodeList(
    filters,
    filterLogic,
    paramOffset,
    allowedColumns,
  );
  if (filter.sql) {
    const needsParens = filterLogic === "or" && filter.partCount > 1;
    parts.push(needsParens ? `(${filter.sql})` : filter.sql);
    params.push(...filter.params);
  }

  const searchCols = searchColumns ?? allowedColumns ?? [];
  const search = buildGlobalSearchClause(
    globalSearch ?? "",
    searchCols,
    paramOffset + params.length,
    allowedColumns,
  );
  if (search.sql) {
    parts.push(search.sql);
    params.push(...search.params);
  }

  return { parts, params };
}

/** Join independently-built WHERE parts with AND. Each part must already be self-contained. */
function combineWhere(parts: string[]): string {
  return parts.length > 0 ? `WHERE ${parts.join(" AND ")}` : "";
}

// ─── ORDER BY Clause Builder ────────────────────────────────────────────────

/**
 * Build an ORDER BY clause from sort configurations.
 */
export function buildOrderByClause(
  sorting: SortConfig[],
  allowedColumns?: string[],
): string {
  if (sorting.length === 0) return "";

  const parts = sorting.map((s) => {
    const col = quoteIdentifier(s.column, allowedColumns);
    const dir = s.direction === "desc" ? "DESC" : "ASC";
    return `${col} ${dir}`;
  });

  return `ORDER BY ${parts.join(", ")}`;
}

// ─── HAVING Clause Builder ──────────────────────────────────────────────────

function mapAggregateOperator(op: AggregateFilterOperator): string {
  switch (op) {
    case "greater_than":
      return ">";
    case "less_than":
      return "<";
    case "greater_or_equal":
      return ">=";
    case "less_or_equal":
      return "<=";
    case "equals":
      return "=";
    case "not_equals":
      return "!=";
    default:
      throw new GridLiteQueryError(
        "unknown_operator",
        `Unknown aggregate filter operator: ${op}`,
      );
  }
}

/**
 * Build a HAVING clause from aggregate filter conditions.
 *
 * Generates `HAVING COUNT(*) > $1 AND SUM("salary") >= $2` etc.
 * All values are parameterized. Column names go through quoteIdentifier.
 */
export function buildHavingClause(
  aggregateFilters: AggregateFilter[],
  paramOffset: number = 0,
  allowedColumns?: string[],
): ParameterizedQuery {
  if (aggregateFilters.length === 0) {
    return { sql: "", params: [] };
  }

  const parts: string[] = [];
  const params: unknown[] = [];
  let paramIndex = paramOffset + 1;

  for (const af of aggregateFilters) {
    if (!VALID_AGGREGATES.includes(af.function)) {
      throw new GridLiteQueryError(
        "invalid_descriptor",
        `Invalid aggregate function: ${af.function}`,
      );
    }

    let aggExpr: string;
    if (af.function === "count" && (!af.column || af.column === "*")) {
      aggExpr = "COUNT(*)";
    } else if (af.column) {
      const col = quoteIdentifier(af.column, allowedColumns);
      aggExpr = `${af.function.toUpperCase()}(${col})`;
    } else {
      throw new GridLiteQueryError(
        "invalid_descriptor",
        "Non-count aggregate filters require a column",
      );
    }

    // Skip incomplete or non-numeric values (e.g. a cleared input), as
    // buildWhereClause skips unfilled rows; a NULL parameter would match nothing.
    const raw = af.value as unknown;
    if (raw === null || raw === undefined || raw === "") continue;
    const value = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(value)) continue;

    const op = mapAggregateOperator(af.operator);
    parts.push(`${aggExpr} ${op} $${paramIndex}`);
    params.push(value);
    paramIndex++;
  }

  if (parts.length === 0) {
    return { sql: "", params: [] };
  }

  return {
    sql: `HAVING ${parts.join(" AND ")}`,
    params,
  };
}

// ─── Group ORDER BY Clause Builder ─────────────────────────────────────────

/** Virtual column names valid in GROUP BY sort contexts */
export const GROUP_VIRTUAL_COLUMNS = ["_count"] as const;
export type GroupVirtualColumn = (typeof GROUP_VIRTUAL_COLUMNS)[number];

/**
 * Build an ORDER BY clause for grouped queries.
 *
 * Allows sorting by group columns and virtual columns like `_count`.
 * The `_count` virtual column maps to `COUNT(*)` in the SQL output.
 * Non-group, non-virtual columns are silently filtered out.
 */
export function buildGroupOrderByClause(
  sorting: SortConfig[],
  groupColumns: string[],
  allowedColumns?: string[],
  aggregateAliases: string[] = [],
): string {
  if (sorting.length === 0) return "";

  const aliasSet = new Set(aggregateAliases);
  const validColumns = new Set<string>([
    ...groupColumns,
    ...GROUP_VIRTUAL_COLUMNS,
    ...aggregateAliases,
  ]);

  const sortedGroupColumns = new Set<string>();
  const parts = sorting
    .filter((s) => validColumns.has(s.column))
    .map((s) => {
      const dir = s.direction === "desc" ? "DESC" : "ASC";
      if (s.column === "_count") {
        return `COUNT(*) ${dir}`;
      }
      if (aliasSet.has(s.column) && !groupColumns.includes(s.column)) {
        // Output-column alias of a declared aggregation (e.g. "avg_salary")
        return `${quoteIdentifier(s.column, aggregateAliases)} ${dir}`;
      }
      sortedGroupColumns.add(s.column);
      const col = quoteIdentifier(s.column, allowedColumns);
      return `${col} ${dir}`;
    });

  // Group columns not already sorted act as a tiebreak, so equal counts or
  // aggregates paginate deterministically. If every requested sort was
  // filtered out, this falls back to group-column order.
  for (const g of groupColumns) {
    if (!sortedGroupColumns.has(g)) {
      parts.push(`${quoteIdentifier(g, allowedColumns)} ASC`);
    }
  }

  return `ORDER BY ${parts.join(", ")}`;
}

// ─── GROUP BY Clause Builder ────────────────────────────────────────────────

/** Output column name for an aggregation: its alias, or `<fn>_<column>` (`count_all` for COUNT(*)). */
export function aggregationAlias(agg: AggregationConfig): string {
  if (agg.alias) return agg.alias;
  if (agg.function === "count" && (!agg.column || agg.column === "*")) {
    return "count_all";
  }
  return `${agg.function}_${agg.column}`;
}

const VALID_AGGREGATES: AggregateFunction[] = [
  "count",
  "sum",
  "avg",
  "min",
  "max",
];

/**
 * Build GROUP BY clause and adjust SELECT for grouped queries.
 *
 * Returns the GROUP BY clause and the SELECT column list.
 */
export function buildGroupByClause(
  grouping: GroupConfig[],
  allowedColumns?: string[],
): { selectColumns: string; groupBy: string } {
  if (grouping.length === 0) {
    return { selectColumns: "*", groupBy: "" };
  }

  const groupCols = grouping.map((g) =>
    quoteIdentifier(g.column, allowedColumns),
  );

  const aggParts: string[] = [];
  // alias -> SQL expression; "_count" is reserved for the built-in COUNT(*)
  const aliases = new Map<string, string>([["_count", "COUNT(*)"]]);
  for (const group of grouping) {
    if (group.aggregations) {
      for (const agg of group.aggregations) {
        if (!VALID_AGGREGATES.includes(agg.function)) {
          throw new GridLiteQueryError(
            "invalid_descriptor",
            `Invalid aggregate function: ${agg.function}`,
          );
        }
        const isCountAll =
          agg.function === "count" && (!agg.column || agg.column === "*");
        const expr = isCountAll
          ? "COUNT(*)"
          : `${agg.function.toUpperCase()}(${quoteIdentifier(agg.column, allowedColumns)})`;
        const alias = aggregationAlias(agg);

        const existing = aliases.get(alias);
        if (existing !== undefined) {
          if (existing === expr && alias !== "_count") continue; // exact duplicate
          throw new GridLiteQueryError(
            "invalid_descriptor",
            `Duplicate aggregate alias: ${JSON.stringify(alias)}`,
          );
        }
        aliases.set(alias, expr);
        aggParts.push(`${expr} AS ${quoteIdentifier(alias)}`);
      }
    }
  }

  // Always include COUNT(*) for grouped results
  aggParts.push('COUNT(*) AS "_count"');

  const selectColumns = [...groupCols, ...aggParts].join(", ");
  const groupBy = `GROUP BY ${groupCols.join(", ")}`;

  return { selectColumns, groupBy };
}

// ─── Pagination ─────────────────────────────────────────────────────────────

/**
 * Build LIMIT/OFFSET clause for pagination.
 *
 * The values are interpolated, so they are validated strictly: only safe
 * integers reach the SQL string (no strings, NaN, fractions or Infinity).
 */
export function buildPaginationClause(page: number, pageSize: number): string {
  if (!Number.isSafeInteger(pageSize) || pageSize <= 0) {
    throw new GridLiteQueryError(
      "invalid_descriptor",
      `pageSize must be positive and a safe integer, got ${JSON.stringify(pageSize)}`,
    );
  }
  if (!Number.isSafeInteger(page) || page < 0) {
    throw new GridLiteQueryError(
      "invalid_descriptor",
      `page must be non-negative and a safe integer, got ${JSON.stringify(page)}`,
    );
  }

  const offset = page * pageSize;
  if (!Number.isSafeInteger(offset)) {
    throw new GridLiteQueryError(
      "invalid_descriptor",
      "page * pageSize exceeds the safe integer range",
    );
  }
  return `LIMIT ${pageSize} OFFSET ${offset}`;
}

// ─── Global Search ──────────────────────────────────────────────────────────

/**
 * Build a WHERE-compatible clause for global search across text columns.
 *
 * Generates `(col1::text ILIKE '%%' || $N || '%%' OR col2::text ILIKE ...)`
 * using a single parameter for the search term. The `::text` cast allows
 * searching non-text columns (numbers, dates, booleans) as strings.
 *
 * @param searchTerm - The search string
 * @param textColumns - Column names to search across
 * @param paramOffset - Starting parameter index
 * @param allowedColumns - Optional allowlist
 */
export function buildGlobalSearchClause(
  searchTerm: string,
  textColumns: string[],
  paramOffset: number = 0,
  allowedColumns?: string[],
): ParameterizedQuery {
  if (!searchTerm || textColumns.length === 0) {
    return { sql: "", params: [] };
  }

  const paramIndex = paramOffset + 1;
  const p = `$${paramIndex}`;

  const parts = textColumns.map((col) => {
    const quoted = quoteIdentifier(col, allowedColumns);
    return `${quoted}::text ILIKE '%%' || ${p} || '%%' ${LIKE_ESCAPE}`;
  });

  return {
    sql: `(${parts.join(" OR ")})`,
    params: [escapeLike(searchTerm)],
  };
}

// ─── Grouped View Queries ───────────────────────────────────────────────────

export interface GroupSummaryOptions {
  /** Table name (mutually exclusive with `source`) */
  table?: string;
  /** Raw SQL subquery source (mutually exclusive with `table`) */
  source?: string;
  /** Group columns (max 3) */
  grouping: GroupConfig[];
  /** Filter conditions (or nested groups) to apply before grouping */
  filters?: FilterNode[];
  /** Filter logic */
  filterLogic?: FilterLogic;
  /** Allowed column names */
  allowedColumns?: string[];
  /** Global search term */
  globalSearch?: string;
  /** Columns to search for global search */
  searchColumns?: string[];
  /** Sorting for the group results */
  sorting?: SortConfig[];
  /** Pagination for groups */
  page?: number;
  /** Page size for groups */
  pageSize?: number;
  /** Aggregate filters (HAVING clause) */
  aggregateFilters?: AggregateFilter[];
}

/**
 * Build a query that returns distinct group values with COUNT(*) and
 * optional aggregations. Used for the group header rows.
 *
 * Example output for grouping by department with avg(salary):
 *   SELECT "department", COUNT(*) AS "_count", AVG("salary") AS "avg_salary"
 *   FROM "employees" WHERE ... GROUP BY "department" ORDER BY "department"
 */
export function buildGroupSummaryQuery(
  options: GroupSummaryOptions,
): ParameterizedQuery {
  const {
    table,
    source,
    grouping,
    filters = [],
    filterLogic = "and",
    allowedColumns,
    globalSearch,
    searchColumns,
    sorting = [],
    page,
    pageSize,
    aggregateFilters = [],
  } = options;

  if (grouping.length === 0) {
    throw new GridLiteQueryError(
      "invalid_descriptor",
      "buildGroupSummaryQuery requires at least one group",
    );
  }

  const fromClause = resolveFrom(table, source);
  const { selectColumns, groupBy } = buildGroupByClause(
    grouping,
    allowedColumns,
  );

  // WHERE from filters + global search
  const where = buildFilterAndSearchParts({
    filters,
    filterLogic,
    allowedColumns,
    globalSearch,
    searchColumns,
  });
  const whereSQL = combineWhere(where.parts);
  let allParams = [...where.params];

  // HAVING from aggregate filters
  const having = buildHavingClause(
    aggregateFilters,
    allParams.length,
    allowedColumns,
  );
  allParams = [...allParams, ...having.params];

  // Sort by group columns if no explicit sort, or by specified sort
  const groupCols = grouping.map((g) => g.column);
  let orderBy = "";
  if (sorting.length > 0) {
    const aggregateAliases = grouping.flatMap((g) =>
      (g.aggregations ?? []).map(aggregationAlias),
    );
    orderBy = buildGroupOrderByClause(
      sorting,
      groupCols,
      allowedColumns,
      aggregateAliases,
    );
  } else {
    // Default: sort by group columns ascending
    const quotedGroupCols = groupCols.map((c) =>
      quoteIdentifier(c, allowedColumns),
    );
    orderBy = `ORDER BY ${quotedGroupCols.join(", ")}`;
  }

  // Pagination on groups
  const pagination =
    page !== undefined && pageSize !== undefined
      ? buildPaginationClause(page, pageSize)
      : "";

  const parts = [
    `SELECT ${selectColumns}`,
    `FROM ${fromClause}`,
    whereSQL,
    groupBy,
    having.sql,
    orderBy,
    pagination,
  ].filter(Boolean);

  return { sql: parts.join(" "), params: allParams };
}

/**
 * Build a count query for group summaries (how many groups exist).
 */
export function buildGroupCountQuery(
  options: GroupSummaryOptions,
): ParameterizedQuery {
  const {
    table,
    source,
    grouping,
    filters = [],
    filterLogic = "and",
    allowedColumns,
    globalSearch,
    searchColumns,
    aggregateFilters = [],
  } = options;

  if (grouping.length === 0) {
    throw new GridLiteQueryError(
      "invalid_descriptor",
      "buildGroupCountQuery requires at least one group",
    );
  }

  const fromClause = resolveFrom(table, source);
  const groupCols = grouping.map((g) =>
    quoteIdentifier(g.column, allowedColumns),
  );

  const where = buildFilterAndSearchParts({
    filters,
    filterLogic,
    allowedColumns,
    globalSearch,
    searchColumns,
  });
  const whereSQL = combineWhere(where.parts);
  let allParams = [...where.params];

  // HAVING from aggregate filters
  const having = buildHavingClause(
    aggregateFilters,
    allParams.length,
    allowedColumns,
  );
  allParams = [...allParams, ...having.params];

  const parts = [
    `SELECT COUNT(*) AS "total" FROM (SELECT 1 FROM ${fromClause}`,
    whereSQL,
    `GROUP BY ${groupCols.join(", ")}`,
    having.sql,
    `) AS "_groups"`,
  ].filter(Boolean);

  return { sql: parts.join(" "), params: allParams };
}

export interface GroupDetailOptions {
  /** Table name (mutually exclusive with `source`) */
  table?: string;
  /** Raw SQL subquery source (mutually exclusive with `table`) */
  source?: string;
  /** Values to match for parent groups: [{ column: "department", value: "Engineering" }] */
  groupValues: { column: string; value: unknown }[];
  /** Filter conditions (or nested groups) */
  filters?: FilterNode[];
  /** Filter logic */
  filterLogic?: FilterLogic;
  /** Sorting for child rows */
  sorting?: SortConfig[];
  /** Allowed column names */
  allowedColumns?: string[];
  /** Global search term */
  globalSearch?: string;
  /** Columns to search */
  searchColumns?: string[];
}

/**
 * Build a query that returns the detail rows for an expanded group.
 *
 * Adds WHERE constraints for each group column value on top of any
 * existing filters. Used when a user expands a group header.
 *
 * Example: grouping by department, expanded "Engineering":
 *   SELECT * FROM "employees" WHERE ... AND "department" = $N ORDER BY ...
 */
export function buildGroupDetailQuery(
  options: GroupDetailOptions,
): ParameterizedQuery {
  const {
    table,
    source,
    groupValues,
    filters = [],
    filterLogic = "and",
    sorting = [],
    allowedColumns,
    globalSearch,
    searchColumns,
  } = options;

  if (groupValues.length === 0) {
    throw new GridLiteQueryError(
      "invalid_descriptor",
      "buildGroupDetailQuery requires at least one group value",
    );
  }

  const fromClause = resolveFrom(table, source);

  // Base WHERE from filters + global search
  const where = buildFilterAndSearchParts({
    filters,
    filterLogic,
    allowedColumns,
    globalSearch,
    searchColumns,
  });
  const allParams = [...where.params];

  // Add group value constraints. `== null` so undefined is treated as NULL
  // rather than becoming a `= $n` that never matches.
  const groupConstraints: string[] = [];
  for (const gv of groupValues) {
    const col = quoteIdentifier(gv.column, allowedColumns);
    if (gv.value == null) {
      groupConstraints.push(`${col} IS NULL`);
    } else {
      allParams.push(gv.value);
      groupConstraints.push(`${col} = $${allParams.length}`);
    }
  }

  const whereSQL = combineWhere([...where.parts, ...groupConstraints]);

  const orderBy = buildOrderByClause(sorting, allowedColumns);

  const parts = [`SELECT *`, `FROM ${fromClause}`, whereSQL, orderBy].filter(
    Boolean,
  );

  return { sql: parts.join(" "), params: allParams };
}

// ─── Full Query Builder ─────────────────────────────────────────────────────

export interface QueryOptions {
  /** Table name to query (mutually exclusive with `source`) */
  table?: string;

  /** Raw SQL subquery source (mutually exclusive with `table`) */
  source?: string;

  /** Filter conditions (or nested groups) */
  filters?: FilterNode[];

  /** Filter logic (and/or) */
  filterLogic?: FilterLogic;

  /** Sort configuration */
  sorting?: SortConfig[];

  /** Current page (0-indexed) */
  page?: number;

  /** Page size */
  pageSize?: number;

  /** Allowed column names (from schema introspection) */
  allowedColumns?: string[];

  /** Global search term (ILIKE across searchColumns) */
  globalSearch?: string;

  /** Columns to search for global search (defaults to all allowedColumns) */
  searchColumns?: string[];
}

/**
 * Build a complete parameterized SELECT query from grid state.
 *
 * This is the main entry point for flat queries. It composes WHERE,
 * ORDER BY and LIMIT/OFFSET. Grouped queries use buildGroupSummaryQuery,
 * buildGroupCountQuery and buildGroupDetailQuery (QueryOptions.grouping was
 * removed in 0.11.0: it produced invalid SQL, #62).
 */
export function buildQuery(options: QueryOptions): ParameterizedQuery {
  const {
    table,
    source,
    filters = [],
    filterLogic = "and",
    sorting = [],
    page,
    pageSize,
    allowedColumns,
    globalSearch,
    searchColumns,
  } = options;

  const fromClause = resolveFrom(table, source);

  // WHERE clause from filters + global search
  const where = buildFilterAndSearchParts({
    filters,
    filterLogic,
    allowedColumns,
    globalSearch,
    searchColumns,
  });
  const whereSQL = combineWhere(where.parts);
  const allParams = [...where.params];

  // ORDER BY clause
  const orderBy = buildOrderByClause(sorting, allowedColumns);

  // LIMIT/OFFSET clause
  const pagination =
    page !== undefined && pageSize !== undefined
      ? buildPaginationClause(page, pageSize)
      : "";

  // Compose
  const parts = [
    `SELECT *`,
    `FROM ${fromClause}`,
    whereSQL,
    orderBy,
    pagination,
  ].filter(Boolean);

  return {
    sql: parts.join(" "),
    params: allParams,
  };
}

/**
 * Build a COUNT query for pagination total.
 * Uses the same filters but no sorting/grouping/pagination.
 */
export function buildCountQuery(options: QueryOptions): ParameterizedQuery {
  const {
    table,
    source,
    filters = [],
    filterLogic = "and",
    allowedColumns,
    globalSearch,
    searchColumns,
  } = options;

  const fromClause = resolveFrom(table, source);
  const where = buildFilterAndSearchParts({
    filters,
    filterLogic,
    allowedColumns,
    globalSearch,
    searchColumns,
  });
  const whereSQL = combineWhere(where.parts);
  const allParams = [...where.params];

  const parts = [
    'SELECT COUNT(*) AS "total"',
    `FROM ${fromClause}`,
    whereSQL,
  ].filter(Boolean);

  return {
    sql: parts.join(" "),
    params: allParams,
  };
}
