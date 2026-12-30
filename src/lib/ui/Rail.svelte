<script lang="ts">
	// The wide screen's left column: what the bottom bar is on a phone, standing up. "New" on
	// top, in the same place on every screen, then Calendar, Lists and Family, then the calendar's side column when a
	// calendar is shown (`children`). Hidden under 1024 px, where the bottom bar is.
	import { page } from '$app/state';
	import { t } from '#lib/i18n';
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';
	import Icon, { type IconName } from './Icon.svelte';

	let {
		onadd,
		calendarShown,
		children
	}: {
		onadd: (button: HTMLButtonElement) => void;
		calendarShown: boolean;
		children?: Snippet;
	} = $props();

	type Tab = { href: string; label: string; icon: IconName; current: boolean };
	const tabs = $derived<Tab[]>([
		{ href: '/', label: t.nav.calendar, icon: 'calendar', current: calendarShown },
		{
			href: '/popisi',
			label: t.nav.lists,
			icon: 'lists',
			current: page.url.pathname === '/popisi'
		},
		{
			href: '/obitelj',
			label: t.nav.family,
			icon: 'family',
			current: page.url.pathname === '/obitelj'
		}
	]);
</script>

<aside
	class="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col overflow-y-auto border-r border-line bg-surface px-[18px] py-5 lg:flex"
>
	<div class="grid">
		<Button size="row" onclick={(event) => onadd(event.currentTarget)}>
			<Icon name="plus" size={20} strokeWidth={2.5} />
			{t.nav.add}
		</Button>
	</div>
	<nav aria-label={t.nav.label} class="mt-4 flex flex-col gap-1">
		{#each tabs as tab (tab.href)}
			<a
				href={tab.href}
				aria-current={tab.current ? 'page' : undefined}
				class="flex min-h-11 items-center gap-3 rounded-row px-3 fs-15 font-medium text-ink-muted aria-[current=page]:bg-fill aria-[current=page]:font-semibold aria-[current=page]:text-ink"
			>
				<Icon name={tab.icon} size={20} />
				{tab.label}
			</a>
		{/each}
	</nav>
	{@render children?.()}
</aside>
