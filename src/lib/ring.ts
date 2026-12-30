// Making a phone ring that nobody answers. A web app can't do that to a silenced phone, but the phone's maker can,
// so "Ring" in Family opens Apple's or Google's own page for finding a phone, where the person starts the sound.

import type { Device } from './api.ts';

export type PhoneFinder = 'apple' | 'google';

/** The official pages. Neither takes the phone to look for in its address. */
export const finderAddress: Record<PhoneFinder, string> = {
	apple: 'https://www.icloud.com/find',
	google: 'https://www.google.com/android/find'
};

/** The page that can ring this device, or nothing for what isn't a phone. */
export function finderOf({ label }: Pick<Device, 'label'>): PhoneFinder | undefined {
	if (label === 'iphone') return 'apple';
	if (label === 'android') return 'google';
	return undefined;
}

/** The member's phone, the one used last if there are more. Undefined for someone without a phone here. */
export function phoneToRing(devices: readonly Device[], memberId: string): Device | undefined {
	return devices
		.filter((device) => device.memberId === memberId && finderOf(device))
		.reduce<Device | undefined>(
			(latest, device) => (latest && latest.lastSeenAt >= device.lastSeenAt ? latest : device),
			undefined
		);
}
