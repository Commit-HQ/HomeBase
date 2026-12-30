// Recurrence (docs/calendar.md): our small JSON, its checks, its expansion into dates, and the exact RRULE
// each case means. The one rule the whole module keeps: `start` is always the first occurrence. The day of the
// month or year a rule repeats on is part of the rule (`day`, `month`), because the start can't always say it:
// "svaki mjesec 30." begun in February first occurs on 28 February, and the 28th isn't the day it repeats on.
// Each month's occurrence is `min(day, days in the month)`, so `day: 31` is every month's last day.
// The weekday of an nth-weekday rule is still read from the start.
//
// Expansion works on dates only. A time becomes an instant later (`zoned`), so an occurrence in the hour the
// spring change skips moves to 03:30 instead of disappearing, as RFC 5545 would have it.

import {
	compareDates,
	daysBetween,
	earlier,
	isDate,
	isLastWeekdayOfMonth,
	later,
	mondayOf,
	monthDay,
	nthWeekday,
	plainDate,
	weekOfMonth,
	type Weekday
} from './dates.ts';
import { zoned } from '#lib/time';

export type { Weekday };
export type Nth = 1 | 2 | 3 | 4 | -1;

export interface RepeatBase {
	/** Every `interval`th day, week, month or year: 1–99. */
	interval: number;
	/** The last day it may occur, inclusive; never with `count`. */
	until: string | null;
	/** How many times it occurs, from `start`: 1–999; never with `until`. */
	count: number | null;
}

export type Repeat = RepeatBase &
	(
		| { freq: 'daily' }
		| { freq: 'weekly'; days: Weekday[] }
		/** By date: the `day`th of each month, or its last day when the month is shorter. */
		| { freq: 'monthly'; nth: null; day: number }
		/** By weekday: the `nth` of the start's weekday in each month. */
		| { freq: 'monthly'; nth: Nth; day: null }
		/** `day` of `month`, valid in a leap year: 29 February is 28 February in a common year. */
		| { freq: 'yearly'; month: number; day: number }
	);

export const maxInterval = 99;
export const maxCount = 999;

const nths: readonly (Nth | null)[] = [null, 1, 2, 3, 4, -1];
const isWeekday = (value: unknown): value is Weekday =>
	Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 7;
const isInt = (value: unknown, min: number, max: number): value is number =>
	Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

/** The days `month` has in a leap year: the largest `day` a yearly rule may have. */
const leapDays = (month: number) => Temporal.PlainYearMonth.from({ year: 2028, month }).daysInMonth;

/**
 * A repeat rule as stored, from whatever was sent, or undefined if it isn't one: an unknown key, an
 * `interval` of 0, `until` with `count`, `nth: 5`, a weekly rule without days, days out of order, a monthly
 * rule with both or neither of `nth` and `day`, a yearly one without `month` and `day` or on 30 February.
 * Missing `interval`, `until` and `count` mean 1, null and null, and a monthly rule's missing `nth` or `day`
 * null; the rule comes back with every key, in one order.
 */
export function readRepeat(value: unknown): Repeat | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
	const rule = value as Record<string, unknown>;
	const allowed: Record<string, string[]> = {
		daily: [],
		weekly: ['days'],
		monthly: ['nth', 'day'],
		yearly: ['month', 'day']
	};
	const freq = rule.freq;
	if (typeof freq !== 'string' || !Object.hasOwn(allowed, freq)) return undefined;
	const keys = ['freq', 'interval', 'until', 'count', ...allowed[freq]!];
	if (Object.keys(rule).some((key) => !keys.includes(key))) return undefined;
	const interval = rule.interval ?? 1;
	const until = rule.until ?? null;
	const count = rule.count ?? null;
	if (!Number.isInteger(interval) || (interval as number) < 1 || (interval as number) > maxInterval)
		return undefined;
	if (until !== null && !isDate(until)) return undefined;
	if (
		count !== null &&
		(!Number.isInteger(count) || (count as number) < 1 || (count as number) > maxCount)
	)
		return undefined;
	if (until !== null && count !== null) return undefined;
	const base = {
		interval: interval as number,
		until: until as string | null,
		count: count as number | null
	};
	switch (freq) {
		case 'daily':
			return { freq, ...base };
		case 'yearly': {
			const { month, day } = rule;
			if (!isInt(month, 1, 12) || !isInt(day, 1, leapDays(month))) return undefined;
			return { freq, ...base, month, day };
		}
		case 'weekly': {
			const days = rule.days;
			if (!Array.isArray(days) || days.length === 0 || !days.every(isWeekday)) return undefined;
			// Sorted, each day once: the expansion counts occurrences in this order.
			if (days.some((day, i) => i > 0 && day <= days[i - 1]!)) return undefined;
			return { freq, ...base, days: [...days] };
		}
		case 'monthly': {
			const nth = rule.nth ?? null;
			const day = rule.day ?? null;
			if (!nths.includes(nth as Nth | null)) return undefined;
			if (nth === null) return isInt(day, 1, 31) ? { freq, ...base, nth, day } : undefined;
			return day === null ? { freq, ...base, nth: nth as Nth, day } : undefined;
		}
	}
	return undefined;
}

