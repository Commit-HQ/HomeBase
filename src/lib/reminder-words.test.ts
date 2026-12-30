// The words a push, "Now" and the reminder's card share.

import { describe, expect, it } from 'vitest';
import { instances, type EventFields } from '#lib/calendar';
import { zoned } from '#lib/time';
import { lateness } from './diagnostics.ts';
import { capital, nameOf, namesOf, spokenTime, stageText } from './reminder-words.ts';
import { event, family } from './views/testing.ts';

const day = '2027-01-14';
const stage = (fields: Partial<EventFields>, date: string, time: string) => {
	const made = event('x', { startDate: day, ...fields });
	const at = Temporal.PlainDate.from(day);
	return stageText(instances([made], [], at, at)[0]!, zoned(date, time));
};

describe('how far a reminder is', () => {
	it('counts to leaving when there’s a way to go, and to the start otherwise', () => {
		const dentist = { startTime: '17:00', travelMin: 20 };
		expect(stage(dentist, day, '16:20')).toBe('kreni za 20 min');
		expect(stage(dentist, day, '16:40')).toBe('kreni sad');
		expect(stage(dentist, day, '17:05')).toBe('počelo u 17:00');
		expect(stage({ startTime: '09:00' }, day, '08:20')).toBe('za 40 min');
		expect(stage({ startTime: '09:00' }, day, '09:30')).toBe('počelo u 9:00');
	});

	it('says the day of a deadline, before, on and after it', () => {
		const task = { kind: 'task' as const };
		expect(stage(task, '2027-01-13', '09:00')).toBe('rok sutra');
		expect(stage(task, day, '09:00')).toBe('rok danas');
		expect(stage(task, '2027-01-20', '09:00')).toBe('rok bio 14. 1.');
	});
});

describe('whose it is', () => {
	it('names people in the event’s order, without those no longer in the family', () => {
		expect(namesOf(['tata', 'gone', 'ana'], family)).toBe('Tata i Ana');
		expect(nameOf({ title: 'Zubar', members: ['ema'] }, family)).toBe('Zubar · Ema');
		expect(nameOf({ title: 'Majstor', members: [] }, family)).toBe('Majstor');
		expect([capital('kreni sad'), capital(''), spokenTime('09:05'), spokenTime('17:00')]).toEqual([
			'Kreni sad',
			'',
			'9:05',
			'17:00'
		]);
	});
});

describe('how late reminders came to this device', () => {
	it('looks at the last ten, and a clock running ahead isn’t early', () => {
		expect(lateness([])).toBeNull();
		const arrivals = Array.from({ length: 12 }, (_, i) => ({
			due: 0,
			at: i === 0 ? 999_999 : 1000
		}));
		expect(lateness(arrivals)).toEqual({ inTime: 10, count: 10, worst: 1000 });
		expect(
			lateness([
				{ due: 5000, at: 4000 },
				{ due: 0, at: 60_000 }
			])
		).toEqual({ inTime: 1, count: 2, worst: 60_000 });
	});
});
