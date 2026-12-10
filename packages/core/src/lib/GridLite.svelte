<script lang="ts">
	/**
	 * GridLite — SQL-native data grid component
	 *
	 * Accepts a PGLite instance + table name (or raw query).
	 * All UI operations (filter, sort, group, paginate) translate to SQL.
	 * PGLite live queries push reactive updates to the UI.
	 */

	import { onMount, onDestroy, untrack, tick } from 'svelte';
	import type {
		GridLiteProps,
		GridConfig,
		ApplyConfigOptions,
		FilterCondition,
		FilterNode,
		FilterLogic,
		SortConfig,
		GroupConfig,
		AggregateFilter,
		ColumnMetadata,
		RowHeight,
		ColumnSpacing
	} from './types.js';
	import type { QueryAdapter, LiveHandle, LiveQueryHandle, LiveQueryState } from './adapter.js';
	import { MAX_GROUP_LEVELS } from './types.js';
	import { displayValue } from './utils/formatters.js';
	import { BlockLoader } from './utils/blocks.js';
	import {
		BLOCK_SIZE,
		FALLBACK_ROW_PX,
		blocksFor,
		layout,
		reachableRows,
		scrollToShow,
		visibleRange,
		windowRange
	} from './utils/window.js';
	import { groupKeyOf, isWithin, staleKeys } from './grouping.js';
	import FilterBar from './components/FilterBar.svelte';
	import SortBar from './components/SortBar.svelte';
	import GroupBar from './components/GroupBar.svelte';
	import CellContextMenu from './components/CellContextMenu.svelte';
	import ColumnMenu from './components/ColumnMenu.svelte';
	import ColumnPicker from './components/ColumnPicker.svelte';
	import RowDetailModal from './components/RowDetailModal.svelte';
	import RecordPanel from './components/RecordPanel.svelte';

	// ─── Props ────────────────────────────────────────────────────────────────

	let {
		adapter,
		config = undefined,
		features = {},
		classNames = {},
		rowHeight = $bindable('medium'),
		columnSpacing = $bindable('normal'),
		toolbarLayout = 'airtable',
		theme = undefined,
		onRowClick = undefined,
		onStateChange = undefined,
		toolbarStart = undefined,
		toolbarEnd = undefined,
		rowDetail = undefined,
		detailRowId = $bindable(null),
		detailLabel = 'Row details',
		onDetailChange = undefined,
		canChangeDetail = undefined,
		cell
	}: GridLiteProps = $props();

	// ─── Internal State ───────────────────────────────────────────────────────

	let columns: ColumnMetadata[] = $state([]);
	let initialized = $state(false);
	let error: string | null = $state(null);

	// Grid state. The config.default* values are initial values only, read
	// untracked on purpose: later config changes must not reset user edits.
	// Use applyConfig() to change them after mount.
	const initial = untrack(() => config);
	let filters: FilterNode[] = $state(initial?.defaultFilters ?? []);
	let filterLogic: FilterLogic = $state(initial?.filterLogic ?? 'and');
	let sorting: SortConfig[] = $state(initial?.defaultSorting ?? []);
	let grouping: GroupConfig[] = $state(initial?.defaultGrouping ?? []);
	let globalSearch = $state(initial?.defaultGlobalSearch ?? '');
	let aggregateFilters: AggregateFilter[] = $state(initial?.defaultAggregateFilters ?? []);
	let page = $state(0);
	let pageSize = $state(initial?.pagination?.pageSize ?? 25);
	// Unlike the defaults, config.pagination.pageSize keeps applying: when the
	// prop changes after mount, the grid switches to it (#50).
	let appliedConfigPageSize = initial?.pagination?.pageSize;
	$effect(() => {
		const next = config?.pagination?.pageSize;
		if (next === undefined || next === appliedConfigPageSize) return;
		appliedConfigPageSize = next;
		untrack(() => {
			if (next !== pageSize) setPageSize(next);
		});
	});
	let totalRows = $state(0);
	let searchDebounceTimer: ReturnType<typeof setTimeout> | undefined;
	let filterDebounceTimer: ReturnType<typeof setTimeout> | undefined;
	const FILTER_DEBOUNCE_MS = 250;

	// Query lifecycle (#44, #49)
	/** Bumped by every rebuild; a rebuild that sees a newer value after an await is stale. */
	let queryGen = 0;
	let isDestroyed = false;
	/** True once the first result (or error) has arrived; the full-screen loader shows only before that. */
	let hasLoaded = $state(false);
	/** True while a newer query is loading; previous rows stay visible. */
	let reloading = $state(false);
	/** Error from the grouped queries (flat-query errors live in storeState.error). */
	let groupError: string | null = $state(null);
	/** totalRows as last reported through onStateChange. */
	let lastNotifiedTotal: number | undefined;

	// Toolbar UI state
	let filterExpanded = $state(false);
	let sortExpanded = $state(false);
	let groupExpanded = $state(false);

	// Context menu state
	let contextMenu: {
		x: number;
		y: number;
		value: unknown;
		columnName: string;
		columnLabel: string;
		isNumeric: boolean;
	} | null = $state(null);

	// Column menu state
	let columnMenuOpen: string | null = $state(null);

	// View controls UI state
	let showRowHeightMenu = $state(false);
	let showColumnSpacingMenu = $state(false);
	let showColumnPicker = $state(false);

	const rowHeightOptions: RowHeight[] = ['short', 'medium', 'tall', 'extra_tall'];
	const columnSpacingOptions: ColumnSpacing[] = ['narrow', 'normal', 'wide'];

	// Column visibility state
	let columnVisibility: Record<string, boolean> = $state({});

	// Column order state
	let columnOrder: string[] = $state(initial?.defaultColumnOrder ?? []);
	let draggedColumnId: string | null = $state(null);
	let dragOverColumnId: string | null = $state(null);

	// Column sizing state
	let columnSizing: Record<string, number> = $state(initial?.defaultColumnSizing ?? {});
	let resizingColumn: string | null = $state(null);
	let resizeStartX = $state(0);
	let resizeStartWidth = $state(0);

	const COL_MIN_WIDTH = 62;
	const COL_MAX_WIDTH = 1000;
	const COL_DEFAULT_WIDTH = 180;

	// Custom labels state (user-editable, persisted)
	let customLabels: Record<string, string> = $state({});
	let editingColumnLabel: string | null = $state(null);
	let editingLabelValue = $state('');

	// Grouped view state
	interface GroupRow {
		/** The group column values at this level (e.g. { department: 'Engineering' }) */
		values: Record<string, unknown>;
		/** Summary values from GROUP BY (includes _count and any aggregations) */
		summary: Record<string, unknown>;
		/** Number of rows in this group */
		count: number;
		/** Nesting depth: 0 = top-level group, 1 = sub-group, 2 = sub-sub-group */
		depth: number;
		/** Sub-groups (when there are deeper group levels to show) */
		subGroups: GroupRow[] | null;
		/** Detail rows (only at the deepest group level) */
		children: Record<string, unknown>[] | null;
	}
	let groupData: GroupRow[] = $state([]);
	let expandedGroups: Set<string> = $state(new Set());
	let totalGroups = $state(0);
	let groupLoading: Set<string> = $state(new Set());

	// Live group subscription handles
	// $state.raw: handles are compared by identity (`store !== handle`), and
	// $state would wrap plain-object handles in a proxy that never equals them.
	let groupSummaryHandle: LiveHandle | null = $state.raw(null);
	let groupHandles: Map<string, LiveHandle> = $state(new Map());

	// Row detail state
	/** Last-seen copy of the open row, kept while it is off screen (#65). */
	let detailSnapshot: Record<string, unknown> | null = $state.raw(null);
	let detailPanelEl: HTMLElement | null = $state(null);
	let containerEl: HTMLElement | undefined = $state();

	// Live query handle
	let store: LiveQueryHandle | null = $state.raw(null);
	let storeState: LiveQueryState = $state({
		rows: [],
		fields: [],
		loading: true,
		error: null
	});

	// ─── Computed ─────────────────────────────────────────────────────────────

	let totalPages = $derived(pageSize > 0 ? Math.ceil(totalRows / pageSize) : 0);

	let containerClass = $derived(
		[
			'gridlite-container',
			`gridlite-row-${rowHeight}`,
			`gridlite-spacing-${columnSpacing}`,
			`gridlite-layout-${toolbarLayout}`,
			theme ? `gridlite-${theme}` : '',
			classNames.container ?? ''
		]
			.filter(Boolean)
			.join(' ')
	);

	// Visible columns (respecting config + columnVisibility toggle state)
	let visibleColumns = $derived(
		columns.filter((col) => {
			// If columnVisibility has an explicit entry, use it
			if (col.name in columnVisibility) {
				return columnVisibility[col.name];
			}
			// Otherwise fall back to config defaults
			if (config?.defaultVisibleColumns) {
				return config.defaultVisibleColumns.includes(col.name);
			}
			return true;
		})
	);

	// Ordered columns (columnOrder state takes priority, then config default, then schema order)
	let orderedColumns = $derived.by(() => {
		const order = columnOrder.length > 0 ? columnOrder : (config?.defaultColumnOrder ?? []);
		if (order.length > 0) {
			return [...visibleColumns].sort((a, b) => {
				const ai = order.indexOf(a.name);
				const bi = order.indexOf(b.name);
				if (ai === -1 && bi === -1) return 0;
				if (ai === -1) return 1;
				if (bi === -1) return -1;
				return ai - bi;
			});
		}
		return visibleColumns;
	});

	// Valid groups (only entries where the user has selected a column)
	let validGrouping = $derived(grouping.filter((g) => g.column !== ''));

	// Whether grouping is active
	let isGrouped = $derived(validGrouping.length > 0);

	// Number of hidden columns (for badge display)
	let hiddenColumnCount = $derived(columns.length - visibleColumns.length);

	// Columns to show in headers and child rows when grouping — excludes grouped columns
	let nonGroupedColumns = $derived(
		isGrouped
			? orderedColumns.filter((col) => !validGrouping.some((g) => g.column === col.name))
			: orderedColumns
	);

	// Merge custom labels into columnConfigs for sub-components
	let mergedColumnConfigs = $derived.by(() => {
		const base = config?.columns ?? [];
		if (Object.keys(customLabels).length === 0) return base;
		// Build a map of existing configs
		const configMap = new Map(base.map((c) => [c.name, c]));
		// Merge custom labels: override existing or add new entries
		for (const [name, label] of Object.entries(customLabels)) {
			const existing = configMap.get(name);
			if (existing) {
				configMap.set(name, { ...existing, label });
			} else {
				configMap.set(name, { name, label });
			}
		}
		return [...configMap.values()];
	});

	/** Build a composite key for a group row (using values up to its depth) */
	function groupKey(group: GroupRow): string {
		return groupKeyOf(group.values);
	}

	/** Every key that has a live handle or is marked expanded. */
	function trackedGroupKeys(): Set<string> {
		return new Set([...groupHandles.keys(), ...expandedGroups]);
	}

	/** Destroy the handles of these groups and forget their expanded/loading state (#51). */
	function dropGroupKeys(keys: string[]) {
		if (keys.length === 0) return;
		const drop = new Set(keys);
		for (const key of drop) {
			const handle = groupHandles.get(key);
			if (handle) {
				groupHandles.delete(key); // detach first: its subscriber checks this
				handle.destroy();
			}
		}
		expandedGroups = new Set([...expandedGroups].filter((k) => !drop.has(k)));
		groupLoading = new Set([...groupLoading].filter((k) => !drop.has(k)));
	}

	// ─── Query Building & Subscription ────────────────────────────────────────

	/** The adapter the current init() ran against; a change re-initialises (#52). */
	let initedAdapter: QueryAdapter | null = null;
	let initGen = 0;

	async function init() {
		const target = adapter;
		initedAdapter = target;
		const gen = ++initGen;
		const stale = () => gen !== initGen || isDestroyed;
		try {
			// Initialize the adapter (runs migrations, introspects schema, etc.)
			await target.init();
			if (stale()) return;

			// Columns are discovered by the adapter in both table and query mode (#48)
			const discovered = await target.introspect();
			if (stale()) return;
			columns = discovered;

			// Load persisted column state (labels, visibility, order, widths)
			if (config?.id) {
				const savedState = await target.loadColumnState(config.id);
				if (stale()) return;
				if (savedState.length > 0) {
					const labels: Record<string, string> = {};
					const visibility: Record<string, boolean> = {};
					const widths: Record<string, number> = {};
					const currentColumnNames = new Set(columns.map((c) => c.name));

					// Sort by position to reconstruct order
					const sorted = [...savedState].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
					const order: string[] = [];

					for (const col of sorted) {
						// Only restore state for columns that still exist in the schema
						if (!currentColumnNames.has(col.name)) continue;

						if (col.label) labels[col.name] = col.label;
						visibility[col.name] = col.visible;
						if (col.width != null) widths[col.name] = col.width;
						if (col.position != null) order.push(col.name);
					}

					// Append any new columns (in schema but not in saved state) to the end
					for (const col of columns) {
						if (!order.includes(col.name)) {
							order.push(col.name);
						}
					}

					if (Object.keys(labels).length > 0) customLabels = labels;
					if (Object.keys(visibility).length > 0) columnVisibility = visibility;
					if (Object.keys(widths).length > 0) columnSizing = { ...columnSizing, ...widths };
					if (order.length > 0) columnOrder = order;
				}
			}

			initialized = true;
			await rebuildQuery();
		} catch (err) {
			if (stale()) return;
			error = err instanceof Error ? err.message : String(err);
		}
	}

	/**
	 * Swap to a new adapter (#52): save any pending layout to the old one, drop
	 * the old queries and the old layout, then initialise against the new one.
	 * Filters, sorting, grouping and search are kept; columns they name that the
	 * new source doesn't have show up as a query error.
	 */
	async function reinit() {
		flushColumnState();
		queryGen++;
		const oldStore = store;
		store = null;
		oldStore?.destroy();
		await destroyAllGroupHandles();
		stopScroll();
		initialized = false;
		hasLoaded = false;
		error = null;
		groupError = null;
		storeState = { rows: [], fields: [], loading: true, error: null };
		columns = [];
		customLabels = {};
		columnVisibility = {};
		columnOrder = untrack(() => config?.defaultColumnOrder ?? []);
		columnSizing = untrack(() => config?.defaultColumnSizing ?? {});
		expandedGroups = new Set();
		groupData = [];
		page = 0;
		totalRows = 0;
		await init();
	}

	$effect(() => {
		const next = adapter;
		untrack(() => {
			if (initedAdapter && next !== initedAdapter) reinit();
		});
	});

	// features.pagination switches between paged, capped (#52) and scroll (#64)
	// queries. Scroll mode needs a rowKey (a tiebreak for stable blocks).
	let flatMode = $derived<'paged' | 'capped' | 'scroll'>(
		features.pagination === false
			? 'capped'
			: features.pagination === 'scroll'
				? config?.rowKey
					? 'scroll'
					: 'capped'
				: 'paged'
	);
	/** Grouped results page as before: group-detail queries have no limit to scroll. */
	let mode = $derived<'paged' | 'capped' | 'scroll'>(
		flatMode === 'scroll' && grouping.some((g) => g.column !== '') ? 'paged' : flatMode
	);
	let warnedNoRowKey = false;
	$effect(() => {
		if (features.pagination === 'scroll' && !config?.rowKey && !warnedNoRowKey) {
			warnedNoRowKey = true;
			console.warn(
				"GridLite: features.pagination 'scroll' needs config.rowKey; showing capped rows instead"
			);
		}
	});
	let lastPagination: string | undefined;
	$effect(() => {
		const next = flatMode;
		untrack(() => {
			if (lastPagination !== undefined && next !== lastPagination) {
				page = 0;
				rebuildQuery();
				notifyStateChange();
			}
			lastPagination = next;
		});
	});

	/**
	 * Rebuild the live query from current state.
	 *
	 * Rebuilds can overlap (every setter calls this without awaiting), so each one
	 * takes a generation number and bails out after any await if a newer rebuild
	 * started or the component was destroyed (#49). Handles are detached before
	 * they're destroyed, so two rebuilds never destroy the same handle or leak one.
	 */
	async function rebuildQuery() {
		if (!initialized || isDestroyed) return;
		const gen = ++queryGen;
		const stale = () => gen !== queryGen || isDestroyed;

		// This rebuild reads current state, so it supersedes any pending debounced one.
		clearTimeout(filterDebounceTimer);
		groupError = null;
		reloading = true;

		const oldStore = store;
		store = null;
		if (oldStore) await oldStore.destroy();
		if (stale()) return;

		const currentlyGrouped = grouping.filter((g) => g.column !== '').length > 0;
		if (currentlyGrouped) {
			// Grouped mode — use two-query strategy (scroll mode pages when grouped)
			stopScroll();
			await rebuildGroupedQuery(gen);
			return;
		}

		// Build descriptor from current UI state
		const usePagination = mode === 'paged';
		const scrolling = mode === 'scroll';

		// Get total count for pagination
		if (usePagination) {
			const total = await countRows();
			if (stale()) return;
			totalRows = total;
			notifyIfTotalsChanged();
		}
		// Scroll mode sizes the scrollbar from the count, applied with the new rows
		let scrollTotal = 0;
		if (scrolling) {
			scrollTotal = await countRows();
			if (stale()) return;
		}

		// Clear grouped state when not grouping
		await destroyAllGroupHandles();
		if (stale()) return;
		groupData = [];
		expandedGroups = new Set();
		totalGroups = 0;

		if (scrolling) {
			startScroll(gen, scrollTotal);
			return;
		}
		stopScroll();

		// Unpaginated mode fetches at most maxRows (+1 to detect more) (#60)
		const cap = usePagination ? null : rowCapFor(config);
		const handle = adapter.createLiveQuery({
			filters,
			filterLogic,
			sorting,
			page: usePagination ? page : cap !== null ? 0 : undefined,
			pageSize: usePagination ? pageSize : cap !== null ? cap + 1 : undefined,
			globalSearch: globalSearch || undefined
		});
		store = handle;
		let firstResult = true;
		handle.subscribe((state) => {
			// A replaced handle can still emit (e.g. after a table write); ignore it.
			if (store !== handle) return;

			if (state.loading) {
				// Keep the previous rows on screen until the new ones arrive (#44).
				reloading = true;
				return;
			}

			storeState = state;
			reloading = false;
			hasLoaded = true;

			// Count the full result only when the cap cut it short
			if (cap !== null && state.rows.length > cap) {
				countRows()
					.then((total) => {
						if (store === handle) cappedTotal = total;
					})
					.catch(() => {});
			} else {
				cappedTotal = null;
			}

			// Fallback for adapters whose introspect() returned nothing: use the
			// result fields. Built-in adapters always introspect (#48).
			if (columns.length === 0 && state.fields.length > 0) {
				columns = state.fields.map((f) => ({
					name: f.name,
					dataType: f.dataType,
					postgresType: 'unknown',
					nullable: true,
					hasDefault: false
				}));
			}

			// Later emissions mean the data changed: keep totals live (#49).
			if (!firstResult && !state.error) refreshTotals(gen);
			firstResult = false;
		});
	}

	/** Re-count after a live data change, clamp the page, and report new totals. */
	async function refreshTotals(gen: number) {
		if (mode === 'capped') return;
		const grouped = grouping.some((g) => g.column !== '');
		const total = grouped ? await countGroups().catch(() => totalGroups) : await countRows();
		if (gen !== queryGen || isDestroyed) return;

		if (grouped) totalGroups = total;
		totalRows = total;

		const lastPage = Math.max(0, Math.ceil(total / pageSize) - 1);
		if (page > lastPage) {
			// Rows were deleted from under the current page.
			page = lastPage;
			rebuildQuery();
			notifyStateChange();
			return;
		}
		notifyIfTotalsChanged();
	}

	/** Clean aggregations (remove entries with empty column names) */
	function cleanAgg(g: GroupConfig): GroupConfig {
		return {
			...g,
			aggregations: g.aggregations?.filter((a) => a.column !== '') ?? undefined
		};
	}

	async function destroyAllGroupHandles() {
		// Detach first so an overlapping rebuild can't destroy the same handles twice.
		const handles = [groupSummaryHandle, ...groupHandles.values()].filter(
			(h): h is LiveHandle => h !== null
		);
		groupSummaryHandle = null;
		groupHandles.clear();
		await Promise.all(handles.map((h) => h.destroy()));
	}

	function countGroups(): Promise<number> {
		const top = cleanAgg(grouping.filter((g) => g.column !== '')[0]);
		return adapter.executeGroupCount({
			grouping: [top],
			filters,
			filterLogic,
			globalSearch: globalSearch || undefined,
			aggregateFilters
		});
	}

	async function rebuildGroupedQuery(gen: number) {
		const stale = () => gen !== queryGen || isDestroyed;
		// Derive directly from `grouping` — the $: validGrouping reactive declaration
		// may not have re-run yet when called synchronously from applyConfig()
		const groupingSnapshot = grouping.filter((g) => g.column !== '');
		if (groupingSnapshot.length === 0) return;

		try {
			// Destroy previous group subscriptions
			await destroyAllGroupHandles();
			if (stale()) return;

			const usePagination = mode === 'paged';

			// Top-level: group by first column only
			const topGroupConfig = cleanAgg(groupingSnapshot[0]);

			// Filter sorting to only the top-level group column + virtual _count column
			const topColumnNames = [topGroupConfig.column, '_count'];
			const groupSorting = sorting.filter((s) => topColumnNames.includes(s.column));

			// Get total group count for pagination
			if (usePagination) {
				const total = await countGroups();
				if (stale()) return;
				totalGroups = total;
				totalRows = total;
				notifyIfTotalsChanged();
			}

			// Re-check after await — grouping may have been cleared
			if (grouping.filter((g) => g.column !== '').length === 0) return;

			// Create live subscription for top-level group summaries
			const topCol = groupingSnapshot[0].column;
			const summaryHandle = adapter.createLiveGroupSummary({
				grouping: [topGroupConfig],
				filters,
				filterLogic,
				globalSearch: globalSearch || undefined,
				sorting: groupSorting,
				page: usePagination ? page : undefined,
				pageSize: usePagination ? pageSize : undefined,
				aggregateFilters
			});
			groupSummaryHandle = summaryHandle;
			let firstSummary = true;

			summaryHandle.subscribe((state) => {
				if (groupSummaryHandle !== summaryHandle) return; // replaced
				if (state.loading) {
					reloading = true;
					return;
				}
				reloading = false;
				hasLoaded = true;
				if (state.error) {
					groupError = state.error.message;
					return;
				}
				groupError = null;
				if (!firstSummary) refreshTotals(gen);
				firstSummary = false;

				// Build GroupRow[] from live summary results
				const newGroupData: GroupRow[] = state.rows.map((row) => {
					const values: Record<string, unknown> = { [topCol]: row[topCol] };
					const newGroup: GroupRow = {
						values,
						summary: { ...row },
						count: Number(row._count ?? 0),
						depth: 0,
						subGroups: null,
						children: null
					};
					// Preserve children/subGroups for expanded groups (they have their own live handles)
					const key = groupKey(newGroup);
					const existing = groupData.find((g) => groupKey(g) === key);
					if (expandedGroups.has(key) && existing) {
						newGroup.subGroups = existing.subGroups;
						newGroup.children = existing.children;
					}
					return newGroup;
				});

				groupData = newGroupData;

				// Clean up groups that no longer exist, and everything nested under them.
				// Nested keys under surviving groups are kept, so expanded sub-groups
				// stay open across live updates (#51).
				const currentKeys = new Set(newGroupData.map((g) => groupKey(g)));
				dropGroupKeys(staleKeys(trackedGroupKeys(), null, currentKeys));
			});

			// Subscribe expanded groups (e.g. after a filter/sort change that rebuilds)
			// Wait for initial summary data to arrive first
			await new Promise<void>((resolve) => {
				let done = false;
				const unsub = summaryHandle.subscribe((state) => {
					if (!done && !state.loading) {
						done = true;
						queueMicrotask(() => unsub());
						resolve();
					}
				});
			});
			if (stale()) return;

			// Re-subscribe expanded groups
			for (const group of groupData) {
				const key = groupKey(group);
				if (expandedGroups.has(key)) {
					await fetchGroupChildren(group);
					if (stale()) return;
				}
			}
		} catch (err) {
			if (!stale()) groupError = err instanceof Error ? err.message : String(err);
		}
	}

	/**
	 * Fetch children for an expanded group.
	 * If there are deeper group levels, fetches sub-group summaries.
	 * If this is the deepest level, fetches detail rows.
	 */
	async function fetchGroupChildren(group: GroupRow) {
		// Derive directly from `grouping` — see rebuildGroupedQuery comment
		const groupingSnapshot = grouping.filter((g) => g.column !== '');

		const key = groupKey(group);

		// Destroy existing handle for this group if any
		const existingHandle = groupHandles.get(key);
		if (existingHandle) {
			await existingHandle.destroy();
			groupHandles.delete(key);
		}

		groupLoading = new Set([...groupLoading, key]);

		try {
			const nextDepth = group.depth + 1;
			const parentValues = Object.entries(group.values).map(([column, value]) => ({
				column,
				value
			}));

			if (nextDepth < groupingSnapshot.length) {
				// There are deeper group levels — live-subscribe sub-group summaries
				const subGroupConfig = cleanAgg(groupingSnapshot[nextDepth]);

				// Filter sorting to parent + current level columns + virtual _count
				const subColumnNames = [
					...groupingSnapshot.slice(0, nextDepth + 1).map((g) => g.column),
					'_count'
				];
				const groupSorting = sorting.filter((s) => subColumnNames.includes(s.column));

				const handle = adapter.createLiveGroupSummary({
					grouping: [subGroupConfig],
					// The user's filters keep their own AND/OR logic inside a nested group;
					// parent constraints are ANDed alongside it, so OR filters can't leak
					// rows from other groups (#46).
					filters: [
						...(filters.length > 0
							? [{ id: '_user_filters', logic: filterLogic, children: filters }]
							: []),
						// `in [value]` rather than `equals value`: an `equals ''` leaf is skipped
						// as an unfilled UI row, which dropped the constraint for '' groups.
						// NULL parents still use is_empty (also matches ''); precise in R5.
						...parentValues.map((pv) =>
							pv.value == null
								? {
										id: `_group_${pv.column}`,
										field: pv.column,
										operator: 'is_empty' as const,
										value: null
									}
								: {
										id: `_group_${pv.column}`,
										field: pv.column,
										operator: 'in' as const,
										value: [pv.value]
									}
						)
					],
					filterLogic: 'and',
					globalSearch: globalSearch || undefined,
					sorting: groupSorting
				});

				groupHandles.set(key, handle);

				const subCol = groupingSnapshot[nextDepth].column;
				handle.subscribe((state) => {
					if (groupHandles.get(key) !== handle) return; // replaced or collapsed
					if (state.loading) return;

					const subGroups: GroupRow[] = state.rows.map((row) => {
						const subValues: Record<string, unknown> = {
							...group.values,
							[subCol]: row[subCol]
						};
						const subGroup: GroupRow = {
							values: subValues,
							summary: { ...row },
							count: Number(row._count ?? 0),
							depth: nextDepth,
							subGroups: null,
							children: null
						};
						// Preserve children for expanded sub-groups
						const subKey = groupKey(subGroup);
						const existingInTree = findGroupInTree(groupData, subKey);
						if (expandedGroups.has(subKey) && existingInTree) {
							subGroup.subGroups = existingInTree.subGroups;
							subGroup.children = existingInTree.children;
						}
						return subGroup;
					});

					updateGroupInTree(key, { subGroups });

					// Sub-groups that vanished take their nested handles with them (#51)
					const subKeys = new Set(subGroups.map((g) => groupKey(g)));
					dropGroupKeys(staleKeys(trackedGroupKeys(), key, subKeys));

					// Expanded sub-groups without a live handle (e.g. after a rebuild
					// replaced every handle) are re-subscribed, level by level.
					for (const sg of subGroups) {
						const sgKey = groupKey(sg);
						if (expandedGroups.has(sgKey) && !groupHandles.has(sgKey)) {
							fetchGroupChildren(sg);
						}
					}

					// Clear loading for this group
					const next = new Set(groupLoading);
					next.delete(key);
					groupLoading = next;
				});
			} else {
				// Deepest level — live-subscribe detail rows
				const handle = adapter.createLiveGroupDetail({
					groupValues: parentValues,
					filters,
					filterLogic,
					sorting,
					globalSearch: globalSearch || undefined
				});

				groupHandles.set(key, handle);

				handle.subscribe((state) => {
					if (groupHandles.get(key) !== handle) return; // replaced or collapsed
					if (state.loading) return;

					updateGroupInTree(key, { children: state.rows });

					// Clear loading for this group
					const next = new Set(groupLoading);
					next.delete(key);
					groupLoading = next;
				});
			}
		} catch (err) {
			console.error('Failed to fetch group children:', err);
			const next = new Set(groupLoading);
			next.delete(key);
			groupLoading = next;
		}
	}

	/** Update a group node in the tree by key */
	function updateGroupInTree(targetKey: string, updates: Partial<GroupRow>) {
		groupData = groupData.map((g) => updateGroupNode(g, targetKey, updates));
	}

	/** Find a group node in the tree by key */
	function findGroupInTree(groups: GroupRow[], targetKey: string): GroupRow | null {
		for (const g of groups) {
			if (groupKey(g) === targetKey) return g;
			if (g.subGroups) {
				const found = findGroupInTree(g.subGroups, targetKey);
				if (found) return found;
			}
		}
		return null;
	}

	function updateGroupNode(
		node: GroupRow,
		targetKey: string,
		updates: Partial<GroupRow>
	): GroupRow {
		if (groupKey(node) === targetKey) {
			return { ...node, ...updates };
		}
		if (node.subGroups) {
			return {
				...node,
				subGroups: node.subGroups.map((sg) => updateGroupNode(sg, targetKey, updates))
			};
		}
		return node;
	}

	async function countRows(): Promise<number> {
		try {
			return await adapter.executeCount({
				filters,
				filterLogic,
				globalSearch: globalSearch || undefined
			});
		} catch {
			return 0;
		}
	}

	// ─── Public Methods (for sub-components in future sessions) ───────────────

	export function setFilters(newFilters: FilterNode[], logic?: FilterLogic) {
		filters = newFilters;
		if (logic) filterLogic = logic;
		page = 0; // Reset to first page
		rebuildQuery();
		notifyStateChange();
	}

	export function setSorting(newSorting: SortConfig[]) {
		sorting = newSorting;
		rebuildQuery();
		notifyStateChange();
	}

	export function setGrouping(newGrouping: GroupConfig[]) {
		const prevValid = grouping.filter((g) => g.column !== '');
		grouping = newGrouping;
		const nowValid = newGrouping.filter((g) => g.column !== '');

		// Only reset expand state and page if the valid group columns actually changed
		const changed =
			prevValid.length !== nowValid.length ||
			prevValid.some((g, i) => g.column !== nowValid[i]?.column);
		if (changed) {
			expandedGroups = new Set();
			groupData = [];
			page = 0;
		}

		rebuildQuery();
		notifyStateChange();
	}

	export function setPage(newPage: number) {
		if (mode === 'scroll') return; // one scrolling result: no pages
		page = Math.max(0, Math.min(newPage, totalPages - 1));
		rebuildQuery();
		notifyStateChange();
	}

	export function setPageSize(newPageSize: number) {
		pageSize = newPageSize;
		page = 0;
		if (mode === 'scroll') {
			// Kept for paged mode; blocks have their own size
			notifyStateChange();
			return;
		}
		rebuildQuery();
		notifyStateChange();
	}

	export function setGlobalSearch(search: string) {
		globalSearch = search;
		page = 0;
		rebuildQuery();
		notifyStateChange();
	}

	export function setAggregateFilters(newFilters: AggregateFilter[]) {
		aggregateFilters = newFilters;
		page = 0;
		rebuildQuery();
		notifyStateChange();
	}

	/**
	 * Apply multiple state changes atomically with a single rebuildQuery().
	 * Prevents race conditions when switching views that change filters,
	 * sorting, and grouping simultaneously.
	 */
	export function applyConfig(options: ApplyConfigOptions) {
		if (options.filters !== undefined) filters = options.filters;
		if (options.filterLogic !== undefined) filterLogic = options.filterLogic;
		if (options.sorting !== undefined) sorting = options.sorting;
		if (options.grouping !== undefined) {
			const prevValid = grouping.filter((g) => g.column !== '');
			grouping = options.grouping;
			const nowValid = options.grouping.filter((g) => g.column !== '');
			const changed =
				prevValid.length !== nowValid.length ||
				prevValid.some((g, i) => g.column !== nowValid[i]?.column);
			if (changed) {
				expandedGroups = new Set();
				groupData = [];
			}
		}
		// `globalFilter` was the name before 0.14; states saved by older versions still apply
		const search = options.globalSearch ?? (options as { globalFilter?: string }).globalFilter;
		if (search !== undefined) globalSearch = search;
		if (options.aggregateFilters !== undefined) aggregateFilters = options.aggregateFilters;
		if (options.pageSize !== undefined) pageSize = options.pageSize;
		page = mode === 'scroll' ? 0 : (options.page ?? 0);
		if (options.columnVisibility !== undefined) columnVisibility = options.columnVisibility;
		if (options.columnOrder !== undefined) columnOrder = options.columnOrder;
		if (options.columnSizing !== undefined) columnSizing = options.columnSizing;
		if (
			options.columnVisibility !== undefined ||
			options.columnOrder !== undefined ||
			options.columnSizing !== undefined
		) {
			persistColumnState();
		}
		rebuildQuery();
		notifyStateChange();
	}

	/** Report state again when a count settles with a different total than last reported (#49). */
	function notifyIfTotalsChanged() {
		if (totalRows !== lastNotifiedTotal) notifyStateChange();
	}

	function notifyStateChange() {
		lastNotifiedTotal = totalRows;
		if (onStateChange) {
			onStateChange({
				columnVisibility: Object.fromEntries(columns.map((c) => [c.name, isColumnVisible(c.name)])),
				columnOrder: columnOrder.length > 0 ? columnOrder : orderedColumns.map((c) => c.name),
				columnSizing,
				filters,
				filterLogic,
				sorting,
				grouping,
				aggregateFilters,
				globalSearch,
				pagination: { page, pageSize, totalRows, totalPages }
			});
		}
	}

	// ─── Grouped View handlers ────────────────────────────────────────────────

	async function toggleGroupExpand(group: GroupRow) {
		const key = groupKey(group);
		const next = new Set(expandedGroups);
		if (next.has(key)) {
			// Collapse this group and everything inside it: nested handles and
			// expanded sub-group keys would otherwise leak (#51).
			dropGroupKeys([...trackedGroupKeys()].filter((k) => isWithin(k, key)));
			// Clear sub-groups and children
			updateGroupInTree(key, { subGroups: null, children: null });
		} else {
			next.add(key);
			expandedGroups = next;
			await fetchGroupChildren(group);
		}
	}

	function getGroupLabel(group: GroupRow): string {
		// Show only the value at this group's depth level
		const groupConfig = validGrouping[group.depth];
		if (!groupConfig) return '';
		const val = group.values[groupConfig.column];
		return val === null || val === undefined ? '(Empty)' : displayValue(val);
	}

	function getGroupAggregations(group: GroupRow): { label: string; value: string }[] {
		const aggs: { label: string; value: string }[] = [];
		const groupConfig = validGrouping[group.depth];
		if (groupConfig?.aggregations) {
			for (const agg of groupConfig.aggregations) {
				if (agg.column === '') continue;
				const alias = agg.alias ?? `${agg.function}_${agg.column}`;
				const rawVal = group.summary[alias];
				if (rawVal !== null && rawVal !== undefined) {
					const label = `${agg.function.charAt(0).toUpperCase() + agg.function.slice(1)} ${agg.column}`;
					const value = typeof rawVal === 'number' ? rawVal.toLocaleString() : String(rawVal);
					aggs.push({ label, value });
				}
			}
		}
		return aggs;
	}

	// ─── FilterBar handlers ───────────────────────────────────────────────────

	/**
	 * Filter edits from the FilterBar. State updates immediately (so the inputs
	 * stay in sync), but the query is debounced: typing "car" runs one query,
	 * not three (#44). Programmatic setFilters() still rebuilds immediately.
	 */
	function handleFiltersChange(newFilters: FilterNode[]) {
		filters = newFilters;
		page = 0;
		clearTimeout(filterDebounceTimer);
		filterDebounceTimer = setTimeout(() => {
			rebuildQuery();
			notifyStateChange();
		}, FILTER_DEBOUNCE_MS);
	}

	function handleLogicChange(newLogic: FilterLogic) {
		filterLogic = newLogic;
		page = 0;
		rebuildQuery();
		notifyStateChange();
	}

	// ─── SortBar handlers ─────────────────────────────────────────────────────

	function handleSortingChange(newSorting: SortConfig[]) {
		setSorting(newSorting);
	}

	// ─── GroupBar handlers ────────────────────────────────────────────────────

	function handleGroupingChange(newGrouping: GroupConfig[]) {
		setGrouping(newGrouping);
	}

	// ─── Global Search handler ────────────────────────────────────────────────

	function handleGlobalSearchInput(event: Event) {
		const value = (event.target as HTMLInputElement).value;
		globalSearch = value;
		clearTimeout(searchDebounceTimer);
		searchDebounceTimer = setTimeout(() => {
			page = 0;
			rebuildQuery();
			notifyStateChange();
		}, 300);
	}

	function clearGlobalSearch() {
		globalSearch = '';
		clearTimeout(searchDebounceTimer);
		page = 0;
		rebuildQuery();
		notifyStateChange();
	}

	// ─── CellContextMenu handlers ─────────────────────────────────────────────

	function handleCellContextMenu(
		event: MouseEvent,
		row: Record<string, unknown>,
		col: ColumnMetadata
	) {
		event.preventDefault();
		openCellMenu(event.clientX, event.clientY, row, col);
	}

	function openCellMenu(x: number, y: number, row: Record<string, unknown>, col: ColumnMetadata) {
		contextMenu = {
			x,
			y,
			value: row[col.name],
			columnName: col.name,
			columnLabel: getColumnLabel(col),
			isNumeric: col.dataType === 'number'
		};
	}

	/** NULL or empty cells: `equals null` is dropped by the builder, so use is_empty (#50). */
	const isBlank = (value: unknown) => value === null || value === undefined || value === '';

	function handleContextFilterEquals(columnName: string, value: unknown) {
		const id = `ctx-${Date.now()}`;
		if (isBlank(value)) {
			setFilters(
				[...filters, { id, field: columnName, operator: 'is_empty', value: null }],
				filterLogic
			);
			filterExpanded = true;
			return;
		}
		const col = columns.find((c) => c.name === columnName);
		const isJson = col?.dataType === 'json';
		// JSONB columns need jsonb_has_key; for objects, stringify; for primitives, convert to string
		const operator = isJson ? ('jsonb_has_key' as const) : ('equals' as const);
		const filterValue =
			isJson && typeof value === 'object' && value !== null ? JSON.stringify(value) : value;
		const newFilter: FilterCondition = { id, field: columnName, operator, value: filterValue };
		setFilters([...filters, newFilter], filterLogic);
		filterExpanded = true;
	}

	function handleContextFilterNotEquals(columnName: string, value: unknown) {
		const id = `ctx-${Date.now()}`;
		if (isBlank(value)) {
			setFilters(
				[...filters, { id, field: columnName, operator: 'is_not_empty', value: null }],
				filterLogic
			);
			filterExpanded = true;
			return;
		}
		const col = columns.find((c) => c.name === columnName);
		const isJson = col?.dataType === 'json';
		const operator = isJson ? ('jsonb_not_has_key' as const) : ('not_equals' as const);
		const filterValue =
			isJson && typeof value === 'object' && value !== null ? JSON.stringify(value) : value;
		const newFilter: FilterCondition = { id, field: columnName, operator, value: filterValue };
		setFilters([...filters, newFilter], filterLogic);
		filterExpanded = true;
	}

	function handleContextFilterGreaterThan(columnName: string, value: unknown) {
		const id = `ctx-${Date.now()}`;
		const newFilter: FilterCondition = { id, field: columnName, operator: 'greater_than', value };
		setFilters([...filters, newFilter], filterLogic);
		filterExpanded = true;
	}

	function handleContextFilterLessThan(columnName: string, value: unknown) {
		const id = `ctx-${Date.now()}`;
		const newFilter: FilterCondition = { id, field: columnName, operator: 'less_than', value };
		setFilters([...filters, newFilter], filterLogic);
		filterExpanded = true;
	}

	// ─── ColumnMenu handlers ──────────────────────────────────────────────────

	function handleColumnMenuSort(columnName: string, direction: 'asc' | 'desc') {
		// Replace or add sort for this column
		const existing = sorting.findIndex((s) => s.column === columnName);
		const newSorting = [...sorting];
		if (existing >= 0) {
			newSorting[existing] = { column: columnName, direction };
		} else {
			newSorting.push({ column: columnName, direction });
		}
		setSorting(newSorting);
	}

	function handleColumnMenuFilter(columnName: string) {
		// Open filter bar with a new empty filter for this column
		const id = `colmenu-${Date.now()}`;
		const newFilter: FilterCondition = { id, field: columnName, operator: 'contains', value: '' };
		setFilters([...filters, newFilter], filterLogic);
		filterExpanded = true;
	}

	function handleColumnMenuGroup(columnName: string) {
		// Add grouping for this column if not already grouped, up to the GroupBar's limit (#50)
		const active = grouping.filter((g) => g.column !== '');
		if (active.length >= MAX_GROUP_LEVELS) return;
		if (!grouping.some((g) => g.column === columnName)) {
			setGrouping([...grouping, { column: columnName }]);
			groupExpanded = true;
		}
	}

	function handleColumnMenuHide(columnName: string) {
		toggleColumnVisibility(columnName);
	}

	// ─── View Controls handlers ───────────────────────────────────────────────

	function toggleColumnVisibility(columnName: string) {
		const current = isColumnVisible(columnName);
		columnVisibility = { ...columnVisibility, [columnName]: !current };
		persistColumnState();
		notifyStateChange();
	}

	function setColumnVisibility(columnName: string, visible: boolean) {
		columnVisibility = { ...columnVisibility, [columnName]: visible };
		persistColumnState();
		notifyStateChange();
	}

	function toggleAllColumns(show: boolean) {
		const newVisibility: Record<string, boolean> = {};
		for (const col of columns) {
			newVisibility[col.name] = show;
		}
		columnVisibility = newVisibility;
		persistColumnState();
		notifyStateChange();
	}

	function handleColumnOrderChange(newOrder: string[]) {
		columnOrder = newOrder;
		persistColumnState();
		notifyStateChange();
	}

	/** Column config by name: one lookup per cell instead of a scan (#60). */
	let columnConfigs = $derived(new Map((config?.columns ?? []).map((c) => [c.name, c])));

	function getColumnLabel(col: ColumnMetadata): string {
		if (col.name in customLabels) return customLabels[col.name];
		return columnConfigs.get(col.name)?.label ?? col.name;
	}

	// ─── Column Label Editing ─────────────────────────────────────────────────

	let labelInput: HTMLInputElement | undefined = $state();

	function startEditingLabel(columnName: string) {
		const col = columns.find((c) => c.name === columnName);
		if (!col) return;
		editingColumnLabel = columnName;
		editingLabelValue = getColumnLabel(col);
		// Focus after the menu that started it has returned focus (#59)
		tick().then(() => {
			labelInput?.focus();
			labelInput?.select();
		});
	}

	// ─── Keyboard alternatives (#59) ──────────────────────────────────────────

	/** Swap a column with its visible neighbour (the menu's Move left/right). */
	function moveColumn(columnName: string, delta: -1 | 1) {
		const visible = (isGrouped ? nonGroupedColumns : orderedColumns).map((c) => c.name);
		const target = visible[visible.indexOf(columnName) + delta];
		if (!target) return;
		initColumnOrder();
		const order = [...columnOrder];
		const a = order.indexOf(columnName);
		const b = order.indexOf(target);
		if (a < 0 || b < 0) return;
		[order[a], order[b]] = [order[b], order[a]];
		columnOrder = order;
		persistColumnState();
		notifyStateChange();
	}

	function canMove(columnName: string, delta: -1 | 1): boolean {
		if (!features.columnReordering) return false;
		const visible = (isGrouped ? nonGroupedColumns : orderedColumns).map((c) => c.name);
		const i = visible.indexOf(columnName);
		return i >= 0 && i + delta >= 0 && i + delta < visible.length;
	}

	/** Resize handle as a WAI-ARIA window splitter: arrows ±10px, Shift ±50px. */
	function handleResizeKeydown(event: KeyboardEvent, columnName: string) {
		const step = event.shiftKey ? 50 : 10;
		const current = getColumnWidth(columnName);
		let next: number | null = null;
		if (event.key === 'ArrowLeft') next = current - step;
		else if (event.key === 'ArrowRight') next = current + step;
		else if (event.key === 'Home') next = COL_MIN_WIDTH;
		else if (event.key === 'End') next = COL_MAX_WIDTH;
		if (next === null) return;
		event.preventDefault();
		columnSizing = {
			...columnSizing,
			[columnName]: Math.max(COL_MIN_WIDTH, Math.min(COL_MAX_WIDTH, next))
		};
		persistColumnState();
		notifyStateChange();
	}

	/**
	 * Data cells use a roving tabindex: one cell is in the tab order, arrow
	 * keys move between cells, and Shift+F10 or the Menu key opens the cell
	 * menu (the keyboard path to right-click).
	 */
	let activeCell: string | null = $state(null);
	const cellId = (rowKey: string, column: string) => `${rowKey}\u0000${column}`;

	function handleCellKeydown(
		event: KeyboardEvent,
		row: Record<string, unknown>,
		col: ColumnMetadata
	) {
		const td = event.currentTarget as HTMLTableCellElement;
		// Keys inside cell content (a checkbox, a link) belong to that content
		if (event.target !== td) return;
		if (event.key === 'Enter' && (onRowClick || features.rowDetail)) {
			event.preventDefault();
			activateRow(row);
			return;
		}
		if (panelMode && detailRowId !== null) {
			if (event.key === 'Escape') {
				event.preventDefault();
				closeDetail();
				return;
			}
			if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
				event.preventDefault();
				stepDetail(event.key === 'ArrowUp' ? -1 : 1);
				return;
			}
		}
		if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
			event.preventDefault();
			event.stopPropagation();
			const r = td.getBoundingClientRect();
			openCellMenu(r.left + 8, r.bottom, row, col);
			return;
		}
		const tr = td.parentElement as HTMLTableRowElement;
		if (mode === 'scroll') {
			// By absolute index: the next row may not be rendered or loaded yet
			const index = Number(tr.dataset.index);
			const pageRows = Math.max(1, Math.floor((viewportPx - headPx) / rowPx) - 1);
			const jump = event.ctrlKey || event.metaKey;
			let to: number | null = null;
			if (event.key === 'ArrowDown') to = index + 1;
			else if (event.key === 'ArrowUp') to = index - 1;
			else if (event.key === 'PageDown') to = index + pageRows;
			else if (event.key === 'PageUp') to = index - pageRows;
			else if (jump && event.key === 'Home') to = 0;
			else if (jump && event.key === 'End') to = scrollRows - 1;
			if (to !== null) {
				event.preventDefault();
				event.stopPropagation();
				void focusRow(to, td.cellIndex);
				return;
			}
		}
		const dataRow = (el: Element | null, dir: 'next' | 'prev'): HTMLTableRowElement | null => {
			let cur = el;
			do {
				cur = dir === 'next' ? cur!.nextElementSibling : cur!.previousElementSibling;
			} while (cur && !cur.querySelector('[data-cell]'));
			return cur as HTMLTableRowElement | null;
		};
		let target: Element | null | undefined = null;
		switch (event.key) {
			case 'ArrowRight':
				target = td.nextElementSibling;
				break;
			case 'ArrowLeft':
				target = td.previousElementSibling;
				break;
			case 'ArrowDown':
				target = dataRow(tr, 'next')?.children[td.cellIndex];
				break;
			case 'ArrowUp':
				target = dataRow(tr, 'prev')?.children[td.cellIndex];
				break;
			case 'Home':
				target = tr.firstElementChild;
				break;
			case 'End':
				target = tr.lastElementChild;
				break;
			default:
				return;
		}
		event.preventDefault();
		event.stopPropagation();
		if (target instanceof HTMLElement && target.dataset.cell !== undefined) {
			activeCell = target.dataset.cell;
			target.focus();
		}
	}

	/** First data cell: in the tab order until another cell is focused. */
	let firstCellId = $derived.by(() => {
		if (mode === 'scroll') {
			const first = scrollItems.find((i) => i.kind === 'row' && i.row);
			const col = orderedColumns[0];
			return first && col ? cellId(first.key, col.name) : null;
		}
		if (isGrouped) {
			const first = flatGroupItems.find((i) => i.type === 'child');
			const col = nonGroupedColumns[0];
			return first && col ? cellId(first.key, col.name) : null;
		}
		const col = orderedColumns[0];
		return flatRowKeys.length && col ? cellId(flatRowKeys[0], col.name) : null;
	});

	/** The roving cell, or the first cell if it scrolled away or was removed. */
	let tabCell = $derived.by(() => {
		if (activeCell === null) return firstCellId;
		const [rowKey] = activeCell.split('\u0000');
		const present =
			mode === 'scroll'
				? scrollItems.some((i) => i.kind === 'row' && i.row && i.key === rowKey)
				: isGrouped
					? flatGroupItems.some((i) => i.key === rowKey)
					: flatRowKeys.includes(rowKey);
		return present ? activeCell : firstCellId;
	});

	function commitLabelEdit() {
		if (!editingColumnLabel) return;
		const columnName = editingColumnLabel;
		const newLabel = editingLabelValue.trim();

		// Resolve the default label (config or column name)
		const defaultLabel = columnConfigs.get(columnName)?.label ?? columnName;

		if (newLabel && newLabel !== defaultLabel) {
			// Save custom label
			customLabels = { ...customLabels, [columnName]: newLabel };
		} else {
			// Reverted to default — remove custom label
			const { [columnName]: _, ...rest } = customLabels;
			customLabels = rest;
		}

		editingColumnLabel = null;
		editingLabelValue = '';
		persistColumnState();
		notifyStateChange();
	}

	function cancelLabelEdit() {
		editingColumnLabel = null;
		editingLabelValue = '';
	}

	function handleLabelKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			commitLabelEdit();
		} else if (event.key === 'Escape') {
			cancelLabelEdit();
		}
	}

	// ─── Column State Persistence (#52) ───────────────────────────────────────
	//
	// Every column mutation (visibility, order, width, label, applyConfig) saves
	// the whole layout, debounced so a drag-resize or a burst of toggles is one
	// write. A pending save is flushed on destroy and before an adapter swap,
	// and always goes to the adapter and grid id it was scheduled for.

	const PERSIST_DELAY = 300;
	let persistTimer: ReturnType<typeof setTimeout> | undefined;
	let pendingPersist: (() => Promise<void>) | null = null;

	function persistColumnState() {
		if (!config?.id || !initialized) return;
		const gridId = config.id;
		const target = adapter;
		pendingPersist = async () => {
			try {
				await target.saveColumnState(gridId, snapshotColumnState());
			} catch (err) {
				console.error('GridLite: failed to save column state:', err);
			}
		};
		clearTimeout(persistTimer);
		persistTimer = setTimeout(flushColumnState, PERSIST_DELAY);
	}

	/** Run a pending save now. */
	function flushColumnState() {
		clearTimeout(persistTimer);
		const run = pendingPersist;
		pendingPersist = null;
		run?.();
	}

	function snapshotColumnState() {
		return columns.map((col, i) => ({
			name: col.name,
			visible: isColumnVisible(col.name),
			width: columnSizing[col.name] ?? null,
			position: columnOrder.indexOf(col.name) >= 0 ? columnOrder.indexOf(col.name) : i,
			label: customLabels[col.name] ?? null
		}));
	}

	function isColumnVisible(columnName: string): boolean {
		if (columnName in columnVisibility) {
			return columnVisibility[columnName];
		}
		if (config?.defaultVisibleColumns) {
			return config.defaultVisibleColumns.includes(columnName);
		}
		return true;
	}

	function closeViewMenus(event: MouseEvent) {
		const target = event.target as HTMLElement;
		if (!target.closest('.gridlite-view-control')) {
			showRowHeightMenu = false;
			showColumnSpacingMenu = false;
			showColumnPicker = false;
		}
	}

	// ─── Column Resize handlers ───────────────────────────────────────────────

	function getColumnWidth(columnName: string): number {
		if (columnName in columnSizing) return columnSizing[columnName];
		return columnConfigs.get(columnName)?.width ?? COL_DEFAULT_WIDTH;
	}

	function handleResizeStart(event: MouseEvent | TouchEvent, columnName: string) {
		event.preventDefault();
		event.stopPropagation();
		resizingColumn = columnName;
		resizeStartX = 'touches' in event ? event.touches[0].clientX : event.clientX;
		resizeStartWidth = getColumnWidth(columnName);
		window.addEventListener('mousemove', handleResizeMove);
		window.addEventListener('mouseup', handleResizeEnd);
		window.addEventListener('touchmove', handleResizeMove);
		window.addEventListener('touchend', handleResizeEnd);
	}

	function handleResizeMove(event: MouseEvent | TouchEvent) {
		if (!resizingColumn) return;
		const clientX = 'touches' in event ? event.touches[0].clientX : event.clientX;
		const delta = clientX - resizeStartX;
		const newWidth = Math.max(COL_MIN_WIDTH, Math.min(COL_MAX_WIDTH, resizeStartWidth + delta));
		columnSizing = { ...columnSizing, [resizingColumn]: newWidth };
	}

	function handleResizeEnd() {
		if (resizingColumn) persistColumnState();
		resizingColumn = null;
		window.removeEventListener('mousemove', handleResizeMove);
		window.removeEventListener('mouseup', handleResizeEnd);
		window.removeEventListener('touchmove', handleResizeMove);
		window.removeEventListener('touchend', handleResizeEnd);
		notifyStateChange();
	}

	// ─── Column Reorder handlers ──────────────────────────────────────────────

	/** Seed columnOrder from the order on screen (honouring defaultColumnOrder), hidden columns last. */
	function initColumnOrder() {
		if (columnOrder.length === 0 && columns.length > 0) {
			const shown = orderedColumns.map((c) => c.name);
			columnOrder = [...shown, ...columns.map((c) => c.name).filter((n) => !shown.includes(n))];
		}
	}

	function handleDragStart(event: DragEvent, columnName: string) {
		if (features.columnReordering === false) return;
		draggedColumnId = columnName;
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', columnName);
		}
	}

	function handleDragOver(event: DragEvent, columnName: string) {
		if (features.columnReordering === false || !draggedColumnId) return;
		event.preventDefault();
		if (event.dataTransfer) {
			event.dataTransfer.dropEffect = 'move';
		}
		dragOverColumnId = columnName;
	}

	function handleDrop(event: DragEvent, targetColumnId: string) {
		if (features.columnReordering === false) return;
		event.preventDefault();
		if (!draggedColumnId || draggedColumnId === targetColumnId) {
			draggedColumnId = null;
			dragOverColumnId = null;
			return;
		}

		// Ensure columnOrder is initialized
		initColumnOrder();

		const oldIndex = columnOrder.indexOf(draggedColumnId);
		const newIndex = columnOrder.indexOf(targetColumnId);

		if (oldIndex !== -1 && newIndex !== -1) {
			const newColumnOrder = [...columnOrder];
			const [moved] = newColumnOrder.splice(oldIndex, 1);
			newColumnOrder.splice(newIndex, 0, moved);
			columnOrder = newColumnOrder;
			persistColumnState();
			notifyStateChange();
		}

		draggedColumnId = null;
		dragOverColumnId = null;
	}

	function handleDragEnd() {
		draggedColumnId = null;
		dragOverColumnId = null;
	}

	// ─── RowDetail handlers ───────────────────────────────────────────────────

	// Row detail is tracked by id (config.rowKey), not by position, so a
	// reload, sort or filter never swaps in a different row (#65).
	let panelMode = $derived(!!features.rowDetail && features.rowDetailMode === 'panel');

	function idOf(row: Record<string, unknown>): string {
		const key = config?.rowKey;
		return key ? String(row[key]) : `#${detailRows.indexOf(row)}`;
	}

	/**
	 * Every user change of the open row goes through here: the guard, then the
	 * event. `allowed` runs once the change is made (or wasn't needed), never
	 * when the guard refuses.
	 */
	async function requestDetail(nextId: string | null, allowed?: () => void) {
		const current = detailRowId;
		if (nextId === current) {
			allowed?.();
			return;
		}
		if (canChangeDetail && !(await canChangeDetail(nextId))) return;
		if (detailRowId !== current) return; // changed while the guard waited
		const focusWasInPanel = !!detailPanelEl?.contains(document.activeElement);
		// Where focus goes back to on close: the open row's first cell
		const returnTo =
			nextId === null
				? containerEl?.querySelector<HTMLElement>('tr.gridlite-row-open td[data-cell]')
				: null;
		const reason = nextId === null ? 'close' : current === null ? 'open' : 'navigate';
		const index = nextId === null ? -1 : detailIds.indexOf(nextId);
		const row =
			nextId === null
				? null
				: mode === 'scroll'
					? scrollRowById(nextId)
					: index >= 0
						? detailRows[index]
						: null;
		if (nextId === null) pendingStep = null;
		reportedId = nextId; // reported here, so the binding watch doesn't report 'set'
		detailRowId = nextId;
		detailSnapshot = row;
		onDetailChange?.({ id: nextId, row, reason });
		allowed?.();
		if (!panelMode) return; // the modal handles its own focus
		if (reason === 'open') {
			await tick();
			detailPanelEl?.focus();
		} else if (reason === 'close') {
			const active = document.activeElement;
			if (focusWasInPanel || !active || active === document.body) {
				await tick();
				const target = returnTo?.isConnected
					? returnTo
					: containerEl?.querySelector<HTMLElement>('td[data-cell][tabindex="0"]');
				target?.focus();
			}
		}
	}

	function closeDetail() {
		void requestDetail(null);
	}

	function stepDetail(delta: -1 | 1) {
		if (mode === 'scroll') {
			// By absolute index: the neighbour may be in a block that isn't loaded yet
			if (scrollDetailIndex < 0) return;
			const target = scrollDetailIndex + delta;
			if (target < 0 || target >= scrollRows) return;
			revealRow(target);
			const row = loader?.row(target);
			if (row) void requestDetail(idOf(row));
			else pendingStep = target;
			return;
		}
		if (detailIndex < 0) return;
		const target = detailIds[detailIndex + delta];
		if (target !== undefined) void requestDetail(target);
	}

	/**
	 * A row was clicked or Enter was pressed on one of its cells. With row
	 * detail, `onRowClick` waits for `canChangeDetail` and is skipped on a refusal.
	 */
	function activateRow(row: Record<string, unknown>) {
		if (features.rowDetail) void requestDetail(idOf(row), () => onRowClick?.(row));
		else onRowClick?.(row);
	}

	// Flatten the group tree into a renderable list of items
	interface FlatGroupItem {
		type: 'group';
		group: GroupRow;
		key: string;
	}
	interface FlatChildItem {
		type: 'child';
		row: Record<string, unknown>;
		depth: number;
		key: string;
	}

	/**
	 * Keys for a list of rows: the `config.rowKey` value when set, else the
	 * position. Repeats get a suffix, because Svelte throws on duplicate keys.
	 */
	function rowKeys(rows: Record<string, unknown>[], prefix = ''): string[] {
		const field = config?.rowKey;
		const seen = new Map<string, number>();
		return rows.map((row, i) => {
			const base = prefix + (field ? String(row[field]) : `#${i}`);
			const n = seen.get(base) ?? 0;
			seen.set(base, n + 1);
			return n === 0 ? base : `${base}~${n}`;
		});
	}
	type FlatItem = FlatGroupItem | FlatChildItem;

	function flattenGroupTree(groups: GroupRow[]): FlatItem[] {
		const items: FlatItem[] = [];
		for (const group of groups) {
			const key = groupKey(group);
			items.push({ type: 'group', group, key: `g:${key}` });
			if (expandedGroups.has(key)) {
				if (group.subGroups) {
					items.push(...flattenGroupTree(group.subGroups));
				}
				if (group.children) {
					const keys = rowKeys(group.children, `r:${key}/`);
					group.children.forEach((row, i) => {
						items.push({ type: 'child', row, depth: group.depth + 1, key: keys[i] });
					});
				}
			}
		}
		return items;
	}

	let flatGroupItems = $derived(isGrouped ? flattenGroupTree(groupData) : []);

	// ─── Infinite scroll (#64) ────────────────────────────────────────────────
	//
	// One scrollbar for every matching row. The result is cut into blocks of
	// BLOCK_SIZE rows, each an ordinary paged live query (utils/blocks.ts); the
	// body renders the rows around the viewport, pinned rows (focused, open) and
	// spacers sized from the measured row height (utils/window.ts).

	const SETTLE_MS = 100;
	let loader: BlockLoader | null = null;
	/** Bumped whenever the loader's rows change; the scroll deriveds read it. */
	let blocksVersion = $state(0);
	let scrollEl: HTMLDivElement | undefined = $state();
	let scrollTop = $state(0);
	let viewportPx = $state(0);
	let headPx = $state(0);
	let rowPx = $state(FALLBACK_ROW_PX);
	/** Focus is in the table (cleared when focus moves elsewhere on the page). */
	let gridFocused = $state(false);
	let pendingFocus: { index: number; col: number } | null = null;
	/** prev/next waiting for the target row's block. */
	let pendingStep: number | null = $state(null);
	let scrollFrame = 0;

	let fixedLayout = $derived(!!features.columnResizing || mode === 'scroll');
	/** Rows behind the scrollbar: all of them, up to the browser's height limit. */
	let scrollRows = $derived(mode === 'scroll' ? reachableRows(totalRows, rowPx) : 0);
	let scrollWindow = $derived(
		windowRange(visibleRange(scrollTop, viewportPx - headPx, rowPx, scrollRows), scrollRows)
	);
	let scrollError = $derived.by(() => {
		void blocksVersion;
		return mode === 'scroll' ? (loader?.error ?? null) : null;
	});

	function scrollRowById(id: string): Record<string, unknown> | null {
		const key = config?.rowKey;
		if (!loader || !key) return null;
		const i = loader.indexOf(key, id);
		return i >= 0 ? (loader.row(i) ?? null) : null;
	}

	/** Rows kept rendered and live outside the window: the focused and the open one. */
	let pinnedIndexes = $derived.by(() => {
		void blocksVersion;
		const key = config?.rowKey;
		if (mode !== 'scroll' || !loader || !key) return [] as number[];
		const focusId = gridFocused && activeCell ? activeCell.split('\u0000')[0] : null;
		const out: number[] = [];
		for (const id of [focusId, detailRowId]) {
			if (id === null) continue;
			const i = loader.indexOf(key, id);
			if (i >= 0) out.push(i);
		}
		return out;
	});

	type ScrollItem =
		| { kind: 'spacer'; key: string; height: number }
		| { kind: 'row'; key: string; index: number; row: Record<string, unknown> | null };

	let scrollItems = $derived.by((): ScrollItem[] => {
		void blocksVersion;
		const key = config?.rowKey;
		if (mode !== 'scroll' || !loader || !key) return [];
		const ranges: [number, number][] = [
			scrollWindow,
			...pinnedIndexes.map((i) => [i, i + 1] as [number, number])
		];
		const items: ScrollItem[] = [];
		const seen = new Map<string, number>();
		let spacers = 0;
		for (const seg of layout(ranges, scrollRows, rowPx)) {
			if (seg.kind === 'spacer') {
				items.push({ kind: 'spacer', key: `~s${spacers++}`, height: seg.height });
				continue;
			}
			for (let i = seg.start; i < seg.end; i++) {
				const row = loader.row(i) ?? null;
				// Rows briefly repeat across blocks during a write; keys must not
				const base = row ? String(row[key]) : `~p${i}`;
				const n = seen.get(base) ?? 0;
				seen.set(base, n + 1);
				items.push({ kind: 'row', key: n === 0 ? base : `${base}~${n}`, index: i, row });
			}
		}
		return items;
	});

	/** The open row's absolute index among loaded rows (scroll mode). */
	let scrollDetailIndex = $derived.by(() => {
		void blocksVersion;
		const key = config?.rowKey;
		if (mode !== 'scroll' || detailRowId === null || !loader || !key) return -1;
		return loader.indexOf(key, detailRowId);
	});

	/** Start a new result: count first, then blocks; the old rows stay until they arrive. */
	function startScroll(gen: number, total: number) {
		const key = config!.rowKey!;
		// The rowKey breaks ties, so blocks tile the result without repeats or gaps
		const tiebroken = sorting.some((s) => s.column === key)
			? sorting
			: [...sorting, { column: key, direction: 'asc' as const }];
		loader ??= new BlockLoader(adapter, {
			blockSize: BLOCK_SIZE,
			settleMs: SETTLE_MS,
			onChange: () => blocksVersion++,
			onData: () => void refreshTotals(queryGen)
		});
		const rows = reachableRows(total, rowPx);
		const first = windowRange(visibleRange(0, (viewportPx || 600) - headPx, rowPx, rows), rows);
		pendingStep = null;
		pendingFocus = null;
		loader.reset(
			{
				filters,
				filterLogic,
				sorting: tiebroken,
				globalSearch: globalSearch || undefined
			},
			// Block 0 even when empty, so a query error still surfaces
			rows > 0 ? blocksFor(first[0], first[1]) : [0],
			() => {
				if (gen !== queryGen || isDestroyed) return;
				totalRows = total;
				scrollTop = 0;
				if (scrollEl) scrollEl.scrollTop = 0;
				storeState = { rows: [], fields: storeState.fields, loading: false, error: null };
				hasLoaded = true;
				reloading = false;
				notifyIfTotalsChanged();
			}
		);
		watchDetail();
	}

	function stopScroll() {
		if (loader) {
			loader.destroy();
			loader = null;
			blocksVersion++;
		}
		pendingStep = null;
		pendingFocus = null;
		watchDetail();
	}

	// Keep the wanted blocks (window + pinned rows) live
	$effect(() => {
		if (mode !== 'scroll') return;
		const [a, b] = scrollWindow;
		const wanted = blocksFor(a, b);
		const pins = pinnedIndexes.map((i) => Math.floor(i / BLOCK_SIZE));
		untrack(() => loader?.want(wanted, pins));
	});

	function handleScroll() {
		if (mode !== 'scroll' || scrollFrame) return;
		const raf = globalThis.requestAnimationFrame ?? ((cb: () => void) => setTimeout(cb, 16));
		scrollFrame = raf(() => {
			scrollFrame = 0;
			if (scrollEl) scrollTop = scrollEl.scrollTop;
		}) as number;
	}

	// The viewport's height (and a re-measure when the grid is resized)
	$effect(() => {
		const el = scrollEl;
		if (!el || mode !== 'scroll') return;
		viewportPx = el.clientHeight;
		if (typeof ResizeObserver === 'undefined') return;
		const ro = new ResizeObserver(() => {
			viewportPx = el.clientHeight;
			measureRows();
		});
		ro.observe(el);
		return () => ro.disconnect();
	});

	/**
	 * Measure the row height across the rendered window (rows can be fractional
	 * under border-collapse). On a change, keep the same first row in view.
	 */
	function measureRows() {
		const el = scrollEl;
		if (!el || mode !== 'scroll') return;
		headPx = el.querySelector('thead')?.getBoundingClientRect().height ?? 0;
		const [a, b] = scrollWindow;
		const first = el.querySelector(`tr[data-index="${a}"]`);
		const last = el.querySelector(`tr[data-index="${b - 1}"]`);
		if (!first || !last) return;
		const h = (last.getBoundingClientRect().bottom - first.getBoundingClientRect().top) / (b - a);
		if (!(h > 0) || Math.abs(h - rowPx) < 0.25) return;
		const index = Math.floor(el.scrollTop / rowPx);
		rowPx = h;
		el.scrollTop = index * h;
		scrollTop = el.scrollTop;
	}

	// After each render: measure, restore focus, finish a waiting focus or prev/next
	$effect(() => {
		if (mode !== 'scroll') return;
		void scrollItems;
		void rowHeight;
		void columnSpacing;
		untrack(() => {
			measureRows();
			if (pendingFocus) {
				tryPendingFocus();
			} else if (gridFocused && activeCell) {
				// A pinned row can be moved in the DOM, which drops focus to the body
				const active = document.activeElement;
				if (!active || active === document.body)
					cellElement(activeCell)?.focus({ preventScroll: true });
			}
			if (pendingStep !== null) {
				const row = loader?.row(pendingStep);
				if (row) {
					pendingStep = null;
					void requestDetail(idOf(row));
				}
			}
		});
	});

	function cellElement(id: string): HTMLElement | undefined {
		return [...(scrollEl?.querySelectorAll<HTMLElement>('td[data-cell]') ?? [])].find(
			(td) => td.dataset.cell === id
		);
	}

	/** Scroll row `index` into view (only as far as needed). */
	function revealRow(index: number) {
		const next = scrollToShow(index, scrollTop, Math.max(rowPx, viewportPx - headPx), rowPx);
		if (next === scrollTop) return;
		scrollTop = next;
		if (scrollEl) scrollEl.scrollTop = next;
	}

	/** Keyboard navigation in scroll mode: show the row, then focus it once loaded. */
	async function focusRow(index: number, col: number) {
		if (scrollRows === 0) return;
		const target = Math.max(0, Math.min(index, scrollRows - 1));
		revealRow(target);
		pendingFocus = { index: target, col };
		await tick();
		tryPendingFocus();
	}

	function tryPendingFocus() {
		if (!pendingFocus || !scrollEl) return;
		const tr = scrollEl.querySelector(`tr[data-index="${pendingFocus.index}"]`);
		const td = tr?.children[pendingFocus.col] as HTMLElement | undefined;
		if (td?.dataset.cell === undefined) return; // a placeholder: wait for its block
		pendingFocus = null;
		activeCell = td.dataset.cell;
		td.focus({ preventScroll: true });
	}

	// ─── Open row watch (scroll mode) ─────────────────────────────────────────
	//
	// The open row may be scrolled out of the loaded blocks, so whether it is
	// still in the result comes from a one-row live query: the view's filters
	// AND rowKey = id. An empty result means 'left-view'; it also keeps the
	// detail's row live. Errors say nothing (unknown, not gone).

	let detailWatch: LiveQueryHandle | null = null;
	let watchedId: string | null = null;
	let watchedInView: boolean | null = null;

	function watchDetail() {
		const old = detailWatch;
		detailWatch = null;
		void old?.destroy();
		const id = detailRowId;
		const key = config?.rowKey;
		if (id !== watchedId) {
			watchedId = id;
			watchedInView = null;
		}
		if (mode !== 'scroll' || id === null || !key || !initialized || isDestroyed) return;
		const handle = adapter.createLiveQuery({
			filters: [
				// The view's filters as one group, so OR logic can't admit other rows
				...(filters.length > 0
					? [{ id: '__gridlite_view', logic: filterLogic, children: filters }]
					: []),
				{ id: '__gridlite_row', field: key, operator: 'equals' as const, value: id }
			],
			filterLogic: 'and',
			globalSearch: globalSearch || undefined,
			page: 0,
			pageSize: 1
		});
		detailWatch = handle;
		handle.subscribe((s) => {
			if (detailWatch !== handle || s.loading || s.error) return;
			const row = s.rows[0];
			if (row) {
				detailSnapshot = row;
				watchedInView = true;
				return;
			}
			const was = watchedInView;
			watchedInView = false;
			if (was && detailRowId === id) {
				onDetailChange?.({ id, row: detailSnapshot, reason: 'left-view' });
				if (features.rowDetailCloseWhenHidden) closeDetail();
			}
		});
	}

	$effect(() => {
		void detailRowId;
		void mode;
		untrack(watchDetail);
	});

	// ─── Unpaginated row cap (#60) ────────────────────────────────────────────

	const DEFAULT_MAX_ROWS = 1000;

	function rowCapFor(cfg: GridConfig | undefined): number | null {
		const max = cfg?.maxRows;
		if (max === false) return null;
		return max !== undefined && max > 0 ? Math.floor(max) : DEFAULT_MAX_ROWS;
	}

	let rowCap = $derived(mode === 'capped' ? rowCapFor(config) : null);
	let truncated = $derived(rowCap !== null && storeState.rows.length > rowCap);
	let visibleRows = $derived(
		mode === 'scroll' ? [] : truncated ? storeState.rows.slice(0, rowCap!) : storeState.rows
	);
	let flatRowKeys = $derived(rowKeys(visibleRows));
	/** Total matching rows when the cap cut the result short; counted on demand. */
	let cappedTotal: number | null = $state(null);

	/** Rows that row detail navigates: visible data rows, in display order (#42). */
	let detailRows = $derived(
		isGrouped
			? flatGroupItems.flatMap((item) => (item.type === 'child' ? [item.row] : []))
			: visibleRows
	);

	let detailIds = $derived(
		detailRows.map((r, i) => (config?.rowKey ? String(r[config.rowKey]) : `#${i}`))
	);
	let detailIndex = $derived(detailRowId === null ? -1 : detailIds.indexOf(detailRowId));
	let detailHasPrev = $derived(mode === 'scroll' ? scrollDetailIndex > 0 : detailIndex > 0);
	let detailHasNext = $derived(
		mode === 'scroll'
			? scrollDetailIndex >= 0 && scrollDetailIndex < scrollRows - 1
			: detailIndex >= 0 && detailIndex < detailRows.length - 1
	);
	/** The open row: live when on screen, else the last snapshot (null after a deep link). */
	let rowDetailRow = $derived(detailIndex >= 0 ? detailRows[detailIndex] : detailSnapshot);

	// Keep the snapshot fresh while the row is on screen; report when it leaves.
	let lastDetail: { id: string | null; inView: boolean } = { id: null, inView: false };
	/** The last id reported to onDetailChange (as open, navigate, close or set). */
	let reportedId: string | null = null;
	$effect(() => {
		const id = detailRowId;
		// Changed through the binding (a deep link, or the app): report it
		if (id !== reportedId) {
			reportedId = id;
			untrack(() => {
				const row =
					id === null
						? null
						: mode === 'scroll'
							? scrollRowById(id)
							: (detailRows[detailIds.indexOf(id)] ?? null);
				onDetailChange?.({ id, row, reason: 'set' });
			});
		}
		if (mode === 'scroll') {
			// Scroll mode watches the open row with a query of its own (watchDetail)
			lastDetail = { id, inView: false };
			return;
		}
		const inView = detailIndex >= 0;
		if (inView) detailSnapshot = detailRows[detailIndex];
		const prev = lastDetail;
		lastDetail = { id, inView };
		if (id !== prev.id) {
			// Opened through the binding with a row that isn't on screen
			if (id !== null && !inView) untrack(() => (detailSnapshot = null));
			return;
		}
		if (id !== null && prev.inView && !inView && hasLoaded) {
			untrack(() => {
				onDetailChange?.({ id, row: detailSnapshot, reason: 'left-view' });
				if (features.rowDetailCloseWhenHidden) closeDetail();
			});
		}
	});

	// ─── Lifecycle ────────────────────────────────────────────────────────────

	onMount(() => {
		init();
	});

	onDestroy(() => {
		// Any in-flight rebuild sees this and exits without creating a query (#49).
		isDestroyed = true;
		queryGen++;
		clearTimeout(searchDebounceTimer);
		clearTimeout(filterDebounceTimer);
		if (resizingColumn) {
			handleResizeEnd();
		}
		// Don't lose a layout change made just before unmount (#52)
		flushColumnState();
		const oldStore = store;
		store = null;
		oldStore?.destroy();
		destroyAllGroupHandles();
		stopScroll();
		cancelAnimationFrame?.(scrollFrame);
	});
