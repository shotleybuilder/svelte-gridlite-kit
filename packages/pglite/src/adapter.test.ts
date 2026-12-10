/**
 * Integration tests for PGLiteAdapter
 *
 * Tests the adapter against a real in-memory PGLite instance to verify
 * all QueryAdapter interface methods work correctly.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { live } from "@electric-sql/pglite/live";
import { PGLiteAdapter, createPGLiteAdapter } from "./adapter.js";
import type { PGliteWithLive } from "./live.js";

// ─── Helpers ────────────────────────────────────────────────────────────────

async function createTestDb(): Promise<PGliteWithLive> {
  const db = await PGlite.create({ extensions: { live } });
  return db as unknown as PGliteWithLive;
}

async function seedEmployees(db: PGliteWithLive): Promise<void> {
  await db.query(`
    CREATE TABLE employees (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      department TEXT NOT NULL,
      salary NUMERIC NOT NULL,
      active BOOLEAN DEFAULT true,
      hired_date DATE
    )
  `);
  await db.query(`
    INSERT INTO employees (name, department, salary, active, hired_date) VALUES
      ('Alice', 'Engineering', 120000, true, '2020-01-15'),
      ('Bob', 'Engineering', 110000, true, '2021-03-01'),
      ('Charlie', 'Sales', 90000, true, '2019-06-20'),
      ('Diana', 'Sales', 95000, false, '2018-11-10'),
      ('Eve', 'Marketing', 85000, true, '2022-07-01')
  `);
}

// ─── Constructor ────────────────────────────────────────────────────────────

describe("PGLiteAdapter constructor", () => {
  it("throws if no db provided", () => {
    expect(() => new PGLiteAdapter({} as any)).toThrow("requires a db");
  });

  it("throws if neither table nor query provided", async () => {
    const db = await createTestDb();
    expect(() => new PGLiteAdapter({ db })).toThrow(
      "requires either table or query",
    );
  });

  it("throws if both table and query provided", async () => {
    const db = await createTestDb();
    expect(
      () =>
        new PGLiteAdapter({
          db,
          table: "employees",
          query: "SELECT * FROM employees",
        }),
    ).toThrow("mutually exclusive");
  });

  it("succeeds with table", async () => {
    const db = await createTestDb();
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    expect(adapter).toBeInstanceOf(PGLiteAdapter);
  });

  it("succeeds with query", async () => {
    const db = await createTestDb();
    const adapter = new PGLiteAdapter({
      db,
      query: "SELECT * FROM employees",
    });
    expect(adapter).toBeInstanceOf(PGLiteAdapter);
  });
});

// ─── Factory ────────────────────────────────────────────────────────────────

describe("createPGLiteAdapter", () => {
  it("returns a QueryAdapter", async () => {
    const db = await createTestDb();
    const adapter = createPGLiteAdapter({ db, table: "employees" });
    expect(adapter).toBeDefined();
    expect(typeof adapter.init).toBe("function");
    expect(typeof adapter.executeCount).toBe("function");
    expect(typeof adapter.createLiveQuery).toBe("function");
  });
});

// ─── Lifecycle & Schema ─────────────────────────────────────────────────────

describe("init and introspect", () => {
  let db: PGliteWithLive;

  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
  });

  it("introspects table columns after init", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const columns = await adapter.introspect();
    expect(columns.length).toBe(6);
    const names = columns.map((c) => c.name);
    expect(names).toContain("id");
    expect(names).toContain("name");
    expect(names).toContain("department");
    expect(names).toContain("salary");
    expect(names).toContain("active");
    expect(names).toContain("hired_date");
  });

  it("getAllowedColumns returns column names", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const allowed = adapter.getAllowedColumns();
    expect(allowed).toContain("name");
    expect(allowed).toContain("salary");
    expect(allowed.length).toBe(6);
  });

  it("returns empty columns before init", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    const columns = await adapter.introspect();
    expect(columns).toEqual([]);
  });

  it("runs migrations during init", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    // Verify migration tables exist
    const result = await db.query(
      `SELECT tablename FROM pg_tables WHERE tablename LIKE '_gridlite_%'`,
    );
    const tables = result.rows.map((r: any) => r.tablename);
    expect(tables).toContain("_gridlite_views");
    expect(tables).toContain("_gridlite_column_state");
  });
});

// ─── Query Execution ────────────────────────────────────────────────────────

describe("executeCount", () => {
  let db: PGliteWithLive;

  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
  });

  it("counts all rows", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const count = await adapter.executeCount({});
    expect(count).toBe(5);
  });

  it("counts with filter", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const count = await adapter.executeCount({
      filters: [
        {
          id: "f1",
          field: "department",
          operator: "equals",
          value: "Engineering",
        },
      ],
      filterLogic: "and",
    });
    expect(count).toBe(2);
  });
});

describe("createLiveGroupSummary", () => {
  let db: PGliteWithLive;

  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
  });

  it("returns group summaries with count via subscription", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const handle = adapter.createLiveGroupSummary({
      grouping: [{ column: "department" }],
    });

    const state = await new Promise<any>((resolve) => {
      let unsub: (() => void) | undefined;
      unsub = handle.subscribe((s) => {
        if (!s.loading && s.rows.length > 0) {
          if (unsub) unsub();
          resolve(s);
        }
      });
    });

    expect(state.rows.length).toBe(3);
    const eng = state.rows.find((r: any) => r.department === "Engineering");
    expect(eng).toBeDefined();
    expect(Number((eng as any)._count)).toBe(2);

    await handle.destroy();
  });
});

describe("executeGroupCount", () => {
  let db: PGliteWithLive;

  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
  });

  it("returns number of distinct groups", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const count = await adapter.executeGroupCount({
      grouping: [{ column: "department" }],
    });
    expect(count).toBe(3);
  });
});

describe("createLiveGroupDetail", () => {
  let db: PGliteWithLive;

  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
  });

  it("returns detail rows for a group via subscription", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const handle = adapter.createLiveGroupDetail({
      groupValues: [{ column: "department", value: "Engineering" }],
    });

    const state = await new Promise<any>((resolve) => {
      let unsub: (() => void) | undefined;
      unsub = handle.subscribe((s) => {
        if (!s.loading && s.rows.length > 0) {
          if (unsub) unsub();
          resolve(s);
        }
      });
    });

    expect(state.rows.length).toBe(2);
    expect(state.rows.every((r: any) => r.department === "Engineering")).toBe(
      true,
    );

    await handle.destroy();
  });
});

// ─── State Persistence ──────────────────────────────────────────────────────

describe("column state persistence", () => {
  let db: PGliteWithLive;

  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
  });

  it("saves and loads column state", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    await adapter.saveColumnState("test-grid", [
      { name: "name", visible: true, width: 200, position: 0, label: "Name" },
      {
        name: "salary",
        visible: true,
        width: 120,
        position: 1,
        label: "Salary",
      },
      {
        name: "department",
        visible: false,
        width: null,
        position: 2,
        label: null,
      },
    ]);

    const loaded = await adapter.loadColumnState("test-grid");
    expect(loaded.length).toBe(3);

    const nameCol = loaded.find((c) => c.name === "name");
    expect(nameCol).toBeDefined();
    expect(nameCol!.visible).toBe(true);
    expect(nameCol!.width).toBe(200);
    expect(nameCol!.label).toBe("Name");

    const deptCol = loaded.find((c) => c.name === "department");
    expect(deptCol).toBeDefined();
    expect(deptCol!.visible).toBe(false);
  });

  it("returns empty array for unknown grid", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const loaded = await adapter.loadColumnState("nonexistent-grid");
    expect(loaded).toEqual([]);
  });

  it("supports view-scoped state", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    await adapter.saveColumnState(
      "test-grid",
      [
        {
          name: "name",
          visible: true,
          width: 100,
          position: 0,
          label: null,
        },
      ],
      "view-a",
    );
    await adapter.saveColumnState(
      "test-grid",
      [
        {
          name: "name",
          visible: false,
          width: 300,
          position: 0,
          label: null,
        },
      ],
      "view-b",
    );

    const a = await adapter.loadColumnState("test-grid", "view-a");
    const b = await adapter.loadColumnState("test-grid", "view-b");
    expect(a[0].width).toBe(100);
    expect(a[0].visible).toBe(true);
    expect(b[0].width).toBe(300);
    expect(b[0].visible).toBe(false);
  });
});

// ─── View Persistence ───────────────────────────────────────────────────────

describe("view persistence", () => {
  let db: PGliteWithLive;

  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
  });

  it("saves and loads a view", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    await adapter.saveView("test-grid", {
      id: "view-1",
      name: "Active Engineers",
      filters: [
        {
          id: "f1",
          field: "department",
          operator: "equals",
          value: "Engineering",
        },
      ],
      filterLogic: "and",
      sorting: [{ column: "name", direction: "asc" }],
      grouping: [],
      columnVisibility: { name: true, salary: true },
      columnOrder: ["name", "salary"],
    });

    const loaded = await adapter.loadView("test-grid", "view-1");
    expect(loaded).not.toBeNull();
    expect(loaded!.name).toBe("Active Engineers");
    expect(loaded!.filters).toHaveLength(1);
    expect(loaded!.sorting).toHaveLength(1);
    expect(loaded!.columnOrder).toEqual(["name", "salary"]);
  });

  it("loads all views for a grid sorted by name", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    await adapter.saveView("test-grid", { id: "v-b", name: "Beta" });
    await adapter.saveView("test-grid", { id: "v-a", name: "Alpha" });

    const views = await adapter.loadViews("test-grid");
    expect(views).toHaveLength(2);
    expect(views[0].name).toBe("Alpha");
    expect(views[1].name).toBe("Beta");
  });

  it("deletes a view", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    await adapter.saveView("test-grid", { id: "v1", name: "Delete Me" });
    await adapter.deleteView("test-grid", "v1");

    const loaded = await adapter.loadView("test-grid", "v1");
    expect(loaded).toBeNull();
  });

  it("sets and loads default view", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    await adapter.saveView("test-grid", { id: "v1", name: "View 1" });
    await adapter.saveView("test-grid", { id: "v2", name: "View 2" });
    await adapter.setDefaultView("test-grid", "v2");

    const def = await adapter.loadDefaultView("test-grid");
    expect(def).not.toBeNull();
    expect(def!.id).toBe("v2");
  });

  it("returns null/empty for nonexistent data", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    expect(await adapter.loadView("test-grid", "nope")).toBeNull();
    expect(await adapter.loadViews("nope")).toEqual([]);
    expect(await adapter.loadDefaultView("nope")).toBeNull();
  });
});

// ─── Filter Suggestions ─────────────────────────────────────────────────────

describe("getDistinctValues", () => {
  let db: PGliteWithLive;

  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
  });

  it("returns distinct values for a text column", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const values = await adapter.getDistinctValues("department");
    expect(values).toContain("Engineering");
    expect(values).toContain("Sales");
    expect(values).toContain("Marketing");
    expect(values.length).toBe(3);
  });

  it("returns distinct values sorted", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const values = await adapter.getDistinctValues("department");
    expect(values).toEqual([...values].sort());
  });

  it("throws for invalid column", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    await expect(adapter.getDistinctValues("nonexistent")).rejects.toThrow(
      "Column not found",
    );
  });
});

describe("getNumericRange", () => {
  let db: PGliteWithLive;

  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
  });

  it("returns min/max for numeric column", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const range = await adapter.getNumericRange("salary");
    expect(range).not.toBeNull();
    expect(range!.min).toBe(85000);
    expect(range!.max).toBe(120000);
  });

  it("returns null for non-numeric column", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const range = await adapter.getNumericRange("name");
    expect(range).toBeNull();
  });
});

// ─── Live Query ─────────────────────────────────────────────────────────────

describe("createLiveQuery", () => {
  let db: PGliteWithLive;

  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
  });

  it("returns a LiveQueryHandle with subscribe/destroy", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();

    const handle = adapter.createLiveQuery({
      sorting: [{ column: "id", direction: "asc" }],
    });
    expect(typeof handle.subscribe).toBe("function");
    expect(typeof handle.destroy).toBe("function");
    expect(typeof handle.refresh).toBe("function");
    expect(typeof handle.update).toBe("function");

    // Subscribe and verify we get data
    let receivedRows: any[] = [];
    const unsub = handle.subscribe((state) => {
      receivedRows = state.rows;
    });

    // Wait for live query to deliver initial results
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(receivedRows.length).toBe(5);

    unsub();
    await handle.destroy();
  });
});

// ─── #48 / #58: introspection in both modes ──────────────────────────────────

/** First settled state of a handle. */
function firstState(handle: {
  subscribe: (cb: (s: any) => void) => () => void;
}): Promise<any> {
  return new Promise((resolve) => {
    let unsub: (() => void) | undefined;
    unsub = handle.subscribe((s) => {
      if (s.loading) return;
      resolve(s);
      queueMicrotask(() => unsub?.());
    });
  });
}

