import { expect, it } from 'vitest';
import { backoff } from './backoff.ts';

it('doubles from 1 s up to 30 s, and never waits less than half of that', () => {
	const lowest = () => 0;
	const highest = () => 1;
	expect([0, 1, 2, 3, 4, 5, 6, 20].map((attempt) => backoff(attempt, highest))).toEqual([
		1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000
	]);
	expect([0, 1, 5, 20].map((attempt) => backoff(attempt, lowest))).toEqual([
		500, 1000, 15000, 15000
	]);
});

it('spreads phones out at random', () => {
	const waits = new Set(Array.from({ length: 50 }, () => backoff(3)));
	expect(waits.size).toBeGreaterThan(10);
	for (const wait of waits) {
		expect(wait).toBeGreaterThanOrEqual(4000);
		expect(wait).toBeLessThanOrEqual(8000);
	}
});
