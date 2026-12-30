<script lang="ts">
	// One thing on a list: its words, who added it and who ticked it off, and Delete, which "Undo" takes back.
	import { say } from '#lib/calendar-ui/ui.svelte.ts';
	import { t } from '#lib/i18n';
	import { cleanText, maxItemLength, type ListItem } from '#lib/lists.ts';
	import { calendar } from '#lib/store/app.ts';
	import { deleteItem, rename, restoreItem } from '#lib/store/lists.ts';
	import Button from '#lib/ui/Button.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { untrack } from 'svelte';

	let { item, onclose }: { item: ListItem; onclose: () => void } = $props();

	let text = $state(untrack(() => item.text));
	const clean = $derived(cleanText(text));

	const nameOf = (id: string | null) => calendar.members.find((member) => member.id === id)?.name;
	const added = $derived(nameOf(item.addedBy));
	const done = $derived(item.doneAt === null ? undefined : nameOf(item.doneBy));

	function onsubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!clean) return;
		if (clean !== item.text) void rename(item, clean);
		onclose();
	}

	function remove() {
		void deleteItem(item);
		onclose();
		say(t.lists.deleted, { label: t.lists.undo, run: () => void restoreItem(item) });
	}
</script>

<form class="flex flex-col gap-4" {onsubmit}>
	<TextField
		label={t.lists.itemText}
		bind:value={text}
		maxlength={maxItemLength}
		autocomplete="off"
		enterkeyhint="done"
	/>
	{#if added || done}
		<p class="fs-14 text-ink-muted">
			{[added && t.lists.addedBy(added), done && t.lists.doneBy(done)].filter(Boolean).join(' · ')}
		</p>
	{/if}
	<Button size="cta" type="submit" disabled={!clean}>{t.actions.save}</Button>
	<Button variant="quiet" size="row" onclick={remove}>{t.lists.delete}</Button>
</form>