describe("query mode introspection (#48)", () => {
  let db: PGliteWithLive;
  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
  });

  it("init() discovers the query's columns and types", async () => {
    const adapter = new PGLiteAdapter({
      db,
      query:
        "SELECT name, salary, active, hired_date, salary * 2 AS double FROM employees",
    });
    await adapter.init();
    expect(adapter.getAllowedColumns()).toEqual([
      "name",
      "salary",
      "active",
      "hired_date",
      "double",
    ]);
    const cols = await adapter.introspect();
    expect(cols.map((c) => [c.name, c.dataType, c.postgresType])).toEqual([
      ["name", "text", "text"],
      ["salary", "number", "numeric"],
      ["active", "boolean", "boolean"],
      ["hired_date", "date", "date"],
      ["double", "number", "numeric"],
    ]);
  });

  it("global search works in query mode", async () => {
    const adapter = new PGLiteAdapter({ db, query: "SELECT * FROM employees" });
    await adapter.init();
    expect(await adapter.executeCount({ globalSearch: "Alice" })).toBe(1);
    const state = await firstState(
      adapter.createLiveQuery({ globalSearch: "Alice" }),
    );
    expect(state.rows.map((r: any) => r.name)).toEqual(["Alice"]);
  });

  it("the allowlist applies in query mode", async () => {
    const adapter = new PGLiteAdapter({
      db,
      query: "SELECT name FROM employees",
    });
    await adapter.init();
    await expect(
      adapter.executeCount({
        filters: [{ id: "f", field: "salary", operator: "equals", value: 1 }],
      }),
    ).rejects.toThrow(/Column not found/);
  });

  it("getNumericRange works in query mode", async () => {
    const adapter = new PGLiteAdapter({ db, query: "SELECT * FROM employees" });
    await adapter.init();
    expect(await adapter.getNumericRange("salary")).toEqual({
      min: 85000,
      max: 120000,
    });
  });

  it("init() rejects a broken query", async () => {
    const adapter = new PGLiteAdapter({ db, query: "SELECT * FROM nope" });
    await expect(adapter.init()).rejects.toThrow();
  });
});

