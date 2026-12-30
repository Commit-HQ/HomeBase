// Occurrences in a window with their overrides (docs/calendar.md) and the edits: examples, and
// property P6 (a cancelled occurrence disappears exactly once, a moved one appears exactly once, at its new
// date, wherever the window is).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	endBefore,
	fieldsOf,
	moveToTomorrow,
	orphanedOverrides,
	skipOccurrence,
	splitSeries
} from './edits.ts';
import { instanceKey, instances, type Instance } from './instances.ts';
import type { CalendarEvent, EventFields, Override } from './records.ts';
import { occurrences, readRepeat, type Repeat } from './recurrence.ts';
import { runs, withRule } from './testing.ts';

const synced = { rev: 1, updatedAt: 0, updatedBy: null, deleted: false };

function event(
	fields: Partial<EventFields> & { id?: string; deleted?: boolean } = {}
): CalendarEvent {
	const startDate = fields.startDate ?? '2027-01-04';
	return {
		...synced,
		id: 'e1',
		kind: 'event',
		title: 'Plivanje',
		notes: '',
		startDate,
		endDate: startDate,
		startTime: '17:00',
		endTime: '18:00',
		firstStep: null,
		travelMin: null,
		profile: 'obicno',
		repeat: null,
		lead: null,
		members: [],
		...fields
	};
}

const rule = (shape: Record<string, unknown>) => readRepeat(shape) as Repeat;

function override(
	eventId: string,
	occurrence: string,
	change: Partial<Pick<Override, 'movedToDate' | 'movedToTime' | 'skipped' | 'deleted'>>
): Override {
	return {
		...synced,
		id: `${eventId}_${occurrence}`,
		eventId,
		occurrence,
		movedToDate: null,
		movedToTime: null,
		skipped: false,
		...change
	};
}

const show = (list: Instance[]) =>
	list.map((i) => `${i.occurrence}${i.moved ? '→' : '@'}${i.start.toString().slice(0, 16)}`);

