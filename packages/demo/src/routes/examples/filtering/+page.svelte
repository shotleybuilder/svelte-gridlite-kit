<!--
  Filtering Example
  =================
  Focused demo: FilterBar with pre-set filters and programmatic filter control.
  Shows AND/OR logic, default filters, and context menu filtering.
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

	let db: PGliteWithLive | null = $state(null);
	let adapter: QueryAdapter | null = $state(null);
	let ready = $state(false);
	let grid: GridLite;

	const departments = ['Engineering', 'Marketing', 'Sales', 'Finance', 'HR'];

	onMount(async () => {
		db = new PGlite({ extensions: { live } }) as PGliteWithLive;

		await db.exec(`
			CREATE TABLE employees (
				id SERIAL PRIMARY KEY,
				name TEXT NOT NULL,
				department TEXT NOT NULL,
				salary NUMERIC(10,2) NOT NULL,
				active BOOLEAN DEFAULT true
			)
		`);

		const values: string[] = [];
		const names = [
			'Alice',
			'Bob',
			'Charlie',
			'Diana',
			'Eve',
			'Frank',
			'Grace',
			'Henry',
			'Iris',
			'Jack',
			'Karen',
			'Leo',
			'Mia',
			'Nathan',
			'Olivia',
			'Paul',
			'Quinn',
			'Rachel',
			'Sam',
			'Tina'
		];
		for (let i = 0; i < 40; i++) {
			const name = names[i % names.length] + ' ' + (i + 1);
			const dept = departments[i % departments.length];
			const salary = 50000 + Math.floor(Math.random() * 80000);
			const active = Math.random() > 0.2;
			values.push(`('${name}', '${dept}', ${salary}, ${active})`);
		}
		await db.exec(
			`INSERT INTO employees (name, department, salary, active) VALUES ${values.join(',')}`
		);
		adapter = createPGLiteAdapter({ db, table: 'employees' });
		ready = true;
	});

	// Programmatic filter controls
	function filterDepartment(dept: string) {
		grid.setFilters([{ id: 'dept', field: 'department', operator: 'equals', value: dept }], 'and');
	}

	function filterHighSalary() {
		grid.setFilters(
			[{ id: 'sal', field: 'salary', operator: 'greater_than', value: 80000 }],
			'and'
		);
	}

	function filterCombined() {
		grid.setFilters(
			[
				{ id: 'dept', field: 'department', operator: 'equals', value: 'Engineering' },
				{ id: 'sal', field: 'salary', operator: 'greater_than', value: 60000 }
			],
			'and'
		);
	}

	function clearFilters() {
		grid.setFilters([]);
	}
</script>

<main>
	<h1>Filtering Example</h1>
	<p>
		FilterBar with 14+ operators. Right-click cells for context menu filters. Use buttons below for
		programmatic control.
	</p>

	{#if ready && adapter}
		<!-- Programmatic filter buttons -->
		<div class="buttons">
			{#each departments as dept}
				<button onclick={() => filterDepartment(dept)}>{dept}</button>
			{/each}
			<button onclick={filterHighSalary}>Salary &gt; $80k</button>
			<button onclick={filterCombined}>Engineering + &gt;$60k</button>
			<button class="clear" onclick={clearFilters}>Clear All</button>
		</div>

		<GridLite
			bind:this={grid}
			{adapter}
			config={{
				id: 'filter-demo',
				columns: [
					{ name: 'id', label: 'ID' },
					{ name: 'name', label: 'Name' },
					{ name: 'department', label: 'Department' },
					{
						name: 'salary',
						label: 'Salary',
						format: (v) => (v ? `$${Number(v).toLocaleString()}` : '')
					},
					{ name: 'active', label: 'Active', format: (v) => (v ? 'Yes' : 'No') }
				],
				pagination: { pageSize: 20 }
			}}
			features={{
				filtering: true,
				sorting: true,
				pagination: true,
				globalSearch: true
			}}
		/>
	{:else}
		<p>Loading...</p>
	{/if}
</main>

<style>
	main {
		max-width: 1000px;
		margin: 0 auto;
		padding: 24px;
	}
	h1 {
		margin: 0 0 4px;
		font-size: 1.5rem;
	}
	p {
		margin: 0 0 12px;
		color: #666;
	}
	.buttons {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		margin-bottom: 12px;
	}
	.buttons button {
		padding: 6px 12px;
		border: 1px solid #d1d5db;
		border-radius: 4px;
		background: #fff;
		cursor: pointer;
		font-size: 13px;
	}
	.buttons button:hover {
		background: #f1f3f5;
	}
	.buttons .clear {
		color: #dc3545;
		border-color: #dc3545;
	}
</style>
