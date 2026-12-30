<script lang="ts">
	// The quiet reminder after "Not now": one row on the home screen while notifications are off on
	// this phone. A tap turns them on straight away, as the notification step would; nothing nags beyond it.
	import { t } from '#lib/i18n';
	import { install } from '#lib/installing.svelte.ts';
	import { enable, notificationState, type Enabled } from '#lib/notifications.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { onMount } from 'svelte';

	const words = $derived(
		install.platform === 'computer' ? t.notifications.reminderComputer : t.notifications.reminder
	);
	let off = $state(false);
	let busy = $state(false);
	let outcome = $state<Enabled>();

	onMount(() => {
		void notificationState().then((state) => (off = state === 'off'));
	});

	async function turnOn() {
		busy = true;
		outcome = await enable();
		busy = false;
		if (outcome.state === 'on') setTimeout(() => (off = false), 2500);
	}
</script>

{#if off}
	<div class="mx-4 flex flex-col gap-2">
		{#if outcome?.say}
			<Notice tone={outcome.state === 'on' ? 'info' : 'problem'}>{outcome.say}</Notice>
		{:else}
			<button
				type="button"
				disabled={busy}
				class="flex min-h-14 w-full items-center gap-3 rounded-card border border-line bg-surface-raised px-4 py-2 text-left fs-15 font-medium text-ink transition-transform duration-150 active:scale-[0.99] disabled:opacity-60"
				onclick={turnOn}
			>
				<Icon name="bell" size={20} />
				<span class="flex-1">{busy ? t.notifications.working : words}</span>
			</button>
		{/if}
	</div>
{/if}
