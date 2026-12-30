// What becomes of a reminder (src/lib/calendar/schedule.ts): repeats until Done, snoozes, late entries, who is
// reminded, the reviews, and the same across the nights the clocks change. Also run on the polyfill.

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	dues,
	finalAt,
	instances,
	nextReview,
	nothingSaid,
	recipients,
	reviewItems,
	reviewsBetween,
	stageOf,
	standings,
	waiting,
	type CalendarEvent,
	type Confirmation,
	type EventFields,
	type Standing
} from './index.ts';
import { runs } from './testing.ts';
import { fromEpochMs, toEpochMs, zoned } from '#lib/time';

const event = (id: string, fields: Partial<EventFields> = {}, updatedAt = 0): CalendarEvent => ({
	id,
	kind: 'event',
	title: id,
	notes: '',
	startDate: '2027-01-14',
	endDate: fields.startDate ?? '2027-01-14',
	startTime: null,
	endTime: null,
	firstStep: null,
	travelMin: null,
	profile: 'obicno',
	repeat: null,
	lead: null,
	members: [],
	...fields,
	rev: 1,
	updatedAt,
	updatedBy: null,
	deleted: false
});
const one = (item: CalendarEvent) => instances([item], [], item.startDate, item.startDate)[0]!;
const said = (
	state: 'done' | 'snoozed',
	at: number,
	until: number | null = null
): Confirmation => ({
	id: `${state}-${at}`,
	eventId: 'zubar',
	occurrence: '2027-01-14',
	state,
	until,
	byMember: 'ana',
	at,
	rev: 1,
	updatedAt: at,
	updatedBy: 'ana',
	deleted: false
});
const at = (time: string, date = '2027-01-14') => toEpochMs(date, time);
const clock = (ms: number) => fromEpochMs(ms).toPlainDateTime().toString().slice(5, 16);
const list = (item: CalendarEvent, standing?: Standing) =>
	dues(one(item), standing).map(({ kind, at }) => `${kind} ${clock(at)}`);

const dentist = event('zubar', { startTime: '17:00', travelMin: 20 });

describe('an unanswered reminder', () => {
	it('comes exactly three more times, ten minutes apart, after the final one only', () => {
		expect(list(dentist)).toEqual([
			'pm 01-13T20:00',
			'final 01-14T15:40',
			'repeat 01-14T15:50',
			'repeat 01-14T16:00',
			'repeat 01-14T16:10'
		]);
		expect(list({ ...dentist, profile: 'uporno' }).filter((x) => x.startsWith('repeat'))).toEqual([
			'repeat 01-14T16:20',
			'repeat 01-14T16:30',
			'repeat 01-14T16:40'
		]);
	});

	it('comes once with Quiet', () => {
		expect(list({ ...dentist, profile: 'tiho' })).toEqual(['final 01-14T16:40']);
	});

	it('is over with Done, even when a later Snooze arrives from another phone', () => {
		const both = standings([
			said('done', at('15:45')),
			said('snoozed', at('15:46'), at('15:56')),
			{ ...said('done', at('15:44')), deleted: true }
		]);
		expect(list(dentist, both.get('zubar_2027-01-14'))).toEqual([]);
	});
});

describe('a snooze', () => {
	const snoozed = (from: string, until: string, date?: string): Standing => ({
		done: null,
		snooze: said('snoozed', at(from), at(until, date))
	});

	it('takes the place of the final reminder, repeats and all', () => {
		expect(list(dentist, snoozed('15:41', '15:51'))).toEqual([
			'snooze 01-14T15:51',
			'repeat 01-14T16:01',
			'repeat 01-14T16:11',
			'repeat 01-14T16:21'
		]);
	});

	it('of an early reminder comes back once and never costs the final one', () => {
		const persistent = { ...dentist, profile: 'uporno' as const };
		const early: Standing = {
			done: null,
			snooze: said('snoozed', at('09:01', '2027-01-11'), at('09:11', '2027-01-11'))
		};
		expect(list(persistent, early)).toEqual([
			'snooze 01-11T09:11',
			'pre 01-12T09:00',
			'pre 01-13T09:00',
			'pm 01-13T20:00',
			'pre 01-14T08:00',
			'final 01-14T16:10',
			'repeat 01-14T16:20',
			'repeat 01-14T16:30',
			'repeat 01-14T16:40'
		]);
	});

	it('is the latest one tapped, whatever order they arrive in', () => {
		const standing = standings([
			said('snoozed', at('16:00'), at('17:00')),
			said('snoozed', at('15:45'), at('15:55'))
		]).get('zubar_2027-01-14')!;
		expect(standing.snooze?.until).toBe(at('17:00'));
	});

	it('with Quiet comes back once', () => {
		expect(list({ ...dentist, profile: 'tiho' }, snoozed('16:41', '16:51'))).toEqual([
			'snooze 01-14T16:51'
		]);
	});
});

