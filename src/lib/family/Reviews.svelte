<script lang="ts">
	// "Your reviews" in Family: the morning's and the evening's review, each person's own to turn
	// off, on every device of theirs. Edits need the network, as every change of a record does.
	import { t } from '#lib/i18n';
	import { session } from '#lib/session.svelte.ts';
	import { setReview } from '#lib/store/actions.ts';
	import { calendar } from '#lib/store/app.ts';
	import Notice from '#lib/ui/Notice.svelte';
	import Switch from '#lib/ui/Switch.svelte';

	const member = $derived(calendar.members.find(({ id }) => id === session.me?.member.id));
	let offline = $state(false);

	async function set(review: 'morning' | 'evening', wanted: boolean) {
		if (member) offline = (await setReview(member, review, wanted)) === 'offline';
	}
</script>

{#if member}
	<section class="mt-8 px-4" aria-labelledby="reviews">
		<h2 id="reviews" class="mb-2 fs-13 font-semibold tracking-[0.04em] text-ink-muted uppercase">
			{t.reviews.title}
		</h2>
		<div class="divide-y divide-line-soft rounded-card border border-line bg-surface-raised">
			<Switch
				label={t.reviews.morning}
				hint={t.reviews.morningHint}
				checked={member.morning}
				onchange={(wanted) => void set('morning', wanted)}
			/>
			<Switch
				label={t.reviews.evening}
				hint={t.reviews.eveningHint}
				checked={member.evening}
				onchange={(wanted) => void set('evening', wanted)}
			/>
		</div>
		{#if offline}
			<div class="mt-2"><Notice tone="problem">{t.detail.needsNetwork}</Notice></div>
		{/if}
	</section>
{/if}