describe("table mode validation (#58)", () => {
  let db: PGliteWithLive;
  beforeEach(async () => {
    db = await createTestDb();
    await seedEmployees(db);
    await db.exec(
      `CREATE SCHEMA sales; CREATE TABLE sales.orders (id INT, total NUMERIC)`,
    );
    await db.query(`INSERT INTO sales.orders VALUES (1, 10), (2, 20)`);
  });

  it("init() rejects a missing table with a clear message", async () => {
    const adapter = new PGLiteAdapter({ db, table: "employes" });
    await expect(adapter.init()).rejects.toThrow(
      /"public"."employes" not found/,
    );
  });

  it("init() rejects a table in another schema unless `schema` is given", async () => {
    await expect(
      new PGLiteAdapter({ db, table: "orders" }).init(),
    ).rejects.toThrow(/pass `schema`/);

    const adapter = new PGLiteAdapter({ db, table: "orders", schema: "sales" });
    await adapter.init();
    expect(adapter.getAllowedColumns()).toEqual(["id", "total"]);
    expect(await adapter.executeCount({})).toBe(2);
  });

  it('accepts a qualified "schema.table"', async () => {
    const adapter = new PGLiteAdapter({ db, table: "sales.orders" });
    await adapter.init();
    expect(await adapter.executeCount({})).toBe(2);
    expect(await adapter.getDistinctValues("total")).toEqual(["10", "20"]);
  });

  it("rejects a qualified table together with `schema`", () => {
    expect(
      () => new PGLiteAdapter({ db, table: "sales.orders", schema: "x" }),
    ).toThrow(/invalid table/);
  });
});

