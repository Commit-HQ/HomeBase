// The checks /dijagnostika runs in the browser (docs/calendar.md) pass here too, and fail when they should.

import { describe, expect, it } from 'vitest';
import { euInstant, selfCheck, zoneSweep } from './selfcheck.ts';

describe('selfCheck', () => {
	it.each([2026, 2027, 2030, 2036])('passes for %i', (year) => {
		const results = selfCheck(year);
		expect(results.filter((r) => !r.ok)).toEqual([]);
		expect(results.length).toBeGreaterThan(30);
	});

	it('has checks in every group the page sums up, with names unique', () => {
		const results = selfCheck(2026);
		const groups = new Set(results.map(({ group }) => group));
		expect([...groups].sort()).toEqual(['grid', 'holidays', 'parser', 'recurrence', 'zone']);
		expect(new Set(results.map(({ name }) => name)).size).toBe(results.length);
	});

	it('the sweep with a coarse step still checks the change days densely', () => {
		const { count, failures } = zoneSweep(2027, 2027, 120);
		expect(failures).toEqual([]);
		// 361 days at 12 a day, 4 days at 96.
		expect(count).toBe(361 * 12 + 4 * 96);
	});

	it('the EU oracle knows the gap and the fold', () => {
		const at = (text: string) => euInstant(Temporal.PlainDateTime.from(text));
		expect(at('2027-03-28T02:30')).toEqual({ instant: Date.UTC(2027, 2, 28, 1, 30), gap: true });
		expect(at('2027-03-28T03:00')).toEqual({ instant: Date.UTC(2027, 2, 28, 1, 0), gap: false });
		expect(at('2027-10-31T02:30')).toEqual({ instant: Date.UTC(2027, 9, 31, 0, 30), gap: false });
		expect(at('2027-10-31T03:00')).toEqual({ instant: Date.UTC(2027, 9, 31, 2, 0), gap: false });
	});
});
