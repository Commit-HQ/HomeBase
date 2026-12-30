<script lang="ts">
	// Every screen's frame. Who may see what is decided here: a device without a session sees
	// only how to get in (Onboarding), one that has just joined sees the steps after joining (Welcome), and a
	// signed-in one sees the app: the bottom bar on a phone, the left column from 1024 px, the quick entry
	// from + or "New", an occurrence's card, and a reminder's, which a notification opens. /dijagnostika is open
	// to all. While signed in the store runs (cache, sync, outbox) with the real-time channel feeding it; a
	// removed device (`revoked`, 4001, or any 401) goes back to the join screen and forgets the family's calendar.
	import '../app.css';
	import { goto } from '$app/navigation';
	import { page, updated } from '$app/state';
	import CalendarScreen from '#lib/calendar-ui/CalendarScreen.svelte';
	import EventDetail from '#lib/calendar-ui/EventDetail.svelte';
	import QuickEntry from '#lib/calendar-ui/QuickEntry.svelte';
	import ReminderCard from '#lib/calendar-ui/ReminderCard.svelte';
	import SidePanel from '#lib/calendar-ui/SidePanel.svelte';
	import {
		hold,
		hush,
		release,
		runClock,
		say,
		screen,
		toast,
		ui,
		watchKeyboard,
		wide
	} from '#lib/calendar-ui/ui.svelte.ts';
	import { runChannel } from '#lib/channel.svelte.ts';
	import { instanceKey, standings } from '#lib/calendar';
	import { t } from '#lib/i18n';
	import { syncLanguage } from '#lib/language.ts';
	import { addToList } from '#lib/lists-ui/state.svelte.ts';
	import { closeNotifications, syncSubscription } from '#lib/notifications.ts';
	import Onboarding from '#lib/onboarding/Onboarding.svelte';
	import Welcome from '#lib/onboarding/Welcome.svelte';
	import { isAppPath } from '#lib/push.ts';
	import { session, signOut, startSession } from '#lib/session.svelte.ts';
	import { calendar, runStore } from '#lib/store/app.ts';
	import ActionMenu from '#lib/ui/ActionMenu.svelte';
	import BottomBar from '#lib/ui/BottomBar.svelte';
	import Rail from '#lib/ui/Rail.svelte';
	import { adoptUpdates, checkForUpdate } from '#lib/update.ts';
	import { viewOf } from '#lib/views/nav.ts';

	let { children } = $props();

	let addButton = $state<HTMLButtonElement | null>(null);
	let main = $state<HTMLElement>();

	const open = $derived(page.url.pathname === '/dijagnostika');
	const calendarShown = $derived(viewOf(page.url.pathname, wide()) !== null);

	void startSession();

	$effect(() => adoptUpdates());
	$effect(() => {
		if (updated.current) void checkForUpdate();
	});
	$effect(() => runClock());
	$effect(() => watchKeyboard());
	$effect(() => {
		if (!session.signedIn) return;
		// Keeps this device's push subscription with its session, as after joining again.
		void syncSubscription().catch(() => {});
		void syncLanguage().catch(() => {});
		const stopStore = runStore();
		const stopChannel = runChannel({
			onRevoked: signOut,
			onOpen: () => void calendar.sync(),
			onMessage: (message) => calendar.receive(message)
		});
		return () => {
			stopChannel();
			stopStore();
		};
	});
	// Signed out by the server: nothing of the family's stays on this device.
	$effect(() => {
		if (session.ready && !session.signedIn && !session.offline) void calendar.clear();
	});
	$effect(() => {
		if (!calendar.problem) return;
		say(t.detail.refused);
		calendar.problem = '';
	});

	// A notification's tap, with the app already open: the service worker says where to, and hears it was heard.
	$effect(() => {
		const onMessage = (event: MessageEvent) => {
			const { type, path } = (event.data ?? {}) as { type?: string; path?: unknown };
			if (type !== 'open' || !isAppPath(path)) return;
			event.ports[0]?.postMessage('turned');
			void goto(path);
		};
		navigator.serviceWorker?.addEventListener('message', onMessage);
		return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
	});
	// Answered here or on another phone: its notification has nothing left to ask.
	$effect(() => {
		if (!session.signedIn || !calendar.ready) return;
		const said = standings(calendar.confirmations);
		void closeNotifications((about) => {
			const own = said.get(instanceKey(about));
			return Boolean(own?.done || (own?.snooze?.until ?? 0) > Date.now());
		}).catch(() => {});
	});

	// + adds to what's on the screen: a thing to the list on Lists, an event everywhere else.
	function add(button: HTMLButtonElement) {
		if (page.url.pathname === '/popisi') return addToList();
		addButton = button;
		ui.spot = null;
		ui.adding = true;
	}
