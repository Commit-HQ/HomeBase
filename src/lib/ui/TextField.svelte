<script lang="ts" module>
	// A labelled text field: 56 px, 16 px or more so iOS doesn't zoom. `code` sets it for typed
	// codes, large and spaced; `longCode` the 12-symbol setup code, monospaced so its groups line up, and never
	// wider than the phone, however large its text. A problem shows under it, calmly, in the "waiting" colours rather than red.
	export type FieldLook = 'text' | 'code' | 'longCode';

	const looks: Record<FieldLook, string> = {
		text: 'min-h-14 fs-17',
		code: 'min-h-16 font-display fs-24 font-semibold tracking-[0.12em] uppercase placeholder:tracking-normal placeholder:normal-case',
		longCode:
			'min-h-16 font-mono text-[length:min(1.3125rem,6vw)] font-semibold tracking-[0.04em] uppercase'
	};
</script>

<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	let {
		label,
		value = $bindable(''),
		look = 'text',
		hint,
		problem,
		input = $bindable(),
		...rest
	}: Omit<HTMLInputAttributes, 'class' | 'style' | 'value'> & {
		label: string;
		value?: string;
		look?: FieldLook;
		hint?: string;
		/** What's wrong, said under the field. */
		problem?: string;
		input?: HTMLInputElement;
	} = $props();

	const id = $props.id();
</script>

<div>
	<label for="{id}-input" class="block fs-13 font-medium text-ink-muted">{label}</label>
	<input
		id="{id}-input"
		bind:this={input}
		bind:value
		aria-invalid={problem ? true : undefined}
		aria-describedby={problem ? `${id}-problem` : hint ? `${id}-hint` : undefined}
		class={[
			'mt-1.5 w-full rounded-row border border-line-strong bg-canvas px-4 text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none',
			looks[look]
		]}
		{...rest}
	/>
	{#if problem}
		<p
			id="{id}-problem"
			role="alert"
			class="mt-2 rounded-row bg-waiting px-3 py-2 fs-15 text-on-waiting"
		>
			{problem}
		</p>
	{:else if hint}
		<p id="{id}-hint" class="mt-2 fs-14 text-ink-faint">{hint}</p>
	{/if}
</div>
