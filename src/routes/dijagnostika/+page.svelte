<script lang="ts">
	// A hidden page that shows, on a real phone, what the app rests on: the server and its Durable Object answer,
	// the WebSocket says hello and its ping comes back, where Temporal comes from, and which build this is. And
	// this device: its browser (0.2.1), platform, how it's shown, whether Chrome offered to install
	// (`beforeinstallprompt`), notification permission and push subscription, whether the server sees a session
	// here, and the real-time channel. Browser, display mode and session side by side show when a browser and
	// the installed app don't share cookies. Open without a session. "Check the time" runs the calendar's
	// date logic on this device's Temporal (docs/calendar.md): local ↔ UTC 2026–2036, the clock changes,
	// repeats, this year's holidays, month grids and the quick entry, with how long it took. F2b: the quick entry's
	// median time from + to Save on this device (under 5 s), and writes waiting to be sent.
	// How late the last ten reminders came to this device (under 60 s). How many of the family's reminders
	// in the last four weeks somebody confirmed (at least 90 %).
	import { version } from '$app/env';
	import {
		checkSocket,
		checkState,
		checkTime,
		lateness,
		type Check,
		type ServerState,
		type SocketResult,
		type TimeCheck
	} from '#lib/diagnostics.ts';
	import type { CheckGroup } from '#lib/calendar/selfcheck.ts';
	import { channel } from '#lib/channel.svelte.ts';
	import { entryTimes, median } from '#lib/entry-timer.ts';
	import { cache, calendar } from '#lib/store/app.ts';
	import { t } from '#lib/i18n';
	import { browserName } from '#lib/install.ts';
	import { displayMode, install } from '#lib/installing.svelte.ts';
	import { session } from '#lib/session.svelte.ts';
	import { temporal } from '#lib/temporal.ts';
	import { now, today, ZONE } from '#lib/time';
	import Button from '#lib/ui/Button.svelte';
	import { confirmedShare } from '#lib/views/status.ts';
	import { onMount } from 'svelte';

	const d = t.diagnostics;
	// This device's last 10 quick entries, as they were when the page opened.
	const entries = entryTimes();
	const entryMedian = median(entries);
	let server = $state<Check<ServerState>>();
	let socket = $state<Check<SocketResult>>();
	let clock = $state(now().toString());
	let permission = $state('');
	let subscribed = $state<boolean>();
	let mode = $state(displayMode());
	let time = $state<TimeCheck>();
	let late = $state<ReturnType<typeof lateness>>(null);

	const confirmed = $derived(confirmedShare(calendar, today()));

	const groups: CheckGroup[] = ['zone', 'recurrence', 'holidays', 'grid', 'parser'];
	const summary = $derived(
		groups.map((group) => {
			const results = time?.results.filter((result) => result.group === group) ?? [];
			return { group, passed: results.filter(({ ok }) => ok).length, total: results.length };
		})
	);
	const failures = $derived(
		time ? [...time.sweep.failures, ...time.results.filter(({ ok }) => !ok)] : []
	);
	const timeState = $derived(!time ? 'running' : failures.length ? 'fail' : 'pass');
	const short = (date: Temporal.PlainDate) => d.time.date(date.day, date.month);

	// Whether this device is signed in, as the server says from its cookie (not what the app remembered):
	// a browser and its installed app may differ, as when the app came from another browser.
	const serverSession = $derived(
		!server
			? d.waiting
			: !server.ok
				? d.failed
				: server.value.me
					? d.signedInAs(server.value.me.member.name)
					: server.value.signedIn
						? d.signedIn
						: d.signedOut
	);

	/** Notification permission and this browser's push subscription, as the browser reports them. */
	async function checkNotifications() {
		permission = 'Notification' in window ? Notification.permission : '—';
		try {
			const registration = await navigator.serviceWorker?.getRegistration();
			subscribed = Boolean(await registration?.pushManager?.getSubscription());
		} catch {
			subscribed = false;
		}
	}

	async function run() {
		server = undefined;
		socket = undefined;
		time = undefined;
		clock = now().toString();
		mode = displayMode();
		void checkNotifications();
		void cache.arrivals().then(
			(arrivals) => (late = lateness(arrivals)),
			() => {}
		);
		// The channel needs a session; without one there's nothing to try.
		const signedOut: Check<SocketResult> = { ok: false, error: d.signedOut, ms: 0 };
		[server, socket] = await Promise.all([
			checkState(),
			session.signedIn ? checkSocket() : signedOut
		]);
		// After the network checks, as the sweep keeps the page busy for a moment and would slow the ping.
		time = await checkTime();
	}

	onMount(() => void run());
