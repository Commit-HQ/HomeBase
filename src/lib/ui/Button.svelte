<script lang="ts" module>
	// The one button. Screens choose a variant and a size and never change a button's colour or
	// height, so every button in the app looks and behaves alike. Every size is at least 44 px, and grows with larger
	// text instead of cutting it.
	export type Variant = 'primary' | 'secondary' | 'quiet';
	export type Size = 'pill' | 'row' | 'cta';

	const variants: Record<Variant, string> = {
		// Black, like + (red is for today and now, blue is a member's).
		primary: 'bg-primary text-on-primary',
		// The prototypes' outlined pill, such as "Today".
		secondary: 'border border-line-strong bg-canvas text-ink',
		quiet: 'bg-transparent text-ink hover:bg-fill'
	};

	const sizes: Record<Size, string> = {
		pill: 'min-h-11 rounded-full px-4 py-1 text-sm',
		row: 'min-h-13 rounded-card px-3 py-1.5 text-sm',
		cta: 'min-h-16 w-full rounded-cta px-4 py-2 text-lg'
	};
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	let {
		variant = 'primary',
		size = 'pill',
		type = 'button',
		href,
		newTab = false,
		children,
		...rest
	}: Omit<HTMLButtonAttributes, 'class' | 'style'> & {
		variant?: Variant;
		size?: Size;
		/** A link that looks like this button, such as "Open in Chrome". */
		href?: string;
		/** The link leaves the app, which stays open behind it. */
		newTab?: boolean;
		children: Snippet;
	} = $props();

	const classes = $derived([
		'inline-flex max-w-full shrink-0 items-center justify-center gap-2 font-semibold text-center transition-transform duration-150 select-none active:scale-[0.97] disabled:opacity-50',
		variants[variant],
		sizes[size]
	]);
</script>

{#if href}
	<a
		{href}
		target={newTab ? '_blank' : undefined}
		rel={newTab ? 'noopener noreferrer' : undefined}
		class={classes}
	>
		{@render children()}
	</a>
{:else}
	<button {type} class={classes} {...rest}>
		{@render children()}
	</button>
{/if}
