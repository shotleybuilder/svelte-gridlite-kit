<script lang="ts">
	/**
	 * FilterCondition — Individual filter row with column picker, operator dropdown, value input.
	 *
	 * PGLite-native: uses ColumnMetadata instead of TanStack ColumnDef.
	 * Value suggestions and numeric ranges are provided by the parent FilterBar
	 * (which fetches them via SELECT DISTINCT / MIN/MAX SQL queries).
	 */

	import type {
		FilterCondition,
		FilterOperator,
		ColumnMetadata,
		ColumnDataType,
		ColumnConfig
	} from '../types.js';
	import { isValidInterval } from '../types.js';
	import { fuzzyMatch, highlightMatches } from '../utils/fuzzy.js';
	import { getOperatorsForType, parseInList, formatInList } from '../utils/filters.js';
	import { onMount, tick } from 'svelte';

	let {
		condition,
		columns,
		columnConfigs = [],
		columnValues = [],
		numericRange = null,
		onUpdate,
		onRemove
	}: {
		condition: FilterCondition;
		columns: ColumnMetadata[];
		columnConfigs?: ColumnConfig[];
		columnValues?: string[];
		numericRange?: { min: number; max: number } | null;
		onUpdate: (condition: FilterCondition) => void;
		onRemove: () => void;
	} = $props();

	// Value mode: 'value' = literal input (default), 'column' = compare against another column
	let valueMode = $derived(condition.valueColumn ? 'column' : 'value');

	// Fuzzy search state for field picker
	let searchTerm = $state('');
	let showDropdown = $state(false);
	let highlightedIndex = $state(0);
	let searchInputRef = $state<HTMLInputElement>(undefined!);
	let dropdownRef = $state<HTMLDivElement>(undefined!);

	// RHS column picker state (for column comparison mode)
	let rhsSearchTerm = $state('');
	let showRhsDropdown = $state(false);
	let rhsHighlightedIndex = $state(0);
	let rhsSearchInputRef = $state<HTMLInputElement>(undefined!);
	let rhsDropdownRef = $state<HTMLDivElement>(undefined!);

	// Value suggestions state
	let showValueSuggestions = $state(false);
	let valueSuggestionIndex = $state(0);
	let valueInputRef = $state<HTMLInputElement>(undefined!);
	let valueSuggestionsRef = $state<HTMLDivElement>(undefined!);

	// Operators that support column-to-column comparison
	const COLUMN_COMPARISON_OPERATORS: FilterOperator[] = [
		'equals',
		'not_equals',
		'greater_than',
		'less_than',
		'greater_or_equal',
		'less_or_equal',
		'is_before',
		'is_after'
	];

	// Operators where interval offset makes sense (date-compatible comparisons)
	const INTERVAL_OPERATORS: FilterOperator[] = [
		'greater_than',
		'less_than',
		'greater_or_equal',
		'less_or_equal',
		'is_before',
		'is_after'
	];

	let supportsColumnComparison = $derived(COLUMN_COMPARISON_OPERATORS.includes(condition.operator));
	let supportsInterval = $derived(INTERVAL_OPERATORS.includes(condition.operator));

	onMount(() => {
		function handleClickOutside(event: MouseEvent) {
			if (dropdownRef && !dropdownRef.contains(event.target as Node)) {
				showDropdown = false;
			}
			if (rhsDropdownRef && !rhsDropdownRef.contains(event.target as Node)) {
				showRhsDropdown = false;
			}
			if (valueSuggestionsRef && !valueSuggestionsRef.contains(event.target as Node)) {
				showValueSuggestions = false;
			}
		}

		document.addEventListener('click', handleClickOutside);
		return () => document.removeEventListener('click', handleClickOutside);
	});

	// ─── Column helpers ───────────────────────────────────────────────────────

	function getColumnLabel(col: ColumnMetadata): string {
		const cfg = columnConfigs.find((c) => c.name === col.name);
		return cfg?.label ?? col.name;
	}

	function getColumnDataType(col: ColumnMetadata): ColumnDataType {
		const cfg = columnConfigs.find((c) => c.name === col.name);
		return cfg?.dataType ?? col.dataType;
	}

	// ─── Computed ─────────────────────────────────────────────────────────────

	let selectedColumn = $derived(
		condition.field ? columns.find((c) => c.name === condition.field) : null
	);

	let selectedColumnLabel = $derived.by(() => {
		if (!condition.field) return '';
		return selectedColumn ? getColumnLabel(selectedColumn) : condition.field;
	});

	let columnDataType = $derived.by(() => {
		if (!selectedColumn) return 'text' as ColumnDataType;
		return getColumnDataType(selectedColumn);
	});

	let selectOptions = $derived.by(() => {
		if (!selectedColumn) return [];
		const cfg = columnConfigs.find((c) => c.name === selectedColumn!.name);
		return cfg?.selectOptions ?? [];
	});

	let operatorOptions = $derived(getOperatorsForType(columnDataType));

	// Reset operator if not valid for new data type
	$effect(() => {
		if (condition.field && operatorOptions.length > 0) {
			const currentOperatorValid = operatorOptions.some((op) => op.value === condition.operator);
			if (!currentOperatorValid) {
				onUpdate({ ...condition, operator: operatorOptions[0].value });
			}
		}
	});

	let valueDisabled = $derived(
		condition.operator === 'is_empty' || condition.operator === 'is_not_empty'
	);

	// ─── Column search/filter ─────────────────────────────────────────────────

	let filteredColumns = $derived.by(() => {
		if (!searchTerm.trim()) {
			return columns.map((col) => ({
				column: col,
				matchedIndices: [] as number[],
				score: 0
			}));
		}

		const results: { column: ColumnMetadata; matchedIndices: number[]; score: number }[] = [];
		for (const col of columns) {
			const label = getColumnLabel(col);
			const match = fuzzyMatch(searchTerm, label);
			if (match) {
				results.push({ column: col, matchedIndices: match.matchedIndices, score: match.score });
			}
		}
		return results.sort((a, b) => b.score - a.score);
	});

	$effect(() => {
		if (filteredColumns) {
			highlightedIndex = 0;
		}
	});

	// ─── Value suggestions ────────────────────────────────────────────────────

	let canShowSuggestions = $derived(columnValues.length > 0 && !valueDisabled);

	let filteredValueSuggestions = $derived.by(() => {
		if (!columnValues || columnValues.length === 0) return [];

		const currentValue = String(condition.value || '');
		if (!currentValue.trim()) {
			return columnValues.slice(0, 50).map((val) => ({
				value: val,
				matchedIndices: [] as number[],
				score: 0
			}));
		}

		const results: { value: string; matchedIndices: number[]; score: number }[] = [];
		for (const val of columnValues) {
			const match = fuzzyMatch(currentValue, val);
			if (match) {
				results.push({ value: val, matchedIndices: match.matchedIndices, score: match.score });
			}
		}
		return results.sort((a, b) => b.score - a.score).slice(0, 50);
	});

	$effect(() => {
		if (filteredValueSuggestions) {
			valueSuggestionIndex = 0;
		}
	});

	// ─── RHS column search/filter (column comparison mode) ───────────────────

	let rhsSelectedColumn = $derived(
		condition.valueColumn ? columns.find((c) => c.name === condition.valueColumn) : null
	);

	let rhsSelectedColumnLabel = $derived.by(() => {
		if (!condition.valueColumn) return '';
		return rhsSelectedColumn ? getColumnLabel(rhsSelectedColumn) : condition.valueColumn;
	});

	let filteredRhsColumns = $derived.by(() => {
		if (!rhsSearchTerm.trim()) {
			return columns.map((col) => ({
				column: col,
				matchedIndices: [] as number[],
				score: 0
			}));
		}

		const results: { column: ColumnMetadata; matchedIndices: number[]; score: number }[] = [];
		for (const col of columns) {
			const label = getColumnLabel(col);
			const match = fuzzyMatch(rhsSearchTerm, label);
			if (match) {
				results.push({ column: col, matchedIndices: match.matchedIndices, score: match.score });
			}
		}
		return results.sort((a, b) => b.score - a.score);
	});

	$effect(() => {
		if (filteredRhsColumns) {
			rhsHighlightedIndex = 0;
		}
	});

	// ─── Interval offset validation ──────────────────────────────────────────

	let intervalError = $derived.by(() => {
		if (!condition.intervalOffset || !condition.intervalOffset.trim()) return '';
		return isValidInterval(condition.intervalOffset) ? '' : 'Invalid interval (e.g. "6 months")';
	});

	// ─── Event handlers ───────────────────────────────────────────────────────

	function selectColumn(col: ColumnMetadata) {
		onUpdate({ ...condition, field: col.name });
		showDropdown = false;
		searchTerm = '';
	}

	function openDropdown() {
		showDropdown = true;
		searchTerm = '';
		highlightedIndex = 0;
		tick().then(() => {
			searchInputRef?.focus();
		});
	}

	function handleSearchKeydown(event: KeyboardEvent) {
		switch (event.key) {
			case 'ArrowDown':
				event.preventDefault();
				highlightedIndex = Math.min(highlightedIndex + 1, filteredColumns.length - 1);
				scrollToHighlighted();
				break;
			case 'ArrowUp':
				event.preventDefault();
				highlightedIndex = Math.max(highlightedIndex - 1, 0);
				scrollToHighlighted();
				break;
			case 'Enter':
				event.preventDefault();
				if (filteredColumns[highlightedIndex]) {
					selectColumn(filteredColumns[highlightedIndex].column);
				}
				break;
			case 'Escape':
				event.preventDefault();
				showDropdown = false;
				searchTerm = '';
				break;
			case 'Tab':
				showDropdown = false;
				break;
		}
	}

	async function scrollToHighlighted() {
		await tick();
		const highlighted = dropdownRef?.querySelector('.field-option.highlighted');
		if (highlighted) {
			highlighted.scrollIntoView({ block: 'nearest' });
		}
	}

	function handleOperatorChange(event: Event) {
		const operator = (event.target as HTMLSelectElement).value as FilterOperator;
		// `in` holds a list; other operators hold a single value (#62)
		let value = condition.value;
		if (operator === 'in' && condition.operator !== 'in') {
			value = parseInList(formatInList(value));
		} else if (operator !== 'in' && Array.isArray(value)) {
			value = value[0] ?? '';
		}
		onUpdate({ ...condition, operator, value });
	}

	function handleListChange(event: Event) {
		const text = (event.target as HTMLInputElement).value;
		listText = text;
		onUpdate({ ...condition, value: parseInList(text) });
	}

	/** What the user typed for an `in` list, kept so "a, " doesn't snap back to "a". */
	let listText = $state('');
	$effect(() => {
		// Set from the condition on mount, then follow outside changes
		// (e.g. applyConfig) but not our own edits
		const formatted = formatInList(condition.value);
		if (formatInList(parseInList(listText)) !== formatted) listText = formatted;
	});

	function handleValueChange(event: Event) {
		const value = (event.target as HTMLInputElement).value;
		onUpdate({ ...condition, value });
		if (canShowSuggestions) {
			showValueSuggestions = true;
		}
	}

	function handleValueFocus() {
		if (canShowSuggestions) {
			showValueSuggestions = true;
			valueSuggestionIndex = 0;
		}
	}

	function selectValueSuggestion(value: string) {
		onUpdate({ ...condition, value });
		showValueSuggestions = false;
	}

	function handleValueKeydown(event: KeyboardEvent) {
		if (!showValueSuggestions || filteredValueSuggestions.length === 0) return;

		switch (event.key) {
			case 'ArrowDown':
				event.preventDefault();
				valueSuggestionIndex = Math.min(
					valueSuggestionIndex + 1,
					filteredValueSuggestions.length - 1
				);
				scrollToHighlightedSuggestion();
				break;
			case 'ArrowUp':
				event.preventDefault();
				valueSuggestionIndex = Math.max(valueSuggestionIndex - 1, 0);
				scrollToHighlightedSuggestion();
				break;
			case 'Enter':
				event.preventDefault();
				if (filteredValueSuggestions[valueSuggestionIndex]) {
					selectValueSuggestion(filteredValueSuggestions[valueSuggestionIndex].value);
				}
				break;
			case 'Escape':
				event.preventDefault();
				showValueSuggestions = false;
				break;
			case 'Tab':
				showValueSuggestions = false;
				break;
		}
	}

	async function scrollToHighlightedSuggestion() {
		await tick();
		const highlighted = valueSuggestionsRef?.querySelector('.suggestion-option.highlighted');
		if (highlighted) {
			highlighted.scrollIntoView({ block: 'nearest' });
		}
	}

	// ─── Column comparison mode handlers ──────────────────────────────────────

	function toggleValueMode() {
		if (valueMode === 'value') {
			// Switch to column mode — clear literal value, set valueColumn
			onUpdate({ ...condition, value: '', valueColumn: '', intervalOffset: undefined });
		} else {
			// Switch to value mode — clear valueColumn/intervalOffset, restore literal value
			onUpdate({ ...condition, valueColumn: undefined, intervalOffset: undefined, value: '' });
		}
	}

	function selectRhsColumn(col: ColumnMetadata) {
		onUpdate({ ...condition, valueColumn: col.name });
		showRhsDropdown = false;
		rhsSearchTerm = '';
	}

	function openRhsDropdown() {
		showRhsDropdown = true;
		rhsSearchTerm = '';
		rhsHighlightedIndex = 0;
		tick().then(() => {
			rhsSearchInputRef?.focus();
		});
	}

	function handleRhsSearchKeydown(event: KeyboardEvent) {
		switch (event.key) {
			case 'ArrowDown':
				event.preventDefault();
				rhsHighlightedIndex = Math.min(rhsHighlightedIndex + 1, filteredRhsColumns.length - 1);
				scrollToHighlightedRhs();
				break;
			case 'ArrowUp':
				event.preventDefault();
				rhsHighlightedIndex = Math.max(rhsHighlightedIndex - 1, 0);
				scrollToHighlightedRhs();
				break;
			case 'Enter':
				event.preventDefault();
				if (filteredRhsColumns[rhsHighlightedIndex]) {
					selectRhsColumn(filteredRhsColumns[rhsHighlightedIndex].column);
				}
				break;
			case 'Escape':
				event.preventDefault();
				showRhsDropdown = false;
				rhsSearchTerm = '';
				break;
			case 'Tab':
				showRhsDropdown = false;
				break;
		}
	}

	async function scrollToHighlightedRhs() {
		await tick();
		const highlighted = rhsDropdownRef?.querySelector('.field-option.highlighted');
		if (highlighted) {
			highlighted.scrollIntoView({ block: 'nearest' });
		}
	}

	function handleIntervalChange(event: Event) {
		const intervalOffset = (event.target as HTMLInputElement).value;
		onUpdate({ ...condition, intervalOffset: intervalOffset || undefined });
	}