/**
 * Why a rule can't start on `start`, or null when it can: `start` must be its first occurrence
 * (docs/calendar.md), so on its own month's day of the rule (28 February for `day: 30`), and `until` not
 * before it.
 */
export function repeatProblem(rule: Repeat, start: Temporal.PlainDate | string) {
	const first = plainDate(start);
	if (rule.until !== null && compareDates(plainDate(rule.until), first) < 0)
		return 'until_before_start';
	if (rule.freq === 'weekly' && !rule.days.includes(first.dayOfWeek as Weekday))
		return 'start_not_in_days';
	if (rule.freq === 'monthly' && rule.nth !== null) {
		const fits = rule.nth === -1 ? isLastWeekdayOfMonth(first) : weekOfMonth(first) === rule.nth;
		if (!fits) return 'start_not_nth';
	}
	const clamped = (day: number) => Math.min(day, first.daysInMonth);
	if (rule.freq === 'monthly' && rule.nth === null && first.day !== clamped(rule.day))
		return 'start_not_day';
	if (rule.freq === 'yearly' && (first.month !== rule.month || first.day !== clamped(rule.day)))
		return 'start_not_day';
	return null;
}

/** Months from `start`'s month to `date`'s. */
const monthIndex = (start: Temporal.PlainDate, date: Temporal.PlainDate) =>
	(date.year - start.year) * 12 + date.month - start.month;

/** The occurrence of period `k` (0 = start's) of a daily, monthly or yearly rule: exactly one per period. */
function periodDate(rule: Repeat, start: Temporal.PlainDate, k: number): Temporal.PlainDate {
	const n = k * rule.interval;
	switch (rule.freq) {
		case 'daily':
			return start.add({ days: n });
		case 'monthly': {
			// The rule's day in each month, never the previous occurrence's: after 28 February comes 31 March.
			//
			const month = start.toPlainYearMonth().add({ months: n });
			return rule.nth === null
				? monthDay(month, rule.day)
				: nthWeekday(month, rule.nth, start.dayOfWeek);
		}
		case 'yearly':
			return Temporal.PlainDate.from(
				{ year: start.year + n, month: rule.month, day: rule.day },
				{ overflow: 'constrain' }
			);
		case 'weekly':
			throw new Error('weekly rules have no single date per period');
	}
}

function periodIndex(rule: Repeat, start: Temporal.PlainDate, date: Temporal.PlainDate) {
	switch (rule.freq) {
		case 'daily':
			return daysBetween(start, date);
		case 'monthly':
			return monthIndex(start, date);
		default:
			return date.year - start.year;
	}
}

/**
 * Every occurrence from `from` to `to`, both inclusive, in order. It jumps straight to the window's first
 * period, so its cost is the number of results, not the distance from `start`.
 */
