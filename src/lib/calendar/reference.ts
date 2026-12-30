// The meaning of a repeat rule, day by day (docs/calendar.md): slow, but plainly right, and written
// without anything `occurrences` uses, so the tests and /dijagnostika can hold the fast expansion against it.

import type { Repeat } from './recurrence.ts';

const dayCount = (a: Temporal.PlainDate, b: Temporal.PlainDate) =>
	a.until(b, { largestUnit: 'day' }).days;

/** Whether `date` fits the rule's pattern, before `until` and `count`. */
export function matchesPattern(rule: Repeat, start: Temporal.PlainDate, date: Temporal.PlainDate) {
	if (Temporal.PlainDate.compare(date, start) < 0) return false;
	const months = (date.year - start.year) * 12 + date.month - start.month;
	switch (rule.freq) {
		case 'daily':
			return dayCount(start, date) % rule.interval === 0;
		case 'weekly': {
			const monday = (d: Temporal.PlainDate) => d.subtract({ days: d.dayOfWeek - 1 });
			const weeks = dayCount(monday(start), monday(date)) / 7;
			return rule.days.includes(date.dayOfWeek as never) && weeks % rule.interval === 0;
		}
		case 'monthly':
			if (months % rule.interval !== 0) return false;
			if (rule.nth === null) return date.day === Math.min(rule.day, date.daysInMonth);
			if (date.dayOfWeek !== start.dayOfWeek) return false;
			return rule.nth === -1
				? date.day + 7 > date.daysInMonth
				: Math.ceil(date.day / 7) === rule.nth;
		case 'yearly':
			return (
				(date.year - start.year) % rule.interval === 0 &&
				date.month === rule.month &&
				date.day === Math.min(rule.day, date.daysInMonth)
			);
	}
}

/** The occurrences from `from` to `to`, found by looking at every day: the reference for `occurrences`. */
export function referenceOccurrences(
	rule: Repeat,
	start: Temporal.PlainDate,
	from: Temporal.PlainDate,
	to: Temporal.PlainDate
): Temporal.PlainDate[] {
	const out: Temporal.PlainDate[] = [];
	let last = to;
	if (
		rule.until !== null &&
		Temporal.PlainDate.compare(Temporal.PlainDate.from(rule.until), last) < 0
	)
		last = Temporal.PlainDate.from(rule.until);
	// With a count, occurrences are numbered from the start, so the walk starts there.
	let day = rule.count === null && Temporal.PlainDate.compare(from, start) > 0 ? from : start;
	let seen = 0;
	for (; Temporal.PlainDate.compare(day, last) <= 0; day = day.add({ days: 1 })) {
		if (!matchesPattern(rule, start, day)) continue;
		seen++;
		if (rule.count !== null && seen > rule.count) break;
		if (Temporal.PlainDate.compare(day, from) >= 0) out.push(day);
	}
	return out;
}
