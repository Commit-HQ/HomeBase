<script lang="ts">
	// "Add a phone": a code for one new phone, valid 10 minutes and once. The new phone scans the
	// QR with its camera, which opens `/pridruzi#kod=…`, or someone types the eight characters. "Send the link"
	// hands the same link to a chat, for a phone that isn't in the room. The server issues a new code each time
	// this opens; three may be active at once.
	import type { JoinCode } from '#lib/api.ts';
	import { api, errorCode } from '#lib/api-client.ts';
	import { t } from '#lib/i18n';
	import Button from '#lib/ui/Button.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import { onMount } from 'svelte';
	import JoinQr from './JoinQr.svelte';

	let joinCode = $state<JoinCode>();
	let problem = $state('');
	let said = $state('');
	let busy = $state(false);
	let time = $state(Date.now());

	const minutesLeft = $derived(
		joinCode ? Math.max(0, Math.ceil((joinCode.expiresAt - time) / 60_000)) : 0
	);
	const expired = $derived(Boolean(joinCode) && joinCode!.expiresAt <= time);

	async function issue() {
		if (busy) return;
		busy = true;
		problem = '';
		said = '';
		try {
			joinCode = await api<JoinCode>('POST', '/api/join-codes');
			time = Date.now();
		} catch (error) {
			problem = errorCode(error) === 'network' ? t.errors.network : t.errors.other;
		} finally {
			busy = false;
		}
	}

	async function share(link: string) {
		said = '';
		const shared = { title: t.app.name, text: t.addPhone.shareText, url: link };
		if (navigator.share && navigator.canShare?.(shared) !== false) {
			try {
				await navigator.share(shared);
				return;
			} catch (error) {
				// Closing the share sheet is a choice, not a failure.
				if (error instanceof DOMException && error.name === 'AbortError') return;
			}
		}
		try {
			await navigator.clipboard.writeText(link);
			said = t.addPhone.copied;
		} catch {
			said = link;
		}
	}

	onMount(() => {
		void issue();
		const ticking = setInterval(() => (time = Date.now()), 5_000);
		return () => clearInterval(ticking);
	});
</script>

<div class="flex flex-col gap-4">
	<p class="fs-16 leading-relaxed text-ink-soft">{t.addPhone.lead}</p>
	{#if joinCode}
		<JoinQr code={joinCode} {expired} />
		<p class="text-center fs-15 text-ink-soft" aria-live="polite">
			{expired ? t.addPhone.expired : t.addPhone.validFor(minutesLeft)}
		</p>
		{#if expired}
			<Button size="cta" disabled={busy} onclick={issue}>{t.addPhone.newCode}</Button>
		{:else}
			<Button variant="secondary" size="row" onclick={() => share(joinCode!.link)}>
				{t.addPhone.share}
			</Button>
		{/if}
		{#if said}<Notice>{said}</Notice>{/if}
	{:else if problem}
		<Notice tone="problem">{problem}</Notice>
		<Button size="cta" disabled={busy} onclick={issue}>{t.actions.tryAgain}</Button>
	{:else}
		<div class="mx-auto aspect-square w-full max-w-[16rem] rounded-card bg-fill"></div>
	{/if}
</div>
