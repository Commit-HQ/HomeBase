// "Now", "Next" and the reminder's card as data.

import { describe, expect, it } from 'vitest';
import type { Confirmation } from '#lib/calendar';
import { toEpochMs, zoned } from '#lib/time';
import type { MemberRecord } from '../api.ts';
import { answerable, backText, nextLine, nowView, reminderView, snoozedUntil } from './now.ts';
import { confirmedShare, findInstance } from './status.ts';
import { event as testEvent } from './testing.ts';

const member = (id: string, name: string, color: MemberRecord['color'], hasDevice = true) =>
	({
		id,
		name,
		color,
		glyph: name[0]!,
		sort: 0,
		hasDevice,
		morning: true,
		evening: true,
		rev: 1,
		updatedAt: 0,
		updatedBy: null,
		deleted: false
	}) satisfies MemberRecord;
const members = [
	member('mama', 'Mama', 'orange'),
	member('tata', 'Tata', 'blue'),
	member('ema', 'Ema', 'green', false)
];
const day = '2027-01-14';
const said = (
	eventId: string,
	state: 'done' | 'snoozed',
	at: number,
	until: number | null = null,
	occurrence = day
): Confirmation => ({
	id: `${eventId}-${at}`,
	eventId,
	occurrence,
	state,
	until,
	byMember: 'mama',
	at,
	rev: 1,
	updatedAt: at,
	updatedBy: 'mama',
	deleted: false
});

const dentist = testEvent('zubar', {
	title: 'Zubar',
	startDate: day,
	startTime: '17:00',
	travelMin: 20,
	members: ['ema'],
	lead: 'tata',
	profile: 'uporno'
});

const records = (time: string, events = [dentist], confirmations: Confirmation[] = []) => ({
	events,
	overrides: [],
	confirmations,
	members,
	now: zoned(day, time)
});

describe('"Now"', () => {
	it('has an exact reminder that’s out days before, once', () => {
		const trip = testEvent('put', {
			title: 'Put',
			startDate: '2027-01-20',
			endDate: '2027-01-22',
			members: ['tata'],
			remind: { days: 6, time: '13:45' }
		});
		const names = (time: string) =>
			nowView({ ...records(time, [trip]), me: 'tata' }).rows.map(({ name }) => name);
		expect(names('13:44')).toEqual([]);
		expect(names('13:45')).toEqual(['Put · Tata']);
	});

	const rows = (...args: Parameters<typeof records>) =>
		nowView({ ...records(...args), me: 'tata' }).rows.map(
			({ name, stage }) => `${name} — ${stage}`
		);

	it('shows a reminder that’s out until someone answers, in words that follow the clock', () => {
		expect(rows('16:09')).toEqual([]);
		expect(rows('16:10')).toEqual(['Zubar · Ema — kreni za 30 min']);
		expect(rows('16:28')).toEqual(['Zubar · Ema — kreni za 12 min']);
		expect(rows('16:45')).toEqual(['Zubar · Ema — kreni sad']);
		expect(rows('17:30')).toEqual(['Zubar · Ema — počelo u 17:00']);
		expect(rows('16:28', [dentist], [said('zubar', 'done', toEpochMs(day, '16:20'))])).toEqual([]);
		const put = said('zubar', 'snoozed', toEpochMs(day, '16:20'), toEpochMs(day, '16:30'));
		expect(rows('16:28', [dentist], [put])).toEqual([]);
		expect(rows('16:30', [dentist], [put])).toEqual(['Zubar · Ema — kreni za 10 min']);
	});

	it('shows only what’s mine to answer', () => {
		expect(nowView({ ...records('16:30'), me: 'mama' }).rows).toEqual([]);
		expect(nowView({ ...records('16:30'), me: 'ema' }).rows).toEqual([]);
	});

	it('puts what’s ahead first, then what has begun, then deadlines, three at most', () => {
		const at = (title: string, startTime: string | null) =>
			testEvent(title, {
				title,
				startDate: day,
				startTime,
				kind: startTime ? 'event' : 'task',
				members: ['tata']
			});
		const events = [
			at('Rok', null),
			at('Jutro', '09:00'),
			at('Uskoro', '13:30'),
			at('Prije', '11:00')
		];
		const view = nowView({ ...records('12:40', events), me: 'tata' });
		expect(view.rows.map(({ instance }) => instance.eventId)).toEqual(['Uskoro', 'Prije', 'Jutro']);
		expect(view.more).toBe(1);
	});

	it('puts someone who has to leave before someone who only has to start', () => {
		const call = testEvent('poziv', { startDate: day, startTime: '16:50', members: ['tata'] });
		const view = nowView({ ...records('16:30', [call, dentist]), me: 'tata' });
		expect(view.rows.map(({ instance }) => instance.eventId)).toEqual(['zubar', 'poziv']);
	});

	it('brings back a deadline put off to today, from whichever day it was', () => {
		const tax = testEvent('porez', { title: 'Porez', kind: 'task', startDate: '2027-01-05' });
		const put = said(
			'porez',
			'snoozed',
			toEpochMs('2027-01-13', '08:05'),
			toEpochMs(day, '08:05'),
			'2027-01-05'
		);
		expect(rows('08:00', [tax], [put])).toEqual([]);
		expect(rows('09:00', [tax], [put])).toEqual(['Porez — rok bio 5. 1.']);
	});
});

