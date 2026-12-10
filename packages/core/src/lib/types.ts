// TypeScript types for @shotleybuilder/svelte-gridlite-kit

import type { Snippet } from "svelte";
import type { QueryAdapter } from "./adapter.js";

// ─── GridLite Props ─────────────────────────────────────────────────────────

/** Every prop of `<GridLite>`. */
export interface GridLiteProps {
  /** The data source: `createPGLiteAdapter(...)`, `createTanStackDBAdapter(...)` or your own. */
  adapter: QueryAdapter;
  config?: GridConfig | undefined;
  features?: GridFeatures;
  classNames?: Partial<ClassNameMap>;
  /** Bindable: the view menu changes it. */
  rowHeight?: RowHeight;
  /** Bindable: the view menu changes it. */
  columnSpacing?: ColumnSpacing;
  toolbarLayout?: ToolbarLayout;
  /** Built-in palette. Unset: inherit --gl-* tokens (light by default) (#43). */
  theme?: "light" | "dark" | undefined;
  onRowClick?: ((row: Record<string, unknown>) => void) | undefined;
  onStateChange?: ((state: GridState) => void) | undefined;
  /** Custom controls at the start of the toolbar. */
  toolbarStart?: Snippet;
  /** Custom controls at the end of the toolbar. */
  toolbarEnd?: Snippet;
  /** Custom row detail content (modal or panel). */
  rowDetail?: Snippet<[RowDetailContext]>;
  /** Bindable: the open row's id (`config.rowKey` value), or null. Set it to open a row (#65). */
  detailRowId?: string | null;
  /** Accessible name of the row detail dialog or panel. */
  detailLabel?: string;
  /**
   * Row detail opened, moved, closed, or its row left the rows on screen;
   * `'set'` when the app changed `detailRowId` itself (a deep link).
   */
  onDetailChange?: ((event: DetailChangeEvent) => void) | undefined;
  /**
   * Guard: return false (or resolve false) to keep the current row open, e.g.
   * on unsaved work. Asked before user changes only, not when the app sets
   * `detailRowId`. On a refusal, `onRowClick` isn't called either.
   */
  canChangeDetail?:
    | ((nextId: string | null) => boolean | Promise<boolean>)
    | undefined;
  /** Rich cell content; receives `{ value, row, column }`. */
  cell?: Snippet<
    [{ value: unknown; row: Record<string, unknown>; column: string }]
  >;
}

// ─── Feature Flags ──────────────────────────────────────────────────────────

export interface GridFeatures {
  columnVisibility?: boolean;
  columnResizing?: boolean;
  columnReordering?: boolean;
  filtering?: boolean;
  sorting?: boolean;
  /**
   * `true` (default): pages with a pager. `false`: one scrolling list capped at
   * `config.maxRows`. `'scroll'`: every matching row behind one scrollbar, with
   * only the rows near the viewport fetched and rendered (#64); needs
   * `config.rowKey`, and grouped grids page as with `true`.
   */
  pagination?: boolean | "scroll";
  grouping?: boolean;
  globalSearch?: boolean;
  rowDetail?: boolean;
  /**
   * `'modal'` (default): a dialog over the grid. `'panel'`: a non-modal panel
   * beside the grid, for working down a list (#65).
   */
  rowDetailMode?: "modal" | "panel";
  /** Close row detail when its row leaves the rows on screen (default: keep the last snapshot). */
  rowDetailCloseWhenHidden?: boolean;
}

/**
 * Why the open row detail changed (#65). `'open'`, `'navigate'` and `'close'`
 * are user actions; `'set'` is the app writing `detailRowId` (for example a
 * deep link); `'left-view'` is the open row leaving the rows on screen.
 */
export type DetailChangeReason =
  | "open"
  | "navigate"
  | "close"
  | "set"
  | "left-view";

/** Passed to `onDetailChange`. `row` is null on close, or when the row isn't on screen. */
export interface DetailChangeEvent {
  id: string | null;
  row: Record<string, unknown> | null;
  reason: DetailChangeReason;
}

