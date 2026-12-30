<script lang="ts">
	// One list, a post-it in its colour: the field on top, what's still needed under it, in the order chosen
	// for the list, and what's ticked off below. A tap anywhere on a row ticks it. It stays in its place, crossed
	// out, for a moment, so the tap is seen, and the next one doesn't land on a row that has just moved up. Ticked
	// rows come back with a tap. A row held offers what its ⋮ does; held and dragged, it goes where it's dropped, and
	// the list is then in the family's own order. While something is typed, the field offers what was on the list before (an ARIA
	// combobox, whose focus never leaves the field, so the phone's keyboard stays).
	import { hush, say } from '#lib/calendar-ui/ui.svelte.ts';
	import { t } from '#lib/i18n';
	import type { ListItem } from '#lib/lists.ts';
	import { calendar } from '#lib/store/app.ts';
	import { addItem, again, clearDone, moveItem, tick, untick } from '#lib/store/lists.ts';
	import { under } from '#lib/ui/actions.svelte.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import { hold } from '#lib/ui/hold.ts';
	import Paper from '#lib/ui/Paper.svelte';
	import { additions, suggestions, type ListView } from '#lib/views/lists.ts';
	import { onDestroy, tick as drawn } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { itemActions, listActions, sayOrdered } from './state.svelte.ts';

	let {
		view,
		titled,
		count,
		onedit,
		onmove
	}: {
		view: ListView;
		/** With its name and its own menu: beside other lists. */
		titled: boolean;
		/** How many lists there are. */
		count: number;
		onedit: (item: ListItem) => void;
		/** The list itself dragged by its name, to right after another or to the front (null). */
		onmove: (id: string, after: string | null) => Promise<unknown>;
	} = $props();

	const id = $props.id();
	/** How long a ticked row stays where it was. */
	const stay = 700;
	/** How many ticked things show before "Show more". */
	const few = 8;

	let text = $state('');
	let input = $state<HTMLInputElement>();
	let rows = $state<HTMLUListElement>();
	let all = $state(false);
	let clearing = $state(false);
	const staying = new SvelteSet<string>();
	const timers = new Set<ReturnType<typeof setTimeout>>();
	onDestroy(() => timers.forEach(clearTimeout));

	const members = $derived(new Map(calendar.members.map((member) => [member.id, member])));
	const open = $derived(
		[...view.open, ...view.done.filter((item) => staying.has(item.id))].sort(view.order)
	);
	const done = $derived(view.done.filter((item) => !staying.has(item.id)));
	const doneShown = $derived(all ? done : done.slice(0, few));

	let typing = $state(false);
	/** Closed with Escape, until something more is typed. */
	let refused = $state(false);
	const offered = $derived(typing && !refused ? suggestions(text, view, Date.now()) : []);
	/** The one the arrow keys are on; -1 is the field itself. */
	let at = $state(-1);

	async function add(typed: string, picked?: ListItem) {
		const { add, already } = additions(typed, view, picked);
		if (!add.length && !already.length) return;
		text = '';
		at = -1;
		for (const thing of add)
			await ('again' in thing ? again(thing.again, thing.text) : addItem(view, thing.text));
		// In any other order it may have gone where it can't be seen.
		const elsewhere = view.sorting === 'added' ? [] : add;
		const added = elsewhere.map(
			(thing) => thing.text ?? ('again' in thing ? thing.again.text : '')
		);
		const news = [
			...(added.length ? [t.lists.added(added.reverse().join(', '))] : []),
			...(already.length ? [t.lists.already(already.join(', '))] : [])
		];
		if (news.length) say(news.join(' · '));
	}

	function pick(item: ListItem) {
		void add(text, item);
		input?.focus();
	}

	function onkeydown(event: KeyboardEvent) {
		if (!offered.length || event.isComposing) return;
		const chosen = offered[at];
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			// Round and round, past the field.
			const places = offered.length + 1;
			at = ((at + 1 + (event.key === 'ArrowDown' ? 1 : places - 1)) % places) - 1;
		} else if (event.key === 'Enter' && chosen) pick(chosen.item);
		else if (event.key === 'Escape') refused = true;
		else return;
		event.preventDefault();
	}

	function onsubmit(event: SubmitEvent) {
		event.preventDefault();
		void add(text);
		input?.focus();
	}

	// A field of one line would join pasted lines into one word.
	function onpaste(event: ClipboardEvent) {
		const pasted = event.clipboardData?.getData('text/plain').trim() ?? '';
		if (!/[\n\r]/.test(pasted)) return;
		event.preventDefault();
		void add(`${text}\n${pasted}`);
	}

	function toggle(item: ListItem) {
		if (item.doneAt !== null) {
			staying.delete(item.id);
			hush();
			void untick(item);
			return;
		}
		staying.add(item.id);
		void tick(item);
		say(t.lists.ticked(item.text), { label: t.lists.undo, run: () => void untick(item) });
		const timer = setTimeout(async () => {
			timers.delete(timer);
			const boxes = [...(rows?.querySelectorAll('input') ?? [])];
			const at = boxes.findIndex((box) => box === document.activeElement);
			const mine = at >= 0 && boxes[at]?.dataset.item === item.id;
			staying.delete(item.id);
			if (!mine) return;
			// The row goes, and focus with it: on to the one that took its place.
			await drawn();
			const left = [...(rows?.querySelectorAll('input') ?? [])];
			(left[at] ?? left.at(-1) ?? input)?.focus({ preventScroll: true });
		}, stay);
		timers.add(timer);
	}

	async function move(id: string, after: string | null) {
		const before = { id: view.id, sorting: view.sorting, ids: view.ids };
		await moveItem(view, id, after);
		sayOrdered(before);
	}

	function bringBack(item: ListItem) {
		void again(item);
		say(t.lists.back(item.text), {
			label: t.lists.undo,
			run: () => void tick(item, item.doneAt ?? undefined)
		});
	}
