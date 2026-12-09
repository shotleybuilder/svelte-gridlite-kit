<script lang="ts">
	/**
	 * ColumnMenu — Column header dropdown menu.
	 *
	 * Actions: sort asc/desc, filter by field, group by field, hide column.
	 * PGLite-native: uses callback props and SortConfig[] lookup
	 * instead of TanStack column.getIsSorted().
	 */

	import type { SortConfig } from '../types.js';
	import { openMenuFocus, handleMenuKeydown } from '../utils/menu.js';

	let {
		columnName,
		isOpen = false,
		sorting = [],
		canSort = true,
		canFilter = true,
		canGroup = true,
		onSort,
		onFilter,
		onGroup,
		onHide,
		onClose,
		label = undefined,
		onRename = undefined,
		onMoveLeft = undefined,
		onMoveRight = undefined
	}: {
		columnName: string;
		isOpen?: boolean;
		sorting?: SortConfig[];
		canSort?: boolean;
		canFilter?: boolean;
		canGroup?: boolean;
		onSort: (columnName: string, direction: 'asc' | 'desc') => void;
		onFilter: (columnName: string) => void;
		onGroup: (columnName: string) => void;
		onHide: (columnName: string) => void;
		onClose: () => void;
		/** Column label, for the menu's accessible name. */
		label?: string;
		/** Keyboard alternatives to double-click rename and drag/resize (#59). */
		onRename?: ((columnName: string) => void) | undefined;
		onMoveLeft?: ((columnName: string) => void) | undefined;
		onMoveRight?: ((columnName: string) => void) | undefined;
	} = $props();

	let menuElement = $state<HTMLElement>(undefined!);

	// Current sort direction for this column
	let currentSort = $derived.by(() => {
		const s = sorting.find((s) => s.column === columnName);
		return s?.direction ?? null;
	});

	function handleSortAsc() {
		onSort(columnName, 'asc');
		onClose();
	}

	function handleSortDesc() {
		onSort(columnName, 'desc');
		onClose();
	}

	function handleFilter() {
		onFilter(columnName);
		onClose();
	}

	function handleGroup() {
		onGroup(columnName);
		onClose();
	}

	function handleHideColumn() {
		onHide(columnName);
		onClose();
	}

	function run(action: ((name: string) => void) | undefined) {
		onClose();
		action?.(columnName);
	}

	function handleClickOutside(event: MouseEvent) {
		if (menuElement && !menuElement.contains(event.target as Node)) {
			onClose();
		}
	}


	// Listeners are added a tick after opening, so the click that opened the
	// menu doesn't immediately close it. The cleanup cancels that timer, so
	// closing or unmounting before it fires can't leave listeners behind (#50).
	$effect(() => {
		if (!isOpen) return;
		const timer = setTimeout(() => {
			document.addEventListener('mousedown', handleClickOutside);
		}, 0);
		// Focus moves into the menu, and back to the trigger on close (#59)
		const restoreFocus = menuElement ? openMenuFocus(menuElement) : () => {};
		return () => {
			clearTimeout(timer);
			document.removeEventListener('mousedown', handleClickOutside);
			restoreFocus();
		};
	});
</script>

