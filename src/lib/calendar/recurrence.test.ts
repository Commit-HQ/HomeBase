// Repeat rules case by case (docs/calendar.md): concrete dates, hand-checked, for every row of the
// RRULE table, the checks the server relies on, and the trap of adding months to the previous occurrence.

import { describe, expect, it } from 'vitest';
import {
	countBefore,
	firstOnOrAfter,
	isOccurrence,
	nextOccurrence,
	occurrences,
	patternOf,
	readRepeat,
	repeatProblem,
	ruleOf,
	toRRule,
	type Repeat
} from './recurrence.ts';

const rule = (shape: Record<string, unknown>) => {
	const read = readRepeat(shape);
	if (!read) throw new Error(`not a rule: ${JSON.stringify(shape)}`);
	return read;
};
const dates = (repeat: Repeat, start: string, from: string, to: string) =>
	occurrences(repeat, start, from, to).map(String);

describe('expanding each case', () => {
	it('every day, every 3 days', () => {
		expect(dates(rule({ freq: 'daily' }), '2027-03-27', '2027-03-26', '2027-03-30')).toEqual([
			'2027-03-27',
			'2027-03-28',
			'2027-03-29',
			'2027-03-30'
		]);
		expect(
			dates(rule({ freq: 'daily', interval: 3 }), '2026-12-30', '2027-01-01', '2027-01-10')
		).toEqual(['2027-01-02', '2027-01-05', '2027-01-08']);
	});

	it('Tuesdays and Thursdays, from a Thursday: the Tuesday before the start isn’t one', () => {
		expect(
			dates(rule({ freq: 'weekly', days: [2, 4] }), '2026-12-17', '2026-12-14', '2026-12-31')
		).toEqual(['2026-12-17', '2026-12-22', '2026-12-24', '2026-12-29', '2026-12-31']);
	});

	it('every other week on Tuesday and Thursday from a Thursday, with a count', () => {
		const repeat = rule({ freq: 'weekly', interval: 2, days: [2, 4], count: 5 });
		expect(dates(repeat, '2026-12-17', '2026-12-01', '2027-03-01')).toEqual([
			'2026-12-17',
			'2026-12-29',
			'2026-12-31',
			'2027-01-12',
			'2027-01-14'
		]);
		// The weeks are from Monday (WKST=MO): the year's turn changes nothing.
		expect(dates(repeat, '2026-12-17', '2027-01-13', '2027-01-31')).toEqual(['2027-01-14']);
	});

	it('the 31st falls on every month’s last day, counted from the start, never from the last one', () => {
		expect(
			dates(rule({ freq: 'monthly', day: 31 }), '2027-01-31', '2027-01-01', '2027-12-31')
		).toEqual([
			'2027-01-31',
			'2027-02-28',
			'2027-03-31',
			'2027-04-30',
			'2027-05-31',
			'2027-06-30',
			'2027-07-31',
			'2027-08-31',
			'2027-09-30',
			'2027-10-31',
			'2027-11-30',
			'2027-12-31'
		]);
		// The trap: adding a month to the previous occurrence slides to the 28th after February.
		const start = Temporal.PlainDate.from('2027-01-31');
		expect(start.add({ months: 1 }).add({ months: 1 }).toString()).toBe('2027-03-28');
		expect(start.add({ months: 2 }).toString()).toBe('2027-03-31');
	});

	it('the 30th and the 29th: February’s last day, then the day again', () => {
		const on = (day: number) => rule({ freq: 'monthly', day });
		expect(dates(on(30), '2027-01-30', '2027-01-01', '2027-04-30')).toEqual([
			'2027-01-30',
			'2027-02-28',
			'2027-03-30',
			'2027-04-30'
		]);
		expect(dates(on(29), '2028-01-29', '2028-01-01', '2028-03-31')).toEqual([
			'2028-01-29',
			'2028-02-29',
			'2028-03-29'
		]);
		expect(dates(on(29), '2027-01-29', '2027-02-01', '2027-03-31')).toEqual([
			'2027-02-28',
			'2027-03-29'
		]);
	});

	it('begun in a month too short for its day: that month on its last day, then the day', () => {
		// "svaki mjesec 30." typed in February: February isn't skipped, and March is the 30th, not the 28th.
		const on = (day: number) => rule({ freq: 'monthly', day });
		expect(dates(on(30), '2027-02-28', '2027-02-01', '2027-04-30')).toEqual([
			'2027-02-28',
			'2027-03-30',
			'2027-04-30'
		]);
		expect(dates(on(31), '2027-04-30', '2027-04-01', '2027-07-31')).toEqual([
			'2027-04-30',
			'2027-05-31',
			'2027-06-30',
			'2027-07-31'
		]);
		expect(dates(on(30), '2028-02-29', '2028-02-01', '2028-03-31')).toEqual([
			'2028-02-29',
			'2028-03-30'
		]);
		// The count starts at the start.
		expect(
			dates(rule({ freq: 'monthly', day: 31, count: 2 }), '2027-02-28', '2027-01-01', '2027-12-31')
		).toEqual(['2027-02-28', '2027-03-31']);
	});

	it('every other month on the 31st', () => {
		expect(
			dates(
				rule({ freq: 'monthly', interval: 2, day: 31 }),
				'2026-12-31',
				'2026-12-01',
				'2027-08-31'
			)
		).toEqual(['2026-12-31', '2027-02-28', '2027-04-30', '2027-06-30', '2027-08-31']);
	});

	it('the second Tuesday and the last Friday', () => {
		expect(
			dates(rule({ freq: 'monthly', nth: 2 }), '2027-01-12', '2027-01-01', '2027-06-30')
		).toEqual(['2027-01-12', '2027-02-09', '2027-03-09', '2027-04-13', '2027-05-11', '2027-06-08']);
		expect(
			dates(rule({ freq: 'monthly', nth: -1 }), '2026-12-25', '2026-12-01', '2027-05-31')
		).toEqual(['2026-12-25', '2027-01-29', '2027-02-26', '2027-03-26', '2027-04-30', '2027-05-28']);
	});

	it('29 February every year: the 28th in the years between', () => {
		const leapDay = rule({ freq: 'yearly', month: 2, day: 29 });
		expect(dates(leapDay, '2028-02-29', '2028-01-01', '2033-12-31')).toEqual([
			'2028-02-29',
			'2029-02-28',
			'2030-02-28',
			'2031-02-28',
			'2032-02-29',
			'2033-02-28'
		]);
		// Begun in a common year: that year's 28th, then the 29th when there is one.
		expect(dates(leapDay, '2027-02-28', '2027-01-01', '2029-12-31')).toEqual([
			'2027-02-28',
			'2028-02-29',
			'2029-02-28'
		]);
		expect(
			dates(
				rule({ freq: 'yearly', interval: 4, month: 5, day: 3 }),
				'2026-05-03',
				'2026-01-01',
				'2036-12-31'
			)
		).toEqual(['2026-05-03', '2030-05-03', '2034-05-03']);
	});

	it('until a date, inclusive, and until the start itself', () => {
		const repeat = rule({ freq: 'weekly', days: [2], until: '2027-01-12' });
		expect(dates(repeat, '2026-12-22', '2026-12-01', '2027-12-31')).toEqual([
			'2026-12-22',
			'2026-12-29',
			'2027-01-05',
			'2027-01-12'
		]);
		expect(
			dates(rule({ freq: 'daily', until: '2027-03-28' }), '2027-03-28', '2027-01-01', '2027-12-31')
		).toEqual(['2027-03-28']);
	});

	it('a count, and the window inside it', () => {
		const repeat = rule({ freq: 'monthly', day: 31, count: 3 });
		expect(dates(repeat, '2027-01-31', '2027-01-01', '2027-12-31')).toEqual([
			'2027-01-31',
			'2027-02-28',
			'2027-03-31'
		]);
		expect(dates(repeat, '2027-01-31', '2027-03-01', '2027-12-31')).toEqual(['2027-03-31']);
		expect(dates(repeat, '2027-01-31', '2027-04-01', '2027-12-31')).toEqual([]);
	});

	it('never loses the night the clocks change: dates are dates', () => {
		expect(dates(rule({ freq: 'daily' }), '2027-03-27', '2027-03-27', '2027-03-29')).toContain(
			'2027-03-28'
		);
		expect(
			dates(rule({ freq: 'weekly', days: [7] }), '2027-10-24', '2027-10-01', '2027-11-07')
		).toEqual(['2027-10-24', '2027-10-31', '2027-11-07']);
	});
});

