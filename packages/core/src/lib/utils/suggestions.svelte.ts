/**
 * Value suggestions and numeric range hints for filter conditions (#50).
 *
 * Shared by FilterBar and FilterGroup, which previously each carried a copy of
 * this logic. Per-condition results live in SvelteMaps, so the template
 * re-renders when they arrive. (The old `$state(new Map())` plus self-assignment
 * never triggered an update under Svelte 5.)
 *
 * Results are keyed by condition id and tagged with the field they were
 * loaded for. A result that arrives after its condition switched to another
 * field is discarded.
 */
import { untrack } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import type { QueryAdapter } from '../adapter.js';

export type NumericRange = { min: number; max: number } | null;

export interface SuggestionTarget {
	id: string;
	field: string;
}

export class ConditionSuggestions {
	readonly #values = new SvelteMap<string, string[]>();
	readonly #ranges = new SvelteMap<string, NumericRange>();
	/** Field each condition's suggestions were (or are being) loaded for. Not reactive. */
	readonly #fields = new Map<string, string>();
	/** Per-column caches; promises, so concurrent conditions share one query. */
	#columnValues = new Map<string, Promise<string[]>>();
	#columnRanges = new Map<string, Promise<NumericRange>>();

	constructor(private readonly getAdapter: () => QueryAdapter) {}

	values(conditionId: string): string[] {
		return this.#values.get(conditionId) ?? [];
	}

	range(conditionId: string): NumericRange {
		return this.#ranges.get(conditionId) ?? null;
	}

	/**
	 * Load suggestions for every condition whose field is new or changed, and
	 * forget conditions that are gone. Safe to call from an `$effect`: only
	 * `targets` is read reactively.
	 */
	sync(targets: SuggestionTarget[]): void {
		untrack(() => {
			const live = new Set<string>();
			for (const { id, field } of targets) {
				if (!field) continue;
				live.add(id);
				if (this.#fields.get(id) !== field) void this.#load(id, field);
			}
			for (const id of [...this.#fields.keys()]) {
				if (!live.has(id)) this.forget(id);
			}
		});
	}

	forget(conditionId: string): void {
		this.#fields.delete(conditionId);
		this.#values.delete(conditionId);
		this.#ranges.delete(conditionId);
	}

	/** Drop everything, including the per-column caches (call after data changes). */
	invalidate(): void {
		this.#columnValues.clear();
		this.#columnRanges.clear();
		const loaded = [...this.#fields];
		this.#fields.clear();
		this.#values.clear();
		this.#ranges.clear();
		// Reload for conditions that are still on screen.
		for (const [id, field] of loaded) void this.#load(id, field);
	}

	async #load(conditionId: string, field: string): Promise<void> {
		this.#fields.set(conditionId, field);
		const [values, range] = await Promise.all([this.#distinct(field), this.#range(field)]);
		if (this.#fields.get(conditionId) !== field) return; // field changed or removed meanwhile
		this.#values.set(conditionId, values);
		this.#ranges.set(conditionId, range);
	}

	#distinct(column: string): Promise<string[]> {
		let p = this.#columnValues.get(column);
		if (!p) {
			p = this.getAdapter()
				.getDistinctValues(column)
				.catch(() => []);
			this.#columnValues.set(column, p);
		}
		return p;
	}

	#range(column: string): Promise<NumericRange> {
		let p = this.#columnRanges.get(column);
		if (!p) {
			p = this.getAdapter()
				.getNumericRange(column)
				.catch(() => null);
			this.#columnRanges.set(column, p);
		}
		return p;
	}
}