describe('instances', () => {
	const weekly = event({ repeat: rule({ freq: 'weekly', days: [1] }) });

	it('gives a one-off event in its window and not outside it', () => {
		const one = event({ startDate: '2027-01-06' });
		expect(show(instances([one], [], '2027-01-04', '2027-01-10'))).toEqual([
			'2027-01-06@2027-01-06T17:00'
		]);
		expect(instances([one], [], '2027-01-07', '2027-01-10')).toEqual([]);
		expect(instances([one], [], '2027-01-01', '2027-01-05')).toEqual([]);
	});

	it('gives a multi-day event in a window that starts after its first day', () => {
		const closed = event({
			startDate: '2026-12-24',
			endDate: '2027-01-02',
			startTime: null,
			endTime: null
		});
		const [only] = instances([closed], [], '2026-12-28', '2027-01-03');
		expect(only?.allDay).toBe(true);
		expect(only?.start.toString()).toBe('2026-12-24T00:00:00');
		expect(only?.end.toString()).toBe('2027-01-03T00:00:00');
		expect(instances([closed], [], '2027-01-03', '2027-01-09')).toEqual([]);
		// A repeating one too: every year, the window in its second week.
		const yearly = { ...closed, repeat: rule({ freq: 'yearly', month: 12, day: 24 }) };
		expect(show(instances([yearly], [], '2028-01-01', '2028-01-01'))).toEqual([
			'2027-12-24@2027-12-24T00:00'
		]);
	});

	it('gives a timed event past midnight on the next day too, and not on the day after', () => {
		const late = event({
			startDate: '2027-01-08',
			endDate: '2027-01-09',
			startTime: '22:00',
			endTime: '01:00'
		});
		expect(instances([late], [], '2027-01-09', '2027-01-09')).toHaveLength(1);
		expect(instances([late], [], '2027-01-10', '2027-01-10')).toEqual([]);
		const [only] = instances([late], [], '2027-01-09', '2027-01-09');
		expect(only?.end.toString()).toBe('2027-01-09T01:00:00');
	});

	it('shows an event without an end as an hour, and one ending at midnight up to midnight', () => {
		const [open] = instances([event({ endTime: null })], [], '2027-01-04', '2027-01-04');
		expect(open?.end.toString()).toBe('2027-01-04T18:00:00');
		const toMidnight = event({ startTime: '23:00', endTime: '00:00', endDate: '2027-01-05' });
		expect(instances([toMidnight], [], '2027-01-05', '2027-01-05')).toEqual([]);
	});

	it('repeats, skips a cancelled occurrence and moves a moved one', () => {
		const list = instances(
			[weekly],
			[
				override('e1', '2027-01-11', { skipped: true }),
				override('e1', '2027-01-18', { movedToDate: '2027-01-20', movedToTime: '09:00' })
			],
			'2027-01-04',
			'2027-01-31'
		);
		expect(show(list)).toEqual([
			'2027-01-04@2027-01-04T17:00',
			'2027-01-18→2027-01-20T09:00',
			'2027-01-25@2027-01-25T17:00'
		]);
	});

	it('brings in an occurrence moved from outside the window and leaves out one moved out of it', () => {
		const overrides = [
			override('e1', '2027-01-04', { movedToDate: '2027-01-12' }),
			override('e1', '2027-01-11', { movedToDate: '2027-01-30' })
		];
		expect(show(instances([weekly], overrides, '2027-01-12', '2027-01-12'))).toEqual([
			'2027-01-04→2027-01-12T17:00'
		]);
		expect(instances([weekly], overrides, '2027-01-11', '2027-01-11')).toEqual([]);
	});

	it('ignores deleted events, deleted overrides, orphans and the overrides of a one-off event', () => {
		const deletedEvent = { ...weekly, deleted: true };
		expect(instances([deletedEvent], [], '2027-01-04', '2027-01-04')).toEqual([]);
		const deleted = override('e1', '2027-01-04', { skipped: true, deleted: true });
		expect(instances([weekly], [deleted], '2027-01-04', '2027-01-04')).toHaveLength(1);
		// An override for a Tuesday a Monday rule doesn't give: the Monday stays, nothing on Tuesday.
		const orphan = override('e1', '2027-01-05', { movedToDate: '2027-01-06' });
		expect(show(instances([weekly], [orphan], '2027-01-04', '2027-01-10'))).toEqual([
			'2027-01-04@2027-01-04T17:00'
		]);
		const one = event({ id: 'e2' });
		expect(
			instances(
				[one],
				[override('e2', '2027-01-04', { skipped: true })],
				'2027-01-04',
				'2027-01-04'
			)
		).toHaveLength(1);
	});

	it('shows 02:30 on the spring night at 03:30 and 02:30 on the autumn night once', () => {
		const night = event({
			startDate: '2027-03-26',
			startTime: '02:30',
			endTime: '02:45',
			repeat: rule({ freq: 'daily' })
		});
		expect(show(instances([night], [], '2027-03-27', '2027-03-29'))).toEqual([
			'2027-03-27@2027-03-27T02:30',
			'2027-03-28@2027-03-28T03:30',
			'2027-03-29@2027-03-29T02:30'
		]);
		const [spring] = instances([night], [], '2027-03-28', '2027-03-28');
		expect(spring?.end.toString()).toBe('2027-03-28T03:45:00');
		expect(show(instances([night], [], '2027-10-31', '2027-10-31'))).toEqual([
			'2027-10-31@2027-10-31T02:30'
		]);
	});

	it('puts all-day first, then by start, the same whatever the input order', () => {
		const a = event({ id: 'a', startTime: '09:00', endTime: '10:00' });
		const b = event({ id: 'b', startTime: null, endTime: null });
		const c = event({ id: 'c', kind: 'task', startTime: null, endTime: null });
		const d = event({ id: 'd', startTime: '08:00', endTime: '08:30' });
		const order = (list: CalendarEvent[]) =>
			instances(list, [], '2027-01-04', '2027-01-04').map((i) => i.eventId);
		expect(order([a, b, c, d])).toEqual(['b', 'c', 'd', 'a']);
		expect(order([d, c, b, a])).toEqual(['b', 'c', 'd', 'a']);
	});
});