describe('one occurrence at a time', () => {
	const weekly = rule({ freq: 'weekly', days: [2, 4] });

	it('is an occurrence or not', () => {
		expect(isOccurrence(weekly, '2026-12-17', '2026-12-22')).toBe(true);
		expect(isOccurrence(weekly, '2026-12-17', '2026-12-15')).toBe(false);
		expect(isOccurrence(weekly, '2026-12-17', '2026-12-23')).toBe(false);
	});

	it('finds the next one, also before the start and after the end', () => {
		expect(nextOccurrence(weekly, '2026-12-17', '2026-12-17')?.toString()).toBe('2026-12-22');
		expect(nextOccurrence(weekly, '2026-12-17', '2020-01-01')?.toString()).toBe('2026-12-17');
		expect(
			nextOccurrence(
				rule({ freq: 'yearly', interval: 3, month: 5, day: 3 }),
				'2026-05-03',
				'2026-05-03'
			)?.toString()
		).toBe('2029-05-03');
		expect(
			nextOccurrence(rule({ freq: 'daily', count: 2 }), '2027-01-01', '2027-01-02')
		).toBeNull();
	});

	it('counts what came before', () => {
		// 17, 22 and 24 December.
		expect(countBefore(weekly, '2026-12-17', '2026-12-29')).toBe(3);
		expect(countBefore(weekly, '2026-12-17', '2026-12-17')).toBe(0);
	});

	it('finds the first date a pattern gives, clamped as the rule clamps it', () => {
		const at = (pattern: Parameters<typeof firstOnOrAfter>[0], date: string) =>
			firstOnOrAfter(pattern, date).toString();
		expect(at({ freq: 'weekly', days: [2, 4] }, '2026-12-18')).toBe('2026-12-22');
		expect(at({ freq: 'monthly', day: 31 }, '2027-02-05')).toBe('2027-02-28');
		expect(at({ freq: 'monthly', day: 30 }, '2027-02-10')).toBe('2027-02-28');
		expect(at({ freq: 'monthly', day: 30 }, '2028-02-10')).toBe('2028-02-29');
		expect(at({ freq: 'monthly', day: 31 }, '2027-04-30')).toBe('2027-04-30');
		expect(at({ freq: 'monthly', day: 15 }, '2026-12-17')).toBe('2027-01-15');
		expect(at({ freq: 'monthly', nth: -1, weekday: 5 }, '2026-12-26')).toBe('2027-01-29');
		expect(at({ freq: 'monthly', nth: 2, weekday: 2 }, '2026-12-08')).toBe('2026-12-08');
		expect(at({ freq: 'yearly', month: 2, day: 29 }, '2026-12-17')).toBe('2027-02-28');
		expect(at({ freq: 'yearly', month: 2, day: 29 }, '2028-01-10')).toBe('2028-02-29');
		expect(at({ freq: 'yearly', month: 2, day: 29 }, '2028-03-01')).toBe('2029-02-28');
	});

	it('makes the rule a pattern means, which starts where firstOnOrAfter says', () => {
		const base = { interval: 1, until: null, count: null };
		expect(ruleOf({ freq: 'monthly', day: 30 }, base)).toEqual({
			freq: 'monthly',
			...base,
			nth: null,
			day: 30
		});
		expect(ruleOf({ freq: 'monthly', nth: -1, weekday: 5 }, base)).toEqual({
			freq: 'monthly',
			...base,
			nth: -1,
			day: null
		});
		expect(ruleOf({ freq: 'yearly', month: 2, day: 29 }, base)).toEqual({
			freq: 'yearly',
			...base,
			month: 2,
			day: 29
		});
		for (const pattern of [
			{ freq: 'monthly', day: 30 },
			{ freq: 'monthly', day: 31 },
			{ freq: 'yearly', month: 2, day: 29 }
		] as const) {
			const start = firstOnOrAfter(pattern, '2027-02-10');
			expect(repeatProblem(ruleOf(pattern, base), start)).toBeNull();
			expect(patternOf(ruleOf(pattern, base), start)).toEqual(pattern);
		}
	});
});

