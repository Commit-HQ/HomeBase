// Bars across days (docs/calendar.md): "Kindergarten closed", which occurrences are bars, and `hidden`.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { barSpans, isBar, weekBars, type Span } from './bars.ts';
import { instances } from './instances.ts';
import type { CalendarEvent, EventFields } from './records.ts';
import { runs } from './testing.ts';

const day = (text: string) => Temporal.PlainDate.from(text);
const synced = { rev: 1, updatedAt: 0, updatedBy: null, deleted: false };

function event(id: string, fields: Partial<EventFields>): CalendarEvent {
	const startDate = fields.startDate ?? '2026-12-24';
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

const one = (e: CalendarEvent) => instances([e], [], e.startDate, e.endDate)[0]!;

describe('isBar', () => {
	it('is an all-day event of two days or more, or a timed one of 24 hours or more', () => {
		expect(isBar(one(event('a', { endDate: '2026-12-25' })))).toBe(true);
		expect(isBar(one(event('b', {})))).toBe(false);
		expect(isBar(one(event('c', { kind: 'task' })))).toBe(false);
		expect(
			isBar(one(event('d', { startTime: '22:00', endTime: '02:00', endDate: '2026-12-25' })))
		).toBe(false);
		expect(
			isBar(one(event('e', { startTime: '10:00', endTime: '10:00', endDate: '2026-12-25' })))
		).toBe(true);
		expect(
			isBar(one(event('f', { startTime: '10:00', endTime: '09:59', endDate: '2026-12-25' })))
		).toBe(false);
	});

	it('covers a timed bar’s days up to the one it ends in, and not a day it ends on at 00:00', () => {
		const spans = barSpans([
			one(event('g', { startTime: '10:00', endTime: '00:00', endDate: '2026-12-27' })),
			one(event('h', { startTime: '10:00', endTime: '00:01', endDate: '2026-12-27' }))
		]);
		expect(spans.map((s) => `${s.start}..${s.end}`)).toEqual([
			'2026-12-24..2026-12-26',
			'2026-12-24..2026-12-27'
		]);
	});
});

describe('weekBars', () => {
	const closed = barSpans([one(event('vrtic', { endDate: '2027-01-02' }))]);

	it('E2: "Kindergarten closed" 24. 12. – 2. 1. is Thursday–Sunday, then Monday–Saturday from before', () => {
		expect(weekBars(closed, day('2026-12-21'), 3)).toEqual({
			segments: [
				{ id: 'vrtic_2026-12-24', col: 3, span: 4, lane: 0, fromBefore: false, toAfter: true }
			],
			hidden: [0, 0, 0, 0, 0, 0, 0]
		});
		expect(weekBars(closed, day('2026-12-28'), 3)).toEqual({
			segments: [
				{ id: 'vrtic_2026-12-24', col: 0, span: 6, lane: 0, fromBefore: true, toAfter: false }
			],
			hidden: [0, 0, 0, 0, 0, 0, 0]
		});
		expect(weekBars(closed, day('2027-01-04'), 3).segments).toEqual([]);
	});

	it('keeps a bar from last week on top, and counts what doesn’t fit', () => {
		const spans: Span[] = [
			{ id: 'b', start: day('2026-12-29'), end: day('2026-12-30') },
			{ id: 'a', start: day('2026-12-24'), end: day('2026-12-29') },
			{ id: 'c', start: day('2026-12-31'), end: day('2027-01-01') }
		];
		const { segments, hidden } = weekBars(spans, day('2026-12-28'), 1);
		expect(segments.map((s) => `${s.id}:${s.lane}`)).toEqual(['a:0', 'c:0']);
		expect(hidden).toEqual([0, 1, 1, 0, 0, 0, 0]);
		expect(weekBars(spans, day('2026-12-28'), 2).segments.map((s) => `${s.id}:${s.lane}`)).toEqual([
			'a:0',
			'b:1',
			'c:0'
		]);
	});

	it('a bar’s segments cover exactly its days in the grid; two in one lane never overlap', () => {
		const span = fc
			.tuple(
				fc.integer({ min: 0, max: 60 }),
				fc.integer({ min: 0, max: 20 }),
				fc.integer({ min: 0, max: 1e6 })
			)
			.map(([offset, length, n]) => ({ offset, length, n }));
		fc.assert(
			fc.property(
				fc.array(span, { maxLength: 12 }),
				fc.integer({ min: 1, max: 4 }),
				(raw, maxLanes) => {
					const origin = day('2027-03-01');
					const spans: Span[] = raw.map(({ offset, length, n }, i) => ({
						id: `s${i}-${n}`,
						start: origin.add({ days: offset }),
						end: origin.add({ days: offset + length })
					}));
					const covered = new Map<string, string[]>();
					for (let week = 0; week < 13; week++) {
						const weekStart = origin.add({ days: 7 * week });
						const { segments, hidden } = weekBars(spans, weekStart, maxLanes);
						const lanes = new Map<number, Set<number>>();
						const perDay = Array.from({ length: 7 }, () => 0);
						for (const s of segments) {
							expect(s.lane).toBeLessThan(maxLanes);
							expect(s.col + s.span).toBeLessThanOrEqual(7);
							const used = lanes.get(s.lane) ?? new Set<number>();
							for (let c = s.col; c < s.col + s.span; c++) {
								expect(used.has(c)).toBe(false);
								used.add(c);
								perDay[c]!++;
								const date = weekStart.add({ days: c }).toString();
								covered.set(s.id, [...(covered.get(s.id) ?? []), date]);
							}
							lanes.set(s.lane, used);
						}
						// Shown and hidden together are every bar on each day.
						for (let c = 0; c < 7; c++) {
							const date = weekStart.add({ days: c });
							const onDay = spans.filter(
								(sp) =>
									Temporal.PlainDate.compare(sp.start, date) <= 0 &&
									Temporal.PlainDate.compare(sp.end, date) >= 0
							).length;
							expect(perDay[c]! + hidden[c]!).toBe(onDay);
						}
					}
					// With room for all, every bar is drawn on exactly its days.
					if (maxLanes >= spans.length)
						for (const sp of spans) {
							const days = Array.from({ length: sp.start.until(sp.end).days + 1 }, (_, i) =>
								sp.start.add({ days: i }).toString()
							);
							expect(covered.get(sp.id)).toEqual(days);
						}
				}
			),
			{ numRuns: runs }
		);
	});
});