/** What the `rowDetail` snippet receives. */
export interface RowDetailContext {
  /** The open row; null when it isn't among the rows on screen (e.g. a deep link to another page). */
  row: Record<string, unknown> | null;
  /** The open row's id: its `config.rowKey` value, or `#<index>` without one. */
  id: string | null;
  close: () => void;
  prev: () => void;
  next: () => void;
  hasPrev: boolean;
  hasNext: boolean;
}

// ─── Grid Configuration ─────────────────────────────────────────────────────

export interface GridConfig {
  /** Unique identifier for this grid instance (used for state persistence) */
  id: string;

  /** Column configuration overrides */
  columns?: ColumnConfig[];

  /** Default visible columns (by column name) */
  defaultVisibleColumns?: string[];

  /** Default column order (by column name) */
  defaultColumnOrder?: string[];

  /** Default column sizing */
  defaultColumnSizing?: Record<string, number>;

  /** Default filters applied on load */
  defaultFilters?: FilterNode[];

  /** Default filter logic */
  filterLogic?: FilterLogic;

  /** Default sorting applied on load */
  defaultSorting?: SortConfig[];

  /** Default grouping applied on load */
  defaultGrouping?: GroupConfig[];

  /** Default global search term applied on load */
  defaultGlobalSearch?: string;

  /** Default aggregate filters (HAVING) applied on load */
  defaultAggregateFilters?: AggregateFilter[];

  /** Pagination config */
  pagination?: {
    pageSize: number;
    pageSizeOptions?: number[];
  };

  /**
   * Column whose value identifies a row (e.g. `'id'`). Rows are keyed by it,
   * so the DOM for unchanged rows is reused when the data updates. Without it,
   * rows are keyed by position. Duplicate values are tolerated.
   */
  rowKey?: string;

  /**
   * With `features.pagination: false`, the most rows fetched and rendered
   * (default 1000). A notice says when more rows match. `false` removes the
   * cap; only do that for results known to be small (#60, #64).
   */
  maxRows?: number | false;
}

// ─── Column Configuration ───────────────────────────────────────────────────

export interface ColumnConfig {
  /** Column name (must match database column) */
  name: string;

  /** Display label (defaults to column name) */
  label?: string;

  /** Data type override (auto-detected from schema if not set) */
  dataType?: ColumnDataType;

  /** Options for 'select' type columns */
  selectOptions?: { value: string; label: string }[];

  /** Custom cell formatter */
  format?: (value: unknown) => string;

  /** Whether column is visible by default */
  visible?: boolean;

  /** Column width in pixels */
  width?: number;
}

/** Column data type — drives filter operator selection and value input rendering */
export type ColumnDataType =
  | "text"
  | "number"
  | "date"
  | "boolean"
  | "select"
  | "json";

/** A column as the adapter describes it: from the schema (PGLite), a Zod schema or a list (TanStack DB). */
export interface ColumnMetadata {
  name: string;
  dataType: ColumnDataType;
  postgresType: string;
  nullable: boolean;
  hasDefault: boolean;
}

// ─── Filtering ──────────────────────────────────────────────────────────────

export interface FilterCondition {
  id: string;
  field: string;
  operator: FilterOperator;
  value: unknown;
  /** Compare against another column instead of a literal value */
  valueColumn?: string;
  /** Interval offset added to valueColumn for date comparisons, e.g. "6 months" */
  intervalOffset?: string;
}

const VALID_INTERVAL = /^\d+\s+(second|minute|hour|day|week|month|year)s?$/i;

/** Validate an interval string against a safe pattern (prevents SQL injection) */
export function isValidInterval(s: string): boolean {
  return VALID_INTERVAL.test(s.trim());
}

