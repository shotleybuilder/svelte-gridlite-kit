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

// Main component
export { default as GridLite } from "./GridLite.svelte";

// UI components
export { default as FilterBar } from "./components/FilterBar.svelte";
export { default as FilterConditionRow } from "./components/FilterCondition.svelte";
export { default as SortBar } from "./components/SortBar.svelte";
export { default as SortCondition } from "./components/SortCondition.svelte";
export { default as GroupBar } from "./components/GroupBar.svelte";
export { default as CellContextMenu } from "./components/CellContextMenu.svelte";
export { default as ColumnMenu } from "./components/ColumnMenu.svelte";
export { default as ColumnPicker } from "./components/ColumnPicker.svelte";
export { default as RowDetailModal } from "./components/RowDetailModal.svelte";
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
  formatDate,
  formatCurrency,
  formatNumber,
  formatPercent,
} from "./utils/formatters.js";
