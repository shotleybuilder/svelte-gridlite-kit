<!--
  Main Demo Page — svelte-gridlite-kit
  ======================================
  This page demonstrates every GridLite feature in a single interactive demo.
  Use the checkbox controls above the grid to toggle features on/off.

  For focused, single-feature examples, see:
    /examples/minimal       — Zero-config setup
    /examples/filtering     — FilterBar + programmatic filters
    /examples/grouping      — Hierarchical grouping with aggregations
    /examples/custom-cells  — Currency, date, boolean, rating formatters
    /examples/raw-query     — JOIN, aggregate, CTE queries via `query` prop
    /examples/record-panel  — Non-modal row detail beside the grid (#65)
    /examples/infinite-scroll — 100k rows behind one scrollbar (#64)
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { PGlite } from '@electric-sql/pglite';
	import { live } from '@electric-sql/pglite/live';
	import { GridLite } from '@shotleybuilder/svelte-gridlite-kit';
	import type { ToolbarLayout, QueryAdapter } from '@shotleybuilder/svelte-gridlite-kit';
	import '@shotleybuilder/svelte-gridlite-kit/styles';
	import {
		createPGLiteAdapter,
		type PGliteWithLive
	} from '@shotleybuilder/gridlite-adapter-pglite';

	// --- PGLite Instance ---
	// GridLite requires a PGlite instance with the `live` extension.
	// The `live` extension enables reactive queries that push updates to the UI.
	let db: PGliteWithLive | null = $state(null);
	let adapter: QueryAdapter | null = $state(null);
	let ready = $state(false);
	let initError: string | null = $state(null);

	// --- Component Reference ---
	// `bind:this` gives access to GridLite methods like setFilters(), setSorting() and applyConfig().
	// Live queries update the grid when the data changes; there is no refresh() to call.
	let gridRef: GridLite;

	// --- Feature Toggles ---
	// Each maps to a key in the `features` prop. Toggle to enable/disable at runtime.
	let pageSize = $state(10);
	let paginationEnabled = $state(true);
	let filteringEnabled = $state(true);
	let sortingEnabled = $state(true);
	let groupingEnabled = $state(true);
	let rowDetailEnabled = $state(true);
	let globalSearchEnabled = $state(true);
	let columnVisibilityEnabled = $state(true);
	let columnResizingEnabled = $state(true);
	let columnReorderingEnabled = $state(true);

	// --- Toolbar Layout ---
	// Controls how toolbar controls are arranged. See .claude/skills/styling/SKILL.md
	// Options: 'airtable' | 'excel' | 'shadcn' | 'aggrid'
	let selectedLayout: ToolbarLayout = $state('airtable');
	const layoutOptions: ToolbarLayout[] = ['airtable', 'excel', 'shadcn', 'aggrid'];

	// --- Seed Data Constants ---
	const departments = [
		'Engineering',
		'Marketing',
		'Sales',
		'Finance',
		'HR',
		'Operations',
		'Legal',
		'Support'
	];
	const statuses = ['Active', 'On Leave', 'Probation', 'Terminated'];

	onMount(async () => {
		try {
			// Create an in-memory PGLite instance with the live extension.
			// For persistent data, pass { dataDir: 'idb://my-db' } to use IndexedDB.
			db = new PGlite({ extensions: { live } }) as PGliteWithLive;

			// Create the demo table with a mix of column types:
			// TEXT, NUMERIC, DATE, BOOLEAN — each maps to different filter operators.
			await db.exec(`
				CREATE TABLE employees (
					id SERIAL PRIMARY KEY,
					name TEXT NOT NULL,
					email TEXT NOT NULL,
					department TEXT NOT NULL,
					title TEXT NOT NULL,
					salary NUMERIC(10, 2) NOT NULL,
					hire_date DATE NOT NULL,
					active BOOLEAN DEFAULT true,
					rating NUMERIC(2, 1),
					status TEXT DEFAULT 'Active',
					skills JSONB
				)
			`);

			// Seed 60 rows of realistic data.
			const firstNames = [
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
				'Tina',
				'Uma',
				'Victor',
				'Wendy',
				'Xavier',
				'Yuki',
				'Zara',
				'Aaron',
				'Bella',
				'Carlos',
				'Daphne'
			];
			const lastNames = [
				'Johnson',
				'Smith',
				'Brown',
				'Prince',
				'Wilson',
				'Miller',
				'Lee',
				'Ford',
				'Chang',
				'Ryan',
				'Davis',
				'Garcia',
				'Martinez',
				'Robinson',
				'Clark',
				'Lewis',
				'Walker',
				'Hall',
				'Allen',
				'Young'
			];
			const titles = [
				'Engineer',
				'Senior Engineer',
				'Lead Engineer',
				'Manager',
				'Analyst',
				'Coordinator',
				'Director',
				'Specialist',
				'Associate',
				'VP'
			];

			const allSkills = [
				'JavaScript',
				'TypeScript',
				'Python',
				'SQL',
				'React',
				'Svelte',
				'Go',
				'Rust',
				'Leadership',
				'Design'
			];

			const values: string[] = [];
			for (let i = 0; i < 60; i++) {
				const first = firstNames[i % firstNames.length];
				const last = lastNames[i % lastNames.length];
				const dept = departments[i % departments.length];
				const title = titles[i % titles.length];
				const salary = 55000 + Math.floor(Math.random() * 80000);
				const year = 2018 + Math.floor(Math.random() * 6);
				const month = String(1 + Math.floor(Math.random() * 12)).padStart(2, '0');
				const day = String(1 + Math.floor(Math.random() * 28)).padStart(2, '0');
				const active = Math.random() > 0.15;
				const rating = (3 + Math.random() * 2).toFixed(1);
				const status = statuses[Math.floor(Math.random() * statuses.length)];
				const email = `${first.toLowerCase()}.${last.toLowerCase()}@example.com`;

				// Build a JSONB multi-select: pick 2-4 random skills as { "Skill": true }
				const numSkills = 2 + Math.floor(Math.random() * 3);
				const shuffled = [...allSkills].sort(() => Math.random() - 0.5);
				const picked = shuffled.slice(0, numSkills);
				const skillsObj: Record<string, boolean> = {};
				for (const s of picked) skillsObj[s] = true;
				const skillsJson = JSON.stringify(skillsObj).replace(/'/g, "''");

				values.push(
					`('${first} ${last}', '${email}', '${dept}', '${title}', ${salary}, '${year}-${month}-${day}', ${active}, ${rating}, '${status}', '${skillsJson}')`
				);
			}

			await db.exec(`
				INSERT INTO employees (name, email, department, title, salary, hire_date, active, rating, status, skills)
				VALUES ${values.join(',\n')}
			`);

			adapter = createPGLiteAdapter({ db, table: 'employees' });
			ready = true;
		} catch (err) {
			initError = err instanceof Error ? err.message : String(err);
			console.error('PGLite initialization failed:', err);
		}
	});

	// --- Event Handlers ---
	// onRowClick receives the full row object when a user clicks a table row.
	function handleRowClick(row: Record<string, unknown>) {
		console.log('Row clicked:', row);
	}
</script>

<main>
	<h1>Employees Demo</h1>
	<p>
		60 rows, 11 columns (incl. JSONB skills). Right-click cells for context menu. Click column
		headers for sort/filter/group. Click rows for detail modal.
	</p>

	<!-- Feature Toggle Controls -->
	<div class="controls">
		<label>
			<input type="checkbox" bind:checked={paginationEnabled} />
			Pagination
		</label>

		<label>
			<input type="checkbox" bind:checked={filteringEnabled} />
			Filtering
		</label>

		<label>
			<input type="checkbox" bind:checked={sortingEnabled} />
			Sorting
		</label>

		<label>
			<input type="checkbox" bind:checked={groupingEnabled} />
			Grouping
		</label>

		<label>
			<input type="checkbox" bind:checked={rowDetailEnabled} />
			Row Detail
		</label>

		<label>
			<input type="checkbox" bind:checked={globalSearchEnabled} />
			Global Search
		</label>

		<label>
			<input type="checkbox" bind:checked={columnVisibilityEnabled} />
			Column Visibility
		</label>

		<label>
			<input type="checkbox" bind:checked={columnResizingEnabled} />
			Column Resizing
		</label>

		<label>
			<input type="checkbox" bind:checked={columnReorderingEnabled} />
			Column Reordering
		</label>

		<!-- Toolbar Layout Selector -->
		<label>
			Layout:
			<select bind:value={selectedLayout}>
				{#each layoutOptions as layout}
					<option value={layout}>{layout}</option>
				{/each}
			</select>
		</label>
	</div>

	{#if ready && adapter}
		<!--
			GridLite Component
			==================
			Required props:
			  - adapter: QueryAdapter instance (e.g. createPGLiteAdapter({ db, table }))

			Optional props:
			  - config: Column definitions, pagination settings, view ID
			  - features: Toggle individual features on/off
			  - toolbarLayout: Toolbar arrangement preset
			  - onRowClick: Callback when a row is clicked
			  - rowHeight: 'short' | 'medium' | 'tall' | 'extra_tall'
			  - columnSpacing: 'narrow' | 'normal' | 'wide'
			  - classNames: Custom CSS class overrides

			See .claude/skills/props-api/SKILL.md for the complete prop reference.
		-->
		<GridLite
			bind:this={gridRef}
			{adapter}
			toolbarLayout={selectedLayout}
			onRowClick={handleRowClick}
			config={{
				id: 'demo-employees',
				pagination: { pageSize },
				columns: [
					{ name: 'id', label: 'ID' },
					{ name: 'name', label: 'Name' },
					{ name: 'email', label: 'Email' },
					{ name: 'department', label: 'Department' },
					{ name: 'title', label: 'Title' },
					{ name: 'salary', label: 'Salary' },
					{ name: 'hire_date', label: 'Hire Date' },
					{ name: 'active', label: 'Active' },
					{ name: 'rating', label: 'Rating' },
					{ name: 'status', label: 'Status' }
				]
			}}
			features={{
				pagination: paginationEnabled,
				filtering: filteringEnabled,
				sorting: sortingEnabled,
				grouping: groupingEnabled,
				rowDetail: rowDetailEnabled,
				globalSearch: globalSearchEnabled,
				columnVisibility: columnVisibilityEnabled,
				columnResizing: columnResizingEnabled,
				columnReordering: columnReorderingEnabled
			}}
		/>
	{:else if initError}
		<p class="error">Error: {initError}</p>
	{:else}
		<p>Initializing PGLite...</p>
	{/if}
</main>

<style>
	main {
		max-width: 1200px;
		margin: 0 auto;
		padding: 24px;
	}

	h1 {
		margin: 0 0 4px 0;
		font-size: 1.5rem;
	}

	p {
		margin: 0 0 16px 0;
		color: #666;
	}

	.controls {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 12px 0;
		margin-bottom: 8px;
		flex-wrap: wrap;
	}

	label {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		color: #495057;
	}

	.error {
		color: #dc3545;
		background: #f8d7da;
		border: 1px solid #f5c6cb;
		border-radius: 4px;
		padding: 12px;
	}
</style>