</script>

<svelte:head><title>{d.title} · {t.app.name}</title></svelte:head>

{#snippet status(check: Check<unknown> | undefined)}
	{#if !check}
		<span class="text-ink-faint">{d.waiting}</span>
	{:else if check.ok}
		<span class="font-semibold text-on">{d.ok}</span>
		<span class="text-ink-faint">· {d.ms(check.ms)}</span>
	{:else}
		<span class="font-semibold text-accent">{d.failed}</span>
		<span class="text-ink-faint">· {check.error}</span>
	{/if}
{/snippet}

<header class="flex min-h-16 flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-2">
	<h1 class="font-display fs-28 font-semibold tracking-[-0.01em]">{d.title}</h1>
	<Button variant="secondary" onclick={run}>{d.rerun}</Button>
</header>

<dl class="mx-4 divide-y divide-line-soft rounded-card bg-surface-muted px-4 fs-15">
	<div class="py-3">
		<dt class="fs-13 text-ink-muted">{d.state}</dt>
		<dd class="mt-1">{@render status(server)}</dd>
		{#if server?.ok}
			<dd class="mt-1 font-mono fs-13 break-all text-ink-soft">
				{JSON.stringify(server.value)}
			</dd>
		{/if}
	</div>
	<div class="py-3">
		<dt class="fs-13 text-ink-muted">{d.socket}</dt>
		<dd class="mt-1">{@render status(socket)}</dd>
		{#if socket?.ok}
			<dd class="mt-1 text-ink-soft">{d.hello}: rev {socket.value.rev}</dd>
			<dd class="text-ink-soft">{d.pong}: {d.ms(socket.value.pongMs)}</dd>
		{/if}
	</div>
	<div class="py-3">
		<dt class="fs-13 text-ink-muted">{d.temporal}</dt>
		<dd class="mt-1 font-semibold">{temporal.source === 'native' ? d.native : d.polyfill}</dd>
	</div>
	<div class="py-3">
		<dt class="fs-13 text-ink-muted">{d.zone}</dt>
		<dd class="mt-1 font-mono fs-13 break-all text-ink-soft">{ZONE} · {clock}</dd>
	</div>
	<div class="py-3">
		<dt class="fs-13 text-ink-muted">{d.build}</dt>
		<dd class="mt-1 font-mono fs-13 break-all text-ink-soft">{version}</dd>
	</div>
	<div class="py-3">
		<dt class="fs-13 text-ink-muted">{d.entryMedian}</dt>
		<dd class="mt-1 font-semibold" data-entry-median>
			{entryMedian === null
				? d.entryNone
				: d.entryValue((entryMedian / 1000).toFixed(1), entries.length)}
		</dd>
	</div>
	<div class="py-3">
		<dt class="fs-13 text-ink-muted">{d.arrivals}</dt>
		<dd class="mt-1 font-semibold" data-arrivals>
			{late
				? d.arrivalsValue(late.inTime, late.count, (late.worst / 1000).toFixed(1))
				: d.arrivalsNone}
		</dd>
	</div>
	<div class="py-3">
		<dt class="fs-13 text-ink-muted">{d.confirmed}</dt>
		<dd class="mt-1 font-semibold" data-confirmed>
			{confirmed.all ? d.confirmedValue(confirmed.done, confirmed.all) : d.confirmedNone}
		</dd>
	</div>
	<div class="py-3">
		<dt class="fs-13 text-ink-muted">{d.outbox}</dt>
		<dd class="mt-1 font-semibold">{calendar.pendingCount}</dd>
		<dd class="text-ink-soft">{d.synced} rev {calendar.rev}</dd>
	</div>
</dl>

{#snippet verdict(ok: boolean)}
	<span class={['font-semibold', ok ? 'text-on' : 'text-accent']}>
		{ok ? d.time.passed : d.time.failed}
	</span>
{/snippet}

<h2 class="mx-4 mt-6 mb-2 fs-13 font-semibold tracking-[0.04em] text-ink-muted uppercase">
	{d.time.title}
</h2>
<dl
	data-time-check={timeState}
	class="mx-4 divide-y divide-line-soft rounded-card bg-surface-muted px-4 fs-15"
>
	<div class="py-3">
		<dt class="fs-13 text-ink-muted">{d.time.sweep}</dt>
		{#if time}
			<dd class="mt-1">
				{@render verdict(!time.sweep.failures.length)}
				<span class="text-ink-faint">· {d.time.instants(time.sweep.count)}</span>
			</dd>
			<dd class="text-ink-soft">{d.time.step(time.sweep.step)}</dd>
		{:else}
			<dd class="mt-1 text-ink-faint">{d.time.running}</dd>
		{/if}
	</div>
	{#each summary as { group, passed, total } (group)}
		<div class="flex items-baseline justify-between gap-4 py-3">
			<dt class="fs-13 text-ink-muted">{d.time.groups[group]}</dt>
			<dd class="text-right">
				{#if time}
					{@render verdict(passed === total)}
					<span class="text-ink-faint">· {d.time.count(passed, total)}</span>
				{:else}
					<span class="text-ink-faint">{d.time.running}</span>
				{/if}
			</dd>
		</div>
	{/each}
	{#if time}
		<div class="py-3">
			<dt class="fs-13 text-ink-muted">{d.time.holidays(time.holidays.year)}</dt>
			<dd class="mt-1 font-mono fs-13 text-ink-soft">
				{d.time.holidayDates(
					time.holidays.count,
					short(time.holidays.easter),
					short(time.holidays.corpusChristi)
				)}
			</dd>
		</div>
		<div class="flex items-baseline justify-between gap-4 py-3">
			<dt class="fs-13 text-ink-muted">{d.time.total}</dt>
			<dd class="text-right">
				{@render verdict(!failures.length)}
				<span class="text-ink-faint">
					· {d.ms(time.ms)} · {temporal.source === 'native' ? d.native : d.polyfill}
				</span>
			</dd>
		</div>
		{#each failures as failure, index (index)}
			<div class="py-3 font-mono fs-13 break-all">
				<dt class="font-semibold text-accent">{failure.name}</dt>
				<dd class="text-ink-soft">{d.time.got}: {failure.got}</dd>
				<dd class="text-ink-soft">{d.time.expected}: {failure.expected}</dd>
			</div>
		{/each}
	{/if}
</dl>

<h2 class="mx-4 mt-6 mb-2 fs-13 font-semibold tracking-[0.04em] text-ink-muted uppercase">
	{d.device}
</h2>
<dl class="mx-4 divide-y divide-line-soft rounded-card bg-surface-muted px-4 fs-15">
	{#snippet row(label: string, value: string)}
		<div class="flex items-baseline justify-between gap-4 py-3">
			<dt class="fs-13 text-ink-muted">{label}</dt>
			<dd class="text-right font-mono fs-13 break-all text-ink-soft">{value}</dd>
		</div>
	{/snippet}
	{@render row(d.browser, browserName(navigator.userAgent) ?? d.unknown)}
	{@render row(d.platform, install.platform)}
	{@render row(d.displayMode, mode)}
	{@render row(d.installPrompt, install.fired ? d.fired : d.notFired)}
	{@render row(d.installed, install.installed ? d.yes : d.no)}
	{@render row(d.permission, permission || d.waiting)}
	{@render row(d.subscription, subscribed === undefined ? d.waiting : subscribed ? d.yes : d.no)}
	{@render row(d.session, serverSession)}
	{@render row(d.channel, channel.status)}
</dl>
