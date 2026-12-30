<script lang="ts">
	// A round 44 px button with only an icon, such as Close on a sheet. The label is for screen readers.
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon, { type IconName } from './Icon.svelte';

	let {
		icon,
		label,
		...rest
	}: Omit<HTMLButtonAttributes, 'class' | 'style' | 'type' | 'children'> & {
		icon: IconName;
		label: string;
	} = $props();
</script>

<button
	type="button"
	class="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-line-strong bg-canvas text-ink transition-transform duration-150 active:scale-[0.97]"
	aria-label={label}
	{...rest}
>
	<Icon name={icon} size={20} />
</button>
