// The quick entry (docs/calendar.md) and the form that edits an event: one draft, the rows that show
// what was understood with each guess under its row, a row fixed by a tap that typing no longer changes, and
// what an edit of a repeating event may do ("only this", "this and following", "all").

import {
	addDays,
	daysBetween,
	eventProblem,
	firstOnOrAfter,
	hhmm,
	instances,
	isLastWeekdayOfMonth,
	maxRemindDays,
	parse,
	patternOf,
	reminderTimes,
	ruleOf,
	weekOfMonth,
	type CalendarEvent,
	type EventFields,
	type Guess,
	type Instance,
	type Nth,
	type Parsed,
	type Profile,
	type Remind,
	type Repeat,
	type Weekday
} from '#lib/calendar';
import { t } from '#lib/i18n';
import { dstNote, zoned } from '#lib/time';
import { peopleText, remindText, reminderText, repeatText, timeText, whenText } from './words.ts';

export interface Draft {
	kind: 'event' | 'task';
	title: string;
	date: string;
	endDate: string | null;
	time: string | null;
	endTime: string | null;
	repeat: Repeat | null;
	members: string[];
	lead: string | null;
	travelMin: number | null;
	profile: Profile;
	/** An exact time to remind at, or null for the profile's. */
	remind: Remind | null;
	firstStep: string | null;
}

export type RowKey =
	'when' | 'time' | 'what' | 'who' | 'reminder' | 'repeat' | 'lead' | 'travel' | 'firstStep';

/** The rows a tap can fix, and the fields each one holds. */
export const rowFields: Record<RowKey, Array<keyof Draft>> = {
	when: ['date', 'endDate', 'repeat'],
	time: ['time', 'endTime', 'endDate'],
	what: ['title'],
	who: ['members'],
	reminder: ['profile', 'remind'],
	repeat: ['repeat', 'date'],
	lead: ['lead'],
	travel: ['travelMin'],
	firstStep: ['firstStep']
};

export function draftOf(parsed: Parsed): Draft {
	return {
		kind: parsed.kind,
		title: parsed.title,
		date: parsed.date,
		endDate: parsed.endDate,
		time: parsed.time,
		endTime: parsed.endTime,
		repeat: parsed.repeat,
		members: parsed.members,
		lead: parsed.lead,
		travelMin: parsed.travelMin,
		profile: parsed.profile ?? 'obicno',
		remind: null,
		firstStep: parsed.firstStep
	};
}

/** An occurrence of an event as a draft to edit: its own date and time, as shown. */
export function draftOfInstance(instance: Instance): Draft {
	const { event } = instance;
	const date = instance.start.toPlainDate();
	const span = daysBetween(event.startDate, event.endDate);
	return {
		kind: event.kind,
		title: event.title,
		date: date.toString(),
		endDate: span ? addDays(date, span).toString() : null,
		time: instance.allDay ? null : hhmm(instance.start),
		endTime: event.endTime,
		repeat: event.repeat,
		members: [...event.members],
		lead: event.lead,
		travelMin: event.travelMin,
		profile: event.profile,
		remind: event.remind ?? null,
		firstStep: event.firstStep
	};
}

/** Where an entry was started from: a day held in the calendar, and the hour, where the day has hours. */
export interface Spot {
	date: string;
	time: string | null;
}

/**
 * What's typed, read where the entry was started. A date in words wins. Without one, and for a repeat, it's read
 * as if it were that day: "zubar 17h" is then, and "svaki utorak" starts on the first Tuesday from there.
 */
export function parseAt(
	text: string,
	now: Temporal.PlainDateTime,
	members: Parameters<typeof parse>[2],
	language: Parameters<typeof parse>[3],
	spot: Spot | null
): Parsed {
	const plain = parse(text, now, members, language);
	const assumed = (guess: Guess) => guess === 'today' || guess === 'tomorrow';
	if (!spot || !(plain.repeat || plain.guesses.some(assumed))) return plain;
	const there = parse(
		text,
		Temporal.PlainDate.from(spot.date).toPlainDateTime(),
		members,
		language
	);
	return {
		...there,
		time: there.time ?? (there.kind === 'event' ? spot.time : null),
		guesses: there.guesses.filter((guess) => !assumed(guess))
	};
}

/** The draft as the parser read it, with the rows fixed by a tap on top. */
export function withLocks(draft: Draft, locks: Partial<Draft>): Draft {
	return { ...draft, ...locks };
}

/**
 * A rule moved with its start: a weekly one on that day, a monthly one on that date (or the same week of the
 * month), a yearly one on that day, so a new date keeps the repeat it had rather than breaking it.
 */
