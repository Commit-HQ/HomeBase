// Reminders as phones get them: the real Durable Object, its database and its alarm,
// with a clock the test moves from alarm to alarm and a push service that opens what it's sent. The days are in
// 2035, so workerd's own clock never fires an alarm meanwhile.

import { reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, describe, expect, it } from 'vitest';
import type { MemberInput, MemberRecord, SyncPage, Ticket } from '#lib/api.ts';
import type { EventFields } from '#lib/calendar';
import { readPayload, type PushPayload } from '#lib/push.ts';
import { fromEpochMs, toEpochMs } from '#lib/time';
import { pushGroup, pushRetries, type Family } from './family.ts';
import { newDevice, readPush, type TestDevice } from './testing.ts';

const origin = 'https://homebase.example';
const family = () => env.FAMILY.get(env.FAMILY.idFromName('family'));

afterEach(() => reset());

/** A browser: its session, and its push subscription if it has one. */
interface Phone {
	member: string;
	cookie: string;
	device?: TestDevice;
}

interface Arrived {
	at: number;
	to: string;
	payload: PushPayload;
	headers: Record<string, string>;
}

async function call(path: string, method = 'GET', body?: unknown, cookie?: string) {
	const response = await exports.default.fetch(`${origin}${path}`, {
		method,
		headers: {
			Origin: origin,
			...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
			...(cookie ? { Cookie: cookie } : {})
		},
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	expect(
		response.ok,
		`${method} ${path}: ${response.ok ? '' : `${response.status} ${await response.clone().text()}`}`
	).toBe(true);
	return response;
}

/** A family whose clock the test holds. Ana and Marko have phones with notifications; Ema is a child. */
class World {
	time = 0;
	phones: Phone[] = [];
	arrived: Arrived[] = [];
	/** What the push service answers, by endpoint. */
	answer: (endpoint: string) => number = () => 201;
	ids: Record<string, string> = {};

	static async start(at: string, names = ['Ana', 'Marko', 'Ema'], adults = 2) {
		const world = new World();
		world.time = local(at);
		const members = names.map((name): MemberInput => {
			const id = crypto.randomUUID();
			world.ids[name] = id;
			return { id, name, color: 'blue', glyph: name[0]! };
		});
		for (const [i, { name }] of members.slice(0, adults).entries())
			await world.addPhone(name, i === 0 ? members : undefined);
		await world.inside(async (instance, state) => {
			instance.clock = () => world.time;
			// The endpoint tells whose phone it is; the body is read once the object is left.
			instance.fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
				const headers = Object.fromEntries(new Headers(init?.headers));
				const body = [...new Uint8Array(init!.body as Uint8Array<ArrayBuffer>)];
				world.raw.push({ at: world.time, endpoint: String(input), headers, body });
				return new Response(null, { status: world.answer(String(input)) });
			}) as typeof fetch;
			// The family has been running since just now, in the test's time.
			state.storage.sql.exec("DELETE FROM meta WHERE key = 'reminded'");
			await (instance as unknown as { schedule(): Promise<void> }).schedule();
		});
		return world;
	}

	/** How many of `raw` the test has seen. */
	private seen = 0;
	private raw: { at: number; endpoint: string; headers: Record<string, string>; body: number[] }[] =
		[];

	inside<T>(run: (instance: Family, state: DurableObjectState) => T | Promise<T>) {
		return runInDurableObject(family(), run);
	}

	async addPhone(name: string, members?: MemberInput[], notifications = true) {
		const { ticket } = (await (
			await call('/api/setup', 'POST', { code: 'K7QM-2XR0-9TP1' })
		).json()) as Ticket;
		const claimed = await call('/api/join/claim', 'POST', {
			ticket,
			memberId: this.ids[name],
			...(members ? { members } : {}),
			device: 'android'
		});
		const cookie = /^hb_session=[^;]*/.exec(claimed.headers.getSetCookie()[0]!)![0];
		const phone: Phone = { member: name, cookie };
		if (notifications) {
			const device = await newDevice();
			const { endpoint, p256dh, auth } = device;
			await call('/api/push', 'PUT', { endpoint, p256dh, auth }, cookie);
			phone.device = device;
		}
		this.phones.push(phone);
		return phone;
	}

	/** Writes as Ana's phone. */
	async put(path: string, body: unknown) {
		return (await call(path, 'PUT', body, this.phones[0]!.cookie)).json();
	}

	async add(fields: Partial<EventFields> & { people?: string[]; leader?: string }) {
		const id = crypto.randomUUID();
		const { people = [], leader, ...rest } = fields;
		await this.put(`/api/events/${id}`, {
			kind: 'event',
			...rest,
			members: people.map((name) => this.ids[name]),
			lead: leader ? this.ids[leader] : null
		});
		return id;
	}

	async say(event: string, day: string, action: 'done' | 'snooze', minutes?: number | 'tomorrow') {
		const id = crypto.randomUUID();
		await call(
			`/api/occurrences/${event}/${day}/${action}`,
			'POST',
			{ id, ...(minutes ? { minutes } : {}) },
			this.phones[1]!.cookie
		);
		return id;
	}

	/** The alarm goes off now. */
	fire() {
		return this.inside((instance) => instance.alarm());
	}

	alarm() {
		return this.inside((_instance, state) => state.storage.getAlarm());
	}

	/** Lives until a time, alarm by alarm, and returns what arrived meanwhile. */
	async until(at: string) {
		const end = local(at);
		for (let alarms = 0; ; alarms++) {
			expect(alarms, 'alarms keep coming').toBeLessThan(500);
			const next = await this.alarm();
			expect(next, 'an alarm is always set').not.toBeNull();
			if (next! > end) break;
			this.time = Math.max(this.time, next!);
			await this.fire();
		}
		this.time = end;
		const arrived: Arrived[] = [];
		const fresh = this.raw.slice(this.seen);
		this.seen = this.raw.length;
		for (const { at, endpoint, headers, body } of fresh) {
			const phone = this.phones.find(({ device }) => device?.endpoint === endpoint)!;
			arrived.push({
				at,
				to: phone.member,
				payload: JSON.parse(await readPush(phone.device!, new Uint8Array(body))) as PushPayload,
				headers
			});
		}
		return arrived;
	}
}

