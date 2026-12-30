<script lang="ts">
	// An occurrence's card: the same rows as the quick entry, who tapped Done (and a way
	// to take it back) or until when it's put off, and what to do: Done, Move to tomorrow, Edit, Delete. A repeating event asks which occurrences an edit or a
	// deletion is for ("Only this", "This and following", "All"; docs/calendar.md). Edits and deletions need the
	// network and say so; Done waits for it. The card closes itself once its occurrence is gone.
	import { instanceKey, type Instance } from '#lib/calendar';
	import { t } from '#lib/i18n';
	import {
		deleteOccurrence,
		moveTomorrow,
		saveEdit,
		undoDone,
		type Result
	} from '#lib/store/actions.ts';
	import { calendar } from '#lib/store/app.ts';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import {
		changesOf,
		draftOfInstance,
		draftProblem,
		rowsOf,
		scopesFor,
		type Draft,
		type Scope
	} from '#lib/views/entry.ts';
	import { backText, snoozedUntil } from '#lib/views/now.ts';
	import { doneByOccurrence, findInstance } from '#lib/views/status.ts';
	import { doneText } from '#lib/views/words.ts';
	import { answerDone } from './answer.ts';
	import { untrack } from 'svelte';
	import EntryForm from './EntryForm.svelte';
	import { clock, say, ui } from './ui.svelte.ts';

	const found = $derived(
		ui.detail
			? findInstance(calendar.events, calendar.overrides, ui.detail.eventId, ui.detail.occurrence)
			: null
	);
	// Kept while the sheet slides away, and while an edit moves it.
	let shown = $state<Instance | null>(null);
	let mode = $state<'view' | 'edit' | 'edit-scope' | 'delete-scope'>('view');
	let edited = $state<Draft | null>(null);
	let scopes = $state<Scope[]>([]);
	let notice = $state('');
	let busy = $state(false);
	let confirming = $state(false);

	$effect(() => {
		if (found) shown = found;
	});
	$effect(() => {
		if (ui.detail && !found && calendar.ready) ui.detail = null;
	});
	$effect(() => {
		void ui.detail?.eventId;
		void ui.detail?.occurrence;
		mode = 'view';
		notice = '';
		edited = null;
		// Held in the calendar, and what to do chosen there.
		const start = ui.detail?.start;
		untrack(() => {
			if (start === 'edit') startEdit();
			else if (start === 'delete') askDelete();
		});
	});

	const today = $derived(clock.today);
	const members = $derived(calendar.members);
	const draft = $derived(shown ? draftOfInstance(shown) : null);
	const rows = $derived(
		draft
			? rowsOf(draft, { guesses: [], locked: new Set(), today, members }).filter(
					(row) => row.key !== 'what'
				)
			: []
	);
	const done = $derived(
		shown ? doneByOccurrence(calendar.confirmations).get(instanceKey(shown)) : undefined
	);
	const snoozed = $derived(shown ? snoozedUntil(shown, calendar.confirmations, clock.now) : null);

	function close() {
		ui.detail = null;
	}

	async function run(action: () => Promise<Result>, after: () => void) {
		if (busy) return;
		busy = true;
		notice = '';
		try {
			const result = await action();
			if (result === 'offline') notice = t.detail.needsNetwork;
			else after();
		} finally {
			busy = false;
		}
	}

	function startEdit() {
		if (!draft) return;
		edited = { ...draft, members: [...draft.members] };
		notice = '';
		mode = 'edit';
	}

	function askDelete() {
		notice = '';
		if (shown?.event.repeat) {
			scopes = ['only', 'following', 'all'];
			mode = 'delete-scope';
		} else confirming = true;
	}

	function saveChanges() {
		if (!shown || !draft || !edited || draftProblem(edited)) return;
		const changes = changesOf(draft, edited);
		if (!changes.date && !changes.time && !changes.other) {
			mode = 'view';
			return;
		}
		if (!shown.event.repeat) return applyEdit(null);
		scopes = scopesFor(changes);
		if (!scopes.length) {
			notice = t.detail.oneThing;
			return;
		}
		mode = 'edit-scope';
	}

	function applyEdit(scope: Scope | null) {
		const instance = shown;
		const after = edited;
		if (!instance || !after) return;
		void run(
			() => saveEdit(instance, after, scope, calendar.overrides),
			() => {
				// Closed first: under an open sheet nobody would see or hear it.
				close();
				say(t.entry.saved);
			}
		);
	}

	function remove(scope: Scope | null) {
		const instance = shown;
		if (!instance) return;
		void run(() => deleteOccurrence(instance, scope), close);
	}

	function choose(scope: Scope) {
		if (mode === 'edit-scope') applyEdit(scope);
		else remove(scope);
	}
