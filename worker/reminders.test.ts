// Server = client (docs/calendar.md): the reminder fixture's events, written through the
// API as an app writes them, read back from SQLite by the Durable Object and expanded with the code it will
// schedule with (`reminderPlan`), give exactly the instants src/lib/calendar/reminders.test.ts expects in Node,
// native and with the polyfill. All three equal to the same hand-checked file means all three agree.

import { reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, describe, expect, it } from 'vitest';
import type { Ticket } from '#lib/api.ts';
import { caseFields, reminderCases } from '#lib/calendar/reminders.fixture.ts';
import type { Family } from './family.ts';

const origin = 'https://homebase.example';
const family = () => env.FAMILY.get(env.FAMILY.idFromName('family'));

afterEach(() => reset());

async function call(path: string, method: string, body: unknown, cookie?: string) {
	const response = await exports.default.fetch(`${origin}${path}`, {
		method,
		headers: {
			Origin: origin,
			'Content-Type': 'application/json',
			...(cookie ? { Cookie: cookie } : {})
		},
		body: JSON.stringify(body)
	});
	expect(
		response.ok,
		`${method} ${path}: ${response.ok ? '' : await response.clone().text()}`
	).toBe(true);
	return response;
}

describe('the server’s reminders', () => {
	it('are the fixture’s, from records written through the API', async () => {
		const { ticket } = (await (
			await call('/api/setup', 'POST', { code: 'K7QM-2XR0-9TP1' })
		).json()) as Ticket;
		const member = { id: crypto.randomUUID(), name: 'Ana', color: 'blue', glyph: 'A' };
		const claimed = await call('/api/join/claim', 'POST', {
			ticket,
			memberId: member.id,
			members: [member],
			device: 'iphone'
		});
		const cookie = /^hb_session=[^;]*/.exec(claimed.headers.getSetCookie()[0]!)![0];

		for (const item of reminderCases) {
			const { id, ...fields } = caseFields(item);
			await call(`/api/events/${id}`, 'PUT', fields, cookie);
			for (const { id: overrideKey, movedToDate, movedToTime, skipped } of item.overrides ?? [])
				await call(
					`/api/overrides/${overrideKey}`,
					'PUT',
					{ movedToDate, movedToTime, skipped },
					cookie
				);
		}

		let compared = 0;
		await runInDurableObject(family(), (instance: Family) => {
			for (const item of reminderCases) {
				const got = instance
					.reminderPlan(item.day, item.day)
					.filter(
						({ eventId, occurrence }) => eventId === item.event.id && occurrence === item.occurrence
					)
					.map(({ kind, dueAt }) => [kind, dueAt]);
				const expected = item.expected.map(([kind, at]) => [
					kind,
					Temporal.Instant.from(at).epochMilliseconds
				]);
				expect(got, item.name).toEqual(expected);
				compared += got.length;
			}
		});
		expect(compared).toBe(reminderCases.reduce((sum, item) => sum + item.expected.length, 0));
	});
});