describe('overrides, wherever the window is', () => {
	// The overrides near one occurrence and, mostly, the window around it, so moves into, out of and across
	// the window's edges are common; sometimes a window anywhere in three years.
	const windowed = withRule.chain(({ start, rule }) => {
		const all = occurrences(rule, start, start, start.add({ years: 3 })).map(String);
		return fc.constantFrom(...all).chain((anchor) => {
			const near = all.filter((o) => Math.abs(Temporal.PlainDate.from(o).since(anchor).days) <= 60);
			const anchorOffset = Temporal.PlainDate.from(anchor).since(start).days;
			return fc.record({
				start: fc.constant(start),
				rule: fc.constant(rule),
				skipped: fc.subarray(near, { maxLength: Math.min(5, near.length) }),
				moves: fc.array(fc.tuple(fc.constantFrom(...near), fc.integer({ min: -40, max: 40 })), {
					maxLength: 5
				}),
				from: fc.oneof(
					{ arbitrary: fc.integer({ min: anchorOffset - 45, max: anchorOffset + 5 }), weight: 4 },
					{ arbitrary: fc.integer({ min: -30, max: 1200 }), weight: 1 }
				),
				length: fc.integer({ min: 0, max: 90 })
			});
		});
	});

	it('cancelled once, moved once, at the new date', () => {
		let seen = 0;
		let movedSeen = 0;
		fc.assert(
			fc.property(windowed, ({ start, rule, skipped, moves, from: offset, length }) => {
				const e = event({
					startDate: start.toString(),
					repeat: rule,
					startTime: '10:00',
					endTime: '11:00'
				});
				const moved = new Map<string, string>();
				for (const [occurrence, days] of moves)
					if (!skipped.includes(occurrence))
						moved.set(occurrence, Temporal.PlainDate.from(occurrence).add({ days }).toString());
				const overrides = [
					...skipped.map((o) => override('e1', o, { skipped: true })),
					...[...moved].map(([o, to]) => override('e1', o, { movedToDate: to }))
				];
				const from = start.add({ days: offset });
				const to = from.add({ days: length });
				const got = instances([e], overrides, from, to);
				const keys = got.map(instanceKey);
				expect(new Set(keys).size).toBe(keys.length);
				const inWindow = (date: string) =>
					Temporal.PlainDate.compare(date, from) >= 0 && Temporal.PlainDate.compare(date, to) <= 0;
				const expected = occurrences(rule, start, from.subtract({ days: 50 }), to.add({ days: 50 }))
					.map(String)
					.filter((o) => !skipped.includes(o))
					.map((o) => [o, moved.get(o) ?? o] as const)
					.filter(([, date]) => inWindow(date))
					.map(([o, date]) => `${o} ${date}`)
					.sort();
				seen += got.length;
				movedSeen += got.filter((i) => i.moved).length;
				expect(got.map((i) => `${i.occurrence} ${i.start.toPlainDate()}`).sort()).toEqual(expected);
			}),
			{ numRuns: runs }
		);
		// Not a comparison of mostly empty windows.
		expect(seen).toBeGreaterThan(2 * runs); // ~5000 typical
		expect(movedSeen).toBeGreaterThan(runs / 5); // ~340 typical
	}, 30_000);
});