export type FilterOperator =
  // String operators
  | "equals"
  | "not_equals"
  | "contains"
  | "not_contains"
  | "starts_with"
  | "ends_with"
  | "is_empty"
  | "is_not_empty"
  // Numeric operators
  | "greater_than"
  | "less_than"
  | "greater_or_equal"
  | "less_or_equal"
  // Date operators
  | "is_before"
  | "is_after"
  // Set membership
  | "in"
  // JSONB operators
  | "jsonb_has_key"
  | "jsonb_not_has_key";

export type FilterLogic = "and" | "or";

export interface FilterGroup {
  id: string;
  logic: FilterLogic;
  children: FilterNode[];
}

export type FilterNode = FilterCondition | FilterGroup;

export function isFilterGroup(node: FilterNode): node is FilterGroup {
  return "children" in node && Array.isArray((node as FilterGroup).children);
}

// ─── Sorting ────────────────────────────────────────────────────────────────

export interface SortConfig {
  column: string;
  direction: "asc" | "desc";
}

// ─── Grouping ───────────────────────────────────────────────────────────────

/** Maximum nested grouping levels (GroupBar and the column menu). */
export const MAX_GROUP_LEVELS = 3;

export interface GroupConfig {
  column: string;
  aggregations?: AggregationConfig[];
}

export interface AggregationConfig {
  column: string;
  function: AggregateFunction;
  alias?: string;
}

export type AggregateFunction = "count" | "sum" | "avg" | "min" | "max";

// ─── Aggregate Filters (HAVING) ────────────────────────────────────────────

export type AggregateFilterOperator =
  | "greater_than"
  | "less_than"
  | "greater_or_equal"
  | "less_or_equal"
  | "equals"
  | "not_equals";

export interface AggregateFilter {
  id: string;
  /** Aggregate function to filter on */
  function: AggregateFunction;
  /** Column to aggregate (omit for COUNT(*)) */
  column?: string;
  /** Comparison operator */
  operator: AggregateFilterOperator;
  /** Comparison value */
  value: number;
}

// ─── View Presets ───────────────────────────────────────────────────────────

export interface ViewPreset {
  id: string;
  name: string;
  description?: string;
  filters?: FilterNode[];
  filterLogic?: FilterLogic;
  sorting?: SortConfig[];
  grouping?: GroupConfig[];
  aggregateFilters?: AggregateFilter[];
  columnVisibility?: Record<string, boolean>;
  columnOrder?: string[];
}

// ─── Apply Config (batch state update) ──────────────────────────────────────

export interface ApplyConfigOptions {
  filters?: FilterNode[];
  filterLogic?: FilterLogic;
  sorting?: SortConfig[];
  grouping?: GroupConfig[];
  aggregateFilters?: AggregateFilter[];
  globalSearch?: string;
  page?: number;
  pageSize?: number;
  columnVisibility?: Record<string, boolean>;
  columnOrder?: string[];
  columnSizing?: Record<string, number>;
}

// ─── Grid State ─────────────────────────────────────────────────────────────

export interface GridState {
  columnVisibility: Record<string, boolean>;
  columnOrder: string[];
  columnSizing: Record<string, number>;
  filters: FilterNode[];
  filterLogic: FilterLogic;
  sorting: SortConfig[];
  grouping: GroupConfig[];
  aggregateFilters: AggregateFilter[];
  globalSearch: string;
  pagination: {
    page: number;
    pageSize: number;
    totalRows: number;
    totalPages: number;
  };
}

// ─── Styling ────────────────────────────────────────────────────────────────

export type RowHeight = "short" | "medium" | "tall" | "extra_tall";
export type ColumnSpacing = "narrow" | "normal" | "wide";
export type ToolbarLayout = "airtable" | "excel" | "shadcn" | "aggrid";

export interface ClassNameMap {
  container: string;
  table: string;
  thead: string;
  tbody: string;
  tr: string;
  th: string;
  td: string;
  pagination: string;
}

// ─── Query Builder Output ───────────────────────────────────────────────────

/** Parameterized SQL query — never construct SQL by string concatenation */
export interface ParameterizedQuery {
  sql: string;
  params: unknown[];
}