{#if isOpen}
	<div
		class="column-menu"
		bind:this={menuElement}
		role="menu"
		tabindex="-1"
		aria-label={`${label ?? columnName} column`}
		onkeydown={(e) => handleMenuKeydown(e, menuElement, onClose)}
	>
		{#if canSort}
			<button
				class="menu-item"
				class:active={currentSort === 'asc'}
				onclick={handleSortAsc}
				role="menuitemradio"
				aria-checked={currentSort === 'asc'}
				type="button"
			>
				<svg class="menu-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
					<path
						d="M8 12V4M8 4L5 7M8 4L11 7"
						stroke="currentColor"
						stroke-width="1.5"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
				<span>Sort A → Z</span>
				{#if currentSort === 'asc'}
					<span class="check-icon">✓</span>
				{/if}
			</button>

			<button
				class="menu-item"
				class:active={currentSort === 'desc'}
				onclick={handleSortDesc}
				role="menuitemradio"
				aria-checked={currentSort === 'desc'}
				type="button"
			>
				<svg class="menu-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
					<path
						d="M8 4V12M8 12L11 9M8 12L5 9"
						stroke="currentColor"
						stroke-width="1.5"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
				<span>Sort Z → A</span>
				{#if currentSort === 'desc'}
					<span class="check-icon">✓</span>
				{/if}
			</button>

			<div class="menu-divider" role="separator"></div>
		{/if}

		{#if canFilter}
			<button class="menu-item" onclick={handleFilter} role="menuitem" type="button">
				<svg class="menu-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
					<path
						d="M2 3h12M4 6h8M6 9h4M7 12h2"
						stroke="currentColor"
						stroke-width="1.5"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
				<span>Filter by this field</span>
			</button>

			<div class="menu-divider" role="separator"></div>
		{/if}

		{#if canGroup}
			<button class="menu-item" onclick={handleGroup} role="menuitem" type="button">
				<svg class="menu-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
					<path
						d="M2 4h12M4 8h8M6 12h4"
						stroke="currentColor"
						stroke-width="1.5"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
				<span>Group by this field</span>
			</button>

			<div class="menu-divider" role="separator"></div>
		{/if}

		{#if onRename}
			<button class="menu-item" onclick={() => run(onRename)} role="menuitem" type="button">
				<span class="menu-icon" aria-hidden="true">✎</span>
				<span>Rename</span>
			</button>
		{/if}
		{#if onMoveLeft}
			<button class="menu-item" onclick={() => run(onMoveLeft)} role="menuitem" type="button">
				<span class="menu-icon" aria-hidden="true">←</span>
				<span>Move left</span>
			</button>
		{/if}
		{#if onMoveRight}
			<button class="menu-item" onclick={() => run(onMoveRight)} role="menuitem" type="button">
				<span class="menu-icon" aria-hidden="true">→</span>
				<span>Move right</span>
			</button>
		{/if}
		{#if onRename || onMoveLeft || onMoveRight}
			<div class="menu-divider" role="separator"></div>
		{/if}
		<button class="menu-item" onclick={handleHideColumn} role="menuitem" type="button">
			<svg class="menu-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
				<path
					d="M2 8C2 8 4.5 3 8 3C11.5 3 14 8 14 8C14 8 11.5 13 8 13C4.5 13 2 8 2 8Z"
					stroke="currentColor"
					stroke-width="1.5"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
				<circle cx="8" cy="8" r="2" stroke="currentColor" stroke-width="1.5" />
				<line x1="2" y1="2" x2="14" y2="14" stroke="currentColor" stroke-width="1.5" />
			</svg>
			<span>Hide field</span>
		</button>
	</div>
{/if}

<style>
	.column-menu {
		position: absolute;
		top: 100%;
		right: 0;
		margin-top: 0.25rem;
		min-width: 12rem;
		background: var(--gl-bg, #fff);
		border: 1px solid rgba(0, 0, 0, 0.1);
		border-radius: 0.375rem;
		box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
		padding: 0.25rem;
		z-index: 50;
	}

	.menu-item {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		width: 100%;
		padding: 0.5rem 0.75rem;
		border: none;
		background: transparent;
		text-align: left;
		font-size: 0.875rem;
		cursor: pointer;
		border-radius: 0.25rem;
		transition: background-color 0.15s;
		color: var(--gl-text-secondary, #495057);
		position: relative;
	}

	.menu-item:hover {
		background-color: var(--gl-bg-muted, #f1f3f5);
	}

	.menu-item.active {
		background-color: var(--gl-accent-soft, #edf2ff);
		color: var(--gl-accent-hover, #3b5bdb);
	}

	.menu-item.active:hover {
		background-color: var(--gl-accent-soft, #edf2ff);
	}

	span.menu-icon {
		display: inline-flex;
		justify-content: center;
		width: 16px;
	}

	.menu-item:focus-visible {
		outline: 2px solid var(--gl-focus-ring, rgba(76, 110, 245, 0.25));
		outline-offset: -2px;
		background: var(--gl-bg-muted, #f1f3f5);
	}

	.menu-icon {
		flex-shrink: 0;
		color: var(--gl-text-muted, #6b7280);
	}

	.menu-item:hover .menu-icon {
		color: var(--gl-text-secondary, #495057);
	}

	.menu-item.active .menu-icon {
		color: var(--gl-accent, #4c6ef5);
	}

	.check-icon {
		margin-left: auto;
		color: var(--gl-accent, #4c6ef5);
		font-weight: bold;
		font-size: 1rem;
	}

	.menu-divider {
		height: 1px;
		background-color: var(--gl-bg-emphasis, #e9ecef);
		margin: 0.25rem 0;
	}
</style>
