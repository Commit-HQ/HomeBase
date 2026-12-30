<script lang="ts">
	// The rows of an entry (docs/calendar.md): label on the left, what was understood on the right, a
	// guess under it. A tap opens the row in place to fix it; the parent keeps what was fixed (`onfix`), so the
	// quick entry stops changing that row as the text changes, and the edit form just takes it. In the quick entry
	// the rows not found are one line of chips ("+ ponavljanje"); the edit form shows every row (`all`).
	import { addDays, type Guess } from '#lib/calendar';
	import { t } from '#lib/i18n';
	import type { MemberColor } from '#lib/members.ts';
	import {
		missingRows,
		moveDraft,
		repeatChoices,
		rowsOf,
		setRepeat,
		type Draft,
		type RowKey
	} from '#lib/views/entry.ts';
	import { reminderText, repeatText } from '#lib/views/words.ts';

	let {
		draft,
		guesses = [],
		locked = new Set(),
		members,
		today,
		all = false,
		onfix
	}: {
		draft: Draft;
		guesses?: readonly Guess[];
		locked?: ReadonlySet<RowKey>;
		members: ReadonlyArray<{ id: string; name: string; color: MemberColor }>;
		today: Temporal.PlainDate;
		all?: boolean;
		onfix: (row: RowKey, patch: Partial<Draft>) => void;
	} = $props();

	let open = $state<RowKey | null>(null);

	const rows = $derived(rowsOf(draft, { guesses, locked, today, members, all }));
	const missing = $derived(all ? [] : missingRows(draft, members.length));
	const shown = $derived(new Set(rows.map((row) => row.key)));
	const colorOf = (id: string) => members.find((member) => member.id === id)?.color;

	const field =
		'min-h-12 w-full min-w-0 rounded-row border border-line-strong bg-canvas px-3 text-ink outline-none focus:border-ink';
	const choice =
		'inline-flex min-h-11 items-center gap-2 rounded-full border border-line-strong bg-canvas px-3.5 fs-15 font-medium text-ink aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-on-primary';

	function setTime(start: string, end: string) {
		const time = start || null;
		const endTime = time && end ? end : null;
		// An end at or before the start is past midnight: the next day.
		const endDate = time && endTime && endTime <= time ? addDays(draft.date, 1).toString() : null;
		onfix('time', { time, endTime, endDate });
	}

	function toggleMember(id: string) {
		const chosen = draft.members.includes(id)
			? draft.members.filter((item) => item !== id)
			: [...draft.members, id];
		onfix('who', { members: chosen });
	}
</script>

