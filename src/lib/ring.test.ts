import { describe, expect, it } from 'vitest';
import type { Device, DeviceKind } from './api.ts';
import { finderAddress, finderOf, phoneToRing } from './ring.ts';

const device = (id: string, memberId: string, label: DeviceKind, lastSeenAt: number): Device => ({
	id,
	memberId,
	label,
	lastSeenAt,
	current: false
});

describe('ringing a phone', () => {
	it('opens the page of whoever made the phone', () => {
		expect(finderOf({ label: 'iphone' })).toBe('apple');
		expect(finderOf({ label: 'android' })).toBe('google');
		expect(new URL(finderAddress.apple).hostname).toBe('www.icloud.com');
		expect(new URL(finderAddress.google).hostname).toBe('www.google.com');
	});

	it('takes the phone used last, never a computer, a tablet or someone else’s phone', () => {
		const devices = [
			device('old', 'ana', 'android', 1),
			device('new', 'ana', 'iphone', 5),
			device('computer', 'ana', 'computer', 9),
			device('tablet', 'ana', 'ipad', 8),
			device('other', 'marko', 'android', 10)
		];
		expect(phoneToRing(devices, 'ana')?.id).toBe('new');
		expect(phoneToRing(devices, 'marko')?.id).toBe('other');
	});

	it('has nothing to offer for someone without a phone', () => {
		expect(phoneToRing([], 'ema')).toBeUndefined();
		expect(phoneToRing([device('c', 'ema', 'computer', 1)], 'ema')).toBeUndefined();
	});
});