</script>

<svelte:window
	onclick={closeViewMenus}
	onfocusin={(e) => {
		if (scrollEl && !scrollEl.contains(e.target as Node)) gridFocused = false;
	}}
/>

<!-- Toolbar controls, shared by every toolbar layout (#60, #1) -->
{#snippet columnsControl()}
	{#if features.columnVisibility}
		<div class="gridlite-toolbar-columns gridlite-view-control">
			<button
				class="gridlite-view-control-btn"
				class:active={showColumnPicker}
				onclick={(e) => {
					e.stopPropagation();
					showColumnPicker = !showColumnPicker;
					showRowHeightMenu = false;
					showColumnSpacingMenu = false;
				}}
				type="button"
				title="Columns"
				aria-label="Columns"
				aria-haspopup="true"
				aria-expanded={showColumnPicker}
			>
				<svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2"
					/>
				</svg>
				<span class="gridlite-btn-label">Columns</span>
				{#if hiddenColumnCount > 0}
					<span class="gridlite-columns-badge">{hiddenColumnCount}</span>
				{/if}
			</button>
			<ColumnPicker
				{columns}
				columnConfigs={mergedColumnConfigs}
				{columnVisibility}
				{columnOrder}
				isOpen={showColumnPicker}
				defaultVisibleColumns={config?.defaultVisibleColumns}
				onVisibilityChange={setColumnVisibility}
				onToggleAll={toggleAllColumns}
				onOrderChange={handleColumnOrderChange}
			/>
		</div>
	{/if}
{/snippet}

{#snippet filterControl()}
	{#if features.filtering}
		<div class="gridlite-toolbar-filter">
			<FilterBar
				{adapter}
				{columns}
				columnConfigs={mergedColumnConfigs}
				conditions={filters}
				onConditionsChange={handleFiltersChange}
				logic={filterLogic}
				onLogicChange={handleLogicChange}
				isExpanded={filterExpanded}
				onExpandedChange={(expanded) => (filterExpanded = expanded)}
			/>
		</div>
	{/if}
{/snippet}

{#snippet groupControl()}
	{#if features.grouping}
		<div class="gridlite-toolbar-group">
			<GroupBar
				{columns}
				columnConfigs={mergedColumnConfigs}
				{grouping}
				onGroupingChange={handleGroupingChange}
				isExpanded={groupExpanded}
				onExpandedChange={(expanded) => (groupExpanded = expanded)}
			/>
		</div>
	{/if}
{/snippet}

{#snippet sortControl()}
	{#if features.sorting}
		<div class="gridlite-toolbar-sort">
			<SortBar
				{columns}
				columnConfigs={mergedColumnConfigs}
				{sorting}
				onSortingChange={handleSortingChange}
				isExpanded={sortExpanded}
				onExpandedChange={(expanded) => (sortExpanded = expanded)}
			/>
		</div>
	{/if}
{/snippet}

{#snippet viewControls()}
	<div class="gridlite-toolbar-view gridlite-view-controls">
		<div class="gridlite-view-control">
			<button
				class="gridlite-view-control-btn"
				class:active={showRowHeightMenu}
				onclick={(e) => {
					e.stopPropagation();
					showRowHeightMenu = !showRowHeightMenu;
					showColumnSpacingMenu = false;
					showColumnPicker = false;
				}}
				type="button"
				title="Row height"
				aria-label="Row height"
				aria-haspopup="true"
				aria-expanded={showRowHeightMenu}
			>
				<svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M4 6h16M4 12h16M4 18h16"
					/>
				</svg>
			</button>
			{#if showRowHeightMenu}
				<div class="gridlite-view-dropdown">
					<div class="gridlite-view-dropdown-title">Row Height</div>
					{#each rowHeightOptions as rh}
						<button
							class="gridlite-view-dropdown-item"
							class:selected={rowHeight === rh}
							onclick={() => {
								rowHeight = rh;
								showRowHeightMenu = false;
							}}
							type="button"
						>
							{rh === 'extra_tall' ? 'Extra Tall' : rh.charAt(0).toUpperCase() + rh.slice(1)}
						</button>
					{/each}
				</div>
			{/if}
		</div>
		<div class="gridlite-view-control">
			<button
				class="gridlite-view-control-btn"
				class:active={showColumnSpacingMenu}
				onclick={(e) => {
					e.stopPropagation();
					showColumnSpacingMenu = !showColumnSpacingMenu;
					showRowHeightMenu = false;
					showColumnPicker = false;
				}}
				type="button"
				title="Column spacing"
				aria-label="Column spacing"
				aria-haspopup="true"
				aria-expanded={showColumnSpacingMenu}
			>
				<svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M9 4v16M15 4v16M4 9h16M4 15h16"
					/>
				</svg>
			</button>
			{#if showColumnSpacingMenu}
				<div class="gridlite-view-dropdown">
					<div class="gridlite-view-dropdown-title">Column Spacing</div>
					{#each columnSpacingOptions as sp}
						<button
							class="gridlite-view-dropdown-item"
							class:selected={columnSpacing === sp}
							onclick={() => {
								columnSpacing = sp;
								showColumnSpacingMenu = false;
							}}
							type="button"
						>
							{sp.charAt(0).toUpperCase() + sp.slice(1)}
						</button>
					{/each}
				</div>
			{/if}
		</div>
	</div>
{/snippet}

{#snippet searchControl()}
	{#if features.globalSearch}
		<div class="gridlite-toolbar-search">
			<div class="gridlite-search">
				<svg class="gridlite-search-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
					/>
				</svg>
				<input
					class="gridlite-search-input"
					type="text"
					placeholder="Search all columns..."
					value={globalSearch}
					oninput={handleGlobalSearchInput}
				/>
				{#if globalSearch}
					<button
						class="gridlite-search-clear"
						onclick={clearGlobalSearch}
						type="button"
						title="Clear search"
						aria-label="Clear search"
					>
						<svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M6 18L18 6M6 6l12 12"
							/>
						</svg>
					</button>
				{/if}
			</div>
		</div>
	{/if}
{/snippet}

<!-- One cell template for flat and grouped rows (#60) -->
{#snippet detailContent()}
	{#if rowDetail}
		{@render rowDetail({
			row: rowDetailRow,
			id: detailRowId,
			close: closeDetail,
			prev: () => stepDetail(-1),
			next: () => stepDetail(1),
			hasPrev: detailHasPrev,
			hasNext: detailHasNext
		})}
	{:else if rowDetailRow}
		{@const record = rowDetailRow}
		<!-- The back of the card: every column, hidden ones too -->
		<dl class="gridlite-row-detail">
			{#each [...orderedColumns, ...columns.filter((c) => !orderedColumns.includes(c))] as col (col.name)}
				{@const format = columnConfigs.get(col.name)?.format}
				<div class="gridlite-row-detail-field">
					<dt>{getColumnLabel(col)}</dt>
					<dd>{format ? format(record[col.name]) : displayValue(record[col.name]) || '—'}</dd>
				</div>
			{/each}
		</dl>
	{:else}
		<p class="gridlite-row-detail-missing">This row isn't among the rows on screen.</p>
	{/if}
{/snippet}

{#snippet dataCells(row: Record<string, unknown>, cols: ColumnMetadata[], rowKey: string)}
	{#each cols as col (col.name)}
		{@const format = columnConfigs.get(col.name)?.format}
		{@const id = cellId(rowKey, col.name)}
		<td
			class={`gridlite-td ${classNames.td ?? ''}`}
			data-cell={id}
			tabindex={id === tabCell ? 0 : -1}
			onfocus={() => (activeCell = id)}
			oncontextmenu={(e) => handleCellContextMenu(e, row, col)}
			onkeydown={(e) => handleCellKeydown(e, row, col)}
		>
			{#if mode === 'scroll'}
				<!-- Every row one line high: the scroll maths assume it (#64) -->
				<div class="gridlite-cell-clip">{@render cellContent(row, col, format)}</div>
			{:else}
				{@render cellContent(row, col, format)}
			{/if}
		</td>
	{/each}
{/snippet}

{#snippet cellContent(
	row: Record<string, unknown>,
	col: ColumnMetadata,
	format: ((value: unknown) => string) | undefined
)}
	{#if cell}
		{@render cell({ value: row[col.name], row, column: col.name })}
	{:else if format}
		{format(row[col.name])}
	{:else}
		{displayValue(row[col.name])}
	{/if}
{/snippet}

<div class={containerClass} bind:this={containerEl}>
	{#if error}
		<!-- Initialisation failed: there is no schema to build a grid from -->
		<div class="gridlite-empty">{error}</div>
	{:else if !initialized || !hasLoaded}
		<!-- Full-screen loader only until the first result; later reloads keep the
		     grid (and focused inputs) mounted (#44) -->
		<div class="gridlite-loading">Loading...</div>
	{:else}
		{#if toolbarLayout === 'aggrid'}
			<!-- aggrid: minimal top bar; columns and filters live in the sidebar -->
			<div class="gridlite-toolbar gridlite-toolbar-aggrid-top">
				{@render toolbarStart?.()}
				{@render searchControl()}
				{@render sortControl()}
				{@render groupControl()}
				{@render viewControls()}
				{@render toolbarEnd?.()}
			</div>
		{:else}
			<div class="gridlite-toolbar">
				{@render toolbarStart?.()}
				{@render columnsControl()}
				{@render filterControl()}
				{@render groupControl()}
				{@render sortControl()}
				{@render viewControls()}
				{@render searchControl()}
				{@render toolbarEnd?.()}
			</div>
		{/if}

		{#if storeState.error || groupError || scrollError}
			<!-- Query errors leave the toolbar in place so the user can undo the
			     filter that caused them (#49) -->
			<div class="gridlite-error" role="alert">
				Error: {storeState.error?.message ?? scrollError?.message ?? groupError}
			</div>
		{/if}

		<div
			class="gridlite-body"
			class:gridlite-aggrid-body={toolbarLayout === 'aggrid'}
			class:gridlite-has-panel={panelMode && detailRowId !== null}
		>
			<!-- Table, row-cap notice and pagination stack in one column, so in the
		     aggrid layout the sidebar sits beside all three (#1) -->
			<div class="gridlite-main">
				<div
					class="gridlite-table-wrap"
					class:gridlite-scroll-wrap={mode === 'scroll'}
					bind:this={scrollEl}
					onscroll={handleScroll}
					onfocusin={() => (gridFocused = true)}
				>
					<!-- Scroll mode fixes column widths, so they don't change with the rows on screen -->
					<table
						class={`gridlite-table ${classNames.table ?? ''}`}
						style={fixedLayout ? 'table-layout: fixed;' : ''}
						aria-rowcount={mode === 'scroll' ? scrollRows + 1 : undefined}
					>
						<thead class={`gridlite-thead ${classNames.thead ?? ''}`}>
							<tr class={classNames.tr ?? ''} aria-rowindex={mode === 'scroll' ? 1 : undefined}>
								{#each isGrouped ? nonGroupedColumns : orderedColumns as col (col.name)}
									{@const sortDir = sorting.find((s) => s.column === col.name)?.direction}
									<th
										aria-sort={sortDir === 'asc'
											? 'ascending'
											: sortDir === 'desc'
												? 'descending'
												: undefined}
										class={`gridlite-th ${classNames.th ?? ''}`}
										class:dragging={draggedColumnId === col.name}
										class:drag-over={dragOverColumnId === col.name && draggedColumnId !== col.name}
										style={fixedLayout ? `width: ${getColumnWidth(col.name)}px;` : ''}
										ondragover={(e) => handleDragOver(e, col.name)}
										ondrop={(e) => handleDrop(e, col.name)}
									>
										<div class="gridlite-th-wrapper">
											<!-- svelte-ignore a11y_no_static_element_interactions -->
											<div
												class="gridlite-th-content"
												draggable={(features.columnReordering ?? false) &&
													editingColumnLabel !== col.name}
												ondragstart={(e) => handleDragStart(e, col.name)}
												ondragend={handleDragEnd}
												style={features.columnReordering ? 'cursor: grab;' : ''}
											>
												{#if editingColumnLabel === col.name}
													<!-- svelte-ignore a11y_autofocus -->
													<input
														bind:this={labelInput}
														class="gridlite-th-label-input"
														type="text"
														aria-label={`Rename column ${col.name}`}
														bind:value={editingLabelValue}
														onblur={commitLabelEdit}
														onkeydown={handleLabelKeydown}
														onclick={(e) => e.stopPropagation()}
														autofocus
													/>
												{:else}
													<!-- svelte-ignore a11y_no_static_element_interactions -->
													<span
														class="gridlite-th-label"
														ondblclick={(e) => {
															e.stopPropagation();
															startEditingLabel(col.name);
														}}
														title="Double-click to rename"
													>
														{getColumnLabel(col)}
													</span>
												{/if}
												<button
													class="gridlite-th-menu-btn"
													onclick={(e) => {
														e.stopPropagation();
														columnMenuOpen = columnMenuOpen === col.name ? null : col.name;
													}}
													title="Column options"
													aria-label={`${getColumnLabel(col)} column options`}
													aria-haspopup="menu"
													aria-expanded={columnMenuOpen === col.name}
													type="button"
												>
													<svg
														width="14"
														height="14"
														fill="none"
														stroke="currentColor"
														viewBox="0 0 24 24"
													>
														<path
															stroke-linecap="round"
															stroke-linejoin="round"
															stroke-width="2"
															d="M19 9l-7 7-7-7"
														/>
													</svg>
												</button>
												<ColumnMenu
													columnName={col.name}
													isOpen={columnMenuOpen === col.name}
													{sorting}
													canSort={features.sorting ?? false}
													canFilter={features.filtering ?? false}
													canGroup={features.grouping ?? false}
													onSort={handleColumnMenuSort}
													onFilter={handleColumnMenuFilter}
													onGroup={handleColumnMenuGroup}
													onHide={handleColumnMenuHide}
													onClose={() => (columnMenuOpen = null)}
													label={getColumnLabel(col)}
													onRename={startEditingLabel}
													onMoveLeft={canMove(col.name, -1)
														? (name) => moveColumn(name, -1)
														: undefined}
													onMoveRight={canMove(col.name, 1)
														? (name) => moveColumn(name, 1)
														: undefined}
												/>
											</div>
											{#if features.columnResizing}
												<!-- A focusable separator is the WAI-ARIA window splitter pattern -->
												<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
												<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
												<div
													class="gridlite-resize-handle"
													class:resizing={resizingColumn === col.name}
													role="separator"
													aria-orientation="vertical"
													aria-label={`Resize ${getColumnLabel(col)} column`}
													aria-valuenow={getColumnWidth(col.name)}
													aria-valuemin={COL_MIN_WIDTH}
													aria-valuemax={COL_MAX_WIDTH}
													tabindex="0"
													onmousedown={(e) => handleResizeStart(e, col.name)}
													ontouchstart={(e) => handleResizeStart(e, col.name)}
													onkeydown={(e) => handleResizeKeydown(e, col.name)}
												></div>
											{/if}
										</div>
									</th>
								{/each}
							</tr>
						</thead>
						<tbody
							class={`gridlite-tbody ${classNames.tbody ?? ''}`}
							class:gridlite-reloading={reloading}
							aria-busy={reloading}
						>
							{#if isGrouped}
								<!-- Grouped view: flattened tree of group headers and child rows -->
								{#if flatGroupItems.length === 0}
									<tr>
										<td colspan={nonGroupedColumns.length} class="gridlite-empty"> No data </td>
									</tr>
								{:else}
									{#each flatGroupItems as item (item.key)}
										{#if item.type === 'group'}
											{@const group = item.group}
											{@const key = groupKey(group)}
											{@const expanded = expandedGroups.has(key)}
											{@const loading = groupLoading.has(key)}
											{@const aggs = getGroupAggregations(group)}
											<!-- Group header row -->
											<tr class="gridlite-group-row" onclick={() => toggleGroupExpand(group)}>
												<td colspan={nonGroupedColumns.length} class="gridlite-group-td">
													<div
														class="gridlite-group-header gridlite-group-level-{Math.min(
															group.depth,
															2
														)}"
													>
														<!-- The row stays a row; the toggle is a real button for keyboard and screen readers -->
														<button
															type="button"
															class="gridlite-group-toggle"
															aria-expanded={expanded}
															onclick={(e) => {
																e.stopPropagation();
																toggleGroupExpand(group);
															}}
														>
															<svg
																class="gridlite-group-chevron"
																class:expanded
																width="16"
																height="16"
																fill="none"
																stroke="currentColor"
																viewBox="0 0 24 24"
															>
																<path
																	stroke-linecap="round"
																	stroke-linejoin="round"
																	stroke-width="2"
																	d="M9 5l7 7-7 7"
																/>
															</svg>
															<span class="gridlite-group-label">{getGroupLabel(group)}</span>
															<span class="gridlite-group-count">{group.count}</span>
														</button>
														{#each aggs as agg}
															<span class="gridlite-group-agg" title={agg.label}
																>{agg.label}: {agg.value}</span
															>
														{/each}
														{#if loading}
															<span class="gridlite-group-loading">Loading...</span>
														{/if}
													</div>
												</td>
											</tr>
										{:else}
											{@const row = item.row}
											<!-- Child data row -->
											{@const open =
												detailRowId !== null && features.rowDetail && idOf(row) === detailRowId}
											<tr
												class={`gridlite-tr gridlite-group-child ${classNames.tr ?? ''}`}
												class:gridlite-row-clickable={!!onRowClick || !!features.rowDetail}
												class:gridlite-row-open={open}
												aria-current={open ? 'true' : undefined}
												onclick={() => activateRow(row)}
											>
												{@render dataCells(row, nonGroupedColumns, item.key)}
											</tr>
										{/if}
									{/each}
								{/if}
							{:else if mode === 'scroll'}
								<!-- Infinite scroll (#64): spacers stand in for the rows not rendered -->
								{#if scrollRows === 0}
									<tr>
										<td colspan={orderedColumns.length} class="gridlite-empty"> No data </td>
									</tr>
								{:else}
									{#each scrollItems as item (item.key)}
										{#if item.kind === 'spacer'}
											<tr class="gridlite-spacer" aria-hidden="true">
												<td colspan={orderedColumns.length} style={`height: ${item.height}px;`}
												></td>
											</tr>
										{:else if item.row}
											{@const row = item.row}
											{@const open =
												detailRowId !== null && features.rowDetail && idOf(row) === detailRowId}
											<tr
												class={`gridlite-tr ${classNames.tr ?? ''}`}
												class:gridlite-row-clickable={!!onRowClick || !!features.rowDetail}
												class:gridlite-row-open={open}
												aria-current={open ? 'true' : undefined}
												aria-rowindex={item.index + 2}
												data-index={item.index}
												onclick={() => activateRow(row)}
											>
												{@render dataCells(row, orderedColumns, item.key)}
											</tr>
										{:else}
											<tr
												class={`gridlite-tr gridlite-placeholder ${classNames.tr ?? ''}`}
												aria-rowindex={item.index + 2}
												aria-busy="true"
												data-index={item.index}
											>
												{#each orderedColumns as col (col.name)}
													<td class={`gridlite-td ${classNames.td ?? ''}`}>
														<div class="gridlite-cell-clip">&nbsp;</div>
													</td>
												{/each}
											</tr>
										{/if}
									{/each}
								{/if}
							{:else}
								<!-- Flat (non-grouped) view -->
								{#if storeState.rows.length === 0}
									<tr>
										<td colspan={orderedColumns.length} class="gridlite-empty"> No data </td>
									</tr>
								{:else}
									{#each visibleRows as row, rowIndex (flatRowKeys[rowIndex])}
										{@const open =
											detailRowId !== null && features.rowDetail && idOf(row) === detailRowId}
										<tr
											class={`gridlite-tr ${classNames.tr ?? ''}`}
											class:gridlite-row-clickable={!!onRowClick || !!features.rowDetail}
											class:gridlite-row-open={open}
											aria-current={open ? 'true' : undefined}
											onclick={() => activateRow(row)}
										>
											{@render dataCells(row, orderedColumns, flatRowKeys[rowIndex])}
										</tr>
									{/each}
								{/if}
							{/if}
						</tbody>
					</table>
				</div>

				{#if truncated && !isGrouped}
					<div class="gridlite-row-cap" role="status">
						Showing the first {rowCap!.toLocaleString()}
						{cappedTotal !== null ? `of ${cappedTotal.toLocaleString()} ` : ''}rows. Turn on
						pagination or narrow the filters to see the rest.
					</div>
				{/if}

				{#if mode === 'scroll' && scrollRows < totalRows}
					<div class="gridlite-row-cap" role="status">
						Showing the first {scrollRows.toLocaleString()} of {totalRows.toLocaleString()} rows. Narrow
						the filters to see the rest.
					</div>
				{/if}

				{#if mode === 'paged' && totalRows > 0}
					<div class={`gridlite-pagination ${classNames.pagination ?? ''}`}>
						<span>
							Page {page + 1} of {totalPages} ({totalRows}
							{isGrouped ? 'groups' : 'rows'})
						</span>
						<div class="gridlite-pagination-controls">
							<select
								class="gridlite-page-size-select"
								aria-label="Rows per page"
								value={pageSize}
								onchange={(e) => setPageSize(Number(e.currentTarget.value))}
							>
								{#each config?.pagination?.pageSizeOptions ?? [10, 25, 50, 100] as size}
									<option value={size}>{size} / page</option>
								{/each}
							</select>
							<button disabled={page === 0} onclick={() => setPage(0)}> First </button>
							<button disabled={page === 0} onclick={() => setPage(page - 1)}> Prev </button>
							<button disabled={page >= totalPages - 1} onclick={() => setPage(page + 1)}>
								Next
							</button>
							<button disabled={page >= totalPages - 1} onclick={() => setPage(totalPages - 1)}>
								Last
							</button>
						</div>
					</div>
				{/if}
			</div>

			{#if panelMode && detailRowId !== null}
				<RecordPanel
					label={detailLabel}
					hasPrev={detailHasPrev}
					hasNext={detailHasNext}
					onClose={closeDetail}
					onPrev={() => stepDetail(-1)}
					onNext={() => stepDetail(1)}
					bind:element={detailPanelEl}
				>
					{@render detailContent()}
				</RecordPanel>
			{/if}

			{#if toolbarLayout === 'aggrid'}
				<!-- aggrid sidebar: columns and filters on the right -->
				<aside class="gridlite-aggrid-sidebar" aria-label="Columns and filters">
					{#if features.columnVisibility}
						<div class="gridlite-aggrid-sidebar-section">
							<div class="gridlite-aggrid-sidebar-header">Columns</div>
							<ColumnPicker
								{columns}
								columnConfigs={mergedColumnConfigs}
								{columnVisibility}
								{columnOrder}
								isOpen={true}
								defaultVisibleColumns={config?.defaultVisibleColumns}
								onVisibilityChange={setColumnVisibility}
								onToggleAll={toggleAllColumns}
								onOrderChange={handleColumnOrderChange}
							/>
						</div>
					{/if}
					{#if features.filtering}
						<div class="gridlite-aggrid-sidebar-section">
							<div class="gridlite-aggrid-sidebar-header">Filters</div>
							<FilterBar
								{adapter}
								{columns}
								columnConfigs={mergedColumnConfigs}
								conditions={filters}
								onConditionsChange={handleFiltersChange}
								logic={filterLogic}
								onLogicChange={handleLogicChange}
								inline
							/>
						</div>
					{/if}
				</aside>
			{/if}
		</div>

		{#if contextMenu}
			<CellContextMenu
				x={contextMenu.x}
				y={contextMenu.y}
				value={contextMenu.value}
				columnName={contextMenu.columnName}
				columnLabel={contextMenu.columnLabel}
				isNumeric={contextMenu.isNumeric}
				onFilterEquals={handleContextFilterEquals}
				onFilterNotEquals={handleContextFilterNotEquals}
				onFilterGreaterThan={handleContextFilterGreaterThan}
				onFilterLessThan={handleContextFilterLessThan}
				onClose={() => (contextMenu = null)}
			/>
		{/if}

		{#if features.rowDetail && !panelMode}
			<RowDetailModal
				isOpen={detailRowId !== null}
				label={detailLabel}
				hasPrev={detailHasPrev}
				hasNext={detailHasNext}
				onClose={closeDetail}
				onPrev={() => stepDetail(-1)}
				onNext={() => stepDetail(1)}
			>
				{@render detailContent()}
			</RowDetailModal>
		{/if}
	{/if}
</div>