export function moveRepeat(rule: Repeat, from: string, to: string): Repeat {
	const old = Temporal.PlainDate.from(from);
	const date = Temporal.PlainDate.from(to);
	const base = { interval: rule.interval, until: rule.until, count: rule.count };
	switch (rule.freq) {
		case 'daily':
			return rule;
		case 'weekly': {
			const days =
				rule.days.length === 1 && rule.days[0] === old.dayOfWeek
					? [date.dayOfWeek as Weekday]
					: rule.days;
			return ruleOf({ freq: 'weekly', days }, base);
		}
		case 'monthly':
			if (rule.nth === null) return ruleOf({ freq: 'monthly', day: date.day }, base);
			return ruleOf(
				{
					freq: 'monthly',
					// The fifth of a weekday is always its last.
					nth: ((rule.nth === -1 && isLastWeekdayOfMonth(date)) || weekOfMonth(date) > 4
						? -1
						: weekOfMonth(date)) as Nth,
					weekday: date.dayOfWeek as Weekday
				},
				base
			);
		case 'yearly':
			return ruleOf({ freq: 'yearly', month: date.month, day: date.day }, base);
	}
}

/** A draft on another day: its span and its repeat move with it; a repeat starts on its first day from there. */
export function moveDraft(draft: Draft, to: string): Partial<Draft> {
	const span = draft.endDate ? daysBetween(draft.date, draft.endDate) : 0;
	const repeat = draft.repeat ? moveRepeat(draft.repeat, draft.date, to) : null;
	const date = repeat ? firstOnOrAfter(patternOf(repeat, to), to).toString() : to;
	return { date, endDate: span ? addDays(date, span).toString() : null, repeat };
}

/** The repeats the entry form offers for a date: none, every day, that weekday, workdays, that date monthly and yearly. */
export function repeatChoices(date: string): Array<Repeat | null> {
	const day = Temporal.PlainDate.from(date);
	const base = { interval: 1, until: null, count: null };
	return [
		null,
		ruleOf({ freq: 'daily' }, base),
		ruleOf({ freq: 'weekly', days: [day.dayOfWeek as Weekday] }, base),
		ruleOf({ freq: 'weekly', days: [1, 2, 3, 4, 5] }, base),
		ruleOf({ freq: 'monthly', day: day.day }, base),
		ruleOf({ freq: 'yearly', month: day.month, day: day.day }, base)
	];
}

/** A draft with a new repeat: its start becomes the rule's first day from the draft's date. */
export function setRepeat(draft: Draft, repeat: Repeat | null): Partial<Draft> {
	if (!repeat) return { repeat: null };
	const date = firstOnOrAfter(patternOf(repeat, draft.date), draft.date).toString();
	const span = draft.endDate ? daysBetween(draft.date, draft.endDate) : 0;
	return { repeat, date, endDate: span ? addDays(date, span).toString() : null };
}

/** The event's fields a draft saves. A task has a deadline and no time. */
export function fieldsOfDraft(draft: Draft): EventFields {
	const task = draft.kind === 'task';
	const startTime = task ? null : draft.time;
	return {
		kind: draft.kind,
		title: draft.title.trim(),
		notes: '',
		startDate: draft.date,
		endDate: task ? draft.date : (draft.endDate ?? draft.date),
		startTime,
		endTime: startTime ? draft.endTime : null,
		firstStep: draft.firstStep?.trim() || null,
		travelMin: task ? null : draft.travelMin,
		profile: draft.profile,
		remind: draft.remind,
		repeat: draft.repeat,
		lead: draft.lead,
		members: draft.members
	};
}

/** The draft's own occurrence, as it would be saved, to say when it reminds. */
export function instanceOf(draft: Draft): Instance {
	const event: CalendarEvent = {
		...fieldsOfDraft({ ...draft, repeat: null }),
		id: '',
		rev: 0,
		updatedAt: 0,
		updatedBy: null,
		deleted: false
	};
	return instances([event], [], draft.date, draft.date)[0]!;
}

/** The exact time offered first: when "Normal" would ask, so there's little left to change. */
export function firstRemind(draft: Draft): Remind {
	const plain = instanceOf({ ...draft, profile: 'obicno', remind: null });
	const at = reminderTimes(plain).at(-1)!.at;
	return {
		days: Math.max(0, daysBetween(at.toPlainDate(), draft.date)),
		time: hhmm(at.toPlainDateTime())
	};
}

/** The days before that a reminder on a date is: never after the entry's day, nor too long before it. */
export const remindDays = (draft: Draft, date: string) =>
	Math.min(maxRemindDays, Math.max(0, daysBetween(date, draft.date)));

