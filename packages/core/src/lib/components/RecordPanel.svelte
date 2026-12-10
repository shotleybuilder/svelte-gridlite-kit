<script lang="ts">
	/**
	 * RecordPanel — non-modal row detail beside the grid (#65): Airtable's
	 * "expanded record", the back of the card.
	 *
	 * Unlike RowDetailModal it traps nothing: the grid stays usable, there is
	 * no backdrop or scroll lock. Escape closes; Alt+ArrowUp/ArrowDown move to
	 * the previous/next row. GridLite owns which row is open and where focus
	 * returns on close.
	 */
	import type { Snippet } from 'svelte';

	let {
		label = 'Row details',
		hasPrev = false,
		hasNext = false,
		onClose,
		onPrev = undefined,
		onNext = undefined,
		element = $bindable(null),
		children
	}: {
		/** Accessible name of the panel, also shown in its header. */
		label?: string;
		hasPrev?: boolean;
		hasNext?: boolean;
		onClose: () => void;
		onPrev?: (() => void) | undefined;
		onNext?: (() => void) | undefined;
		/** The panel element, so GridLite can move focus into it. */
		element?: HTMLElement | null;
		children?: Snippet;
	} = $props();

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			onClose();
		} else if (event.altKey && event.key === 'ArrowUp') {
			event.preventDefault();
			if (hasPrev) onPrev?.();
		} else if (event.altKey && event.key === 'ArrowDown') {
			event.preventDefault();
			if (hasNext) onNext?.();
		}
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside
	class="gridlite-record-panel"
	aria-label={label}
	tabindex="-1"
	bind:this={element}
	onkeydown={handleKeydown}
>
	<div class="gridlite-record-panel-header">
		<span class="gridlite-record-panel-title">{label}</span>
		<div class="gridlite-record-panel-actions">
			<button
				type="button"
				class="gridlite-record-panel-btn"
				onclick={() => onPrev?.()}
				disabled={!hasPrev}
				aria-label="Previous row"
				title="Previous row (Alt+↑)"
			>
				<svg
					width="16"
					height="16"
					fill="none"
					stroke="currentColor"
					viewBox="0 0 24 24"
					aria-hidden="true"
				>
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7" />
				</svg>
			</button>
			<button
				type="button"
				class="gridlite-record-panel-btn"
				onclick={() => onNext?.()}
				disabled={!hasNext}
				aria-label="Next row"
				title="Next row (Alt+↓)"
			>
				<svg
					width="16"
					height="16"
					fill="none"
					stroke="currentColor"
					viewBox="0 0 24 24"
					aria-hidden="true"
				>
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M19 9l-7 7-7-7"
					/>
				</svg>
			</button>
			<button
				type="button"
				class="gridlite-record-panel-btn"
				onclick={onClose}
				aria-label="Close"
				title="Close (Esc)"
			>
				<svg
					width="16"
					height="16"
					fill="none"
					stroke="currentColor"
					viewBox="0 0 24 24"
					aria-hidden="true"
				>
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M6 18L18 6M6 6l12 12"
					/>
				</svg>
			</button>
		</div>
	</div>
	<div class="gridlite-record-panel-body">
		{@render children?.()}
	</div>
</aside>

<style>
	.gridlite-record-panel {
		box-sizing: border-box;
		background: var(--gl-bg, #fff);
		border: 1px solid var(--gl-border, #dee2e6);
		border-radius: 0.5rem;
		color: var(--gl-text, #1a1a1a);
		display: flex;
		flex-direction: column;
		outline: none;
	}

	.gridlite-record-panel:focus-visible {
		box-shadow: 0 0 0 3px var(--gl-focus-ring, rgba(76, 110, 245, 0.25));
	}

	.gridlite-record-panel-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--gl-border, #dee2e6);
		background: var(--gl-bg-subtle, #f8f9fa);
		border-radius: 0.5rem 0.5rem 0 0;
		position: sticky;
		top: 0;
		z-index: 1;
	}

	.gridlite-record-panel-title {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--gl-text-muted, #6b7280);
	}

	.gridlite-record-panel-actions {
		display: flex;
		gap: 0.25rem;
	}

	.gridlite-record-panel-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.75rem;
		height: 1.75rem;
		border: 1px solid transparent;
		border-radius: 0.375rem;
		background: none;
		color: var(--gl-text-secondary, #495057);
		cursor: pointer;
	}

	.gridlite-record-panel-btn:hover:not(:disabled) {
		background: var(--gl-bg-muted, #f1f3f5);
	}

	.gridlite-record-panel-btn:focus-visible {
		outline: 2px solid var(--gl-accent, #4c6ef5);
		outline-offset: 1px;
	}

	.gridlite-record-panel-btn:disabled {
		color: var(--gl-text-subtle, #9ca3af);
		cursor: default;
	}

	.gridlite-record-panel-body {
		padding: 0.75rem;
	}
</style>
