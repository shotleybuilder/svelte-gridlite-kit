<!--
  Persistence Example
  ===================
  PGLite backed by IndexedDB: the data and the grid's column layout (visibility,
  order, widths, labels) survive a reload. GridLite saves the layout through the
  adapter into _gridlite_* tables in the same database.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { PGlite } from '@electric-sql/pglite';
	import { live } from '@electric-sql/pglite/live';
	import { GridLite } from '@shotleybuilder/svelte-gridlite-kit';
	import '@shotleybuilder/svelte-gridlite-kit/styles';
	import {
		createPGLiteAdapter,
		type PGliteWithLive
	} from '@shotleybuilder/gridlite-adapter-pglite';
	import type { QueryAdapter } from '@shotleybuilder/svelte-gridlite-kit';

	const DATA_DIR = 'idb://gridlite-demo-persistence';

	let db: PGliteWithLive | null = null;
	let adapter: QueryAdapter | null = $state(null);

	onMount(async () => {
		db = (await PGlite.create(DATA_DIR, { extensions: { live } })) as PGliteWithLive;

		// Idempotent: the table and rows are created once, then reloads find them
		await db.exec(`
			CREATE TABLE IF NOT EXISTS projects (
				id INTEGER PRIMARY KEY,
				name TEXT NOT NULL,
				owner TEXT,
				status TEXT,
				budget NUMERIC(10, 2)
			)
		`);
		await db.exec(`
			INSERT INTO projects VALUES
			(1, 'Atlas', 'Ann', 'active', 120000),
			(2, 'Borealis', 'Ben', 'paused', 80000),
			(3, 'Cirrus', 'Cara', 'active', 45000),
			(4, 'Delta', 'Dev', 'done', 99000),
			(5, 'Ember', 'Eli', 'active', 61000)
			ON CONFLICT (id) DO NOTHING
		`);

		adapter = createPGLiteAdapter({ db, table: 'projects' });
	});

	async function reset() {
		await db?.close();
		indexedDB.deleteDatabase('/pglite/gridlite-demo-persistence');
		location.reload();
	}
</script>

<main>
	<h1>Persistence Example</h1>
	<p>
		Hide, move, resize or rename a column, then reload: the layout comes back from IndexedDB.
		<button type="button" onclick={reset}>Reset</button>
	</p>

	{#if adapter}
		<GridLite
			{adapter}
			config={{ id: 'persistence', rowKey: 'id' }}
			features={{ columnVisibility: true, columnResizing: true, columnReordering: true }}
		/>
	{:else}
		<p>Loading...</p>
	{/if}
</main>

<style>
	main {
		max-width: 900px;
		margin: 0 auto;
		padding: 24px;
	}
	h1 {
		margin: 0 0 4px;
		font-size: 1.5rem;
	}
	p {
		margin: 0 0 16px;
		color: #666;
	}
</style>
