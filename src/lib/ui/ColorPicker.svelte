<script lang="ts">
	// The member colours as a radio group of 44 px swatches. Each swatch takes its colour from
	// `data-member`; the chosen one has a ring.
	import { t } from '#lib/i18n';
	import { memberColors, type MemberColor } from '#lib/members.ts';

	let { value = $bindable() }: { value: MemberColor } = $props();
	const id = $props.id();
</script>

<fieldset>
	<legend class="fs-13 font-medium text-ink-muted">{t.memberForm.color}</legend>
	<div class="mt-2 flex flex-wrap gap-3">
		{#each memberColors as color (color)}
			<label data-member={color} class="relative">
				<input
					type="radio"
					name="{id}-color"
					value={color}
					bind:group={value}
					class="peer absolute inset-0 size-11 cursor-pointer opacity-0"
				/>
				<span
					aria-hidden="true"
					class="block size-11 rounded-full bg-member ring-ink ring-offset-2 ring-offset-canvas transition-transform duration-150 peer-checked:ring-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ink peer-active:scale-[0.97]"
				></span>
				<span class="sr-only">{t.colors[color]}</span>
			</label>
		{/each}
	</div>
</fieldset>
