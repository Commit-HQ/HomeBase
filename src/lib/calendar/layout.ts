// What the screens decide from data rather than from CSS (docs/calendar.md): which layout a
// width gets, a week's days, the member filter of the wide layout, and "Next" for the side column and the
// "Now" bar.

import { relativeParts, zoned, type RelativeParts } from '#lib/time';
import { hhmm, mondayOf } from './dates.ts';
import type { Instance } from './instances.ts';

export type Layout = 'phone' | 'phone-wide' | 'wide';

/** Under 768 px a phone; from 1024 px wide (left rail, week grid, side column); between, a wider phone. */
export function layoutFor(width: number): Layout {
	if (width < 768) return 'phone';
	if (width < 1024) return 'phone-wide';
	return 'wide';
}

/** The seven days of a date's week, Monday first. */
export function weekDays(date: Temporal.PlainDate): Temporal.PlainDate[] {
	const monday = mondayOf(date);
	return Array.from({ length: 7 }, (_, i) => monday.add({ days: i }));
}

/**
 * Occurrences of the chosen members (members and "vodi"); no choice is everyone, and an event without members
 * always shows. A view's state, not a setting.
 */
export function filterByMembers(instances: readonly Instance[], selected: ReadonlySet<string>) {
	if (selected.size === 0) return [...instances];
	return instances.filter(({ event }) => {
		const people = [...event.members, ...(event.lead ? [event.lead] : [])];
		return people.length === 0 || people.some((id) => selected.has(id));
	});
}

export interface NextUp {
	instance: Instance;
	/** When it starts, as an instant. */
	start: Temporal.ZonedDateTime;
	/** When to leave, with a way to go. */
	leave: Temporal.ZonedDateTime | null;
	/** From now to leaving, or to the start without one: "za 1 h 55 min", or past when it's time to go. */
	until: RelativeParts;
}

/**
 * The next occurrence with a time that hasn't started, within the next 24 hours ("NEXT · Dentist at
 * 17:00 · Leave at 16:40, in 1 h 55 min"). By its start, not by leaving: an occurrence whose time to leave has
 * just passed is exactly the one to show.
 */
export function nextUp(instances: readonly Instance[], now: Temporal.ZonedDateTime): NextUp | null {
	const horizon = now.add({ hours: 24 });
	let best: NextUp | null = null;
	for (const instance of instances) {
		if (instance.allDay) continue;
		const start = zoned(instance.start.toPlainDate(), hhmm(instance.start));
		if (Temporal.ZonedDateTime.compare(start, now) < 0) continue;
		if (Temporal.ZonedDateTime.compare(start, horizon) > 0) continue;
		if (best && Temporal.ZonedDateTime.compare(start, best.start) >= 0) continue;
		const travel = instance.event.travelMin;
		const leave = travel ? start.subtract({ minutes: travel }) : null;
		best = { instance, start, leave, until: relativeParts(now, leave ?? start) };
	}
	return best;
}
