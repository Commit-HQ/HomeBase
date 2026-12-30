<script lang="ts">
	// One onboarding screen: one task, a title and a sentence, the content, and the main action at
	// the bottom, 64 px, where a thumb reaches it. No bottom bar: there's nothing to go to yet. The title takes
	// focus when the screen appears, so a screen reader starts reading at the new task.
	import { language, localeNames, locales, t } from '#lib/i18n';
	import { chooseLanguage } from '#lib/language.ts';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import type { Snippet } from 'svelte';

	let {
		title,
		lead,
		back,
		languages = false,
		children,
		actions
	}: {
		title: string;
		lead?: string;
		back?: () => void;
		/** Offers the app's other language: on a first screen, before there's anything to lose by it. */
		languages?: boolean;
		children?: Snippet;
		actions?: Snippet;
	} = $props();

	const other = locales.find((locale) => locale !== language)!;

	let heading = $state<HTMLHeadingElement>();
	$effect(() => heading?.focus());
</script>

<svelte:head><title>{title} · {t.app.name}</title></svelte:head>

<main
	class="mx-auto flex min-h-dvh max-w-[30rem] flex-col px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]"
>
	<div class="flex h-12 items-center">
		{#if back}<IconButton icon="back" label={t.actions.back} onclick={back} />{/if}
		{#if languages}
			<div class="ml-auto" lang={other}>
				<Button variant="quiet" onclick={() => void chooseLanguage(other)}>
					{localeNames[other]}
				</Button>
			</div>
		{/if}
	</div>
	<h1
		bind:this={heading}
		tabindex="-1"
		class="mt-3 font-display fs-28 leading-tight font-semibold tracking-[-0.01em] focus:outline-none"
	>
		{title}
	</h1>
	{#if lead}<p class="mt-2 fs-16 leading-relaxed text-ink-soft">{lead}</p>{/if}
	<div class="mt-6 flex flex-1 flex-col gap-4">
		{@render children?.()}
	</div>
	{#if actions}<div class="mt-6 flex flex-col gap-2">{@render actions()}</div>{/if}
</main>
