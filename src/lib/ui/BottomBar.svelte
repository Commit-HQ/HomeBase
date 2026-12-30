<script lang="ts">
	// The bottom bar: Calendar · Lists · + · Family, 88 px above the home indicator, with + as
	// a 58 px circle lifted out of the bar, in the middle on every screen, so + is always in the same place. From 1024 px the
	// left column (Rail.svelte) takes its place. Its labels grow with the phone's text only as far as they fit.
	import { page } from '$app/state';
	import { t } from '#lib/i18n';
	import Icon, { type IconName } from './Icon.svelte';

	/** `onadd` gets the + button, for the sheet it opens to give focus back to. */
	let {
		onadd,
		calendarShown
	}: { onadd: (button: HTMLButtonElement) => void; calendarShown: boolean } = $props();

	type Tab = { href: string; label: string; icon: IconName; current: boolean };
	const calendar = $derived<Tab>({
		href: '/',
		label: t.nav.calendar,
		icon: 'calendar',
		current: calendarShown
	});
	const lists = $derived<Tab>({
		href: '/popisi',
		label: t.nav.lists,
		icon: 'lists',
		current: page.url.pathname === '/popisi'
	});
	const family = $derived<Tab>({
		href: '/obitelj',
		label: t.nav.family,
		icon: 'family',
		current: page.url.pathname === '/obitelj'
	});
</script>

{#snippet tab({ href, label, icon, current }: Tab)}
	<a
		{href}
		aria-current={current ? 'page' : undefined}
		class="flex min-h-12 flex-col items-center gap-[3px] text-[length:min(0.6875rem,15px)] font-medium text-ink-muted aria-[current=page]:font-semibold aria-[current=page]:text-accent"
	>
		<Icon name={icon} />
		{label}
	</a>
{/snippet}

<nav
	aria-label={t.nav.label}
	data-bottom-bar
	class="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-canvas pb-[env(safe-area-inset-bottom)] lg:hidden"
>
	<div class="mx-auto grid h-[88px] max-w-[30rem] grid-cols-5 items-start pt-2.5">
		{@render tab(calendar)}
		{@render tab(lists)}
		<div class="flex justify-center">
			<button
				type="button"
				aria-label={t.nav.add}
				class="-mt-[26px] flex size-[58px] items-center justify-center rounded-full border-4 border-canvas bg-primary text-on-primary shadow-fab transition-transform duration-150 active:scale-[0.97]"
				onclick={(event) => onadd(event.currentTarget)}
			>
				<Icon name="plus" strokeWidth={2.5} />
			</button>
		</div>
		<div class="col-span-2">{@render tab(family)}</div>
	</div>
</nav>