const local = (at: string) => toEpochMs(at.slice(0, 10), at.slice(11));
const clock = (ms: number) => fromEpochMs(ms).toPlainDateTime().toString().slice(0, 16);
/** "15:40 Ana Leave in 1 h: Dentist", in the order they arrived. */
const lines = (arrived: Arrived[]) =>
	arrived.map(({ at, to, payload }) => `${clock(at).slice(11)} ${to} ${payload.title}`).toSorted();
const to = (name: string, arrived: Arrived[]) => arrived.filter((item) => item.to === name);

// 2035-01-15 is a Monday.
const day = '2035-01-15';
const dentist = {
	title: 'Zubar',
	startDate: day,
	startTime: '17:00',
	endTime: '18:00',
	travelMin: 20,
	people: ['Ema'],
	leader: 'Marko'
};

describe('a reminder', () => {
	it('reaches whoever leads, an hour before leaving, and exactly three times more', async () => {
		const world = await World.start(`${day}T09:00`);
		await world.add(dentist);
		const arrived = await world.until(`${day}T19:59`);
		expect(lines(arrived)).toEqual([
			'15:40 Marko Kreni za 1 h: Zubar · Ema',
			'15:50 Marko Kreni za 50 min: Zubar · Ema',
			'16:00 Marko Kreni za 40 min: Zubar · Ema',
			'16:10 Marko Kreni za 30 min: Zubar · Ema'
		]);
	});

	it('comes at exactly the time chosen, weeks ahead too, and again until someone answers', async () => {
		const world = await World.start(`${day}T09:00`);
		await world.add({ ...dentist, remind: { days: 0, time: '13:45' } });
		const trip = await world.add({
			title: 'Put',
			startDate: '2035-02-20',
			people: ['Marko'],
			remind: { days: 36, time: '14:20' }
		});
		const arrived = await world.until(`${day}T14:25`);
		expect(arrived.map(({ at }) => clock(at).slice(11))).toEqual([
			'13:45',
			'13:55',
			'14:05',
			'14:15',
			'14:20'
		]);
		expect(arrived.at(-1)!.payload).toMatchObject({ eventId: trip });
		await world.say(trip, '2035-02-20', 'done');
		expect(await world.until(`${day}T19:59`)).toEqual([]);
	});

	it('says where it opens, what it’s about and how it’s answered', async () => {
		const world = await World.start(`${day}T09:00`);
		const id = await world.add({ ...dentist, firstStep: 'uzmi knjižicu' });
		const [first] = await world.until(`${day}T15:45`);
		expect(first!.payload).toEqual({
			title: 'Kreni za 1 h: Zubar · Ema',
			body: 'U 17:00 · vodi Marko\nPrvi korak: uzmi knjižicu',
			tag: `${id}_${day}`,
			url: `/?potvrdi=${id}/${day}`,
			eventId: id,
			occurrence: day,
			at: local(`${day}T15:40`),
			actions: [
				{ action: 'done', title: 'Gotovo' },
				{ action: 'snooze', title: 'Odgodi 10 min' }
			]
		});
		expect(first!.headers).toMatchObject({ ttl: '3600', urgency: 'high' });
		expect(first!.headers.topic).toMatch(/^[\w-]{1,32}$/);
	});

	it('is written in the language of each device, as are its buttons and the reviews', async () => {
		const world = await World.start(`${day}T09:00`);
		await call('/api/language', 'PUT', { language: 'en' }, world.phones[0]!.cookie);
		await world.add({ ...dentist, people: ['Ana', 'Marko'], firstStep: 'uzmi knjižicu' });
		await world.add({ kind: 'task', title: 'Porez', startDate: '2035-01-16' });
		await world.add({ title: 'Kino', startDate: '2035-01-16', startTime: '20:00' });
		const arrived = await world.until(`${day}T20:30`);
		const [english] = to('Ana', arrived);
		expect(english!.payload).toMatchObject({
			title: 'Leave in 1 h: Zubar · Ana and Marko',
			body: 'At 17:00 · Marko leads\nFirst step: uzmi knjižicu',
			actions: [
				{ action: 'done', title: 'Done' },
				{ action: 'snooze', title: 'Snooze 10 min' }
			]
		});
		expect(to('Marko', arrived)[0]!.payload.title).toBe('Kreni za 1 h: Zubar · Ana i Marko');
		const review = (name: string) => to(name, arrived).at(-1)!.payload;
		expect(review('Ana')).toMatchObject({ title: 'Tomorrow: 2 things, the first at 20:00' });
		expect(review('Ana').body).toContain('Porez — due');
		expect(review('Marko').body).toContain('Porez — rok');
	});

	it('goes to every adult when nobody leads a child, or nobody is named', async () => {
		const world = await World.start(`${day}T09:00`);
		await world.add({ title: 'Liječnik', startDate: day, startTime: '12:00', people: ['Ema'] });
		await world.add({ title: 'Majstor', startDate: day, startTime: '14:00', profile: 'tiho' });
		expect(lines(await world.until(`${day}T19:00`))).toEqual([
			'11:00 Ana Za 1 h: Liječnik · Ema',
			'11:00 Marko Za 1 h: Liječnik · Ema',
			'11:10 Ana Za 50 min: Liječnik · Ema',
			'11:10 Marko Za 50 min: Liječnik · Ema',
			'11:20 Ana Za 40 min: Liječnik · Ema',
			'11:20 Marko Za 40 min: Liječnik · Ema',
			'11:30 Ana Za 30 min: Liječnik · Ema',
			'11:30 Marko Za 30 min: Liječnik · Ema',
			'14:00 Ana Počelo u 14:00: Majstor',
			'14:00 Marko Počelo u 14:00: Majstor'
		]);
	});

	it('stops for everyone once someone taps Done, and comes back if it’s undone', async () => {
		const world = await World.start(`${day}T09:00`);
		const id = await world.add({ ...dentist, people: ['Ana', 'Marko'], leader: undefined });
		expect(await world.until(`${day}T15:45`)).toHaveLength(2);
		const done = await world.say(id, day, 'done');
		expect(await world.until(`${day}T16:05`)).toEqual([]);
		await call(`/api/confirmations/${done}`, 'DELETE', undefined, world.phones[0]!.cookie);
		expect(lines(await world.until(`${day}T19:00`))).toEqual([
			'16:10 Ana Kreni za 30 min: Zubar · Ana i Marko',
			'16:10 Marko Kreni za 30 min: Zubar · Ana i Marko'
		]);
	});

	it('comes back after a snooze, then repeats from there', async () => {
		const world = await World.start(`${day}T09:00`);
		const id = await world.add(dentist);
		await world.until(`${day}T15:41`);
		await world.say(id, day, 'snooze', 10);
		expect(lines(await world.until(`${day}T19:00`))).toEqual([
			'15:51 Marko Kreni za 49 min: Zubar · Ema',
			'16:01 Marko Kreni za 39 min: Zubar · Ema',
			'16:11 Marko Kreni za 29 min: Zubar · Ema',
			'16:21 Marko Kreni za 19 min: Zubar · Ema'
		]);
	});

	it('of a deadline can be put off to tomorrow, day after day', async () => {
		const world = await World.start(`${day}T07:45`);
		const id = await world.add({ kind: 'task', title: 'Registracija auta', startDate: day });
		expect(lines(to('Ana', await world.until(`${day}T08:05`)))).toEqual([
			'08:00 Ana Registracija auta — rok danas'
		]);
		await world.say(id, day, 'snooze', 'tomorrow');
		expect(await world.until('2035-01-16T08:00')).toEqual([]);
		for (const date of ['2035-01-16', '2035-01-17', '2035-01-18', '2035-01-19', '2035-01-20']) {
			const [first] = to('Ana', await world.until(`${date}T08:06`));
			expect(first!.payload.title).toBe(
				date === '2035-01-16'
					? 'Registracija auta — rok bio jučer'
					: 'Registracija auta — rok bio 15. 1.'
			);
			await world.say(id, day, 'snooze', 'tomorrow');
		}
		// Moving on without an answer: three more times, then no more.
		expect(to('Ana', await world.until('2035-01-25T12:00'))).toHaveLength(4);
	});

	it('asks for an answer only once it’s time', async () => {
		const world = await World.start('2035-01-11T12:00');
		await world.add({
			title: 'Let za Split',
			startDate: day,
			startTime: '10:00',
			profile: 'uporno',
			people: ['Ana']
		});
		const arrived = await world.until(`${day}T19:00`);
		expect(
			arrived.map(({ at, payload }) => [
				clock(at),
				payload.title,
				payload.body,
				payload.actions?.length ?? 0
			])
		).toEqual([
			['2035-01-12T09:00', 'Za 3 dana: Let za Split · Ana', 'Ponedjeljak, 15. siječnja u 10:00', 0],
			[
				'2035-01-13T09:00',
				'Prekosutra: Let za Split · Ana',
				'Ponedjeljak, 15. siječnja u 10:00',
				0
			],
			['2035-01-14T09:00', 'Sutra: Let za Split · Ana', 'Ponedjeljak, 15. siječnja u 10:00', 0],
			// The evening before is the review's.
			['2035-01-14T20:00', 'Sutra: Let za Split · Ana u 10:00', undefined, 0],
			['2035-01-15T07:30', 'Danas: Let za Split · Ana u 10:00', undefined, 0],
			['2035-01-15T08:00', 'Za 2 h: Let za Split · Ana', 'U 10:00', 0],
			['2035-01-15T09:30', 'Za 30 min: Let za Split · Ana', 'U 10:00', 2],
			['2035-01-15T09:40', 'Za 20 min: Let za Split · Ana', 'U 10:00', 2],
			['2035-01-15T09:50', 'Za 10 min: Let za Split · Ana', 'U 10:00', 2],
			['2035-01-15T10:00', 'Počelo u 10:00: Let za Split · Ana', 'U 10:00', 2]
		]);
	});
});

