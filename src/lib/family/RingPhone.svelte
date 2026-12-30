<script lang="ts">
	// What's left to do on Apple's or Google's page to make someone's phone ring, and the way there (ring.ts).
	import type { Device, Member } from '#lib/api.ts';
	import { t } from '#lib/i18n';
	import { finderAddress, finderOf } from '#lib/ring.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';

	let { member, phone }: { member: Member; phone: Device } = $props();

	const finder = $derived(finderOf(phone));
</script>

{#if finder}
	{const words = $derived(t.ring[finder])}
	<div class="flex items-center gap-3">
		<Avatar color={member.color} glyph={member.glyph} />
		<span class="min-w-0 fs-17 font-semibold break-words">
			{t.family.device(member.name, t.devices[phone.label])}
		</span>
	</div>
	<p class="mt-3.5 mb-2.5 fs-15 text-ink-soft">{words.intro}</p>
	<ol
		class="divide-y divide-line-soft rounded-card border border-line bg-surface-raised fs-15 leading-snug"
	>
		{#each words.steps as step, index (index)}
			<li class="flex items-start gap-3 px-3.5 py-3">
				<span
					aria-hidden="true"
					class="flex size-6 shrink-0 items-center justify-center rounded-full bg-fill fs-13 font-semibold"
				>
					{index + 1}
				</span>
				<span class="min-w-0 pt-px">{step}</span>
			</li>
		{/each}
	</ol>
	<p class="mt-3 mb-4 fs-14 text-ink-muted">{words.note}</p>
	<Button size="cta" href={finderAddress[finder]} newTab>
		{words.open}
		<Icon name="external" size={20} />
	</Button>
{/if}
