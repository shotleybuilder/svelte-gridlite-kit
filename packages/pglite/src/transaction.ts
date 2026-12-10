import type { PGlite, Transaction } from "@electric-sql/pglite";

/**
 * `db.transaction(fn)`, then sync to the database's storage.
 *
 * PGLite (checked on 0.5.5) syncs its filesystem (IndexedDB, OPFS) after each
 * ordinary query, but not after a transaction: the queries inside skip the
 * sync, and so does the COMMIT. A transaction's writes reach storage only when
 * some later query runs. For the grid's saves, there often isn't one, so the
 * last layout change was lost on reload.
 */
export async function durableTransaction<T>(
  db: PGlite,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  const result = await db.transaction(fn);
  await db.syncToFs();
  return result;
}
