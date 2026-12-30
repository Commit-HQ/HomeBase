// Local time ↔ UTC in Zagreb, every 15 minutes from 2026 to 2036 (docs/calendar.md): `zoned` and
// `fromEpochMs` against native Temporal called directly, and against the EU's rule written as arithmetic
// (`euInstant`, no time-zone data at all). In the `app` project the code under test runs on native Temporal;
// in `app-polyfill` on `temporal-polyfill`, so there the comparison with native is the real one.

import { describe, expect, it } from 'vitest';
import { euInstant, transitions, zoneSweep } from '#lib/calendar/selfcheck.ts';
import { dstNote, fromEpochMs, toEpochMs, zoned, ZONE } from '#lib/time';

const native: typeof Temporal =
	(globalThis as { nativeTemporal?: typeof Temporal }).nativeTemporal ?? globalThis.Temporal;

const years = { from: 2026, to: 2036 };
const step = 15;

describe('local time ↔ UTC, every 15 minutes, 2026–2036', () => {
	it(`agrees with native Temporal and with the EU rule${native === globalThis.Temporal ? '' : ' (polyfill under test)'}`, () => {
		const failures: string[] = [];
		let count = 0;
		const last = native.PlainDate.from({ year: years.to, month: 12, day: 31 });
		for (
			let day = native.PlainDate.from({ year: years.from, month: 1, day: 1 });
			native.PlainDate.compare(day, last) <= 0;
			day = day.add({ days: 1 })
		) {
			const date = day.toString();
			for (let minute = 0; minute < 24 * 60; minute += step) {
				count++;
				const time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
				const wall = native.PlainDateTime.from(`${date}T${time}`);
				const direct = wall.toZonedDateTime(ZONE, { disambiguation: 'compatible' });
				const ours = toEpochMs(date, time);
				const eu = euInstant(wall);
				// And back: the instant read on the wall clock is the time itself, or an hour on in the gap.
				const back = fromEpochMs(ours).toPlainDateTime().toString();
				const backDirect = direct.toPlainDateTime().toString();
				if (ours !== direct.epochMilliseconds || ours !== eu.instant || back !== backDirect)
					failures.push(
						`${date} ${time}: ${ours} / native ${direct.epochMilliseconds} / EU ${eu.instant}; ${back} / ${backDirect}`
					);
				if (eu.gap !== (backDirect !== wall.toString())) failures.push(`${date} ${time}: gap`);
			}
		}
		expect(failures.slice(0, 10)).toEqual([]);
		expect(count).toBe(4018 * 96);
	}, 120_000);

	it('the browser check (`zoneSweep`) finds nothing either, and counts what it checked', () => {
		const coarse = zoneSweep(2026, 2036, 60);
		expect(coarse.failures).toEqual([]);
		// 4018 days at 24 a day, and the 44 change days and the days after at 96.
		expect(coarse.count).toBe((4018 - 44) * 24 + 44 * 96);
	}, 60_000);
});

describe('the clock changes', () => {
	it('are the ones the EU rule gives, 2026–2036, with 23- and 25-hour days', () => {
		for (const [year, [spring, autumn]] of Object.entries(transitions)) {
			const first = Temporal.ZonedDateTime.from({
				year: Number(year),
				month: 1,
				day: 1,
				timeZone: ZONE
			});
			const a = first.getTimeZoneTransition('next');
			const b = a?.getTimeZoneTransition('next');
			expect(a?.toPlainDate().toString()).toBe(spring);
			expect(b?.toPlainDate().toString()).toBe(autumn);
			expect(a?.toInstant().toString()).toBe(`${spring}T01:00:00Z`);
			expect(b?.toInstant().toString()).toBe(`${autumn}T01:00:00Z`);
			expect(zoned(spring, '12:00').hoursInDay).toBe(23);
			expect(zoned(autumn, '12:00').hoursInDay).toBe(25);
		}
	});

	it('are named by `dstNote`, and nothing else is', () => {
		expect(dstNote('2027-03-28', '02:00')).toBe('gap');
		expect(dstNote('2027-03-28', '02:59')).toBe('gap');
		expect(dstNote('2027-03-28', '03:00')).toBeNull();
		expect(dstNote('2027-03-28', '01:59')).toBeNull();
		expect(dstNote('2027-10-31', '02:00')).toBe('fold');
		expect(dstNote('2027-10-31', '02:59')).toBe('fold');
		expect(dstNote('2027-10-31', '03:00')).toBeNull();
		expect(dstNote('2027-10-31', '01:59')).toBeNull();
		expect(dstNote('2027-07-15', '02:30')).toBeNull();
	});
});

describe('docs/calendar.md', () => {
	const utc = (date: string, time: string) => zoned(date, time).toInstant().toString();
	it.each([
		['2027-01-15', '09:00', '2027-01-15T08:00:00Z'],
		['2027-07-15', '09:00', '2027-07-15T07:00:00Z'],
		['2027-03-28', '01:59', '2027-03-28T00:59:00Z'],
		['2027-03-28', '02:00', '2027-03-28T01:00:00Z'],
		['2027-03-28', '02:30', '2027-03-28T01:30:00Z'],
		['2027-03-28', '03:00', '2027-03-28T01:00:00Z'],
		['2027-10-31', '01:59', '2027-10-30T23:59:00Z'],
		['2027-10-31', '02:30', '2027-10-31T00:30:00Z'],
		['2027-10-31', '03:00', '2027-10-31T02:00:00Z']
	])('%s %s is %s', (date, time, instant) => {
		expect(utc(date, time)).toBe(instant);
	});

	it('02:30 on the spring night reads as 03:30, and the hour before 03:30 is 01:30', () => {
		expect(zoned('2027-03-28', '02:30').toPlainTime().toString()).toBe('03:30:00');
		expect(zoned('2027-03-28', '03:30').subtract({ minutes: 60 }).toPlainTime().toString()).toBe(
			'01:30:00'
		);
	});

	it('a day on from 09:00 the day before a change is 09:00 again, not 08:00 or 10:00', () => {
		expect(zoned('2027-03-27', '09:00').add({ days: 1 }).toPlainTime().toString()).toBe('09:00:00');
		expect(zoned('2027-10-30', '09:00').add({ days: 1 }).toPlainTime().toString()).toBe('09:00:00');
		expect(zoned('2027-10-30', '09:00').add({ hours: 24 }).toPlainTime().toString()).toBe(
			'08:00:00'
		);
	});
});
