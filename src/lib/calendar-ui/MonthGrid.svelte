<script lang="ts" module>
	import type { Mark } from '#lib/calendar';

	// A member's colour comes from `data-member` (tokens.css); an occurrence without members is neutral grey.
	export const memberOf = (mark: Mark) => (mark === 'neutral' ? undefined : mark);

	/** Done, it keeps its colour, and its words turn grey: fading both would make them too faint to read. */
	export const tint = (mark: Mark, done = false) => [
		mark === 'neutral' ? 'bg-fill' : 'bg-member-tint',
		done ? 'text-ink-muted' : mark === 'neutral' ? 'text-ink-soft' : 'text-member-ink'
	];
</script>

<script lang="ts">
	// The month (docs/calendar.md): closed weeks with each day's number, holiday and dots, and the
	// open week (today's, so another month has none) with the day's items in place. Every day is one button with
	// everything on it in its label; a tap starts an entry on it, and holding it also offers the day and its week. Bars cross the days on top, never cut without a
	// "+n". Wide, every week is open (`openAll`), with each item on one line and larger letters.
	import { t } from '#lib/i18n';
	import { holdMonthDay } from './hold.ts';
	import { addOn } from './ui.svelte.ts';
	import { openMeasures, wideMeasures, type CellItem, type MonthRow } from '#lib/views/month.ts';

	let {
		rows,
		openAll = false,
		dayHref,
		weekHref
	}: {
		rows: MonthRow[];
		openAll?: boolean;
		dayHref: (date: Temporal.PlainDate) => string;
		weekHref: (date: Temporal.PlainDate) => string;
	} = $props();

	const m = $derived(openAll ? wideMeasures : openMeasures);
	/** Closed week: the number takes 4 + 24 px, a holiday 12 px more, then the dots. */
	const closedBarTop = (row: MonthRow) =>
		row.cells.some((cell) => cell.holidays.length && cell.marks.length) ? 55 : 44;
	const closedHeight = (row: MonthRow) =>
		row.bars.length ? Math.max(66, closedBarTop(row) + 22) : 66;

	function itemClass(item: CellItem) {
		const ink = item.done ? 'text-ink-muted' : 'text-ink-soft';
		if (item.task)
			return [
				'rounded-r-[5px] border-l-2 bg-fill px-[3px] py-[3px] font-semibold',
				ink,
				item.dueToday ? 'border-accent' : 'border-line-control'
			];
		if (item.routine)
			return [
				'border-l-2 py-0.5 pr-0.5 pl-1 font-medium',
				ink,
				item.mark === 'neutral' ? 'border-ink-soft' : 'border-member'
			];
		return ['rounded-[5px] px-[3px] py-[3px] font-bold', tint(item.mark, item.done)];
	}
</script>

<div
	class="grid h-6 grid-cols-7 items-center text-center text-[11px] font-medium text-ink-faint"
	aria-hidden="true"
