<script lang="ts">
	// The quick entry: one field to write or dictate in, "Understood" with what the parser
	// took from it, row by row, and Save. A tap on a row fixes it (EntryForm). Saved at once on this phone and
	// sent when there's a network (the outbox). The time from + to Save is kept on this device for
	// /dijagnostika (a median under 5 s).
	import { parse } from '#lib/calendar';
	import { recordEntry } from '#lib/entry-timer.ts';
	import { language, t } from '#lib/i18n';
	import { createEvent } from '#lib/store/actions.ts';
	import { calendar } from '#lib/store/app.ts';
	import Button from '#lib/ui/Button.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import {
		draftOf,
		draftProblem,
		fieldsOfDraft,
		withLocks,
		type Draft,
		type RowKey
	} from '#lib/views/entry.ts';
	import EntryForm from './EntryForm.svelte';
	import { clock, say } from './ui.svelte.ts';

	let { open = $bindable(false), opener }: { open?: boolean; opener?: HTMLElement | null } =
		$props();

	let text = $state('');
	let locks = $state<Partial<Draft>>({});
	let locked = $state<RowKey[]>([]);
	let saving = $state(false);
	let openedAt = 0;

	const members = $derived(calendar.members);
	const parsed = $derived(parse(text, clock.now.toPlainDateTime(), members, language));
	const draft = $derived(withLocks(draftOf(parsed), locks));
	const problem = $derived(draftProblem(draft));
	const started = $derived(text.trim().length > 0 || locked.length > 0);

	$effect(() => {
		if (!open) return;
		text = '';
		locks = {};
		locked = [];
		openedAt = performance.now();
	});

	function fix(row: RowKey, patch: Partial<Draft>) {
		locks = { ...locks, ...patch };
		if (!locked.includes(row)) locked = [...locked, row];
	}

	async function save() {
		if (problem || saving) return;
		saving = true;
		try {
			await createEvent(fieldsOfDraft(draft));
			recordEntry(performance.now() - openedAt);
			open = false;
			say(calendar.isOffline ? t.entry.queued : t.entry.saved);
		} finally {
			saving = false;
		}
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			void save();
		}
	}
</script>

<Sheet bind:open title={t.entry.title} {opener}>
	<label class="block">
		<span class="mb-1.5 block fs-13 font-medium text-ink-muted">{t.entry.label}</span>
		<!-- svelte-ignore a11y_autofocus: the sheet exists to type into; the keyboard should be up at once. -->
		<textarea
			bind:value={text}
			rows="2"
			autofocus
			autocomplete="off"
			enterkeyhint="done"
			class="block w-full resize-none rounded-card border-[1.5px] border-ink bg-surface-raised px-4 py-3 fs-17 leading-snug text-ink outline-none"
			{onkeydown}
			data-entry-text></textarea>
	</label>

	{#if started}
		<h3 class="mt-5 mb-2 fs-15 font-semibold">{t.entry.understood}</h3>
		<EntryForm
			{draft}
			guesses={parsed.guesses}
			locked={new Set(locked)}
			{members}
			today={clock.today}
			onfix={fix}
		/>
		<p class="mt-3 fs-14 text-ink-muted">{t.entry.tapToFix}</p>
	{:else}
		<p class="mt-4 fs-14 leading-relaxed text-ink-muted">{t.entry.examples}</p>
	{/if}

	<div class="mt-5 grid">
		<Button size="cta" disabled={!started || problem !== null || saving} onclick={save}>
			{t.actions.save}
		</Button>
	</div>
</Sheet>
