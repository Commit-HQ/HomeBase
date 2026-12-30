<script lang="ts">
	// Deadlines: tasks not yet done, nearest first. A missed one stays, grey, with "was due …" until someone
	// taps Done. A tap opens its card. Not shown when nothing is due.
	import { t } from '#lib/i18n';
	import type { DeadlineRow } from '#lib/views/deadlines.ts';
	import { shortDate } from '#lib/views/words.ts';
	import { holdOccurrence } from './hold.ts';
	import { openDetail } from './ui.svelte.ts';

	let { rows, more, today }: { rows: DeadlineRow[]; more: number; today: Temporal.PlainDate } =
		$props();

	const id = $props.id();
</script>

{#if rows.length}
	<section
		class="mx-4 mt-3.5 rounded-card bg-surface-muted px-3.5 pt-2.5 pb-1.5"
		aria-labelledby={id}
	>
		<h2 {id} class="fs-11 font-bold tracking-[0.06em] text-ink-muted uppercase">
			{t.views.deadlines}
		</h2>
		<ul>
			{#each rows as row (row.key)}
				<li>
					<button
						type="button"
						{@attach holdOccurrence(() => row.instance)}
						class="holdable flex min-h-11 w-full items-center justify-between gap-3 text-left fs-14"
						onclick={() => openDetail(row.instance)}
					>
						<span
							class={[
								'min-w-0 truncate',
								row.state === 'today' && 'font-semibold',
								row.state === 'overdue' && 'text-ink-muted'
							]}
						>
							{row.instance.event.title}
						</span>
						<span
							class={[
								'shrink-0',
								row.state === 'today' ? 'font-bold text-accent' : 'text-ink-muted'
							]}
						>
							{row.state === 'today'
								? t.views.dueToday
								: row.state === 'overdue'
									? t.views.dueWas(shortDate(row.date, today))
									: shortDate(row.date, today)}
						</span>
					</button>
				</li>
			{/each}
		</ul>
		{#if more}
			<p class="pb-1.5 fs-13 text-ink-muted">{t.views.moreDeadlines(more)}</p>
		{/if}
	</section>
{/if}