</script>

<Sheet
	bind:open={() => ui.detail !== null, (value) => !value && close()}
	title={shown?.event.title ?? ''}
>
	{#if shown && draft}
		{#if mode === 'view'}
			<ul class="flex flex-col gap-2">
				{#each rows as row (row.key)}
					<li
						class="flex min-h-[52px] items-center justify-between gap-3 rounded-row border border-line bg-surface-raised px-3.5 py-2"
					>
						<span class="shrink-0 fs-15 text-ink-muted">{row.label}</span>
						<span class="flex min-w-0 flex-col items-end text-right">
							<span class="fs-16 font-semibold break-words">{row.value}</span>
							{#each row.notes as note (note)}
								<span class="fs-13 text-ink-muted">{note}</span>
							{/each}
						</span>
					</li>
				{/each}
			</ul>
			{#if shown.moved}
				<p class="mt-2 fs-14 text-ink-muted">{t.detail.moved}</p>
			{/if}
			{#if done}
				<div class="mt-3 flex items-center justify-between gap-2">
					<p class="fs-15 font-semibold text-on" role="status">
						✓ {doneText(done, members, today)}
					</p>
					<Button variant="quiet" onclick={() => shown && void undoDone(shown)}>
						{t.reminder.undo}
					</Button>
				</div>
			{:else if snoozed !== null}
				<p class="mt-3 fs-15 text-ink-muted">
					{t.reminder.snoozed(backText(snoozed, clock.now))}
				</p>
			{/if}
			{#if notice}
				<div class="mt-3"><Notice tone="problem">{notice}</Notice></div>
			{/if}
			<div class="mt-5 grid gap-2">
				{#if !done}
					<Button
						size="cta"
						disabled={busy}
						onclick={() => {
							const instance = shown;
							close();
							if (instance) void answerDone(instance);
						}}
					>
						{t.detail.done}
					</Button>
				{/if}
				<Button
					variant="secondary"
					size="row"
					disabled={busy}
					onclick={() =>
						shown &&
						run(
							() => moveTomorrow(shown!, calendar.overrides),
							() => {
								close();
								say(t.entry.saved);
							}
						)}
				>
					{t.detail.tomorrow}
				</Button>
				<div class="grid grid-cols-2 gap-2">
					<Button variant="secondary" size="row" disabled={busy} onclick={startEdit}>
						{t.detail.edit}
					</Button>
					<Button variant="quiet" size="row" disabled={busy} onclick={askDelete}>
						{t.detail.delete}
					</Button>
				</div>
			</div>
		{:else if mode === 'edit' && edited}
			<EntryForm
				draft={edited}
				{members}
				{today}
				all
				onfix={(_, patch) => edited && (edited = { ...edited, ...patch })}
			/>
			{#if notice}
				<div class="mt-3"><Notice tone="problem">{notice}</Notice></div>
			{/if}
			<div class="mt-5 grid gap-2">
				<Button size="cta" disabled={busy || draftProblem(edited) !== null} onclick={saveChanges}>
					{t.actions.save}
				</Button>
				<Button variant="quiet" size="row" onclick={() => (mode = 'view')}>
					{t.actions.cancel}
				</Button>
			</div>
		{:else}
			<p class="mb-3 fs-17 font-semibold">
				{mode === 'edit-scope' ? t.detail.editWhich : t.detail.deleteWhich}
			</p>
			{#if notice}
				<div class="mb-3"><Notice tone="problem">{notice}</Notice></div>
			{/if}
			<div class="grid gap-2">
				{#each scopes as scope (scope)}
					<Button variant="secondary" size="row" disabled={busy} onclick={() => choose(scope)}>
						{t.detail.scopes[scope]}
					</Button>
				{/each}
				<Button
					variant="quiet"
					size="row"
					onclick={() => (mode = mode === 'edit-scope' ? 'edit' : 'view')}
				>
					{t.actions.cancel}
				</Button>
			</div>
		{/if}
	{/if}
</Sheet>

<ConfirmDialog
	bind:open={confirming}
	title={t.detail.deleteTitle}
	body={shown ? t.detail.deleteBody(shown.event.title) : ''}
	confirm={t.detail.delete}
	onconfirm={() => remove(null)}
/>
