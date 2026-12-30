// Reminder instants (docs/calendar.md): the hand-checked fixture, the same one the Durable
// Object is held to in worker/reminders.test.ts, and property P8 over generated occurrences.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { zoned } from '#lib/time';
import { instances } from './instances.ts';
import type { CalendarEvent, Profile } from './records.ts';
import { caseFields, reminderCases, type ReminderCase } from './reminders.fixture.ts';
import { anchor, reminderTimes, snoozeUntil } from './reminders.ts';
import { runs, startDate } from './testing.ts';

const synced = { rev: 1, updatedAt: 0, updatedBy: null, deleted: false };

const caseEvent = (item: ReminderCase): CalendarEvent => ({ ...synced, ...caseFields(item) });

const asMs = ([kind, at]: [string, string]) => [kind, Temporal.Instant.from(at).epochMilliseconds];

describe('the reminder fixture', () => {
	it.each(reminderCases.map((item) => [item.name, item] as const))('%s', (_, item) => {
		const event = caseEvent(item);
		const overrides = (item.overrides ?? []).map((o) => ({ ...synced, ...o }));
		const found = instances([event], overrides, item.day, item.day).filter(
			(i) => i.occurrence === item.occurrence
		);
		expect(found).toHaveLength(1);
		const got = reminderTimes(found[0]!).map(({ kind, at }) => [kind, at.epochMilliseconds]);
		expect(got).toEqual(item.expected.map(asMs));
		// And the offsets as written: the wall clock the family sees.
		expect(reminderTimes(found[0]!).map(({ at }) => at.toString().slice(0, 25))).toEqual(
			item.expected.map(([, at]) => `${at.slice(0, 16)}:00${at.slice(16)}`)
		);
	});
});

describe('reminders', () => {
	const occurrence = fc.record({
		date: startDate,
		minute: fc.integer({ min: 0, max: 24 * 4 - 1 }).map((q) => q * 15),
		kind: fc.constantFrom('event', 'task', 'allDay'),
		travel: fc.oneof(fc.constant(null), fc.integer({ min: 5, max: 240 })),
		profile: fc.constantFrom<Profile>('obicno', 'uporno', 'tiho')
	});

	it('the evening one at 20:00 the day before, the final one 60/30/0 minutes before the anchor, none after it', () => {
		fc.assert(
			fc.property(occurrence, ({ date, minute, kind, travel, profile }) => {
				const time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
				const timed = kind === 'event';
				const event: CalendarEvent = {
					...synced,
					id: 'e',
					kind: kind === 'task' ? 'task' : 'event',
					title: 'x',
					notes: '',
					startDate: date.toString(),
					endDate: date.toString(),
					startTime: timed ? time : null,
					endTime: null,
					firstStep: null,
					travelMin: timed ? travel : null,
					profile,
					repeat: null,
					lead: null,
					members: []
				};
				const [instance] = instances([event], [], date, date);
				const times = reminderTimes(instance!);
				const final = times.at(-1)!;
				expect(final.kind).toBe('final');
				const minutes = { obicno: 60, uporno: 30, tiho: 0 }[profile];
				expect(anchor(instance!).epochMilliseconds - final.at.epochMilliseconds).toBe(
					minutes * 60_000
				);
				for (const { kind: k, at } of times) {
					if (k !== 'final') expect(at.epochMilliseconds).toBeLessThan(final.at.epochMilliseconds);
					if (k === 'pm') {
						expect(at.toPlainDate().toString()).toBe(date.subtract({ days: 1 }).toString());
						expect(at.toPlainTime().toString()).toBe('20:00:00');
					}
				}
				const ms = times.map(({ at }) => at.epochMilliseconds);
				expect(ms).toEqual([...ms].sort((a, b) => a - b));
				expect(new Set(ms).size).toBe(ms.length);
				// The evening review is only ever missing when it would be at or after the final one.
				const evening = zoned(date.subtract({ days: 1 }), '20:00').epochMilliseconds;
				if (profile !== 'tiho' && evening < final.at.epochMilliseconds)
					expect(times.some(({ kind: k }) => k === 'pm')).toBe(true);
			}),
			{ numRuns: runs }
		);
	});
});

describe('snooze', () => {
	it('10 minutes and an hour are real time; "Tomorrow" is the same wall-clock time tomorrow', () => {
		const at = zoned('2027-03-27', '21:15');
		expect(snoozeUntil(at, 10).toString()).toBe('2027-03-27T21:25:00+01:00[Europe/Zagreb]');
		expect(snoozeUntil(zoned('2027-03-28', '01:30'), 60).toString()).toBe(
			'2027-03-28T03:30:00+02:00[Europe/Zagreb]'
		);
		const tomorrow = snoozeUntil(at, 'tomorrow');
		expect(tomorrow.toString()).toBe('2027-03-28T21:15:00+02:00[Europe/Zagreb]');
		expect(tomorrow.since(at).total('hours')).toBe(23);
		expect(
			snoozeUntil(zoned('2027-10-30', '21:15'), 'tomorrow')
				.since(zoned('2027-10-30', '21:15'))
				.total('hours')
		).toBe(25);
	});
});
