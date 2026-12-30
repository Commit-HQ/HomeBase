<script lang="ts">
	// "Add your phone": the last step after joining on a computer. The QR carries a
	// handoff code for this person, so the phone that scans it signs in as them without "Who are you?": an iPhone
	// installs first and its Home Screen app claims; Android claims in Chrome, then installs. The computer stays
	// signed in either way. The code renews itself while the step is open; "Done" goes home.
	import { keepHandoffCode } from '#lib/family/handoff.svelte.ts';
	import JoinQr from '#lib/family/JoinQr.svelte';
	import { t } from '#lib/i18n';
	import Button from '#lib/ui/Button.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import Screen from './Screen.svelte';

	let { onskip }: { onskip: () => void } = $props();

	const handoff = keepHandoffCode();
</script>

<Screen title={t.addYourPhone.title} lead={t.addYourPhone.lead}>
	{#if handoff.current}
		<JoinQr code={handoff.current} />
		<p class="text-center fs-15 text-ink-soft">{t.addYourPhone.renews}</p>
	{:else if handoff.failed}
		<Notice tone="problem">{t.errors.network}</Notice>
	{:else}
		<div class="mx-auto aspect-square w-full max-w-[16rem] rounded-card bg-fill"></div>
	{/if}
	{#snippet actions()}
		<Button variant="quiet" size="row" onclick={onskip}>{t.addYourPhone.done}</Button>
	{/snippet}
</Screen>
