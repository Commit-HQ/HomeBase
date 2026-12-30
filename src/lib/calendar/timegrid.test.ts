// The time grid (docs/calendar.md): a day, what's outside the hours, cut blocks, the now line, leaving
// marks, the clock-change days, and P11.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { zoned } from '#lib/time';
import { instances } from './instances.ts';
import type { CalendarEvent, EventFields } from './records.ts';
import { runs } from './testing.ts';
import { dayColumn, leaveMarks, nowLine, topRow } from './timegrid.ts';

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

const on = (date: string, events: CalendarEvent[]) => instances(events, [], date, date);
const layout = (column: ReturnType<typeof dayColumn>) =>
	column.blocks.map(
		(b) =>
			`${b.eventId} ${b.top}+${b.length} ${b.col}/${b.cols}${b.cutStart ? ' cutStart' : ''}${b.cutEnd ? ' cutEnd' : ''}`
	);

describe('Thursday 17 December 2026', () => {
	const events = [
		event('vrtic', { startTime: '07:30', endTime: '08:00' }),
		event('zubar', { startTime: '17:00', endTime: null, travelMin: 20 }),
		event('kupovina', { startTime: '17:30', endTime: '18:15' }),
		event('rok', { kind: 'task' }),
		event('izlet', { startTime: null })
	];
	const list = on('2026-12-17', events);

	it('Dentist 17:00 and Shopping 17:30–18:15 side by side; Vrtić 07:30 alone', () => {
		expect(layout(dayColumn(list, day('2026-12-17')))).toEqual([
			'vrtic 450+30 0/1',
			'zubar 1020+60 0/2',
			'kupovina 1050+45 1/2'
		]);
	});

	it('the now line at 14:45, and none on another day or outside the hours', () => {
		expect(nowLine(zoned('2026-12-17', '14:45'), day('2026-12-17'))).toEqual({
			minutes: 885,
			label: '14:45'
		});
		expect(nowLine(zoned('2026-12-17', '14:45'), day('2026-12-18'))).toBeNull();
		expect(nowLine(zoned('2026-12-17', '06:59'), day('2026-12-17'))).toBeNull();
		expect(nowLine(zoned('2026-12-17', '21:00'), day('2026-12-17'))).toBeNull();
	});

	it('"leave 16:40" for Dentist with 20 minutes to go', () => {
		const { marks, early, late } = leaveMarks(list, day('2026-12-17'));
		expect(marks.map((m) => `${m.instance.eventId} ${m.time} ${m.top}`)).toEqual([
			'zubar 16:40 1000'
		]);
		expect(early).toEqual([]);
		expect(late).toEqual([]);
	});

	it('the task, then the all-day event, above the hours', () => {
		expect(topRow(list, day('2026-12-17')).map((i) => i.eventId)).toEqual(['rok', 'izlet']);
	});
});

describe('outside the hours', () => {
	it('counts what’s before 07:00 and after 21:00 with the first one’s time', () => {
		const list = on('2026-12-17', [
			event('a', { startTime: '06:30', endTime: '06:45' }),
			event('b', { startTime: '05:00', endTime: '06:00' }),
			event('c', { startTime: '21:30', endTime: '22:00' }),
			event('d', { startTime: '21:00', endTime: '21:15' })
		]);
		const column = dayColumn(list, day('2026-12-17'));
		expect(column.blocks).toEqual([]);
		expect(column.before).toEqual({ count: 2, first: '05:00' });
		expect(column.after).toEqual({ count: 2, first: '21:00' });
	});

	it('cuts a block that starts before 07:00 or ends after 21:00, or comes from the day before', () => {
		const list = instances(
			[
				event('rano', { startTime: '06:00', endTime: '08:00' }),
				event('kasno', { startTime: '20:00', endTime: '22:00' }),
				event('noc', {
					startDate: '2026-12-16',
					endDate: '2026-12-17',
					startTime: '22:00',
					endTime: '09:00'
				})
			],
			[],
			'2026-12-17',
			'2026-12-17'
		);
		expect(layout(dayColumn(list, day('2026-12-17')))).toEqual([
			'noc 420+120 0/2 cutStart',
			'rano 420+60 1/2 cutStart',
			'kasno 1200+60 0/1 cutEnd'
		]);
		// And the night before, the same event to midnight, after the hours.
		expect(dayColumn(list, day('2026-12-16')).after).toEqual({ count: 1, first: '22:00' });
	});

	it('puts leaving before the hours or the day before where it belongs', () => {
		const list = instances(
			[
				event('let', {
					startDate: '2026-12-18',
					startTime: '00:15',
					endTime: '01:00',
					travelMin: 30
				}),
				event('rano', {
					startDate: '2026-12-18',
					startTime: '07:10',
					endTime: '08:00',
					travelMin: 20
				})
			],
			[],
			'2026-12-17',
			'2026-12-18'
		);
		expect(leaveMarks(list, day('2026-12-17')).late.map((m) => m.time)).toEqual(['23:45']);
		expect(leaveMarks(list, day('2026-12-18')).early.map((m) => m.time)).toEqual(['06:50']);
		expect(leaveMarks(list, day('2026-12-18')).marks).toEqual([]);
	});
});

