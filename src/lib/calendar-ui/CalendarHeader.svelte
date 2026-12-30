<script lang="ts" module>
	// A calendar screen's head: its title, then ‹ Today › on the right, the same on every view, so
	// moving on and coming back to today is always in one place. Swiping does the same on a phone.
	export type HeadSize = 'month' | 'week' | 'day';

	const sizes: Record<HeadSize, string> = {
		// 28 px for a month, 24 px for a week; a day's 22 px less 4, as ‹ › share its line on a phone,
		// which also leaves large text less room to grow.
		month: 'text-[length:min(1.75rem,36px)] tracking-[-0.01em]',
		week: 'fs-24',
		day: 'fs-18'
	};
</script>

<script lang="ts">
	import { t } from '#lib/i18n';
	import Icon from '#lib/ui/Icon.svelte';
	import type { Snippet } from 'svelte';

	let {
		title,
		muted = '',
		size,
		previous,
		next,
		onprevious,
		onnext,
		ontoday,
		middle
	}: {
		title: string;
		/** After the title, in grey: E2's year. */
		muted?: string;
		size: HeadSize;
		previous: string;
		next: string;
		onprevious: () => void;
		onnext: () => void;
		ontoday: () => void;
		/** Wide: Day · Week · Month between the title and the arrows. */
		middle?: Snippet;
	} = $props();

	const arrow =
		'inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink transition-transform duration-150 active:scale-[0.97] hover:bg-fill';
</script>

<header class="flex min-h-16 items-center justify-between gap-2 py-2 pr-2 pl-4">
	<h1
		class={['min-w-0 font-display leading-tight font-semibold text-balance', sizes[size]]}
		data-calendar-title
	>
		{title}{#if muted}{' '}<span class="font-medium text-ink-faint">{muted}</span>{/if}
	</h1>
	{#if middle}
		<div class="w-[22rem] shrink-0">{@render middle()}</div>
	{/if}
	<div class="flex shrink-0 items-center">
		<button type="button" class={arrow} aria-label={previous} onclick={onprevious}>
			<Icon name="back" size={20} />
		</button>
		<button
			type="button"
			class="min-h-11 rounded-full border border-line-strong bg-canvas px-3.5 text-sm font-semibold text-ink transition-transform duration-150 active:scale-[0.97]"
			onclick={ontoday}
		>
			{t.home.today}
		</button>
		<button type="button" class={arrow} aria-label={next} onclick={onnext}>
			<Icon name="forward" size={20} />
		</button>
	</div>
</header>
