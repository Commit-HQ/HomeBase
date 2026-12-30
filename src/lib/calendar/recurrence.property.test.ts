// That no occurrence is ever skipped (docs/calendar.md), over generated rules 2026–2036 with extra
// weight on the 28th–31st, 29 February, the Sundays the clocks change, Mondays and Sundays: the fast expansion
// equals the day-by-day definition, no period goes missing, windows add up, `next` is the next, and a count or
// an end date is kept exactly. P2a and P2b begin a day of the month or year on any day, as the quick entry does,
// so a rule begun in a month too short for its day is held to the same. Temporal values are built from
// integers, never from `Date`.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { daysBetween } from './dates.ts';
import {
	firstOnOrAfter,
	nextOccurrence,
	occurrences,
	repeatProblem,
	ruleOf,
	type Pattern,
	type Repeat
} from './recurrence.ts';
import { referenceOccurrences } from './reference.ts';
import { runs, startDate, withRule } from './testing.ts';

/** A window: six weeks as a month grid shows them, or anything up to two years, around the start. */
const windowOf = (start: Temporal.PlainDate) =>
	fc.oneof(
		fc.integer({ min: -2, max: 60 }).map((months) => {
			const first = start.toPlainYearMonth().add({ months }).toPlainDate({ day: 1 });
			const from = first.subtract({ days: first.dayOfWeek - 1 });
			return { from, to: from.add({ days: 41 }) };
		}),
		fc
			.tuple(fc.integer({ min: -400, max: 3000 }), fc.integer({ min: 0, max: 730 }))
			.map(([offset, length]) => {
				const from = start.add({ days: offset });
				return { from, to: from.add({ days: length }) };
			})
	);

const strings = (dates: Temporal.PlainDate[]) => dates.map(String);

