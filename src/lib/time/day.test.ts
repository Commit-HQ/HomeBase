import { expect, it } from 'vitest';
import { hr } from '#lib/i18n/hr.ts';
import { formatPastDay } from './index.ts';

it('says when a device was last seen as a day: today, jučer, prije n dana, then the date', () => {
	const today = Temporal.PlainDate.from('2027-03-29');
	const seen = (date: string) => formatPastDay(Temporal.PlainDate.from(date), today, hr.time.day);
	expect(seen('2027-03-29')).toBe('danas');
	expect(seen('2027-03-28')).toBe('jučer');
	expect(seen('2027-03-27')).toBe('prije 2 dana');
	expect(seen('2027-03-23')).toBe('prije 6 dana');
	expect(seen('2027-03-22')).toBe('22. 3.');
	expect(seen('2026-12-24')).toBe('24. 12.');
	// A clock a little ahead of the phone's is still today.
	expect(seen('2027-03-30')).toBe('danas');
});
