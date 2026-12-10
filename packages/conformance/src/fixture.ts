/**
 * Shared fixture: one dataset loaded into PGLite (the reference) and a
 * TanStack DB collection, with the awkward cases the review found:
 * NULLs, empty strings, a nullable first column, booleans, dates, JSON,
 * an all-NULL column, LIKE metacharacters and mixed-case text.
 */
import { PGlite } from "@electric-sql/pglite";
import { live } from "@electric-sql/pglite/live";
import { createCollection, localOnlyCollectionOptions } from "@tanstack/db";
import { createPGLiteAdapter } from "@shotleybuilder/gridlite-adapter-pglite";
import type { PGliteWithLive } from "@shotleybuilder/gridlite-adapter-pglite";
import { createTanStackDBAdapter } from "@shotleybuilder/gridlite-adapter-tanstack-db";
import type { QueryAdapter } from "@shotleybuilder/svelte-gridlite-kit/adapter";
import type { ColumnMetadata } from "@shotleybuilder/svelte-gridlite-kit/types";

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

export async function createPGLite(): Promise<{
  adapter: QueryAdapter;
  db: PGliteWithLive;
}> {
  const db = (await PGlite.create({
    extensions: { live },
  })) as unknown as PGliteWithLive;
  await db.query(`
    CREATE TABLE employees (
      code TEXT, id INTEGER PRIMARY KEY, name TEXT NOT NULL, dept TEXT,
      salary INTEGER, bonus INTEGER, active BOOLEAN, hired DATE, meta JSONB
    )`);
  for (const r of ROWS) {
    await db.query(
      `INSERT INTO employees VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        r.code,
        r.id,
        r.name,
        r.dept,
        r.salary,
        r.bonus,
        r.active,
        r.hired,
        r.meta === null ? null : JSON.stringify(r.meta),
      ],
    );
  }
  const adapter = createPGLiteAdapter({ db, table: "employees" });
  await adapter.init();
  return { adapter, db };
}

let collectionSeq = 0;

export async function createTanStack(): Promise<QueryAdapter> {
  const collection = createCollection(
    localOnlyCollectionOptions<Employee, number>({
      id: `conformance-${++collectionSeq}`,
      getKey: (r) => r.id,
      initialData: ROWS.map((r) => ({ ...r })),
    }),
  );
  const adapter = createTanStackDBAdapter({ collection, columns: COLUMNS });
  await adapter.init();
  return adapter;
}
