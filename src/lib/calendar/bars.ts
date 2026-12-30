// Bars across days (docs/calendar.md): an all-day event over several days, or a timed one of 24 hours or
// more, drawn as one bar per week in lanes ("Kindergarten closed until 2. 1."). A shorter one past midnight
// (22:00–02:00) isn't a bar: the month shows it on its first day, the time grid splits it.

import { addDays, compareDates, daysBetween } from './dates.ts';
import { instanceKey, type Instance } from './instances.ts';

/** Whether an occurrence is drawn as a bar. */
export function isBar(instance: Instance) {
	if (instance.allDay)
		return (
			instance.kind === 'event' &&
			daysBetween(instance.start.toPlainDate(), instance.end.toPlainDate()) > 1
		);
	return instance.start.until(instance.end, { largestUnit: 'hour' }).hours >= 24;
}

export interface Span {
	id: string;
	start: Temporal.PlainDate;
	/** Inclusive. */
	end: Temporal.PlainDate;
}

/** The days a bar covers: an all-day event's days, a timed one's from its first to its last (an end at 00:00 is the day before). */
export function barSpans(instances: readonly Instance[]): Span[] {
	return instances.filter(isBar).map((instance) => {
		const lastMoment = instance.end.subtract({ nanoseconds: 1 });
		return {
			id: instanceKey(instance),
			start: instance.start.toPlainDate(),
			end: lastMoment.toPlainDate()
		};
	});
}

export interface BarSegment {
	id: string;
	/** 0 = Monday. */
	col: number;
	/** 1–7 days. */
	span: number;
	lane: number;
	/** It started before this week… */
	fromBefore: boolean;
	/** …or goes on after it: the label says "do 2. 1.". */
	toAfter: boolean;
}

/**
 * One week's bar segments (`weekStart` a Monday), each in the lowest lane where all its days are free, and per
 * day how many didn't fit in `maxLanes` (shown as "+n"). Earlier starts first, then longer, so a bar that comes
 * from last week stays on top.
 */
export function weekBars(
	spans: readonly Span[],
	weekStart: Temporal.PlainDate,
	maxLanes: number
): { segments: BarSegment[]; hidden: number[] } {
	const weekEnd = addDays(weekStart, 6);
	const inWeek = spans
		.filter(
			(span) => compareDates(span.start, weekEnd) <= 0 && compareDates(span.end, weekStart) >= 0
		)
		.sort(
			(a, b) =>
				compareDates(a.start, b.start) ||
				compareDates(b.end, a.end) ||
				(a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
		);
	const lanes: boolean[][] = [];
	const segments: BarSegment[] = [];
	const hidden = Array.from({ length: 7 }, () => 0);
	for (const span of inWeek) {
		const first = compareDates(span.start, weekStart) < 0 ? weekStart : span.start;
		const last = compareDates(span.end, weekEnd) > 0 ? weekEnd : span.end;
		const col = daysBetween(weekStart, first);
		const length = daysBetween(first, last) + 1;
		const days = Array.from({ length }, (_, i) => col + i);
		let lane = lanes.findIndex((used) => days.every((day) => !used[day]));
		if (lane === -1) lane = lanes.push(Array.from({ length: 7 }, () => false)) - 1;
		for (const day of days) lanes[lane]![day] = true;
		if (lane >= maxLanes) {
			for (const day of days) hidden[day]!++;
			continue;
		}
		segments.push({
			id: span.id,
			col,
			span: length,
			lane,
			fromBefore: compareDates(span.start, weekStart) < 0,
			toAfter: compareDates(span.end, weekEnd) > 0
		});
	}
	return { segments, hidden };
}