describe('"Next"', () => {
	it('names the next thing with a time, and when to leave for it', () => {
		expect(nextLine(records('14:25'))?.text).toBe(
			'Sljedeće: Zubar · Ema u 17:00 · kreni za 2 h 15 min'
		);
		const bank = testEvent('banka', {
			title: 'Banka',
			startDate: '2027-01-15',
			startTime: '09:00'
		});
		expect(nextLine(records('18:00', [dentist, bank]))?.text).toBe(
			'Sljedeće: Banka u 9:00 · za 15 h'
		);
		expect(nextLine(records('08:00', [bank]))).toBeNull();
		expect(
			nextLine(records('14:25', [dentist], [said('zubar', 'done', toEpochMs(day, '14:00'))]))
		).toBeNull();
	});
});

describe('a reminder’s card', () => {
	const card = (time: string, confirmations: Confirmation[] = [], event = dentist) =>
		reminderView(findInstance([event], [], event.id, day)!, {
			confirmations,
			members,
			me: 'tata',
			now: zoned(day, time)
		});

	it('says what it is, whose, and how far', () => {
		const view = card('16:20');
		expect(view).toMatchObject({
			since: '16:10',
			stage: 'Kreni za 20 min',
			what: 'Zubar u 17:00',
			meta: 'Ema · vodi Tata · put traje 20 min',
			mark: 'green',
			leaving: true,
			again: 'u 16:30',
			snoozed: null,
			done: null,
			watchers: 'Mama'
		});
		expect(view.people.map(({ member, you, reminded }) => [member.name, you, reminded])).toEqual([
			['Tata', true, true],
			['Mama', false, false]
		]);
	});

	it('promises nothing more after the last repeat, or with Quiet', () => {
		expect(card('16:50').again).toBeNull();
		expect(card('17:00', [], { ...dentist, profile: 'tiho' }).again).toBeNull();
	});

	it('says until when it’s put off, and who has done it', () => {
		const until = toEpochMs(day, '17:20');
		const put = card('16:25', [said('zubar', 'snoozed', toEpochMs(day, '16:20'), until)]);
		expect(put).toMatchObject({ snoozed: 'u 17:20', again: null });
		const done = card('16:25', [said('zubar', 'done', toEpochMs(day, '16:22'))]);
		expect(done.done?.byMember).toBe('mama');
		expect(done.again).toBeNull();
	});

	it('has something to answer once the last reminder is out; a task always', () => {
		const event = findInstance([dentist], [], 'zubar', day)!;
		expect(answerable(event, [], zoned('2027-01-11', '09:00'))).toBe(false);
		expect(answerable(event, [], zoned(day, '16:10'))).toBe(true);
		const task = testEvent('t', { kind: 'task', startDate: day });
		expect(answerable(findInstance([task], [], 't', day)!, [], zoned('2027-01-11', '09:00'))).toBe(
			true
		);
	});

	it('says when it comes back in the fewest words', () => {
		const now = zoned(day, '16:20');
		expect(backText(toEpochMs(day, '17:20'), now)).toBe('u 17:20');
		expect(backText(toEpochMs('2027-01-15', '09:05'), now)).toBe('sutra u 9:05');
		expect(backText(toEpochMs('2027-01-20', '09:05'), now)).toBe('20. 1. u 9:05');
		const event = findInstance([dentist], [], 'zubar', day)!;
		const until = toEpochMs(day, '16:30');
		const put = [said('zubar', 'snoozed', toEpochMs(day, '16:20'), until)];
		expect(snoozedUntil(event, put, now)).toBe(until);
		expect(snoozedUntil(event, put, zoned(day, '16:30'))).toBeNull();
	});
});

describe('how many reminders were confirmed', () => {
	const today = Temporal.PlainDate.from('2027-01-15');
	const daily = testEvent('lijek', {
		title: 'Lijek',
		startDate: '2026-12-01',
		startTime: '08:00',
		repeat: { freq: 'daily', interval: 1, until: null, count: null }
	});
	const share = (events: Parameters<typeof confirmedShare>[0]['events'], done: Confirmation[]) =>
		confirmedShare({ events, overrides: [], confirmations: done }, today);

	it('counts the four weeks before today, each occurrence once', () => {
		const at = toEpochMs(day, '08:05');
		const twice = [said('lijek', 'done', at), said('lijek', 'done', at + 60_000)];
		expect(share([daily], twice)).toEqual({ all: 28, done: 1 });
		// Today's and one from before don't count.
		expect(
			share(
				[daily],
				[
					said('lijek', 'done', at, null, '2027-01-15'),
					said('lijek', 'done', at, null, '2026-12-05')
				]
			)
		).toEqual({ all: 28, done: 0 });
	});

	it('takes back an undone Done, and a snooze is no answer', () => {
		const at = toEpochMs(day, '16:00');
		expect(share([dentist], [{ ...said('zubar', 'done', at), deleted: true }])).toEqual({
			all: 1,
			done: 0
		});
		expect(share([dentist], [said('zubar', 'snoozed', at, at + 600_000)])).toEqual({
			all: 1,
			done: 0
		});
	});

	it('leaves out what never asked: Quiet, and what was entered or changed after its time', () => {
		expect(share([{ ...dentist, profile: 'tiho' }], [])).toEqual({ all: 0, done: 0 });
		const later = { ...dentist, updatedAt: toEpochMs(day, '20:00') };
		expect(share([later], [])).toEqual({ all: 0, done: 0 });
	});
});
