/**
 * Postgres errors as GridLite query errors (#70).
 *
 * A data exception (SQLSTATE class 22, e.g. 22P02 "invalid input syntax for
 * type integer") means the descriptor carried a value the column's type can't
 * take: `invalid_descriptor`, as the TanStack DB adapter reports it. Any other
 * database error keeps no code.
 */
import { GridLiteQueryError } from "@shotleybuilder/svelte-gridlite-kit/errors";

export function toQueryError(err: unknown): Error {
  const sqlstate = (err as { code?: unknown } | null)?.code;
  if (typeof sqlstate === "string" && sqlstate.startsWith("22")) {
    const message = err instanceof Error ? err.message : String(err);
    return new GridLiteQueryError("invalid_descriptor", message);
  }
  return err instanceof Error ? err : new Error(String(err));
}

/** Run a one-shot query, mapping database errors through {@link toQueryError}. */
export async function coded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw toQueryError(err);
  }
}
