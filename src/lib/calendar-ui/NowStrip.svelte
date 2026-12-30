<script lang="ts">
	// "Now", on top of home: at most three reminders waiting for my Done, each answered with one
	// tap here, or put off by 10 minutes, an hour or a day; a tap on the row opens its card. With none waiting, a
	// phone says what's next (a wide screen has that in its side column), and with nothing in the next 24
	// hours there's no strip. Never red, however long something waits.
	import { t } from '#lib/i18n';
	import { session } from '#lib/session.svelte.ts';
	import { calendar } from '#lib/store/app.ts';
	import Button from '#lib/ui/Button.svelte';
	import { nextLine, nowView } from '#lib/views/now.ts';
	import { answerDone, answerLater, openReminder, snoozeChoices } from './answer.ts';
	import { holdOccurrence } from './hold.ts';
	import { memberOf } from './MonthGrid.svelte';
	import { clock, openDetail, wide } from './ui.svelte.ts';

	const records = $derived({
		events: calendar.events,
		overrides: calendar.overrides,
		confirmations: calendar.confirmations,
		members: calendar.members,
		now: clock.now
	});
	const view = $derived(nowView({ ...records, me: session.me?.member.id ?? '' }));
	const next = $derived(view.rows.length || wide() ? null : nextLine(records));
	/** The row whose "Snooze" is open. */
	let later = $state('');
</script>

{#if view.rows.length}
	<section class="mx-4 mb-3" aria-label={t.now.label} data-now>
		<!-- A column of its own size, so a long name is cut instead of widening the row past the screen. -->
		<ul class="grid grid-cols-1 gap-2 lg:grid-cols-3 lg:items-start">
			{#each view.rows as row (row.key)}
				<li
					data-member={memberOf(row.mark)}
					class={[
						'rounded-card border border-l-[5px] border-line bg-surface-raised py-1.5 pr-2 pl-3',
						row.mark === 'neutral' ? 'border-l-line-control' : 'border-l-member'
					]}
				>
					<!-- The buttons go under the words when larger text leaves no room beside them. -->
					<div class="flex flex-wrap items-center justify-end gap-1.5">
						<button
							type="button"
							{@attach holdOccurrence(() => row.instance)}
							class="holdable flex min-h-12 min-w-0 flex-[1_1_7rem] flex-col justify-center text-left"
							onclick={() => openReminder(row.instance)}
						>
							<span class="w-full truncate fs-16 leading-snug font-semibold">{row.name}</span>
							<span class="w-full truncate fs-14 leading-snug text-ink-muted">
								{row.stage}
							</span>
						</button>
						<Button
							variant="secondary"
							aria-label={`${t.now.snooze}: ${row.name}`}
							aria-expanded={later === row.key}
							onclick={() => (later = later === row.key ? '' : row.key)}
						>
							{t.now.snooze}
						</Button>
						<Button
							aria-label={`${t.now.done}: ${row.name}`}
							onclick={() => void answerDone(row.instance)}
						>
							{t.now.done}
						</Button>
					</div>
					{#if later === row.key}
						<div class="mt-1 mb-1 grid grid-cols-3 gap-1.5">
							{#each snoozeChoices as { choice, label } (choice)}
								<Button
									variant="secondary"
									onclick={() => {
										later = '';
										void answerLater(row.instance, choice);
									}}
								>
									{label}
								</Button>
							{/each}
						</div>
					{/if}
				</li>
			{/each}
		</ul>
		{#if view.more}
			<p class="mt-1.5 px-1 fs-14 text-ink-muted">{t.now.more(view.more)}</p>
		{/if}
	</section>
{:else if next}
	<button
		type="button"
		data-next
		{@attach holdOccurrence(() => next.instance)}
		class="holdable mx-4 mb-2 flex min-h-11 max-w-[calc(100%-32px)] items-center rounded-row py-1 text-left fs-15 font-medium text-ink-soft"
		onclick={() => openDetail(next.instance)}
	>
		<!-- Two lines rather than one cut short: its end says when to leave. -->
		<span class="line-clamp-3 text-pretty break-words">{next.text}</span>
	</button>
{/if}
