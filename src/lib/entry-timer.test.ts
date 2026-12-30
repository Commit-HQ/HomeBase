// The quick entry's timer: /dijagnostika shows the median of the last 10 entries.

import { describe, expect, it } from 'vitest';
import { median } from './entry-timer.ts';

describe('median', () => {
	it('is the middle time, or the mean of the two middle ones', () => {
		expect(median([])).toBe(null);
		expect(median([4200])).toBe(4200);
		expect(median([9000, 3000, 4000])).toBe(4000);
		expect(median([3000, 5000, 4000, 100_000])).toBe(4500);
	});
});
