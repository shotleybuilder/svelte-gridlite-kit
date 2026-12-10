<!--
  Record Panel Example (#65)
  ==========================
  A work queue: the grid shows a few columns, the panel beside it shows the
  whole ticket plus a form ("the back of the card").

  - features.rowDetailMode: 'panel' — non-modal, the grid stays usable
  - config.rowKey — the open row is tracked by id across sorts, filters and live updates
  - bind:detailRowId — deep link with ?ticket=<id>
  - canChangeDetail — confirm before leaving a half-filled form
  - onDetailChange — 'left-view' when resolving takes the ticket out of the queue
  - --gl-panel-top — the panel sticks below this page's sticky header
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { PGlite } from '@electric-sql/pglite';
	import { live } from '@electric-sql/pglite/live';
	import { GridLite } from '@shotleybuilder/svelte-gridlite-kit';
	import type { QueryAdapter, DetailChangeEvent } from '@shotleybuilder/svelte-gridlite-kit';
	import '@shotleybuilder/svelte-gridlite-kit/styles';
	import {
		createPGLiteAdapter,
		type PGliteWithLive
	} from '@shotleybuilder/gridlite-adapter-pglite';

	let db: PGliteWithLive | null = null;
	let adapter: QueryAdapter | null = $state(null);
	let dark = $state(false);

	// Deep link: ?ticket=12 opens ticket 12. Read before the URL sync below runs
	let detailRowId: string | null = $state(new URL(location.href).searchParams.get('ticket'));
	let note = $state('');
	let leftQueue = $state(false);
	let log: string[] = $state([]);

	const subjects = [
		'Login fails',
		'Export is slow',
		'Wrong totals',
		'Page blank',
		'Email bounced',
		'Upload stuck'
	];
	const people = ['Ann', 'Ben', 'Cara', 'Dev', 'Eli'];

	onMount(() => {
		(async () => {
			db = new PGlite({ extensions: { live } }) as PGliteWithLive;
			await db.exec(`
				CREATE TABLE tickets (
					id INTEGER PRIMARY KEY,
					subject TEXT NOT NULL,
					customer TEXT NOT NULL,
					priority TEXT NOT NULL,
					status TEXT NOT NULL,
					opened DATE NOT NULL,
					description TEXT NOT NULL,
					resolution TEXT
				)
			`);
			const values: string[] = [];
			for (let i = 1; i <= 60; i++) {
				const subject = subjects[i % subjects.length];
				values.push(
					`(${i}, '${subject} #${i}', '${people[i % people.length]}', '${['low', 'normal', 'high'][i % 3]}', 'open', DATE '2026-11-01' + ${i}, '${subject}: the customer reports it since the last release. Steps, logs and a screenshot are attached to ticket ${i}.', NULL)`
				);
			}
			await db.exec(`INSERT INTO tickets VALUES ${values.join(',')}`);
			// The queue: open tickets only, so resolving one takes it out
			const next = createPGLiteAdapter({
				db,
				query: `SELECT * FROM tickets WHERE status = 'open'`
			});
			await next.init();
			adapter = next;
		})();
		return () => db?.close();
	});

	// Keep the URL in step with the open ticket
	$effect(() => {
		const url = new URL(location.href);
		if (detailRowId) url.searchParams.set('ticket', detailRowId);
		else url.searchParams.delete('ticket');
		if (url.href !== location.href) replaceState(url, {});
	});

	function onDetailChange(e: DetailChangeEvent) {
		log = [`${e.reason} ${e.id ?? ''}`, ...log].slice(0, 6);
		if (e.reason === 'left-view') leftQueue = true;
		else {
			leftQueue = false;
			if (e.reason !== 'close') note = '';
		}
	}

	// Unsaved work: don't lose a half-written note without asking
	function canChangeDetail(): boolean {
		return !note.trim() || confirm('Discard the unsaved note?');
	}

	async function resolve(id: unknown) {
		await db!.query(`UPDATE tickets SET status = 'resolved', resolution = $1 WHERE id = $2`, [
			note,
			id
		]);
		note = '';
	}
</script>

<header class="app-header">Support queue · sticky app header</header>

<main class:dark>
	<h1>Record Panel Example</h1>
	<p>
		Click a ticket, or focus a cell and press Enter. Alt+↑/↓ moves between tickets, Esc closes. The
		grid shows four columns; the panel shows the whole ticket. Resolving a ticket takes it out of
		the queue.
	</p>
	<label class="toggle"><input type="checkbox" bind:checked={dark} /> Dark</label>
	<span class="log">Events: {log.join(' · ') || '—'}</span>

	{#if adapter}
		<div class="grid-wrap" class:gridlite-dark={dark}>
			<GridLite
				{adapter}
				bind:detailRowId
				detailLabel="Ticket"
				{onDetailChange}
				{canChangeDetail}
				theme={dark ? 'dark' : undefined}
				config={{
					id: 'record-panel-demo',
					rowKey: 'id',
					columns: [
						{ name: 'id', label: '#' },
						{ name: 'subject', label: 'Subject' },
						{ name: 'customer', label: 'Customer' },
						{ name: 'priority', label: 'Priority' }
					],
					defaultVisibleColumns: ['id', 'subject', 'customer', 'priority'],
					pagination: { pageSize: 25 }
				}}
				features={{
					rowDetail: true,
					rowDetailMode: 'panel',
					sorting: true,
					filtering: true,
					globalSearch: true,
					pagination: true
				}}
			>
				{#snippet rowDetail({ row, id })}
					{#if row}
						<h2 class="ticket-title">{row.subject}</h2>
						<p class="meta">
							#{id} · {row.customer} · {row.priority} priority · opened {String(row.opened).slice(
								0,
								10
							)}
						</p>
						<p>{row.description}</p>
						{#if leftQueue}
							<p class="done" role="status">Resolved: this ticket has left the queue.</p>
						{:else}
							<label class="field">
								Resolution note
								<textarea rows="3" bind:value={note}></textarea>
							</label>
							<button class="primary" onclick={() => resolve(row.id)}>Resolve</button>
						{/if}
					{:else}
						<p>Ticket {id} isn't in the queue on screen.</p>
					{/if}
				{/snippet}
			</GridLite>
		</div>
	{:else}
		<p>Loading...</p>
	{/if}
</main>

<style>
	.app-header {
		position: sticky;
		top: 0;
		z-index: 10;
		height: 48px;
		display: flex;
		align-items: center;
		padding: 0 24px;
		background: #212529;
		color: #fff;
		font-size: 14px;
	}
	main {
		max-width: 1200px;
		margin: 0 auto;
		padding: 24px;
	}
	main.dark {
		background: #101113;
		color: #e9ecef;
	}
	/* The panel sticks just below the 48px header */
	.grid-wrap {
		--gl-panel-top: 56px;
		margin-top: 12px;
	}
	h1 {
		margin: 0 0 4px;
		font-size: 1.5rem;
	}
	p {
		margin: 0 0 12px;
	}
	.toggle {
		margin-right: 16px;
		font-size: 13px;
	}
	.log {
		font-size: 12px;
		font-family: monospace;
		opacity: 0.75;
	}
	.ticket-title {
		margin: 0 0 4px;
		font-size: 1.1rem;
	}
	.meta {
		opacity: 0.7;
		font-size: 13px;
	}
	.field {
		display: block;
		font-size: 13px;
		margin-bottom: 8px;
	}
	.field textarea {
		display: block;
		width: 100%;
		margin-top: 4px;
		box-sizing: border-box;
	}
	.primary {
		padding: 6px 14px;
		border: 0;
		border-radius: 4px;
		background: #4c6ef5;
		color: #fff;
		cursor: pointer;
	}
	.done {
		color: #2f9e44;
		font-weight: 600;
	}
</style>