describe('edits', () => {
	const daily = event({ startDate: '2027-01-04', repeat: rule({ freq: 'daily', count: 10 }) });

	it('"only this": cancel is an override with the occurrence in its id', () => {
		expect(skipOccurrence('e1', '2027-01-06')).toEqual({
			id: 'e1_2027-01-06',
			eventId: 'e1',
			occurrence: '2027-01-06',
			movedToDate: null,
			movedToTime: null,
			skipped: true
		});
	});

	it('"prebaci na tomorrow" moves a repeating occurrence a day on from where it is now', () => {
		const [first] = instances([daily], [], '2027-01-05', '2027-01-05');
		const once = moveToTomorrow(first!);
		expect(once).toEqual({
			override: {
				id: 'e1_2027-01-05',
				eventId: 'e1',
				occurrence: '2027-01-05',
				movedToDate: '2027-01-06',
				movedToTime: null,
				skipped: false
			}
		});
		const existing = override('e1', '2027-01-05', {
			movedToDate: '2027-01-06',
			movedToTime: '19:00'
		});
		const [movedOnce] = instances([daily], [existing], '2027-01-06', '2027-01-06').filter(
			(i) => i.moved
		);
		expect(moveToTomorrow(movedOnce!, existing)).toEqual({
			override: {
				...('override' in once ? once.override : {}),
				movedToDate: '2027-01-07',
				movedToTime: '19:00'
			}
		});
	});

	it('"prebaci na tomorrow" moves a one-off event or task whole', () => {
		const trip = event({
			startDate: '2027-01-30',
			endDate: '2027-02-01',
			startTime: null,
			endTime: null
		});
		const [only] = instances([trip], [], '2027-01-30', '2027-01-30');
		expect(moveToTomorrow(only!)).toEqual({
			event: { ...fieldsOf(trip), startDate: '2027-01-31', endDate: '2027-02-02' }
		});
	});

	it('finds overrides a changed rule no longer gives', () => {
		const keep = override('e1', '2027-01-05', { skipped: true });
		const lose = override('e1', '2027-01-20', { skipped: true });
		const gone = override('e1', '2027-01-21', { skipped: true, deleted: true });
		expect(orphanedOverrides(fieldsOf(daily), [keep, lose, gone])).toEqual([lose]);
		expect(orphanedOverrides({ ...fieldsOf(daily), repeat: null }, [keep])).toEqual([keep]);
	});

	it('"obriši this and following" ends the series the day before, or deletes it from the first', () => {
		expect(endBefore(fieldsOf(daily), '2027-01-07')?.repeat).toEqual({
			...daily.repeat,
			until: '2027-01-06',
			count: null
		});
		expect(endBefore(fieldsOf(daily), '2027-01-04')).toBeNull();
	});

	it('"this and following": the new series gets what the count had left, and the overrides it still gives', () => {
		const overrides = [
			override('e1', '2027-01-05', { skipped: true }),
			override('e1', '2027-01-08', { movedToTime: '19:00' }),
			override('e1', '2027-01-09', { skipped: true })
		];
		// From the 7th, every other day at 18:00.
		const next: EventFields = {
			...fieldsOf(daily),
			startDate: '2027-01-07',
			endDate: '2027-01-07',
			startTime: '18:00',
			endTime: '19:00',
			repeat: rule({ freq: 'daily', interval: 2, count: 10 })
		};
		const split = splitSeries(daily, overrides, '2027-01-07', 'e2', next);
		expect(split.old?.repeat).toEqual({ ...daily.repeat, until: '2027-01-06', count: null });
		expect(split.next.repeat?.count).toBe(7);
		expect(split.dropped).toEqual(['e1_2027-01-08', 'e1_2027-01-09']);
		expect(split.moved).toEqual([
			{
				id: 'e2_2027-01-09',
				eventId: 'e2',
				occurrence: '2027-01-09',
				movedToDate: null,
				movedToTime: null,
				skipped: true
			}
		]);
		// Old and new together: the 4th–6th, then every other day, with nothing twice and nothing lost.
		const all = instances(
			[
				{ ...daily, ...split.old! },
				{ ...event(), id: 'e2', ...split.next }
			],
			[
				...overrides.filter((o) => !split.dropped.includes(o.id)),
				...split.moved.map((m) => ({ ...synced, ...m }))
			],
			'2027-01-01',
			'2027-02-28'
		);
		expect(all.map((i) => `${i.eventId} ${i.occurrence}`)).toEqual([
			'e1 2027-01-04',
			'e1 2027-01-06',
			'e2 2027-01-07',
			'e2 2027-01-11',
			'e2 2027-01-13',
			'e2 2027-01-15',
			'e2 2027-01-17',
			'e2 2027-01-19'
		]);
	});

	it('"this and following" from the first occurrence replaces the series, and refuses a date it doesn\'t give', () => {
		const split = splitSeries(daily, [], '2027-01-04', 'e2', fieldsOf(daily));
		expect(split.old).toBeNull();
		expect(split.next.repeat?.count).toBe(10);
		expect(() => splitSeries(daily, [], '2027-01-20', 'e2', fieldsOf(daily))).toThrow(
			'not_an_occurrence'
		);
		expect(() => splitSeries(event(), [], '2027-01-04', 'e2', fieldsOf(daily))).toThrow(
			'not_an_occurrence'
		);
	});
});
