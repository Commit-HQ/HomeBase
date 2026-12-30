<script lang="ts">
	// A list's order: three choices, each saying what it does, and the learned one how much it has learned.
	import { t } from '#lib/i18n';
	import { sortings, type Sorting } from '#lib/lists.ts';

	let {
		value = $bindable(),
		trips
	}: {
		value: Sorting;
		/** How many trips to the shop the learned order knows. */
		trips: number;
	} = $props();
	const id = $props.id();
</script>

<fieldset>
	<legend class="fs-13 font-medium text-ink-muted">{t.lists.sorting}</legend>
	<div class="mt-1.5 overflow-hidden rounded-row border border-line-strong bg-canvas">
		{#each sortings as sorting (sorting)}
			{const hint = $derived(
				[t.lists.sortingHints[sorting], sorting === 'route' && t.lists.learned(trips)]
					.filter(Boolean)
					.join(' ')
			)}
			<label
				class="relative flex cursor-pointer items-start gap-3 border-line-soft px-4 py-3.5 not-first:border-t has-focus-visible:outline-2 has-focus-visible:-outline-offset-3 has-focus-visible:outline-ink"
			>
				<input
					type="radio"
					name="{id}-sorting"
					value={sorting}
					bind:group={value}
					aria-describedby={hint ? `${id}-${sorting}` : undefined}
					class="size-6 shrink-0 appearance-none rounded-full border-2 border-line-control bg-canvas transition-[border-width] duration-150 outline-none checked:border-[7px] checked:border-primary"
				/>
				<span class="min-w-0">
					<span class="block fs-16 font-medium">{t.lists.sortings[sorting]}</span>
					{#if hint}
						<span id="{id}-{sorting}" class="block fs-14 text-ink-muted">{hint}</span>
					{/if}
				</span>
			</label>
		{/each}
	</div>
</fieldset>
