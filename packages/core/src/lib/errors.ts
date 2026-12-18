// Typed query errors for @shotleybuilder/svelte-gridlite-kit (#70)
//
// Every adapter rejects bad input with the same codes, so the conformance
// suite can compare them and an HTTP server can send them as 400 bodies.

/**
 * Why a query was rejected:
 * - `unknown_column`: a column outside the adapter's allowed columns.
 * - `unknown_operator`: a filter or aggregate-filter operator GridLite doesn't know.
 * - `invalid_descriptor`: a malformed descriptor, or a value the column's type can't take.
 * - `unsupported`: valid, but this adapter can't run it.
 * - `page_size_too_large`: over a server's page-size cap (HTTP).
 * - `descriptor_too_large`: too large to send in a URL (HTTP client).
 */
export type QueryErrorCode =
  | "unknown_column"
  | "unknown_operator"
  | "invalid_descriptor"
  | "unsupported"
  | "page_size_too_large"
  | "descriptor_too_large";

export const QUERY_ERROR_CODES: readonly QueryErrorCode[] = [
  "unknown_column",
  "unknown_operator",
  "invalid_descriptor",
  "unsupported",
  "page_size_too_large",
  "descriptor_too_large",
];

/** A query rejected for one of the reasons in {@link QueryErrorCode}. */
export class GridLiteQueryError extends Error {
  readonly code: QueryErrorCode;

  constructor(code: QueryErrorCode, message: string) {
    super(message);
    this.name = "GridLiteQueryError";
    this.code = code;
  }
}

/** True for a GridLiteQueryError, including one from another copy of the package. */
export function isGridLiteQueryError(e: unknown): e is GridLiteQueryError {
  if (e instanceof GridLiteQueryError) return true;
  if (!(e instanceof Error)) return false;
  const code: unknown = (e as Error & { code?: unknown }).code;
  return (
    typeof code === "string" &&
    (QUERY_ERROR_CODES as readonly string[]).includes(code)
  );
}