describe("contract (#58)", () => {
  it("fields carry GridLite data types, not OIDs", async () => {
    const db = await createTestDb();
    await seedEmployees(db);
    const adapter = new PGLiteAdapter({ db, table: "employees" });
    await adapter.init();
    const state = await firstState(
      adapter.createLiveQuery({ pageSize: 1, page: 0 }),
    );
    expect(state.fields).toEqual([
      { name: "id", dataType: "number" },
      { name: "name", dataType: "text" },
      { name: "department", dataType: "text" },
      { name: "salary", dataType: "number" },
      { name: "active", dataType: "boolean" },
      { name: "hired_date", dataType: "date" },
    ]);
    const group = adapter.createLiveGroupSummary({
      grouping: [{ column: "department" }],
    });
    expect("update" in group).toBe(false);
    const g = await firstState(group);
    expect(g.fields).toEqual([
      { name: "department", dataType: "text" },
      { name: "_count", dataType: "number" },
    ]);
    await group.destroy();
  });

  it("getDistinctValues on a jsonb column skips arrays and scalars", async () => {
    const db = await createTestDb();
    await db.query(`CREATE TABLE j (id INT, data JSONB)`);
    await db.query(
      `INSERT INTO j VALUES (1, '{"a":1}'), (2, '[1,2]'), (3, '"s"'), (4, '{"b":2}'), (5, NULL)`,
    );
    const adapter = new PGLiteAdapter({ db, table: "j" });
    await adapter.init();
    expect(await adapter.getDistinctValues("data")).toEqual(["a", "b"]);
  });
});