{#snippet dot(color: MemberColor | undefined)}
	{#if color}<span data-member={color} class="size-2.5 shrink-0 rounded-full bg-member"></span>{/if}
{/snippet}

{#snippet editor(key: RowKey)}
	<div class="flex flex-wrap items-center gap-2 px-1 pt-2 pb-3" data-editor={key}>
		{#if key === 'when'}
			<label class="flex w-full flex-col gap-1 fs-13 text-ink-muted">
				{t.entry.dateLabel}
				<input
					type="date"
					class={field}
					value={draft.date}
					onchange={(event) =>
						event.currentTarget.value && onfix('when', moveDraft(draft, event.currentTarget.value))}
				/>
			</label>
		{:else if key === 'time'}
			<label class="flex flex-1 flex-col gap-1 fs-13 text-ink-muted">
				{t.entry.timeLabel}
				<input
					type="time"
					class={field}
					value={draft.time ?? ''}
					onchange={(event) => setTime(event.currentTarget.value, draft.endTime ?? '')}
				/>
			</label>
			<label class="flex flex-1 flex-col gap-1 fs-13 text-ink-muted">
				{t.entry.endTimeLabel}
				<input
					type="time"
					class={field}
					value={draft.endTime ?? ''}
					disabled={!draft.time}
					onchange={(event) => setTime(draft.time ?? '', event.currentTarget.value)}
				/>
			</label>
			<button
				type="button"
				class={choice}
				aria-pressed={draft.time === null}
				onclick={() => setTime('', '')}
			>
				{t.entry.allDayButton}
			</button>
		{:else if key === 'what'}
			<label class="flex w-full flex-col gap-1 fs-13 text-ink-muted">
				{t.entry.whatLabel}
				<input
					type="text"
					class={field}
					value={draft.title}
					autocomplete="off"
					enterkeyhint="done"
					oninput={(event) => onfix('what', { title: event.currentTarget.value })}
				/>
			</label>
			{#each ['event', 'task'] as const as kind (kind)}
				<button
					type="button"
					class={choice}
					aria-pressed={draft.kind === kind}
					onclick={() => onfix('what', { kind })}
				>
					{kind === 'task' ? t.detail.task : t.detail.event}
				</button>
			{/each}
		{:else if key === 'who'}
			{#each members as member (member.id)}
				<button
					type="button"
					class={choice}
					aria-pressed={draft.members.includes(member.id)}
					onclick={() => toggleMember(member.id)}
				>
					{@render dot(member.color)}{member.name}
				</button>
			{/each}
		{:else if key === 'reminder'}
			{#each ['obicno', 'uporno', 'tiho'] as const as profile (profile)}
				<button
					type="button"
					class="flex min-h-14 w-full flex-col items-start justify-center rounded-row border border-line-strong bg-canvas px-3.5 py-2 text-left aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-on-primary"
					aria-pressed={draft.profile === profile}
					onclick={() => onfix('reminder', { profile })}
				>
					<span class="fs-15 font-semibold">{t.profiles[profile]}</span>
					<span class="fs-13 opacity-80">
						{reminderText(profile, {
							kind: draft.kind,
							allDay: draft.time === null,
							travelMin: draft.travelMin
						})}
					</span>
				</button>
			{/each}
		{:else if key === 'repeat'}
			{#each repeatChoices(draft.date) as rule, i (i)}
				<button
					type="button"
					class={choice}
					aria-pressed={JSON.stringify(rule) === JSON.stringify(draft.repeat)}
					onclick={() => onfix('repeat', setRepeat(draft, rule))}
				>
					{rule ? repeatText(rule, draft.date, today) : t.repeat.none}
				</button>
			{/each}
		{:else if key === 'lead'}
			<button
				type="button"
				class={choice}
				aria-pressed={draft.lead === null}
				onclick={() => onfix('lead', { lead: null })}
			>
				{t.entry.nobodyLeads}
			</button>
			{#each members as member (member.id)}
				<button
					type="button"
					class={choice}
					aria-pressed={draft.lead === member.id}
					onclick={() => onfix('lead', { lead: member.id })}
				>
					{@render dot(member.color)}{member.name}
				</button>
			{/each}
		{:else if key === 'travel'}
			{#each [null, 10, 15, 20, 30, 45, 60] as minutes (minutes)}
				<button
					type="button"
					class={choice}
					aria-pressed={draft.travelMin === minutes}
					onclick={() => onfix('travel', { travelMin: minutes })}
				>
					{minutes ? t.entry.travelMinutes(minutes) : '—'}
				</button>
			{/each}
		{:else if key === 'firstStep'}
			<input
				type="text"
				class={field}
				value={draft.firstStep ?? ''}
				placeholder={t.entry.firstStepPlaceholder}
				aria-label={t.entry.rows.firstStep}
				autocomplete="off"
				enterkeyhint="done"
				oninput={(event) => onfix('firstStep', { firstStep: event.currentTarget.value || null })}
			/>
		{/if}
	</div>
{/snippet}

<ul class="flex flex-col gap-2">
	{#each rows as row (row.key)}
		<li class="rounded-row border border-line bg-surface-raised">
			<button
				type="button"
				class="flex min-h-[52px] w-full items-center justify-between gap-3 px-3.5 py-2 text-left"
				aria-expanded={open === row.key}
				onclick={() => (open = open === row.key ? null : row.key)}
			>
				<span class="shrink-0 fs-15 text-ink-muted">{row.label}</span>
				<span class="flex min-w-0 flex-col items-end text-right">
					<span
						class={[
							'flex items-center gap-1.5 fs-16 font-semibold',
							row.key === 'what' && !draft.title.trim() && 'text-ink-faint'
						]}
					>
						{#each row.people ?? [] as id (id)}{@render dot(colorOf(id))}{/each}
						<span class="min-w-0 break-words">{row.value}</span>
					</span>
					{#each row.notes as note (note)}
						<span class="fs-13 text-ink-muted">{note}</span>
					{/each}
				</span>
			</button>
			{#if open === row.key}
				<div class="border-t border-line-soft px-2.5">{@render editor(row.key)}</div>
			{/if}
		</li>
	{/each}
</ul>

{#if open && !shown.has(open)}
	<div class="mt-2 rounded-row border border-line bg-surface-raised px-2.5 pt-2">
		<p class="px-1 fs-15 text-ink-muted">{t.entry.rows[open]}</p>
		{@render editor(open)}
	</div>
{/if}

{#if missing.length}
	<div class="mt-3 flex flex-wrap gap-2">
		{#each missing as key (key)}
			<button
				type="button"
				class="min-h-11 rounded-full bg-fill px-3.5 fs-14 font-medium text-ink-soft"
				aria-expanded={open === key}
				onclick={() => (open = open === key ? null : key)}
			>
				{t.entry.add[key as keyof typeof t.entry.add]}
			</button>
		{/each}
	</div>
{/if}
