// The calendar's API through the Worker as an app reaches it, in workerd: records
// written and checked, idempotent creation, the last write winning, tombstones, sync and its pages, the channel
// telling every app, "Done"/"Snooze", "this and following", export without secrets, and what a change costs in rows.

import { reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, describe, expect, it } from 'vitest';
import type { Me, MemberInput, ServerMessage, State, SyncPage, Ticket, Written } from '#lib/api.ts';
import type { CalendarEvent, Confirmation, EventFields, Override } from '#lib/calendar';
import type { Family } from './family.ts';

const origin = 'https://homebase.example';
const SETUP_CODE = 'K7QM-2XR0-9TP1';
const family = () => env.FAMILY.get(env.FAMILY.idFromName('family'));

afterEach(() => reset());

type Jar = { cookie?: string };

async function call(
	path: string,
	{ method = 'GET', body, browser }: { method?: string; body?: unknown; browser?: Jar } = {}
) {
	const response = await exports.default.fetch(`${origin}${path}`, {
		method,
		headers: {
			Origin: origin,
			...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
			...(browser?.cookie ? { Cookie: browser.cookie } : {})
		},
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	for (const header of response.headers.getSetCookie()) {
		const [, value] = /^hb_session=([^;]*)/.exec(header) ?? [];
		if (browser && value) browser.cookie = `hb_session=${value}`;
	}
	return response;
}

async function json<T>(response: Response | Promise<Response>): Promise<T> {
	const answer = await response;
	expect(
		answer.ok,
		`${answer.status} ${answer.url} ${answer.ok ? '' : await answer.clone().text()}`
	).toBe(true);
	return (await answer.json()) as T;
}

async function error(response: Response | Promise<Response>) {
	const answer = await response;
	return `${answer.status} ${((await answer.json()) as { error: string }).error}`;
}

const newMember = (name: string): MemberInput => ({
	id: crypto.randomUUID(),
	name,
	color: 'blue',
	glyph: name[0]!
});

/** The owner's phone and the family, and the partner's phone (a second device). */
async function setUp() {
	const owner: Jar = {};
	const { ticket } = await json<Ticket>(
		call('/api/setup', { method: 'POST', body: { code: SETUP_CODE } })
	);
	const members = ['Ana', 'Ivan', 'Ema', 'Marko'].map(newMember);
	const { me } = await json<{ me: Me }>(
		call('/api/join/claim', {
			method: 'POST',
			browser: owner,
			body: { ticket, memberId: members[0]!.id, members, device: 'iphone' }
		})
	);
	const partner: Jar = {};
	const second = await json<Ticket>(
		call('/api/setup', { method: 'POST', body: { code: SETUP_CODE } })
	);
	await json(
		call('/api/join/claim', {
			method: 'POST',
			browser: partner,
			body: { ticket: second.ticket, memberId: members[1]!.id, device: 'android' }
		})
	);
	const [ana, ivan, ema, marko] = members.map(({ id }) => id) as [string, string, string, string];
	return { owner, partner, me, ana, ivan, ema, marko };
}

const put = (browser: Jar, path: string, body: unknown) =>
	call(path, { method: 'PUT', browser, body });
const del = (browser: Jar, path: string) => call(path, { method: 'DELETE', browser });
const sync = (browser: Jar, since = 0, limit?: number) =>
	json<SyncPage>(call(`/api/sync?since=${since}${limit ? `&limit=${limit}` : ''}`, { browser }));

const swimming = (members: string[] = []): Partial<EventFields> => ({
	kind: 'event',
	title: 'Plivanje',
	startDate: '2027-01-04',
	startTime: '17:00',
	endTime: '18:00',
	repeat: { freq: 'weekly', interval: 1, until: null, count: null, days: [1, 3] },
	members
});

/** Opens the real-time channel as a browser, and reads what comes over it. */
async function connect(browser: Jar) {
	const response = await exports.default.fetch(`${origin}/api/ws`, {
		headers: { Upgrade: 'websocket', Origin: origin, Cookie: browser.cookie! }
	});
	const socket = response.webSocket!;
	const messages: string[] = [];
	const waiting: ((message: string) => void)[] = [];
	socket.addEventListener('message', ({ data }) => {
		const resolve = waiting.shift();
		if (resolve) resolve(String(data));
		else messages.push(String(data));
	});
	socket.accept();
	const next = async () =>
		JSON.parse(
			messages.length
				? messages.shift()!
				: await new Promise<string>((resolve) => waiting.push(resolve))
		) as ServerMessage;
	return { socket, next };
}

const inObject = <T>(run: (instance: Family, sql: SqlStorage) => T | Promise<T>) =>
	runInDurableObject(family(), (instance: Family, state) => run(instance, state.storage.sql));

describe('events', () => {
	it('are created by the app’s id, with defaults, and read back as written', async () => {
		const { owner, ema, ana } = await setUp();
		const id = crypto.randomUUID();
		const { record, rev } = await json<Written<CalendarEvent>>(
			put(owner, `/api/events/${id}`, { ...swimming([ema]), lead: ana })
		);
		expect(record).toEqual({
			id,
			kind: 'event',
			title: 'Plivanje',
			notes: '',
			startDate: '2027-01-04',
			endDate: '2027-01-04',
			startTime: '17:00',
			endTime: '18:00',
			firstStep: null,
			travelMin: null,
			profile: 'obicno',
			remind: null,
			repeat: { freq: 'weekly', interval: 1, until: null, count: null, days: [1, 3] },
			lead: ana,
			members: [ema],
			rev,
			updatedAt: expect.any(Number),
			updatedBy: ana,
			deleted: false
		});
		// A task: the deadline in startDate, no time.
		const task = await json<Written<CalendarEvent>>(
			put(owner, `/api/events/${crypto.randomUUID()}`, {
				kind: 'task',
				title: '  Registracija   auta ',
				startDate: '2027-01-15'
			})
		);
		expect(task.record).toMatchObject({
			title: 'Registracija auta',
			startDate: '2027-01-15',
			endDate: '2027-01-15'
		});
		expect(task.rev).toBe(rev + 1);
		// "svaki mjesec 30." begun in February: on the 28th, keeping the 30th.
		const rent = await json<Written<CalendarEvent>>(
			put(owner, `/api/events/${crypto.randomUUID()}`, {
				kind: 'event',
				title: 'Kirija',
				startDate: '2027-02-28',
				repeat: { freq: 'monthly', day: 30 }
			})
		);
		expect(rent.record.repeat).toEqual({
			freq: 'monthly',
			interval: 1,
			until: null,
			count: null,
			nth: null,
			day: 30
		});
	});

	it('keep an exact reminder through an edit by an app that doesn’t know it, and drop it when told', async () => {
		const { owner } = await setUp();
		const path = `/api/events/${crypto.randomUUID()}`;
		const base = { kind: 'event', title: 'X', startDate: '2027-01-04' };
		const write = async (body: Record<string, unknown>) =>
			(await json<Written<CalendarEvent>>(put(owner, path, body))).record.remind;
		const remind = { days: 1, time: '13:45' };
		expect(await write({ ...base, remind })).toEqual(remind);
		expect(await write({ ...base, title: 'Y' })).toEqual(remind);
		expect(await write({ ...base, title: 'Y', remind: null })).toBeNull();
	});

	it('refuses what doesn’t make sense, saying why', async () => {
		const { owner, ema } = await setUp();
		const path = `/api/events/${crypto.randomUUID()}`;
		const base = { kind: 'event', title: 'X', startDate: '2027-01-04' };
		const cases: Array<[Record<string, unknown>, string]> = [
			[{ ...base, title: '' }, '400 title'],
			[{ ...base, title: '   ' }, '400 title'],
			[{ ...base, title: 'x'.repeat(201) }, '400 title'],
			[{ ...base, kind: 'meeting' }, '400 invalid'],
			[{ ...base, startDate: '2027-02-30' }, '400 date'],
			[{ ...base, startDate: '2027-2-3' }, '400 date'],
			[{ ...base, startTime: '24:00' }, '400 time'],
			[{ ...base, startTime: '9:00' }, '400 time'],
			[{ ...base, endDate: '2027-01-03' }, '400 end_before_start'],
			[{ ...base, startTime: '10:00', endTime: '09:00' }, '400 end_before_start'],
			[{ ...base, endDate: '2028-01-05' }, '400 too_long'],
			[{ ...base, kind: 'task', startTime: '10:00' }, '400 task_with_time'],
			[{ ...base, endTime: '10:00' }, '400 end_without_start'],
			[{ ...base, startTime: '10:00', endDate: '2027-01-05' }, '400 end_without_time'],
			[{ ...base, start_date: '2027-01-04' }, '400 invalid'],
			[{ ...base, profile: 'glasno' }, '400 invalid'],
			[{ ...base, remind: { days: 0, time: '9:00' } }, '400 time'],
			[{ ...base, remind: { days: -1, time: '09:00' } }, '400 remind'],
			[{ ...base, remind: { days: 61, time: '09:00' } }, '400 remind'],
			[{ ...base, remind: { days: 0.5, time: '09:00' } }, '400 remind'],
			[{ ...base, remind: { time: '09:00' } }, '400 remind'],
			[{ ...base, remind: { days: 0, time: '09:00', zone: 'UTC' } }, '400 invalid'],
			[{ ...base, remind: '09:00' }, '400 invalid'],
			[{ ...base, travelMin: 0 }, '400 invalid'],
			[{ ...base, travelMin: 721 }, '400 invalid'],
			[{ ...base, notes: 'x'.repeat(4001) }, '400 invalid'],
			[{ ...base, members: [ema, ema] }, '400 invalid'],
			[{ ...base, members: [crypto.randomUUID()] }, '400 unknown_member'],
			[{ ...base, lead: crypto.randomUUID() }, '400 unknown_member'],
			[{ ...base, members: ['ema'] }, '400 invalid'],
			[{ ...base, repeat: { freq: 'daily', until: '2027-02-01', count: 3 } }, '400 repeat'],
			[{ ...base, repeat: { freq: 'monthly', nth: 5 } }, '400 repeat'],
			[{ ...base, repeat: { freq: 'hourly' } }, '400 repeat'],
			[{ ...base, repeat: { freq: 'weekly', days: [2] } }, '400 start_not_in_days'],
			[{ ...base, repeat: { freq: 'monthly' } }, '400 repeat'],
			[{ ...base, repeat: { freq: 'monthly', nth: 1, day: 4 } }, '400 repeat'],
			[{ ...base, repeat: { freq: 'yearly' } }, '400 repeat'],
			[{ ...base, repeat: { freq: 'yearly', month: 2, day: 30 } }, '400 repeat'],
			[{ ...base, repeat: { freq: 'monthly', nth: 2 } }, '400 start_not_nth'],
			[{ ...base, repeat: { freq: 'monthly', day: 5 } }, '400 start_not_day'],
			[{ ...base, repeat: { freq: 'yearly', month: 2, day: 4 } }, '400 start_not_day'],
			[{ ...base, repeat: { freq: 'daily', until: '2027-01-03' } }, '400 until_before_start'],
			[{ ...base, id: crypto.randomUUID() }, '400 invalid']
		];
		for (const [body, expected] of cases)
			expect(await error(put(owner, path, body)), JSON.stringify(body)).toBe(expected);
		expect(await error(put(owner, '/api/events/not-a-uuid', base))).toBe('400 invalid');
		expect(await error(put(owner, '/api/recipes/x', base))).toBe('404 not_found');
		expect(await error(call(path, { method: 'PUT', browser: owner }))).toBe('415 invalid');
		// Nothing was written.
		expect((await sync(owner)).records.filter(({ entity }) => entity === 'events')).toEqual([]);
	});

	it('a repeated create changes nothing; the last write wins', async () => {
		const { owner, partner } = await setUp();
		const path = `/api/events/${crypto.randomUUID()}`;
		const first = await json<Written>(put(owner, path, swimming()));
		const again = await json<Written>(put(owner, path, swimming()));
		expect(again).toEqual(first);
		await json(put(partner, path, { ...swimming(), title: 'Plivanje (Ivan)' }));
		const last = await json<Written<CalendarEvent>>(
			put(owner, path, { ...swimming(), title: 'Plivanje (Ana)' })
		);
		expect(last.record.title).toBe('Plivanje (Ana)');
		expect(last.rev).toBe(first.rev + 2);
		const events = (await sync(owner, first.rev - 1)).records.filter(
			({ entity }) => entity === 'events'
		);
		expect(events.map(({ record }) => (record as CalendarEvent).title)).toEqual(['Plivanje (Ana)']);
	});

	it('are deleted as tombstones, which sync delivers, and stay deleted', async () => {
		const { owner } = await setUp();
		const path = `/api/events/${crypto.randomUUID()}`;
		const created = await json<Written>(put(owner, path, swimming()));
		const deleted = await json<Written<CalendarEvent>>(del(owner, path));
		expect(deleted.record).toMatchObject({
			deleted: true,
			title: 'Plivanje',
			rev: created.rev + 1
		});
		expect(await json(del(owner, path))).toEqual(deleted);
		expect(await error(put(owner, path, swimming()))).toBe('410 deleted');
		expect(await error(del(owner, `/api/events/${crypto.randomUUID()}`))).toBe('404 not_found');
		const page = await sync(owner, created.rev);
		expect(page.records).toEqual([{ entity: 'events', record: deleted.record }]);
	});
});

describe('overrides', () => {
	it('move or cancel one occurrence, are checked against the rule, and come back after a restore', async () => {
		const { owner } = await setUp();
		const eventId = crypto.randomUUID();
		await json(put(owner, `/api/events/${eventId}`, swimming()));
		const path = (date: string) => `/api/overrides/${eventId}_${date}`;
		const moved = await json<Written<Override>>(
			put(owner, path('2027-01-06'), { movedToDate: '2027-01-07', movedToTime: '18:00' })
		);
		expect(moved.record).toMatchObject({
			id: `${eventId}_2027-01-06`,
			eventId,
			occurrence: '2027-01-06',
			movedToDate: '2027-01-07',
			movedToTime: '18:00',
			skipped: false,
			deleted: false
		});
		expect(await error(put(owner, path('2027-01-05'), { skipped: true }))).toBe(
			'400 not_an_occurrence'
		);
		expect(await error(put(owner, path('2027-01-11'), {}))).toBe('400 no_change');
		expect(await error(put(owner, path('2027-01-11'), { movedToTime: '25:00' }))).toBe('400 time');
		expect(await error(put(owner, path('2027-01-11'), { skipped: 'yes' }))).toBe('400 invalid');
		expect(
			await error(put(owner, path('2027-01-11'), { skipped: true, eventId: crypto.randomUUID() }))
		).toBe('400 invalid');
		expect(
			await error(put(owner, `/api/overrides/${crypto.randomUUID()}_2027-01-11`, { skipped: true }))
		).toBe('404 unknown_event');
		expect(await error(put(owner, `/api/overrides/${eventId}`, { skipped: true }))).toBe(
			'400 invalid'
		);
		const once = crypto.randomUUID();
		await json(
			put(owner, `/api/events/${once}`, { kind: 'event', title: 'Zubar', startDate: '2027-01-04' })
		);
		expect(await error(put(owner, `/api/overrides/${once}_2027-01-04`, { skipped: true }))).toBe(
			'400 not_repeating'
		);
		const allDay = crypto.randomUUID();
		await json(
			put(owner, `/api/events/${allDay}`, { ...swimming(), startTime: null, endTime: null })
		);
		expect(
			await error(put(owner, `/api/overrides/${allDay}_2027-01-04`, { movedToTime: '10:00' }))
		).toBe('400 time_without_time');

		// "Vrati": the override goes; cancelling again brings the same record back.
		const restored = await json<Written<Override>>(del(owner, path('2027-01-06')));
		expect(restored.record.deleted).toBe(true);
		const cancelled = await json<Written<Override>>(
			put(owner, path('2027-01-06'), { skipped: true })
		);
		expect(cancelled.record).toMatchObject({
			skipped: true,
			movedToDate: null,
			movedToTime: null,
			deleted: false
		});
	});

	it('the rule no longer gives go when the event changes ("all"), in the same change', async () => {
		const { owner, partner } = await setUp();
		const eventId = crypto.randomUUID();
		await json(put(owner, `/api/events/${eventId}`, swimming()));
		for (const date of ['2027-01-04', '2027-01-06', '2027-01-11'])
			await json(put(owner, `/api/overrides/${eventId}_${date}`, { skipped: true }));
		const channel = await connect(partner);
		expect((await channel.next()).type).toBe('hello');
		// Mondays only: the Wednesday's override is an orphan.
		const changed = await json<Written>(
			put(owner, `/api/events/${eventId}`, { ...swimming(), repeat: { freq: 'weekly', days: [1] } })
		);
		const event = await channel.next();
		const orphan = await channel.next();
		expect(event).toMatchObject({ type: 'change', entity: 'events', op: 'upsert' });
		expect(orphan).toMatchObject({
			type: 'change',
			entity: 'overrides',
			op: 'delete',
			record: { id: `${eventId}_2027-01-06`, deleted: true }
		});
		expect(changed.rev).toBe(event.type === 'change' ? event.rev + 1 : 0);
		channel.socket.close(1000);
	});
});

describe('sync', () => {
	it('pages a long catch-up by rev, without splitting or repeating anything', async () => {
		const { owner } = await setUp();
		for (let i = 0; i < 7; i++)
			await json(
				put(owner, `/api/events/${crypto.randomUUID()}`, {
					kind: 'task',
					title: `T${i}`,
					startDate: '2027-01-15'
				})
			);
		const all = await sync(owner);
		expect(all.more).toBe(false);
		// The four members from the bootstrap, then the seven tasks.
		expect(all.records.map(({ entity }) => entity)).toEqual([
			...Array(4).fill('members'),
			...Array(7).fill('events')
		]);
		const revs = all.records.map(({ record }) => record.rev);
		expect(revs).toEqual([...revs].sort((a, b) => a - b));
		expect(all.rev).toBe(revs.at(-1));

		const pages: SyncPage[] = [];
		let since = 0;
		do {
			pages.push(await sync(owner, since, 3));
			since = pages.at(-1)!.rev;
		} while (pages.at(-1)!.more);
		expect(pages.map((page) => [page.records.length, page.more])).toEqual([
			[3, true],
			[3, true],
			[3, true],
			[2, false]
		]);
		expect(pages.flatMap((page) => page.records)).toEqual(all.records);
		expect(pages.at(-1)!.rev).toBe(all.rev);
		// Nothing new: an empty page at the same rev.
		expect(await sync(owner, all.rev)).toEqual({ records: [], rev: all.rev, more: false });
		for (const query of ['since=-1', 'since=x', 'limit=0', 'limit=501', 'since=1.5'])
			expect(await error(call(`/api/sync?${query}`, { browser: owner }))).toBe('400 invalid');
	});

	it('the state’s rev is the channel’s hello', async () => {
		const { owner } = await setUp();
		await json(put(owner, `/api/events/${crypto.randomUUID()}`, swimming()));
		const state = await json<State>(call('/api/state', { browser: owner }));
		const channel = await connect(owner);
		expect(await channel.next()).toEqual({ type: 'hello', rev: state.rev });
		// Three members, the partner’s first device (`hasDevice`), and the event.
		expect(state.rev).toBe(6);
		expect((await json<State>(call('/api/state'))).rev).toBeUndefined();
		channel.socket.close(1000);
	});
});

describe('the channel', () => {
	it('tells every connected app about every change, the sender’s too', async () => {
		const { owner, partner } = await setUp();
		const mine = await connect(owner);
		const theirs = await connect(partner);
		await mine.next();
		await theirs.next();
		const id = crypto.randomUUID();
		const { record, rev } = await json<Written>(put(owner, `/api/events/${id}`, swimming()));
		const expected = { type: 'change', entity: 'events', op: 'upsert', record, rev };
		expect(await theirs.next()).toEqual(expected);
		expect(await mine.next()).toEqual(expected);
		const gone = await json<Written>(del(partner, `/api/events/${id}`));
		expect(await mine.next()).toEqual({
			type: 'change',
			entity: 'events',
			op: 'delete',
			record: gone.record,
			rev: gone.rev
		});
		mine.socket.close(1000);
		theirs.socket.close(1000);
	});
});

describe('"Done" and "Snooze"', () => {
	it('are confirmations for everyone, once per id from the app', async () => {
		const { owner, partner, ivan } = await setUp();
		const eventId = crypto.randomUUID();
		await json(put(owner, `/api/events/${eventId}`, swimming()));
		const channel = await connect(owner);
		await channel.next();
		const id = crypto.randomUUID();
		const done = await json<Written<Confirmation>>(
			call(`/api/occurrences/${eventId}/2027-01-06/done`, {
				method: 'POST',
				browser: partner,
				body: { id }
			})
		);
		expect(done.record).toMatchObject({
			id,
			eventId,
			occurrence: '2027-01-06',
			state: 'done',
			until: null,
			byMember: ivan,
			deleted: false
		});
		expect(await channel.next()).toMatchObject({
			type: 'change',
			entity: 'confirmations',
			op: 'upsert',
			rev: done.rev
		});
		// The outbox sends it again: the same answer, nothing new.
		const again = await json<Written<Confirmation>>(
			call(`/api/occurrences/${eventId}/2027-01-06/done`, {
				method: 'POST',
				browser: partner,
				body: { id }
			})
		);
		expect(again).toEqual(done);
		expect(
			await error(
				call(`/api/occurrences/${eventId}/2027-01-11/done`, {
					method: 'POST',
					browser: partner,
					body: { id }
				})
			)
		).toBe('409 conflict');
		channel.socket.close(1000);
	});

	it('snooze for minutes of real time or until the same time tomorrow, and are checked', async () => {
		const { owner } = await setUp();
		const eventId = crypto.randomUUID();
		await json(put(owner, `/api/events/${eventId}`, swimming()));
		const snooze = (body: unknown, date = '2027-01-04', event = eventId) =>
			call(`/api/occurrences/${event}/${date}/snooze`, { method: 'POST', browser: owner, body });
		const before = Date.now();
		const ten = await json<Written<Confirmation>>(snooze({ id: crypto.randomUUID(), minutes: 10 }));
		expect(ten.record.state).toBe('snoozed');
		expect(ten.record.until! - ten.record.at).toBe(10 * 60_000);
		const tomorrow = await json<Written<Confirmation>>(
			snooze({ id: crypto.randomUUID(), minutes: 'tomorrow' })
		);
		const at = Temporal.Instant.fromEpochMilliseconds(tomorrow.record.at).toZonedDateTimeISO(
			'Europe/Zagreb'
		);
		const until = Temporal.Instant.fromEpochMilliseconds(tomorrow.record.until!).toZonedDateTimeISO(
			'Europe/Zagreb'
		);
		expect(until.toPlainDate().equals(at.toPlainDate().add({ days: 1 }))).toBe(true);
		expect(until.toPlainTime().toString().slice(0, 5)).toBe(
			at.toPlainTime().toString().slice(0, 5)
		);
		expect(ten.record.at).toBeGreaterThanOrEqual(before);
		for (const body of [
			{ id: crypto.randomUUID(), minutes: 0 },
			{ id: crypto.randomUUID(), minutes: 1441 },
			{ id: crypto.randomUUID() },
			{ minutes: 10 }
		])
			expect(await error(snooze(body)), JSON.stringify(body)).toBe('400 invalid');
		expect(await error(snooze({ id: crypto.randomUUID(), minutes: 10 }, '2027-01-05'))).toBe(
			'400 not_an_occurrence'
		);
		expect(await error(snooze({ id: crypto.randomUUID(), minutes: 10 }, '2027-13-01'))).toBe(
			'400 invalid'
		);
		expect(
			await error(
				snooze({ id: crypto.randomUUID(), minutes: 10 }, '2027-01-04', crypto.randomUUID())
			)
		).toBe('404 unknown_event');
		await json(del(owner, `/api/events/${eventId}`));
		expect(await error(snooze({ id: crypto.randomUUID(), minutes: 10 }))).toBe('404 unknown_event');
		// A one-off event's occurrence is its date.
		const once = crypto.randomUUID();
		await json(
			put(owner, `/api/events/${once}`, { kind: 'task', title: 'Rok', startDate: '2027-01-15' })
		);
		expect(
			(await snooze({ id: crypto.randomUUID(), minutes: 60 }, '2027-01-15', once)).status
		).toBe(200);
		expect(await error(snooze({ id: crypto.randomUUID(), minutes: 60 }, '2027-01-16', once))).toBe(
			'400 not_an_occurrence'
		);
		const confirmations = (await sync(owner)).records.filter(
			({ entity }) => entity === 'confirmations'
		);
		expect(confirmations).toHaveLength(3);
	});
});

describe('"this and following"', () => {
	it('ends the series and starts the new one in one change, and changes nothing sent again', async () => {
		const { owner } = await setUp();
		const eventId = crypto.randomUUID();
		await json(
			put(owner, `/api/events/${eventId}`, {
				...swimming(),
				repeat: { freq: 'weekly', days: [1, 3], count: 10 }
			})
		);
		await json(put(owner, `/api/overrides/${eventId}_2027-01-13`, { skipped: true }));
		await json(put(owner, `/api/overrides/${eventId}_2027-01-04`, { skipped: true }));
		const nextId = crypto.randomUUID();
		const body = {
			from: '2027-01-11',
			next: {
				...swimming(),
				id: nextId,
				startDate: '2027-01-11',
				startTime: '18:00',
				endTime: '19:00',
				repeat: { freq: 'weekly', days: [1, 3], count: 10 }
			}
		};
		const before = (await sync(owner)).rev;
		const split = await json<{
			records: Array<{ entity: string; record: CalendarEvent }>;
			rev: number;
		}>(call(`/api/events/${eventId}/split`, { method: 'POST', browser: owner, body }));
		const [old, next] = split.records.map(({ record }) => record);
		expect(old!.repeat).toMatchObject({ until: '2027-01-10', count: null });
		expect(next!.repeat).toMatchObject({ count: 8 }); // 10 less the 4th and the 6th
		expect(next!.startTime).toBe('18:00');
		const changed = (await sync(owner, before)).records.map(
			({ entity, record }) => `${entity} ${record.id} ${record.deleted}`
		);
		expect(changed).toEqual([
			`events ${eventId} false`,
			`overrides ${eventId}_2027-01-13 true`,
			`events ${nextId} false`,
			`overrides ${nextId}_2027-01-13 false`
		]);
		const again = await json<{ rev: number }>(
			call(`/api/events/${eventId}/split`, { method: 'POST', browser: owner, body })
		);
		expect(again.rev).toBe(split.rev);
		expect(
			await error(
				call(`/api/events/${eventId}/split`, {
					method: 'POST',
					browser: owner,
					body: {
						...body,
						from: '2027-01-12',
						next: {
							...body.next,
							id: crypto.randomUUID(),
							startDate: '2027-01-12',
							repeat: { freq: 'weekly', days: [2] }
						}
					}
				})
			)
		).toBe('400 not_an_occurrence');
		expect(
			await error(
				call(`/api/events/${eventId}/split`, {
					method: 'POST',
					browser: owner,
					body: {
						...body,
						next: { ...body.next, id: crypto.randomUUID(), startDate: '2027-01-13' }
					}
				})
			)
		).toBe('400 start_not_from');
	});
});

describe('members', () => {
	it('are deleted as tombstones, but not while a phone is signed in as them', async () => {
		const { owner, ivan, ema } = await setUp();
		expect(await error(del(owner, `/api/members/${ivan}`))).toBe('409 member_has_devices');
		const gone = await json<Written>(del(owner, `/api/members/${ema}`));
		expect(gone.record).toMatchObject({ id: ema, deleted: true });
		const { members } = await json<{ members: Array<{ id: string }> }>(
			call('/api/members', { browser: owner })
		);
		expect(members.map(({ id }) => id)).not.toContain(ema);
		expect(
			await error(put(owner, `/api/members/${ema}`, { name: 'Ema', color: 'blue', glyph: 'E' }))
		).toBe('410 deleted');
		// An event may still name her: made offline before she was removed.
		expect((await put(owner, `/api/events/${crypto.randomUUID()}`, swimming([ema]))).status).toBe(
			200
		);
	});
});

describe('export', () => {
	it('has every table but no secret, hash or push subscription', async () => {
		const { owner, me, ema } = await setUp();
		const eventId = crypto.randomUUID();
		await json(put(owner, `/api/events/${eventId}`, swimming([ema])));
		await json(put(owner, `/api/overrides/${eventId}_2027-01-06`, { skipped: true }));
		await json(
			call(`/api/occurrences/${eventId}/2027-01-04/done`, {
				method: 'POST',
				browser: owner,
				body: { id: crypto.randomUUID() }
			})
		);
		const secrets = await inObject((_instance, sql) => {
			sql.exec(
				"INSERT INTO push_subscriptions (device_id, endpoint, p256dh, auth) VALUES (?, 'https://fcm.googleapis.com/fcm/send/secret-endpoint', 'p256dh-secret', 'auth-secret')",
				me.deviceId
			);
			return [
				...sql
					.exec<{ h: string }>('SELECT token_hash AS h FROM devices')
					.toArray()
					.map(({ h }) => h),
				'secret-endpoint',
				'p256dh-secret',
				'auth-secret'
			];
		});
		const response = await call('/api/export', { browser: owner });
		expect(response.headers.get('Content-Disposition')).toContain('attachment');
		const text = await response.text();
		for (const secret of [...secrets, owner.cookie!.slice('hb_session='.length), SETUP_CODE])
			expect(text.includes(secret), secret.slice(0, 6)).toBe(false);
		const body = JSON.parse(text) as {
			version: number;
			rev: number;
			tables: Record<string, Array<Record<string, unknown>>>;
		};
		expect(Object.keys(body.tables).sort()).toEqual(
			[
				'attempts',
				'confirmations',
				'devices',
				'event_members',
				'events',
				'list_items',
				'lists',
				'members',
				'meta',
				'overrides'
			].sort()
		);
		expect(body.tables.devices![0]).not.toHaveProperty('token_hash');
		expect(body.tables.events).toHaveLength(1);
		expect(body.tables.event_members).toEqual([{ event_id: eventId, member_id: ema, sort: 0 }]);
		expect(body.tables.overrides).toHaveLength(1);
		expect(body.tables.confirmations).toHaveLength(1);
		expect(body.tables.members).toHaveLength(4);
	});
});

describe('what a change costs', () => {
	it('an event edit writes at most 30 rows (cursors’ rowsWritten)', async () => {
		const { owner, ana, ivan, ema, marko } = await setUp();
		const eventId = crypto.randomUUID();
		const measure = async (run: () => Promise<unknown>) => {
			await inObject((instance) => void (instance.rowsWritten = 0));
			await run();
			return inObject((instance) => instance.rowsWritten);
		};
		const created = await measure(() =>
			json(put(owner, `/api/events/${eventId}`, swimming([ema, marko])))
		);
		for (const date of ['2027-01-06', '2027-01-13', '2027-01-20'])
			await json(put(owner, `/api/overrides/${eventId}_${date}`, { skipped: true }));
		const title = await measure(() =>
			json(put(owner, `/api/events/${eventId}`, { ...swimming([ema, marko]), title: 'Bazen' }))
		);
		const people = await measure(() =>
			json(
				put(owner, `/api/events/${eventId}`, {
					...swimming([marko, ana, ivan]),
					title: 'Bazen',
					lead: ana
				})
			)
		);
		// Mondays only: the three Wednesday overrides are tombstoned in the same change.
		const rule = await measure(() =>
			json(
				put(owner, `/api/events/${eventId}`, {
					...swimming([marko, ana, ivan]),
					title: 'Bazen',
					lead: ana,
					repeat: { freq: 'weekly', days: [1] }
				})
			)
		);
		const same = await measure(() =>
			json(
				put(owner, `/api/events/${eventId}`, {
					...swimming([marko, ana, ivan]),
					title: 'Bazen',
					lead: ana,
					repeat: { freq: 'weekly', days: [1] }
				})
			)
		);
		const removed = await measure(() => json(del(owner, `/api/events/${eventId}`)));
		console.log(
			`rows written: create with 2 members ${created}, title ${title}, members ${people}, rule + 3 orphans ${rule}, repeated ${same}, delete ${removed}`
		);
		for (const rows of [created, title, people, rule, removed])
			expect(rows).toBeLessThanOrEqual(30);
		expect(title).toBeGreaterThan(0);
		// Only the reminders' watermark (`settle` in family.ts), which every change moves.
		expect(same).toBe(1);
	});
});