describe('entered too late for its reminder', () => {
	const entered = (time: string, fields: Partial<EventFields>) =>
		clock(finalAt(one(event('kolač', fields, at(time)))));

	it('reminds ten minutes before, or right then when it’s closer', () => {
		expect(entered('16:40', { startTime: '17:00' })).toBe('01-14T16:50');
		expect(entered('16:55', { startTime: '17:00' })).toBe('01-14T17:00');
		// Leaving is what counts.
		expect(entered('16:20', { startTime: '17:00', travelMin: 20 })).toBe('01-14T16:30');
		// In time: the profile's own.
		expect(entered('15:00', { startTime: '17:00' })).toBe('01-14T16:00');
		// Already over: nothing new.
		expect(entered('17:30', { startTime: '17:00' })).toBe('01-14T16:00');
	});

	it('a task for today reminds an hour later, if that’s still today', () => {
		expect(entered('14:00', { kind: 'task' })).toBe('01-14T15:00');
		expect(entered('23:30', { kind: 'task' })).toBe('01-14T08:00');
		expect(entered('07:00', { kind: 'task' })).toBe('01-14T08:00');
	});

	it('owes nothing from before it was entered', () => {
		const persistent = { startTime: '17:00', profile: 'uporno' as const, startDate: '2027-01-15' };
		// Entered at 10:00 the day before: the 9:00 reminders of the last three days are gone.
		expect(list(event('let', persistent, at('10:00')))).toEqual([
			'pm 01-14T20:00',
			'pre 01-15T08:00',
			'final 01-15T16:30',
			'repeat 01-15T16:40',
			'repeat 01-15T16:50',
			'repeat 01-15T17:00'
		]);
		const over = event('sastanak', { startTime: '17:00' }, at('17:30'));
		expect(list(over)).toEqual([]);
		expect(waiting(one(over), nothingSaid, zoned('2027-01-14', '18:00'))).toBeNull();
	});

	it('an all-day event entered during its day doesn’t remind', () => {
		expect(entered('12:00', {})).toBe('01-14T07:00');
	});

	it('counts an occurrence’s own move as its entry', () => {
		const weekly = event('trening', {
			startTime: '20:00',
			repeat: { freq: 'weekly', interval: 1, until: null, count: null, days: [4] }
		});
		const [moved] = instances(
			[weekly],
			[
				{
					id: 'trening_2027-01-14',
					eventId: 'trening',
					occurrence: '2027-01-14',
					movedToDate: null,
					movedToTime: '17:00',
					skipped: false,
					rev: 2,
					updatedAt: at('16:40'),
					updatedBy: null,
					deleted: false
				}
			],
			'2027-01-14',
			'2027-01-14'
		);
		expect(clock(finalAt(moved!))).toBe('01-14T16:50');
	});
});