describe('checking a rule', () => {
	it('refuses what isn’t one', () => {
		for (const shape of [
			null,
			[],
			'weekly',
			{ freq: 'hourly' },
			{ freq: 'daily', interval: 0 },
			{ freq: 'daily', interval: 100 },
			{ freq: 'daily', interval: 1.5 },
			{ freq: 'daily', until: '2027-01-01', count: 3 },
			{ freq: 'daily', count: 0 },
			{ freq: 'daily', count: 1000 },
			{ freq: 'daily', until: '2027-02-31' },
			{ freq: 'daily', until: '20270101' },
			{ freq: 'daily', days: [1] },
			{ freq: 'daily', colour: 'red' },
			{ freq: 'weekly' },
			{ freq: 'weekly', days: [] },
			{ freq: 'weekly', days: [0] },
			{ freq: 'weekly', days: [8] },
			{ freq: 'weekly', days: [4, 2] },
			{ freq: 'weekly', days: [2, 2] },
			{ freq: 'monthly', nth: 5 },
			{ freq: 'monthly', nth: 0 },
			{ freq: 'monthly', nth: -2 },
			// A monthly rule is by date or by weekday: exactly one of `day` and `nth`.
			{ freq: 'monthly' },
			{ freq: 'monthly', nth: null },
			{ freq: 'monthly', nth: 2, day: 12 },
			{ freq: 'monthly', day: 0 },
			{ freq: 'monthly', day: 32 },
			{ freq: 'monthly', day: 15.5 },
			{ freq: 'monthly', day: '15' },
			// A yearly rule names a day its month has in a leap year.
			{ freq: 'yearly' },
			{ freq: 'yearly', month: 2 },
			{ freq: 'yearly', day: 3 },
			{ freq: 'yearly', month: 0, day: 1 },
			{ freq: 'yearly', month: 13, day: 1 },
			{ freq: 'yearly', month: 2, day: 30 },
			{ freq: 'yearly', month: 4, day: 31 },
			{ freq: 'yearly', month: 5, day: 3, nth: 1 },
			{ freq: 'yearly', nth: 1 }
		])
			expect(readRepeat(shape), JSON.stringify(shape)).toBeUndefined();
	});

	it('fills what was left out, in one order', () => {
		expect(readRepeat({ count: 3, freq: 'weekly', days: [1] })).toEqual({
			freq: 'weekly',
			interval: 1,
			until: null,
			count: 3,
			days: [1]
		});
		expect(readRepeat({ day: 15, freq: 'monthly' })).toEqual({
			freq: 'monthly',
			interval: 1,
			until: null,
			count: null,
			nth: null,
			day: 15
		});
		expect(readRepeat({ freq: 'monthly', nth: -1 })).toEqual({
			freq: 'monthly',
			interval: 1,
			until: null,
			count: null,
			nth: -1,
			day: null
		});
		expect(readRepeat({ freq: 'yearly', month: 2, day: 29 })).toEqual({
			freq: 'yearly',
			interval: 1,
			until: null,
			count: null,
			month: 2,
			day: 29
		});
	});

	it('needs the start to be the first occurrence', () => {
		expect(repeatProblem(rule({ freq: 'weekly', days: [2, 4] }), '2026-12-17')).toBeNull();
		expect(repeatProblem(rule({ freq: 'weekly', days: [2] }), '2026-12-17')).toBe(
			'start_not_in_days'
		);
		expect(repeatProblem(rule({ freq: 'monthly', nth: 2 }), '2027-01-12')).toBeNull();
		expect(repeatProblem(rule({ freq: 'monthly', nth: 2 }), '2027-01-05')).toBe('start_not_nth');
		expect(repeatProblem(rule({ freq: 'monthly', nth: -1 }), '2027-01-29')).toBeNull();
		expect(repeatProblem(rule({ freq: 'monthly', nth: -1 }), '2027-01-22')).toBe('start_not_nth');
		expect(repeatProblem(rule({ freq: 'daily', until: '2027-01-01' }), '2027-01-02')).toBe(
			'until_before_start'
		);
		expect(repeatProblem(rule({ freq: 'daily', until: '2027-01-02' }), '2027-01-02')).toBeNull();
		// The day of the rule, clamped to the start's month.
		const monthly = (day: number) => rule({ freq: 'monthly', day });
		expect(repeatProblem(monthly(15), '2027-01-15')).toBeNull();
		expect(repeatProblem(monthly(15), '2027-01-16')).toBe('start_not_day');
		expect(repeatProblem(monthly(30), '2027-02-28')).toBeNull();
		expect(repeatProblem(monthly(31), '2027-04-30')).toBeNull();
		expect(repeatProblem(monthly(30), '2027-03-28')).toBe('start_not_day');
		expect(repeatProblem(monthly(30), '2028-02-28')).toBe('start_not_day');
		expect(repeatProblem(monthly(28), '2027-02-28')).toBeNull();
		const yearly = (month: number, day: number) => rule({ freq: 'yearly', month, day });
		expect(repeatProblem(yearly(2, 29), '2027-02-28')).toBeNull();
		expect(repeatProblem(yearly(2, 29), '2028-02-29')).toBeNull();
		expect(repeatProblem(yearly(2, 29), '2028-02-28')).toBe('start_not_day');
		expect(repeatProblem(yearly(5, 3), '2027-05-03')).toBeNull();
		expect(repeatProblem(yearly(5, 3), '2027-06-03')).toBe('start_not_day');
	});
});

