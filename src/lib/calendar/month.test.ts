// The month grid (docs/calendar.md): examples, `openRow` and a day's dots.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { instances } from './instances.ts';
import { dayItems, dayMarks, monthMatrix, weekRow } from './month.ts';
import type { CalendarEvent, EventFields } from './records.ts';
import { runs } from './testing.ts';

const day = (text: string) => Temporal.PlainDate.from(text);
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

describe('monthMatrix', () => {
	it('February 2027 is exactly four weeks', () => {
		const { weeks } = monthMatrix(2027, 2, day('2027-02-10'));
		expect(weeks).toHaveLength(4);
		expect(weeks[0]!.start.toString()).toBe('2027-02-01');
		expect(weeks.flatMap((w) => w.days).every((d) => d.inMonth)).toBe(true);
	});

	it('December 2026 is five weeks from 30 November', () => {
		const { weeks } = monthMatrix(2026, 12, day('2026-12-17'));
		expect(weeks).toHaveLength(5);
		expect(weeks[0]!.start.toString()).toBe('2026-11-30');
		expect(weeks[4]!.days[6]!.date.toString()).toBe('2027-01-03');
		expect(weeks[0]!.days[0]!.inMonth).toBe(false);
		expect(weeks[0]!.days[1]!.inMonth).toBe(true);
	});

	it('takes six weeks when it must: August 2026 starts on a Saturday', () => {
		expect(monthMatrix(2026, 8, day('2026-08-01')).weeks).toHaveLength(6);
	});

	it('opens the week with today, even on a neighbouring month’s day, and none without it', () => {
		expect(monthMatrix(2026, 12, day('2026-12-17')).openRow).toBe(2);
		expect(monthMatrix(2026, 12, day('2026-11-30')).openRow).toBe(0);
		expect(monthMatrix(2026, 12, day('2027-01-02')).openRow).toBe(4);
		expect(monthMatrix(2026, 12, day('2027-03-01')).openRow).toBeNull();
		const matrix = monthMatrix(2026, 12, day('2026-12-17'));
		expect(matrix.weeks[2]!.days.find((d) => d.isToday)?.date.toString()).toBe('2026-12-17');
		expect(weekRow(matrix, day('2026-12-24'))).toBe(3);
		expect(weekRow(matrix, day('2027-01-04'))).toBe(-1);
	});

	it('marks holidays on the days, both when two share one', () => {
		const dec = monthMatrix(2026, 12, day('2026-12-17'));
		expect(dec.weeks[3]!.days[4]!.holidays).toEqual(['christmas']);
		expect(dec.weeks[3]!.days[5]!.holidays).toEqual(['stStephen']);
		expect(dec.weeks[4]!.days[4]!.holidays).toEqual(['newYear']);
		const may2024 = monthMatrix(2024, 5, day('2024-05-01'));
		expect(
			may2024.weeks.flatMap((w) => w.days).find((d) => d.date.day === 30 && d.inMonth)?.holidays
		).toEqual(['statehood', 'corpusChristi']);
	});

	it('every day of the month exactly once, weeks from Monday, 4–6 of them, days in a row', () => {
		fc.assert(
			fc.property(
				fc.integer({ min: 1900, max: 2200 }),
				fc.integer({ min: 1, max: 12 }),
				(year, month) => {
					const { weeks } = monthMatrix(year, month, day('2026-12-17'));
					expect(weeks.length).toBeGreaterThanOrEqual(4);
					expect(weeks.length).toBeLessThanOrEqual(6);
					const days = weeks.flatMap((w) => w.days.map((d) => d));
					for (const w of weeks) {
						expect(w.start.dayOfWeek).toBe(1);
						expect(w.days[0]!.date.equals(w.start)).toBe(true);
					}
					for (let i = 1; i < days.length; i++)
						expect(days[i - 1]!.date.add({ days: 1 }).equals(days[i]!.date)).toBe(true);
					const inMonth = days.filter((d) => d.inMonth);
					expect(inMonth.map((d) => d.date.day)).toEqual(
						Array.from(
							{ length: Temporal.PlainYearMonth.from({ year, month }).daysInMonth },
							(_, i) => i + 1
						)
					);
					expect(inMonth.every((d) => d.date.month === month && d.date.year === year)).toBe(true);
					// No week of only other months' days.
					expect(weeks.every((w) => w.days.some((d) => d.inMonth))).toBe(true);
				}
			),
			{ numRuns: runs }
		);
	});
});

describe('a day in the month', () => {
	const family = [
		{ id: 'tata', color: 'blue' as const },
		{ id: 'ema', color: 'green' as const },
		{ id: 'mama', color: 'rose' as const }
	];
	const list = instances(
		[
			event('zubar', {
				startDate: '2026-12-25',
				startTime: '17:00',
				endTime: '18:00',
				members: ['ema']
			}),
			event('rok', { kind: 'task', startDate: '2026-12-25', members: ['tata'] }),
			event('rucak', { startDate: '2026-12-25', members: ['mama', 'ema'] }),
			event('setnja', { startDate: '2026-12-25', startTime: '10:00', endTime: '11:00' }),
			event('ples', {
				startDate: '2026-12-25',
				startTime: '19:00',
				endTime: '20:00',
				members: ['nobody', 'ema']
			}),
			event('zatvoreno', { startDate: '2026-12-24', endDate: '2027-01-02', members: ['tata'] })
		],
		[],
		'2026-12-21',
		'2026-12-27'
	);

	it('lists tasks, then all day, then by start, without bars', () => {
		expect(dayItems(list, day('2026-12-25')).map((i) => i.eventId)).toEqual([
			'rok',
			'rucak',
			'setnja',
			'zubar',
			'ples'
		]);
		expect(dayItems(list, day('2026-12-24'))).toEqual([]);
	});

	it('gives each colour once, in that order, at most three, on a holiday too', () => {
		expect(dayMarks(list, day('2026-12-25'), family)).toEqual({
			marks: ['blue', 'rose', 'neutral'],
			more: true
		});
		expect(dayMarks(list, day('2026-12-25'), family, 4)).toEqual({
			marks: ['blue', 'rose', 'neutral', 'green'],
			more: false
		});
		expect(dayMarks(list, day('2026-12-26'), family)).toEqual({ marks: [], more: false });
	});
});