describe('waiting for Done', () => {
	const ask = (time: string, standing: Standing = nothingSaid, item = dentist, date?: string) => {
		const found = waiting(one(item), standing, zoned(date ?? '2027-01-14', time));
		return found && [clock(found.since), found.next === null ? null : clock(found.next)];
	};

	it('from the final reminder to the end of the day, saying when it reminds again', () => {
		expect(ask('15:39')).toBeNull();
		expect(ask('15:40')).toEqual(['01-14T15:40', '01-14T15:50']);
		expect(ask('16:09')).toEqual(['01-14T15:40', '01-14T16:10']);
		expect(ask('16:10')).toEqual(['01-14T15:40', null]);
		expect(ask('23:59')).toEqual(['01-14T15:40', null]);
		expect(ask('00:00', nothingSaid, dentist, '2027-01-15')).toBeNull();
	});

	it('not while snoozed, and again once the snooze ends, on another day too', () => {
		const tomorrow: Standing = {
			done: null,
			snooze: said('snoozed', at('15:45'), at('15:45', '2027-01-15'))
		};
		expect(ask('15:50', tomorrow)).toBeNull();
		expect(ask('15:45', tomorrow, dentist, '2027-01-15')).toEqual(['01-15T15:45', '01-15T15:55']);
	});

	it('never with Quiet or after Done', () => {
		expect(ask('16:50', nothingSaid, { ...dentist, profile: 'tiho' })).toBeNull();
		expect(ask('16:50', { done: said('done', at('16:00')), snooze: null })).toBeNull();
	});

	it('from the evening before for something just after midnight', () => {
		const flight = event('let', { startTime: '00:30' });
		expect(ask('23:40', nothingSaid, flight, '2027-01-13')).toEqual(['01-13T23:30', '01-13T23:50']);
		expect(ask('00:20', nothingSaid, flight)).toEqual(['01-13T23:30', null]);
	});
});

describe('where an occurrence stands', () => {
	const stage = (time: string, item = dentist, date = '2027-01-14') => {
		const found = stageOf(one(item), zoned(date, time));
		return 'parts' in found
			? `${found.kind} ${found.parts.hours}:${String(found.parts.minutes).padStart(2, '0')}`
			: found.kind === 'day'
				? `day ${found.days}`
				: found.kind;
	};

	it('counts down the last three hours, to leaving when there’s a way to go', () => {
		expect(stage('09:00', dentist, '2027-01-11')).toBe('day 3');
		expect(stage('08:00')).toBe('day 0');
		expect(stage('13:40')).toBe('leave 3:00');
		expect(stage('16:20')).toBe('leave 0:20');
		expect(stage('16:40')).toBe('leaveNow');
		expect(stage('17:00')).toBe('started');
		expect(stage('09:00', dentist, '2027-01-15')).toBe('day -1');
		const plain = { ...dentist, travelMin: null };
		expect(stage('16:20', plain)).toBe('start 0:40');
		// Across midnight it still counts down.
		expect(stage('23:30', event('let', { startTime: '00:30' }), '2027-01-13')).toBe('start 1:00');
	});

	it('is a day for a task and all day', () => {
		expect(stage('08:00', event('račun', { kind: 'task' }), '2027-01-12')).toBe('day 2');
		expect(stage('08:00', event('praznik'))).toBe('day 0');
	});
});

describe('who is reminded', () => {
	const people = [
		{ id: 'mama', hasDevice: true },
		{ id: 'tata', hasDevice: true },
		{ id: 'ema', hasDevice: false }
	];
	const who = (members: string[], lead: string | null = null) =>
		recipients({ members, lead }, people);

	it('its people with a phone and whoever leads; a child without a leader is every adult’s', () => {
		expect(who(['tata'])).toEqual(['tata']);
		expect(who(['mama', 'tata'])).toEqual(['mama', 'tata']);
		expect(who(['ema'], 'tata')).toEqual(['tata']);
		expect(who(['ema'])).toEqual(['mama', 'tata']);
		expect(who(['mama', 'ema'])).toEqual(['mama', 'tata']);
		expect(who(['mama', 'ema'], 'tata')).toEqual(['mama', 'tata']);
		expect(who([])).toEqual(['mama', 'tata']);
	});

	it('forgets who left the family, and never reminds nobody while someone has a phone', () => {
		expect(who(['tata', 'baka'])).toEqual(['tata']);
		expect(who(['baka'])).toEqual(['mama', 'tata']);
		expect(who(['ema'], 'ema')).toEqual(['mama', 'tata']);
		expect(recipients({ members: ['ema'], lead: null }, [people[2]!])).toEqual([]);
	});
});

