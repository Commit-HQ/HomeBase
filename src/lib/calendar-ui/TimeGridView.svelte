<script lang="ts" module>
	// The three time grids differ only in measure: the phone's week has narrow columns and "07", the day
	// one wide column and "07:00", the wide week seven roomy columns.
	export type GridVariant = 'week' | 'day' | 'wide';

	const columns: Record<GridVariant, string> = {
		week: 'grid-cols-[30px_repeat(7,minmax(0,1fr))]',
		day: 'grid-cols-[52px_minmax(0,1fr)]',
		wide: 'grid-cols-[56px_repeat(7,minmax(0,1fr))]'
	};
	const span: Record<GridVariant, string> = {
		week: 'col-span-7 grid-cols-7',
		day: 'col-span-1 grid-cols-1',
		wide: 'col-span-7 grid-cols-7'
	};
</script>

<script lang="ts">
	// A time grid (docs/calendar.md): the row of deadlines and all-day items with bars across days, then the
	// hours with occurrences side by side, the red "now" line today, "kreni" marks, and links out of the hours
	// ("↑ 06:30") to the day, whose grid reaches them. A tap on an occurrence opens its card. Holding one
	// offers what the card does, and holding an empty hour starts an entry there.
	import { t } from '#lib/i18n';
	import { hourHeight, type GridBlock, type TimeGrid } from '#lib/views/grid.ts';
	import { holdDay, holdOccurrence } from './hold.ts';
	import { memberOf, tint } from './MonthGrid.svelte';
	import { openDetail } from './ui.svelte.ts';

	let {
		grid,
		variant,
		dayHref
	}: { grid: TimeGrid; variant: GridVariant; dayHref: (date: Temporal.PlainDate) => string } =
		$props();

	const lane = 18;
	const hasTop = $derived(grid.bars.length > 0 || grid.columns.some((c) => c.chips.length > 0));
	const label = (hour: number) =>
		variant === 'week' ? String(hour).padStart(2, '0') : `${String(hour).padStart(2, '0')}:00`;
	const now = $derived(grid.columns.find((column) => column.now)?.now ?? null);
	const bodies = $state<(HTMLElement | undefined)[]>([]);
	/** The hour a column was held at. */
	function hourAt(index: number, y: number) {
		const down = Math.floor((y - (bodies[index]?.getBoundingClientRect().top ?? 0)) / hourHeight);
		return grid.hours[Math.max(0, Math.min(grid.hours.length - 1, down))]!;
	}
	const roomy = (block: GridBlock) => variant !== 'week' && block.height >= 34;
</script>