</script>

<div class="filter-condition">
	<div class="field-picker-wrapper" bind:this={dropdownRef}>
		<button
			class="field-picker-trigger"
			class:has-value={condition.field}
			onclick={openDropdown}
			type="button"
		>
			<span class="field-picker-text">
				{selectedColumnLabel || 'Select field...'}
			</span>
			<svg class="chevron-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
			</svg>
		</button>

		{#if showDropdown}
			<div class="field-dropdown">
				<div class="field-search-wrapper">
					<input
						bind:this={searchInputRef}
						type="text"
						class="field-search"
						placeholder="Search fields..."
						aria-label="Search fields"
						bind:value={searchTerm}
						onkeydown={handleSearchKeydown}
					/>
				</div>

				<div class="field-options">
					{#each filteredColumns as { column, matchedIndices }, i}
						{@const label = getColumnLabel(column)}
						<button
							class="field-option"
							class:highlighted={i === highlightedIndex}
							class:selected={column.name === condition.field}
							onclick={() => selectColumn(column)}
							onmouseenter={() => (highlightedIndex = i)}
							type="button"
						>
							{#if matchedIndices.length > 0}
								{#each highlightMatches(label, matchedIndices) as segment}
									{#if segment.isMatch}
										<mark class="match-highlight">{segment.text}</mark>
									{:else}
										{segment.text}
									{/if}
								{/each}
							{:else}
								{label}
							{/if}
						</button>
					{:else}
						<div class="no-results">No matching fields</div>
					{/each}
				</div>
			</div>
		{/if}
	</div>

	<select
		class="operator-select"
		aria-label="Operator"
		value={condition.operator}
		onchange={handleOperatorChange}
	>
		{#each operatorOptions as option}
			<option value={option.value}>{option.label}</option>
		{/each}
	</select>

	{#if !valueDisabled && supportsColumnComparison}
		<button
			class="value-mode-toggle"
			class:column-mode={valueMode === 'column'}
			onclick={toggleValueMode}
			type="button"
			title={valueMode === 'value' ? 'Switch to column comparison' : 'Switch to literal value'}
		>
			{#if valueMode === 'value'}
				<svg class="icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M7 20l4-16m2 16l4-16M6 9h14M4 15h14"
					/>
				</svg>
			{:else}
				<svg class="icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7"
					/>
				</svg>
			{/if}
		</button>
	{/if}

	{#if valueMode === 'column' && supportsColumnComparison}
		<!-- Column comparison mode: RHS column picker + optional interval -->
		<div class="column-compare-wrapper">
			<div class="rhs-field-picker-wrapper" bind:this={rhsDropdownRef}>
				<button
					class="field-picker-trigger"
					class:has-value={condition.valueColumn}
					onclick={openRhsDropdown}
					type="button"
				>
					<span class="field-picker-text">
						{rhsSelectedColumnLabel || 'Compare column...'}
					</span>
					<svg class="chevron-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M19 9l-7 7-7-7"
						/>
					</svg>
				</button>

				{#if showRhsDropdown}
					<div class="field-dropdown">
						<div class="field-search-wrapper">
							<input
								bind:this={rhsSearchInputRef}
								type="text"
								class="field-search"
								placeholder="Search fields..."
								aria-label="Search fields"
								bind:value={rhsSearchTerm}
								onkeydown={handleRhsSearchKeydown}
							/>
						</div>

						<div class="field-options">
							{#each filteredRhsColumns as { column, matchedIndices }, i}
								{@const label = getColumnLabel(column)}
								<button
									class="field-option"
									class:highlighted={i === rhsHighlightedIndex}
									class:selected={column.name === condition.valueColumn}
									onclick={() => selectRhsColumn(column)}
									onmouseenter={() => (rhsHighlightedIndex = i)}
									type="button"
								>
									{#if matchedIndices.length > 0}
										{#each highlightMatches(label, matchedIndices) as segment}
											{#if segment.isMatch}
												<mark class="match-highlight">{segment.text}</mark>
											{:else}
												{segment.text}
											{/if}
										{/each}
									{:else}
										{label}
									{/if}
								</button>
							{:else}
								<div class="no-results">No matching fields</div>
							{/each}
						</div>
					</div>
				{/if}
			</div>

			{#if supportsInterval}
				<input
					aria-label="Offset"
					type="text"
					class="interval-input"
					class:has-error={!!intervalError}
					value={condition.intervalOffset || ''}
					oninput={handleIntervalChange}
					placeholder="+ offset (e.g. 6 months)"
				/>
				{#if intervalError}
					<div class="interval-error">{intervalError}</div>
				{/if}
			{/if}
		</div>
	{:else}
		<!-- Literal value mode (default) -->
		<div class="value-input-wrapper" bind:this={valueSuggestionsRef}>
			{#if condition.operator === 'in'}
				<input
					aria-label="Value"
					bind:this={valueInputRef}
					type="text"
					class="value-input"
					value={listText}
					oninput={handleListChange}
					disabled={valueDisabled}
					placeholder="value1, value2, ..."
					autocomplete="off"
				/>
			{:else if columnDataType === 'boolean'}
				<select
					aria-label="Value"
					class="value-input"
					value={condition.value || ''}
					onchange={handleValueChange}
					disabled={valueDisabled}
				>
					<option value="">Select...</option>
					<option value="true">True</option>
					<option value="false">False</option>
				</select>
			{:else if columnDataType === 'select' && selectOptions.length > 0}
				<select
					aria-label="Value"
					class="value-input"
					value={condition.value || ''}
					onchange={handleValueChange}
					disabled={valueDisabled}
				>
					<option value="">Select...</option>
					{#each selectOptions as opt}
						<option value={opt.value}>{opt.label}</option>
					{/each}
				</select>
			{:else if columnDataType === 'date'}
				<input
					aria-label="Value"
					bind:this={valueInputRef}
					type="date"
					class="value-input"
					value={condition.value || ''}
					oninput={handleValueChange}
					disabled={valueDisabled}
				/>
			{:else if columnDataType === 'number'}
				<input
					aria-label="Value"
					bind:this={valueInputRef}
					type="number"
					class="value-input"
					value={condition.value || ''}
					oninput={handleValueChange}
					disabled={valueDisabled}
					placeholder={valueDisabled
						? 'N/A'
						: numericRange
							? `${numericRange.min} - ${numericRange.max}`
							: 'Enter number...'}
				/>
				{#if numericRange && !valueDisabled}
					<div class="numeric-range-hint">
						Range: {numericRange.min} - {numericRange.max}
					</div>
				{/if}
			{:else}
				<input
					aria-label="Value"
					bind:this={valueInputRef}
					type="text"
					class="value-input"
					value={condition.value || ''}
					oninput={handleValueChange}
					onfocus={handleValueFocus}
					onkeydown={handleValueKeydown}
					disabled={valueDisabled}
					placeholder={valueDisabled ? 'N/A' : 'Enter value...'}
					autocomplete="off"
				/>

				{#if showValueSuggestions && filteredValueSuggestions.length > 0}
					<div class="value-suggestions">
						{#each filteredValueSuggestions as { value, matchedIndices }, i}
							<button
								class="suggestion-option"
								class:highlighted={i === valueSuggestionIndex}
								onclick={() => selectValueSuggestion(value)}
								onmouseenter={() => (valueSuggestionIndex = i)}
								type="button"
							>
								{#if matchedIndices.length > 0}
									{#each highlightMatches(value, matchedIndices) as segment}
										{#if segment.isMatch}
											<mark class="match-highlight">{segment.text}</mark>
										{:else}
											{segment.text}
										{/if}
									{/each}
								{:else}
									{value}
								{/if}
							</button>
						{/each}
						{#if columnValues.length > 50}
							<div class="suggestions-overflow">
								and {columnValues.length - 50} more...
							</div>
						{/if}
					</div>
				{/if}
			{/if}
		</div>
	{/if}

	<button
		class="remove-btn"
		onclick={onRemove}
		title="Remove condition"
		aria-label="Remove condition"
		type="button">×</button
	>
</div>

<style>
	.filter-condition {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		padding: 0.5rem;
		background: var(--gl-bg-subtle, #f8f9fa);
		border-radius: 0.375rem;
		min-width: 0;
	}

	.field-picker-wrapper {
		position: relative;
		flex: 1;
		min-width: 0;
	}

	.field-picker-trigger {
		display: flex;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		padding: 0.375rem 0.75rem;
		font-size: 0.875rem;
		text-align: left;
		border: 1px solid var(--gl-border-strong, #d1d5db);
		border-radius: 0.375rem;
		background: var(--gl-bg, #fff);
		cursor: pointer;
		transition: border-color 0.15s;
		box-sizing: border-box;
	}

	.field-picker-trigger:hover {
		border-color: var(--gl-border-strong, #d1d5db);
	}

	.field-picker-trigger:focus {
		outline: none;
		border-color: var(--gl-accent, #4c6ef5);
		box-shadow: 0 0 0 2px var(--gl-focus-ring, rgba(76, 110, 245, 0.25));
	}

	.field-picker-trigger:not(.has-value) .field-picker-text {
		color: var(--gl-text-subtle, #9ca3af);
	}

	.field-picker-text {
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.chevron-icon {
		width: 1rem;
		height: 1rem;
		color: var(--gl-text-muted, #6b7280);
		flex-shrink: 0;
	}

	.field-dropdown {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		width: 100%;
		min-width: 200px;
		background: var(--gl-bg, #fff);
		border: 1px solid var(--gl-border-strong, #d1d5db);
		border-radius: 0.375rem;
		box-shadow:
			0 4px 6px -1px rgba(0, 0, 0, 0.1),
			0 2px 4px -1px rgba(0, 0, 0, 0.06);
		z-index: 50;
		overflow: hidden;
	}

	.field-search-wrapper {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.5rem;
		border-bottom: 1px solid var(--gl-border, #dee2e6);
	}

	.field-search {
		flex: 1;
		padding: 0.375rem 0.5rem;
		font-size: 0.875rem;
		border: 1px solid var(--gl-border-strong, #d1d5db);
		border-radius: 0.25rem;
		outline: none;
	}

	.field-search:focus {
		border-color: var(--gl-accent, #4c6ef5);
		box-shadow: 0 0 0 2px var(--gl-focus-ring, rgba(76, 110, 245, 0.25));
	}

	.field-options {
		max-height: 200px;
		overflow-y: auto;
	}

	.field-option {
		display: block;
		width: 100%;
		padding: 0.5rem 0.75rem;
		font-size: 0.875rem;
		text-align: left;
		background: none;
		border: none;
		cursor: pointer;
		transition: background-color 0.1s;
	}

	.field-option:hover,
	.field-option.highlighted {
		background: var(--gl-bg-muted, #f1f3f5);
	}

	.field-option.selected {
		background: var(--gl-accent-soft, #edf2ff);
		color: var(--gl-accent-hover, #3b5bdb);
	}

	.field-option.highlighted.selected {
		background: var(--gl-accent-soft, #edf2ff);
	}

	.match-highlight {
		background: var(--gl-highlight, #fef08a);
		color: inherit;
		padding: 0;
		border-radius: 1px;
	}

	.no-results {
		padding: 0.75rem;
		text-align: center;
		color: var(--gl-text-muted, #6b7280);
		font-size: 0.875rem;
	}

	.operator-select,
	.value-input {
		padding: 0.375rem 0.75rem;
		font-size: 0.875rem;
		border: 1px solid var(--gl-border-strong, #d1d5db);
		border-radius: 0.375rem;
		background: var(--gl-bg, #fff);
		box-sizing: border-box;
	}

	.operator-select {
		flex: 0.8;
		width: 0;
		min-width: 0;
	}

	.value-input-wrapper {
		position: relative;
		flex: 1;
		min-width: 0;
	}

	.value-input-wrapper .value-input {
		width: 100%;
		box-sizing: border-box;
	}

	.value-input {
		flex: 1;
		width: 0;
		min-width: 0;
	}

	.value-input:disabled {
		background: var(--gl-bg-muted, #f1f3f5);
		color: var(--gl-text-subtle, #9ca3af);
		cursor: not-allowed;
	}

	.value-suggestions {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		right: 0;
		max-height: 200px;
		overflow-y: auto;
		background: var(--gl-bg, #fff);
		border: 1px solid var(--gl-border-strong, #d1d5db);
		border-radius: 0.375rem;
		box-shadow:
			0 4px 6px -1px rgba(0, 0, 0, 0.1),
			0 2px 4px -1px rgba(0, 0, 0, 0.06);
		z-index: 50;
	}

	.suggestion-option {
		display: block;
		width: 100%;
		padding: 0.5rem 0.75rem;
		font-size: 0.875rem;
		text-align: left;
		background: none;
		border: none;
		cursor: pointer;
		transition: background-color 0.1s;
	}

	.suggestion-option:hover,
	.suggestion-option.highlighted {
		background: var(--gl-bg-muted, #f1f3f5);
	}

	.suggestions-overflow {
		padding: 0.5rem 0.75rem;
		font-size: 0.75rem;
		color: var(--gl-text-muted, #6b7280);
		text-align: center;
		border-top: 1px solid var(--gl-border, #dee2e6);
		background: var(--gl-bg-subtle, #f8f9fa);
	}

	.numeric-range-hint {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		right: 0;
		padding: 0.375rem 0.75rem;
		font-size: 0.75rem;
		color: var(--gl-text-muted, #6b7280);
		background: var(--gl-bg-subtle, #f8f9fa);
		border: 1px solid var(--gl-border, #dee2e6);
		border-radius: 0.375rem;
		text-align: center;
	}

	/* Value mode toggle button */
	.value-mode-toggle {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 1.75rem;
		height: 1.75rem;
		padding: 0.25rem;
		background: var(--gl-bg, #fff);
		border: 1px solid var(--gl-border-strong, #d1d5db);
		border-radius: 0.25rem;
		color: var(--gl-text-muted, #6b7280);
		cursor: pointer;
		transition: all 0.15s;
	}

	.value-mode-toggle:hover {
		border-color: var(--gl-border-strong, #d1d5db);
		color: var(--gl-text-secondary, #495057);
	}

	.value-mode-toggle.column-mode {
		background: var(--gl-accent-soft, #edf2ff);
		border-color: var(--gl-accent-border, #bac8ff);
		color: var(--gl-accent, #4c6ef5);
	}

	/* Column comparison wrapper */
	.column-compare-wrapper {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 0.375rem;
		min-width: 0;
	}

	.rhs-field-picker-wrapper {
		position: relative;
		flex: 1;
		min-width: 120px;
	}

	.interval-input {
		flex: 0 0 auto;
		width: 160px;
		padding: 0.375rem 0.75rem;
		font-size: 0.8125rem;
		border: 1px solid var(--gl-border-strong, #d1d5db);
		border-radius: 0.375rem;
		background: var(--gl-bg, #fff);
		color: var(--gl-text-secondary, #495057);
	}

	.interval-input::placeholder {
		color: var(--gl-text-subtle, #9ca3af);
		font-size: 0.75rem;
	}

	.interval-input:focus {
		outline: none;
		border-color: var(--gl-accent, #4c6ef5);
		box-shadow: 0 0 0 2px var(--gl-focus-ring, rgba(76, 110, 245, 0.25));
	}

	.interval-input.has-error {
		border-color: var(--gl-danger, #dc2626);
	}

	.interval-input.has-error:focus {
		box-shadow: 0 0 0 2px var(--gl-danger-soft, #fee2e2);
	}

	.interval-error {
		position: absolute;
		bottom: -1.25rem;
		right: 0;
		font-size: 0.6875rem;
		color: var(--gl-danger, #dc2626);
		white-space: nowrap;
	}

	.remove-btn {
		flex: 0 0 auto;
		padding: 0.25rem;
		background: none;
		border: none;
		font-size: 1.125rem;
		line-height: 1;
		color: var(--gl-text-muted, #6b7280);
		cursor: pointer;
		transition: color 0.15s;
	}

	.remove-btn:hover {
		color: var(--gl-danger, #dc2626);
	}
</style>