describe('an edit', () => {
	it('moves the reminder, and deleting ends it', async () => {
		const world = await World.start(`${day}T09:00`);
		const { people: _people, leader: _leader, ...fields } = dentist;
		const id = await world.add(dentist);
		const members = [world.ids.Ema];
		const lead = world.ids.Marko;
		await world.put(`/api/events/${id}`, {
			kind: 'event',
			...fields,
			startTime: '12:00',
			endTime: null,
			members,
			lead
		});
		expect(lines(await world.until(`${day}T10:45`))).toEqual([
			'10:40 Marko Kreni za 1 h: Zubar · Ema'
		]);
		await call(`/api/events/${id}`, 'DELETE', undefined, world.phones[0]!.cookie);
		expect(await world.until(`${day}T19:00`)).toEqual([]);
	});

	it('of one occurrence moves or cancels only its reminder', async () => {
		const world = await World.start(`${day}T07:45`);
		const id = await world.add({
			title: 'Trening',
			startDate: day,
			startTime: '18:00',
			people: ['Ana'],
			profile: 'tiho',
			repeat: { freq: 'daily', interval: 1, until: null, count: null }
		});
		await world.put(`/api/overrides/${id}_2035-01-15`, { movedToTime: '12:00' });
		await world.put(`/api/overrides/${id}_2035-01-16`, { skipped: true });
		await world.put(`/api/overrides/${id}_2035-01-17`, { movedToDate: '2035-01-18' });
		const members = world.ids.Ana!;
		await world.put(`/api/members/${members}`, {
			name: 'Ana',
			color: 'blue',
			glyph: 'A',
			morning: false,
			evening: false
		});
		const arrived = await world.until('2035-01-19T12:00');
		expect(arrived.map(({ at }) => clock(at))).toEqual([
			'2035-01-15T12:00',
			'2035-01-18T18:00',
			'2035-01-18T18:00'
		]);
	});

	it('made too late for the reminder still reminds', async () => {
		const world = await World.start(`${day}T16:35`);
		await world.add({ title: 'Kolač', startDate: day, startTime: '17:00', people: ['Ana'] });
		expect(lines(await world.until(`${day}T19:00`))).toEqual([
			'16:50 Ana Za 10 min: Kolač · Ana',
			'17:00 Ana Počelo u 17:00: Kolač · Ana',
			'17:10 Ana Počelo u 17:00: Kolač · Ana',
			'17:20 Ana Počelo u 17:00: Kolač · Ana'
		]);
	});

	it('of something already past, or its earlier reminders, sends nothing at once', async () => {
		const world = await World.start(`${day}T10:00`);
		await world.add({ title: 'Jučer', startDate: '2035-01-14', startTime: '17:00' });
		await world.add({ title: 'Jutros', startDate: day, startTime: '09:00' });
		await world.add({
			title: 'Let',
			startDate: '2035-01-16',
			startTime: '17:00',
			profile: 'uporno'
		});
		expect(await world.until(`${day}T19:59`)).toEqual([]);
	});
});

