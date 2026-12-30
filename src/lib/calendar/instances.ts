// Occurrences in a window (docs/calendar.md): the one function the grids and the reminders both get their
// occurrences from, so what the family sees and what reminds them can't differ.

import { zoned } from '#lib/time';
import { compareDates, daysBetween, plainDate } from './dates.ts';
import type { CalendarEvent, Override } from './records.ts';
import { occursOn } from './records.ts';
import { occurrences } from './recurrence.ts';

export interface Instance {
	eventId: string;
	/** The date the rule gives, even when moved: the key of overrides, confirmations and reminders. */
	occurrence: string;
	/**
	 * When it starts, as shown: the wall clock after `zoned`, so 02:30 on the spring night is 03:30, the time
	 * its reminder is for. All day: the date at 00:00.
	 */
	start: Temporal.PlainDateTime;
	/** Exclusive. All day: the day after the last, at 00:00. */
	end: Temporal.PlainDateTime;
	/** An all-day event or a task. */
	allDay: boolean;
	kind: 'event' | 'task';
	moved: boolean;
	/** A repeating event: E2 draws a routine with a left edge only and a one-off in full ink. */
	routine: boolean;
	/** When its event, or this occurrence's own move, was last entered (ms): a late entry reminds later. */
	changedAt: number;
	event: CalendarEvent;
}

/** An event without an end is shown an hour long ("Dentist" without an end is as tall as an hour). */
export const defaultLengthMinutes = 60;

/** How long an event lasts on the wall clock, in minutes; never 0. */
export function wallMinutes(event: CalendarEvent) {
	if (event.startTime === null) return 0;
	if (event.endTime === null) return defaultLengthMinutes;
	const start = plainDate(event.startDate).toPlainDateTime(
		Temporal.PlainTime.from(event.startTime)
	);
	const end = plainDate(event.endDate).toPlainDateTime(Temporal.PlainTime.from(event.endTime));
	return Math.max(1, start.until(end, { largestUnit: 'minute' }).minutes);
}

function emit(
	event: CalendarEvent,
	occurrence: string,
	date: Temporal.PlainDate,
	time: string | null,
	moved: boolean,
	movedAt = 0
): Instance {
	const allDay = time === null;
	const span = daysBetween(event.startDate, event.endDate);
	const start = allDay ? date.toPlainDateTime() : zoned(date, time).toPlainDateTime();
	const end = allDay
		? date.add({ days: span + 1 }).toPlainDateTime()
		: start.add({ minutes: wallMinutes(event) });
	return {
		eventId: event.id,
		occurrence,
		start,
		end,
		allDay,
		kind: event.kind,
		moved,
		routine: event.repeat !== null,
		changedAt: Math.max(event.updatedAt, movedAt),
		event
	};
}

/**
 * Every occurrence that touches the days `from` to `to` (inclusive), with its overrides applied: a cancelled
 * one is gone, a moved one is where it was moved to, even from outside the window. Deleted events and
 * overrides don't count, nor overrides a rule no longer gives (orphans after a change of rule).
 */
export function instances(
	events: readonly CalendarEvent[],
	overrides: readonly Override[],
	fromDate: Temporal.PlainDate | string,
	toDate: Temporal.PlainDate | string
): Instance[] {
	const from = plainDate(fromDate);
	const to = plainDate(toDate);
	const windowStart = from.toPlainDateTime();
	const windowEnd = to.add({ days: 1 }).toPlainDateTime();
	const byEvent = new Map<string, Map<string, Override>>();
	for (const override of overrides) {
		if (override.deleted) continue;
		let own = byEvent.get(override.eventId);
		if (!own) byEvent.set(override.eventId, (own = new Map()));
		own.set(override.occurrence, override);
	}
	const out: Instance[] = [];
	const touches = (instance: Instance) =>
		Temporal.PlainDateTime.compare(instance.start, windowEnd) < 0 &&
		Temporal.PlainDateTime.compare(instance.end, windowStart) > 0;
	for (const event of events) {
		if (event.deleted) continue;
		const span = daysBetween(event.startDate, event.endDate);
		// An occurrence that starts up to `span` days before the window may still last into it.
		const earliest = from.subtract({ days: span });
		const start = plainDate(event.startDate);
		const dates = event.repeat
			? occurrences(event.repeat, start, earliest, to)
			: compareDates(start, earliest) >= 0 && compareDates(start, to) <= 0
				? [start]
				: [];
		// Only a repeating event has overrides; any other's are leftovers the server tombstones.
		const own = (event.repeat && byEvent.get(event.id)) || new Map<string, Override>();
		for (const date of dates) {
			const occurrence = date.toString();
			if (own.has(occurrence)) continue;
			const instance = emit(event, occurrence, date, event.startTime, false);
			if (touches(instance)) out.push(instance);
		}
		for (const override of own.values()) {
			if (override.skipped || !occursOn(event, override.occurrence)) continue;
			const date = plainDate(override.movedToDate ?? override.occurrence);
			const time = event.startTime === null ? null : (override.movedToTime ?? event.startTime);
			const moved = override.occurrence !== date.toString() || time !== event.startTime;
			const instance = emit(event, override.occurrence, date, time, moved, override.updatedAt);
			if (touches(instance)) out.push(instance);
		}
	}
	return out.sort(compareInstances);
}

/** All-day first, then by start, then by event and occurrence, so the order never depends on input order. */
export function compareInstances(a: Instance, b: Instance) {
	if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
	return (
		Temporal.PlainDateTime.compare(a.start, b.start) ||
		(a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0) ||
		(a.occurrence < b.occurrence ? -1 : a.occurrence > b.occurrence ? 1 : 0)
	);
}

/** An occurrence's key, unique in any list of instances. */
export const instanceKey = (instance: Pick<Instance, 'eventId' | 'occurrence'>) =>
	`${instance.eventId}_${instance.occurrence}`;
