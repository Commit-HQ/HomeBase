<script lang="ts">
	// The calendar: the month (home), the week and
	// the day, at the date in the address. ‹ Today › and a swipe move by a month, week or day without
	// filling the history; Day · Week · Month are links, so back returns; a tap on a day of the month starts an entry on it. Home starts with
	// "Now": what waits for Done, or what's next. Everything comes
	// from the store (src/lib/store/app.ts), which draws from the cache at once, offline too.
	import { goto } from '$app/navigation';
	import NotificationReminder from '#lib/family/NotificationReminder.svelte';
	import { page } from '$app/state';
	import { weekDays } from '#lib/calendar';
	import { t } from '#lib/i18n';
	import { calendar } from '#lib/store/app.ts';
	import { deadlineRows } from '#lib/views/deadlines.ts';
	import { timeGrid } from '#lib/views/grid.ts';
	import { monthView } from '#lib/views/month.ts';
	import { readDay, step, swipeDirection, viewHref, viewOf, type View } from '#lib/views/nav.ts';
	import { longDate, monthTitle } from '#lib/views/words.ts';
	import CalendarHeader from './CalendarHeader.svelte';
	import { holdDay } from './hold.ts';
	import Deadlines from './Deadlines.svelte';
	import MonthGrid from './MonthGrid.svelte';
	import NowStrip from './NowStrip.svelte';
	import TimeGridView from './TimeGridView.svelte';
	import { clock, ui, wide } from './ui.svelte.ts';
	import ViewSwitch from './ViewSwitch.svelte';

	const isWide = $derived(wide());
	const view = $derived<View>(viewOf(page.url.pathname) ?? 'month');
	const today = $derived(clock.today);
	const date = $derived(readDay(page.url.searchParams.get('d'), today));
	const none = new Set<string>();
	const data = $derived({
		today,
		events: calendar.events,
		overrides: calendar.overrides,
		members: calendar.members,
		confirmations: calendar.confirmations,
		selected: isWide ? new Set(ui.filter) : none
	});

	let windowHeight = $state(800);
	/** What's above the calendar: its head, "Now", a notice. */
	let above = $state(0);
	/** Wide: what's left for the month's weeks, under their names (24 px) and over the page's end (32 px). */
	const room = $derived(windowHeight - above - 24 - 32);
	const month = $derived(
		view === 'month'
			? monthView({ ...data, month: date.toPlainYearMonth(), openAll: isWide, room })
			: null
	);
	const days = $derived(view === 'day' ? [date] : view === 'week' ? weekDays(date) : []);
	const grid = $derived(
		days.length
			? timeGrid({
					...data,
					days,
					now: clock.now,
					maxCols: view === 'week' && !isWide ? 2 : 3,
					maxLanes: isWide ? 3 : 2,
					fit: view === 'day'
				})
			: null
	);
	const deadlines = $derived(view === 'month' && !isWide ? deadlineRows(data) : null);

	// The week's month is its Thursday's, as ISO weeks count.
	const titled = $derived(view === 'week' ? weekDays(date)[3]! : date);
	const title = $derived(
		view === 'day'
			? { name: longDate(date, today), year: '' }
			: monthTitle(titled.toPlainYearMonth())
	);

	const href = (to: View, at = date) => viewHref(to, at, today);
	const dayHref = (at: Temporal.PlainDate) => href('day', at);
	const go = (at: Temporal.PlainDate) => goto(href(view, at), { replace: true, reset: false });

	let touch: { x: number; y: number } | null = null;
	function ontouchstart(event: TouchEvent) {
		const point = event.touches[0];
		touch = event.touches.length === 1 && point ? { x: point.clientX, y: point.clientY } : null;
	}
	function ontouchend(event: TouchEvent) {
		const point = event.changedTouches[0];
		if (!touch || !point) return;
		const direction = swipeDirection(point.clientX - touch.x, point.clientY - touch.y);
		touch = null;
		if (direction) void go(step(view, date, direction, today));
	}
</script>

<svelte:head><title>{title.name} · {t.app.name}</title></svelte:head>

<svelte:window bind:innerHeight={windowHeight} />

{#snippet switcher()}
	<ViewSwitch current={view} href={(to) => href(to)} />
{/snippet}

<div class="flow-root" bind:offsetHeight={above}>
	<CalendarHeader
		title={title.name}
		muted={title.year}
		size={isWide ? 'week' : view}
		previous={t.views.previous[view]}
		next={t.views.next[view]}
		onprevious={() => go(step(view, date, -1, today))}
		onnext={() => go(step(view, date, 1, today))}
		ontoday={() => go(today)}
		middle={isWide ? switcher : undefined}
	/>

	{#if !isWide}
		<div class="px-4 pb-2">{@render switcher()}</div>
	{/if}

	<div role="status">
		{#if calendar.isOffline}
			<p class="mx-4 mb-2 rounded-row bg-waiting px-3 py-2 fs-14 font-medium text-on-waiting">
				{t.home.offline}
			</p>
		{/if}
	</div>
	{#if page.url.pathname === '/'}
		<NowStrip />
		<div class="mb-2"><NotificationReminder /></div>
		{#if calendar.ready && !calendar.events.length}
			<p class="mx-4 mb-2 rounded-row bg-surface-muted px-3 py-2.5 fs-15 text-ink-soft">
				{t.home.empty}
			</p>
		{/if}
	{/if}
</div>

<!-- A swipe is a shortcut for ‹ and ›, which are buttons above. -->
<div role="presentation" class="touch-pan-y" {ontouchstart} {ontouchend} data-calendar={view}>
	{#if month}
		<MonthGrid rows={month} openAll={isWide} {dayHref} weekHref={(at) => href('week', at)} />
		{#if deadlines}
			<Deadlines rows={deadlines.rows} more={deadlines.more} {today} />
		{/if}
	{:else if grid}
		{#if view === 'day'}
			<nav aria-label={t.views.week} class="grid grid-cols-7 border-b border-line-soft">
				{#each weekDays(date) as day (day.toString())}
					<a
						href={dayHref(day)}
						aria-current={day.equals(date) ? 'page' : undefined}
						class="holdable flex min-h-12 flex-col items-center justify-center py-1"
						{@attach holdDay(() => ({ date: day }))}
					>
						<span class="text-[11px] font-medium text-ink-faint">
							{t.weekdaysShort[day.dayOfWeek - 1]}
						</span>
						<span
							class={[
								'inline-flex size-7 items-center justify-center rounded-full text-[16px] font-semibold',
								day.equals(date)
									? day.equals(today)
										? 'bg-accent text-on-accent'
										: 'bg-primary text-on-primary'
									: day.equals(today) && 'text-accent'
							]}
						>
							{day.day}
						</span>
					</a>
				{/each}
			</nav>
		{/if}
		<TimeGridView {grid} variant={view === 'day' ? 'day' : isWide ? 'wide' : 'week'} {dayHref} />
	{/if}
</div>
