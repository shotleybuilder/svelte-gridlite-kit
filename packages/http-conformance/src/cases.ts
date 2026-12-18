/**
 * Descriptor table for the conformance suite (#56).
 *
 * Filter values are strings wherever the stock FilterCondition UI would
 * send strings, since that is what real queries contain.
 */
import type {
  FilterNode,
  SortConfig,
} from "@shotleybuilder/svelte-gridlite-kit/types";
import type { Case } from "./run.js";

let seq = 0;
const leaf = (
  field: string,
  operator: string,
  value: unknown = "",
): FilterNode => ({ id: `c${++seq}`, field, operator, value }) as FilterNode;
const group = (logic: "and" | "or", ...children: FilterNode[]): FilterNode => ({
  id: `g${++seq}`,
  logic,
  children,
});

const byId: SortConfig[] = [{ column: "id", direction: "asc" }];

/** Flat query sorted by id, so every case compares exact order. */
const flat = (
  name: string,
  filters: FilterNode[],
  extra: Record<string, unknown> = {},
): Case => ({
  kind: "flat",
  name,
  q: { filters, sorting: byId, ...extra },
});

export const CASES: Case[] = [
  // ── Baseline ──────────────────────────────────────────────────────────────
  flat("no filters", []),

  // ── equals / not_equals with string values from the UI (#54.1) ────────────
  flat("equals text", [leaf("dept", "equals", "Eng")]),
  flat("equals text is case-sensitive", [leaf("dept", "equals", "eng")]),
  flat("equals number given as string", [leaf("salary", "equals", "95000")]),
  flat("equals number", [leaf("salary", "equals", 95000)]),
  flat("equals boolean given as string", [leaf("active", "equals", "true")]),
  flat("equals date given as string", [leaf("hired", "equals", "2020-01-15")]),
  flat("not_equals text includes NULLs", [leaf("dept", "not_equals", "Eng")]),
  flat("not_equals number given as string", [
    leaf("salary", "not_equals", "95000"),
  ]),
  flat("not_equals boolean given as string", [
    leaf("active", "not_equals", "true"),
  ]),
  flat(
    "not_equals under OR with a NULL cell",
    [leaf("salary", "not_equals", "95000"), leaf("dept", "equals", "nope")],
    { filterLogic: "or" },
  ),
  flat("NOT inside AND keeps NULL rows only when the rest matches", [
    leaf("dept", "not_equals", "Eng"),
    leaf("active", "equals", "false"),
  ]),

  // ── LIKE family: case-insensitive, metacharacters literal (#47, #54) ──────
  flat("contains", [leaf("name", "contains", "a")]),
  flat("contains is case-insensitive", [leaf("name", "contains", "AL")]),
  flat("contains % matches literally", [leaf("name", "contains", "%")]),
  flat("contains _ matches literally", [leaf("name", "contains", "_")]),
  flat("contains backslash", [leaf("name", "contains", "\\")]),
  flat("not_contains includes NULLs", [leaf("dept", "not_contains", "a")]),
  flat("starts_with", [leaf("name", "starts_with", "g")]),
  flat("ends_with", [leaf("name", "ends_with", "E")]),

  // ── Ordering operators with string values ─────────────────────────────────
  flat("greater_than number given as string", [
    leaf("salary", "greater_than", "90000"),
  ]),
  flat("less_or_equal number given as string", [
    leaf("salary", "less_or_equal", "95000"),
  ]),
  flat("greater_or_equal number", [leaf("salary", "greater_or_equal", 99000)]),
  flat("less_than number", [leaf("salary", "less_than", 85000)]),
  flat("is_after date", [leaf("hired", "is_after", "2020-01-15")]),
  flat("is_before date", [leaf("hired", "is_before", "2020-01-15")]),
  flat("greater_than text", [leaf("name", "greater_than", "Eve")]),

  // ── Emptiness ─────────────────────────────────────────────────────────────
  flat("is_empty text (NULL or '')", [leaf("dept", "is_empty")]),
  flat("is_not_empty text", [leaf("dept", "is_not_empty")]),
  flat("is_empty number", [leaf("salary", "is_empty")]),
  flat("is_not_empty boolean", [leaf("active", "is_not_empty")]),

  // ── in / jsonb, including under OR (#54.2) ────────────────────────────────
  flat("in", [leaf("dept", "in", ["Eng", "Sales"])]),
  flat("in with an empty list matches nothing", [leaf("dept", "in", [])]),
  flat("in number column", [leaf("salary", "in", [95000, 70000])]),
  flat(
    "in under OR",
    [leaf("name", "equals", "Alice"), leaf("dept", "in", ["Sales"])],
    {
      filterLogic: "or",
    },
  ),
  flat("in inside an OR group", [
    group(
      "or",
      leaf("dept", "in", ["Marketing"]),
      leaf("salary", "greater_than", "115000"),
    ),
  ]),
  flat("jsonb_has_key", [leaf("meta", "jsonb_has_key", "remote")]),
  flat("jsonb_not_has_key includes NULLs", [
    leaf("meta", "jsonb_not_has_key", "remote"),
  ]),
  flat(
    "jsonb_has_key under OR",
    [leaf("meta", "jsonb_has_key", "lead"), leaf("dept", "equals", "Eng")],
    {
      filterLogic: "or",
    },
  ),

  // ── Nested logic ──────────────────────────────────────────────────────────
  flat("AND with nested OR", [
    leaf("dept", "equals", "Eng"),
    group(
      "or",
      leaf("salary", "greater_than", "100000"),
      leaf("active", "equals", "false"),
    ),
  ]),
  flat(
    "top-level OR",
    [leaf("dept", "equals", "Marketing"), leaf("salary", "less_than", "80000")],
    {
      filterLogic: "or",
    },
  ),
  flat("empty group is ignored", [group("or")]),

  // ── Incomplete UI rows are skipped (#54.3) ────────────────────────────────
  flat("equals with empty value is skipped", [leaf("name", "equals", "")]),
  flat("contains with empty value is skipped", [leaf("dept", "contains", "")]),
  flat("leaf with no field is skipped", [leaf("", "equals", "x")]),
  flat("incomplete row next to a real one", [
    leaf("dept", "equals", "Sales"),
    leaf("name", "equals", ""),
  ]),
  flat(
    "incomplete row under OR",
    [leaf("dept", "equals", "Sales"), leaf("name", "contains", "")],
    {
      filterLogic: "or",
    },
  ),

  // ── Global search over every column (#54.5) ───────────────────────────────
  flat("search text", [], { globalSearch: "eng" }),
  flat("search number", [], { globalSearch: "120000" }),
  flat("search boolean", [], { globalSearch: "true" }),
  flat("search date", [], { globalSearch: "2020-01" }),
  flat("search % literally", [], { globalSearch: "%" }),
  flat("search + filter", [leaf("dept", "equals", "Sales")], {
    globalSearch: "d",
  }),

  // ── Sorting (#54.6 NULL ordering) ─────────────────────────────────────────
  {
    kind: "flat",
    name: "sort number asc, NULLs last",
    q: { sorting: [{ column: "salary", direction: "asc" }, ...byId] },
  },
  {
    kind: "flat",
    name: "sort number desc, NULLs first",
    q: { sorting: [{ column: "salary", direction: "desc" }, ...byId] },
  },
  {
    kind: "flat",
    name: "sort text asc",
    q: { sorting: [{ column: "name", direction: "asc" }] },
  },
  {
    kind: "flat",
    name: "sort text desc",
    q: { sorting: [{ column: "name", direction: "desc" }] },
  },
  {
    kind: "flat",
    name: "sort nullable text",
    q: { sorting: [{ column: "dept", direction: "asc" }, ...byId] },
  },
  {
    kind: "flat",
    name: "sort boolean",
    q: { sorting: [{ column: "active", direction: "asc" }, ...byId] },
  },
  {
    kind: "flat",
    name: "sort date desc",
    q: { sorting: [{ column: "hired", direction: "desc" }, ...byId] },
  },

  // ── Pagination, including partial pages (#53) ─────────────────────────────
  {
    kind: "flat",
    name: "first page",
    q: { sorting: byId, page: 0, pageSize: 3 },
  },
  {
    kind: "flat",
    name: "last partial page",
    q: { sorting: byId, page: 2, pageSize: 3 },
  },
  {
    kind: "flat",
    name: "page past the end",
    q: { sorting: byId, page: 5, pageSize: 3 },
  },
  {
    kind: "flat",
    name: "page larger than the data",
    q: { sorting: byId, page: 0, pageSize: 25 },
  },
  {
    kind: "flat",
    name: "filtered partial page",
    q: {
      filters: [leaf("dept", "equals", "Sales")],
      sorting: [{ column: "salary", direction: "desc" }, ...byId],
      page: 0,
      pageSize: 25,
    },
  },

  // ── Counts ────────────────────────────────────────────────────────────────
  { kind: "count", name: "count all", q: {} },
  {
    kind: "count",
    name: "count filtered (string number)",
    q: { filters: [leaf("salary", "greater_than", "90000")] },
  },
  {
    kind: "count",
    name: "count with in under OR",
    q: {
      filters: [leaf("name", "equals", "Alice"), leaf("dept", "in", ["Sales"])],
      filterLogic: "or",
    },
  },
  { kind: "count", name: "count with search", q: { globalSearch: "true" } },

  // ── Group summaries (#55) ─────────────────────────────────────────────────
  {
    kind: "groupSummary",
    name: "group default order is the group column",
    q: { grouping: [{ column: "dept" }] },
  },
  {
    kind: "groupSummary",
    name: "group _count is COUNT(*) despite a nullable first column",
    q: { grouping: [{ column: "active" }] },
  },
  {
    kind: "groupSummary",
    name: "group sort _count desc",
    q: {
      grouping: [{ column: "dept" }],
      sorting: [{ column: "_count", direction: "desc" }],
    },
  },
  {
    kind: "groupSummary",
    name: "group sort column desc",
    q: {
      grouping: [{ column: "dept" }],
      sorting: [{ column: "dept", direction: "desc" }],
    },
  },
  {
    kind: "groupSummary",
    name: "group aggregations, SUM of all-NULL is NULL",
    q: {
      grouping: [
        {
          column: "dept",
          aggregations: [
            { function: "sum", column: "salary" },
            { function: "avg", column: "salary" },
            { function: "min", column: "hired" },
            { function: "max", column: "salary" },
            { function: "count", column: "salary" },
            { function: "sum", column: "bonus" },
          ],
        },
      ],
    },
  },
  {
    kind: "groupSummary",
    name: "group sort by aggregate alias",
    q: {
      grouping: [
        {
          column: "dept",
          aggregations: [{ function: "avg", column: "salary" }],
        },
      ],
      sorting: [{ column: "avg_salary", direction: "desc" }],
    },
  },
  {
    kind: "groupSummary",
    name: "group page sorted by _count",
    q: {
      grouping: [{ column: "dept" }],
      sorting: [{ column: "_count", direction: "desc" }],
      page: 0,
      pageSize: 1,
    },
  },
  {
    kind: "groupSummary",
    name: "group partial page",
    q: { grouping: [{ column: "dept" }], page: 1, pageSize: 3 },
  },
  {
    kind: "groupSummary",
    name: "group with filters",
    q: {
      grouping: [{ column: "dept" }],
      filters: [leaf("active", "equals", "true")],
    },
  },
  {
    kind: "groupSummary",
    name: "HAVING count",
    q: {
      grouping: [{ column: "dept" }],
      aggregateFilters: [
        {
          id: "h1",
          function: "count",
          column: "*",
          operator: "greater_than",
          value: 1,
        },
      ],
    },
  },
  {
    kind: "groupSummary",
    name: "HAVING before pagination",
    q: {
      grouping: [{ column: "dept" }],
      aggregateFilters: [
        {
          id: "h2",
          function: "count",
          column: "*",
          operator: "equals",
          value: 1,
        },
      ],
      page: 0,
      pageSize: 1,
    },
  },
  {
    kind: "groupSummary",
    name: "HAVING on an unselected aggregate",
    q: {
      grouping: [{ column: "dept" }],
      aggregateFilters: [
        {
          id: "h3",
          function: "sum",
          column: "salary",
          operator: "greater_than",
          value: 200000,
        },
      ],
    },
  },
  {
    kind: "groupSummary",
    name: "HAVING on a custom-aliased aggregate",
    q: {
      grouping: [
        {
          column: "dept",
          aggregations: [{ function: "avg", column: "salary", alias: "pay" }],
        },
      ],
      aggregateFilters: [
        {
          id: "h4",
          function: "avg",
          column: "salary",
          operator: "less_than",
          value: 100000,
        },
      ],
    },
  },
  {
    kind: "groupSummary",
    name: "sub-group summary under a parent (GridLite's shape)",
    q: {
      grouping: [{ column: "active" }],
      filters: [
        {
          id: "_group_dept",
          field: "dept",
          operator: "in",
          value: ["Sales"],
        } as FilterNode,
      ],
      filterLogic: "and",
    },
  },

  // ── Group counts ──────────────────────────────────────────────────────────
  {
    kind: "groupCount",
    name: "group count",
    q: { grouping: [{ column: "dept" }] },
  },
  {
    kind: "groupCount",
    name: "group count with HAVING count",
    q: {
      grouping: [{ column: "dept" }],
      aggregateFilters: [
        {
          id: "h5",
          function: "count",
          column: "*",
          operator: "greater_than",
          value: 1,
        },
      ],
    },
  },
  {
    kind: "groupCount",
    name: "group count with HAVING sum",
    q: {
      grouping: [{ column: "dept" }],
      aggregateFilters: [
        {
          id: "h6",
          function: "sum",
          column: "salary",
          operator: "greater_than",
          value: 200000,
        },
      ],
    },
  },

  // ── Group detail ──────────────────────────────────────────────────────────
  {
    kind: "groupDetail",
    name: "detail for a value",
    q: { groupValues: [{ column: "dept", value: "Eng" }], sorting: byId },
  },
  {
    kind: "groupDetail",
    name: "detail for NULL",
    q: { groupValues: [{ column: "dept", value: null }], sorting: byId },
  },
  {
    kind: "groupDetail",
    name: "detail for ''",
    q: { groupValues: [{ column: "dept", value: "" }], sorting: byId },
  },
  {
    kind: "groupDetail",
    name: "detail for a boolean",
    q: { groupValues: [{ column: "active", value: false }], sorting: byId },
  },
  {
    kind: "groupDetail",
    name: "detail with filters",
    q: {
      groupValues: [{ column: "dept", value: "Sales" }],
      filters: [leaf("salary", "greater_than", "80000")],
      sorting: byId,
    },
  },

  // ── Suggestions ───────────────────────────────────────────────────────────
  { kind: "distinct", name: "distinct text", column: "dept" },
  { kind: "distinct", name: "distinct number", column: "salary" },
  { kind: "distinct", name: "distinct boolean", column: "active" },
  { kind: "distinct", name: "distinct date", column: "hired" },
  { kind: "distinct", name: "distinct json", column: "meta" },
  { kind: "range", name: "range number", column: "salary" },
  { kind: "range", name: "range all-NULL column", column: "bonus" },
  { kind: "range", name: "range text column", column: "name" },

  // ── Invalid input is rejected by both (#54.4) ─────────────────────────────
  flat("unknown filter column", [leaf("nope", "equals", "x")]),
  {
    kind: "flat",
    name: "unknown sort column",
    q: { sorting: [{ column: "nope", direction: "asc" }] },
  },
  { kind: "distinct", name: "distinct unknown column", column: "nope" },
  { kind: "range", name: "range unknown column", column: "nope" },
  flat("unknown filter operator", [leaf("dept", "sounds_like", "Eng")]),
  // PGLite: Postgres 22P02 (SQLSTATE class 22); TanStack DB: coercion error
  flat("number filter with a non-numeric value", [
    leaf("salary", "greater_than", "abc"),
  ]),
  { kind: "flat", name: "negative page", q: { page: -1, pageSize: 2 } },
  {
    kind: "groupSummary",
    name: "unknown grouping column",
    q: { grouping: [{ column: "nope" }] },
  },
];
