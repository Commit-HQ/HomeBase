<script lang="ts">
	// Day · Week · Month: three links in one grey track, the current one raised. Links,
	// because each view has its own address (src/lib/views/nav.ts), so back returns to where you were.
	import { t } from '#lib/i18n';
	import type { View } from '#lib/views/nav.ts';

	let { current, href }: { current: View; href: (view: View) => string } = $props();

	const views: View[] = ['day', 'week', 'month'];
</script>

<nav
	aria-label={t.views.label}
	class="grid grid-cols-3 gap-[3px] rounded-row bg-fill p-[3px]"
	data-view-switch
>
	{#each views as view (view)}
		<a
			href={href(view)}
			aria-current={view === current ? 'page' : undefined}
			class="flex min-h-11 items-center justify-center rounded-[9px] text-sm font-medium text-ink aria-[current=page]:bg-canvas aria-[current=page]:font-semibold aria-[current=page]:shadow-[0_1px_2px_var(--line-strong)]"
		>
			{t.views[view]}
		</a>
	{/each}
</nav>
