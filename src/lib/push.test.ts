// What a push carries and what its tag and address say, read by the service worker and the app.

import { describe, expect, it } from 'vitest';
import {
	isAppPath,
	occurrenceOfTag,
	readPayload,
	readReminder,
	reminderPath,
	reminderTag
} from './push.ts';

const eventId = '0f0e0d0c-0000-4000-8000-000000000001';
const occurrence = '2027-01-14';
const about = { eventId, occurrence };

describe('a reminder’s tag and address', () => {
	it('say which occurrence it is, also under Safari’s tag of its own', () => {
		expect(occurrenceOfTag(reminderTag(eventId, occurrence))).toEqual(about);
		expect(occurrenceOfTag(`${reminderTag(eventId, occurrence)}#1799999999999`)).toEqual(about);
		for (const tag of [
			'morning',
			'evening',
			'homebase',
			'',
			`${eventId}_`,
			`x${eventId}_2027-01-14`
		])
			expect(occurrenceOfTag(tag)).toBeNull();
		const path = reminderPath(eventId, occurrence);
		expect(isAppPath(path)).toBe(true);
		expect(readReminder(new URL(path, 'https://x.test').searchParams.get('potvrdi'))).toEqual(
			about
		);
		for (const value of [null, '', eventId, `${eventId}/14.1.`, `../${eventId}/${occurrence}`])
			expect(readReminder(value)).toBeNull();
	});
});

describe('readPayload', () => {
	const push = { title: 'Kreni sad: Zubar', tag: 'a', url: '/', at: 1_800_000_000_000 };

	it('takes what the server sends, and only a whole number as when it was due', () => {
		expect(readPayload(push)).toEqual(push);
		expect(readPayload({ ...push, at: '17:00' })).not.toHaveProperty('at');
	});

	it('refuses what isn’t one, and addresses of other sites', () => {
		for (const value of [null, 'x', {}, { ...push, title: '' }])
			expect(readPayload(value)).toBeUndefined();
		for (const url of ['https://x.test', '//x.test', '/\\x.test', undefined])
			expect(readPayload({ ...push, url })).toBeUndefined();
	});
});
