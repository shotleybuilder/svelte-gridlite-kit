/**
 * Every query-input throw in the builder carries a GridLiteQueryError code
 * (#70). One test per throw site, grouped by code; adapter construction
 * errors (table/source) stay plain Errors.
 */
import { describe, it, expect } from "vitest";
import {
  quoteIdentifier,
  resolveFrom,
  buildWhereClause,
  buildHavingClause,
  buildGroupByClause,
  buildPaginationClause,
  buildGroupSummaryQuery,
  buildGroupCountQuery,
  buildGroupDetailQuery,
} from "./builder.js";
import {
  GridLiteQueryError,
  isGridLiteQueryError,
  type QueryErrorCode,
} from "../errors.js";
import type {
  AggregateFilter,
  FilterCondition,
  GroupConfig,
} from "../types.js";

const COLS = ["name", "dept", "salary", "hired"];

function codeOf(run: () => unknown): QueryErrorCode | "no error" | "uncoded" {
  try {
    run();
  } catch (e) {
    return e instanceof GridLiteQueryError ? e.code : "uncoded";
  }
  return "no error";
}

const cond = (c: Partial<FilterCondition>): FilterCondition =>
  ({
    id: "c1",
    field: "dept",
    operator: "equals",
    value: "x",
    ...c,
  }) as FilterCondition;

const having = (af: Partial<AggregateFilter>): AggregateFilter =>
  ({
    id: "h1",
    function: "count",
    operator: "greater_than",
    value: 1,
    ...af,
  }) as AggregateFilter;

describe("unknown_column", () => {
  it("an allowlisted but empty name (line 93)", () => {
    expect(codeOf(() => quoteIdentifier("", ["", "name"]))).toBe(
      "unknown_column",
    );
  });
  it("a name that isn't a plain identifier (line 99)", () => {
    expect(codeOf(() => quoteIdentifier('na"me'))).toBe("unknown_column");
  });
  it("a column outside the allowlist (line 102)", () => {
    expect(codeOf(() => quoteIdentifier("nope", COLS))).toBe("unknown_column");
  });
  it("reaches a filter", () => {
    expect(
      codeOf(() => buildWhereClause([cond({ field: "nope" })], "and", 0, COLS)),
    ).toBe("unknown_column");
  });
});

describe("unknown_operator", () => {
  it("a filter operator (line 334)", () => {
    expect(
      codeOf(() =>
        buildWhereClause(
          [cond({ operator: "sounds_like" as FilterCondition["operator"] })],
          "and",
          0,
          COLS,
        ),
      ),
    ).toBe("unknown_operator");
  });
  it("an aggregate filter operator (line 521)", () => {
    expect(
      codeOf(() =>
        buildHavingClause(
          [having({ operator: "about" as AggregateFilter["operator"] })],
          0,
          COLS,
        ),
      ),
    ).toBe("unknown_operator");
  });
});

describe("invalid_descriptor", () => {
  it("column-to-column with an operator that can't compare columns (line 189)", () => {
    expect(
      codeOf(() =>
        buildWhereClause(
          [cond({ operator: "contains", valueColumn: "name" })],
          "and",
          0,
          COLS,
        ),
      ),
    ).toBe("invalid_descriptor");
  });
  it("a bad interval offset (line 230)", () => {
    expect(
      codeOf(() =>
        buildWhereClause(
          [
            cond({
              field: "hired",
              operator: "greater_than",
              valueColumn: "hired",
              intervalOffset: "1 day'; DROP TABLE x; --",
            }),
          ],
          "and",
          0,
          COLS,
        ),
      ),
    ).toBe("invalid_descriptor");
  });
  it("an aggregate filter function (line 546)", () => {
    expect(
      codeOf(() =>
        buildHavingClause(
          [having({ function: "median" as AggregateFilter["function"] })],
          0,
          COLS,
        ),
      ),
    ).toBe("invalid_descriptor");
  });
  it("a non-count aggregate filter without a column (line 556)", () => {
    expect(
      codeOf(() => buildHavingClause([having({ function: "sum" })], 0, COLS)),
    ).toBe("invalid_descriptor");
  });
  it("a grouping aggregation function (line 682)", () => {
    const grouping = [
      {
        column: "dept",
        aggregations: [{ column: "salary", function: "median" }],
      },
    ] as unknown as GroupConfig[];
    expect(codeOf(() => buildGroupByClause(grouping, COLS))).toBe(
      "invalid_descriptor",
    );
  });
  it("two aggregations sharing an alias (line 694)", () => {
    const grouping: GroupConfig[] = [
      {
        column: "dept",
        aggregations: [
          { column: "salary", function: "sum", alias: "total" },
          { column: "salary", function: "avg", alias: "total" },
        ],
      },
    ];
    expect(codeOf(() => buildGroupByClause(grouping, COLS))).toBe(
      "invalid_descriptor",
    );
  });
  it("a pageSize that isn't positive (line 723)", () => {
    expect(codeOf(() => buildPaginationClause(0, 0))).toBe(
      "invalid_descriptor",
    );
  });
  it("a negative page (line 728)", () => {
    expect(codeOf(() => buildPaginationClause(-1, 10))).toBe(
      "invalid_descriptor",
    );
  });
  it("page * pageSize past the safe integer range (line 735)", () => {
    expect(
      codeOf(() => buildPaginationClause(Number.MAX_SAFE_INTEGER, 2)),
    ).toBe("invalid_descriptor");
  });
  it("a group summary with no grouping (line 834)", () => {
    expect(
      codeOf(() =>
        buildGroupSummaryQuery({
          table: "t",
          grouping: [],
          allowedColumns: COLS,
        }),
      ),
    ).toBe("invalid_descriptor");
  });
  it("a group count with no grouping (line 921)", () => {
    expect(
      codeOf(() =>
        buildGroupCountQuery({
          table: "t",
          grouping: [],
          allowedColumns: COLS,
        }),
      ),
    ).toBe("invalid_descriptor");
  });
  it("a group detail with no group values (line 1004)", () => {
    expect(
      codeOf(() =>
        buildGroupDetailQuery({
          table: "t",
          groupValues: [],
          allowedColumns: COLS,
        }),
      ),
    ).toBe("invalid_descriptor");
  });
});

describe("adapter construction stays uncoded", () => {
  it("a bad table name (line 41)", () => {
    expect(codeOf(() => resolveFrom("a.b.c"))).toBe("uncoded");
  });
  it("neither table nor source (line 45)", () => {
    expect(codeOf(() => resolveFrom())).toBe("uncoded");
  });
  it("a raw source with $n placeholders (line 61)", () => {
    expect(
      codeOf(() => resolveFrom(undefined, "SELECT * FROM t WHERE id = $1")),
    ).toBe("uncoded");
  });
});

describe("isGridLiteQueryError", () => {
  it("accepts the class and a structurally equal error from another copy", () => {
    const foreign = Object.assign(new Error("x"), { code: "unknown_column" });
    expect(
      isGridLiteQueryError(new GridLiteQueryError("unsupported", "x")),
    ).toBe(true);
    expect(isGridLiteQueryError(foreign)).toBe(true);
  });
  it("rejects a Postgres error whose code is a SQLSTATE", () => {
    const pg = Object.assign(new Error("bad"), { code: "22P02" });
    expect(isGridLiteQueryError(pg)).toBe(false);
    expect(isGridLiteQueryError("unknown_column")).toBe(false);
  });
});
