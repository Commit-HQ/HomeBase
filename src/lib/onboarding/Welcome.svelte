<script lang="ts">
	// The steps right after joining (src/lib/welcome.ts). On Android the phone joined in its
	// browser, so it installs now (InstallStep, with a handoff code in case the app doesn't share the browser's
	// cookies). Then one explained tap turns on notifications, and the server's test notification says they
	// work. "Not now" is fine: the home screen offers it again, quietly. A computer ends with "Add your
	// mobitel".
	import { t } from '#lib/i18n';
	import { install, isStandalone } from '#lib/installing.svelte.ts';
	import { enable, notificationState, type Enabled } from '#lib/notifications.ts';
	import { continueWelcome, session } from '#lib/session.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { welcomeAfterNotifications } from '#lib/welcome.ts';
	import { onMount } from 'svelte';
	import AddYourPhone from './AddYourPhone.svelte';
	import InstallStep from './InstallStep.svelte';
	import Screen from './Screen.svelte';

	let working = $state(false);
	let outcome = $state<Enabled>();

	const afterNotifications = () => continueWelcome(welcomeAfterNotifications(install.platform));

	/** Goes to the notification step, or past it where there's nothing to ask. */
	async function toNotifications() {
		const state = await notificationState();
		if (state === 'unsupported' || state === 'on') afterNotifications();
		else continueWelcome('notifications');
	}

	onMount(() => {
		// The installed app, opened after installing from Chrome.
		if (session.welcome === 'install' && isStandalone()) void toNotifications();
		else if (session.welcome === 'notifications') void toNotifications();
	});

	async function turnOn() {
		working = true;
		outcome = await enable();
		working = false;
		// A moment to read "Obavijesti rade.", then on.
		if (outcome.state === 'on') setTimeout(afterNotifications, 1500);
	}
</script>

{#if session.welcome === 'install'}
	<InstallStep oncontinue={() => void toNotifications()} />
{:else if session.welcome === 'phone'}
	<AddYourPhone onskip={() => continueWelcome(undefined)} />
{:else}
	<Screen title={t.notifications.title} lead={t.notifications.lead}>
		<div class="flex justify-center py-6" aria-hidden="true">
			<span class="flex size-24 items-center justify-center rounded-full bg-fill text-ink">
				<Icon name="bell" size={44} strokeWidth={1.75} />
			</span>
		</div>
		{#if outcome?.say}
			<Notice tone={outcome.state === 'on' ? 'info' : 'problem'}>
				{#if outcome.state === 'blocked'}<strong class="font-semibold">
						{t.notifications.blockedTitle}.
					</strong>{/if}
				{outcome.say}
			</Notice>
		{/if}
		{#snippet actions()}
			{#if outcome?.state === 'on' || outcome?.state === 'blocked'}
				<Button size="cta" onclick={afterNotifications}>{t.actions.next}</Button>
			{:else}
				<Button size="cta" disabled={working} onclick={turnOn}>
					{working ? t.notifications.working : t.notifications.turnOn}
				</Button>
				<Button variant="quiet" size="row" onclick={afterNotifications}>
					{t.actions.notNow}
				</Button>
			{/if}
		{/snippet}
	</Screen>
{/if}