export function occurrences(
	rule: Repeat,
	startDate: Temporal.PlainDate | string,
	fromDate: Temporal.PlainDate | string,
	toDate: Temporal.PlainDate | string
): Temporal.PlainDate[] {
	const start = plainDate(startDate);
	const lo = later(plainDate(fromDate), start);
	const hi =
		rule.until === null ? plainDate(toDate) : earlier(plainDate(toDate), plainDate(rule.until));
	const out: Temporal.PlainDate[] = [];
	if (compareDates(lo, hi) > 0) return out;
	if (rule.freq === 'weekly') {
		const firstMonday = mondayOf(start);
		const { days, interval, count } = rule;
		// Days of the first week before `start` don't count: occurrences are numbered from `start`.
		const before = days.filter((day) => day < start.dayOfWeek).length;
		let week = Math.ceil(daysBetween(firstMonday, mondayOf(lo)) / 7 / interval) * interval;
		for (;;) {
			const monday = firstMonday.add({ days: 7 * week });
			if (compareDates(monday, hi) > 0) return out;
			for (const [i, day] of days.entries()) {
				const date = monday.add({ days: day - 1 });
				const index = (week / interval) * days.length + i - before;
				if (index < 0 || compareDates(date, lo) < 0) continue;
				if (compareDates(date, hi) > 0 || (count !== null && index >= count)) return out;
				out.push(date);
			}
			week += interval;
		}
	}
	for (let k = Math.max(0, Math.floor(periodIndex(rule, start, lo) / rule.interval)); ; k++) {
		if (rule.count !== null && k >= rule.count) return out;
		const date = periodDate(rule, start, k);
		if (compareDates(date, hi) > 0) return out;
		// At most the window's first period falls before `lo`.
		if (compareDates(date, lo) >= 0) out.push(date);
	}
}

/** Whether a date is an occurrence of a rule. */
export function isOccurrence(
	rule: Repeat,
	start: Temporal.PlainDate | string,
	date: Temporal.PlainDate | string
) {
	return occurrences(rule, start, date, date).length === 1;
}

/** Two of a rule's periods, in days, months or years: the next occurrence, if any, is within them. */
function twoPeriods(rule: Repeat): Temporal.DurationLike {
	const n = 2 * rule.interval;
	switch (rule.freq) {
		case 'daily':
			return { days: n };
		case 'weekly':
			return { days: 7 * n };
		case 'monthly':
			return { months: n };
		case 'yearly':
			return { years: n };
	}
}

/** The first occurrence after `after`, or null when the rule has ended. */
export function nextOccurrence(
	rule: Repeat,
	start: Temporal.PlainDate | string,
	after: Temporal.PlainDate | string
): Temporal.PlainDate | null {
	const from = later(plainDate(after).add({ days: 1 }), plainDate(start));
	return occurrences(rule, start, from, from.add(twoPeriods(rule)))[0] ?? null;
}

/** How many occurrences come before `date`: what "this and following" leaves the old series with a count. */
export function countBefore(
	rule: Repeat,
	start: Temporal.PlainDate | string,
	date: Temporal.PlainDate | string
) {
	return occurrences(rule, start, start, plainDate(date).subtract({ days: 1 })).length;
}

/**
 * What a rule repeats, before it has a start: what the entry form and the parser know when someone types "svaki zadnji
 * petak u mjesecu". `firstOnOrAfter` turns it into the start date.
 */
export type Pattern =
	| { freq: 'daily' }
	| { freq: 'weekly'; days: Weekday[] }
	| { freq: 'monthly'; day: number }
	| { freq: 'monthly'; nth: Nth; weekday: Weekday }
	| { freq: 'yearly'; month: number; day: number };

/**
 * The first date on or after `date` that a pattern gives: the start date to save. A day of the month or year
 * is clamped as the rule clamps it, so the first month is never missed: "svaki mjesec 30." begun on
 * 10 February first occurs on 28 February, and 29 February is 28 February in a common year.
 */
export function firstOnOrAfter(pattern: Pattern, dateIn: Temporal.PlainDate | string) {
	const date = plainDate(dateIn);
	switch (pattern.freq) {
		case 'daily':
			return date;
		case 'weekly': {
			for (let i = 0; ; i++) {
				const candidate = date.add({ days: i });
				if (pattern.days.includes(candidate.dayOfWeek as Weekday)) return candidate;
			}
		}
		case 'monthly': {
			let month = date.toPlainYearMonth();
			for (;;) {
				if ('nth' in pattern) {
					const candidate = nthWeekday(month, pattern.nth, pattern.weekday);
					if (compareDates(candidate, date) >= 0) return candidate;
				} else {
					const candidate = monthDay(month, pattern.day);
					if (compareDates(candidate, date) >= 0) return candidate;
				}
				month = month.add({ months: 1 });
			}
		}
		case 'yearly': {
			for (let year = date.year; ; year++) {
				const month = Temporal.PlainYearMonth.from({ year, month: pattern.month });
				const candidate = monthDay(month, pattern.day);
				if (compareDates(candidate, date) >= 0) return candidate;
			}
		}
	}
}

