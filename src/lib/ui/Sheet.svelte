<script lang="ts">
	// A bottom sheet on the native <dialog>: showModal() makes the page behind inert, moves
	// focus in, and closes on Escape and, through Chrome's close watcher, on Android's back. Focus goes back
	// to what opened it: the focused element, or `opener` where a tap focuses nothing, as on iPhone. A tap on
	// the backdrop closes it too; app.css keeps the page behind from scrolling, iPhone included. From 1024 px it is
	// a dialog in the middle of the screen.
	import { t } from '#lib/i18n';
	import type { Snippet } from 'svelte';
	import IconButton from './IconButton.svelte';

	let {
		open = $bindable(false),
		title,
		badge,
		opener,
		children
	}: {
		open?: boolean;
		title: string;
		/** A small word beside the title, such as a reminder's profile. */
		badge?: string;
		/** What gets focus back when nothing was focused, such as the button that opened it. */
		opener?: HTMLElement | null;
		children: Snippet;
	} = $props();

	const id = $props.id();
	let dialog = $state<HTMLDialogElement>();
	let returnTo: HTMLElement | null | undefined;

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) {
			const focused = document.activeElement;
			returnTo = focused instanceof HTMLElement && focused !== document.body ? focused : opener;
			dialog.showModal();
		} else if (!open && dialog.open) {
			dialog.close();
		}
	});

	// However it closes: Escape, back, the close button, the backdrop, or `open` turning false.
	function onclose() {
		open = false;
		returnTo?.focus();
		returnTo = null;
	}

	// The backdrop is the dialog element itself; its content fills it, so a tap there is never the dialog.
	function onclick(event: MouseEvent) {
		if (event.target === dialog) dialog.close();
	}
</script>

<dialog
	bind:this={dialog}
	aria-labelledby="{id}-title"
	class="sheet mx-auto mt-auto mb-0 max-h-[calc(100dvh-2.5rem)] w-full max-w-[30rem] rounded-t-sheet border-0 bg-surface-sunken p-0 text-ink shadow-sheet lg:my-auto lg:max-w-[34rem] lg:rounded-sheet"
	{onclose}
	{onclick}
>
	<div class="flex max-h-[inherit] flex-col">
		<div
			class="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-line-strong lg:invisible"
			aria-hidden="true"
		></div>
		<header class="flex shrink-0 items-center justify-between gap-3 px-5 pt-2 pb-3">
			<h2 id="{id}-title" class="min-w-0 font-display text-xl font-semibold">{title}</h2>
			{#if badge}
				<span class="ml-auto rounded-row bg-fill px-2.5 py-1 fs-12 font-semibold">
					{badge}
				</span>
			{/if}
			<IconButton icon="close" label={t.actions.close} onclick={() => dialog?.close()} />
		</header>
		<div
			class="overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
		>
			{@render children()}
		</div>
	</div>
</dialog>

<style>
	/* Slides up from the bottom and back down, 200 ms; app.css turns it off under reduced motion. */
	.sheet {
		transform: translateY(100%);
		transition:
			transform 200ms ease-out,
			overlay 200ms allow-discrete,
			display 200ms allow-discrete;
	}
	.sheet[open] {
		transform: none;
	}
	@starting-style {
		.sheet[open] {
			transform: translateY(100%);
		}
	}
	/* Wide: fades in place, a little larger than it ends. */
	@media (min-width: 1024px) {
		.sheet {
			transform: scale(0.97);
			opacity: 0;
			transition:
				transform 150ms ease-out,
				opacity 150ms ease-out,
				overlay 150ms allow-discrete,
				display 150ms allow-discrete;
		}
		.sheet[open] {
			transform: none;
			opacity: 1;
		}
		@starting-style {
			.sheet[open] {
				transform: scale(0.97);
				opacity: 0;
			}
		}
	}
	.sheet::backdrop {
		background: var(--scrim);
		opacity: 0;
		transition:
			opacity 200ms ease-out,
			overlay 200ms allow-discrete,
			display 200ms allow-discrete;
	}
	.sheet[open]::backdrop {
		opacity: 1;
	}
	@starting-style {
		.sheet[open]::backdrop {
			opacity: 0;
		}
	}
</style>