</script>

{#snippet row(item: ListItem, who: string | null, onchange: () => void)}
	{const member = $derived(who ? members.get(who) : undefined)}
	{const ticked = $derived(item.doneAt !== null)}
	<li
		data-row={item.id}
		class="holdable flex items-center border-line-soft not-last:border-b"
		{@attach hold(() => ({
			onhold: (at) => itemActions(item, view, onedit, at),
			onmove: ticked || open.length < 2 ? undefined : move
		}))}
	>
		<label
			class={[
				'flex min-w-0 flex-1 cursor-pointer items-center gap-3.5',
				ticked && !staying.has(item.id) ? 'min-h-12 py-1.5' : 'min-h-14 py-2'
			]}
		>
			<span class="relative flex size-7 shrink-0">
				<input
					type="checkbox"
					checked={ticked}
					data-item={item.id}
					class="peer size-7 appearance-none rounded-[8px] border-2 border-line-control bg-canvas transition-colors duration-150 checked:border-primary checked:bg-primary"
					{onchange}
				/>
				<span
					class="pointer-events-none absolute inset-0 flex items-center justify-center text-on-primary opacity-0 transition-opacity duration-150 peer-checked:opacity-100"
				>
					<Icon name="check" size={18} strokeWidth={3} />
				</span>
			</span>
			<span
				class={[
					'min-w-0 flex-1 leading-snug break-words',
					ticked ? 'fs-15 text-ink-muted line-through' : 'fs-17 font-medium'
				]}
			>
				{item.text}
			</span>
			{#if member}
				<Avatar color={member.color} glyph={member.glyph} size="sm" />
				<span class="sr-only">{(ticked ? t.lists.doneBy : t.lists.addedBy)(member.name)}</span>
			{/if}
		</label>
		<button
			type="button"
			aria-label={t.lists.options(item.text)}
			aria-haspopup="dialog"
			class="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-faint"
			onclick={(event) => itemActions(item, view, onedit, under(event))}
		>
			<Icon name="more" size={20} />
		</button>
	</li>
{/snippet}

<section
	aria-label={titled ? undefined : view.name}
	aria-labelledby={titled ? `${id}-name` : undefined}
	data-list={view.id}
	data-row={titled ? view.id : undefined}
	data-paper={view.color}
	class={[
		'relative isolate mx-3 px-4 pb-8 lg:mx-0',
		titled ? 'pt-3.5' : 'pt-6',
		// What's offered may hang over the list below.
		offered.length && 'z-10'
	]}
>
	<Paper />
	{#if titled}
		<div
			class="holdable mb-2 flex items-center justify-between gap-2"
			{@attach hold(() => ({
				onhold: (at) => listActions(view, count, at),
				onmove: count > 1 ? onmove : undefined
			}))}
		>
			<h2 id="{id}-name" class="min-w-0 truncate font-display text-xl font-semibold">
				{view.name}
				{#if view.open.length}
					<span class="text-ink-faint tabular-nums">{view.open.length}</span>
				{/if}
			</h2>
			<button
				type="button"
				aria-label={t.lists.options(view.name)}
				aria-haspopup="dialog"
				class="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted"
				onclick={(event) => listActions(view, count, under(event))}
			>
				<Icon name="more" size={20} />
			</button>
		</div>
	{/if}

	<form
		class="relative flex min-h-[54px] items-center rounded-row border-[1.5px] border-line-strong bg-canvas pr-1 focus-within:border-ink"
		{onsubmit}
	>
		<input
			bind:this={input}
			bind:value={text}
			role="combobox"
			aria-label={t.lists.addTo(view.name)}
			aria-autocomplete="list"
			aria-expanded={offered.length > 0}
			aria-controls={offered.length ? `${id}-offered` : undefined}
			aria-activedescendant={offered[at] ? `${id}-offered-${at}` : undefined}
			placeholder={t.lists.placeholder}
			autocomplete="off"
			autocapitalize="sentences"
			enterkeyhint="enter"
			class="min-w-0 flex-1 self-stretch rounded-row bg-transparent pl-4 fs-17 text-ink outline-none placeholder:text-ink-faint"
			data-add-item
			onfocus={() => (typing = true)}
			onblur={() => (typing = false)}
			oninput={() => {
				refused = false;
				at = -1;
			}}
			{onkeydown}
			{onpaste}
		/>
		<!-- Doesn't take focus from the field, or the phone's keyboard would close after every thing. -->
		<button
			type="submit"
			aria-label={t.lists.add}
			disabled={!text.trim()}
			class="flex size-11 shrink-0 items-center justify-center rounded-[9px] bg-primary text-on-primary transition-opacity duration-150 disabled:bg-fill-strong disabled:text-ink-faint"
			onpointerdown={(event) => event.preventDefault()}
		>
			<Icon name="plus" size={20} strokeWidth={2.5} />
		</button>
		{#if offered.length}
			<ul
				id="{id}-offered"
				role="listbox"
				aria-label={t.lists.offered}
				class="absolute -inset-x-[1.5px] top-full z-10 mt-1 overflow-hidden rounded-row border-[1.5px] border-line-strong bg-canvas shadow-fab"
			>
				{#each offered as { item, needed }, i (item.id)}
					<!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus: the field has the focus and the keys. -->
					<li
						id="{id}-offered-{i}"
						role="option"
						aria-selected={i === at}
						data-offered={item.id}
						class="flex min-h-12 cursor-pointer items-center gap-3 border-line-soft px-4 py-1.5 not-first:border-t active:bg-fill aria-selected:bg-fill"
						onpointerdown={(event) => event.preventDefault()}
						onmousedown={(event) => event.preventDefault()}
						onclick={() => pick(item)}
					>
						<span class="line-clamp-2 min-w-0 flex-1 fs-17 font-medium [overflow-wrap:anywhere]">
							{item.text}
						</span>
						{#if needed}
							<span class="flex shrink-0 items-center gap-1 fs-14 text-ink-muted">
								<Icon name="check" size={16} strokeWidth={2.5} />
								{t.lists.needed}
							</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</form>

	{#if open.length}
		<ul class="mt-2" bind:this={rows}>
			{#each open as item (item.id)}
				{@render row(item, item.addedBy, () => toggle(item))}
			{/each}
		</ul>
	{:else}
		<p class="py-5 fs-15 text-ink-muted">{done.length ? t.lists.allDone : t.lists.empty}</p>
	{/if}

	{#if done.length}
		<!-- Under the page's title on a phone, under the list's own name when lists are side by side. -->
		<svelte:element
			this={titled ? 'h3' : 'h2'}
			class="mt-5 fs-12 font-bold tracking-[0.05em] text-ink-muted uppercase"
		>
			{t.lists.done(done.length)}
		</svelte:element>
		<ul>
			{#each doneShown as item (item.id)}
				{@render row(item, item.doneBy, () => bringBack(item))}
			{/each}
		</ul>
		<div class="mt-2 -ml-4 flex flex-wrap">
			{#if done.length > doneShown.length}
				<Button variant="quiet" onclick={() => (all = true)}>
					{t.lists.showAll(done.length - doneShown.length)}
				</Button>
			{/if}
			<Button variant="quiet" onclick={() => (clearing = true)}>{t.lists.clear}</Button>
		</div>
	{/if}
</section>

<ConfirmDialog
	bind:open={clearing}
	title={t.lists.clearTitle}
	body={t.lists.clearBody(done.length, view.name)}
	confirm={t.lists.delete}
	onconfirm={() => void clearDone(done)}
/>