describe('the daily reviews', () => {
	it('are at 7:30 and 20:00 on the wall clock, the nights the clocks change too', () => {
		const from = toEpochMs('2027-03-27', '12:00');
		const found = reviewsBetween(from, toEpochMs('2027-03-29', '12:00'));
		expect(
			found.map(({ kind, at, day }) => [
				kind,
				Temporal.Instant.fromEpochMilliseconds(at).toString(),
				day.toString()
			])
		).toEqual([
			['evening', '2027-03-27T19:00:00Z', '2027-03-28'],
			['morning', '2027-03-28T05:30:00Z', '2027-03-28'],
			['evening', '2027-03-28T18:00:00Z', '2027-03-29'],
			['morning', '2027-03-29T05:30:00Z', '2027-03-29']
		]);
		expect(nextReview(toEpochMs('2027-01-14', '20:00')).at).toBe(toEpochMs('2027-01-15', '07:30'));
		expect(nextReview(toEpochMs('2027-01-14', '07:29')).kind).toBe('morning');
	});

	it('tell each person what starts that day and is theirs, done things left out', () => {
		const day = Temporal.PlainDate.from('2027-01-14');
		const list = instances(
			[
				event('vrtić', { startTime: '09:00', members: ['ema'], lead: 'tata' }),
				event('zubar', { startTime: '17:00', members: ['ema'] }),
				event('plati', { kind: 'task', members: ['mama'] }),
				event('praznici', { startDate: '2027-01-10', endDate: '2027-01-17' }),
				event('gotov', { startTime: '08:00' })
			],
			[],
			day,
			day
		);
		const people = [
			{ id: 'mama', hasDevice: true },
			{ id: 'tata', hasDevice: true },
			{ id: 'ema', hasDevice: false }
		];
		const done = standings([{ ...said('done', 1), eventId: 'gotov' }]);
		const items = (member: string) =>
			reviewItems(list, day, member, people, done).map(({ eventId }) => eventId);
		expect(items('mama')).toEqual(['zubar', 'plati']);
		expect(items('tata')).toEqual(['vrtić', 'zubar']);
	});
});

describe('any schedule', () => {
	it('is in order, repeats at most three times, and a snooze never brings back what it covered', () => {
		fc.assert(
			fc.property(
				fc.constantFrom('obicno', 'uporno', 'tiho'),
				fc.integer({ min: 0, max: 23 }),
				fc.option(fc.integer({ min: 1, max: 720 }), { nil: null }),
				fc.option(fc.integer({ min: -5 * 1440, max: 2 * 1440 }), { nil: null }),
				// The spring and autumn nights among the days.
				fc.constantFrom('2027-01-14', '2027-03-28', '2027-10-31'),
				(profile, hour, travelMin, snoozeAt, startDate) => {
					const startTime = `${String(hour).padStart(2, '0')}:30`;
					const item = one(event('x', { startDate, startTime, travelMin, profile }));
					const until =
						snoozeAt === null ? null : toEpochMs(startDate, startTime) + snoozeAt * 60_000;
					const found = dues(item, {
						done: null,
						snooze: until === null ? null : said('snoozed', until - 600_000, until)
					});
					expect(found.map((due) => due.at)).toEqual(
						found.map((due) => due.at).toSorted((a, b) => a - b)
					);
					const repeats = found.filter(({ kind }) => kind === 'repeat');
					expect(repeats).toHaveLength(profile === 'tiho' ? 0 : 3);
					// Real minutes, whatever the clocks do.
					const from = Math.max(finalAt(item), until ?? 0);
					expect(repeats.map((due) => (due.at - from) / 60_000)).toEqual(
						profile === 'tiho' ? [] : [10, 20, 30]
					);
					if (until !== null) expect(found.every((due) => due.at >= until)).toBe(true);
					expect(found.length).toBeGreaterThan(0);
				}
			),
			{ numRuns: runs }
		);
	});
});
