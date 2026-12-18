/**
 * The shared fixture (`@shotleybuilder/gridlite-http-conformance`'s rows and
 * columns) loaded into PGLite, the reference, and a TanStack DB collection.
 * PGLite loads the same `fixtureSql()` that ships as `fixture.sql`, so that
 * file is checked on every run.
 */
import { PGlite } from "@electric-sql/pglite";
import { live } from "@electric-sql/pglite/live";
import { createCollection, localOnlyCollectionOptions } from "@tanstack/db";
import { createPGLiteAdapter } from "@shotleybuilder/gridlite-adapter-pglite";
import type { PGliteWithLive } from "@shotleybuilder/gridlite-adapter-pglite";
import { createTanStackDBAdapter } from "@shotleybuilder/gridlite-adapter-tanstack-db";
import type { QueryAdapter } from "@shotleybuilder/svelte-gridlite-kit/adapter";
import {
  COLUMNS,
  ROWS,
  TABLE,
  fixtureSql,
  type Employee,
} from "@shotleybuilder/gridlite-http-conformance";

export { COLUMNS, ROWS, TABLE };

export async function createPGLite(): Promise<{
  adapter: QueryAdapter;
  db: PGliteWithLive;
}> {
  const db = (await PGlite.create({
    extensions: { live },
  })) as unknown as PGliteWithLive;
  await db.exec(fixtureSql());
  const adapter = createPGLiteAdapter({ db, table: TABLE });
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
