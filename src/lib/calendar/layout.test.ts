// What the screens decide from data (docs/calendar.md): the layout for a width, a week's days, the member
// filter and "Next".

import { describe, expect, it } from 'vitest';
import { zoned } from '#lib/time';
import { instances } from './instances.ts';
import { filterByMembers, layoutFor, nextUp, weekDays } from './layout.ts';
import type { CalendarEvent, EventFields } from './records.ts';

const synced = { rev: 1, updatedAt: 0, updatedBy: null, deleted: false };

function event(id: string, fields: Partial<EventFields>): CalendarEvent {
	const startDate = fields.startDate ?? '2026-12-17';
	return {
		...synced,
		id,
		kind: 'event',
		title: id,
		notes: '',
		startDate,
		endDate: startDate,
		startTime: null,
		endTime: null,
		firstStep: null,
		travelMin: null,
		profile: 'obicno',
		repeat: null,
		lead: null,
		members: [],
		...fields
	};
}

describe('layoutFor', () => {
	it('a phone under 768, a wider phone to 1023, wide from 1024', () => {
		expect([390, 767, 768, 1023, 1024, 1440].map(layoutFor)).toEqual([
			'phone',
			'phone',
			'phone-wide',
			'phone-wide',
			'wide',
			'wide'
		]);
	});
});

describe('weekDays', () => {
	it('Monday to Sunday, across a month and a year', () => {
		expect(weekDays(Temporal.PlainDate.from('2027-01-01')).map(String)).toEqual([
			'2026-12-28',
			'2026-12-29',
			'2026-12-30',
			'2026-12-31',
			'2027-01-01',
			'2027-01-02',
			'2027-01-03'
		]);
		expect(weekDays(Temporal.PlainDate.from('2027-03-28'))[0]!.toString()).toBe('2027-03-22');
	});
});

describe('filterByMembers', () => {
	const list = instances(
		[
			event('ema', { members: ['ema'] }),
			event('vodi', { members: ['ema'], lead: 'tata' }),
			event('svi', {}),
			event('mama', { members: ['mama'] })
		],
		[],
		'2026-12-17',
		'2026-12-17'
	);
	const ids = (selected: string[]) =>
		filterByMembers(list, new Set(selected))
			.map((i) => i.eventId)
			.sort();

	it('no choice is everyone; members and "vodi" count; an event without members always shows', () => {
		expect(ids([])).toEqual(['ema', 'mama', 'svi', 'vodi']);
		expect(ids(['tata'])).toEqual(['svi', 'vodi']);
		expect(ids(['ema'])).toEqual(['ema', 'svi', 'vodi']);
		expect(ids(['mama', 'tata'])).toEqual(['mama', 'svi', 'vodi']);
	});
});

describe('nextUp', () => {
	const now = zoned('2026-12-17', '14:45');
	const list = instances(
		[
			event('zubar', { startTime: '17:00', endTime: '18:00', travelMin: 20 }),
			event('kupovina', { startTime: '17:30', endTime: '18:15' }),
			event('ranije', { startTime: '14:00', endTime: '15:00' }),
			event('izlet', {}),
			event('sutra', { startDate: '2026-12-18', startTime: '14:30', endTime: '15:00' })
		],
		[],
		'2026-12-17',
		'2026-12-18'
	);

	it('D4: Dentist at 17:00, leave at 16:40, in 1 h 55 min', () => {
		const next = nextUp(list, now)!;
		expect(next.instance.eventId).toBe('zubar');
		expect(next.leave?.toPlainTime().toString()).toBe('16:40:00');
		expect(next.until).toEqual({ now: false, past: false, hours: 1, minutes: 55 });
	});

	it('still Dentist after leaving time has passed, with the time to leave in the past', () => {
		const next = nextUp(list, zoned('2026-12-17', '16:50'))!;
		expect(next.instance.eventId).toBe('zubar');
		expect(next.until).toEqual({ now: false, past: true, hours: 0, minutes: 10 });
	});

	it('across midnight within 24 hours, and nothing beyond them or in an empty list', () => {
		expect(nextUp(list, zoned('2026-12-17', '18:00'))?.instance.eventId).toBe('sutra');
		expect(nextUp(list, zoned('2026-12-17', '14:31'))?.instance.eventId).toBe('zubar');
		const late = instances(
			[event('kasno', { startDate: '2026-12-18', startTime: '15:00', endTime: '16:00' })],
			[],
			'2026-12-18',
			'2026-12-18'
		);
		expect(nextUp(late, zoned('2026-12-17', '14:45'))).toBeNull();
		expect(nextUp([], now)).toBeNull();
	});

	it('counts real time across the spring change: 01:30 to 03:30 is an hour', () => {
		const spring = instances(
			[event('rano', { startDate: '2027-03-28', startTime: '03:30', endTime: '04:00' })],
			[],
			'2027-03-28',
			'2027-03-28'
		);
		expect(nextUp(spring, zoned('2027-03-28', '01:30'))?.until).toEqual({
			now: false,
			past: false,
			hours: 1,
			minutes: 0
		});
	});
});
