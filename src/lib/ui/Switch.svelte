<script lang="ts">
	// A setting that's on or off: the whole row is the button, so the target is as wide as the
	// screen, and the change is made at once, with nothing to save.
	let {
		label,
		hint,
		checked,
		disabled = false,
		onchange
	}: {
		label: string;
		/** One line under the label. */
		hint?: string;
		checked: boolean;
		disabled?: boolean;
		onchange: (checked: boolean) => void;
	} = $props();
	const id = $props.id();
</script>

<button
	type="button"
	role="switch"
	aria-checked={checked}
	aria-labelledby="{id}-label"
	aria-describedby={hint ? `${id}-hint` : undefined}
	{disabled}
	class="flex min-h-16 w-full items-center justify-between gap-3 px-4 py-2 text-left disabled:opacity-60"
	onclick={() => onchange(!checked)}
>
	<span class="flex min-w-0 flex-col">
		<span id="{id}-label" class="fs-16 font-semibold">{label}</span>
		{#if hint}<span id="{id}-hint" class="fs-14 text-ink-muted">{hint}</span>{/if}
	</span>
	<span
		class={[
			'relative h-[26px] w-11 shrink-0 rounded-full transition-colors duration-150',
			checked ? 'bg-on' : 'bg-line-control'
		]}
	>
		<span
			class={[
				'absolute top-[3px] left-[3px] size-5 rounded-full bg-canvas transition-transform duration-150',
				checked && 'translate-x-[18px]'
			]}
		></span>
	</span>
</button>
