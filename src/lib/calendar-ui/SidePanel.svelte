<script lang="ts">
	// The wide calendar's side column: the mini month with the shown week as a
	// band, the members as a filter (a view's state, never saved; none chosen is everyone), and "Next", the
	// next occurrence with a time in the next 24 hours and when to leave for it.
	import { page } from '$app/state';
	import { hhmm, instances, monthMatrix, nextUp, weekDays } from '#lib/calendar';
	import { t } from '#lib/i18n';
	import { calendar } from '#lib/store/app.ts';
	import { formatRelative } from '#lib/time';
	import { readDay, viewHref, viewOf } from '#lib/views/nav.ts';
	import { monthTitle } from '#lib/views/words.ts';
	import { holdDay, holdOccurrence } from './hold.ts';
	import { clock, openDetail, toggleFilter, ui } from './ui.svelte.ts';

	const today = $derived(clock.today);
	const view = $derived(viewOf(page.url.pathname, true) ?? 'week');
	const date = $derived(readDay(page.url.searchParams.get('d'), today));
	const matrix = $derived(monthMatrix(date.year, date.month, today));
	const title = $derived(monthTitle(date.toPlainYearMonth()));
	const band = $derived(
		view === 'week' ? new Set(weekDays(date).map(String)) : new Set([date.toString()])
	);

	const next = $derived(
		nextUp(instances(calendar.events, calendar.overrides, today, today.add({ days: 1 })), clock.now)
	);
	const nextLine = $derived.by(() => {
		if (!next) return '';
		const when = formatRelative(next.until, t.time.relative);
		return next.leave
			? t.views.leaveAt(hhmm(next.leave.toPlainDateTime()), when)
			: t.views.startsIn(when);
	});
</script>

<section class="mt-6" aria-label={`${title.name} ${title.year}`}>
	<p class="mb-2 fs-13 font-bold">{title.name} {title.year}</p>
	<div
		class="grid grid-cols-7 text-center text-[10px] font-semibold text-ink-faint"
		aria-hidden="true"
	>
		{#each t.weekdaysLetter as letter, i (i)}<span class="py-1">{letter}</span>{/each}
	</div>
	{#each matrix.weeks as week (week.start.toString())}
		<div class="grid grid-cols-7">
			{#each week.days as day (day.date.toString())}
				{const inBand = $derived(band.has(day.date.toString()))}
				<a
					href={viewHref(view, day.date, today, true)}
					aria-current={day.isToday ? 'date' : undefined}
					{@attach holdDay(() => day)}
					class={[
						'holdable flex h-8 items-center justify-center text-[12px]',
						inBand && 'bg-fill',
						inBand && day.date.dayOfWeek === 1 && 'rounded-l-full',
						inBand && day.date.dayOfWeek === 7 && 'rounded-r-full',
						inBand && view !== 'week' && 'rounded-full',
						!day.inMonth && 'text-ink-faint',
						day.holidays.length && 'font-bold',
						day.isToday && 'font-bold text-accent'
					]}
				>
					{day.date.day}
				</a>
			{/each}
		</div>
	{/each}
</section>

{#if calendar.members.length}
	<section class="mt-6">
		<p class="mb-1 fs-13 font-bold">{t.views.members}</p>
		<ul>
			{#each calendar.members as member (member.id)}
				{const chosen = $derived(ui.filter.includes(member.id))}
				<li>
					<button
						type="button"
						aria-pressed={chosen}
						class={[
							'flex min-h-11 w-full items-center gap-3 rounded-row px-2 py-1 text-left fs-15',
							chosen && 'bg-fill font-semibold',
							ui.filter.length > 0 && !chosen && 'text-ink-muted'
						]}
						onclick={() => toggleFilter(member.id)}
					>
						<span
							data-member={member.color}
							class={[
								'size-3.5 shrink-0 rounded-[4px] bg-member transition-opacity duration-150',
								ui.filter.length > 0 && !chosen && 'opacity-40'
							]}
						></span>
						{member.name}
					</button>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section class="mt-auto pt-6">
	{#if next}
		<button
			type="button"
			{@attach holdOccurrence(() => next.instance)}
			class="holdable w-full rounded-card bg-canvas px-3.5 py-3 text-left"
			onclick={() => openDetail(next.instance)}
		>
			<span class="block fs-11 font-bold tracking-[0.06em] text-ink-muted uppercase">
				{t.views.nextUp}
			</span>
			<span class="mt-1 block fs-17 font-bold">
				{t.views.nextAt(next.instance.event.title, hhmm(next.start.toPlainDateTime()))}
			</span>
			<span class="block fs-13 text-ink-muted">{nextLine}</span>
		</button>
	{:else}
		<div class="rounded-card bg-canvas px-3.5 py-3">
			<p class="fs-11 font-bold tracking-[0.06em] text-ink-muted uppercase">
				{t.views.nextUp}
			</p>
			<p class="mt-1 fs-14 text-ink-muted">{t.views.nothingNext}</p>
		</div>
	{/if}
</section>
