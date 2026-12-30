// Our expansion against an independent RFC 5545 implementation, `rrule-temporal` (docs/calendar.md): for
// generated rules, the RRULE `toRRule` writes, read by the library, gives the same dates as `occurrences`; that
// includes RFC 7529's RSCALE/SKIP=BACKWARD for the 29th, the 30th and 29 February, also from a start on the
// shorter month's last day. So does the plain RFC 5545 BYSETPOS form of those, for a client without RFC
// 7529. Where we deliberately differ from plain RFC 5545, a test confirms the difference is still there, so a
// change in the library is noticed.
// Native Temporal only (project `app`): the oracle is a reference, not code that reaches a phone.

import fc from 'fast-check';
import { RRuleTemporal } from 'rrule-temporal';
import { describe, expect, it } from 'vitest';
import { instances } from './instances.ts';
import type { CalendarEvent } from './records.ts';
import { occurrences, readRepeat, toRRule, type Repeat } from './recurrence.ts';
import { runs, withRule } from './testing.ts';

const compact = (date: Temporal.PlainDate | string) => date.toString().replaceAll('-', '');

/** The library's occurrences from `from` to `to` (whole days in `zone`), as dates. */
function oracle(
	rruleString: string,
	zone: string,
	from: Temporal.PlainDate,
	to: Temporal.PlainDate
) {
	const rule = new RRuleTemporal({ rruleString });
	return rule
		.between(
			from.toZonedDateTime({ timeZone: zone }),
			to.add({ days: 1 }).toZonedDateTime({ timeZone: zone }).subtract({ nanoseconds: 1 }),
			true
		)
		.map((hit) => hit.toPlainDate().toString());
}

const ours = (
	rule: Repeat,
	start: Temporal.PlainDate,
	from: Temporal.PlainDate,
	to: Temporal.PlainDate
) => occurrences(rule, start, from, to).map(String);

/**
 * Plain RFC 5545's way of saying "the 29th or 30th, or the last day when the month is shorter": the last of the
 * days from the 28th to it (BYSETPOS=-1). Null where `toRRule` needs no RFC 7529.
 */
function bySetPos(rule: Repeat) {
	const byMonthDay = rule.freq === 'monthly' && rule.nth === null && rule.day > 28 && rule.day < 31;
	const leapDay = rule.freq === 'yearly' && rule.month === 2 && rule.day === 29;
	if (!byMonthDay && !leapDay) return null;
	const parts = [`FREQ=${rule.freq.toUpperCase()}`];
	if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
	if (leapDay) parts.push('BYMONTH=2');
	const days = Array.from({ length: rule.day - 27 }, (_, i) => 28 + i);
	parts.push(`BYMONTHDAY=${days.join(',')}`, 'BYSETPOS=-1');
	if (rule.until) parts.push(`UNTIL=${compact(rule.until)}`);
	if (rule.count) parts.push(`COUNT=${rule.count}`);
	return parts.join(';');
}

const window = withRule.chain(({ start, rule }) =>
	fc
		.tuple(fc.integer({ min: -60, max: 2500 }), fc.integer({ min: 0, max: 730 }))
		.map(([offset, length]) => {
			const from = start.add({ days: offset });
			return { start, rule, from, to: from.add({ days: length }) };
		})
);

/** How many generated rules each comparison saw, for the report. */
const corpus = { allDay: 0, timed: 0, rscale: 0, clamped: 0, bySetPos: 0, dates: 0 };
const compared = (dates: string[]) => {
	corpus.dates += dates.length;
	return dates;
};