</script>

<svelte:window bind:innerWidth={screen.width} />

{#if !session.ready}
	<!-- The first answer from the server, or what the app remembered: a moment of empty canvas. -->
{:else if !session.signedIn && !open}
	{#key session.empty}<Onboarding />{/key}
{:else if session.welcome && !open}
	<Welcome />
{:else}
	{#if wide()}
		<!-- First with Tab: past the left column, whose small month alone is some forty links. -->
		<a
			href="#sadrzaj"
			class="sr-only rounded-full bg-canvas fs-15 font-semibold text-ink shadow-fab focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-30 focus:px-5 focus:py-3"
			onclick={(event) => {
				event.preventDefault();
				main?.focus();
			}}
		>
			{t.nav.skip}
		</a>
	{/if}
	<div class="lg:flex">
		<Rail onadd={add} {calendarShown}>
			{#if calendarShown}<SidePanel />{/if}
		</Rail>
		<main
			bind:this={main}
			id="sadrzaj"
			tabindex="-1"
			class="min-w-0 flex-1 pb-[calc(88px+env(safe-area-inset-bottom)+1rem)] outline-none lg:pb-8"
		>
			{#if calendarShown}
				<CalendarScreen />
			{:else}
				<div
					class={[
						'mx-auto max-w-[30rem]',
						page.url.pathname === '/obitelj' && 'lg:max-w-[60rem] lg:px-4',
						page.url.pathname === '/popisi' && 'lg:max-w-none lg:px-4'
					]}
				>
					{@render children()}
				</div>
			{/if}
		</main>
	</div>

	<BottomBar onadd={add} {calendarShown} />
	<QuickEntry bind:open={ui.adding} opener={addButton} />
	<EventDetail />
	<ReminderCard />
	<ActionMenu />

	<!-- Always here, only what's in it comes and goes: a screen reader announces what appears in it. -->
	<div role="status">
		{#key toast.count}
			{#if toast.message}
				<div
					class="fixed bottom-[calc(88px+env(safe-area-inset-bottom)+0.75rem)] left-1/2 z-20 flex w-max max-w-[min(30rem,calc(100vw-32px))] -translate-x-1/2 items-center rounded-[22px] bg-primary px-4 fs-14 font-medium text-on-primary shadow-fab lg:bottom-6"
					style:bottom={screen.keyboard ? `${screen.keyboard + 12}px` : undefined}
					data-toast
					role="presentation"
					onfocusin={hold}
					onfocusout={release}
					onmouseenter={hold}
					onmouseleave={release}
				>
					<!-- What's on a list can be long: two lines of it, and "Undo" always in reach. -->
					<p class="py-2.5">
						<span class="line-clamp-2 [overflow-wrap:anywhere]">{toast.message}</span>
					</p>
					{#if toast.action}
						<button
							type="button"
							class="-mr-2 ml-1 min-h-11 shrink-0 px-3 font-bold underline underline-offset-2"
							onclick={() => {
								toast.action?.run();
								hush();
							}}
						>
							{toast.action.label}
						</button>
					{/if}
				</div>
			{/if}
		{/key}
	</div>
{/if}