describe('the reviews', () => {
	const settings = async (world: World, name: string, fields: object) =>
		world.put(`/api/members/${world.ids[name]}`, {
			name,
			color: 'blue',
			glyph: name[0],
			...fields
		});

	it('say each adult’s day in the morning, and tomorrow in the evening, once', async () => {
		const world = await World.start(`${day}T06:00`);
		const quiet = { profile: 'tiho' as const, startDate: day };
		await world.add({
			...quiet,
			title: 'Vrtić',
			startTime: '09:00',
			people: ['Ema'],
			leader: 'Marko'
		});
		await world.add({ ...quiet, title: 'Zubar', startTime: '17:00', people: ['Ema'] });
		await world.add({ ...quiet, title: 'Vrtić plaćanje', kind: 'task', people: ['Ana'] });
		await world.add({ ...dentist, title: 'Kontrola', startDate: '2035-01-16', profile: 'obicno' });
		const morning = (await world.until(`${day}T07:31`)).map(({ to, payload }) => ({
			to,
			...payload
		}));
		expect(morning).toEqual([
			{
				to: 'Ana',
				title: 'Danas 2 stvari, prva u 17:00',
				body: '17:00 Zubar · Ema\nVrtić plaćanje · Ana — rok',
				tag: 'morning',
				url: `/dan?d=${day}`,
				at: local(`${day}T07:30`)
			},
			{
				to: 'Marko',
				title: 'Danas 2 stvari, prva u 9:00',
				body: '9:00 Vrtić · Ema\n17:00 Zubar · Ema',
				tag: 'morning',
				url: `/dan?d=${day}`,
				at: local(`${day}T07:30`)
			}
		]);
		await world.until(`${day}T19:59`);
		// The evening before is said once, by the review.
		const evening = await world.until(`${day}T23:59`);
		expect(evening.map(({ to, payload }) => [to, payload.title, payload.body])).toEqual([
			['Marko', 'Sutra: Kontrola · Ema u 17:00', 'Vodi Marko']
		]);
	});

	it('say nothing on an empty day', async () => {
		const world = await World.start(`${day}T06:00`);
		expect(await world.until('2035-01-20T06:00')).toEqual([]);
		// The object still wakes only for the two reviews a day.
		expect(await world.alarm()).toBe(local('2035-01-20T07:30'));
	});

	it('are each person’s to turn off, and an app that doesn’t know them changes nothing', async () => {
		const world = await World.start('2035-01-14T12:00');
		await world.add({ title: 'Ručak', startDate: day, startTime: '13:00', profile: 'tiho' });
		await settings(world, 'Ana', { evening: false });
		await settings(world, 'Marko', { morning: false });
		// As 0.3.0 writes a member.
		await settings(world, 'Ana', { name: 'Ana' });
		expect(lines(await world.until(`${day}T12:00`))).toEqual([
			'07:30 Ana Danas: Ručak u 13:00',
			'20:00 Marko Sutra: Ručak u 13:00'
		]);
		const { records } = (await (
			await call('/api/sync?since=0', 'GET', undefined, world.phones[0]!.cookie)
		).json()) as SyncPage;
		const [ana] = records.flatMap((change) =>
			change.entity === 'members' && change.record.id === world.ids.Ana
				? [change.record as MemberRecord]
				: []
		);
		expect(ana).toMatchObject({ morning: true, evening: false, hasDevice: true });
	});

	it('list five things at most', async () => {
		const world = await World.start(`${day}T06:00`);
		for (let hour = 10; hour < 17; hour++)
			await world.add({
				title: `Stvar ${hour}`,
				startDate: day,
				startTime: `${hour}:00`,
				people: ['Ana'],
				profile: 'tiho'
			});
		const [first] = await world.until(`${day}T08:00`);
		expect(first!.payload.title).toBe('Danas 7 stvari, prva u 10:00');
		expect(first!.payload.body!.split('\n')).toEqual([
			'10:00 Stvar 10 · Ana',
			'11:00 Stvar 11 · Ana',
			'12:00 Stvar 12 · Ana',
			'13:00 Stvar 13 · Ana',
			'i još 3'
		]);
	});
});

