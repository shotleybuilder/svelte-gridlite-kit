// Public API for @shotleybuilder/svelte-gridlite-kit

// Adapter interfaces
export type {
  QueryAdapter,
  LiveHandle,
  LiveQueryHandle,
  GroupLiveQueryHandle,
  LiveQueryField,
  LiveQueryState,
  ColumnStateEntry,
  QueryDescriptor,
  CountDescriptor,
  GroupSummaryDescriptor,
  GroupCountDescriptor,
  GroupDetailDescriptor,
} from "./adapter.js";

// Typed query errors (#70)
export {
  GridLiteQueryError,
  isGridLiteQueryError,
  QUERY_ERROR_CODES,
} from "./errors.js";
export type { QueryErrorCode } from "./errors.js";

// Main component
export { default as GridLite } from "./GridLite.svelte";

// Record panel, for custom layouts
export { default as RecordPanel } from "./components/RecordPanel.svelte";

// TypeScript types
export type {
  GridLiteProps,
  GridConfig,
  GridFeatures,
  DetailChangeEvent,
  DetailChangeReason,
  RowDetailContext,
  GridState,
  ColumnConfig,
  ColumnDataType,
  ColumnMetadata,
  FilterCondition,
  FilterOperator,
  FilterLogic,
  FilterGroup,
  FilterNode,
  SortConfig,
  GroupConfig,
  AggregationConfig,
  AggregateFunction,
  AggregateFilter,
  AggregateFilterOperator,
  ViewPreset,
  ClassNameMap,
  RowHeight,
  ColumnSpacing,
  ParameterizedQuery,
  ToolbarLayout,
  ApplyConfigOptions,
} from "./types.js";

export { isFilterGroup, isValidInterval } from "./types.js";

// Query builder
export {
  quoteIdentifier,
  resolveFrom,
  buildWhereClause,
  buildWhereClauseFromNodes,
  buildOrderByClause,
  buildGroupByClause,
  buildPaginationClause,
  buildGlobalSearchClause,
  buildHavingClause,
  buildGroupOrderByClause,
  buildGroupSummaryQuery,
  buildGroupCountQuery,
  buildGroupDetailQuery,
  buildQuery,
  buildCountQuery,
  GROUP_VIRTUAL_COLUMNS,
} from "./query/builder.js";
export type {
  QueryOptions,
  GroupSummaryOptions,
  GroupDetailOptions,
  GroupVirtualColumn,
} from "./query/builder.js";

// Schema type mapping (pure functions — no db dependency)
export { mapPostgresType, mapOidToDataType } from "./query/schema.js";

// Filter utilities
export { getOperatorsForType } from "./utils/filters.js";
export type { OperatorOption } from "./utils/filters.js";

// Fuzzy search utilities
export { fuzzyMatch, fuzzySearch, highlightMatches } from "./utils/fuzzy.js";
export type { FuzzyMatch } from "./utils/fuzzy.js";

// Formatters
export {
  displayValue,
  formatDate,
  formatCurrency,
  formatNumber,
  formatPercent,
} from "./utils/formatters.js";
