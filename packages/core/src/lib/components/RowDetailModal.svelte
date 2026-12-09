<script lang="ts">
	/**
	 * RowDetailModal — Centered modal overlay for row detail view.
	 *
	 * Prev/next row navigation via arrow keys or buttons.
	 * Content provided via named slot.
	 * While open: Escape closes, arrow keys navigate (except inside form fields),
	 * Tab is trapped in the dialog, body scroll is locked, and focus returns to
	 * the previously focused element on close.
	 */

	import type { Snippet } from 'svelte';

	let {
		isOpen = false,
		hasPrev = false,
		hasNext = false,
		onClose,
		onPrev = undefined,
		onNext = undefined,
		label = 'Row details',
		children
	}: {
		isOpen?: boolean;
		hasPrev?: boolean;
		hasNext?: boolean;
		onClose: () => void;
		onPrev?: (() => void) | undefined;
		onNext?: (() => void) | undefined;
		/** Accessible name for the dialog. */
		label?: string;
		children?: Snippet;
	} = $props();

	let modalElement: HTMLElement | null = $state(null);

	function handleClose() {
		onClose();
	}

	function handlePrev() {
		if (hasPrev && onPrev) onPrev();
	}

	function handleNext() {
		if (hasNext && onNext) onNext();
	}

	function isEditable(target: EventTarget | null): boolean {
		const el = target as HTMLElement | null;
		return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
	}

	const FOCUSABLE =
		'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

	/** Keep Tab focus inside the dialog. */
	function trapTab(event: KeyboardEvent) {
		if (!modalElement) return;
		const items = [...modalElement.querySelectorAll<HTMLElement>(FOCUSABLE)];
		if (items.length === 0) {
			event.preventDefault();
			modalElement.focus();
			return;
		}
		const first = items[0];
		const last = items[items.length - 1];
		const active = document.activeElement;
		const inside = modalElement.contains(active);
		if (event.shiftKey && (active === first || active === modalElement || !inside)) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && (active === last || !inside)) {
			event.preventDefault();
			first.focus();
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
		} else if (event.key === 'Tab') {
			trapTab(event);
		} else if (isEditable(event.target)) {
			// Arrow keys belong to the field being edited.
			return;
		} else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
			event.preventDefault();
			handlePrev();
		} else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
			event.preventDefault();
			handleNext();
		}
	}

	function handleBackdropClick(event: MouseEvent) {
		if (event.target === event.currentTarget) {
			onClose();
		}
	}

	// Effects don't run during SSR, so no mounted flag is needed (#50). The
	// effect depends only on isOpen; the cleanup undoes everything on close
	// and on unmount.
	$effect(() => {
		if (!isOpen) return;
		const previouslyFocused = document.activeElement as HTMLElement | null;
		const previousOverflow = document.body.style.overflow;
		document.addEventListener('keydown', handleKeydown);
		document.body.style.overflow = 'hidden';
		const frame = requestAnimationFrame(() => modalElement?.focus());

		return () => {
			cancelAnimationFrame(frame);
			document.removeEventListener('keydown', handleKeydown);
			document.body.style.overflow = previousOverflow;
			if (previouslyFocused?.isConnected) previouslyFocused.focus();
		};
	});
</script>

{#if isOpen}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="row-detail-backdrop" onclick={handleBackdropClick}>
		<div
			class="row-detail-modal"
			bind:this={modalElement}
			role="dialog"
			aria-modal="true"
			aria-label={label}
			tabindex="-1"
		>
			<div class="row-detail-header">
				<div class="row-detail-nav">
					<button
						class="nav-btn"
						disabled={!hasPrev}
						onclick={handlePrev}
						aria-label="Previous row"
						title="Previous row"
					>
						<svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M15 19l-7-7 7-7"
							/>
						</svg>
					</button>
					<button
						class="nav-btn"
						disabled={!hasNext}
						onclick={handleNext}
						aria-label="Next row"
						title="Next row"
					>
						<svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M9 5l7 7-7 7"
							/>
						</svg>
					</button>
				</div>
				<button class="close-btn" onclick={handleClose} aria-label="Close" title="Close">
					<svg width="20" height="20" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M6 18L18 6M6 6l12 12"
						/>
					</svg>
				</button>
			</div>

			<div class="row-detail-body">
				{#if children}
					{@render children()}
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.row-detail-backdrop {
		position: fixed;
		inset: 0;
		z-index: 1000;
		background: rgba(0, 0, 0, 0.5);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.row-detail-modal {
		position: relative;
		background: var(--gl-bg, #fff);
		border-radius: 0.75rem;
		box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
		max-width: 48rem;
		width: calc(100% - 2rem);
		max-height: 80vh;
		display: flex;
		flex-direction: column;
		outline: none;
	}

	.row-detail-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.75rem 1rem;
		border-bottom: 1px solid var(--gl-border, #dee2e6);
		flex-shrink: 0;
	}

	.row-detail-nav {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	.nav-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.375rem;
		background: var(--gl-bg, #fff);
		border: 1px solid var(--gl-border-strong, #d1d5db);
		border-radius: 0.375rem;
		cursor: pointer;
		color: var(--gl-text-secondary, #495057);
		transition: background 0.15s;
	}

	.nav-btn:hover:not(:disabled) {
		background: var(--gl-bg-subtle, #f8f9fa);
	}

	.nav-btn:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.close-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.375rem;
		background: none;
		border: none;
		border-radius: 0.375rem;
		cursor: pointer;
		color: var(--gl-text-muted, #6b7280);
		transition: all 0.15s;
	}

	.close-btn:hover {
		background: var(--gl-bg-muted, #f1f3f5);
		color: var(--gl-text-secondary, #495057);
	}

	.row-detail-body {
		padding: 1.5rem;
		overflow-y: auto;
		flex: 1;
	}
</style>