describe('the nights the clocks change', () => {
	it.each([
		['spring', '2035-03-24', '2035-03-25', '2035-03-26'],
		['autumn', '2035-10-27', '2035-10-28', '2035-10-29']
	])('keep the wall clock, in %s', async (_name, before, sunday, after) => {
		const world = await World.start(`${before}T12:00`);
		await world.add({
			title: 'Lijek',
			startDate: before,
			startTime: '18:00',
			people: ['Ana'],
			profile: 'tiho',
			repeat: { freq: 'daily', interval: 1, until: null, count: null }
		});
		const arrived = await world.until(`${after}T19:00`);
		expect(arrived.map(({ at }) => clock(at))).toEqual([
			`${before}T18:00`,
			`${before}T20:00`,
			`${sunday}T07:30`,
			`${sunday}T18:00`,
			`${sunday}T20:00`,
			`${after}T07:30`,
			`${after}T18:00`
		]);
	});
});

describe('delivery', () => {
	it('tries a busy push service again, three times, and never a refused one', async () => {
		const world = await World.start(`${day}T09:00`);
		await world.add({
			title: 'Banka',
			startDate: day,
			startTime: '12:00',
			people: ['Ana'],
			profile: 'tiho'
		});
		world.answer = () => 503;
		expect((await world.until(`${day}T13:00`)).map(({ at }) => clock(at).slice(11))).toEqual([
			'12:00',
			'12:01',
			'12:02',
			'12:03'
		]);
		expect(pushRetries).toBe(3);
		await world.add({
			title: 'Pošta',
			startDate: day,
			startTime: '14:00',
			people: ['Ana'],
			profile: 'tiho'
		});
		world.answer = () => 400;
		expect(await world.until(`${day}T15:00`)).toHaveLength(1);
		expect(
			await world.inside((_i, state) => state.storage.sql.exec('SELECT * FROM pushes').toArray())
		).toEqual([]);
	});

	it('isn’t retried once it’s answered, and forgets a phone that’s gone', async () => {
		const world = await World.start(`${day}T09:00`);
		const id = await world.add({ ...dentist, people: ['Ana'], leader: undefined });
		world.answer = () => 503;
		expect(await world.until(`${day}T15:40`)).toHaveLength(1);
		await world.say(id, day, 'done');
		expect(await world.until(`${day}T16:30`)).toEqual([]);

		world.answer = () => 410;
		await world.add({
			title: 'Trgovina',
			startDate: day,
			startTime: '18:00',
			people: ['Ana'],
			profile: 'tiho'
		});
		expect(await world.until(`${day}T19:00`)).toHaveLength(1);
		expect(
			await world.inside((_i, state) =>
				state.storage.sql.exec('SELECT COUNT(*) AS n FROM push_subscriptions').one()
			)
		).toEqual({ n: 1 });
	});

	it('after hours without an alarm says only the last of each, and nothing that’s over', async () => {
		const world = await World.start(`${day}T09:00`);
		await world.add({ title: 'Prošlo', startDate: day, startTime: '11:00', people: ['Ana'] });
		await world.add({ title: 'Uskoro', startDate: day, startTime: '14:30', people: ['Ana'] });
		// The platform was away from 9:00 to 14:05.
		world.time = local(`${day}T14:05`);
		await world.fire();
		expect(lines(await world.until(`${day}T19:00`))).toEqual(['14:05 Ana Za 25 min: Uskoro · Ana']);
	});

	it('sets the next alarm even after an error, and loses no reminder to it', async () => {
		const world = await World.start(`${day}T09:00`);
		await world.add({ title: 'Banka', startDate: day, startTime: '12:00', people: ['Ana'] });
		await world.inside(async (instance) => {
			const broken = instance as unknown as { compose(): void };
			const { compose } = broken;
			broken.compose = () => {
				broken.compose = compose;
				throw new Error('for the test');
			};
			world.time = local(`${day}T11:00`);
			await instance.alarm();
		});
		expect(await world.alarm()).toBe(local(`${day}T11:05`));
		expect(lines(await world.until(`${day}T11:06`))).toEqual(['11:05 Ana Za 55 min: Banka · Ana']);
	});

	it('still has the reminder to send when something is written before the retry', async () => {
		const world = await World.start(`${day}T09:00`);
		await world.add({
			title: 'Banka',
			startDate: day,
			startTime: '12:00',
			people: ['Ana'],
			profile: 'tiho'
		});
		await world.inside(async (instance) => {
			const broken = instance as unknown as { compose(): void };
			const { compose } = broken;
			broken.compose = () => {
				broken.compose = compose;
				throw new Error('for the test');
			};
			world.time = local(`${day}T12:00`);
			await instance.alarm();
		});
		// A thing ticked off a list doesn't move the alarm, and mustn't count the reminder as sent.
		world.time = local(`${day}T12:02`);
		await world.put(`/api/lists/${crypto.randomUUID()}`, { name: 'Kupovina' });
		expect(await world.alarm()).toBe(local(`${day}T12:05`));
		expect(lines(await world.until(`${day}T19:00`))).toEqual([
			'12:05 Ana Počelo u 12:00: Banka · Ana'
		]);
		// And once it has caught up, the past is past again: an undone Done brings nothing back.
		world.time = local(`${day}T19:01`);
		await world.put(`/api/lists/${crypto.randomUUID()}`, { name: 'Ljekarna' });
		expect(
			await world.inside((_i, state) =>
				state.storage.sql.exec("SELECT value FROM meta WHERE key = 'reminded'").one()
			)
		).toEqual({ value: String(world.time) });
	});

	it('doesn’t send what waited for a busy service once the event has moved, but does after other edits', async () => {
		const world = await World.start(`${day}T09:00`);
		const fields = { startDate: day, startTime: '12:00', profile: 'tiho' as const };
		const moved = await world.add({ ...fields, title: 'Banka', people: ['Ana'] });
		const renamed = await world.add({ ...fields, title: 'Pošta', people: ['Ana'] });
		world.answer = () => 503;
		expect(await world.until(`${day}T12:00`)).toHaveLength(2);
		world.time += 20_000;
		world.answer = () => 201;
		const edit = (id: string, own: Partial<EventFields>) =>
			world.put(`/api/events/${id}`, {
				kind: 'event',
				...fields,
				members: [world.ids.Ana],
				lead: null,
				...own
			});
		await edit(moved, { title: 'Banka', startDate: '2035-01-16' });
		await edit(renamed, { title: 'Pošta', notes: 'Ponesi osobnu' });
		expect(lines(await world.until(`${day}T19:00`))).toEqual([
			'12:01 Ana Počelo u 12:00: Pošta · Ana'
		]);
	});

	it('tells the others when nobody it’s for can get a push', async () => {
		const world = await World.start(`${day}T09:00`, ['Ana', 'Marko', 'Ema'], 1);
		const quiet = { startDate: day, profile: 'tiho' as const };
		// Marko is signed in, on a computer that has no notifications.
		await world.addPhone('Marko', undefined, false);
		await world.add({ ...quiet, title: 'Servis', startTime: '10:00', people: ['Marko'] });
		await world.add({
			...quiet,
			title: 'Trening',
			startTime: '11:00',
			people: ['Ema'],
			leader: 'Marko'
		});
		expect(lines(await world.until(`${day}T11:30`))).toEqual([
			'10:00 Ana Počelo u 10:00: Servis · Marko',
			'11:00 Ana Počelo u 11:00: Trening · Ema'
		]);
		await world.addPhone('Marko');
		await world.add({ ...quiet, title: 'Banka', startTime: '12:00', people: ['Marko'] });
		expect(lines(await world.until(`${day}T12:30`))).toEqual([
			'12:00 Marko Počelo u 12:00: Banka · Marko'
		]);
	});

	it(`goes out ${pushGroup} at a time, the rest at once after`, async () => {
		const world = await World.start(`${day}T09:00`, ['Ana', 'Marko'], 2);
		for (let i = 0; i < 25; i++)
			await world.add({ title: `Stvar ${i}`, startDate: day, startTime: '12:00', profile: 'tiho' });
		world.time = local(`${day}T12:00`);
		const started = performance.now();
		await world.fire();
		const first = performance.now() - started;
		const waiting = () =>
			world.inside(
				(_i, state) =>
					state.storage.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM pushes').one().n
			);
		expect(await waiting()).toBe(50 - pushGroup);
		expect(await world.alarm()).toBe(world.time);
		expect(await world.until(`${day}T12:01`)).toHaveLength(50);
		expect(await waiting()).toBe(0);
		// Encrypting and signing forty pushes is far within an invocation's CPU time (30 s in an object).
		expect(first).toBeLessThan(2000);
	});

	it('reaches a phone that joined, and stops for one that was removed', async () => {
		const world = await World.start(`${day}T09:00`, ['Ana', 'Marko', 'Ema'], 1);
		const quiet = { startDate: day, profile: 'tiho' as const, people: ['Marko'] };
		await world.add({ ...quiet, title: 'Prije', startTime: '10:00' });
		// Marko has no phone yet: Ana is told.
		expect(lines(await world.until(`${day}T10:30`))).toEqual([
			'10:00 Ana Počelo u 10:00: Prije · Marko'
		]);
		const marko = await world.addPhone('Marko');
		await world.add({ ...quiet, title: 'Poslije', startTime: '11:00' });
		expect(lines(await world.until(`${day}T11:30`))).toEqual([
			'11:00 Marko Počelo u 11:00: Poslije · Marko'
		]);
		const { devices } = (await (
			await call('/api/devices', 'GET', undefined, marko.cookie)
		).json()) as { devices: { id: string; current: boolean }[] };
		const own = devices.find(({ current }) => current)!;
		await call(`/api/devices/${own.id}`, 'DELETE', undefined, marko.cookie);
		await world.add({ ...quiet, title: 'Na kraju', startTime: '12:00' });
		expect(lines(await world.until(`${day}T12:30`))).toEqual([
			'12:00 Ana Počelo u 12:00: Na kraju · Marko'
		]);
	});
});