describe('crowded hours', () => {
	it('puts what doesn’t fit in maxCols into "+n"', () => {
		const list = on(
			'2026-12-17',
			['a', 'b', 'c', 'd'].map((id) => event(id, { startTime: '10:00', endTime: '11:00' }))
		);
		const column = dayColumn(list, day('2026-12-17'), { maxCols: 2 });
		expect(layout(column)).toEqual(['a 600+60 0/2', 'b 600+60 1/2']);
		expect(column.more).toEqual([{ top: 600, count: 2 }]);
	});

	it('doesn’t draw a five-minute occurrence over the next one', () => {
		const list = on('2026-12-17', [
			event('kratko', { startTime: '10:00', endTime: '10:05' }),
			event('iduce', { startTime: '10:10', endTime: '11:00' })
		]);
		expect(layout(dayColumn(list, day('2026-12-17')))).toEqual([
			'kratko 600+5 0/2',
			'iduce 610+50 1/2'
		]);
	});

	it('back to back is one column', () => {
		const list = on('2026-12-17', [
			event('a', { startTime: '10:00', endTime: '11:00' }),
			event('b', { startTime: '11:00', endTime: '12:00' })
		]);
		expect(layout(dayColumn(list, day('2026-12-17')))).toEqual(['a 600+60 0/1', 'b 660+60 0/1']);
	});
});

describe('the clock-change days', () => {
	const daily = (startTime: string, endTime: string, id = startTime) =>
		event(id, {
			startDate: '2027-03-01',
			startTime,
			endTime,
			repeat: { freq: 'daily', interval: 1, until: null, count: null }
		});
	const week = [
		daily('07:30', '08:00'),
		daily('09:00', '10:30'),
		daily('09:30', '10:00'),
		daily('17:00', '18:15'),
		daily('20:30', '21:30')
	];
	const shape = (date: string) =>
		layout(dayColumn(instances(week, [], date, date), day(date))).map((line) =>
			line.replace(/ \d{4}-\d\d-\d\d/, '')
		);

	it('28 March and 31 October 2027 lay out 07–21 like 27 March', () => {
		const ordinary = shape('2027-03-27');
		expect(ordinary).toHaveLength(5);
		expect(shape('2027-03-28')).toEqual(ordinary);
		expect(shape('2027-10-31')).toEqual(ordinary);
	});

	it('only what’s before 07:00 differs: 02:30 on the spring night is "↑ 03:30"', () => {
		const night = event('noc', {
			startDate: '2027-03-21',
			startTime: '02:30',
			endTime: '02:45',
			repeat: { freq: 'weekly', interval: 1, until: null, count: null, days: [7] }
		});
		expect(
			dayColumn(instances([night], [], '2027-03-28', '2027-03-28'), day('2027-03-28')).before
		).toEqual({ count: 1, first: '03:30' });
		expect(
			dayColumn(instances([night], [], '2027-10-31', '2027-10-31'), day('2027-10-31')).before
		).toEqual({ count: 1, first: '02:30' });
	});

	it('the now line on the spring day reads the wall clock', () => {
		expect(nowLine(zoned('2027-03-28', '08:00'), day('2027-03-28'))).toEqual({
			minutes: 480,
			label: '08:00'
		});
	});
});

describe('columns', () => {
	it('two blocks in one column never overlap; overlapping blocks have the same cols', () => {
		const block = fc.record({
			start: fc.integer({ min: 0, max: 24 * 12 - 1 }).map((n) => n * 5),
			length: fc.integer({ min: 1, max: 48 }).map((n) => n * 5)
		});
		fc.assert(
			fc.property(
				fc.array(block, { maxLength: 14 }),
				fc.integer({ min: 1, max: 4 }),
				(raw, maxCols) => {
					const date = day('2027-03-10');
					const events = raw.map(({ start, length }, i) => {
						const from = date.toPlainDateTime().add({ minutes: start });
						const to = from.add({ minutes: length });
						return event(`e${String(i).padStart(2, '0')}`, {
							startDate: from.toPlainDate().toString(),
							endDate: to.toPlainDate().toString(),
							startTime: from.toPlainTime().toString().slice(0, 5),
							endTime: to.toPlainTime().toString().slice(0, 5)
						});
					});
					const column = dayColumn(instances(events, [], date, date), date, { maxCols });
					const visual = (b: (typeof column.blocks)[number]) =>
						[b.top, b.top + Math.max(b.length, 20)] as const;
					const hidden = column.more.reduce((sum, m) => sum + m.count, 0);
					const shown = events.filter(({ startTime, endTime, endDate }) => {
						const s = Number(startTime!.slice(0, 2)) * 60 + Number(startTime!.slice(3));
						const e =
							endDate > '2027-03-10'
								? 1440
								: Number(endTime!.slice(0, 2)) * 60 + Number(endTime!.slice(3));
						return e > 420 && s < 1260;
					}).length;
					expect(column.blocks.length + hidden).toBe(shown);
					for (const a of column.blocks) {
						expect(a.top).toBeGreaterThanOrEqual(420);
						expect(a.top + a.length).toBeLessThanOrEqual(1260);
						expect(a.col).toBeLessThan(a.cols);
						expect(a.cols).toBeLessThanOrEqual(maxCols);
						for (const b of column.blocks) {
							if (a === b) continue;
							const [a0, a1] = visual(a);
							const [b0, b1] = visual(b);
							const overlap = a0 < b1 && b0 < a1;
							if (overlap) {
								expect(a.col).not.toBe(b.col);
								expect(a.cols).toBe(b.cols);
							}
						}
					}
				}
			),
			{ numRuns: runs }
		);
	});
});
