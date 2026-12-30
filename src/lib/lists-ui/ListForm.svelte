<script lang="ts">
	// A list, new or old: its name, written on the post-it it will be, the paper's colour, and the order of what's on
	// it. All three are the list's own, so everyone sees them. "Delete list" asks first: it goes for everyone.
	import { goto } from '$app/navigation';
	import { wide } from '#lib/calendar-ui/ui.svelte.ts';
	import { t } from '#lib/i18n';
	import { cleanText, maxListNameLength, nextPaper, type ListInput } from '#lib/lists.ts';
	import { calendar } from '#lib/store/app.ts';
	import { deleteList, saveList } from '#lib/store/lists.ts';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import Paper from '#lib/ui/Paper.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { idsInOrder, type ListView } from '#lib/views/lists.ts';
	import { learnRoute } from '#lib/views/route.ts';
	import { untrack } from 'svelte';
	import PaperPicker from './PaperPicker.svelte';
	import SortingPicker from './SortingPicker.svelte';

	let { list, onclose }: { list?: ListView; onclose: () => void } = $props();

	const live = () => calendar.lists.filter(({ deleted }) => !deleted);
	let name = $state(untrack(() => list?.name ?? ''));
	let color = $state(untrack(() => list?.color ?? nextPaper(live().map((other) => other.color))));
	let sorting = $state(untrack(() => list?.sorting ?? 'added'));
	let deleting = $state(false);
	const clean = $derived(cleanText(name));
	const trips = $derived(
		list ? learnRoute([...list.open, ...list.done, ...list.gone], Date.now()).trips : 0
	);

	async function onsubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!clean) return;
		const id = list?.id ?? crypto.randomUUID();
		onclose();
		const all = { name: clean, color, sorting };
		// Only what's new, so another phone's change of the rest at the same time stays.
		const changed: ListInput = {
			...(clean !== list?.name && { name: clean }),
			...(color !== list?.color && { color }),
			...(sorting !== list?.sorting && { sorting }),
			// Its own order starts as the one it was in, unless it had one before.
			...(sorting === 'custom' && list && !list.ids.length && { order: idsInOrder(list) })
		};
		if (Object.keys(changed).length) await saveList(id, list?.made ? changed : all);
		// A new list opens at once, to be typed in.
		if (!list && !wide()) await goto(`/popisi?p=${id}`, { replace: true, reset: false });
	}
</script>

<form class="flex flex-col gap-5" {onsubmit}>
	<div data-paper={color} class="relative isolate px-4 pt-5 pb-7">
		<Paper />
		<!-- svelte-ignore a11y_autofocus: a new list has nothing else to ask. -->
		<TextField
			label={t.lists.name}
			bind:value={name}
			placeholder={t.lists.namePlaceholder}
			maxlength={maxListNameLength}
			autocomplete="off"
			autocapitalize="sentences"
			enterkeyhint="done"
			autofocus={!list}
		/>
	</div>
	<PaperPicker bind:value={color} />
	<SortingPicker bind:value={sorting} {trips} />
	<div class="flex flex-col gap-2">
		<Button size="cta" type="submit" disabled={!clean}>{t.actions.save}</Button>
		{#if list?.made}
			<Button variant="quiet" size="row" onclick={() => (deleting = true)}>
				{t.lists.deleteList}
			</Button>
		{/if}
	</div>
</form>

{#if list}
	<ConfirmDialog
		bind:open={deleting}
		title={t.lists.deleteTitle}
		body={t.lists.deleteBody(list.name)}
		confirm={t.lists.delete}
		onconfirm={() => {
			onclose();
			void deleteList(list.id);
		}}
	/>
{/if}
