<script lang="ts">
	// A list's colour: a radio group of small post-its, four in a row, so they're easy to hit with a thumb. The
	// chosen one has a ring and a tick, as colour alone says nothing to some. They keep their colours in Windows'
	// high contrast too: there's nothing else to choose by.
	import { t } from '#lib/i18n';
	import { papers, type Paper as PaperColor } from '#lib/lists.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import Paper from '#lib/ui/Paper.svelte';

	let { value = $bindable() }: { value: PaperColor } = $props();
	const id = $props.id();
</script>

<fieldset>
	<legend class="fs-13 font-medium text-ink-muted">{t.lists.color}</legend>
	<div class="mt-2 grid grid-cols-4 gap-3">
		{#each papers as paper (paper)}
			<label
				data-paper={paper}
				class="relative isolate flex h-14 cursor-pointer items-center justify-center rounded-[3px] ring-ink ring-offset-3 ring-offset-surface-sunken transition-transform duration-150 forced-color-adjust-none active:scale-[0.97] has-checked:ring-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-6 has-focus-visible:outline-ink"
			>
				<Paper size="swatch" />
				<input
					type="radio"
					name="{id}-paper"
					value={paper}
					bind:group={value}
					class="peer absolute inset-0 size-full cursor-pointer opacity-0"
				/>
				<span class="text-ink opacity-0 peer-checked:opacity-100">
					<Icon name="check" size={22} strokeWidth={3} />
				</span>
				<span class="sr-only">{t.lists.colors[paper]}</span>
			</label>
		{/each}
	</div>
</fieldset>
