// The family's access, through the Worker as an app reaches it, in workerd with isolated
// storage per test: the setup code and its limit, sessions and their renewal, join codes and their lockout,
// "Who are you?", devices and their removal, push subscriptions, and that nothing secret is ever stored as it is.

import { reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, describe, expect, it } from 'vitest';
import type { Device, JoinCode, Me, Member, MemberInput, State, Ticket } from '#lib/api.ts';
import { groupCode, normalizeCode } from '#lib/codes.ts';
import { hr } from '#lib/i18n/hr.ts';
import {
	maxActiveJoinCodes,
	setupAttemptsPerHour,
	wrongJoinAttempts,
	type Family
} from './family.ts';
import { newDevice, readPush } from './testing.ts';
import { vapidPublicKey } from './push.ts';
import { hash, renewAfter, sessionLifetime } from './session.ts';

const origin = 'https://homebase.example';
/** vite.config.ts's test value: 12 Crockford symbols, as `npm run setup-code` makes them since 0.2.1. */
const SETUP_CODE = 'K7QM-2XR0-9TP1';
const day = 24 * 60 * 60 * 1000;
const family = () => env.FAMILY.get(env.FAMILY.idFromName('family'));

// Every test starts with an empty installation: the plugin keeps storage between tests otherwise.
afterEach(() => reset());

/** A browser's cookies for /api: the session, as the last answer left it. */
type Jar = { cookie?: string; token?: string; setCookies: string[] };
const jar = (): Jar => ({ setCookies: [] });

/** Every token, ticket and code a test saw, to look for in storage. */
const secrets = new Set<string>();