>
	{#each t.weekdaysShort as day (day)}<span>{day}</span>{/each}
</div>

{#each rows as row, index (row.start.toString())}
	<div
		class={[
			'relative grid grid-cols-7',
			openAll
				? 'border-t border-line-soft'
				: row.open
					? 'border-y-[1.5px] border-ink bg-surface'
					: index > 0 && !rows[index - 1]?.open && 'border-t border-line-soft'
		]}
		style:height="{row.open ? row.height : closedHeight(row)}px"
	>
		{#each row.cells as cell, col (cell.key)}
			<button
				type="button"
				data-day={cell.key}
				aria-haspopup="dialog"
				aria-label={cell.label}
				aria-current={cell.isToday ? 'date' : undefined}
				onclick={() => addOn({ date: cell.key, time: null })}
				{@attach holdMonthDay(() => ({
					date: cell.date,
					day: dayHref(cell.date),
					week: weekHref(cell.date)
				}))}
				class={[
					'holdable flex min-w-0 flex-col overflow-hidden px-px pt-1 text-left *:shrink-0',
					col > 0 && 'border-l border-line-soft',
					cell.isToday && row.open && 'bg-accent-tint'
				]}
			>
				{#if row.open}
					<div class="mb-1 h-[26px] text-center text-[14px] leading-[26px]">
						{#if cell.isToday}
							<span
								class="inline-block size-[26px] rounded-full bg-accent font-bold text-on-accent"
							>
								{cell.date.day}
							</span>
						{:else}
							<span
								class={[
									cell.holidays.length ? 'font-bold text-accent' : 'font-semibold',
									!cell.inMonth && 'font-medium text-ink-faint'
								]}
							>
								{cell.date.day}
							</span>
						{/if}
					</div>
					<div style:height="{row.lanes * m.lane}px"></div>
					{#if cell.holidays.length}
						<p
							class={[
								'truncate text-center font-semibold text-accent',
								openAll ? 'text-[11px] leading-[15px]' : 'text-[8.5px] leading-3 tracking-[-0.1px]'
							]}
						>
							{cell.holidays[0]}
						</p>
					{/if}
					{#each cell.items as item (item.key)}
						<div
							data-member={memberOf(item.mark)}
							class={[
								'mx-px mb-[3px] overflow-hidden',
								openAll ? 'text-[12px] leading-[15px]' : 'text-[9.5px] leading-3 tracking-[-0.3px]',
								itemClass(item),
								item.done && 'line-through'
							]}
						>
							<p class="truncate">
								{#if openAll && item.time}<span class="font-normal">{item.time}</span>{/if}
								{item.title}
							</p>
							{#if item.time && !openAll}
								<p
									class={[
										'mt-px font-normal tracking-normal',
										item.routine && !item.task && 'text-ink-muted'
									]}
								>
									{item.time}
								</p>
							{/if}
						</div>
					{/each}
					{#if cell.hidden + (row.hiddenBars[col] ?? 0) > 0}
						<p
							class={[
								'px-0.5 font-semibold text-ink-muted',
								openAll ? 'text-[11.5px] leading-4' : 'text-[9.5px] leading-[14px]'
							]}
						>
							{t.views.more(cell.hidden + (row.hiddenBars[col] ?? 0))}
						</p>
					{/if}
				{:else}
					<div class="h-6 text-center text-[13px] leading-6">
						<span
							class={[
								cell.holidays.length ? 'font-bold text-accent' : 'font-semibold',
								!cell.inMonth && 'font-medium text-ink-faint'
							]}
						>
							{cell.date.day}
						</span>
					</div>
					{#if cell.holidays.length}
						<p
							class="truncate text-center text-[8.5px] leading-3 font-semibold tracking-[-0.1px] text-accent"
						>
							{cell.holidays[0]}
						</p>
					{/if}
					<div class="mt-[3px] flex h-2 justify-center gap-[3px]">
						{#each cell.marks as mark, i (i)}
							<span
								data-member={memberOf(mark)}
								class={['size-1.5 rounded-full', mark === 'neutral' ? 'bg-ink-soft' : 'bg-member']}
							></span>
						{/each}
						{#if cell.moreMarks || (row.hiddenBars[col] ?? 0) > 0}
							<span class="size-1.5 rounded-full bg-line-control"></span>
						{/if}
					</div>
				{/if}
			</button>
		{/each}

		{#each row.bars as bar (bar.key)}
			<div
				aria-hidden="true"
				data-member={memberOf(bar.mark)}
				class={[
					'pointer-events-none absolute truncate rounded-[4px] px-[5px] font-semibold',
					openAll ? 'text-[12px] leading-[18px]' : 'text-[9.5px] leading-[15px]',
					tint(bar.mark)
				]}
				style:top="{row.open ? 4 + m.head + bar.lane * m.lane : closedBarTop(row)}px"
				style:left="calc({bar.col} * 100% / 7 + 2px)"
				style:width="calc({bar.span} * 100% / 7 - 4px)"
			>
				{bar.label}
			</div>
		{/each}
	</div>
{/each}