describe('the same dates as rrule-temporal', () => {
	it('for all-day rules (DTSTART;VALUE=DATE, UNTIL a date)', () => {
		fc.assert(
			fc.property(window, ({ start, rule, from, to }) => {
				corpus.allDay++;
				const rrule = toRRule(rule, start, null);
				if (rrule.startsWith('RSCALE')) corpus.rscale++;
				if ((rule.freq === 'monthly' || rule.freq === 'yearly') && rule.day !== start.day)
					corpus.clamped++;
				const text = `DTSTART;VALUE=DATE:${compact(start)}\nRRULE:${rrule}`;
				expect(compared(ours(rule, start, from, to)), text).toEqual(oracle(text, 'UTC', from, to));
			}),
			{ numRuns: runs }
		);
	});

	it('for rules at noon in Zagreb (DTSTART;TZID=Europe/Zagreb, UNTIL in UTC)', () => {
		fc.assert(
			fc.property(window, ({ start, rule, from, to }) => {
				corpus.timed++;
				const text = `DTSTART;TZID=Europe/Zagreb:${compact(start)}T120000\nRRULE:${toRRule(rule, start, '12:00')}`;
				expect(compared(ours(rule, start, from, to)), text).toEqual(
					oracle(text, 'Europe/Zagreb', from, to)
				);
			}),
			{ numRuns: runs }
		);
	});

	it('for a start on the last day of a month too short for the rule’s day', () => {
		const from = Temporal.PlainDate.from('2027-01-01');
		const to = Temporal.PlainDate.from('2030-12-31');
		for (const [shape, start] of [
			[{ freq: 'monthly', day: 29 }, '2027-02-28'],
			[{ freq: 'monthly', day: 30 }, '2027-02-28'],
			[{ freq: 'monthly', day: 30, interval: 3 }, '2027-02-28'],
			[{ freq: 'monthly', day: 31 }, '2027-02-28'],
			[{ freq: 'monthly', day: 31 }, '2027-04-30'],
			[{ freq: 'monthly', day: 30, count: 5 }, '2028-02-29'],
			[{ freq: 'yearly', month: 2, day: 29 }, '2027-02-28'],
			[{ freq: 'yearly', month: 2, day: 29, until: '2030-02-28' }, '2029-02-28']
		] as const) {
			const rule = readRepeat(shape)!;
			const first = Temporal.PlainDate.from(start);
			const text = `DTSTART;VALUE=DATE:${compact(first)}\nRRULE:${toRRule(rule, first, null)}`;
			const got = ours(rule, first, from, to);
			expect(got[0], text).toBe(start);
			expect(got, text).toEqual(oracle(text, 'UTC', from, to));
		}
	});

	it('for the 29th, 30th and 29 February in plain RFC 5545 form (BYSETPOS=-1)', () => {
		const lastDays = window.filter(({ rule }) => bySetPos(rule) !== null);
		fc.assert(
			fc.property(lastDays, ({ start, rule, from, to }) => {
				corpus.bySetPos++;
				const text = `DTSTART;VALUE=DATE:${compact(start)}\nRRULE:${bySetPos(rule)}`;
				expect(compared(ours(rule, start, from, to)), text).toEqual(oracle(text, 'UTC', from, to));
			}),
			{ numRuns: 300 }
		);
		console.log(
			`rrule-temporal corpus: ${corpus.allDay} all-day (${corpus.rscale} RSCALE, ${corpus.clamped} from a clamped start), ${corpus.timed} timed, ${corpus.bySetPos} BYSETPOS rules, ${corpus.dates} dates compared`
		);
		// Not a comparison of mostly empty lists, and the clamped starts were there.
		expect(corpus.dates).toBeGreaterThan(20 * (corpus.allDay + corpus.timed));
		expect(corpus.rscale).toBeGreaterThan(runs / 50);
		expect(corpus.clamped).toBeGreaterThan(runs / 100);
	});
});

describe('where we differ from plain RFC 5545 on purpose', () => {
	const from = Temporal.PlainDate.from('2027-01-01');
	const to = Temporal.PlainDate.from('2027-12-31');

	it('1. a bare monthly rule from the 31st: RFC 5545 skips shorter months; we take the last day', () => {
		const text = 'DTSTART;VALUE=DATE:20270131\nRRULE:FREQ=MONTHLY';
		expect(oracle(text, 'UTC', from, to)).toEqual([
			'2027-01-31',
			'2027-03-31',
			'2027-05-31',
			'2027-07-31',
			'2027-08-31',
			'2027-10-31',
			'2027-12-31'
		]);
		const monthly = readRepeat({ freq: 'monthly', day: 31 })!;
		expect(ours(monthly, Temporal.PlainDate.from('2027-01-31'), from, to)).toHaveLength(12);
	});

	it('2. a bare yearly rule from 29 February: RFC 5545 only in leap years; we every year', () => {
		const text = 'DTSTART;VALUE=DATE:20280229\nRRULE:FREQ=YEARLY';
		const until = Temporal.PlainDate.from('2033-12-31');
		const start = Temporal.PlainDate.from('2028-02-29');
		expect(oracle(text, 'UTC', start, until)).toEqual(['2028-02-29', '2032-02-29']);
		expect(
			ours(readRepeat({ freq: 'yearly', month: 2, day: 29 })!, start, start, until)
		).toHaveLength(6);
	});

	it('3. a time the spring change skips: RFC 5545 drops the occurrence; ours is at 03:30', () => {
		const text = 'DTSTART;TZID=Europe/Zagreb:20270327T023000\nRRULE:FREQ=DAILY;COUNT=3';
		expect(new RRuleTemporal({ rruleString: text }).all().map(String)).toEqual([
			'2027-03-27T02:30:00+01:00[Europe/Zagreb]',
			'2027-03-29T02:30:00+02:00[Europe/Zagreb]',
			'2027-03-30T02:30:00+02:00[Europe/Zagreb]'
		]);
		const event: CalendarEvent = {
			id: 'e',
			kind: 'event',
			title: 'Let',
			notes: '',
			startDate: '2027-03-27',
			endDate: '2027-03-27',
			startTime: '02:30',
			endTime: null,
			firstStep: null,
			travelMin: null,
			profile: 'obicno',
			repeat: readRepeat({ freq: 'daily', count: 3 })!,
			lead: null,
			members: [],
			rev: 1,
			updatedAt: 0,
			updatedBy: null,
			deleted: false
		};
		expect(
			instances([event], [], '2027-03-27', '2027-03-31').map(({ start }) => start.toString())
		).toEqual(['2027-03-27T02:30:00', '2027-03-28T03:30:00', '2027-03-29T02:30:00']);
	});

	it('4. a fifth weekday of the month can’t be written: our rules offer the last instead', () => {
		expect(readRepeat({ freq: 'monthly', nth: 5 })).toBeUndefined();
	});
});
