<script lang="ts">
	// A list of names to put in order, by dragging a row's handle or with its arrows, which a screen reader, a
	// keyboard and an unsteady hand can use too. Every move counts at once; there's nothing to save.
	import { t } from '#lib/i18n';
	import { hold } from './hold.ts';
	import Icon from './Icon.svelte';
	import Sheet from './Sheet.svelte';

	let {
		open = $bindable(false),
		title,
		rows,
		onmove
	}: {
		open?: boolean;
		title: string;
		rows: { id: string; name: string }[];
		/** To right after another row, or to the top (null). */
		onmove: (id: string, after: string | null) => Promise<unknown>;
	} = $props();

	let said = $state('');

	async function move(id: string, after: string | null) {
		await onmove(id, after);
		const at = rows.findIndex((row) => row.id === id);
		if (at >= 0) said = t.order.moved(rows[at]!.name, at + 1, rows.length);
	}

	/** One up is after the one before the previous; one down, after the next. */
	const up = (i: number) => i > 0 && void move(rows[i]!.id, rows[i - 2]?.id ?? null);
	const down = (i: number) => i < rows.length - 1 && void move(rows[i]!.id, rows[i + 1]!.id);
</script>

{#snippet arrow(icon: 'up' | 'down', label: string, off: boolean, onclick: () => void)}
	<!-- Not `disabled` at an end: the button would lose the focus of whoever is moving a row with it. -->
	<button
		type="button"
		aria-label={label}
		aria-disabled={off}
		class="flex size-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-fill aria-disabled:text-line-control"
		{onclick}
	>
		<Icon name={icon} size={20} />
	</button>
{/snippet}

<Sheet bind:open {title} opener={null}>
	<ul class="holdable rounded-card border border-line bg-surface-raised">
		{#each rows as row, i (row.id)}
			<li
				data-row={row.id}
				class="flex min-h-14 items-center border-line-soft pl-4 not-first:border-t"
			>
				<span class="min-w-0 flex-1 py-2 fs-17 leading-snug font-medium [overflow-wrap:anywhere]">
					{row.name}
				</span>
				{@render arrow('up', t.order.up(row.name), i === 0, () => up(i))}
				{@render arrow('down', t.order.down(row.name), i === rows.length - 1, () => down(i))}
				<span
					data-handle
					aria-hidden="true"
					class="flex h-14 w-12 shrink-0 cursor-grab touch-none items-center justify-center text-ink-muted"
					{@attach hold(() => ({ atOnce: true, onmove: move }))}
				>
					<Icon name="grip" size={20} />
				</span>
			</li>
		{/each}
	</ul>
	<p class="sr-only" role="status">{said}</p>
</Sheet>