/** Why a draft can't be saved yet: no title ("Save" waits for "What"), or fields that don't fit. */
export function draftProblem(draft: Draft): string | null {
	if (!draft.title.trim()) return 'what';
	return eventProblem(fieldsOfDraft(draft));
}

/** Which row each of the parser's guesses belongs under. */
export const guessRow: Record<Guess, RowKey> = {
	today: 'when',
	tomorrow: 'when',
	past: 'when',
	nextWeek: 'when',
	weekStart: 'when',
	weekend: 'when',
	nextMonth: 'when',
	nextYear: 'when',
	earliest: 'when',
	midnight: 'when',
	invalidDate: 'what',
	pm: 'time',
	partOfDay: 'time',
	deadlineTime: 'what',
	conflict: 'what'
};

export interface Row {
	key: RowKey;
	label: string;
	value: string;
	/** A quiet second line: what the parser assumed, or the night's clock change. */
	notes: string[];
	/** Member dots before the value. */
	people?: string[];
}

function guessText(guess: Guess, draft: Draft) {
	const words = t.calendar.guesses;
	const date = Temporal.PlainDate.from(draft.date);
	switch (guess) {
		case 'tomorrow':
			return words.tomorrow(draft.time ?? '');
		case 'past':
			return words.past(draft.time ?? '');
		case 'nextWeek':
			return words.nextWeek(t.repeat.weekdaysLower[date.dayOfWeek - 1]!);
		case 'midnight':
			return words.midnight(t.weekdaysGenitive[date.subtract({ days: 1 }).dayOfWeek - 1]!);
		default:
			return words[guess];
	}
}

/** Whether an exact reminder's time has gone by, for something still ahead. A repeat has the next one. */
function remindPast(draft: Draft, now?: Temporal.ZonedDateTime) {
	if (!now || !draft.remind || draft.repeat) return false;
	const at = reminderTimes(instanceOf(draft)).at(-1)!.at;
	return (
		Temporal.ZonedDateTime.compare(at, now) <= 0 &&
		Temporal.PlainDate.compare(draft.date, now.toPlainDate()) >= 0
	);
}

/**
 * The rows "Understood" shows (docs/calendar.md): When, What time (a task: Deadline instead of both), What, Who,
 * Reminder, then Repeat, Leads, Travel and First step when there's something in them. A row fixed by a tap
 * shows no guess.
 */
export function rowsOf(
	draft: Draft,
	{
		guesses,
		locked,
		today,
		members,
		all = false,
		now
	}: {
		guesses: readonly Guess[];
		locked: ReadonlySet<RowKey>;
		today: Temporal.PlainDate;
		members: ReadonlyArray<{ id: string; name: string }>;
		/** The edit form: every row, empty ones too. */
		all?: boolean;
		/** While it's being written: an exact reminder already past says so. */
		now?: Temporal.ZonedDateTime;
	}
): Row[] {
	const notes = (key: RowKey) =>
		locked.has(key)
			? []
			: guesses.filter((guess) => guessRow[guess] === key).map((guess) => guessText(guess, draft));
	const date = Temporal.PlainDate.from(draft.date);
	const rows: Row[] = [];
	const task = draft.kind === 'task';
	const dateValue = draft.endDate
		? t.dates.range(whenText(date, today), whenText(Temporal.PlainDate.from(draft.endDate), today))
		: whenText(date, today);
	rows.push({
		key: 'when',
		label: task ? t.entry.rows.deadline : t.entry.rows.when,
		value: dateValue,
		notes: notes('when')
	});
	if (!task) {
		const dst = draft.time ? dstNote(draft.date, draft.time) : null;
		// What it will really be: 02:30 on the spring night is 03:30.
		const shown = draft.time ? hhmm(zoned(draft.date, draft.time).toPlainDateTime()) : null;
		rows.push({
			key: 'time',
			label: t.entry.rows.time,
			value: draft.time ? timeText(draft.time, draft.endTime) : t.entry.allDay,
			notes: [
				...notes('time'),
				...(dst === 'gap' ? [t.calendar.dst.gap(shown!)] : []),
				...(dst === 'fold' ? [t.calendar.dst.fold(draft.time!)] : [])
			]
		});
	}
	rows.push({
		key: 'what',
		label: t.entry.rows.what,
		value: draft.title.trim() || t.entry.whatMissing,
		notes: notes('what')
	});
	rows.push({
		key: 'who',
		label: t.entry.rows.who,
		value: peopleText(draft.members, members) || t.entry.nobody,
		notes: [],
		people: draft.members
	});
	rows.push({
		key: 'reminder',
		label: t.entry.rows.reminder,
		value: draft.remind
			? remindText(draft.remind, { date: draft.date, repeats: draft.repeat !== null }, today)
			: t.profiles[draft.profile],
		notes: draft.remind
			? remindPast(draft, now)
				? [t.entry.remindPast]
				: []
			: [reminderText(draft.profile, instanceOf(draft))]
	});
	if (draft.repeat || all)
		rows.push({
			key: 'repeat',
			label: t.entry.rows.repeat,
			value: draft.repeat ? repeatText(draft.repeat, draft.date, today) : t.repeat.none,
			notes: []
		});
	if (draft.lead || (all && members.length))
		rows.push({
			key: 'lead',
			label: t.entry.rows.lead,
			value: draft.lead ? peopleText([draft.lead], members) : t.entry.nobodyLeads,
			notes: []
		});
	if (!task && (draft.travelMin || all))
		rows.push({
			key: 'travel',
			label: t.entry.rows.travel,
			value: draft.travelMin ? t.entry.travelMinutes(draft.travelMin) : '—',
			notes: []
		});
	if (draft.firstStep || (all && task))
		rows.push({
			key: 'firstStep',
			label: t.entry.rows.firstStep,
			value: draft.firstStep || '—',
			notes: []
		});
	return rows;
}