async function call(
	path: string,
	{
		method = 'GET',
		body,
		browser,
		headers = {}
	}: { method?: string; body?: unknown; browser?: Jar; headers?: Record<string, string> } = {}
) {
	const response = await exports.default.fetch(`${origin}${path}`, {
		method,
		headers: {
			Origin: origin,
			...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
			...(browser?.cookie ? { Cookie: browser.cookie } : {}),
			...headers
		},
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	if (browser) {
		browser.setCookies = response.headers.getSetCookie();
		for (const header of browser.setCookies) {
			const [, value] = /^hb_session=([^;]*)/.exec(header) ?? [];
			if (value === undefined) continue;
			browser.cookie = value ? `hb_session=${value}` : undefined;
			browser.token = value || undefined;
			if (value) secrets.add(value);
		}
	}
	return response;
}

async function json<T>(response: Response | Promise<Response>): Promise<T> {
	const answer = await response;
	expect(answer.ok, `${answer.status} ${answer.url}`).toBe(true);
	return (await answer.json()) as T;
}

const newMember = (name: string, color: MemberInput['color'] = 'blue'): MemberInput => ({
	id: crypto.randomUUID(),
	name,
	color,
	glyph: name[0]!
});

async function setupTicket(code = SETUP_CODE) {
	const ticket = await json<Ticket>(call('/api/setup', { method: 'POST', body: { code } }));
	secrets.add(ticket.ticket);
	return ticket;
}

/** The owner's bootstrap: the setup code, the family's members, "That's me" as the first. */
async function bootstrap(browser: Jar, names = ['Ana', 'Ivan', 'Ema']) {
	const { ticket } = await setupTicket();
	const members = names.map((name) => newMember(name));
	const { me } = await json<{ me: Me }>(
		call('/api/join/claim', {
			method: 'POST',
			browser,
			body: { ticket, memberId: members[0]!.id, members, device: 'iphone' }
		})
	);
	return { me, members };
}

async function issueCode(browser: Jar) {
	const code = await json<JoinCode>(call('/api/join-codes', { method: 'POST', browser }));
	secrets.add(code.code);
	return code;
}

const join = (code: string) => call('/api/join', { method: 'POST', body: { code } });

/** A new phone joins with a code from `inviter` and picks `memberId` in "Who are you?". */
async function addPhone(inviter: Jar, phone: Jar, memberId: string) {
	const { code } = await issueCode(inviter);
	const { ticket } = await json<Ticket>(join(code));
	secrets.add(ticket);
	return json<{ me: Me }>(
		call('/api/join/claim', {
			method: 'POST',
			browser: phone,
			body: { ticket, memberId, device: 'android' }
		})
	);
}

const state = (browser?: Jar) => json<State>(call('/api/state', { browser }));

/** Runs SQL in the family's object, as a test reaching past the API. */
const inObject = <T>(run: (sql: SqlStorage, instance: Family) => T | Promise<T>) =>
	runInDurableObject(family(), (instance: Family, objectState) =>
		run(objectState.storage.sql, instance)
	);

/** Opens the real-time channel as a browser, and reads what comes over it. */
async function connect(browser?: Jar, headers: Record<string, string> = { Origin: origin }) {
	const response = await exports.default.fetch(`${origin}/api/ws`, {
		headers: {
			Upgrade: 'websocket',
			...(browser?.cookie ? { Cookie: browser.cookie } : {}),
			...headers
		}
	});
	const socket = response.webSocket;
	const messages: string[] = [];
	const waiting: ((message: string) => void)[] = [];
	let closed: (event: { code: number; reason: string }) => void = () => {};
	const close = new Promise<{ code: number; reason: string }>((resolve) => (closed = resolve));
	socket?.addEventListener('message', ({ data }) => {
		const message = String(data);
		const resolve = waiting.shift();
		if (resolve) resolve(message);
		else messages.push(message);
	});
	socket?.addEventListener('close', ({ code, reason }) => closed({ code, reason }));
	socket?.accept();
	const next = () =>
		messages.length
			? Promise.resolve(messages.shift()!)
			: new Promise<string>((resolve) => waiting.push(resolve));
	return { response, socket, next, close };
}

describe('setting up', () => {
	it('starts empty, and the setup code brings the family and the first session', async () => {
		expect(await state()).toMatchObject({ empty: true, signedIn: false });
		const owner = jar();
		const { me, members } = await bootstrap(owner);
		expect(me.member).toMatchObject({ name: 'Ana', color: 'blue', glyph: 'A' });

		// The cookie is the session: 32 random bytes, HttpOnly, Secure, SameSite=Strict, only for /api.
		const [cookie] = owner.setCookies;
		expect(cookie).toMatch(/^hb_session=[\w-]{43}; /);
		for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api', 'Max-Age=15552000'])
			expect(cookie).toContain(part);

		expect(await state(owner)).toMatchObject({
			empty: false,
			signedIn: true,
			me: { deviceId: me.deviceId, member: { id: members[0]!.id } }
		});
		const listed = await json<{ members: Member[] }>(call('/api/members', { browser: owner }));
		expect(listed.members.map(({ name }) => name)).toEqual(['Ana', 'Ivan', 'Ema']);
		// A browser without the cookie is still outside.
		expect(await state()).toMatchObject({ empty: false, signedIn: false });
	});

	it('reads the setup code as typed: any case, with or without dashes and spaces, O as 0', async () => {
		for (const typed of ['k7qm-2xr0-9tp1', 'K7QM2XR09TP1', ' k7qm 2xro 9tpl ', 'K7QM-2XRO-9TPI'])
			expect((await call('/api/setup', { method: 'POST', body: { code: typed } })).status).toBe(
				200
			);
		const wrong = await call('/api/setup', {
			method: 'POST',
			body: { code: 'K7QM-2XR0' }
		});
		expect(wrong.status).toBe(403);
		expect(await wrong.json()).toEqual({ error: 'wrong_code' });
	});

	it('still takes a 24-symbol code made before 0.2.1, as it compares hashes of the normalised codes', async () => {
		const legacy = 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01';
		const swap = (code: string) =>
			inObject((_, instance) => {
				const object = instance as unknown as { env: Env };
				object.env = { ...object.env, SETUP_CODE: code };
			});
		await swap(legacy);
		try {
			for (const typed of [legacy, 'abcdefghjkmnpqrstvwxyzol', 'ABCD EFGH JKMN PQRS TVWX YZ01'])
				expect(
					(await call('/api/setup', { method: 'POST', body: { code: typed } })).status,
					typed
				).toBe(200);
			expect(
				(await call('/api/setup', { method: 'POST', body: { code: SETUP_CODE } })).status
			).toBe(403);
		} finally {
			await swap(SETUP_CODE);
		}
	});

	it(`allows ${setupAttemptsPerHour} tries an hour for the whole installation, right or wrong`, async () => {
		for (let attempt = 0; attempt < setupAttemptsPerHour; attempt++)
			expect(
				(await call('/api/setup', { method: 'POST', body: { code: `WRONG-${attempt}` } })).status
			).toBe(403);
		// The right code doesn't get past the limit either.
		const blocked = await call('/api/setup', { method: 'POST', body: { code: SETUP_CODE } });
		expect(blocked.status).toBe(429);
		expect(await blocked.json()).toEqual({ error: 'too_many_attempts' });
		// An hour later it does.
		await inObject((sql) => sql.exec('UPDATE attempts SET at = at - ?', 60 * 60 * 1000));
		expect((await call('/api/setup', { method: 'POST', body: { code: SETUP_CODE } })).status).toBe(
			200
		);
	});

	it('gets back in with the same code on a new phone, and every member and phone is still there', async () => {
		const owner = jar();
		const { members } = await bootstrap(owner);
		const partner = jar();
		await addPhone(owner, partner, members[1]!.id);
		await json(
			call(`/api/members/${members[2]!.id}`, {
				method: 'PUT',
				browser: owner,
				body: { name: 'Ema Marija', color: 'green', glyph: '🦊' }
			})
		);

		// Every phone lost: a new one with the setup code, then "Who are you?".
		const recovered = jar();
		const ticket = await setupTicket();
		expect(ticket.members.map(({ name }) => name)).toEqual(['Ana', 'Ivan', 'Ema Marija']);
		const { me } = await json<{ me: Me }>(
			call('/api/join/claim', {
				method: 'POST',
				browser: recovered,
				body: { ticket: ticket.ticket, memberId: members[0]!.id, device: 'iphone' }
			})
		);
		expect(me.member).toMatchObject({ name: 'Ana' });
		const { members: after } = await json<{ members: Member[] }>(
			call('/api/members', { browser: recovered })
		);
		expect(after).toEqual(ticket.members);
		expect(after[2]).toMatchObject({ name: 'Ema Marija', color: 'green', glyph: '🦊' });
		const { devices } = await json<{ devices: Device[] }>(
			call('/api/devices', { browser: recovered })
		);
		expect(devices).toHaveLength(3);
	});

	it('spends a ticket once, and only within its ten minutes', async () => {
		const { ticket } = await setupTicket();
		const ana = newMember('Ana');
		const claim = (browser: Jar, body: Record<string, unknown>) =>
			call('/api/join/claim', {
				method: 'POST',
				browser,
				body: { ticket, memberId: ana.id, device: 'android', ...body }
			});
		expect((await claim(jar(), { members: [ana] })).status).toBe(200);
		const again = await claim(jar(), {});
		expect(again.status).toBe(403);
		expect(await again.json()).toEqual({ error: 'ticket_expired' });

		const late = await setupTicket();
		await inObject((sql) => sql.exec('UPDATE tickets SET expires_at = ?', Date.now() - 1));
		expect(
			(
				await call('/api/join/claim', {
					method: 'POST',
					body: { ticket: late.ticket, memberId: ana.id, device: 'android' }
				})
			).status
		).toBe(403);
	});

	it('checks what a claim brings: a known member, valid new ones, and only one new one with a join code', async () => {
		const owner = jar();
		const { members } = await bootstrap(owner);
		const { ticket } = await setupTicket();
		const claim = (body: Record<string, unknown>) =>
			call('/api/join/claim', { method: 'POST', body: { ticket, device: 'android', ...body } });
		expect((await claim({ memberId: crypto.randomUUID() })).status).toBe(404);
		expect((await claim({ memberId: members[0]!.id, device: 'toaster' })).status).toBe(400);
		const bad = { ...newMember('Luka'), color: 'red' };
		expect((await claim({ memberId: bad.id, members: [bad] })).status).toBe(400);
		expect((await claim({ memberId: members[0]!.id, members: [members[1]] })).status).toBe(409);

		// A join code's ticket adds at most its own person ("I'm not on the list").
		const { code } = await issueCode(owner);
		const joining = await json<Ticket>(join(code));
		const [luka, maja] = [newMember('Luka'), newMember('Maja')];
		const joinClaim = (body: Record<string, unknown>) =>
			call('/api/join/claim', {
				method: 'POST',
				body: { ticket: joining.ticket, device: 'android', ...body }
			});
		expect((await joinClaim({ memberId: luka.id, members: [luka, maja] })).status).toBe(400);
		expect((await joinClaim({ memberId: members[0]!.id, members: [luka] })).status).toBe(400);
		const me = await json<{ me: Me }>(joinClaim({ memberId: luka.id, members: [luka] }));
		expect(me.me.member.name).toBe('Luka');
	});
});

describe('join codes', () => {
	/** Puts a code of our choosing among the active ones, as if a phone had shown it. */
	const plantCode = (code: string, minutes = 10) =>
		hash(code).then((codeHash) =>
			inObject((sql) =>
				sql.exec(
					'INSERT INTO join_codes (code_hash, created_by, expires_at) VALUES (?, NULL, ?)',
					codeHash,
					Date.now() + minutes * 60 * 1000
				)
			)
		);
	const activeCodes = () =>
		inObject((sql) => sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM join_codes').one().n);

	it('are 8 Crockford symbols with a link that carries them in the fragment', async () => {
		const owner = jar();
		await bootstrap(owner);
		const issued = await issueCode(owner);
		expect(issued.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
		expect(issued.link).toBe(`${origin}/pridruzi#kod=${issued.code}`);
		expect(issued.expiresAt - Date.now()).toBeGreaterThan(9.9 * 60 * 1000);
		expect(issued.expiresAt - Date.now()).toBeLessThanOrEqual(10 * 60 * 1000);
	});

	it('are taken in small letters, with or without the dash, and with O, I and L for 0 and 1', async () => {
		const owner = jar();
		await bootstrap(owner);
		await plantCode('K7QM2X01');
		await plantCode('A0B1C0D1');
		await plantCode('ZZZZ1111');
		expect((await join('k7qm-2xoi')).status).toBe(200);
		expect((await join('aObLcod1')).status).toBe(200);
		expect((await join('zzzz llll')).status).toBe(200);
		expect(await activeCodes()).toBe(0);
	});

	it('work once, and not after ten minutes', async () => {
		const owner = jar();
		await bootstrap(owner);
		const { code } = await issueCode(owner);
		expect((await join(groupCode(code))).status).toBe(200);
		expect((await join(code)).status).toBe(403);

		await plantCode('EXP1RED0', -1);
		await plantCode('VAL1D000');
		expect((await join('EXP1RED0')).status).toBe(403);
	});

	it(`are never more than ${maxActiveJoinCodes} at once: a new one ends the oldest`, async () => {
		const owner = jar();
		await bootstrap(owner);
		const codes = [];
		for (let index = 0; index < maxActiveJoinCodes + 1; index++) {
			codes.push((await issueCode(owner)).code);
			// Distinct expiry times, so "oldest" is unambiguous.
			await new Promise((resolve) => setTimeout(resolve, 5));
		}
		expect(await activeCodes()).toBe(maxActiveJoinCodes);
		expect((await join(codes[0]!)).status).toBe(403);
		for (const code of codes.slice(1)) expect((await join(code)).status).toBe(200);
	});

	it(`are all cancelled by ${wrongJoinAttempts} wrong codes in total`, async () => {
		const owner = jar();
		await bootstrap(owner);
		const first = await issueCode(owner);
		const second = await issueCode(owner);
		for (let attempt = 1; attempt < wrongJoinAttempts; attempt++) {
			expect((await join(`WR0NG00${attempt}`)).status).toBe(403);
			expect(await activeCodes()).toBe(2);
		}
		expect((await join('WR0NG005')).status).toBe(403);
		expect(await activeCodes()).toBe(0);
		expect((await join(first.code)).status).toBe(403);
		expect((await join(second.code)).status).toBe(403);
		// A new code starts the count again.
		const fresh = await issueCode(owner);
		for (let attempt = 1; attempt < wrongJoinAttempts; attempt++) await join(`WR0NG00${attempt}`);
		expect((await join(fresh.code)).status).toBe(200);
	});

	it('don’t count wrong codes while none is active, and refuse what can’t be a code', async () => {
		const owner = jar();
		await bootstrap(owner);
		for (let attempt = 0; attempt < 10; attempt++) await join('WR0NG000');
		const { code } = await issueCode(owner);
		expect((await join('K7QM')).status).toBe(400);
		expect((await join('K7QM-2XRU')).status).toBe(400);
		expect((await join(code)).status).toBe(200);
	});
});

describe('handoff codes', () => {
	const issueHandoff = async (browser: Jar) => {
		const code = await json<JoinCode>(
			call('/api/join-codes', { method: 'POST', browser, body: { forMe: true } })
		);
		secrets.add(code.code);
		return code;
	};
	const claimAs = (ticket: string, memberId: string, browser = jar(), extra = {}) =>
		call('/api/join/claim', {
			method: 'POST',
			browser,
			body: { ticket, memberId, device: 'android', ...extra }
		});
	const activeCodes = () =>
		inObject((sql) => sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM join_codes').one().n);

	it('are join codes for the asking device’s own member, which sign another jar in as that member', async () => {
		const browser = jar();
		const { me, members } = await bootstrap(browser);
		const issued = await issueHandoff(browser);
		expect(issued.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
		expect(issued.link).toBe(`${origin}/pridruzi#kod=${issued.code}`);
		expect(issued.memberId).toBe(me.member.id);
		expect(issued.expiresAt - Date.now()).toBeGreaterThan(9.9 * 60 * 1000);
		expect(issued.expiresAt - Date.now()).toBeLessThanOrEqual(10 * 60 * 1000);

		// The installed app, with a cookie jar of its own, types the code.
		const ticket = await json<Ticket>(join(groupCode(issued.code).toLowerCase()));
		secrets.add(ticket.ticket);
		expect(ticket.memberId).toBe(members[0]!.id);
		const app = jar();
		const { me: appMe } = await json<{ me: Me }>(claimAs(ticket.ticket, ticket.memberId!, app));
		expect(appMe.member.id).toBe(me.member.id);
		expect(appMe.deviceId).not.toBe(me.deviceId);
		expect(await state(app)).toMatchObject({ signedIn: true, me: { member: { name: 'Ana' } } });
		// Both stay signed in: the browser's session is its own.
		expect(await state(browser)).toMatchObject({ signedIn: true, me: { deviceId: me.deviceId } });
	});

	it('belong to the member the server stored, not to anything the client says', async () => {
		const owner = jar();
		const { members } = await bootstrap(owner);
		const partner = jar();
		const { me: ivan } = await addPhone(owner, partner, members[1]!.id);
		// Ivan's phone asks; whatever else the body says, the code is Ivan's.
		const issued = await json<JoinCode>(
			call('/api/join-codes', {
				method: 'POST',
				browser: partner,
				body: { forMe: true, memberId: members[0]!.id }
			})
		);
		expect(issued.memberId).toBe(ivan.member.id);
		const ticket = await json<Ticket>(
			call('/api/join', { method: 'POST', body: { code: issued.code, memberId: members[0]!.id } })
		);
		expect(ticket.memberId).toBe(ivan.member.id);
		expect(
			await inObject((sql) =>
				sql.exec<{ member_id: string }>('SELECT member_id FROM tickets').toArray()
			)
		).toEqual([{ member_id: ivan.member.id }]);
	});

	it('refuse a claim for any other member, or for someone new, and stay good for their own', async () => {
		const owner = jar();
		const { members } = await bootstrap(owner);
		const { code } = await issueHandoff(owner);
		const { ticket } = await json<Ticket>(join(code));
		for (const other of [members[1]!.id, members[2]!.id]) {
			const refused = await claimAs(ticket, other);
			expect(refused.status).toBe(403);
			expect(await refused.json()).toEqual({ error: 'wrong_member' });
		}
		const luka = newMember('Luka');
		const newcomer = await claimAs(ticket, luka.id, jar(), { members: [luka] });
		expect(newcomer.status).toBe(403);
		// Even naming its own member while adding someone is refused.
		expect((await claimAs(ticket, members[0]!.id, jar(), { members: [luka] })).status).toBe(403);
		const listed = await json<{ members: Member[] }>(call('/api/members', { browser: owner }));
		expect(listed.members.map(({ name }) => name)).toEqual(['Ana', 'Ivan', 'Ema']);
		// Refusals don't spend the ticket; its own member still gets in, once.
		const app = jar();
		const { me } = await json<{ me: Me }>(claimAs(ticket, members[0]!.id, app));
		expect(me.member.id).toBe(members[0]!.id);
		const again = await claimAs(ticket, members[0]!.id);
		expect(again.status).toBe(403);
		expect(await again.json()).toEqual({ error: 'ticket_expired' });
	});

	it('work once, and not after ten minutes, nor their tickets', async () => {
		const owner = jar();
		await bootstrap(owner);
		const first = await issueHandoff(owner);
		expect((await join(first.code)).status).toBe(200);
		expect((await join(first.code)).status).toBe(403);

		const late = await issueHandoff(owner);
		await issueCode(owner);
		await inObject((sql) =>
			sql.exec('UPDATE join_codes SET expires_at = ? WHERE member_id IS NOT NULL', Date.now() - 1)
		);
		expect((await join(late.code)).status).toBe(403);

		const slow = await issueHandoff(owner);
		const { ticket, memberId } = await json<Ticket>(join(slow.code));
		await inObject((sql) => sql.exec('UPDATE tickets SET expires_at = ?', Date.now() - 1));
		const expired = await claimAs(ticket, memberId!);
		expect(expired.status).toBe(403);
		expect(await expired.json()).toEqual({ error: 'ticket_expired' });
	});

	it(`count towards the ${maxActiveJoinCodes} active codes, with ordinary ones`, async () => {
		const owner = jar();
		await bootstrap(owner);
		const codes: JoinCode[] = [];
		for (const forMe of [true, false, true, true]) {
			codes.push(forMe ? await issueHandoff(owner) : await issueCode(owner));
			await new Promise((resolve) => setTimeout(resolve, 5));
		}
		expect(await activeCodes()).toBe(maxActiveJoinCodes);
		// The oldest, a handoff code, ended.
		expect((await join(codes[0]!.code)).status).toBe(403);
		const answers = await Promise.all(codes.slice(1).map(({ code }) => json<Ticket>(join(code))));
		expect(answers.map(({ memberId }) => Boolean(memberId))).toEqual([false, true, true]);
	});

	it(`are cancelled with every other code by ${wrongJoinAttempts} wrong tries`, async () => {
		const owner = jar();
		await bootstrap(owner);
		const handoff = await issueHandoff(owner);
		const ordinary = await issueCode(owner);
		for (let attempt = 1; attempt <= wrongJoinAttempts; attempt++)
			expect((await join(`WR0NG00${attempt}`)).status).toBe(403);
		expect(await activeCodes()).toBe(0);
		expect((await join(handoff.code)).status).toBe(403);
		expect((await join(ordinary.code)).status).toBe(403);
	});

	it('need a session, take only a boolean, and are ordinary codes without forMe', async () => {
		const owner = jar();
		await bootstrap(owner);
		expect((await call('/api/join-codes', { method: 'POST', body: { forMe: true } })).status).toBe(
			401
		);
		for (const forMe of ['yes', 1, null])
			expect(
				(await call('/api/join-codes', { method: 'POST', browser: owner, body: { forMe } })).status,
				String(forMe)
			).toBe(400);
		const plain = await json<JoinCode>(
			call('/api/join-codes', { method: 'POST', browser: owner, body: { forMe: false } })
		);
		expect(plain.memberId).toBeUndefined();
		expect((await json<Ticket>(join(plain.code))).memberId).toBeUndefined();
	});

	it('end with the device that asked for them', async () => {
		const owner = jar();
		const { members } = await bootstrap(owner);
		const partner = jar();
		const { me } = await addPhone(owner, partner, members[1]!.id);
		const { code } = await issueHandoff(partner);
		await call(`/api/devices/${me.deviceId}`, { method: 'DELETE', browser: owner });
		expect((await join(code)).status).toBe(403);
	});
});

describe('a device’s language', () => {
	it('is what the app says when it joins, Croatian from an app that says nothing, and changes', async () => {
		const owner = jar();
		const { members } = await bootstrap(owner);
		expect((await state(owner)).me?.language).toBe('hr');

		const phone = jar();
		const { code } = await issueCode(owner);
		const { ticket } = await json<Ticket>(join(code));
		const claim = (language: unknown) =>
			call('/api/join/claim', {
				method: 'POST',
				browser: phone,
				body: { ticket, memberId: members[1]!.id, device: 'android', language }
			});
		expect((await claim('de')).status).toBe(400);
		expect((await json<{ me: Me }>(claim('en'))).me.language).toBe('en');
		expect((await state(phone)).me?.language).toBe('en');

		const change = (language: unknown) =>
			call('/api/language', { method: 'PUT', browser: owner, body: { language } });
		for (const wrong of ['de', '', null, 1]) expect((await change(wrong)).status).toBe(400);
		expect((await change('en')).status).toBe(204);
		expect((await state(owner)).me?.language).toBe('en');
	});
});

describe('sessions', () => {
	const signedInOnly: [string, string, unknown?][] = [
		['GET', '/api/members'],
		['PUT', `/api/members/${crypto.randomUUID()}`, { name: 'X', color: 'blue', glyph: 'X' }],
		['GET', '/api/devices'],
		['DELETE', `/api/devices/${crypto.randomUUID()}`],
		['POST', '/api/join-codes'],
		['DELETE', `/api/confirmations/${crypto.randomUUID()}`],
		['PUT', '/api/language', { language: 'en' }],
		['GET', '/api/push'],
		['PUT', '/api/push', {}],
		['DELETE', '/api/push'],
		['POST', '/api/push/test'],
		['GET', '/api/ws'],
		['GET', '/api/sync'],
		['GET', '/api/export'],
		['DELETE', `/api/members/${crypto.randomUUID()}`],
		[
			'PUT',
			`/api/events/${crypto.randomUUID()}`,
			{ kind: 'task', title: 'X', startDate: '2027-01-04' }
		],
		['DELETE', `/api/events/${crypto.randomUUID()}`],
		['POST', `/api/events/${crypto.randomUUID()}/split`, {}],
		['PUT', `/api/overrides/${crypto.randomUUID()}_2027-01-04`, { skipped: true }],
		['DELETE', `/api/overrides/${crypto.randomUUID()}_2027-01-04`],
		['PUT', `/api/lists/${crypto.randomUUID()}`, { name: 'X' }],
		['DELETE', `/api/lists/${crypto.randomUUID()}`],
		['PUT', `/api/items/${crypto.randomUUID()}`, { listId: crypto.randomUUID(), text: 'X' }],
		['DELETE', `/api/items/${crypto.randomUUID()}`],
		[
			'POST',
			`/api/occurrences/${crypto.randomUUID()}/2027-01-04/done`,
			{ id: crypto.randomUUID() }
		],
		[
			'POST',
			`/api/occurrences/${crypto.randomUUID()}/2027-01-04/snooze`,
			{ id: crypto.randomUUID(), minutes: 10 }
		],
		['POST', '/api/anything']
	];

	it('are needed by every endpoint except state, setup and join', async () => {
		const owner = jar();
		await bootstrap(owner);
		const stranger: Jar = { cookie: `hb_session=${'A'.repeat(43)}`, setCookies: [] };
		for (const [method, path, body] of signedInOnly) {
			for (const browser of [undefined, stranger]) {
				const response = await call(path, { method, body, browser });
				expect(response.status, `${method} ${path}`).toBe(401);
				expect(await response.json()).toEqual({ error: 'signed_out' });
			}
		}
		// The four that aren't: they answer without a session.
		expect((await call('/api/state')).status).toBe(200);
		expect((await call('/api/manifest.webmanifest')).status).toBe(200);
		expect((await call('/api/setup', { method: 'POST', body: { code: 'X' } })).status).toBe(403);
		expect((await call('/api/join', { method: 'POST', body: { code: 'XXXXXXXX' } })).status).toBe(
			403
		);
	});

	it('end 180 days after they were last used', async () => {
		const owner = jar();
		const { me } = await bootstrap(owner);
		await inObject((sql) => sql.exec('UPDATE devices SET expires_at = ?', Date.now() - 1));
		expect((await call('/api/devices', { browser: owner })).status).toBe(401);
		expect(await state(owner)).toMatchObject({ signedIn: false });
		// An ended session is gone from storage.
		expect(
			await inObject((sql) =>
				sql.exec('SELECT id FROM devices WHERE id = ?', me.deviceId).toArray()
			)
		).toEqual([]);
	});

	it('are renewed for 180 days once a week has passed, and not more often', async () => {
		const owner = jar();
		const { me } = await bootstrap(owner);
		const expiry = () =>
			inObject(
				(sql) =>
					sql
						.exec<{ expires_at: number }>(
							'SELECT expires_at FROM devices WHERE id = ?',
							me.deviceId
						)
						.one().expires_at
			);
		// Within the week: nothing written, no new cookie.
		const fresh = await expiry();
		await call('/api/devices', { browser: owner });
		expect(owner.setCookies).toEqual([]);
		expect(await expiry()).toBe(fresh);

		// A week and a bit later.
		const stale = Date.now() + sessionLifetime - renewAfter - day;
		await inObject((sql) => sql.exec('UPDATE devices SET expires_at = ?', stale));
		const tokenBefore = owner.token;
		const response = await call('/api/devices', { browser: owner });
		expect(response.status).toBe(200);
		expect(owner.setCookies).toHaveLength(1);
		expect(owner.setCookies[0]).toContain('Max-Age=15552000');
		expect(owner.token).toBe(tokenBefore);
		expect(await expiry()).toBeGreaterThan(Date.now() + sessionLifetime - 60 * 1000);
		// GET /api/state renews too, as the app's first request.
		await inObject((sql) => sql.exec('UPDATE devices SET expires_at = ?', stale));
		await state(owner);
		expect(await expiry()).toBeGreaterThan(Date.now() + sessionLifetime - 60 * 1000);
	});

	it('mark "last seen" at most once an hour', async () => {
		const owner = jar();
		const { me } = await bootstrap(owner);
		const seen = () =>
			inObject(
				(sql) =>
					sql
						.exec<{ t: number }>('SELECT last_seen_at AS t FROM devices WHERE id = ?', me.deviceId)
						.one().t
			);
		await inObject((sql) => sql.exec('UPDATE devices SET last_seen_at = 1000'));
		await call('/api/devices', { browser: owner });
		expect(await seen()).toBeGreaterThan(Date.now() - 60 * 1000);
		await inObject((sql) => sql.exec('UPDATE devices SET last_seen_at = ?', Date.now() - 1000));
		const before = await seen();
		await call('/api/devices', { browser: owner });
		expect(await seen()).toBe(before);
	});

	it('of a browser that joins again are replaced, not piled up', async () => {
		const owner = jar();
		const { members, me: first } = await bootstrap(owner);
		const ticket = await setupTicket();
		const { me: second } = await json<{ me: Me }>(
			call('/api/join/claim', {
				method: 'POST',
				browser: owner,
				body: { ticket: ticket.ticket, memberId: members[1]!.id, device: 'iphone' }
			})
		);
		const { devices } = await json<{ devices: Device[] }>(call('/api/devices', { browser: owner }));
		expect(devices.map(({ id }) => id)).toEqual([second.deviceId]);
		expect(devices[0]).toMatchObject({ memberId: members[1]!.id, current: true });
		expect(second.deviceId).not.toBe(first.deviceId);
	});
});

describe('Origin', () => {
	it('must be this address on every change and on the WebSocket handshake', async () => {
		const owner = jar();
		await bootstrap(owner);
		for (const headers of [{ Origin: 'https://evil.example' }, { Origin: '' }]) {
			for (const [method, path] of [
				['POST', '/api/setup'],
				['POST', '/api/join'],
				['POST', '/api/join/claim'],
				['POST', '/api/join-codes'],
				['DELETE', `/api/devices/${crypto.randomUUID()}`]
			] as const) {
				const response = await call(path, { method, body: {}, browser: owner, headers });
				expect(response.status, `${method} ${path} from ${headers.Origin}`).toBe(403);
			}
			expect((await connect(owner, headers)).response.status).toBe(403);
		}
	});
});

describe('devices', () => {
	it('are listed with their member, kind and when they were last seen', async () => {
		const owner = jar();
		const { me, members } = await bootstrap(owner);
		const partner = jar();
		const { me: partnerMe } = await addPhone(owner, partner, members[1]!.id);
		const { devices } = await json<{ devices: Device[] }>(call('/api/devices', { browser: owner }));
		expect(devices).toEqual([
			{
				id: me.deviceId,
				memberId: members[0]!.id,
				label: 'iphone',
				lastSeenAt: expect.any(Number),
				current: true
			},
			{
				id: partnerMe.deviceId,
				memberId: members[1]!.id,
				label: 'android',
				lastSeenAt: expect.any(Number),
				current: false
			}
		]);
	});

	it('removed: the next request gets 401, the WebSocket hears "revoked" and closes with 4001, the subscription goes', async () => {
		const owner = jar();
		const { members } = await bootstrap(owner);
		const partner = jar();
		const { me } = await addPhone(owner, partner, members[1]!.id);
		const device = await newDevice();
		expect(
			(
				await call('/api/push', {
					method: 'PUT',
					browser: partner,
					body: { endpoint: device.endpoint, p256dh: device.p256dh, auth: device.auth }
				})
			).status
		).toBe(204);
		const channel = await connect(partner);
		expect(JSON.parse(await channel.next())).toMatchObject({ type: 'hello' });

		const started = Date.now();
		expect(
			(await call(`/api/devices/${me.deviceId}`, { method: 'DELETE', browser: owner })).status
		).toBe(204);
		expect(JSON.parse(await channel.next())).toEqual({ type: 'revoked' });
		expect(await channel.close).toMatchObject({ code: 4001 });
		expect(Date.now() - started).toBeLessThan(5000);

		expect((await call('/api/devices', { browser: partner })).status).toBe(401);
		expect(await state(partner)).toMatchObject({ signedIn: false });
		expect((await connect(partner)).response.status).toBe(401);
		expect(await inObject((sql) => sql.exec('SELECT * FROM push_subscriptions').toArray())).toEqual(
			[]
		);
		// The one who removed it is still in.
		expect((await call('/api/devices', { browser: owner })).status).toBe(200);
	});

	it('sign themselves out, which ends the cookie too', async () => {
		const owner = jar();
		const { me } = await bootstrap(owner);
		const channel = await connect(owner);
		await channel.next();
		const response = await call(`/api/devices/${me.deviceId}`, {
			method: 'DELETE',
			browser: owner
		});
		expect(response.status).toBe(204);
		expect(owner.setCookies).toEqual([
			expect.stringMatching(/^hb_session=; Max-Age=0; Path=\/api/)
		]);
		expect(await channel.close).toMatchObject({ code: 4001 });
		expect((await call('/api/devices', { browser: owner })).status).toBe(401);
	});
});

describe('the real-time channel', () => {
	it('belongs to a session, remembers its device, and tells it about members', async () => {
		expect((await connect()).response.status).toBe(401);
		const owner = jar();
		const { me } = await bootstrap(owner);
		const channel = await connect(owner);
		expect(channel.response.status).toBe(101);
		const hello = JSON.parse(await channel.next());
		expect(hello).toEqual({ type: 'hello', rev: 3 });
		channel.socket!.send('ping');
		expect(await channel.next()).toBe('pong');
		await runInDurableObject(family(), (_instance: Family, objectState) => {
			const [server] = objectState.getWebSockets(me.deviceId);
			// The runtime answered the ping, not the object: the auto-response's timestamp is set.
			expect(objectState.getWebSocketAutoResponseTimestamp(server!)).toBeInstanceOf(Date);
			expect(server!.deserializeAttachment()).toMatchObject({
				deviceId: me.deviceId,
				memberId: me.member.id
			});
		});

		const luka = newMember('Luka', 'gold');
		await json(
			call(`/api/members/${luka.id}`, {
				method: 'PUT',
				browser: owner,
				body: { name: 'Luka', color: 'gold', glyph: '⚽' }
			})
		);
		expect(JSON.parse(await channel.next())).toMatchObject({
			type: 'change',
			entity: 'members',
			op: 'upsert',
			record: { id: luka.id, name: 'Luka', color: 'gold', glyph: '⚽', sort: 3 },
			rev: 4
		});
		channel.socket!.close(1000, 'done');
	});

	it('wants an upgrade', async () => {
		const owner = jar();
		await bootstrap(owner);
		expect((await call('/api/ws', { browser: owner })).status).toBe(426);
	});
});

describe('members', () => {
	it('can be added and changed by anyone signed in, and are checked', async () => {
		const owner = jar();
		await bootstrap(owner, ['Ana']);
		const id = crypto.randomUUID();
		const put = (body: Record<string, unknown>, memberId = id) =>
			call(`/api/members/${memberId}`, { method: 'PUT', browser: owner, body });
		expect((await put({ name: '  Ema  ', color: 'rose', glyph: 'E' })).status).toBe(200);
		expect((await put({ name: 'Ema', color: 'rose', glyph: '👧🏽' })).status).toBe(200);
		for (const body of [
			{ name: '', color: 'rose', glyph: 'E' },
			{ name: 'E'.repeat(41), color: 'rose', glyph: 'E' },
			{ name: 'Ema', color: 'red', glyph: 'E' },
			{ name: 'Ema', color: 'rose', glyph: 'EMA' },
			{ name: 'Ema', color: 'rose', glyph: '' }
		])
			expect((await put(body)).status, JSON.stringify(body)).toBe(400);
		expect((await put({ name: 'X', color: 'blue', glyph: 'X' }, 'not-an-id')).status).toBe(400);
		const { members } = await json<{ members: Member[] }>(call('/api/members', { browser: owner }));
		expect(members.map(({ name, glyph }) => [name, glyph])).toEqual([
			['Ana', 'A'],
			['Ema', '👧🏽']
		]);
	});
});

describe('push subscriptions', () => {
	it('give the VAPID key, keep one subscription per device, and send the server’s test words', async () => {
		const owner = jar();
		await bootstrap(owner);
		expect(await json(call('/api/push', { browser: owner }))).toEqual({
			key: vapidPublicKey(env.VAPID_KEY)
		});
		const device = await newDevice();
		const subscribe = (body: Record<string, unknown>) =>
			call('/api/push', { method: 'PUT', browser: owner, body });
		expect((await call('/api/push/test', { method: 'POST', browser: owner })).status).toBe(404);
		for (const bad of [
			{ ...device, endpoint: 'https://evil.example/push' },
			{ ...device, p256dh: device.auth },
			{ ...device, auth: 'short' }
		])
			expect((await subscribe(bad)).status).toBe(400);
		expect(
			(await subscribe({ endpoint: device.endpoint, p256dh: device.p256dh, auth: device.auth }))
				.status
		).toBe(204);
		// A new subscription replaces the one before.
		const renewed = await newDevice();
		await subscribe({ endpoint: renewed.endpoint, p256dh: renewed.p256dh, auth: renewed.auth });
		expect(
			await inObject((sql) => sql.exec('SELECT endpoint FROM push_subscriptions').toArray())
		).toEqual([{ endpoint: renewed.endpoint }]);

		// Plain values only: a body made inside the object can't be read from the test's context.
		const sent: { url: string; authorization: string | null; body: Uint8Array }[] = [];
		await inObject((_sql, instance) => {
			instance.fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
				sent.push({
					url: String(input),
					authorization: new Headers(init?.headers).get('Authorization'),
					body: (init?.body as Uint8Array).slice()
				});
				return new Response(null, { status: 201 });
			}) as typeof fetch;
		});
		expect(await json(call('/api/push/test', { method: 'POST', browser: owner }))).toEqual({
			sent: true
		});
		expect(sent).toHaveLength(1);
		expect(sent[0]!.url).toBe(renewed.endpoint);
		expect(sent[0]!.authorization).toContain(`k=${vapidPublicKey(env.VAPID_KEY)}`);
		const words = JSON.parse(await readPush(renewed, sent[0]!.body));
		expect(words).toEqual({
			title: hr.push.test.title,
			body: hr.push.test.body,
			tag: 'test',
			url: '/'
		});

		expect((await call('/api/push', { method: 'DELETE', browser: owner })).status).toBe(204);
		expect(await inObject((sql) => sql.exec('SELECT * FROM push_subscriptions').toArray())).toEqual(
			[]
		);
	});

	it('are deleted when the push service says they’re gone (404, 410)', async () => {
		const owner = jar();
		await bootstrap(owner);
		for (const status of [404, 410]) {
			const device = await newDevice();
			await call('/api/push', {
				method: 'PUT',
				browser: owner,
				body: { endpoint: device.endpoint, p256dh: device.p256dh, auth: device.auth }
			});
			await inObject((_sql, instance) => {
				instance.fetcher = (async () => new Response(null, { status })) as typeof fetch;
			});
			const response = await call('/api/push/test', { method: 'POST', browser: owner });
			expect(response.status).toBe(410);
			expect(await response.json()).toEqual({ error: 'subscription_gone' });
			expect(
				await inObject((sql) => sql.exec('SELECT * FROM push_subscriptions').toArray())
			).toEqual([]);
		}
		// A busy push service keeps the subscription.
		const device = await newDevice();
		await call('/api/push', {
			method: 'PUT',
			browser: owner,
			body: { endpoint: device.endpoint, p256dh: device.p256dh, auth: device.auth }
		});
		await inObject((_sql, instance) => {
			instance.fetcher = (async () => new Response(null, { status: 503 })) as typeof fetch;
		});
		expect((await call('/api/push/test', { method: 'POST', browser: owner })).status).toBe(502);
		expect(
			await inObject((sql) => sql.exec('SELECT * FROM push_subscriptions').toArray())
		).toHaveLength(1);
	});
});

describe('storage', () => {
	it('holds no token, ticket or code as it is, only their hashes', async () => {
		secrets.clear();
		const owner = jar();
		const { members } = await bootstrap(owner);
		const partner = jar();
		await addPhone(owner, partner, members[1]!.id);
		// Left waiting: a code nobody used yet, and a ticket nobody spent.
		const waiting = await issueCode(owner);
		const { ticket } = await setupTicket();
		const device = await newDevice();
		await call('/api/push', {
			method: 'PUT',
			browser: owner,
			body: { endpoint: device.endpoint, p256dh: device.p256dh, auth: device.auth }
		});
		await call('/api/setup', { method: 'POST', body: { code: 'A-WRONG-TRY' } });

		const looked = [
			...secrets,
			SETUP_CODE,
			normalizeCode(SETUP_CODE),
			groupCode(waiting.code),
			ticket
		];
		expect(looked.length).toBeGreaterThan(8);
		const stored = await inObject((sql) => {
			const tables = sql
				.exec<{ name: string }>(
					"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
				)
				.toArray()
				.map(({ name }) => name);
			expect(tables).toEqual(
				expect.arrayContaining(['devices', 'join_codes', 'tickets', 'attempts', 'members'])
			);
			return tables.flatMap((table) =>
				sql
					.exec(`SELECT * FROM ${table}`)
					.toArray()
					.flatMap((row) => Object.values(row).map(String))
			);
		});
		for (const secret of looked)
			for (const value of stored) expect(value.includes(secret), secret).toBe(false);
		// What is stored is the hash.
		const hashes = await inObject((sql) =>
			sql
				.exec<{ code_hash: string }>('SELECT code_hash FROM join_codes')
				.toArray()
				.map(({ code_hash }) => code_hash)
		);
		expect(hashes).toEqual([await hash(waiting.code)]);
	});
});
