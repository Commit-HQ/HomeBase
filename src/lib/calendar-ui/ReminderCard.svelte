<script lang="ts">
	// A reminder in full, where a notification's tap and a row of "Now" lead: how long until it's time
	// to go, whose it is, who else knows, Done, and three ways to put it off. Its address is
	// `/?potvrdi=<event>/<date>`, so it opens on a cold start and survives a reload into a new version. A
	// reminder that has nothing to answer yet ("in three days") opens the occurrence's ordinary card instead,
	// and one whose occurrence is gone says so.
	import { page } from '$app/state';
	import { hhmm, instanceKey, type Instance } from '#lib/calendar';
	import { t } from '#lib/i18n';
	import { readReminder } from '#lib/push.ts';
	import { session } from '#lib/session.svelte.ts';
	import { undoDone } from '#lib/store/actions.ts';
	import { calendar } from '#lib/store/app.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import { answerable, reminderView } from '#lib/views/now.ts';
	import { findInstance } from '#lib/views/status.ts';
	import { doneText } from '#lib/views/words.ts';
	import { untrack } from 'svelte';
	import { answerDone, answerLater, closeReminder, snoozeChoices } from './answer.ts';
	import { memberOf } from './MonthGrid.svelte';
	import { clock, openDetail, say } from './ui.svelte.ts';

	const asked = $derived(
		page.url.pathname === '/' ? readReminder(page.url.searchParams.get('potvrdi')) : null
	);
	const found = $derived(
		asked && calendar.ready
			? findInstance(calendar.events, calendar.overrides, asked.eventId, asked.occurrence)
			: null
	);
	/** Kept while the sheet slides away. */
	let shown = $state.raw<Instance | null>(null);

	$effect(() => {
		if (!asked || !calendar.ready) return;
		if (!found) {
			const key = instanceKey(asked);
			// It may be newer than what this phone knows: catch up first, then say it's gone.
			void calendar.sync().then(() => {
				if (!asked || instanceKey(asked) !== key || found) return;
				if (!calendar.isOffline) say(t.reminder.gone);
				void closeReminder();
			});
			return;
		}
		const instance = found;
		untrack(() => {
			// Once open it stays the reminder's card, whatever the clock and the records do.
			if (!shown && !answerable(instance, calendar.confirmations, clock.now)) {
				void closeReminder();
				openDetail(instance);
				return;
			}
			shown = instance;
		});
	});
	$effect(() => {
		if (!asked) shown = null;
	});

	const today = $derived(clock.today);
	const view = $derived(
		shown
			? reminderView(shown, {
					confirmations: calendar.confirmations,
					members: calendar.members,
					me: session.me?.member.id ?? '',
					now: clock.now
				})
			: null
	);
	const time = $derived(view?.since ?? hhmm(clock.now.toPlainDateTime()));

	/** Closed first: what the answer says would go unheard under an open sheet. */
	async function answer(run: (instance: Instance) => Promise<void>) {
		if (!shown) return;
		const instance = shown;
		await closeReminder();
		await run(instance);
	}
</script>

<Sheet
	bind:open={() => asked !== null && shown !== null, (value) => !value && asked && closeReminder()}
	title={t.reminder.title(time)}
	badge={shown ? t.profiles[shown.event.profile] : undefined}
>
	{#if shown && view}
		<div
			data-reminder
			data-member={memberOf(view.mark)}
			class={[
				'rounded-sheet border-t-[6px] bg-surface-raised p-5',
				view.mark === 'neutral' ? 'border-t-line-control' : 'border-t-member'
			]}
		>
			<p class="font-display fs-40 leading-[1.05] font-semibold tracking-[-0.01em]">
				{view.stage}
			</p>
			<p class="mt-3 fs-20 leading-snug font-semibold break-words">{view.what}</p>
			{#if view.meta}<p class="mt-1 fs-15 text-ink-muted">{view.meta}</p>{/if}
			{#if shown.event.firstStep}
				<p class="mt-3 fs-16 font-medium break-words">
					{t.push.firstStep(shown.event.firstStep)}
				</p>
			{/if}
		</div>

		{#if view.people.length > 1}
			<h3 class="mt-5 mb-2 fs-15 font-semibold">{t.reminder.who}</h3>
			<ul class="divide-y divide-line-soft rounded-cta bg-surface-raised px-3.5">
				{#each view.people as { member, you, reminded } (member.id)}
					<li class="flex min-h-[52px] items-center gap-2.5">
						<Avatar color={member.color} glyph={member.glyph} size="sm" />
						<span class="min-w-0 flex-1 truncate fs-15 font-semibold">
							{member.name}{#if you}<span class="font-normal text-ink-muted">
									{` · ${t.reminder.you}`}
								</span>{/if}
						</span>
						{#if view.done?.byMember === member.id}
							<span class="text-on"><Icon name="check" size={20} strokeWidth={2.5} /></span>
						{:else if reminded && !view.done && !view.snoozed}
							<span class="rounded-[10px] bg-waiting px-2 py-1 fs-12 font-semibold text-on-waiting">
								{t.reminder.waiting}
							</span>
						{:else}
							<span class="fs-14 text-ink-muted">{t.reminder.sees}</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		{#if view.done}
			<p class="mt-5 fs-16 font-semibold text-on" role="status">
				✓ {doneText(view.done, calendar.members, today)}
			</p>
			<div class="mt-4 grid">
				<Button variant="secondary" size="row" onclick={() => shown && void undoDone(shown)}>
					{t.reminder.undo}
				</Button>
			</div>
		{:else}
			<div class="mt-5">
				<Button size="cta" onclick={() => void answer(answerDone)}>
					{view.leaving ? t.reminder.doneLeaving : t.reminder.done}
				</Button>
			</div>
			<p class="mt-4 mb-2 fs-14 font-semibold">{t.reminder.snooze}</p>
			<div class="grid grid-cols-3 gap-2">
				{#each snoozeChoices as { choice, label } (choice)}
					<Button
						variant="secondary"
						size="row"
						onclick={() => void answer((instance) => answerLater(instance, choice))}
					>
						{label}
					</Button>
				{/each}
			</div>
		{/if}
		<!-- Wide, side by side: the whole card fits a computer's screen without scrolling. -->
		<div class="mt-5 grid gap-3 lg:mt-3 lg:grid-cols-[1fr_auto] lg:items-center">
			<ul class="flex flex-col gap-1.5 fs-14 text-ink-muted">
				{#if !view.done}
					{#if view.snoozed}<li>{t.reminder.snoozed(view.snoozed)}</li>{/if}
					{#if view.again}<li>{t.reminder.again(view.again)}</li>{/if}
					{#if view.watchers}<li>{t.reminder.watchers(view.watchers)}</li>{/if}
				{/if}
			</ul>
			<Button
				variant="quiet"
				size="row"
				onclick={() => {
					const instance = shown!;
					void closeReminder();
					openDetail(instance);
				}}
			>
				{t.reminder.details}
			</Button>
		</div>
	{/if}
</Sheet>
