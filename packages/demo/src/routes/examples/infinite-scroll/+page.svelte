<!--
  Infinite Scroll Example (#64)
  =============================
  100,000 rows behind one scrollbar. Only the rows near the viewport are fetched
  (100-row blocks, each a live paged query) and rendered.

  - features.pagination: 'scroll' — needs config.rowKey
  - The grid scrolls inside its own viewport (--gl-scroll-height, default 70vh)
  - Edits show live in the rows on screen; the count follows inserts and deletes
  - Index the columns you sort by: a deep OFFSET on an unindexed sort is slower
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { PGlite } from '@electric-sql/pglite';
	import { live } from '@electric-sql/pglite/live';
	import { GridLite } from '@shotleybuilder/svelte-gridlite-kit';
	import type { QueryAdapter } from '@shotleybuilder/svelte-gridlite-kit';
	import '@shotleybuilder/svelte-gridlite-kit/styles';
	import {
		createPGLiteAdapter,
		type PGliteWithLive
	} from '@shotleybuilder/gridlite-adapter-pglite';

	const ROWS = 100_000;
	let db: PGliteWithLive | null = null;
	let adapter: QueryAdapter | null = $state(null);
	let seeded = $state(0);
	let dark = $state(false);

	onMount(() => {
		(async () => {
			const t = performance.now();
			db = new PGlite({ extensions: { live } }) as PGliteWithLive;
			await db.exec(`
				CREATE TABLE orders (
					id INTEGER PRIMARY KEY,
					customer TEXT NOT NULL,
					status TEXT NOT NULL,
					amount NUMERIC(10, 2) NOT NULL,
					placed DATE NOT NULL
				);
				INSERT INTO orders
				SELECT g,
					(ARRAY['Ann','Ben','Cara','Dev','Eli','Fay','Gus'])[1 + g % 7] || ' ' || (g % 997),
					(ARRAY['open','shipped','paused','returned'])[1 + g % 4],
					((g * 37) % 100000) / 100.0,
					DATE '2020-01-01' + (g % 2000)
				FROM generate_series(1, ${ROWS}) g;
				CREATE INDEX ON orders (status, id);
				CREATE INDEX ON orders (customer, id);
				CREATE INDEX ON orders (amount, id);
			`);
			seeded = Math.round(performance.now() - t);
			adapter = createPGLiteAdapter({ db, table: 'orders' });
		})();
		return () => db?.close();
	});

	// Live edits: the rows on screen follow them, and so does the row count
	async function bumpFirst() {
		await db?.query(`UPDATE orders SET amount = amount + 1 WHERE id = 1`);
	}
	async function addOrder() {
		await db?.query(
			`INSERT INTO orders SELECT COALESCE(MAX(id), 0) + 1, 'New customer', 'open', 1, CURRENT_DATE FROM orders`
		);
	}
	async function deleteLast() {
		await db?.query(`DELETE FROM orders WHERE id = (SELECT MAX(id) FROM orders)`);
	}
</script>

<main>
	<h1>Infinite Scroll Example</h1>
	<p>
		{ROWS.toLocaleString()} orders in PGLite{seeded ? ` (seeded in ${seeded} ms)` : ''}. Scroll,
		sort or filter: only the rows near the viewport are fetched and rendered.
	</p>
	<p class="actions">
		<button type="button" onclick={bumpFirst}>Add 1 to order 1</button>
		<button type="button" onclick={addOrder}>Add an order</button>
		<button type="button" onclick={deleteLast}>Delete the last order</button>
		<label><input type="checkbox" bind:checked={dark} /> Dark</label>
	</p>

	{#if adapter}
		<GridLite
			{adapter}
			theme={dark ? 'dark' : undefined}
			config={{
				id: 'infinite-scroll',
				rowKey: 'id',
				columns: [
					{ name: 'id', label: 'Order', width: 100 },
					{ name: 'customer', label: 'Customer', width: 220 },
					{ name: 'status', label: 'Status', width: 140 },
					{
						name: 'amount',
						label: 'Amount',
						width: 140,
						format: (v) => `£${Number(v).toFixed(2)}`
					},
					{ name: 'placed', label: 'Placed', width: 140 }
				]
			}}
			features={{
				pagination: 'scroll',
				filtering: true,
				sorting: true,
				globalSearch: true,
				columnResizing: true,
				rowDetail: true,
				rowDetailMode: 'panel'
			}}
		/>
	{:else}
		<p>Seeding {ROWS.toLocaleString()} rows...</p>
	{/if}
</main>

<style>
	main {
		max-width: 1100px;
		margin: 0 auto;
		padding: 24px 16px;
	}
	h1 {
		margin: 0 0 4px;
		font-size: 1.5rem;
	}
	p {
		margin: 0 0 12px;
		color: #666;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}
</style>