/** The chips for rows the parser didn't find: "+ repeat · leads · travel · first step". */
export function missingRows(draft: Draft, members: number): RowKey[] {
	const out: RowKey[] = [];
	if (!draft.repeat) out.push('repeat');
	if (!draft.lead && members > 1) out.push('lead');
	if (draft.kind === 'event' && !draft.travelMin) out.push('travel');
	if (!draft.firstStep) out.push('firstStep');
	return out;
}

// ── Editing an occurrence (docs/calendar.md) ────────────────────────────────────────────────────────

export type Scope = 'only' | 'following' | 'all';

/** What changed between an occurrence as it was and as edited. */
export function changesOf(before: Draft, after: Draft) {
	const date = before.date !== after.date;
	const time = before.time !== after.time || before.endTime !== after.endTime;
	const strip = (draft: Draft) => {
		const {
			startDate: _date,
			endDate: _endDate,
			startTime: _time,
			endTime: _endTime,
			...rest
		} = fieldsOfDraft(draft);
		return JSON.stringify(rest);
	};
	return { date, time, other: strip(before) !== strip(after) };
}

/**
 * What an edit of a repeating event's occurrence may apply to. "Only this" moves the occurrence (its date and
 * time; v1 changes nothing else of one occurrence); "this and following" and "all" change the rule's fields, and
 * keep its days. A change of both the day and something else is two edits.
 */
export function scopesFor(changes: ReturnType<typeof changesOf>): Scope[] {
	const scopes: Scope[] = [];
	if (!changes.other && (changes.date || changes.time)) scopes.push('only');
	if (!changes.date && (changes.time || changes.other)) scopes.push('following', 'all');
	return scopes;
}

/**
 * The event as "all" saves it: the edited fields over the series, which keeps its first day (its span with
 * it); a changed rule starts on its first day from there.
 */
export function editAll(event: CalendarEvent, after: Draft): EventFields {
	const fields = fieldsOfDraft(after);
	const span = daysBetween(event.startDate, event.endDate);
	const startDate =
		fields.repeat && JSON.stringify(fields.repeat) !== JSON.stringify(event.repeat)
			? firstOnOrAfter(patternOf(fields.repeat, event.startDate), event.startDate).toString()
			: event.startDate;
	return {
		...fields,
		startDate,
		endDate: fields.kind === 'task' ? startDate : addDays(startDate, span).toString(),
		notes: event.notes
	};
}

/** The new series "this and following" starts: the edited fields from the occurrence's own date. */
export function editFollowing(event: CalendarEvent, occurrence: string, after: Draft): EventFields {
	const fields = fieldsOfDraft(after);
	const span = daysBetween(event.startDate, event.endDate);
	return {
		...fields,
		startDate: occurrence,
		endDate: fields.kind === 'task' ? occurrence : addDays(occurrence, span).toString(),
		notes: event.notes
	};
}

/** "Only this": where the occurrence goes, as an override's fields (null = where the rule puts it). */
export function moveOnly(event: CalendarEvent, occurrence: string, after: Draft) {
	return {
		movedToDate: after.date === occurrence ? null : after.date,
		movedToTime: event.startTime === null || after.time === event.startTime ? null : after.time
	};
}

/** A one-off event as edited: everything, its date included. */
export function editSingle(event: CalendarEvent, after: Draft): EventFields {
	return { ...fieldsOfDraft(after), notes: event.notes };
}
