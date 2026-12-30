// Dates and wall-clock times as the calendar stores them (docs/calendar.md): a local date `YYYY-MM-DD` and a
// local time `HH:MM` in the family's zone. Plain TypeScript shared by the app and the Durable Object, which
// touches `Temporal` only when called (src/lib/time/index.ts says why).

/** A day of the week as Temporal numbers it (ISO): 1 = Monday … 7 = Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Whether a value is a real date written `YYYY-MM-DD`. Strict: `2027-02-31` is not one. `PlainDate.from` with
 * a string refuses a day the month doesn't have; built from fields it would quietly make it the 28th.
 */
export function isDate(value: unknown): value is string {
	if (typeof value !== 'string' || !datePattern.test(value)) return false;
	try {
		return Temporal.PlainDate.from(value).toString() === value;
	} catch {
		return false;
	}
}

/** Whether a value is a wall-clock time `HH:MM`, 00:00 to 23:59 (midnight is 00:00 of the next day). */
export function isTime(value: unknown): value is string {
	return typeof value === 'string' && timePattern.test(value);
}

export const plainDate = (date: Temporal.PlainDate | string) => Temporal.PlainDate.from(date);

/** `b − a` in days. */
export function daysBetween(a: Temporal.PlainDate | string, b: Temporal.PlainDate | string) {
	return plainDate(a).until(plainDate(b), { largestUnit: 'day' }).days;
}

export function addDays(date: Temporal.PlainDate | string, days: number) {
	return plainDate(date).add({ days });
}

/** The Monday of a date's week; weeks start on Monday (RRULE `WKST=MO`). */
export function mondayOf(date: Temporal.PlainDate) {
	return date.subtract({ days: date.dayOfWeek - 1 });
}

export const compareDates = (a: Temporal.PlainDate, b: Temporal.PlainDate) =>
	Temporal.PlainDate.compare(a, b);

export const earlier = (a: Temporal.PlainDate, b: Temporal.PlainDate) =>
	compareDates(a, b) <= 0 ? a : b;

export const later = (a: Temporal.PlainDate, b: Temporal.PlainDate) =>
	compareDates(a, b) >= 0 ? a : b;

/** `HH:MM` of a time. */
export function hhmm(time: Temporal.PlainTime | Temporal.PlainDateTime) {
	return `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`;
}

/** Minutes since midnight on the wall clock, 0–1439. */
export function minutesOf(time: Temporal.PlainTime | Temporal.PlainDateTime) {
	return time.hour * 60 + time.minute;
}

/**
 * A day of a month, or the month's last day when it's shorter (31 → 30 April, 28 February): the one place
 * the calendar clamps a date on purpose (docs/calendar.md).
 */
export function monthDay(month: Temporal.PlainYearMonth, day: number) {
	return Temporal.PlainDate.from(
		{ year: month.year, month: month.month, day },
		{ overflow: 'constrain' }
	);
}

/**
 * The `nth` (1–4) or last (−1) `weekday` of a month.
 */
export function nthWeekday(month: Temporal.PlainYearMonth, nth: number, weekday: number) {
	if (nth > 0) {
		const first = month.toPlainDate({ day: 1 });
		return first.add({ days: ((weekday - first.dayOfWeek + 7) % 7) + 7 * (nth - 1) });
	}
	const last = month.toPlainDate({ day: month.daysInMonth });
	return last.subtract({ days: (last.dayOfWeek - weekday + 7) % 7 });
}

/** Which week of its month a date is in, counting from its first day: 1 for the 1st–7th, 2 for 8th–14th… */
export const weekOfMonth = (date: Temporal.PlainDate) => Math.ceil(date.day / 7);

/** Whether a date is its weekday's last in the month. */
export const isLastWeekdayOfMonth = (date: Temporal.PlainDate) => date.day + 7 > date.daysInMonth;