{#if variant !== 'day'}
	<div class={['grid border-b border-line-soft', columns[variant]]}>
		<span></span>
		{#each grid.columns as column (column.key)}
			<a
				href={dayHref(column.date)}
				aria-current={column.isToday ? 'date' : undefined}
				{@attach holdDay(() => column)}
				class={[
					'holdable flex min-h-12 min-w-0 items-center justify-center gap-1 py-1',
					variant === 'week' && 'flex-col gap-0'
				]}
			>
				<span class="text-[11px] font-medium text-ink-faint lg:text-[14px] lg:text-ink-muted">
					{t.weekdaysShort[column.date.dayOfWeek - 1]}
				</span>
				<span
					class={[
						'inline-flex size-7 items-center justify-center rounded-full text-[16px] font-semibold',
						column.isToday && 'bg-accent font-bold text-on-accent'
					]}
				>
					{column.date.day}
				</span>
			</a>
		{/each}
	</div>
{/if}

{#if hasTop}
	<div class={['grid border-b border-line-soft', columns[variant]]}>
		<span class="pt-2 pr-1.5 text-right text-[10px] text-ink-faint">{t.views.deadlineRow}</span>
		<div class={['relative', span[variant].split(' ')[0]]}>
			{#each grid.bars as bar (bar.key)}
				<button
					type="button"
					data-member={memberOf(bar.mark)}
					{@attach holdOccurrence(() => bar.instance)}
					class={[
						'holdable absolute h-4 truncate rounded-[4px] px-1.5 text-left text-[10px] leading-4 font-semibold',
						tint(bar.mark)
					]}
					style:top="{3 + bar.lane * lane}px"
					style:left="calc({bar.col} * 100% / {grid.columns.length} + 2px)"
					style:width="calc({bar.span} * 100% / {grid.columns.length} - 4px)"
					onclick={() => openDetail(bar.instance)}
				>
					{bar.label}
				</button>
			{/each}
			<div
				class={['grid min-h-8', span[variant].split(' ')[1]]}
				style:padding-top="{grid.lanes ? 3 + grid.lanes * lane : 0}px"
			>
				{#each grid.columns as column (column.key)}
					<div class="flex min-w-0 flex-col gap-0.5 p-0.5">
						{#each column.chips as chip (chip.key)}
							<button
								type="button"
								data-member={chip.task ? undefined : memberOf(chip.mark)}
								{@attach holdOccurrence(() => chip.instance)}
								class={[
									'holdable truncate px-1 py-0.5 text-left text-[10px] leading-3 font-semibold lg:text-[11px]',
									chip.task
										? [
												'rounded-r-[5px] border-l-2 bg-fill',
												chip.done ? 'text-ink-muted' : 'text-ink-soft',
												chip.dueToday ? 'border-accent' : 'border-line-control'
											]
										: ['rounded-[4px]', tint(chip.mark, chip.done)],
									chip.done && 'line-through'
								]}
								onclick={() => openDetail(chip.instance)}
							>
								{chip.title}{#if variant === 'day' && chip.dueToday}{` · ${t.views.dueToday}`}{/if}
							</button>
						{/each}
					</div>
				{/each}
			</div>
		</div>
	</div>
{/if}

<div class={['grid', columns[variant]]}>
	<div class="relative" style:height="{grid.height}px">
		{#each grid.hours as hour, i (hour)}
			<span
				class={[
					'absolute right-1.5 text-[10px] text-ink-faint lg:text-[11px]',
					i > 0 ? '-translate-y-1/2' : 'translate-y-0.5',
					// Under the time now, an hour that close would only show as crumbs.
					now && Math.abs(now.top - i * hourHeight) < 13 && 'invisible'
				]}
				style:top="{i * hourHeight}px"
			>
				{label(hour)}
			</span>
		{/each}
		{#if now}
			<span
				class="absolute right-1 z-[2] -translate-y-1/2 bg-canvas text-[10px] font-bold text-accent"
				style:top="{now.top}px"
			>
				{now.label}
			</span>
		{/if}
	</div>

	{#each grid.columns as column, index (column.key)}
		<div
			bind:this={bodies[index]}
			{@attach holdDay(() => ({ date: column.date, hourAt: (y) => hourAt(index, y) }))}
			class={[
				'holdable relative min-w-0 border-l border-line-soft',
				column.isToday && variant !== 'day' && 'bg-accent-tint'
			]}
			style:height="{grid.height}px"
		>
			{#each grid.hours as hour, i (hour)}
				{#if i > 0}
					<div
						class="absolute inset-x-0 border-t border-line-soft"
						style:top="{i * hourHeight}px"
					></div>
				{/if}
			{/each}

			{#each column.blocks as block (block.key)}
				<button
					type="button"
					data-member={memberOf(block.mark)}
					{@attach holdOccurrence(() => block.instance)}
					class={[
						'holdable absolute overflow-hidden rounded-[6px] text-left',
						variant === 'week' ? 'px-1 py-0.5' : 'px-2 py-1',
						tint(block.mark, block.done)
					]}
					style:top="{block.top + 1}px"
					style:height="{block.height - 2}px"
					style:left="calc({block.left * 100}% + 2px)"
					style:width="calc({block.width * 100}% - 4px)"
					onclick={() => openDetail(block.instance)}
				>
					{#if variant === 'week'}
						<span class="block text-[10px] leading-3 font-semibold hyphens-auto">
							{block.title}{#if block.done}&nbsp;✓{/if}
						</span>
					{:else if roomy(block)}
						<span class="block truncate text-[13px] leading-4 font-semibold">
							{block.title}{#if block.done}&nbsp;✓{/if}
						</span>
						<span class="block truncate text-[11px] leading-4">{block.meta}</span>
					{:else}
						<span class="block truncate text-[12px] leading-4 font-semibold">
							{block.title}{#if block.meta}<span class="font-normal">
									{` · ${block.meta}`}
								</span>{/if}{#if block.done}&nbsp;✓{/if}
						</span>
					{/if}
				</button>
			{/each}

			{#each column.leaves as leave (leave.key)}
				<div
					data-member={memberOf(leave.mark)}
					class="pointer-events-none absolute inset-x-1 z-[1] border-t-2 border-dashed border-member"
					style:top="{leave.top}px"
				>
					<span
						class="absolute right-0 bottom-0.5 text-[10px] font-bold whitespace-nowrap text-member-ink lg:text-[11px]"
					>
						{variant === 'week' ? '' : leave.label}
					</span>
				</div>
			{/each}

			{#each column.more as more, i (i)}
				<!-- 24 px to hit, reaching above the block it lies on, so what's left of that one is big enough too. -->
				<a
					href={dayHref(column.date)}
					class="absolute right-0.5 z-[1] flex min-h-6 min-w-6 items-end justify-end text-[10px] font-bold text-ink-muted"
					style:top="{more.top - 7}px"
				>
					<span class="rounded-full bg-canvas px-1">{more.label}</span>
				</a>
			{/each}

			{#if column.before}
				<a
					href={dayHref(column.date)}
					class="absolute inset-x-0 top-0 z-[1] truncate text-center text-[10px] font-semibold text-ink-muted"
				>
					{t.views.before(column.before.first)}
				</a>
			{/if}
			{#if column.after}
				<a
					href={dayHref(column.date)}
					class="absolute inset-x-0 bottom-0 z-[1] truncate text-center text-[10px] font-semibold text-ink-muted"
				>
					{t.views.after(column.after.first)}
				</a>
			{/if}

			{#if column.now}
				<div
					class="pointer-events-none absolute inset-x-0 z-[2] h-0.5 bg-accent"
					style:top="{column.now.top - 1}px"
				></div>
			{/if}
		</div>
	{/each}
</div>