describe('the alarm', () => {
	it('is set when an installation from before reminders starts, without telling about the past', async () => {
		const world = await World.start(`${day}T09:00`);
		await world.add({ title: 'Prije', startDate: day, startTime: '09:50', people: ['Ana'] });
		await world.inside(async (instance, state) => {
			state.storage.sql.exec("DELETE FROM meta WHERE key = 'reminded'");
			await state.storage.deleteAlarm();
			world.time = local(`${day}T13:00`);
			await (instance as unknown as { schedule(): Promise<void> }).schedule();
		});
		expect(await world.alarm()).toBe(local(`${day}T20:00`));
		expect(await world.until(`${day}T19:59`)).toEqual([]);
	});

	it('keeps every word of the longest event within what a phone reads', async () => {
		const world = await World.start(`${day}T09:00`);
		for (const [startTime, endTime] of [
			['16:00', '16:30'],
			['17:00', '17:30'],
			['18:00', '18:30']
		])
			for (const _ of [1, 2])
				await world.add({
					title: 'n'.repeat(200),
					startDate: day,
					startTime: startTime!,
					endTime: endTime!,
					firstStep: 'k'.repeat(200),
					travelMin: 20,
					people: ['Ana', 'Marko', 'Ema'],
					leader: 'Ana'
				});
		const sent = [...(await world.until(`${day}T18:00`))];
		expect(sent.length).toBeGreaterThan(0);
		for (const { payload } of sent) {
			expect(payload.title.length).toBeLessThanOrEqual(200);
			// `readPayload` drops a longer one, and a push may carry 3993 bytes.
			expect(payload.body!.length).toBeLessThanOrEqual(500);
			expect(readPayload(payload)).toEqual(payload);
		}
	});

	it('isn’t set before there’s a family', async () => {
		expect(await runInDurableObject(family(), (_i, state) => state.storage.getAlarm())).toBeNull();
	});

	it('reads one occurrence’s reminders from years of events in little time', async () => {
		const world = await World.start(`${day}T09:00`);
		await world.inside(async (instance, state) => {
			const { sql } = state.storage;
			for (let i = 0; i < 1500; i++)
				sql.exec(
					`INSERT INTO events (id, kind, title, notes, start_date, end_date, start_time, profile, repeat, rev, updated_at)
					 VALUES (?, 'event', 'x', '', ?, ?, '10:00', 'obicno', ?, ?, 0)`,
					crypto.randomUUID(),
					`20${30 + (i % 5)}-0${1 + (i % 9)}-1${i % 10}`,
					`20${30 + (i % 5)}-0${1 + (i % 9)}-1${i % 10}`,
					i % 15 ? null : '{"freq":"weekly","interval":1,"until":null,"count":null,"days":[1,3]}',
					1000 + i
				);
			const started = performance.now();
			await (instance as unknown as { schedule(): Promise<void> }).schedule();
			expect(performance.now() - started).toBeLessThan(500);
		});
	});
});
