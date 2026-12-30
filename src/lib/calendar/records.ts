// The calendar's records as the API sends and takes them (docs/calendar.md), and
// the rules a record must keep beyond its shape. The server checks them before it writes (worker/calendar.ts),
// and the entry form can check the same before it saves.

import { daysBetween, isDate, isTime, plainDate } from './dates.ts';
import { isOccurrence, repeatProblem, type Repeat } from './recurrence.ts';

export type EventKind = 'event' | 'task';
export const profiles = ['obicno', 'uporno', 'tiho'] as const;
export type Profile = (typeof profiles)[number];

/** An exact time to remind at, in place of the profile's: `HH:MM`, this many days before the occurrence's day. */
export interface Remind {
	days: number;
	time: string;
}

/** The earliest an exact reminder may come, in days before. */
export const maxRemindDays = 60;

/** What every synced record carries. `deleted` is a tombstone, which sync delivers too. */
export interface Synced {
	rev: number;
	updatedAt: number;
	/** The member whose device wrote it. */
	updatedBy: string | null;
	deleted: boolean;
}

/**
 * An event (`kind: 'event'`) or a task (`kind: 'task'`, its deadline in `startDate` = `endDate`, no time).
 * All day: both times null. `endTime` null with a start time: no end, shown as an hour.
 */
export interface EventFields {
	kind: EventKind;
	title: string;
	notes: string;
	startDate: string;
	/** Inclusive. */
	endDate: string;
	startTime: string | null;
	endTime: string | null;
	firstStep: string | null;
	travelMin: number | null;
	profile: Profile;
	/** An exact time to remind at. Missing in what an app from before 0.10.0 kept, which is none. */
	remind?: Remind | null;
	repeat: Repeat | null;
	/** "vodi": the adult who takes a child. */
	lead: string | null;
	/** In the order they were chosen. */
	members: string[];
}

export interface CalendarEvent extends EventFields, Synced {
	id: string;
}

/**
 * One occurrence of a repeating event moved (date and/or time; the length stays) or cancelled. `occurrence` is
 * the date the rule gives, never the moved one; the id is `<eventId>_<occurrence>`, so two phones changing the
 * same occurrence write the same record (docs/calendar.md).
 */
export interface OverrideFields {
	eventId: string;
	occurrence: string;
	movedToDate: string | null;
	movedToTime: string | null;
	skipped: boolean;
}

export interface Override extends OverrideFields, Synced {
	id: string;
}

/** "Done" or "Snooze" on an occurrence, for everyone. `until`: when a snooze ends (ms). */
export interface Confirmation extends Synced {
	id: string;
	eventId: string;
	occurrence: string;
	state: 'done' | 'snoozed';
	until: number | null;
	byMember: string;
	/** When it was confirmed (ms). */
	at: number;
}

/** An override's id. */
export const overrideId = (eventId: string, occurrence: string) => `${eventId}_${occurrence}`;

/** The longest an event may last, first and last day included (docs/calendar.md). */
export const maxSpanDays = 366;

const wall = (date: string, time: string) =>
	plainDate(date).toPlainDateTime(Temporal.PlainTime.from(time));

/**
 * Why an event's fields don't make sense together, or null when they do (docs/calendar.md). The
 * fields' own shapes (strings, lengths, members) are the caller's to check first.
 */
export function eventProblem(event: EventFields): string | null {
	const { startDate, endDate, startTime, endTime } = event;
	if (!isDate(startDate) || !isDate(endDate)) return 'date';
	if ((startTime !== null && !isTime(startTime)) || (endTime !== null && !isTime(endTime)))
		return 'time';
	const span = daysBetween(startDate, endDate);
	if (span < 0) return 'end_before_start';
	if (span + 1 > maxSpanDays) return 'too_long';
	if (event.kind === 'task' && (startTime !== null || endTime !== null || span !== 0))
		return 'task_with_time';
	const remind = event.remind ?? null;
	if (
		remind &&
		!(Number.isInteger(remind.days) && remind.days >= 0 && remind.days <= maxRemindDays)
	)
		return 'remind';
	if (remind && !isTime(remind.time)) return 'remind';
	if (startTime === null && endTime !== null) return 'end_without_start';
	if (startTime !== null && endTime === null && span !== 0) return 'end_without_time';
	// Compared on the wall clock: on the spring night 02:00–03:00 are the same instant, still an hour long.
	if (startTime !== null && endTime !== null) {
		if (Temporal.PlainDateTime.compare(wall(endDate, endTime), wall(startDate, startTime)) <= 0)
			return 'end_before_start';
	}
	if (event.repeat) return repeatProblem(event.repeat, startDate);
	return null;
}

/** Whether a date is an occurrence of an event: of its rule, or its own date when it doesn't repeat. */
export function occursOn(
	event: Pick<EventFields, 'repeat' | 'startDate'>,
	date: Temporal.PlainDate | string
) {
	return event.repeat
		? isOccurrence(event.repeat, event.startDate, date)
		: plainDate(date).equals(plainDate(event.startDate));
}

/**
 * Why an override doesn't fit its event, or null when it does: only a repeating event has them, the
 * occurrence must be one, it must move or cancel something, and an event without a time moves only its date.
 */
export function overrideProblem(event: EventFields, override: OverrideFields): string | null {
	if (!event.repeat) return 'not_repeating';
	if (!isDate(override.occurrence) || !occursOn(event, override.occurrence))
		return 'not_an_occurrence';
	if (override.movedToDate !== null && !isDate(override.movedToDate)) return 'date';
	if (override.movedToTime !== null && !isTime(override.movedToTime)) return 'time';
	if (!override.skipped && override.movedToDate === null && override.movedToTime === null)
		return 'no_change';
	if (event.startTime === null && override.movedToTime !== null) return 'time_without_time';
	return null;
}
