<script lang="ts">
	/**
	 * FilterBar — Advanced filtering UI panel.
	 *
	 * PGLite-native: fetches column value suggestions via SELECT DISTINCT
	 * and numeric ranges via SELECT MIN(), MAX() — no in-memory data scanning.
	 */

	import type {
		FilterCondition,
		FilterNode,
		FilterGroup,
		FilterLogic,
		ColumnMetadata,
		ColumnConfig
	} from '../types.js';
	import { isFilterGroup } from '../types.js';
	import { ConditionSuggestions } from '../utils/suggestions.svelte.js';
	import FilterConditionComponent from './FilterCondition.svelte';
	import FilterGroupComponent from './FilterGroup.svelte';
	import type { QueryAdapter } from '../adapter.js';

	let {
		adapter,
		columns,
		columnConfigs = [],
		conditions = [],
		onConditionsChange,
		logic = 'and',
		onLogicChange,
		isExpanded = false,
		onExpandedChange = undefined,
		inline = false
	}: {
		adapter: QueryAdapter;
		columns: ColumnMetadata[];
		columnConfigs?: ColumnConfig[];
		conditions?: FilterNode[];
		onConditionsChange: (conditions: FilterNode[]) => void;
		logic?: FilterLogic;
		onLogicChange: (logic: FilterLogic) => void;
		isExpanded?: boolean;
		onExpandedChange?: ((expanded: boolean) => void) | undefined;
		/** Always open, in the page flow (no toggle, no popover); for sidebars (#1). */
		inline?: boolean;
	} = $props();

	// ─── Value suggestions (shared logic, #50) ────────────────────────────────

	const suggestions = new ConditionSuggestions(() => adapter);

	// Load suggestions for top-level leaf conditions (groups load their own)
	$effect(() => {
		suggestions.sync(conditions.filter((c): c is FilterCondition => !isFilterGroup(c)));
	});

	// ─── Condition management ─────────────────────────────────────────────────

	function generateId(): string {
		return `filter-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
	}

	function addCondition() {
		const newCondition: FilterCondition = {
			id: generateId(),
			field: '',
			operator: 'equals',
			value: ''
		};
		onConditionsChange([...conditions, newCondition]);
		setExpanded(true);
	}

	function setExpanded(value: boolean) {
		isExpanded = value;
		if (onExpandedChange) {
			onExpandedChange(value);
		}
	}

	function updateNode(index: number, updated: FilterNode) {
		const newConditions = [...conditions];
		newConditions[index] = updated;
		onConditionsChange(newConditions);
	}

	function removeNode(index: number) {
		const removed = conditions[index];
		const newConditions = conditions.filter((_, i) => i !== index);
		onConditionsChange(newConditions);

		if (!isFilterGroup(removed)) suggestions.forget(removed.id);

		if (newConditions.length === 0) {
			setExpanded(false);
		}
	}

	function addGroup() {
		const newGroup: FilterGroup = {
			id: generateId(),
			logic: logic === 'and' ? 'or' : 'and',
			children: [{ id: generateId(), field: '', operator: 'equals', value: '' } as FilterCondition]
		};
		onConditionsChange([...conditions, newGroup]);
		setExpanded(true);
	}

	function clearAllConditions() {
		onConditionsChange([]);
		setExpanded(false);
	}

	/** Invalidate suggestion caches (call after data changes). */
	export function invalidateCaches() {
		suggestions.invalidate();
	}

	// ─── Computed ─────────────────────────────────────────────────────────────

	let hasConditions = $derived(conditions.length > 0);

	function countValidLeaves(nodes: FilterNode[]): number {
		let count = 0;
		for (const node of nodes) {
			if (isFilterGroup(node)) {
				count += countValidLeaves(node.children);
			} else {
				if (
					node.field &&
					(node.operator === 'is_empty' ||
						node.operator === 'is_not_empty' ||
						node.valueColumn ||
						(node.value !== null && node.value !== undefined && node.value !== ''))
				) {
					count++;
				}
			}
		}
		return count;
	}

	let filterCount = $derived(countValidLeaves(conditions));
</script>

<div class="filter-bar" class:inline>
	{#if !inline}
		<button
			class="filter-toggle-btn"
			aria-expanded={isExpanded}
			onclick={() => setExpanded(!isExpanded)}
		>
			<svg class="icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path
					stroke-linecap="round"
					stroke-linejoin="round"
					stroke-width="2"
					d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
				/>
			</svg>
			Filter
			{#if filterCount > 0}
				<span class="filter-badge">{filterCount}</span>
			{/if}
			<svg
				class="chevron"
				class:expanded={isExpanded}
				fill="none"
				stroke="currentColor"
				viewBox="0 0 24 24"
			>
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
			</svg>
		</button>
	{/if}

	{#if isExpanded || inline}
		<div class="filter-panel" class:inline>
			{#if hasConditions}
				<div class="filter-header">
					<button class="clear-all-btn" onclick={clearAllConditions}> Clear all </button>
				</div>

				<div class="filter-conditions">
					{#each conditions as node, index (node.id)}
						{#if isFilterGroup(node)}
							<div class="condition-row">
								{#if index === 0}
									<span class="filter-label">Where</span>
								{:else}
									<select
										class="logic-select"
										value={logic}
										onchange={(e) => {
											const newLogic = e.currentTarget.value;
											onLogicChange(newLogic === 'or' ? 'or' : 'and');
										}}
									>
										<option value="and">and</option>
										<option value="or">or</option>
									</select>
								{/if}
								<div class="condition-wrapper">
									<FilterGroupComponent
										group={node}
										depth={0}
										{adapter}
										{columns}
										{columnConfigs}
										onUpdate={(updated) => updateNode(index, updated)}
										onRemove={() => removeNode(index)}
									/>
								</div>
							</div>
						{:else}
							<div class="condition-row">
								{#if index === 0}
									<span class="filter-label">Where</span>
								{:else}
									<select
										class="logic-select"
										value={logic}
										onchange={(e) => {
											const newLogic = e.currentTarget.value;
											onLogicChange(newLogic === 'or' ? 'or' : 'and');
										}}
									>
										<option value="and">and</option>
										<option value="or">or</option>
									</select>
								{/if}
								<div class="condition-wrapper">
									<FilterConditionComponent
										condition={node}
										{columns}
										{columnConfigs}
										columnValues={suggestions.values(node.id)}
										numericRange={suggestions.range(node.id)}
										onUpdate={(updated) => updateNode(index, updated)}
										onRemove={() => removeNode(index)}
									/>
								</div>
							</div>
						{/if}
					{/each}
				</div>
			{/if}

			<div class="filter-actions">
				<button class="add-condition-btn" onclick={addCondition}>
					<svg class="icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M12 6v6m0 0v6m0-6h6m-6 0H6"
						/>
					</svg>
					Add condition
				</button>
				<button class="add-group-btn" onclick={addGroup}>
					<svg class="icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M12 6v6m0 0v6m0-6h6m-6 0H6"
						/>
					</svg>
					Add group
				</button>
			</div>
		</div>
	{/if}
</div>

<style>
	.filter-bar {
		position: relative;
	}

	.filter-toggle-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 1rem;
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--gl-text-secondary, #495057);
		background: var(--gl-bg, #fff);
		border: 1px solid var(--gl-border-strong, #d1d5db);
		border-radius: 0.375rem;
		cursor: pointer;
		transition: all 0.2s;
	}

	.filter-toggle-btn:hover {
		background: var(--gl-bg-subtle, #f8f9fa);
		border-color: var(--gl-border-strong, #d1d5db);
	}

	.filter-badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.25rem;
		height: 1.25rem;
		padding: 0 0.375rem;
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--gl-on-accent, #fff);
		background: var(--gl-accent, #4c6ef5);
		border-radius: 0.75rem;
	}

	.chevron {
		width: 1rem;
		height: 1rem;
		transition: transform 0.2s;
	}

	.chevron.expanded {
		transform: rotate(180deg);
	}

	.filter-panel {
		position: absolute;
		top: calc(100% + 0.5rem);
		left: 0;
		z-index: 20;
		min-width: 600px;
		max-width: calc(100vw - 2rem);
		padding: 1rem;
		background: var(--gl-bg, #fff);
		border: 1px solid var(--gl-border, #dee2e6);
		border-radius: 0.5rem;
		box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);
	}

	/* Inline (sidebar) mode: in the flow, fits a narrow container (#1) */
	.filter-panel.inline {
		position: static;
		min-width: 0;
		max-width: none;
		padding: 0.75rem;
		border: none;
		border-radius: 0;
		box-shadow: none;
		background: transparent;
	}

	.filter-bar.inline :global(.filter-condition) {
		flex-wrap: wrap;
	}

	/* Narrow sidebar: label above the condition; field, operator and value
	   each get a full row, with the value-mode toggle and remove button
	   beside the value */
	.filter-panel.inline .condition-row {
		flex-direction: column;
		align-items: stretch;
		gap: 0.25rem;
	}

	.filter-bar.inline :global(.field-picker-wrapper),
	.filter-bar.inline :global(.operator-select) {
		flex: 1 1 100%;
		width: auto;
	}

	.filter-bar.inline :global(.value-input-wrapper) {
		flex: 1 1 0;
	}

	.filter-panel.inline .filter-actions {
		flex-wrap: wrap;
	}

	.filter-header {
		display: flex;
		justify-content: flex-end;
		align-items: center;
		margin-bottom: 0.75rem;
	}

	.filter-label {
		flex-shrink: 0;
		display: inline-flex;
		align-items: center;
		min-width: 60px;
		padding: 0.375rem 0.5rem;
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--gl-text-secondary, #495057);
		text-align: left;
		height: fit-content;
		margin-top: 0.5rem;
		box-sizing: border-box;
	}

	.clear-all-btn {
		font-size: 0.75rem;
		color: var(--gl-text-muted, #6b7280);
		background: none;
		border: none;
		cursor: pointer;
		padding: 0.25rem 0.5rem;
		border-radius: 0.25rem;
		transition: all 0.2s;
	}

	.clear-all-btn:hover {
		color: var(--gl-danger, #dc2626);
		background: var(--gl-danger-soft, #fee2e2);
	}

	.filter-conditions {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
	}

	.condition-row {
		display: flex;
		align-items: flex-start;
		gap: 0.5rem;
	}

	.logic-select {
		flex-shrink: 0;
		padding: 0.375rem 0.5rem;
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--gl-text-muted, #6b7280);
		text-transform: lowercase;
		background: var(--gl-bg, #fff);
		border: 1px solid var(--gl-border-strong, #d1d5db);
		border-radius: 0.375rem;
		cursor: pointer;
		min-width: 60px;
		height: fit-content;
		margin-top: 0.5rem;
	}

	.logic-select:hover {
		background: var(--gl-bg-subtle, #f8f9fa);
		border-color: var(--gl-border-strong, #d1d5db);
	}

	.logic-select:focus {
		outline: none;
		border-color: var(--gl-accent, #4c6ef5);
		box-shadow: 0 0 0 3px var(--gl-focus-ring, rgba(76, 110, 245, 0.25));
	}

	.condition-wrapper {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.filter-actions {
		display: flex;
		gap: 0.5rem;
	}

	.add-condition-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 0.75rem;
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--gl-accent, #4c6ef5);
		background: var(--gl-bg, #fff);
		border: 1px dashed var(--gl-accent, #4c6ef5);
		border-radius: 0.375rem;
		cursor: pointer;
		transition: all 0.2s;
	}

	.add-condition-btn:hover {
		background: var(--gl-accent-soft, #edf2ff);
		border-style: solid;
	}

	.add-group-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 0.75rem;
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--gl-accent, #4c6ef5);
		background: var(--gl-bg, #fff);
		border: 1px dashed var(--gl-accent-border, #bac8ff);
		border-radius: 0.375rem;
		cursor: pointer;
		transition: all 0.2s;
	}

	.add-group-btn:hover {
		background: var(--gl-accent-soft, #edf2ff);
		border-style: solid;
	}

	.icon {
		width: 1rem;
		height: 1rem;
	}
</style>
