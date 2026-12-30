import { describe, expect, it } from 'vitest';
import { hr } from '#lib/i18n/hr.ts';
import {
	formatRelative,
	fromEpochMs,
	now,
	relativeParts,
	toEpochMs,
	toInstant,
	today,
	zoned,
	ZONE
} from '#lib/time';

// In 2027 summer time starts on 28 March (02:00 → 03:00) and ends on 31 October (03:00 → 02:00) in Zagreb.
// The machine's own zone must never matter: every expectation is an instant in UTC.

describe('the family clock', () => {
	it('is in Europe/Zagreb', () => {
		expect(ZONE).toBe('Europe/Zagreb');
		expect(now().timeZoneId).toBe('Europe/Zagreb');
		expect(today().equals(now().toPlainDate())).toBe(true);
	});

	it('turns a winter and a summer local time into the right instant', () => {
		expect(toInstant('2027-01-15', '09:00').toString()).toBe('2027-01-15T08:00:00Z');
		expect(toInstant('2027-07-15', '09:00').toString()).toBe('2027-07-15T07:00:00Z');
		expect(toEpochMs('2027-07-15', '09:00')).toBe(Date.UTC(2027, 6, 15, 7, 0));
	});

	it('moves a time the spring change skips an hour later', () => {
		// 02:30 doesn't exist on 28 March 2027: it's 03:30 summer time, 01:30 UTC.
		const skipped = zoned('2027-03-28', '02:30');
		expect(skipped.toString()).toBe('2027-03-28T03:30:00+02:00[Europe/Zagreb]');
		expect(skipped.toInstant().toString()).toBe('2027-03-28T01:30:00Z');
	});

	it('takes the first of the two times the autumn change repeats', () => {
		// 02:30 happens twice on 31 October 2027; the first is still summer time, 00:30 UTC.
		const repeated = zoned('2027-10-31', '02:30');
		expect(repeated.offset).toBe('+02:00');
		expect(repeated.toInstant().toString()).toBe('2027-10-31T00:30:00Z');
	});

	it('counts "an hour before" in real time across a change, and "the evening before" on the wall clock', () => {
		// An hour before 03:30 on the spring night is 01:30 winter time: the clock skipped 02:00–03:00.
		const start = zoned('2027-03-28', '03:30');
		expect(start.subtract({ minutes: 60 }).toPlainTime().toString()).toBe('01:30:00');
		// The evening before is 20:00 local, whatever the offset that day.
		const evening = zoned(start.toPlainDate().subtract({ days: 1 }), '20:00');
		expect(evening.toInstant().toString()).toBe('2027-03-27T19:00:00Z');
	});

	it('reads an instant back on the family clock', () => {
		expect(fromEpochMs(Date.UTC(2027, 9, 31, 1, 30)).toString()).toBe(
			'2027-10-31T02:30:00+01:00[Europe/Zagreb]'
		);
	});
});

describe('relative times', () => {
	const words = hr.time.relative;
	const at = (date: string, time: string) => zoned(date, time);

	it('says hours and minutes ahead, and what is gone', () => {
		const from = at('2027-01-15', '14:45');
		expect(formatRelative(relativeParts(from, at('2027-01-15', '17:00')), words)).toBe(
			'za 2 h 15 min'
		);
		expect(formatRelative(relativeParts(from, at('2027-01-15', '14:57')), words)).toBe('za 12 min');
		expect(formatRelative(relativeParts(from, at('2027-01-15', '16:45')), words)).toBe('za 2 h');
		expect(formatRelative(relativeParts(from, at('2027-01-15', '14:40')), words)).toBe(
			'prije 5 min'
		);
		expect(formatRelative(relativeParts(from, from.add({ seconds: 30 })), words)).toBe('sad');
	});

	it('counts the hour that really passes on the night the clocks change', () => {
		// 00:00 to 04:00 on the spring night is 3 hours; on the autumn night, 5.
		expect(relativeParts(at('2027-03-28', '00:00'), at('2027-03-28', '04:00'))).toMatchObject({
			hours: 3,
			minutes: 0
		});
		expect(relativeParts(at('2027-10-31', '00:00'), at('2027-10-31', '04:00'))).toMatchObject({
			hours: 5,
			minutes: 0
		});
	});
});
