<script lang="ts">
	// "This phone" (or "This computer") in Family: whether notifications work here and a test to prove it, the
	// app's language, installing when it runs in a browser, and signing this phone out.
	import { api, errorCode } from '#lib/api-client.ts';
	import { t } from '#lib/i18n';
	import { install, isStandalone } from '#lib/installing.svelte.ts';
	import {
		blockedHelp,
		enable,
		notificationState,
		sendTest,
		type NotificationState
	} from '#lib/notifications.ts';
	import InstallSteps from '#lib/onboarding/InstallSteps.svelte';
	import { session, signOut } from '#lib/session.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import { onMount } from 'svelte';
	import HandoffLine from './HandoffLine.svelte';
	import LanguageChoice from './LanguageChoice.svelte';

	let current = $state<NotificationState>();
	let busy = $state(false);
	let said = $state<{ text: string; problem: boolean }>();
	let installing = $state(false);
	let signingOut = $state(false);
	const standalone = isStandalone();
	const kind = $derived(install.platform === 'computer' ? 'computer' : 'phone');

	onMount(() => {
		void notificationState().then((found) => (current = found));
	});

	async function turnOn() {
		busy = true;
		said = undefined;
		const outcome = await enable();
		busy = false;
		if (outcome.state !== 'failed') current = outcome.state;
		// "Obavijesti rade." is what the switch already says once it's on.
		if (outcome.say && outcome.state !== 'on' && outcome.state !== 'blocked')
			said = { text: outcome.say, problem: true };
	}

	async function test() {
		busy = true;
		said = undefined;
		try {
			await sendTest();
			said = { text: t.notifications.testSent, problem: false };
		} catch (error) {
			const code = errorCode(error);
			// The push service forgot this phone, or the server never had it: turning on again fixes both.
			if (code === 'subscription_gone' || code === 'not_subscribed') current = 'off';
			said = {
				text: code === 'network' ? t.errors.network : t.notifications.failed,
				problem: true
			};
		} finally {
			busy = false;
		}
	}

	async function leave() {
		const deviceId = session.me?.deviceId;
		if (!deviceId) return;
		try {
			await api('DELETE', `/api/devices/${deviceId}`);
		} catch (error) {
			// Already gone counts as done; anything else leaves this phone signed in.
			if (errorCode(error) !== 'signed_out') {
				said = { text: t.errors.network, problem: true };
				return;
			}
		}
		signOut();
	}
</script>

<section class="mt-8 px-4" aria-labelledby="this-device">
	<h2 id="this-device" class="mb-2 fs-13 font-semibold tracking-[0.04em] text-ink-muted uppercase">
		{t.family.thisDevice[kind]}
	</h2>
	<div class="flex flex-col gap-3 rounded-card border border-line bg-surface-raised p-4">
		<div class="flex items-center gap-3">
			<span
				class="flex size-10 shrink-0 items-center justify-center rounded-full bg-fill text-ink"
				aria-hidden="true"
			>
				<Icon name="bell" size={20} />
			</span>
			<p class="fs-16 leading-snug">
				{#if current === 'on'}
					{t.notifications.stateOn}
				{:else if current === 'blocked'}
					{t.notifications.blockedTitle}.
				{:else if current === 'unsupported'}
					{t.notifications.unavailable}
				{:else if current === 'off'}
					{t.notifications.stateOff}
				{/if}
			</p>
		</div>
		{#if current === 'blocked'}
			<p class="fs-15 leading-relaxed text-ink-soft">{blockedHelp()}</p>
		{:else if current === 'on'}
			<Button variant="secondary" size="row" disabled={busy} onclick={test}>
				{t.notifications.test}
			</Button>
		{:else if current === 'off'}
			<Button variant="secondary" size="row" disabled={busy} onclick={turnOn}>
				{busy ? t.notifications.working : t.notifications.turnOn}
			</Button>
		{/if}
		{#if said}<Notice tone={said.problem ? 'problem' : 'info'}>{said.text}</Notice>{/if}
	</div>

	<div class="mt-3 rounded-card border border-line bg-surface-raised p-4"><LanguageChoice /></div>

	<div class="mt-3 flex flex-col gap-2">
		{#if !standalone}
			<Button variant="secondary" size="row" onclick={() => (installing = true)}>
				<Icon name="download" size={20} />
				{t.family.install}
			</Button>
		{/if}
		<Button variant="quiet" size="row" onclick={() => (signingOut = true)}>
			{t.family.signOut[kind]}
		</Button>
	</div>
</section>

{#if !standalone}
	<Sheet bind:open={installing} title={t.install.title}>
		<div class="flex flex-col gap-4">
			<InstallSteps link={location.origin} />
			<!-- An app from another browser wouldn't share this one's cookies (0.2.1). Only while open. -->
			{#if installing && (install.platform === 'android' || install.platform === 'android-other')}
				<HandoffLine />
			{/if}
		</div>
	</Sheet>
{/if}

<ConfirmDialog
	bind:open={signingOut}
	title={t.family.signOutTitle[kind]}
	body={t.family.signOutBody}
	confirm={t.family.signOut[kind]}
	onconfirm={() => void leave()}
/>
