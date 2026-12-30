<script lang="ts">
	// Lists, each on a post-it in its own colour: on a phone one at a time, the others a tap
	// away in the row of names above it, on small post-its of theirs; from 1024 px all of them side by side. `?p=`
	// names the list, so back and reload keep it; without it, the one open last on this phone. Everything here works
	// without a network.
	import { page } from '$app/state';
	import { clock, wide } from '#lib/calendar-ui/ui.svelte.ts';
	import { t } from '#lib/i18n';
	import type { ListItem } from '#lib/lists.ts';
	import { calendar } from '#lib/store/app.ts';
	import { deleteList, moveItem, moveList } from '#lib/store/lists.ts';
	import { under } from '#lib/ui/actions.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import { hold } from '#lib/ui/hold.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import OrderSheet from '#lib/ui/OrderSheet.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import { listViews } from '#lib/views/lists.ts';
	import ItemForm from './ItemForm.svelte';
	import ListCard from './ListCard.svelte';
	import ListForm from './ListForm.svelte';
	import {
		deletion,
		editList,
		listActions,
		listForm,
		ordering,
		sayOrdered
	} from './state.svelte.ts';

	const lastKey = 'homebase.list';
	let remembered = $state(localStorage.getItem(lastKey));

	const isWide = $derived(wide());
	// By the app's clock, so what a finished trip taught shows on its own, not at the first tick of the next one.
	const views = $derived(
		listViews(calendar.lists, calendar.items, t.lists.first, clock.now.epochMilliseconds)
	);
	const wanted = $derived(page.url.searchParams.get('p'));
	const current = $derived(
		views.find(({ id }) => id === wanted) ?? views.find(({ id }) => id === remembered) ?? views[0]
	);
	const shown = $derived(isWide ? views : current ? [current] : []);

	$effect(() => {
		if (!wanted || wanted !== current?.id) return;
		// Here too, as "Lists" in the bar comes back to this same screen without `?p=`.
		remembered = wanted;
		localStorage.setItem(lastKey, wanted);
	});

	// The open list's name is in sight, however many there are: nothing else on a phone says which one it is.
	let names = $state<HTMLElement>();
	const currentId = $derived(current?.id);
	$effect(() => {
		// Only when another is opened: a name just dragged stays in sight.
		void currentId;
		const own = names?.querySelector<HTMLElement>('[aria-current]');
		if (names && own) names.scrollLeft = own.offsetLeft - (names.clientWidth - own.offsetWidth) / 2;
	});

	let editing = $state<ListItem | null>(null);
	let itemOpen = $state(false);

	/** The list being put in order; without one, it's the lists themselves. */
	const ordered = $derived(views.find(({ id }) => id === ordering.before?.id));

	function closeOrdering() {
		ordering.open = false;
		if (ordering.before && ordered && ordered.sorting !== ordering.before.sorting)
			sayOrdered(ordering.before);
	}

	const move = (id: string, after: string | null) => moveList(views, id, after);

	function edit(item: ListItem) {
		editing = item;
		itemOpen = true;
	}
</script>

<svelte:head><title>{t.lists.title} · {t.app.name}</title></svelte:head>

<header class="flex min-h-16 items-center justify-between gap-3 px-4 pt-3 pb-2">
	<h1 class="font-display fs-28 font-semibold tracking-[-0.01em]">{t.lists.title}</h1>
	{#if isWide}
		<Button variant="secondary" onclick={() => editList(null)}>{t.lists.newList}</Button>
	{:else if current}
		<IconButton
			icon="more"
			label={t.lists.options(current.name)}
			aria-haspopup="dialog"
			onclick={(event) => listActions(current, views.length, under(event))}
		/>
	{/if}
</header>

{#if calendar.ready}
	{#if !isWide}
		<nav
			bind:this={names}
			aria-label={t.lists.title}
			class="relative flex [scrollbar-width:none] gap-2 overflow-x-auto px-3 pt-1 pb-3"
		>
			{#each views as list (list.id)}
				<a
					href={`/popisi?p=${list.id}`}
					data-sveltekit-replacestate
					data-sveltekit-reset="false"
					aria-current={list.id === current?.id ? 'page' : undefined}
					data-paper={list.color}
					data-row={list.id}
					{@attach hold(() => ({
						onhold: (at) => listActions(list, views.length, at),
						onmove: views.length > 1 ? move : undefined
					}))}
					class="holdable flex min-h-11 max-w-[min(14rem,80vw)] shrink-0 items-center gap-1.5 rounded-[3px] border-2 border-line bg-paper px-3.5 fs-15 font-medium text-ink aria-[current=page]:border-ink aria-[current=page]:font-bold"
				>
					<span class="truncate">{list.name}</span>
					{#if list.open.length}<span class="text-ink-muted tabular-nums">
							{list.open.length}
						</span>{/if}
				</a>
			{/each}
			<button
				type="button"
				class="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 fs-15 font-medium text-ink-muted"
				onclick={() => editList(null)}
			>
				<Icon name="plus" size={18} />
				{t.lists.newList}
			</button>
		</nav>
	{/if}

	<div role="status">
		{#if calendar.isOffline}
			<p class="mx-4 mb-3 rounded-row bg-waiting px-3 py-2 fs-14 font-medium text-on-waiting">
				{t.lists.offline}
			</p>
		{/if}
	</div>

	{#if !views.length}
		<p class="mx-4 rounded-row bg-surface-muted px-3 py-2.5 fs-15 text-ink-soft">
			{t.lists.none}
		</p>
	{/if}

	<div
		class="lg:grid lg:grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] lg:items-start lg:gap-5 lg:px-4 lg:pt-2"
	>
		{#each shown as view (view.id)}
			<ListCard {view} titled={isWide} count={views.length} onedit={edit} onmove={move} />
		{/each}
	</div>
{/if}

<Sheet bind:open={itemOpen} title={t.lists.itemTitle} opener={null}>
	{#if editing}
		{#key editing.id}<ItemForm item={editing} onclose={() => (itemOpen = false)} />{/key}
	{/if}
</Sheet>

<Sheet
	bind:open={listForm.open}
	title={listForm.id ? t.lists.editList : t.lists.newList}
	opener={null}
>
	{#if listForm.open}
		<ListForm
			list={views.find(({ id }) => id === listForm.id)}
			onclose={() => (listForm.open = false)}
		/>
	{/if}
</Sheet>

<OrderSheet
	bind:open={() => ordering.open, (open) => !open && closeOrdering()}
	title={ordered ? t.lists.orderOf(ordered.name) : t.lists.orderLists}
	rows={ordered
		? ordered.open.map(({ id, text }) => ({ id, name: text }))
		: views.map(({ id, name }) => ({ id, name }))}
	onmove={(id, after) => (ordered ? moveItem(ordered, id, after) : move(id, after))}
/>

<ConfirmDialog
	bind:open={deletion.open}
	title={t.lists.deleteTitle}
	body={t.lists.deleteBody(deletion.name)}
	confirm={t.lists.delete}
	onconfirm={() => void deleteList(deletion.id)}
/>
