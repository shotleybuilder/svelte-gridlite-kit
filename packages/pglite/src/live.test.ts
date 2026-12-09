import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { live } from "@electric-sql/pglite/live";
import {
  createLiveQueryStore,
  createLiveQueryStoreFromQuery,
  type PGliteWithLive,
} from "./live.js";
import { buildQuery } from "@shotleybuilder/svelte-gridlite-kit/builder";

describe("createLiveQueryStore", () => {
  let db: PGliteWithLive;

  beforeAll(async () => {
    db = new PGlite({ extensions: { live } }) as PGliteWithLive;
    await db.exec(`
			CREATE TABLE users (
				id SERIAL PRIMARY KEY,
				name TEXT NOT NULL,
				active BOOLEAN DEFAULT true
			)
		`);
    await db.exec(`
			INSERT INTO users (name, active) VALUES
				('Alice', true),
				('Bob', true),
				('Charlie', false)
		`);
  });

  afterAll(async () => {
    await db.close();
  });

  it("delivers initial results via subscribe", async () => {
    const store = createLiveQueryStore<{
      id: number;
      name: string;
      active: boolean;
    }>(db, "SELECT * FROM users ORDER BY id");

    const state = await waitForLoaded(store);

    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();
    expect(state.rows).toHaveLength(3);
    expect(state.rows[0].name).toBe("Alice");
    expect(state.rows[1].name).toBe("Bob");
    expect(state.rows[2].name).toBe("Charlie");
    expect(state.fields.length).toBeGreaterThan(0);
    expect(state.fields.map((f) => f.name)).toContain("name");

    await store.destroy();
  });

  it("delivers parameterized query results", async () => {
    const store = createLiveQueryStore<{
      id: number;
      name: string;
      active: boolean;
    }>(db, "SELECT * FROM users WHERE active = $1 ORDER BY id", [true]);

    const state = await waitForLoaded(store);

    expect(state.rows).toHaveLength(2);
    expect(state.rows.map((r) => r.name)).toEqual(["Alice", "Bob"]);

    await store.destroy();
  });

  it("reactively updates when data changes", async () => {
    const store = createLiveQueryStore<{
      id: number;
      name: string;
      active: boolean;
    }>(db, "SELECT * FROM users WHERE active = $1 ORDER BY id", [true]);

    // Wait for initial load
    await waitForLoaded(store);

    // Insert a new active user
    const statePromise = waitForRowCount(store, 3);
    await db.exec(`INSERT INTO users (name, active) VALUES ('Diana', true)`);
    const state = await statePromise;

    expect(state.rows).toHaveLength(3);
    expect(state.rows.map((r: { name: string }) => r.name)).toContain("Diana");

    await store.destroy();

    // Cleanup
    await db.exec(`DELETE FROM users WHERE name = 'Diana'`);
  });

  it("handles update() to change query", async () => {
    const store = createLiveQueryStore<{
      id: number;
      name: string;
      active: boolean;
    }>(db, "SELECT * FROM users WHERE active = $1 ORDER BY id", [true]);

    let state = await waitForLoaded(store);
    expect(state.rows).toHaveLength(2);

    // Switch to inactive users
    await store.update("SELECT * FROM users WHERE active = $1 ORDER BY id", [
      false,
    ]);
    state = await waitForLoaded(store);

    expect(state.rows).toHaveLength(1);
    expect(state.rows[0].name).toBe("Charlie");

    await store.destroy();
  });

  it("delivers error state for invalid SQL", async () => {
    const store = createLiveQueryStore(db, "SELECT * FROM nonexistent_table");

    const state = await waitForState(
      store,
      (s) => s.error !== null || !s.loading,
    );

    expect(state.error).toBeInstanceOf(Error);
    expect(state.loading).toBe(false);

    await store.destroy();
  });

  it("unsubscribe stops callbacks", async () => {
    const store = createLiveQueryStore(db, "SELECT * FROM users ORDER BY id");

    let callCount = 0;
    const unsub = store.subscribe(() => {
      callCount++;
    });

    // Initial call
    expect(callCount).toBe(1);

    unsub();

    // Trigger a refresh — should NOT increment callCount
    await store.refresh();
    // Give it a tick
    await new Promise((r) => setTimeout(r, 50));

    expect(callCount).toBe(1);

    await store.destroy();
  });

  it("destroy cleans up all subscriptions", async () => {
    const store = createLiveQueryStore(db, "SELECT * FROM users ORDER BY id");

    let lastState: any = null;
    store.subscribe((s) => {
      lastState = s;
    });

    await waitForLoaded(store);
    await store.destroy();

    // After destroy, insert should not trigger updates
    await db.exec(`INSERT INTO users (name, active) VALUES ('Eve', true)`);
    await new Promise((r) => setTimeout(r, 100));

    // lastState should still be the pre-destroy state
    expect(lastState.rows.map((r: any) => r.name)).not.toContain("Eve");

    // Cleanup
    await db.exec(`DELETE FROM users WHERE name = 'Eve'`);
  });
});

describe("createLiveQueryStoreFromQuery", () => {
  let db: PGliteWithLive;

  beforeAll(async () => {
    db = new PGlite({ extensions: { live } }) as PGliteWithLive;
    await db.exec(`
			CREATE TABLE items (id SERIAL PRIMARY KEY, label TEXT)
		`);
    await db.exec(`INSERT INTO items (label) VALUES ('one'), ('two')`);
  });

  afterAll(async () => {
    await db.close();
  });

  it("accepts a ParameterizedQuery object", async () => {
    const store = createLiveQueryStoreFromQuery<{ id: number; label: string }>(
      db,
      {
        sql: "SELECT * FROM items ORDER BY id",
        params: [],
      },
    );

    const state = await waitForLoaded(store);
    expect(state.rows).toHaveLength(2);
    expect(state.rows[0].label).toBe("one");

    await store.destroy();
  });
});

