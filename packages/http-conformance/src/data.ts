/**
 * The conformance fixture (#56, #70): eight awkward rows (NULLs, '', a nullable
 * first column, booleans, dates, JSON, an all-NULL column, LIKE
 * metacharacters, mixed case) and their columns. `fixtureSql()` is the same
 * data as SQL, for loading into a server's test database.
 */
import type { ColumnMetadata } from "@shotleybuilder/svelte-gridlite-kit/types";

/** The fixture's table name in `fixture.sql` and the reference PGLite database. */
export const TABLE = "gridlite_conformance_employees";

export interface Employee {
  code: string | null; // nullable *first* column (#55 `_count` bug)
  id: number;
  name: string;
  dept: string | null;
  salary: number | null;
  bonus: number | null; // always NULL
  active: boolean | null;
  hired: string | null; // ISO date
  meta: Record<string, unknown> | null;
}

export const ROWS: Employee[] = [
  {
    code: "A1",
    id: 1,
    name: "Alice",
    dept: "Eng",
    salary: 120000,
    bonus: null,
    active: true,
    hired: "2020-01-15",
    meta: { remote: true },
  },
  {
    code: null,
    id: 2,
    name: "bob",
    dept: "Eng",
    salary: 95000,
    bonus: null,
    active: false,
    hired: "2021-06-01",
    meta: null,
  },
  {
    code: "C3",
    id: 3,
    name: "Carol",
    dept: "Sales",
    salary: null,
    bonus: null,
    active: true,
    hired: "2019-03-10",
    meta: { lead: true },
  },
  {
    code: "D4",
    id: 4,
    name: "dave_x",
    dept: "Sales",
    salary: 70000,
    bonus: null,
    active: null,
    hired: "2022-11-30",
    meta: {},
  },
  {
    code: "E5",
    id: 5,
    name: "Eve 100%",
    dept: "",
    salary: 85000,
    bonus: null,
    active: true,
    hired: null,
    meta: { remote: false },
  },
  {
    code: null,
    id: 6,
    name: "Frank",
    dept: null,
    salary: null,
    bonus: null,
    active: false,
    hired: "2023-02-01",
    meta: null,
  },
  {
    code: "G7",
    id: 7,
    name: "grace",
    dept: "Marketing",
    salary: 110000,
    bonus: null,
    active: true,
    hired: "2020-01-15",
    meta: { remote: true, lead: true },
  },
  {
    code: "H8",
    id: 8,
    name: "Heidi",
    dept: "Sales",
    salary: 99000,
    bonus: null,
    active: false,
    hired: "2018-07-04",
    meta: null,
  },
];

export const COLUMNS: ColumnMetadata[] = [
  {
    name: "code",
    dataType: "text",
    postgresType: "text",
    nullable: true,
    hasDefault: false,
  },
  {
    name: "id",
    dataType: "number",
    postgresType: "integer",
    nullable: false,
    hasDefault: false,
  },
  {
    name: "name",
    dataType: "text",
    postgresType: "text",
    nullable: false,
    hasDefault: false,
  },
  {
    name: "dept",
    dataType: "text",
    postgresType: "text",
    nullable: true,
    hasDefault: false,
  },
  {
    name: "salary",
    dataType: "number",
    postgresType: "integer",
    nullable: true,
    hasDefault: false,
  },
  {
    name: "bonus",
    dataType: "number",
    postgresType: "integer",
    nullable: true,
    hasDefault: false,
  },
  {
    name: "active",
    dataType: "boolean",
    postgresType: "boolean",
    nullable: true,
    hasDefault: false,
  },
  {
    name: "hired",
    dataType: "date",
    postgresType: "date",
    nullable: true,
    hasDefault: false,
  },
  {
    name: "meta",
    dataType: "json",
    postgresType: "jsonb",
    nullable: true,
    hasDefault: false,
  },
];

// ─── As SQL ─────────────────────────────────────────────────────────────────

function literal(v: unknown, type: string): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") return String(v);
  const text = typeof v === "string" ? v : JSON.stringify(v);
  const quoted = `'${text.replace(/'/g, "''")}'`;
  return type === "jsonb" || type === "date" ? `${quoted}::${type}` : quoted;
}

/**
 * The fixture as Postgres SQL: drop, create and fill {@link TABLE}. Shipped
 * as `fixture.sql`; the reference PGLite database is loaded from it too.
 */
export function fixtureSql(): string {
  const cols = COLUMNS.map(
    (c) =>
      `  ${c.name} ${c.postgresType.toUpperCase()}${c.name === "id" ? " PRIMARY KEY" : ""}${c.nullable || c.name === "id" ? "" : " NOT NULL"}`,
  ).join(",\n");
  const values = ROWS.map(
    (r) =>
      `  (${COLUMNS.map((c) => literal(r[c.name as keyof Employee], c.postgresType)).join(", ")})`,
  ).join(",\n");
  return [
    "-- GridLite HTTP conformance fixture (@shotleybuilder/gridlite-http-conformance).",
    "-- Generated from src/data.ts; don't edit by hand.",
    `DROP TABLE IF EXISTS ${TABLE};`,
    `CREATE TABLE ${TABLE} (\n${cols}\n);`,
    `INSERT INTO ${TABLE} (${COLUMNS.map((c) => c.name).join(", ")}) VALUES\n${values};`,
    "",
  ].join("\n");
}