/** A stored rule and its start, as the pattern they repeat. */
export function patternOf(rule: Repeat, startDate: Temporal.PlainDate | string): Pattern {
	const start = plainDate(startDate);
	switch (rule.freq) {
		case 'daily':
			return { freq: 'daily' };
		case 'weekly':
			return { freq: 'weekly', days: rule.days };
		case 'monthly':
			return rule.nth === null
				? { freq: 'monthly', day: rule.day }
				: { freq: 'monthly', nth: rule.nth, weekday: start.dayOfWeek as Weekday };
		case 'yearly':
			return { freq: 'yearly', month: rule.month, day: rule.day };
	}
}

/** The rule that repeats a pattern this often, until then: what the parser and the entry form save, from `firstOnOrAfter`. */
export function ruleOf(pattern: Pattern, base: RepeatBase): Repeat {
	switch (pattern.freq) {
		case 'daily':
			return { freq: 'daily', ...base };
		case 'weekly':
			return { freq: 'weekly', ...base, days: pattern.days };
		case 'monthly':
			return 'nth' in pattern
				? { freq: 'monthly', ...base, nth: pattern.nth, day: null }
				: { freq: 'monthly', ...base, nth: null, day: pattern.day };
		case 'yearly':
			return { freq: 'yearly', ...base, month: pattern.month, day: pattern.day };
	}
}

const byDay = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const compact = (date: Temporal.PlainDate | string) =>
	plainDate(date).toString().replaceAll('-', '');

/**
 * The RRULE a rule means (docs/calendar.md), for export later and for the tests' oracle. With a time, the
 * DTSTART is `TZID=Europe/Zagreb` and UNTIL is that time on the last day, in UTC (RFC 5545 §3.3.10); all day,
 * UNTIL is a date. The 31st is `BYMONTHDAY=-1`, every month's last day, in plain RFC 5545; the 29th and 30th
 * and 29 February use RFC 7529's `RSCALE=GREGORIAN` with `SKIP=BACKWARD`, which moves a day a month lacks to
 * the month's last day. A yearly rule names its month and day, because DTSTART may be the clamped day.
 */
export function toRRule(
	rule: Repeat,
	startDate: Temporal.PlainDate | string,
	startTime: string | null
) {
	const start = plainDate(startDate);
	const skip =
		(rule.freq === 'monthly' && rule.nth === null && (rule.day === 29 || rule.day === 30)) ||
		(rule.freq === 'yearly' && rule.month === 2 && rule.day === 29);
	const parts = [...(skip ? ['RSCALE=GREGORIAN'] : []), `FREQ=${rule.freq.toUpperCase()}`];
	if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
	if (rule.freq === 'weekly')
		parts.push('WKST=MO', `BYDAY=${rule.days.map((day) => byDay[day - 1]).join(',')}`);
	if (rule.freq === 'monthly') {
		if (rule.nth !== null) parts.push(`BYDAY=${rule.nth}${byDay[start.dayOfWeek - 1]}`);
		else parts.push(`BYMONTHDAY=${rule.day === 31 ? -1 : rule.day}`);
	}
	if (rule.freq === 'yearly') parts.push(`BYMONTH=${rule.month}`, `BYMONTHDAY=${rule.day}`);
	if (skip) parts.push('SKIP=BACKWARD');
	if (rule.until !== null)
		parts.push(
			`UNTIL=${
				startTime === null
					? compact(rule.until)
					: zoned(rule.until, startTime)
							.toInstant()
							.toString({ smallestUnit: 'second' })
							.replaceAll(/[-:]/g, '')
			}`
		);
	if (rule.count !== null) parts.push(`COUNT=${rule.count}`);
	return parts.join(';');
}