// Regression tests for #36: lifecycle races between setup, update, destroy and close.
describe("createLiveQueryStore lifecycle", () => {
  let db: PGliteWithLive;

  beforeAll(async () => {
    db = new PGlite({ extensions: { live } }) as PGliteWithLive;
    await db.exec(`CREATE TABLE nums (id INT PRIMARY KEY)`);
    await db.exec(`INSERT INTO nums VALUES (1), (2), (3)`);
  });

  afterAll(async () => {
    await db.close();
  });

  it("emits initial results once, not twice", async () => {
    const store = createLiveQueryStore(db, "SELECT * FROM nums ORDER BY id");
    let loadedEmissions = 0;
    const unsub = store.subscribe((s) => {
      if (!s.loading) loadedEmissions++;
    });

    await waitForLoaded(store);
    await new Promise((r) => setTimeout(r, 50));
    expect(loadedEmissions).toBe(1);

    unsub();
    await store.destroy();
  });

  it("concurrent update() calls: last one wins, no stale emissions after", async () => {
    const store = createLiveQueryStore<{ id: number }>(
      db,
      "SELECT * FROM nums WHERE id = $1",
      [1],
    );

    // Fire two updates without awaiting the first.
    const a = store.update("SELECT * FROM nums WHERE id = $1", [2]);
    const b = store.update("SELECT * FROM nums WHERE id = $1", [3]);
    await Promise.all([a, b]);

    const settled = await waitForLoaded(store);
    expect(settled.rows.map((r) => r.id)).toEqual([3]);

    // A write must only re-emit the current query's result, never an
    // orphaned subscription's.
    const seen: number[][] = [];
    const unsub = store.subscribe((s) => {
      if (!s.loading) seen.push(s.rows.map((r) => r.id));
    });
    seen.length = 0;
    await db.exec(`INSERT INTO nums VALUES (4)`);
    await new Promise((r) => setTimeout(r, 100));
    for (const rows of seen) expect(rows).toEqual([3]);

    unsub();
    await store.destroy();
    await db.exec(`DELETE FROM nums WHERE id = 4`);
  });

  it("destroy() right after creation releases the subscription", async () => {
    const store = createLiveQueryStore(db, "SELECT * FROM nums");
    // No waiting for load: destroy while setup is still in flight.
    await store.destroy();

    let emissions = 0;
    store.subscribe(() => emissions++);
    emissions = 0;
    await db.exec(`INSERT INTO nums VALUES (5)`);
    await new Promise((r) => setTimeout(r, 100));
    expect(emissions).toBe(0);
    await db.exec(`DELETE FROM nums WHERE id = 5`);
  });

  it("escaped LIKE patterns behave the same through a live query (#47)", async () => {
    // Live queries rewrite the SQL (which is why patterns use '%%'); make sure
    // the ESCAPE '\' clause and escaped params survive that path.
    await db.exec(`CREATE TABLE notes (id INT PRIMARY KEY, body TEXT)`);
    await db.exec(
      `INSERT INTO notes VALUES (1, '100% done'), (2, '1000 items'), (3, 'a_b'), (4, 'axb'), (5, 'C:\\dir')`,
    );
    const run = async (operator: "contains" | "ends_with", value: string) => {
      const q = buildQuery({
        table: "notes",
        filters: [{ id: "f", field: "body", operator, value }],
        sorting: [{ column: "id", direction: "asc" }],
      });
      const store = createLiveQueryStore<{ id: number }>(db, q.sql, q.params);
      const state = await waitForLoaded(store);
      await store.destroy();
      expect(state.error).toBeNull();
      return state.rows.map((r) => r.id);
    };

    expect(await run("contains", "100%")).toEqual([1]);
    expect(await run("contains", "a_b")).toEqual([3]);
    expect(await run("ends_with", "C:\\dir")).toEqual([5]);
  });

  it("destroy() then db.close() does not hang", async () => {
    const own = new PGlite({ extensions: { live } }) as PGliteWithLive;
    await own.exec(`CREATE TABLE t (id INT)`);
    const store = createLiveQueryStore(own, "SELECT * FROM t");
    await waitForLoaded(store); // resolves before live.query() does on PGLite 0.5
    await store.destroy();

    const closed = own.close().then(() => "closed");
    const timeout = new Promise((r) => setTimeout(() => r("timeout"), 3000));
    expect(await Promise.race([closed, timeout])).toBe("closed");
  });
});

// ─── Test Helpers ───────────────────────────────────────────────────────────

function waitForLoaded<T>(
  store: ReturnType<typeof createLiveQueryStore<T>>,
  timeout = 5000,
): Promise<{
  rows: T[];
  fields: any[];
  loading: boolean;
  error: Error | null;
  totalCount?: number;
}> {
  return waitForState(store, (s) => !s.loading, timeout);
}

function waitForState<T>(
  store: ReturnType<typeof createLiveQueryStore<T>>,
  predicate: (state: any) => boolean,
  timeout = 5000,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsub();
      reject(new Error("waitForState timed out"));
    }, timeout);

    let resolved = false;
    const unsub = store.subscribe((state) => {
      if (!resolved && predicate(state)) {
        resolved = true;
        clearTimeout(timer);
        // Defer unsubscribe to avoid calling unsub before it's assigned
        queueMicrotask(() => unsub());
        resolve(state);
      }
    });
  });
}

function waitForRowCount<T>(
  store: ReturnType<typeof createLiveQueryStore<T>>,
  count: number,
  timeout = 5000,
): Promise<any> {
  return waitForState(
    store,
    (s) => !s.loading && s.rows.length === count,
    timeout,
  );
}
