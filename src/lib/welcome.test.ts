import { describe, expect, it } from 'vitest';
import type { InstallPlatform } from './install.ts';
import { welcomeAfterJoining, welcomeAfterNotifications } from './welcome.ts';

// What follows "That's me" on each kind of device.

describe('the steps after joining', () => {
	it.each([
		// platform, standalone, notifications possible, first step, after notifications
		['android', false, true, 'install', undefined],
		['android-other', false, true, 'install', undefined],
		['android', true, true, 'notifications', undefined],
		['ios', true, true, 'notifications', undefined],
		['ios', true, false, undefined, undefined],
		['computer', false, true, 'notifications', 'phone'],
		['computer', false, false, 'phone', 'phone'],
		['computer', true, true, 'notifications', 'phone']
	] as [InstallPlatform, boolean, boolean, string | undefined, string | undefined][])(
		'%s, standalone %s, notifications %s: %s, then %s',
		(platform, standalone, notifications, first, after) => {
			expect(welcomeAfterJoining(platform, standalone, notifications)).toBe(first);
			expect(welcomeAfterNotifications(platform)).toBe(after);
		}
	);
});
