/**
 * R1 regression tests for the query builder (#45, #46, #47).
 *
 * SQL-output tests verify the parameterised text; the PGLite block at the
 * end executes the same queries to prove the semantics (precedence, LIKE
 * escaping, group constraints) against real Postgres.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import {
  quoteIdentifier,
  resolveFrom,
  buildWhereClause,
  buildWhereClauseFromNodes,
  buildGroupByClause,
  buildPaginationClause,
  buildGlobalSearchClause,
  buildHavingClause,
  buildGroupSummaryQuery,
  buildGroupCountQuery,
  buildGroupDetailQuery,
  buildQuery,
  buildCountQuery,
} from "./builder.js";
import type {
  AggregateFilter,
  FilterCondition,
  FilterGroup,
  FilterNode,
} from "../types.js";

function fc(
  field: string,
  operator: FilterCondition["operator"],
  value: unknown = "",
): FilterCondition {
  return { id: `t-${field}-${operator}`, field, operator, value };
}

function fg(logic: "and" | "or", children: FilterNode[]): FilterGroup {
  return { id: `g-${logic}-${children.length}`, logic, children };
}

const ORS = [fc("dept", "equals", "A"), fc("dept", "equals", "B")];

// ─── #45 Pagination validation ──────────────────────────────────────────────

describe("#45 buildPaginationClause rejects non-integers", () => {
  const bad: [string, unknown][] = [
    ["SQL in a string", "1; DROP TABLE t; --"],
    ["numeric string", "10"],
    ["NaN", NaN],
    ["fraction", 2.5],
    ["Infinity", Infinity],
    ["null", null],
  ];

  for (const [label, value] of bad) {
    it(`pageSize: ${label}`, () => {
      expect(() => buildPaginationClause(0, value as number)).toThrow(
        "pageSize must be positive",
      );
    });
    it(`page: ${label}`, () => {
      expect(() => buildPaginationClause(value as number, 10)).toThrow(
        "page must be non-negative",
      );
    });
  }

  it("rejects offsets beyond the safe integer range", () => {
    expect(() => buildPaginationClause(Number.MAX_SAFE_INTEGER, 10)).toThrow(
      "safe integer",
    );
  });

  it("buildQuery never emits an injected LIMIT", () => {
    expect(() =>
      buildQuery({
        table: "t",
        page: 0,
        pageSize: "1; DROP TABLE t; --" as unknown as number,
      }),
    ).toThrow();
  });
});

// ─── #46 OR precedence ──────────────────────────────────────────────────────

describe("#46 OR filters are parenthesised when combined", () => {
  it("buildQuery: OR filters + global search", () => {
    const q = buildQuery({
      table: "t",
      filters: ORS,
      filterLogic: "or",
      globalSearch: "bob",
      searchColumns: ["name"],
    });
    expect(q.sql).toBe(
      `SELECT * FROM "t" WHERE ("dept" = $1 OR "dept" = $2) AND ("name"::text ILIKE '%%' || $3 || '%%' ESCAPE '\\')`,
    );
    expect(q.params).toEqual(["A", "B", "bob"]);
  });

  it("buildCountQuery matches buildQuery", () => {
    const q = buildCountQuery({
      table: "t",
      filters: ORS,
      filterLogic: "or",
      globalSearch: "bob",
      searchColumns: ["name"],
    });
    expect(q.sql).toContain(`WHERE ("dept" = $1 OR "dept" = $2) AND (`);
  });

  it("buildGroupDetailQuery: OR filters + group constraint", () => {
    const q = buildGroupDetailQuery({
      table: "t",
      filters: ORS,
      filterLogic: "or",
      groupValues: [{ column: "team", value: "X" }],
    });
    expect(q.sql).toBe(
      `SELECT * FROM "t" WHERE ("dept" = $1 OR "dept" = $2) AND "team" = $3`,
    );
    expect(q.params).toEqual(["A", "B", "X"]);
  });

  it("buildGroupSummaryQuery and buildGroupCountQuery: OR + search", () => {
    const opts = {
      table: "t",
      grouping: [{ column: "team" }],
      filters: ORS,
      filterLogic: "or" as const,
      globalSearch: "x",
      searchColumns: ["name"],
    };
    expect(buildGroupSummaryQuery(opts).sql).toContain(
      `WHERE ("dept" = $1 OR "dept" = $2) AND (`,
    );
    expect(buildGroupCountQuery(opts).sql).toContain(
      `WHERE ("dept" = $1 OR "dept" = $2) AND (`,
    );
  });

  it("a single OR condition is not wrapped (no change for the simple case)", () => {
    const q = buildQuery({
      table: "t",
      filters: [fc("dept", "equals", "A")],
      filterLogic: "or",
      globalSearch: "x",
      searchColumns: ["name"],
    });
    expect(q.sql).toContain(`WHERE "dept" = $1 AND (`);
  });

  it("AND filters keep their existing shape", () => {
    const q = buildQuery({
      table: "t",
      filters: ORS,
      filterLogic: "and",
      globalSearch: "x",
      searchColumns: ["name"],
    });
    expect(q.sql).toContain(`WHERE "dept" = $1 AND "dept" = $2 AND (`);
  });
});

describe("#46 group constraints as GridLite sends them", () => {
  // GridLite nests the user's filters and ANDs `in [value]` parent constraints.
  const nested = (parentValue: unknown): FilterNode[] => [
    fg("or", ORS),
    parentValue == null
      ? fc("team", "is_empty", null)
      : fc("team", "in", [parentValue]),
  ];

  it("user OR stays inside its group", () => {
    const q = buildGroupSummaryQuery({
      table: "t",
      grouping: [{ column: "sub" }],
      filters: nested("X"),
      filterLogic: "and",
    });
    expect(q.sql).toContain(
      `WHERE ("dept" = $1 OR "dept" = $2) AND "team" IN ($3)`,
    );
    expect(q.params).toEqual(["A", "B", "X"]);
  });

  it("an empty-string parent value is not dropped", () => {
    const q = buildGroupSummaryQuery({
      table: "t",
      grouping: [{ column: "sub" }],
      filters: [fc("team", "in", [""])],
    });
    expect(q.sql).toContain(`WHERE "team" IN ($1)`);
    expect(q.params).toEqual([""]);
  });

  it("buildGroupDetailQuery treats undefined like null (IS NULL)", () => {
    const q = buildGroupDetailQuery({
      table: "t",
      groupValues: [{ column: "team", value: undefined }],
    });
    expect(q.sql).toBe(`SELECT * FROM "t" WHERE "team" IS NULL`);
    expect(q.params).toEqual([]);
  });
});

// ─── #47 LIKE escaping ──────────────────────────────────────────────────────

describe("#47 LIKE metacharacters are escaped", () => {
  const cases: [FilterCondition["operator"], string, string][] = [
    ["contains", "100%", "100\\%"],
    ["not_contains", "a_b", "a\\_b"],
    ["starts_with", "50%_off", "50\\%\\_off"],
    ["ends_with", "C:\\dir", "C:\\\\dir"],
  ];
  for (const [op, input, escaped] of cases) {
    it(`${op} escapes ${JSON.stringify(input)}`, () => {
      const q = buildWhereClauseFromNodes([fc("name", op, input)]);
      expect(q.params).toEqual([escaped]);
      expect(q.sql).toContain("ESCAPE '\\'");
    });
  }

  it("global search escapes its term", () => {
    const q = buildGlobalSearchClause("_", ["name"]);
    expect(q.params).toEqual(["\\_"]);
  });

  it("non-string values are stringified", () => {
    const q = buildWhereClauseFromNodes([fc("code", "contains", 42)]);
    expect(q.params).toEqual(["42"]);
  });
});

// ─── #47 Identifiers ────────────────────────────────────────────────────────

describe("#47 identifier quoting", () => {
  it("accepts allowlisted names that aren't simple identifiers", () => {
    const allowed = ["First Name", "café", "order-id"];
    expect(quoteIdentifier("First Name", allowed)).toBe(`"First Name"`);
    expect(quoteIdentifier("café", allowed)).toBe(`"café"`);
    expect(quoteIdentifier("order-id", allowed)).toBe(`"order-id"`);
  });

  it("doubles embedded double quotes from the allowlist", () => {
    expect(quoteIdentifier(`a"b`, [`a"b`])).toBe(`"a""b"`);
  });

  it("still rejects non-identifiers that aren't allowlisted", () => {
    expect(() => quoteIdentifier(`x"; DROP TABLE t; --`, ["x"])).toThrow(
      "Invalid column name",
    );
    expect(() => quoteIdentifier("First Name")).toThrow("Invalid column name");
    expect(() => quoteIdentifier("other", ["x"])).toThrow("Column not found");
  });

  it("global search works with a legal non-simple column", () => {
    const q = buildQuery({
      table: "t",
      allowedColumns: ["id", "First Name"],
      globalSearch: "a",
    });
    expect(q.sql).toContain(`"First Name"::text ILIKE`);
  });

  it("schema-qualified table names", () => {
    expect(resolveFrom("public.employees")).toBe(`"public"."employees"`);
    expect(() => resolveFrom("a.b.c")).toThrow("Invalid table name");
    expect(() => resolveFrom(`public."x`)).toThrow("Invalid column name");
  });
});

// ─── #47 Raw source wrapping ────────────────────────────────────────────────

describe("#47 raw source wrapping", () => {
  it("strips trailing semicolons and whitespace", () => {
    expect(resolveFrom(undefined, "SELECT * FROM t; \n")).toBe(
      "(SELECT * FROM t) AS _gridlite_sub",
    );
  });

  it("a trailing -- comment can't swallow the closing parenthesis", () => {
    expect(resolveFrom(undefined, "SELECT * FROM t -- note")).toBe(
      "(SELECT * FROM t -- note\n) AS _gridlite_sub",
    );
  });

  it("rejects $n placeholders", () => {
    expect(() =>
      resolveFrom(undefined, "SELECT * FROM t WHERE org = $1"),
    ).toThrow("placeholders");
  });

  it("allows $ digits inside string literals", () => {
    expect(resolveFrom(undefined, "SELECT 'Price: $5' AS label")).toBe(
      "(SELECT 'Price: $5' AS label) AS _gridlite_sub",
    );
  });
});

// ─── #47 Aggregates ─────────────────────────────────────────────────────────

describe("#47 aggregate aliases", () => {
  it("dedupes identical aggregations", () => {
    const { selectColumns } = buildGroupByClause([
      {
        column: "dept",
        aggregations: [
          { column: "salary", function: "sum" },
          { column: "salary", function: "sum" },
        ],
      },
    ]);
    expect(selectColumns.match(/AS "sum_salary"/g)).toHaveLength(1);
  });

  it("rejects conflicting aliases", () => {
    expect(() =>
      buildGroupByClause([
        {
          column: "dept",
          aggregations: [
            { column: "salary", function: "sum", alias: "x" },
            { column: "salary", function: "avg", alias: "x" },
          ],
        },
      ]),
    ).toThrow("Duplicate aggregate alias");
  });

  it("reserves _count", () => {
    expect(() =>
      buildGroupByClause([
        {
          column: "dept",
          aggregations: [
            { column: "salary", function: "sum", alias: "_count" },
          ],
        },
      ]),
    ).toThrow("Duplicate aggregate alias");
  });

  it("supports count(*) in SELECT, like HAVING does", () => {
    const { selectColumns } = buildGroupByClause([
      { column: "dept", aggregations: [{ column: "*", function: "count" }] },
    ]);
    expect(selectColumns).toContain(`COUNT(*) AS "count_all"`);
  });

  it("sorts by a declared aggregate alias, with a group-column tiebreak", () => {
    const q = buildGroupSummaryQuery({
      table: "t",
      grouping: [
        {
          column: "dept",
          aggregations: [{ column: "salary", function: "avg" }],
        },
      ],
      sorting: [{ column: "avg_salary", direction: "desc" }],
      page: 0,
      pageSize: 10,
    });
    expect(q.sql).toContain(`ORDER BY "avg_salary" DESC, "dept" ASC LIMIT 10`);
  });
});

// ─── #47 HAVING value validation ────────────────────────────────────────────

describe("#47 HAVING skips incomplete values", () => {
  const af = (value: unknown): AggregateFilter => ({
    id: "h",
    function: "count",
    operator: "greater_than",
    value: value as number,
  });

  for (const v of [NaN, undefined, null, "", "abc"]) {
    it(`skips ${String(v)}`, () => {
      expect(buildHavingClause([af(v)])).toEqual({ sql: "", params: [] });
    });
  }

  it("coerces numeric strings", () => {
    expect(buildHavingClause([af("5")])).toEqual({
      sql: "HAVING COUNT(*) > $1",
      params: [5],
    });
  });

  it("keeps valid filters when another is skipped", () => {
    expect(buildHavingClause([af(NaN), af(2)])).toEqual({
      sql: "HAVING COUNT(*) > $1",
      params: [2],
    });
  });
});

// ─── PGLite: semantics against real Postgres ────────────────────────────────

describe("R1 semantics (PGLite)", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE TABLE emp (id INT PRIMARY KEY, name TEXT, dept TEXT, team TEXT, note TEXT);
      INSERT INTO emp VALUES
        (1, 'alice', 'A', 'X',  '100% done'),
        (2, 'bob',   'B', 'X',  '1000 items'),
        (3, 'carol', 'A', 'Y',  'a_b'),
        (4, 'dave',  'C', '',   'axb'),
        (5, 'erin',  'C', NULL, 'C:\\dir'),
        (6, 'frank', 'B', '',   'plain');
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  async function ids(q: { sql: string; params: unknown[] }) {
    const res = await db.query<{ id: number }>(q.sql, q.params);
    return res.rows.map((r) => r.id).sort((a, b) => a - b);
  }

  it("OR + search: search applies to every OR branch", async () => {
    const q = buildQuery({
      table: "emp",
      filters: ORS,
      filterLogic: "or",
      globalSearch: "bob",
      searchColumns: ["name"],
    });
    // Before #46 this returned 1, 2, 3 (every dept-A row ignored the search).
    expect(await ids(q)).toEqual([2]);
  });

  it("contains '100%' doesn't match '1000'", async () => {
    const q = buildQuery({
      table: "emp",
      filters: [fc("note", "contains", "100%")],
    });
    expect(await ids(q)).toEqual([1]);
  });

  it("contains 'a_b' doesn't match 'axb'", async () => {
    const q = buildQuery({
      table: "emp",
      filters: [fc("note", "contains", "a_b")],
    });
    expect(await ids(q)).toEqual([3]);
  });

  it("a backslash in the value matches literally", async () => {
    const q = buildQuery({
      table: "emp",
      filters: [fc("note", "ends_with", "C:\\dir")],
    });
    expect(await ids(q)).toEqual([5]);
  });

  it("global search for '_' matches only literal underscores", async () => {
    const q = buildQuery({
      table: "emp",
      globalSearch: "_",
      searchColumns: ["note"],
    });
    expect(await ids(q)).toEqual([3]);
  });

  it("sub-group summary under an '' parent is constrained", async () => {
    const q = buildGroupSummaryQuery({
      table: "emp",
      grouping: [{ column: "dept" }],
      filters: [fc("team", "in", [""])],
    });
    const res = await db.query<{ dept: string; _count: number }>(
      q.sql,
      q.params,
    );
    // Only rows 4 (C) and 6 (B) have team = ''.
    expect(res.rows.map((r) => [r.dept, Number(r._count)]).sort()).toEqual([
      ["B", 1],
      ["C", 1],
    ]);
  });

  it("sub-group summary with nested OR user filters stays in its parent", async () => {
    const q = buildGroupSummaryQuery({
      table: "emp",
      grouping: [{ column: "name" }],
      filters: [fg("or", ORS), fc("team", "in", ["X"])],
    });
    const res = await db.query<{ name: string }>(q.sql, q.params);
    expect(res.rows.map((r) => r.name).sort()).toEqual(["alice", "bob"]);
  });

  it("schema-qualified table executes", async () => {
    const q = buildCountQuery({ table: "public.emp" });
    const res = await db.query<{ total: number }>(q.sql, q.params);
    expect(Number(res.rows[0].total)).toBe(6);
  });

  it("raw source with trailing semicolon and comment executes", async () => {
    const q = buildCountQuery({
      source: "SELECT * FROM emp WHERE dept = 'A' -- only A\n;",
    });
    const res = await db.query<{ total: number }>(q.sql, q.params);
    expect(Number(res.rows[0].total)).toBe(2);
  });
});

// ─── #62: negative operators include NULL rows (PGLite semantics) ────────────

describe("negative operators include NULLs (#62)", () => {
  it("not_equals, not_contains and jsonb_not_has_key keep NULL rows; positive ones don't", async () => {
    const db = await PGlite.create();
    await db.query(`CREATE TABLE t (id INT, name TEXT, n INT, j JSONB)`);
    await db.query(
      `INSERT INTO t VALUES (1, 'a', 1, '{"k":1}'), (2, NULL, NULL, NULL), (3, 'b', 2, '{}')`,
    );
    const ids = async (op: string, field: string, value: unknown) => {
      const w = buildWhereClause([
        { id: "x", field, operator: op, value } as FilterCondition,
      ]);
      const r = await db.query<{ id: number }>(
        `SELECT id FROM t ${w.sql} ORDER BY id`,
        w.params,
      );
      return r.rows.map((x) => x.id);
    };
    expect(await ids("not_equals", "name", "a")).toEqual([2, 3]);
    expect(await ids("not_equals", "n", 1)).toEqual([2, 3]);
    expect(await ids("not_contains", "name", "a")).toEqual([2, 3]);
    expect(await ids("jsonb_not_has_key", "j", "k")).toEqual([2, 3]);
    // Positive operators still never match NULL
    expect(await ids("equals", "name", "a")).toEqual([1]);
    expect(await ids("contains", "name", "")).toEqual([1, 2, 3]); // unfilled: skipped
    await db.close();
  });
});