describe('the RRULE each case means (docs/calendar.md)', () => {
	const cases: Array<[Record<string, unknown>, string, string | null, string]> = [
		[{ freq: 'daily' }, '2027-01-31', null, 'FREQ=DAILY'],
		[{ freq: 'daily', interval: 3 }, '2027-01-31', null, 'FREQ=DAILY;INTERVAL=3'],
		[{ freq: 'weekly', days: [2, 4] }, '2026-12-17', null, 'FREQ=WEEKLY;WKST=MO;BYDAY=TU,TH'],
		[
			{ freq: 'weekly', interval: 2, days: [5] },
			'2026-12-18',
			null,
			'FREQ=WEEKLY;INTERVAL=2;WKST=MO;BYDAY=FR'
		],
		[{ freq: 'monthly', day: 15 }, '2027-01-15', null, 'FREQ=MONTHLY;BYMONTHDAY=15'],
		[{ freq: 'monthly', day: 28 }, '2027-02-28', null, 'FREQ=MONTHLY;BYMONTHDAY=28'],
		[
			{ freq: 'monthly', day: 29 },
			'2027-01-29',
			null,
			'RSCALE=GREGORIAN;FREQ=MONTHLY;BYMONTHDAY=29;SKIP=BACKWARD'
		],
		[
			{ freq: 'monthly', day: 30 },
			'2027-02-28',
			null,
			'RSCALE=GREGORIAN;FREQ=MONTHLY;BYMONTHDAY=30;SKIP=BACKWARD'
		],
		[{ freq: 'monthly', day: 31 }, '2027-01-31', null, 'FREQ=MONTHLY;BYMONTHDAY=-1'],
		[{ freq: 'monthly', day: 31 }, '2027-02-28', null, 'FREQ=MONTHLY;BYMONTHDAY=-1'],
		[{ freq: 'monthly', nth: 2 }, '2027-01-12', null, 'FREQ=MONTHLY;BYDAY=2TU'],
		[{ freq: 'monthly', nth: -1 }, '2027-01-29', null, 'FREQ=MONTHLY;BYDAY=-1FR'],
		[
			{ freq: 'yearly', month: 5, day: 3 },
			'2027-05-03',
			null,
			'FREQ=YEARLY;BYMONTH=5;BYMONTHDAY=3'
		],
		[
			{ freq: 'yearly', month: 2, day: 29 },
			'2027-02-28',
			null,
			'RSCALE=GREGORIAN;FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;SKIP=BACKWARD'
		],
		[
			{ freq: 'weekly', days: [2], until: '2027-06-30' },
			'2026-12-22',
			null,
			'FREQ=WEEKLY;WKST=MO;BYDAY=TU;UNTIL=20270630'
		],
		// With a time, UNTIL is that time on the last day, in UTC: 17:00 summer time is 15:00Z.
		[
			{ freq: 'weekly', days: [2], until: '2027-06-29' },
			'2026-12-22',
			'17:00',
			'FREQ=WEEKLY;WKST=MO;BYDAY=TU;UNTIL=20270629T150000Z'
		],
		[{ freq: 'daily', count: 10 }, '2027-01-01', '08:00', 'FREQ=DAILY;COUNT=10']
	];
	it.each(cases)('%j from %s', (shape, start, time, expected) => {
		expect(toRRule(rule(shape), start, time)).toBe(expected);
	});
});
