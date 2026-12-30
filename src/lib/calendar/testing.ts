// Generators for the property tests (docs/calendar.md), shared by their files: start dates 2026–2036 with
// extra weight where calendars go wrong, and repeat rules of every kind whose first occurrence is the
// start. Test code only; nothing in the app imports it.

import fc from 'fast-check';
import { readRepeat, repeatProblem } from './recurrence.ts';
import { transitions } from './selfcheck.ts';

/** Runs per property: at least 1000. */
export const runs = 1000;

const date = (year: number, month: number, day: number) =>
	Temporal.PlainDate.from({ year, month, day }, { overflow: 'constrain' });

const year = fc.integer({ min: 2026, max: 2036 });
const month = fc.integer({ min: 1, max: 12 });

/** A start date, often one where calendars go wrong. */
export const startDate = fc.oneof(
	fc.tuple(year, month, fc.integer({ min: 1, max: 31 })).map(([y, m, d]) => date(y, m, d)),
	fc.tuple(year, month, fc.integer({ min: 28, max: 31 })).map(([y, m, d]) => date(y, m, d)),
	fc.constantFrom('2028-02-29', '2032-02-29', '2036-02-29').map((d) => Temporal.PlainDate.from(d)),
	fc.constantFrom(...Object.values(transitions).flat()).map((d) => Temporal.PlainDate.from(d)),
	fc.tuple(year, fc.integer({ min: 0, max: 52 }), fc.constantFrom(1, 7)).map(([y, week, day]) => {
		const first = date(y, 1, 1);
		return first.add({ days: 7 * week + ((day - first.dayOfWeek + 7) % 7) });
	})
);

/** A rule whose first occurrence is `start` (docs/calendar.md), from every kind of rule. */
export const ruleFor = (start: Temporal.PlainDate) =>
	fc
		.record({
			freq: fc.constantFrom('daily', 'weekly', 'monthly', 'yearly'),
			interval: fc.integer({ min: 1, max: 4 }),
			end: fc.constantFrom('none', 'until', 'count'),
			untilDays: fc.integer({ min: 0, max: 900 }),
			count: fc.integer({ min: 1, max: 60 }),
			extraDays: fc.subarray([1, 2, 3, 4, 5, 6, 7]),
			nth: fc.boolean(),
			later: fc.integer({ min: 0, max: 3 })
		})
		.map(({ freq, interval, end, untilDays, count, extraDays, nth, later }) => {
			// The day it repeats on: the start's, or, when the start is its month's last day, maybe a later one
			// the month lacks ("svaki mjesec 30." begun on 28 February).
			const atEnd = start.day === start.daysInMonth;
			const day = (max: number) => (atEnd ? Math.min(start.day + later, max) : start.day);
			const shape: Record<string, unknown> = {
				freq,
				interval,
				until: end === 'until' ? start.add({ days: untilDays }).toString() : null,
				count: end === 'count' ? (freq === 'yearly' ? Math.min(count, 12) : count) : null
			};
			if (freq === 'weekly')
				shape.days = [...new Set([start.dayOfWeek, ...extraDays])].sort((a, b) => a - b);
			if (freq === 'monthly') {
				// The week of the month the start is in, or "last" when it's the last such weekday.
				const week = Math.ceil(start.day / 7);
				const last = start.day + 7 > start.daysInMonth;
				shape.nth = !nth ? null : last && (week > 4 || week % 2 === 0) ? -1 : week <= 4 ? week : -1;
				shape.day = shape.nth === null ? day(31) : null;
			}
			if (freq === 'yearly') {
				shape.month = start.month;
				shape.day = day(start.month === 2 ? 29 : start.daysInMonth);
			}
			const rule = readRepeat(shape);
			if (!rule || repeatProblem(rule, start))
				throw new Error(`bad rule ${JSON.stringify(shape)} ${start}`);
			return rule;
		});

export const withRule = startDate.chain((start) => ruleFor(start).map((rule) => ({ start, rule })));