describe('repeats never skip an occurrence', () => {
	it('the expansion is the day-by-day definition', () => {
		fc.assert(
			fc.property(
				withRule.chain(({ start, rule }) =>
					windowOf(start).map((window) => ({ start, rule, ...window }))
				),
				({ start, rule, from, to }) => {
					expect(strings(occurrences(rule, start, from, to))).toEqual(
						strings(referenceOccurrences(rule, start, from, to))
					);
				}
			),
			{ numRuns: runs }
		);
	});

	it('every period of the rule has its occurrence, from the start to the end', () => {
		fc.assert(
			fc.property(withRule, ({ start, rule }) => {
				const all = occurrences(rule, start, start, start.add({ years: 6 }));
				expect(all[0]?.toString()).toBe(start.toString());
				if (rule.freq === 'weekly') {
					const monday = (d: Temporal.PlainDate) => d.subtract({ days: d.dayOfWeek - 1 });
					const weeks = new Map<string, number[]>();
					for (const d of all) {
						const key = monday(d).toString();
						weeks.set(key, [...(weeks.get(key) ?? []), d.dayOfWeek]);
					}
					const keys = [...weeks.keys()];
					for (const [i, key] of keys.entries()) {
						if (i > 0) expect(daysBetween(keys[i - 1]!, key)).toBe(7 * rule.interval);
						const days = weeks.get(key)!;
						const expected = rule.days.filter((day) => i > 0 || day >= start.dayOfWeek);
						// Only the last week may end early (until, count or the horizon).
						if (i < keys.length - 1) expect(days).toEqual(expected);
						else expect(expected.slice(0, days.length)).toEqual(days);
					}
					return;
				}
				const index = (d: Temporal.PlainDate) =>
					rule.freq === 'daily'
						? daysBetween(start, d)
						: rule.freq === 'monthly'
							? (d.year - start.year) * 12 + d.month - start.month
							: d.year - start.year;
				for (const [i, d] of all.entries()) expect(index(d)).toBe(i * rule.interval);
			}),
			{ numRuns: runs }
		);
	});

	it('windows add up, wherever they are split', () => {
		fc.assert(
			fc.property(
				withRule.chain(({ start, rule }) =>
					windowOf(start).chain((window) =>
						fc
							.integer({ min: 0, max: daysBetween(window.from, window.to) })
							.map((split) => ({ start, rule, ...window, split: window.from.add({ days: split }) }))
					)
				),
				({ start, rule, from, to, split }) => {
					expect(strings(occurrences(rule, start, from, to))).toEqual([
						...strings(occurrences(rule, start, from, split)),
						...strings(occurrences(rule, start, split.add({ days: 1 }), to))
					]);
				}
			),
			{ numRuns: runs }
		);
	});

	it('the next occurrence is the first of the next twenty years', () => {
		fc.assert(
			fc.property(
				withRule.chain(({ start, rule }) =>
					fc
						.integer({ min: -60, max: 3000 })
						.map((days) => ({ start, rule, after: start.add({ days }) }))
				),
				({ start, rule, after }) => {
					const first = occurrences(
						rule,
						start,
						after.add({ days: 1 }),
						after.add({ years: 20 })
					)[0];
					expect(nextOccurrence(rule, start, after)?.toString() ?? null).toBe(
						first?.toString() ?? null
					);
				}
			),
			{ numRuns: runs }
		);
	});

	// "svaki mjesec 30." typed on 10 February. Whatever the day it's typed, the day it repeats on and how
	// often, the first occurrence is the first that hasn't gone, the month (or year) it's typed in included, and
	// from there no month (or year) of the rule lacks its occurrence, on its day or its last day.
	const created = fc.record({
		date: startDate,
		interval: fc.integer({ min: 1, max: 4 }),
		count: fc.option(fc.integer({ min: 1, max: 24 }), { nil: null })
	});
	/** Past the last occurrence with a count, or 24 periods and one more without. */
	const periods = (count: number | null, interval: number) => ((count ?? 24) + 1) * interval;
	const clamp = (month: Temporal.PlainYearMonth, day: number) =>
		month.toPlainDate({ day: Math.min(day, month.daysInMonth) });

	/** The rule a pattern makes from `date`, checked as the server checks it, and its occurrences. */
	function begin(
		pattern: Pattern,
		date: Temporal.PlainDate,
		interval: number,
		count: number | null,
		horizon: Temporal.PlainDate
	) {
		const start = firstOnOrAfter(pattern, date);
		const rule = ruleOf(pattern, { interval, until: null, count });
		expect(repeatProblem(rule, start)).toBeNull();
		const all = occurrences(rule, start, start, horizon);
		// The day-by-day definition agrees on the first two years (the first property holds it to the rest).
		const near = start.add({ years: 2 });
		expect(strings(occurrences(rule, start, start, near))).toEqual(
			strings(referenceOccurrences(rule, start, start, near))
		);
		if (count !== null) expect(all).toHaveLength(count);
		expect(all[0]?.toString()).toBe(start.toString());
		return { start, all };
	}

	it('a day of the month, begun on any day, misses no month, the first included', () => {
		fc.assert(
			fc.property(created, fc.integer({ min: 1, max: 31 }), ({ date, interval, count }, day) => {
				const horizon = date.add({ months: periods(count, interval) });
				const { start, all } = begin({ freq: 'monthly', day }, date, interval, count, horizon);
				const here = date.toPlainYearMonth();
				const first =
					Temporal.PlainDate.compare(clamp(here, day), date) >= 0 ? here : here.add({ months: 1 });
				expect(start.toString()).toBe(clamp(first, day).toString());
				// The kth is the kth interval-th month's clamped day, and without a count the one after the
				// last is past the horizon: none is left out.
				const at = (k: number) => clamp(first.add({ months: k * interval }), day);
				for (const [k, occurrence] of all.entries())
					expect(occurrence.toString()).toBe(at(k).toString());
				if (count === null) expect(Temporal.PlainDate.compare(at(all.length), horizon)).toBe(1);
			}),
			{ numRuns: runs }
		);
	});

	it('a day of the year, 29 February included, begun on any day, misses no year', () => {
		fc.assert(
			fc.property(
				created,
				fc.integer({ min: 1, max: 12 }).chain((month) =>
					fc
						.integer({
							min: 1,
							max: Temporal.PlainYearMonth.from({ year: 2028, month }).daysInMonth
						})
						.map((day) => ({ month, day }))
				),
				({ date, interval, count }, { month, day }) => {
					const horizon = date.add({ years: periods(count, interval) });
					const { start, all } = begin(
						{ freq: 'yearly', month, day },
						date,
						interval,
						count,
						horizon
					);
					const inYear = (year: number) =>
						clamp(Temporal.PlainYearMonth.from({ year, month }), day);
					const year =
						Temporal.PlainDate.compare(inYear(date.year), date) >= 0 ? date.year : date.year + 1;
					expect(start.toString()).toBe(inYear(year).toString());
					for (const [k, occurrence] of all.entries())
						expect(occurrence.toString()).toBe(inYear(year + k * interval).toString());
					if (count === null)
						expect(Temporal.PlainDate.compare(inYear(year + all.length * interval), horizon)).toBe(
							1
						);
				}
			),
			{ numRuns: runs }
		);
	});

	it('a count is exactly that many; nothing comes after an end date', () => {
		const ending = withRule.filter(({ rule }) => rule.count !== null || rule.until !== null);
		fc.assert(
			fc.property(ending, ({ start, rule }) => {
				const all = occurrences(rule, start, start, start.add({ years: 300 }));
				if (rule.count !== null) expect(all).toHaveLength(rule.count);
				if (rule.until !== null) {
					const last = all.at(-1)!;
					const until = Temporal.PlainDate.from(rule.until);
					expect(Temporal.PlainDate.compare(last, until)).toBeLessThanOrEqual(0);
					const open: Repeat = { ...rule, until: null };
					const after = nextOccurrence(open, start, last)!;
					expect(Temporal.PlainDate.compare(after, until)).toBe(1);
				}
			}),
			{ numRuns: runs }
		);
	});
});
