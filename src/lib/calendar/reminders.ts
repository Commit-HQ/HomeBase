// When an occurrence reminds (docs/calendar.md): its anchor and the instants of its
// reminders, per profile. The Durable Object computes `due_at` with exactly this, and the app shows the same,
// so they can't disagree. `schedule.ts` adds what depends on people: repeats, Done and Snooze.
//
// "N minutes before" is real time (ZonedDateTime arithmetic); "the evening before at 20:00" and "D−3 at 9:00"
// are the wall clock (PlainDate arithmetic, then `zoned`). Never `add({ hours: 24 })`.

import { zoned } from '#lib/time';
import { hhmm } from './dates.ts';
import type { Instance } from './instances.ts';

export type ReminderKind = 'pre' | 'pm' | 'final';

export interface ReminderTime {
	kind: ReminderKind;
	at: Temporal.ZonedDateTime;
}

/** A task reminds at 9:00 on its deadline, an all-day event at 8:00 on its first day. */
export const taskAnchor = '09:00';
export const allDayAnchor = '08:00';
/** The evening review the evening before. */
export const eveningReview = '20:00';
/** The morning of a Persistent occurrence. */
export const morningOf = '08:00';
/** D−3, D−2 and D−1 of a Persistent occurrence. */
export const daysBeforeAt = '09:00';

/**
 * What an occurrence's reminders count back from: leaving (`start − travel`) when there's a way to go,
 * otherwise the start; 9:00 on a task's day; 8:00 on an all-day event's first day.
 */
export function anchor(instance: Instance): Temporal.ZonedDateTime {
	const day = instance.start.toPlainDate();
	if (instance.kind === 'task') return zoned(day, taskAnchor);
	if (instance.allDay) return zoned(day, allDayAnchor);
	// The shown start is already past `zoned`, so this is the instant the occurrence starts.
	const start = zoned(day, hhmm(instance.start));
	const travel = instance.event.travelMin;
	return travel ? start.subtract({ minutes: travel }) : start;
}

const priority: Record<ReminderKind, number> = { pre: 0, pm: 1, final: 2 };

/**
 * An occurrence's reminders, in order: Normal the evening before at 20:00 and an hour before
 * the anchor; Persistent 9:00 three, two and one days before, the evening before, 8:00 that day and half an hour
 * before; Quiet at the anchor. None before the final one comes after it, and two at the same instant are one,
 * the more important (final, then the evening review, then the rest). An exact time takes the place of them all.
 */
export function reminderTimes(instance: Instance): ReminderTime[] {
	const day = instance.start.toPlainDate();
	const exact = instance.event.remind;
	if (exact) return [{ kind: 'final', at: zoned(day.subtract({ days: exact.days }), exact.time) }];
	const at = anchor(instance);
	const before = (days: number, time: string) => zoned(day.subtract({ days }), time);
	let times: ReminderTime[];
	switch (instance.event.profile) {
		case 'obicno':
			times = [
				{ kind: 'pm', at: before(1, eveningReview) },
				{ kind: 'final', at: at.subtract({ minutes: 60 }) }
			];
			break;
		case 'uporno':
			times = [
				{ kind: 'pre', at: before(3, daysBeforeAt) },
				{ kind: 'pre', at: before(2, daysBeforeAt) },
				{ kind: 'pre', at: before(1, daysBeforeAt) },
				{ kind: 'pm', at: before(1, eveningReview) },
				{ kind: 'pre', at: before(0, morningOf) },
				{ kind: 'final', at: at.subtract({ minutes: 30 }) }
			];
			break;
		case 'tiho':
			times = [{ kind: 'final', at }];
			break;
	}
	const final = times.find(({ kind }) => kind === 'final')!.at;
	const kept = new Map<number, ReminderTime>();
	for (const time of times) {
		if (time.kind !== 'final' && Temporal.ZonedDateTime.compare(time.at, final) >= 0) continue;
		const ms = time.at.epochMilliseconds;
		const same = kept.get(ms);
		if (!same || priority[time.kind] > priority[same.kind]) kept.set(ms, time);
	}
	return [...kept.values()].sort((a, b) => a.at.epochMilliseconds - b.at.epochMilliseconds);
}

/**
 * When a snooze ends: 10 min or an hour later in real time, or "Tomorrow", the same wall-clock
 * time tomorrow (23 or 25 hours later on the nights the clocks change).
 */
export function snoozeUntil(now: Temporal.ZonedDateTime, choice: number | 'tomorrow') {
	if (choice === 'tomorrow')
		return zoned(now.toPlainDate().add({ days: 1 }), hhmm(now.toPlainDateTime()));
	return now.add({ minutes: choice });
}
