// Adapter interfaces for @shotleybuilder/svelte-gridlite-kit
//
// These define the contract between GridLite (core) and any database backend.
// Adapters are constructed with their data source configuration and passed
// to GridLite via the `adapter` prop.

import type {
  AggregateFilter,
  ColumnDataType,
  ColumnMetadata,
  FilterNode,
  FilterLogic,
  ViewPreset,
  SortConfig,
  GroupConfig,
} from "./types.js";

// ─── Live Query Handle ──────────────────────────────────────────────────────

/**
 * A live (reactive) result subscription. Follows the Svelte store contract:
 * `subscribe` calls back immediately with the current state and returns an
 * unsubscribe function. Every later emission means the data changed.
 *
 * Group summary and group detail queries return this type: GridLite replaces
 * them (destroy + create) rather than updating them in place.
 */
export interface LiveHandle<T = Record<string, unknown>> {
  subscribe(callback: (state: LiveQueryState<T>) => void): () => void;
  refresh(): Promise<void>;
  destroy(): Promise<void>;
}

/** A flat live query, which can switch to a new descriptor in place. */
export interface LiveQueryHandle<
  T = Record<string, unknown>,
> extends LiveHandle<T> {
  update(query: QueryDescriptor): Promise<void>;
}

/** Returned by `createLiveGroupSummary` and `createLiveGroupDetail`. */
export type GroupLiveQueryHandle<T = Record<string, unknown>> = LiveHandle<T>;

/** A result column. `dataType` uses GridLite's types, not database type ids. */
export interface LiveQueryField {
  name: string;
  dataType: ColumnDataType;
}

export interface LiveQueryState<T = Record<string, unknown>> {
  rows: T[];
  fields: LiveQueryField[];
  totalCount?: number;
  loading: boolean;
  error: Error | null;
}

// ─── Column State Entry ─────────────────────────────────────────────────────

export interface ColumnStateEntry {
  name: string;
  visible: boolean;
  width: number | null;
  position: number | null;
  label: string | null;
}

// ─── Query Descriptors ──────────────────────────────────────────────────────
//
// Structured representations of queries that GridLite passes to adapters.
// Each adapter compiles these into its native query language (SQL, fluent API, etc.).
// The adapter injects its own table/source and allowedColumns — callers don't need them.
//
// `searchColumns`: when omitted, global search covers every column in
// getAllowedColumns(), each compared as text (`col::text ILIKE '%term%'`,
// with % and _ matched literally). An explicit list narrows it.

/** Descriptor for a flat SELECT query (live or one-shot). */
export interface QueryDescriptor {
  filters?: FilterNode[];
  filterLogic?: FilterLogic;
  sorting?: SortConfig[];
  page?: number;
  pageSize?: number;
  globalSearch?: string;
  searchColumns?: string[];
}

/** Descriptor for a COUNT(*) query. */
export interface CountDescriptor {
  filters?: FilterNode[];
  filterLogic?: FilterLogic;
  globalSearch?: string;
  searchColumns?: string[];
}

/** Descriptor for a GROUP BY summary query. */
export interface GroupSummaryDescriptor {
  grouping: GroupConfig[];
  filters?: FilterNode[];
  filterLogic?: FilterLogic;
  sorting?: SortConfig[];
  page?: number;
  pageSize?: number;
  globalSearch?: string;
  searchColumns?: string[];
  aggregateFilters?: AggregateFilter[];
}

/** Descriptor for counting distinct groups. */
export interface GroupCountDescriptor {
  grouping: GroupConfig[];
  filters?: FilterNode[];
  filterLogic?: FilterLogic;
  globalSearch?: string;
  searchColumns?: string[];
  aggregateFilters?: AggregateFilter[];
}

/** Descriptor for detail rows within an expanded group. */
export interface GroupDetailDescriptor {
  groupValues: { column: string; value: unknown }[];
  filters?: FilterNode[];
  filterLogic?: FilterLogic;
  sorting?: SortConfig[];
  globalSearch?: string;
  searchColumns?: string[];
}

// ─── Query Adapter Interface ────────────────────────────────────────────────

/**
 * The contract between GridLite (core) and any database backend.
 *
 * Adapters are constructed with their data source configuration
 * (e.g., PGLite instance + table name). GridLite receives a
 * ready-to-use adapter via the `adapter` prop.
 */
export interface QueryAdapter {
  // ── Lifecycle ───────────────────────────────────────────────────────────

  /**
   * Initialize the adapter: run migrations, validate the connection and
   * discover the columns. Rejects when no columns can be found (a missing
   * table, the wrong schema, a query with no columns). Call it once, before
   * any other method.
   */
  init(): Promise<void>;

  /** Clean up resources (close subscriptions, etc.). */
  destroy(): void;

  // ── Schema ──────────────────────────────────────────────────────────────

  /** Column metadata for the data source, as discovered by init(). */
  introspect(): Promise<ColumnMetadata[]>;

  /**
   * The column names queries may reference (filters, sorting, grouping,
   * search). Valid after init(); before it, `[]`.
   */
  getAllowedColumns(): string[];

  // ── Query Execution ─────────────────────────────────────────────────────

  /** Create a live (reactive) query for flat row data. */
  createLiveQuery(query: QueryDescriptor): LiveQueryHandle;

  /** Execute a count query. Returns the total number of matching rows. */
  executeCount(query: CountDescriptor): Promise<number>;

  /** Create a live (reactive) group summary query. Returns group header rows with aggregations. */
  createLiveGroupSummary(query: GroupSummaryDescriptor): GroupLiveQueryHandle;

  /** Execute a group count query. Returns how many distinct groups exist. */
  executeGroupCount(query: GroupCountDescriptor): Promise<number>;

  /** Create a live (reactive) group detail query. Returns detail rows for an expanded group. */
  createLiveGroupDetail(query: GroupDetailDescriptor): GroupLiveQueryHandle;

  // ── State Persistence ───────────────────────────────────────────────────

  /** Load persisted column state for a grid instance. */
  loadColumnState(gridId: string, viewId?: string): Promise<ColumnStateEntry[]>;

  /** Save column state for a grid instance. */
  saveColumnState(
    gridId: string,
    columns: ColumnStateEntry[],
    viewId?: string,
  ): Promise<void>;

  // ── View Persistence ─────────────────────────────────────────────────────

  /** Save (upsert) a view configuration for a grid instance. */
  saveView(gridId: string, view: ViewPreset): Promise<void>;

  /** Load a grid's view by ID. Returns null if not found. View ids are scoped to their grid. */
  loadView(gridId: string, viewId: string): Promise<ViewPreset | null>;

  /** Load all views for a grid instance, sorted by name. */
  loadViews(gridId: string): Promise<ViewPreset[]>;

  /** Delete a grid's view by ID, and that view's column state. Other grids are untouched. */
  deleteView(gridId: string, viewId: string): Promise<void>;

  /** Load the default view for a grid instance (if one is set). */
  loadDefaultView(gridId: string): Promise<ViewPreset | null>;

  /** Set a view as the default for its grid. Clears any previous default. */
  setDefaultView(gridId: string, viewId: string): Promise<void>;

  // ── Filter Suggestions ──────────────────────────────────────────────────

  /** Fetch distinct values for a column (for autocomplete suggestions). */
  getDistinctValues(column: string): Promise<string[]>;

  /** Fetch min/max range for a numeric column. */
  getNumericRange(column: string): Promise<{ min: number; max: number } | null>;
}
