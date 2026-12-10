<script lang="ts">
	/**
	 * SortCondition — Individual sort row with column picker and direction toggle.
	 *
	 * PGLite-native: uses ColumnMetadata instead of TanStack ColumnDef.
	 * Emits SortConfig (column + direction) instead of TanStack SortingState.
	 */

	import type { SortConfig, ColumnMetadata, ColumnConfig } from '../types.js';

	let {
		sort,
		columns,
		columnConfigs = [],
		existingSorts,
		onUpdate,
		onRemove
	}: {
		sort: SortConfig;
		columns: ColumnMetadata[];
		columnConfigs?: ColumnConfig[];
		existingSorts: SortConfig[];
		onUpdate: (column: string, direction: 'asc' | 'desc') => void;
		onRemove: () => void;
	} = $props();

	const directionOptions = [
		{ value: 'asc', label: 'A → Z', icon: '↑' },
		{ value: 'desc', label: 'Z → A', icon: '↓' }
	];

	function getColumnLabel(col: ColumnMetadata): string {
		const cfg = columnConfigs.find((c) => c.name === col.name);
		return cfg?.label ?? col.name;
	}

	function handleColumnChange(event: Event) {
		const newColumn = (event.target as HTMLSelectElement).value;
		onUpdate(newColumn, sort.direction);
	}

	function handleDirectionChange(event: Event) {
		const direction = (event.target as HTMLSelectElement).value as 'asc' | 'desc';
		onUpdate(sort.column, direction);
	}

	// Available columns: include current column or columns not already sorted
	let availableColumns = $derived(
		columns.filter((col) => {
			return col.name === sort.column || !existingSorts.some((s) => s.column === col.name);
		})
	);

	let columnOptions = $derived(
		availableColumns.map((col) => ({
			name: col.name,
			label: getColumnLabel(col)
		}))
	);
</script>

<div class="sort-condition">
	<select class="field-select" value={sort.column} onchange={handleColumnChange}>
		<option value="">Select field...</option>
		{#each columnOptions as option}
			<option value={option.name}>
				{option.label}
			</option>
		{/each}
	</select>

	<select
		class="direction-select"
		value={sort.direction}
		onchange={handleDirectionChange}
		disabled={!sort.column}
	>
		{#each directionOptions as option}
			<option value={option.value}>
				{option.icon}
				{option.label}
			</option>
		{/each}
	</select>

	<button class="remove-btn" onclick={onRemove} title="Remove sort" type="button">
		<svg class="icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
			<path
				stroke-linecap="round"
				stroke-linejoin="round"
				stroke-width="2"
				d="M6 18L18 6M6 6l12 12"
			/>
		</svg>
	</button>
</div>

<style>
	.sort-condition {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem;
		background: var(--gl-bg-subtle, #f8f9fa);
		border-radius: 0.375rem;
	}

	.field-select,
	.direction-select {
		padding: 0.375rem 0.75rem;
		font-size: 0.875rem;
		border: 1px solid var(--gl-border-strong, #d1d5db);
		border-radius: 0.375rem;
		background: var(--gl-bg, #fff);
	}

	.field-select {
		flex: 1;
		min-width: 150px;
	}

	.direction-select {
		flex: 0.7;
		min-width: 120px;
	}

	.direction-select:disabled {
		background: var(--gl-bg-muted, #f1f3f5);
		color: var(--gl-text-subtle, #9ca3af);
		cursor: not-allowed;
	}

	.field-select:focus,
	.direction-select:focus {
		outline: none;
		border-color: var(--gl-warning, #f59e0b);
		box-shadow: 0 0 0 3px var(--gl-warning-soft, #fef3c7);
	}

	.remove-btn {
		flex-shrink: 0;
		padding: 0.375rem;
		background: none;
		border: none;
		color: var(--gl-text-muted, #6b7280);
		cursor: pointer;
		border-radius: 0.25rem;
		transition: all 0.2s;
	}

	.remove-btn:hover {
		background: var(--gl-danger-soft, #fee2e2);
		color: var(--gl-danger, #dc2626);
	}

	.icon {
		width: 1rem;
		height: 1rem;
	}
</style>
