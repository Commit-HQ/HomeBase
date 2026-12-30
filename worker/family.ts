// The family's Durable Object: all of one installation's data in its SQLite, and the
// real-time channel to every open app. Also the family and its access: members, devices and their
// sessions, the setup code and the codes that add a phone, push subscriptions with a test notification, and a
// WebSocket that belongs to a device, so removing the device closes it. The one alarm sends reminders
// (worker/reminders.ts says what's due and in which words).
//
// Every /api request needs a session, except `GET /api/state`, `POST /api/setup`, `POST /api/join` and
// `POST /api/join/claim`; the Worker answers the manifest itself. Secrets are never stored as they are: a
// session token, a join code, a ticket and the setup code are kept and compared only as their SHA-256.

import { DurableObject } from 'cloudflare:workers';
import type {
	Device,
	DeviceKind,
	JoinCode,
	Me,
	Member,
	ServerMessage,
	State,
	Ticket
} from '#lib/api.ts';
import {
	isDate,
	occursOn,
	reminderTimes,
	snoozeUntil,
	splitSeries,
	type ReminderKind
} from '#lib/calendar';
import { JOIN_CODE_LENGTH, normalizeCode, randomCode, readJoinCode } from '#lib/codes.ts';
import { defaultLocale, isLocale, messages, type Locale } from '#lib/i18n';
import { maxMembers } from '#lib/members.ts';
import type { PushPayload } from '#lib/push.ts';
import { fromEpochMs, now, ZONE } from '#lib/time';
import {
	deviceKind,
	fail,
	fields,
	HttpError,
	id,
	invalid,
	list,
	locale,
	member,
	readJson,
	string
} from './http.ts';
import {
	readEvent,
	readOverrides,
	touchMember,
	type Change,
	type Meta,
	type Store
} from './calendar.ts';
import { entities, entity, firstKnown, isEntityName, reminding } from './entities.ts';
import { isPushEndpoint, pushKey, sendPush, vapidPublicKey, type PushTarget } from './push.ts';
import { messagesDue, nextDue, readInstances } from './reminders.ts';
import {
	endedCookie,
	hash,
	joinCodeLifetime,
	newToken,
	renewAfter,
	seenEvery,
	sessionCookie,
	sessionLifetime,
	sessionToken,
	ticketLifetime
} from './session.ts';

const hour = 60 * 60 * 1000;
/** Tries of the setup code in an hour, for the whole installation. */
export const setupAttemptsPerHour = 10;
/** Wrong join codes, in total, that cancel every active one. */
export const wrongJoinAttempts = 5;
export const maxActiveJoinCodes = 3;
/** Records per `GET /api/sync` page; `more` says there are others (`?limit=` asks for fewer). */
export const syncPage = 500;
/** Pushes sent in one go: a Free plan's invocation may make 50 requests. The rest follow at once. */
export const pushGroup = 40;
/** A push service that's busy or away is tried again a minute later, this many times. */
export const pushRetries = 3;
const minute = 60 * 1000;
/** After an error, reminders are tried again this much later. */
const alarmRetry = 5 * minute;

/**
 * The schema, one step per version, applied in order from the version in `schema_version`. A
 * step is never changed once deployed; a change is a new step at the end. The plan meant `PRAGMA
 * user_version`, but a Durable Object's SQLite refuses that pragma, even to read (SQLITE_AUTH in workerd), so
 * the number lives in a one-row table of its own, which the same transaction as each step updates.
 */
export const migrations: string[] = [
	// 1: settings and counters of the installation. `rev` numbers every synced change.
	`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
	 INSERT INTO meta (key, value) VALUES ('rev', '0'), ('timezone', '${ZONE}');`,
	// 2: the family and its access. Members are synced records (rev, updated_by, tombstone). A device is
	// a session: the token's hash only. Tickets are the ten minutes between a code and "Who are you?", which the
	// plan's sketch doesn't list; they're kept hashed like everything else that signs someone in.
	`CREATE TABLE members (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		color TEXT NOT NULL,
		glyph TEXT NOT NULL,
		sort INTEGER NOT NULL,
		rev INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		updated_by TEXT,
		deleted INTEGER NOT NULL DEFAULT 0
	 ) STRICT;
	 CREATE INDEX members_rev ON members (rev);
	 CREATE TABLE devices (
		id TEXT PRIMARY KEY,
		member_id TEXT NOT NULL REFERENCES members (id),
		token_hash TEXT NOT NULL UNIQUE,
		label TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		last_seen_at INTEGER NOT NULL,
		expires_at INTEGER NOT NULL
	 ) STRICT;
	 CREATE TABLE push_subscriptions (
		device_id TEXT PRIMARY KEY REFERENCES devices (id) ON DELETE CASCADE,
		endpoint TEXT NOT NULL UNIQUE,
		p256dh TEXT NOT NULL,
		auth TEXT NOT NULL
	 ) STRICT;
	 CREATE TABLE join_codes (
		code_hash TEXT PRIMARY KEY,
		created_by TEXT,
		expires_at INTEGER NOT NULL
	 ) STRICT;
	 CREATE TABLE attempts (
		kind TEXT NOT NULL CHECK (kind IN ('join', 'setup')),
		at INTEGER NOT NULL
	 ) STRICT;
	 CREATE INDEX attempts_kind_at ON attempts (kind, at);
	 CREATE TABLE tickets (
		ticket_hash TEXT PRIMARY KEY,
		kind TEXT NOT NULL CHECK (kind IN ('setup', 'join')),
		expires_at INTEGER NOT NULL
	 ) STRICT;`,
	// 3: handoff codes (0.2.1). A join code may belong to one member, asked for by that member's signed-in
	// device, so another browser or the installed app gets in as the same person without "Who are you?". The
	// ticket it gives carries the member along, and the claim takes no other. NULL is an ordinary join code.
	// Members are never deleted, only tombstoned, so the column needs no foreign key.
	`ALTER TABLE join_codes ADD COLUMN member_id TEXT;
	 ALTER TABLE tickets ADD COLUMN member_id TEXT;`,
	// 4: the calendar (docs/calendar.md). Events and tasks (a task's deadline is `start_date`, no
	// `due_date`), their members in order (synced inside the event's record, so they have no rev of their own),
	// overrides of one occurrence with the id `<event_id>_<occurrence>`, and "Done"/"Snooze" with the app's
	// id. Every synced table has `rev`, `updated_at`, `updated_by`, `deleted` and an index on `rev`;
	// `events_window` serves the query for a range of days (`start_date <= to`, then repeating or
	// `end_date >= from`). Members and dates are checked by the server, not by foreign keys, as tombstones
	// keep their rows.
	`CREATE TABLE events (
		id TEXT PRIMARY KEY,
		kind TEXT NOT NULL CHECK (kind IN ('event', 'task')),
		title TEXT NOT NULL,
		notes TEXT NOT NULL DEFAULT '',
		start_date TEXT NOT NULL,
		end_date TEXT NOT NULL,
		start_time TEXT,
		end_time TEXT,
		first_step TEXT,
		travel_min INTEGER,
		profile TEXT NOT NULL DEFAULT 'obicno' CHECK (profile IN ('obicno', 'uporno', 'tiho')),
		repeat TEXT,
		lead_member TEXT,
		rev INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		updated_by TEXT,
		deleted INTEGER NOT NULL DEFAULT 0
	 ) STRICT;
	 CREATE INDEX events_rev ON events (rev);
	 CREATE INDEX events_window ON events (start_date) WHERE deleted = 0;
	 CREATE TABLE event_members (
		event_id TEXT NOT NULL,
		member_id TEXT NOT NULL,
		sort INTEGER NOT NULL,
		PRIMARY KEY (event_id, member_id)
	 ) STRICT, WITHOUT ROWID;
	 CREATE TABLE overrides (
		id TEXT PRIMARY KEY,
		event_id TEXT NOT NULL,
		occurrence TEXT NOT NULL,
		moved_to_date TEXT,
		moved_to_time TEXT,
		skipped INTEGER NOT NULL DEFAULT 0,
		rev INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		updated_by TEXT,
		deleted INTEGER NOT NULL DEFAULT 0,
		UNIQUE (event_id, occurrence)
	 ) STRICT;
	 CREATE INDEX overrides_rev ON overrides (rev);
	 CREATE TABLE confirmations (
		id TEXT PRIMARY KEY,
		event_id TEXT NOT NULL,
		occurrence TEXT NOT NULL,
		state TEXT NOT NULL CHECK (state IN ('done', 'snoozed')),
		until INTEGER,
		by_member TEXT NOT NULL,
		at INTEGER NOT NULL,
		rev INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		updated_by TEXT,
		deleted INTEGER NOT NULL DEFAULT 0
	 ) STRICT;
	 CREATE INDEX confirmations_rev ON confirmations (rev);
	 CREATE INDEX confirmations_occurrence ON confirmations (event_id, occurrence);`,
	// 5: reminders. What's due is read from the records themselves (worker/reminders.ts), so there's no
	// table of planned reminders to keep right; `pushes` holds notifications composed but not yet delivered to a
	// push service, one per device, so a crash or a busy service loses none. Which reviews a member wants is part
	// of their record. Every member takes a new rev, so apps from before get the record's new fields.
	`CREATE TABLE pushes (
		id INTEGER PRIMARY KEY,
		device_id TEXT NOT NULL,
		event_id TEXT,
		occurrence TEXT,
		payload TEXT NOT NULL,
		attempt INTEGER NOT NULL DEFAULT 0,
		due_at INTEGER NOT NULL,
		expires_at INTEGER NOT NULL
	 ) STRICT;
	 CREATE INDEX confirmations_until ON confirmations (until) WHERE until IS NOT NULL;
	 ALTER TABLE members ADD COLUMN morning INTEGER NOT NULL DEFAULT 1;
	 ALTER TABLE members ADD COLUMN evening INTEGER NOT NULL DEFAULT 1;
	 UPDATE members SET rev = (SELECT CAST(value AS INTEGER) FROM meta WHERE key = 'rev')
		+ (SELECT COUNT(*) FROM members AS earlier WHERE earlier.rowid <= members.rowid);
	 UPDATE meta SET value = CAST(CAST(value AS INTEGER) + (SELECT COUNT(*) FROM members) AS TEXT)
		WHERE key = 'rev';`,
	// 6: shared lists (0.5.0). A thing on a list keeps who added it and who ticked it off, and stays after it's
	// ticked (`done_at`), so it can come back. No list is made here: the first appears when it's used.
	`CREATE TABLE lists (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		sort INTEGER NOT NULL,
		rev INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		updated_by TEXT,
		deleted INTEGER NOT NULL DEFAULT 0
	 ) STRICT;
	 CREATE INDEX lists_rev ON lists (rev);
	 CREATE TABLE list_items (
		id TEXT PRIMARY KEY,
		list_id TEXT NOT NULL,
		text TEXT NOT NULL,
		added_at INTEGER NOT NULL,
		added_by TEXT,
		done_at INTEGER,
		done_by TEXT,
		rev INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		updated_by TEXT,
		deleted INTEGER NOT NULL DEFAULT 0
	 ) STRICT;
	 CREATE INDEX list_items_rev ON list_items (rev);
	 CREATE INDEX list_items_list ON list_items (list_id) WHERE deleted = 0;`,
	// 7: a list's paper and order, and every thing's last ticks (0.7.0; JSON, src/lib/lists.ts `Tick`), from which
	// the order of the shop is learned. Lists already there take the papers in the order they were made, and a
	// thing ticked off keeps that one tick. All of them take a new rev, in the order they had, so apps from before
	// get the new fields, and the deleted things' ticks with them.
	`ALTER TABLE lists ADD COLUMN color TEXT NOT NULL DEFAULT 'yellow';
	 ALTER TABLE lists ADD COLUMN sorting TEXT NOT NULL DEFAULT 'added';
	 ALTER TABLE list_items ADD COLUMN ticks TEXT NOT NULL DEFAULT '[]';
	 UPDATE lists SET color = CASE place % 8 WHEN 0 THEN 'yellow' WHEN 1 THEN 'pink' WHEN 2 THEN 'blue'
		WHEN 3 THEN 'green' WHEN 4 THEN 'orange' WHEN 5 THEN 'purple' WHEN 6 THEN 'teal' ELSE 'white' END
		FROM (SELECT id AS own, ROW_NUMBER() OVER (ORDER BY sort, id) - 1 AS place FROM lists WHERE deleted = 0)
		WHERE id = own;
	 UPDATE list_items SET ticks = json_array(json_object('at', done_at, 'by', done_by))
		WHERE done_at IS NOT NULL;
	 UPDATE lists SET rev = (SELECT CAST(value AS INTEGER) FROM meta WHERE key = 'rev') + place
		FROM (SELECT id AS own, ROW_NUMBER() OVER (ORDER BY rev) AS place FROM lists) WHERE id = own;
	 UPDATE meta SET value = CAST(CAST(value AS INTEGER) + (SELECT COUNT(*) FROM lists) AS TEXT)
		WHERE key = 'rev';
	 UPDATE list_items SET rev = (SELECT CAST(value AS INTEGER) FROM meta WHERE key = 'rev') + place
		FROM (SELECT id AS own, ROW_NUMBER() OVER (ORDER BY rev) AS place FROM list_items) WHERE id = own;
	 UPDATE meta SET value = CAST(CAST(value AS INTEGER) + (SELECT COUNT(*) FROM list_items) AS TEXT)
		WHERE key = 'rev';`,
	// 8: each device's language (0.8.0), which its pushes are written in. The app was Croatian only before.
	`ALTER TABLE devices ADD COLUMN language TEXT NOT NULL DEFAULT 'hr';`,
	// 9: a list's own order (0.9.0; JSON, ids of its things). Empty until someone moves one, which is also what an
	// app takes a list without it for, so no list needs a new rev.
	`ALTER TABLE lists ADD COLUMN item_order TEXT NOT NULL DEFAULT '[]';`,
	// 10: an event's exact reminder (0.10.0; JSON, src/lib/calendar/records.ts `Remind`). None until someone sets
	// one, which is also what an app takes an event without it for, so no event needs a new rev.
	`ALTER TABLE events ADD COLUMN remind TEXT;`
];

/** What a WebSocket remembers across hibernation: whose it is, so removing a device closes it. */
export interface Attachment {
	deviceId: string;
	memberId: string;
	connectedAt: number;
}

/** The device behind a request, and the renewed cookie to send back, when the session was due for one. */
interface Session {
	deviceId: string;
	memberId: string;
	language: Locale;
	renewal?: string;
}

/** A stored language; one this version doesn't know is the default. */
const localeOf = (value: string): Locale => (isLocale(value) ? value : defaultLocale);

type MemberRow = Omit<Member, 'color'> & { color: Member['color'] };

const memberColumns = 'id, name, color, glyph, sort, rev';

export class Family extends DurableObject<Env> {
	/** Sends pushes. A property, so a test can stand in for the push services. */
	fetcher: typeof fetch = (input, init) => fetch(input, init);

	/** The time reminders and writes go by (ms). A property, so a test can live through a clock change. */
	clock = () => Date.now();

	/**
	 * Rows the entity layer has written since the object started (or a test set it to 0), from the cursors'
	 * `rowsWritten`: what a change costs (≤ 30 rows). Sessions' bookkeeping isn't in it.
	 */
	rowsWritten = 0;

	/** The entity layer's SQL. */
	readonly store: Store = {
		rows: <T extends Record<string, SqlStorageValue>>(
			query: string,
			...params: SqlStorageValue[]
		) => {
			const cursor = this.ctx.storage.sql.exec<T>(query, ...params);
			const rows = cursor.toArray();
			this.rowsWritten += cursor.rowsWritten;
			return rows;
		},
		nextRev: () => this.nextRev()
	};

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		// Nothing reaches the object before its schema is current.
		void ctx.blockConcurrencyWhile(async () => {
			this.migrate();
			// The first start of a version with reminders sets the first alarm; after that one is always set.
			if ((await ctx.storage.getAlarm()) === null) await this.schedule();
		});
		// Apps send `ping` to keep their connection; the runtime answers it without waking the object, which
		// is what keeps an open app from costing duration.
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
	}

	/** Brings the schema up to date, one transaction per step. */
	private migrate() {
		const { sql } = this.ctx.storage;
		sql.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL) STRICT');
		for (let version = this.schemaVersion(); version < migrations.length; version++) {
			this.ctx.storage.transactionSync(() => {
				sql.exec(migrations[version]!);
				sql.exec('DELETE FROM schema_version');
				sql.exec('INSERT INTO schema_version (version) VALUES (?)', version + 1);
			});
		}
	}

	/** The schema version, which `GET /api/state` reports: 0 before the first step. */
	schemaVersion() {
		const [row] = this.ctx.storage.sql
			.exec<{ version: number }>('SELECT version FROM schema_version')
			.toArray();
		return row?.version ?? 0;
	}

	/** The newest change's number. */
	rev() {
		return Number(
			this.ctx.storage.sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'rev'").one()
				.value
		);
	}

	override async fetch(request: Request): Promise<Response> {
		try {
			return await this.route(request);
		} catch (error) {
			if (error instanceof HttpError)
				return Response.json(
					{ error: error.code },
					{ status: error.status, headers: error.headers }
				);
			// Never a value from the request: names and titles stay out of the logs.
			console.error('Unexpected error', error instanceof Error ? error.name : typeof error);
			return Response.json({ error: 'server' }, { status: 500 });
		}
	}

	private async route(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const route = `${request.method} ${url.pathname}`;
		switch (route) {
			case 'GET /api/state':
				return this.state(request);
			case 'POST /api/setup':
				return this.setup(request);
			case 'POST /api/join':
				return this.join(request);
			case 'POST /api/join/claim':
				return this.claim(request);
		}
		const session = await this.requireSession(request);
		const response = await this.signedIn(request, url, session);
		// A renewed session gets its cookie again, unless the answer already sets one (signing out).
		if (session.renewal && !response.webSocket && !response.headers.has('Set-Cookie'))
			response.headers.append('Set-Cookie', session.renewal);
		return response;
	}

	/** Everything that needs a session. */
	private async signedIn(request: Request, url: URL, session: Session): Promise<Response> {
		const { method } = request;
		const { pathname } = url;
		this.rememberAddress(url.origin);
		if (pathname === '/api/ws') return this.openChannel(request, session);
		if (method === 'POST' && pathname === '/api/join-codes')
			return this.issueJoinCode(request, url, session);
		if (method === 'GET' && pathname === '/api/members')
			return Response.json({ members: this.members() });
		const recordPath =
			/^\/api\/(members|events|overrides|confirmations|lists|items)\/([^/]+)$/.exec(pathname);
		if (method === 'PUT' && recordPath)
			return this.putRecord(request, session, recordPath[1]!, recordPath[2]!);
		if (method === 'DELETE' && recordPath)
			return this.deleteRecord(session, recordPath[1]!, recordPath[2]!);
		if (method === 'GET' && pathname === '/api/sync') return this.sync(url);
		if (method === 'GET' && pathname === '/api/export') return this.exportAll();
		const splitPath = /^\/api\/events\/([^/]+)\/split$/.exec(pathname);
		if (method === 'POST' && splitPath) return this.split(request, session, splitPath[1]!);
		const occurrencePath = /^\/api\/occurrences\/([^/]+)\/([^/]+)\/(done|snooze)$/.exec(pathname);
		if (method === 'POST' && occurrencePath)
			return this.confirm(
				request,
				session,
				occurrencePath[1]!,
				occurrencePath[2]!,
				occurrencePath[3] === 'done' ? 'done' : 'snoozed'
			);
		if (method === 'GET' && pathname === '/api/devices')
			return Response.json({ devices: this.devices(session) });
		const devicePath = /^\/api\/devices\/([^/]+)$/.exec(pathname);
		if (method === 'DELETE' && devicePath) return this.deleteDevice(session, devicePath[1]!);
		if (method === 'PUT' && pathname === '/api/language') return this.setLanguage(request, session);
		if (pathname === '/api/push') {
			if (method === 'GET') return Response.json({ key: vapidPublicKey(this.vapidSecret()) });
			if (method === 'PUT') return this.subscribe(request, session);
			if (method === 'DELETE') {
				this.ctx.storage.sql.exec(
					'DELETE FROM push_subscriptions WHERE device_id = ?',
					session.deviceId
				);
				return new Response(null, { status: 204 });
			}
		}
		if (method === 'POST' && pathname === '/api/push/test') return this.testPush(url, session);
		return fail(404, 'not_found');
	}

	// ── Sessions ─────────────────────────────────────────────────────────────────────────────────────────

	/**
	 * The device a request's cookie belongs to, if its session is still good. Use keeps it good: past a week
	 * since it was last renewed, it's renewed for another 180 days, and "last seen" moves at most hourly.
	 */
	private async currentSession(request: Request): Promise<Session | undefined> {
		const token = sessionToken(request);
		if (!token) return undefined;
		const tokenHash = await hash(token);
		const { sql } = this.ctx.storage;
		const [row] = sql
			.exec<{
				id: string;
				member_id: string;
				language: string;
				expires_at: number;
				last_seen_at: number;
			}>(
				'SELECT id, member_id, language, expires_at, last_seen_at FROM devices WHERE token_hash = ?',
				tokenHash
			)
			.toArray();
		if (!row) return undefined;
		const time = Date.now();
		if (row.expires_at <= time) {
			this.removeDevice(row.id);
			return undefined;
		}
		let renewal: string | undefined;
		if (row.expires_at < time + sessionLifetime - renewAfter) {
			sql.exec(
				'UPDATE devices SET expires_at = ?, last_seen_at = ? WHERE id = ?',
				time + sessionLifetime,
				time,
				row.id
			);
			renewal = sessionCookie(token);
		} else if (time - row.last_seen_at >= seenEvery) {
			sql.exec('UPDATE devices SET last_seen_at = ? WHERE id = ?', time, row.id);
		}
		return {
			deviceId: row.id,
			memberId: row.member_id,
			language: localeOf(row.language),
			renewal
		};
	}

	/** The session, or 401, which sends the app back to the join screen. */
	private async requireSession(request: Request) {
		return (
			(await this.currentSession(request)) ??
			fail(401, 'signed_out', { 'Set-Cookie': endedCookie() })
		);
	}

	/**
	 * The app's first request. Without a family, it shows only "Enter the setup code". `version` is the
	 * schema's, and `now` the server's clock in the family's zone, from native Temporal.
	 */
	private async state(request: Request) {
		const session = await this.currentSession(request);
		const member = session && this.member(session.memberId);
		const me: Me | undefined = session &&
			member && { deviceId: session.deviceId, member, language: session.language };
		const body: State = {
			empty: this.memberCount() === 0,
			signedIn: Boolean(me),
			...(me ? { me } : {}),
			version: this.schemaVersion(),
			now: now().toString(),
			// The same number the channel's hello gives; only to the family, as it counts their changes.
			...(me ? { rev: this.rev() } : {})
		};
		const response = Response.json(body);
		if (me && session?.renewal) response.headers.append('Set-Cookie', session.renewal);
		return response;
	}

	// ── Getting in: the setup code, join codes, tickets ──────────────────────────────────────────────────

	/**
	 * `POST /api/setup {code}`: SETUP_CODE, on an empty installation or to get back in.
	 * At most ten tries an hour for the whole installation, counted before the code is even looked at.
	 */
	private async setup(request: Request) {
		const typed = string((await readJson(request)).code, 200);
		const secret = this.env.SETUP_CODE;
		if (!secret) fail(503, 'setup_unavailable');
		const { sql } = this.ctx.storage;
		const time = Date.now();
		sql.exec("DELETE FROM attempts WHERE kind = 'setup' AND at <= ?", time - hour);
		const tries = sql
			.exec<{ n: number }>("SELECT COUNT(*) AS n FROM attempts WHERE kind = 'setup'")
			.one().n;
		if (tries >= setupAttemptsPerHour) fail(429, 'too_many_attempts');
		sql.exec("INSERT INTO attempts (kind, at) VALUES ('setup', ?)", time);
		// Hashes, so how long the comparison takes says nothing about the secret.
		const [given, expected] = await Promise.all([
			hash(normalizeCode(typed)),
			hash(normalizeCode(secret))
		]);
		if (!normalizeCode(typed) || given !== expected) fail(403, 'wrong_code');
		return Response.json(await this.newTicket('setup'));
	}

	/**
	 * `POST /api/join {code}`: uses a join code, once. Five wrong codes in total, not per address, cancel every
	 * active code, so a code can't be guessed, only cancelled, and a new one is a tap away.
	 */
	private async join(request: Request) {
		const code =
			readJoinCode(string((await readJson(request)).code, 100)) ?? fail(400, 'invalid_code');
		const codeHash = await hash(code);
		const { sql } = this.ctx.storage;
		sql.exec('DELETE FROM join_codes WHERE expires_at <= ?', Date.now());
		// With no code to guess, a wrong one costs nothing and isn't counted.
		if (sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM join_codes').one().n === 0)
			fail(403, 'wrong_code');
		const used = sql
			.exec<{ member_id: string | null }>(
				'DELETE FROM join_codes WHERE code_hash = ? RETURNING member_id',
				codeHash
			)
			.toArray();
		if (!used.length) {
			sql.exec("INSERT INTO attempts (kind, at) VALUES ('join', ?)", Date.now());
			const wrong = sql
				.exec<{ n: number }>("SELECT COUNT(*) AS n FROM attempts WHERE kind = 'join'")
				.one().n;
			if (wrong >= wrongJoinAttempts) {
				sql.exec('DELETE FROM join_codes');
				sql.exec("DELETE FROM attempts WHERE kind = 'join'");
			}
			fail(403, 'wrong_code');
		}
		return Response.json(await this.newTicket('join', used[0]!.member_id ?? undefined));
	}

	/**
	 * A ticket for "Who are you?": ten minutes, once, kept hashed. With it come the members to choose from, or,
	 * from a handoff code, the one member it's for, which the app claims at once.
	 */
	private async newTicket(kind: 'setup' | 'join', memberId?: string): Promise<Ticket> {
		const ticket = newToken();
		const ticketHash = await hash(ticket);
		const { sql } = this.ctx.storage;
		const time = Date.now();
		sql.exec('DELETE FROM tickets WHERE expires_at <= ?', time);
		sql.exec(
			'INSERT INTO tickets (ticket_hash, kind, expires_at, member_id) VALUES (?, ?, ?, ?)',
			ticketHash,
			kind,
			time + ticketLifetime,
			memberId ?? null
		);
		return { ticket, members: this.members(), ...(memberId ? { memberId } : {}) };
	}

	/**
	 * `POST /api/join/claim {ticket, memberId, members?, device}`: "That's me". Spends the ticket and makes this
	 * device's session. The setup ticket may bring the family's members, as the bootstrap adds them; a join
	 * ticket at most one, the new phone's owner ("I'm not on the list"). A ticket from a handoff code is for the
	 * member the server stored with it and no other, whatever the request says. A browser that had another
	 * session leaves it behind.
	 */
	private async claim(request: Request) {
		const body = await readJson(request);
		const ticket = string(body.ticket, 100);
		const memberId = id(body.memberId);
		const label = deviceKind(body.device);
		// An app from before 0.8.0 says nothing, and is Croatian.
		const language = body.language === undefined ? defaultLocale : locale(body.language);
		const added = body.members === undefined ? [] : list(body.members, member, maxMembers);
		const previous = sessionToken(request);
		const token = newToken();
		const [ticketHash, tokenHash, previousHash] = await Promise.all([
			hash(ticket),
			hash(token),
			previous ? hash(previous) : undefined
		]);
		const { sql } = this.ctx.storage;
		const time = Date.now();
		const [found] = sql
			.exec<{ kind: 'setup' | 'join'; member_id: string | null }>(
				'SELECT kind, member_id FROM tickets WHERE ticket_hash = ? AND expires_at > ?',
				ticketHash,
				time
			)
			.toArray();
		if (!found) fail(403, 'ticket_expired');
		if (found.member_id !== null && (memberId !== found.member_id || added.length))
			fail(403, 'wrong_member');
		if (found.kind === 'join' && (added.length > 1 || added.some(({ id }) => id !== memberId)))
			invalid();
		const known = new Set(
			sql
				.exec<{ id: string }>('SELECT id FROM members')
				.toArray()
				.map(({ id }) => id)
		);
		const addedIds = new Set(added.map(({ id }) => id));
		if (addedIds.size !== added.length || added.some(({ id }) => known.has(id)))
			fail(409, 'conflict');
		if (this.memberCount() + added.length > maxMembers) fail(409, 'too_many_members');
		if (!addedIds.has(memberId) && !this.member(memberId)) fail(404, 'unknown_member');
		const deviceId = crypto.randomUUID();
		let replaced: string | undefined;
		let changes: Change[] = [];
		this.ctx.storage.transactionSync(() => {
			for (const input of added)
				changes.push(
					...entities.members.write(this.store, input.id, input, { by: memberId, at: time })
				);
			const first = !sql.exec('SELECT 1 FROM devices WHERE member_id = ?', memberId).toArray()
				.length;
			sql.exec('DELETE FROM tickets WHERE ticket_hash = ?', ticketHash);
			if (previousHash)
				replaced = sql
					.exec<{ id: string }>('SELECT id FROM devices WHERE token_hash = ?', previousHash)
					.toArray()[0]?.id;
			sql.exec(
				`INSERT INTO devices (id, member_id, token_hash, label, language, created_at, last_seen_at, expires_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				deviceId,
				memberId,
				tokenHash,
				label,
				language,
				time,
				time,
				time + sessionLifetime
			);
			// Reminders can reach them now, and every app's record says so (`hasDevice`).
			if (first && !addedIds.has(memberId))
				changes.push(...touchMember(this.store, memberId, time));
			changes = changes.map((item) =>
				item.entity === 'members' && item.record.id === memberId
					? { ...item, record: entities.members.read(this.store, memberId)! }
					: item
			);
		});
		if (replaced) this.removeDevice(replaced);
		for (const item of changes) this.broadcast({ type: 'change', ...item });
		await this.schedule();
		const me: Me = { deviceId, member: this.member(memberId)!, language };
		return Response.json({ me }, { headers: { 'Set-Cookie': sessionCookie(token) } });
	}

	/**
	 * `POST /api/join-codes`: a new code of 8 characters for 10 minutes, and its link. At most
	 * three are active; a fourth ends the oldest. When none was active, wrong tries counted against earlier
	 * codes start over. `{forMe: true}` makes a handoff code, which signs in as this device's own member and no
	 * other; in every other way it's a join code, and counts as one.
	 */
	private async issueJoinCode(request: Request, url: URL, session: Session) {
		// The body is optional: apps before 0.2.1 send none.
		const body = request.headers.has('content-type') ? await readJson(request) : {};
		if (body.forMe !== undefined && typeof body.forMe !== 'boolean') invalid();
		const memberId = body.forMe === true ? session.memberId : null;
		const code = randomCode(JOIN_CODE_LENGTH);
		const codeHash = await hash(code);
		const { sql } = this.ctx.storage;
		const time = Date.now();
		this.ctx.storage.transactionSync(() => {
			sql.exec('DELETE FROM join_codes WHERE expires_at <= ?', time);
			const active = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM join_codes').one().n;
			if (active === 0) sql.exec("DELETE FROM attempts WHERE kind = 'join'");
			if (active >= maxActiveJoinCodes)
				sql.exec(
					'DELETE FROM join_codes WHERE code_hash IN (SELECT code_hash FROM join_codes ORDER BY expires_at LIMIT ?)',
					active - maxActiveJoinCodes + 1
				);
			sql.exec(
				'INSERT INTO join_codes (code_hash, created_by, expires_at, member_id) VALUES (?, ?, ?, ?)',
				codeHash,
				session.deviceId,
				time + joinCodeLifetime,
				memberId
			);
		});
		const issued: JoinCode = {
			code,
			expiresAt: time + joinCodeLifetime,
			link: `${url.origin}/pridruzi#kod=${code}`,
			...(memberId ? { memberId } : {})
		};
		return Response.json(issued);
	}

	// ── Members ──────────────────────────────────────────────────────────────────────────────────────────

	members(): Member[] {
		return this.ctx.storage.sql
			.exec<MemberRow>(
				`SELECT ${memberColumns} FROM members WHERE deleted = 0 ORDER BY sort, rowid`
			)
			.toArray();
	}

	private member(memberId: string): Member | undefined {
		return this.ctx.storage.sql
			.exec<MemberRow>(
				`SELECT ${memberColumns} FROM members WHERE id = ? AND deleted = 0`,
				memberId
			)
			.toArray()[0];
	}

	private memberCount() {
		return this.ctx.storage.sql
			.exec<{ n: number }>('SELECT COUNT(*) AS n FROM members WHERE deleted = 0')
			.one().n;
	}

	/** The next change's number. */
	private nextRev() {
		const [row] = this.store.rows<{ value: string }>(
			"UPDATE meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'rev' RETURNING value"
		);
		return Number(row!.value);
	}

	// ── Synced records: members, the calendar and the lists ───────────────────────────

	/**
	 * Runs a change in one transaction, then tells every open app about each row it wrote, the sender's
	 * too, which skips revs it knows. `afterWrite` runs inside the transaction. The alarm then
	 * moves to whatever is next due now.
	 */
	private async change(run: () => Change[]): Promise<Change[]> {
		await this.settle();
		const changes = this.ctx.storage.transactionSync(() => {
			const written = run();
			for (const item of written) entities[item.entity].afterWrite(this.store, item);
			return written;
		});
		for (const item of changes) this.broadcast({ type: 'change', ...item });
		if (changes.some(({ entity }) => reminding.has(entity))) await this.schedule();
		return changes;
	}

	/**
	 * `PUT /api/{entity}/{id}` (all but confirmations): creates or replaces the record. Creating is
	 * idempotent by the app's id, and the last write wins. A tombstoned event or member stays deleted (410);
	 * a tombstoned override comes back. Answers `{record, rev}` (members also `{member}`, as the first apps read).
	 */
	private async putRecord(request: Request, session: Session, name: string, recordId: string) {
		if (!isEntityName(name) || !entities[name].direct) fail(404, 'not_found');
		const kind = entity(name);
		// A list may bring the order of everything on it.
		const body = await readJson(request, name === 'lists' ? 64 * 1024 : undefined);
		if (body.id !== undefined && body.id !== recordId) invalid();
		const meta: Meta = { by: session.memberId, at: this.clock() };
		await this.change(() =>
			kind.write(this.store, recordId, kind.validate(this.store, recordId, body), meta)
		);
		const record = kind.read(this.store, recordId)!;
		return Response.json({
			record,
			rev: this.rev(),
			...(name === 'members' ? { member: record } : {})
		});
	}

	/** `DELETE /api/{entity}/{id}`: a tombstone, which sync delivers; deleting one again changes nothing. */
	private async deleteRecord(session: Session, name: string, recordId: string) {
		if (!isEntityName(name)) fail(404, 'not_found');
		const kind = entity(name);
		const meta: Meta = { by: session.memberId, at: this.clock() };
		await this.change(() => kind.remove(this.store, recordId, meta));
		return Response.json({ record: kind.read(this.store, recordId)!, rev: this.rev() });
	}

	/**
	 * `GET /api/sync?since=rev`: every record changed after `since`, tombstones too, in rev order:
	 * `{records: [{entity, record}], rev, more}`. A page holds at most `syncPage` records (`?limit=` fewer);
	 * with `more`, `rev` is the last record's and the app asks again from there, otherwise it's the newest
	 * change's. Revs are unique across tables, so pages never split or repeat one. `know=lists,items,…` names the
	 * entities the app knows; only those are sent, so an app from before a new one keeps working.
	 */
	private sync(url: URL) {
		const since = Number(url.searchParams.get('since') ?? 0);
		const limit = Number(url.searchParams.get('limit') ?? syncPage);
		if (!Number.isSafeInteger(since) || since < 0) invalid();
		if (!Number.isInteger(limit) || limit < 1 || limit > syncPage) invalid();
		const known = url.searchParams.get('know')?.split(',').filter(isEntityName) ?? firstKnown;
		const current = this.rev();
		const found = [...new Set(known)]
			.flatMap((name) =>
				entities[name]
					.since(this.store, since, limit + 1)
					.map((record) => ({ entity: name, record }))
			)
			.sort((a, b) => a.record.rev - b.record.rev);
		const more = found.length > limit;
		const records = found.slice(0, limit);
		return Response.json({ records, rev: more ? records.at(-1)!.record.rev : current, more });
	}

	/**
	 * `POST /api/events/{id}/split {from, next: {id, ...fields}}`: "this and following" (docs/calendar.md) in
	 * one transaction: the series ends the day before `from` (or goes, from its first occurrence), the new
	 * one starts, and the overrides from `from` on move to it or go. Sent again, it finds the new event and
	 * changes nothing.
	 */
	private async split(request: Request, session: Session, eventId: string) {
		const body = await readJson(request);
		const from = isDate(body.from) ? body.from : invalid();
		const nextBody = fields(body.next);
		const nextId = id(nextBody.id);
		const meta: Meta = { by: session.memberId, at: this.clock() };
		const events = entities.events;
		await this.change(() => {
			const event = events.read(this.store, eventId);
			if (!event || event.deleted) fail(404, 'unknown_event');
			if (events.read(this.store, nextId)) return [];
			const next = readEvent(this.store, { ...nextBody, id: undefined });
			if (next.startDate !== from) fail(400, 'start_not_from');
			const own = readOverrides(
				this.store,
				'SELECT * FROM overrides WHERE event_id = ? AND deleted = 0',
				eventId
			);
			let plan: ReturnType<typeof splitSeries>;
			try {
				plan = splitSeries(event, own, from, nextId, next);
			} catch {
				return fail(400, 'not_an_occurrence');
			}
			const changes = plan.old
				? events.write(this.store, eventId, plan.old, meta)
				: events.remove(this.store, eventId, meta);
			changes.push(...events.write(this.store, nextId, plan.next, meta));
			for (const dropped of plan.dropped)
				changes.push(...entities.overrides.remove(this.store, dropped, meta));
			for (const { id: movedId, ...moved } of plan.moved)
				changes.push(...entities.overrides.write(this.store, movedId, moved, meta));
			return changes;
		});
		const records = [eventId, nextId].map((key) => ({
			entity: 'events',
			record: events.read(this.store, key)
		}));
		return Response.json({ records, rev: this.rev() });
	}

	/**
	 * `POST /api/occurrences/{eventId}/{date}/done {id}` and `…/snooze {id, minutes}` ("Done", "Snooze"):
	 * a confirmation for everyone, with the app's id, so the same tap sent twice (an
	 * outbox) is one. `date` is the occurrence's date as the rule gives it, even when it was moved. A snooze
	 * lasts `minutes` (1–1440) of real time or until the same time tomorrow (`"tomorrow"`), from when the
	 * server receives it. Answers `{record, rev}`.
	 */
	private async confirm(
		request: Request,
		session: Session,
		eventId: string,
		occurrence: string,
		state: 'done' | 'snoozed'
	) {
		const body = await readJson(request);
		const confirmationId = id(body.id);
		// One reading of the clock, so `until` is exactly the snooze after `at`.
		const time = this.clock();
		let until: number | null = null;
		if (state === 'snoozed') {
			const { minutes } = body;
			const choice =
				minutes === 'tomorrow'
					? 'tomorrow'
					: Number.isInteger(minutes) && (minutes as number) >= 1 && (minutes as number) <= 1440
						? (minutes as number)
						: invalid();
			until = snoozeUntil(fromEpochMs(time), choice).epochMilliseconds;
		}
		if (!isDate(occurrence)) invalid();
		const event = entities.events.read(this.store, id(eventId));
		if (!event || event.deleted) fail(404, 'unknown_event');
		if (!occursOn(event, occurrence)) fail(400, 'not_an_occurrence');
		const meta: Meta = { by: session.memberId, at: time };
		const confirmations = entities.confirmations;
		await this.change(() =>
			confirmations.write(this.store, confirmationId, { eventId, occurrence, state, until }, meta)
		);
		return Response.json({
			record: confirmations.read(this.store, confirmationId)!,
			rev: this.rev()
		});
	}

	/**
	 * `GET /api/export`: every table as it's stored, except what is a secret or only its hash:
	 * devices without `token_hash`, and no push subscriptions, join codes or tickets.
	 */
	private exportAll() {
		const { sql } = this.ctx.storage;
		const all = (query: string) => sql.exec(query).toArray();
		const body = {
			exportedAt: now().toString(),
			version: this.schemaVersion(),
			rev: this.rev(),
			tables: {
				meta: all('SELECT key, value FROM meta ORDER BY key'),
				members: all('SELECT * FROM members ORDER BY sort, rowid'),
				devices: all(
					'SELECT id, member_id, label, language, created_at, last_seen_at, expires_at FROM devices ORDER BY created_at'
				),
				attempts: all('SELECT kind, at FROM attempts ORDER BY at'),
				events: all('SELECT * FROM events ORDER BY rev'),
				event_members: all('SELECT * FROM event_members ORDER BY event_id, sort'),
				overrides: all('SELECT * FROM overrides ORDER BY rev'),
				confirmations: all('SELECT * FROM confirmations ORDER BY rev'),
				lists: all('SELECT * FROM lists ORDER BY rev'),
				list_items: all('SELECT * FROM list_items ORDER BY rev')
			}
		};
		return Response.json(body, {
			headers: { 'Content-Disposition': 'attachment; filename="homebase-export.json"' }
		});
	}

	/**
	 * The reminders of occurrences shown from `from` to `to`, computed from what's stored with the same code as
	 * the app (`instances`, `reminderTimes`): the server = client test.
	 */
	reminderPlan(from: string, to: string) {
		return readInstances(this.store, from, to).flatMap((instance) =>
			reminderTimes(instance).map(({ kind, at }) => ({
				eventId: instance.eventId,
				occurrence: instance.occurrence,
				kind: kind as ReminderKind,
				dueAt: at.epochMilliseconds
			}))
		);
	}

	// ── Devices ──────────────────────────────────────────────────────────────────────────────────────────

	private devices(session: Session): Device[] {
		return this.ctx.storage.sql
			.exec<{ id: string; member_id: string; label: DeviceKind; last_seen_at: number }>(
				'SELECT id, member_id, label, last_seen_at FROM devices WHERE expires_at > ? ORDER BY created_at',
				Date.now()
			)
			.toArray()
			.map((row) => ({
				id: row.id,
				memberId: row.member_id,
				label: row.label,
				lastSeenAt: row.last_seen_at,
				current: row.id === session.deviceId
			}));
	}

	/**
	 * `DELETE /api/devices/{id}`: "Remove", or "Sign out this phone" for its own id. Removing one already gone is
	 * as done as asked.
	 */
	private deleteDevice(session: Session, deviceId: string) {
		this.removeDevice(deviceId);
		const own = deviceId === session.deviceId;
		return new Response(null, {
			status: 204,
			headers: own ? { 'Set-Cookie': endedCookie() } : {}
		});
	}

	/** `PUT /api/language {language}`: the language this device's app is in, and so its pushes. */
	private async setLanguage(request: Request, session: Session) {
		this.ctx.storage.sql.exec(
			'UPDATE devices SET language = ? WHERE id = ?',
			locale((await readJson(request)).language),
			session.deviceId
		);
		return new Response(null, { status: 204 });
	}

	/**
	 * Ends a device's access: its session, its push subscription and the codes it gave out go,
	 * and its open apps are told so and closed with 4001. Its next request gets 401.
	 */
	private removeDevice(deviceId: string) {
		const { sql } = this.ctx.storage;
		const changes = this.ctx.storage.transactionSync(() => {
			sql.exec('DELETE FROM push_subscriptions WHERE device_id = ?', deviceId);
			sql.exec('DELETE FROM pushes WHERE device_id = ?', deviceId);
			sql.exec('DELETE FROM join_codes WHERE created_by = ?', deviceId);
			const [gone] = sql
				.exec<{ member_id: string }>(
					'DELETE FROM devices WHERE id = ? RETURNING member_id',
					deviceId
				)
				.toArray();
			// Their last device: reminders for them go to others now (`hasDevice`).
			return gone &&
				!sql.exec('SELECT 1 FROM devices WHERE member_id = ?', gone.member_id).toArray().length
				? touchMember(this.store, gone.member_id, Date.now())
				: [];
		});
		for (const socket of this.ctx.getWebSockets(deviceId)) {
			try {
				socket.send(JSON.stringify({ type: 'revoked' } satisfies ServerMessage));
				socket.close(4001, 'revoked');
			} catch {
				// Already closing.
			}
		}
		for (const item of changes) this.broadcast({ type: 'change', ...item });
	}

	// ── Push ─────────────────────────────────────────────────────────────────────────────────────────────

	private vapidSecret() {
		return this.env.VAPID_KEY || fail(503, 'push_unavailable');
	}

	/**
	 * `PUT /api/push`: this device's subscription, in place of any before it. An endpoint another device had
	 * moves here: it's the same browser, signed in again.
	 */
	private async subscribe(request: Request, session: Session) {
		const body = await readJson(request);
		if (!isPushEndpoint(body.endpoint)) invalid();
		const p256dh = (await pushKey(body.p256dh, 65)) ?? invalid();
		const auth = (await pushKey(body.auth, 16)) ?? invalid();
		const { sql } = this.ctx.storage;
		this.ctx.storage.transactionSync(() => {
			sql.exec(
				'DELETE FROM push_subscriptions WHERE endpoint = ? AND device_id <> ?',
				body.endpoint,
				session.deviceId
			);
			sql.exec(
				`INSERT INTO push_subscriptions (device_id, endpoint, p256dh, auth) VALUES (?1, ?2, ?3, ?4)
				 ON CONFLICT (device_id) DO UPDATE SET endpoint = ?2, p256dh = ?3, auth = ?4`,
				session.deviceId,
				body.endpoint,
				p256dh,
				auth
			);
		});
		return new Response(null, { status: 204 });
	}

	/**
	 * `POST /api/push/test`: "Obavijesti rade." to this device, in the server's words and encrypted for it, as
	 * every reminder will be. A subscription its push service no longer knows is deleted.
	 */
	private async testPush(url: URL, session: Session) {
		const secret = this.vapidSecret();
		const { sql } = this.ctx.storage;
		const [target] = sql
			.exec<PushTarget>(
				'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE device_id = ?',
				session.deviceId
			)
			.toArray();
		if (!target) fail(404, 'not_subscribed');
		const { test } = messages[session.language].push;
		const payload: PushPayload = {
			title: test.title,
			body: test.body,
			tag: 'test',
			url: '/'
		};
		const outcome = await sendPush(secret, target, payload, {
			subject: url.origin,
			ttl: 5 * 60,
			topic: 'test',
			fetcher: this.fetcher
		});
		if (outcome === 'gone') {
			sql.exec(
				'DELETE FROM push_subscriptions WHERE device_id = ? AND endpoint = ?',
				session.deviceId,
				target.endpoint
			);
			fail(410, 'subscription_gone');
		}
		if (outcome !== 'sent') fail(502, 'push_failed');
		return Response.json({ sent: true });
	}

	// ── Reminders ─────────────────────────────────────────────────────────────────────────

	private meta(key: string) {
		return this.ctx.storage.sql
			.exec<{ value: string }>('SELECT value FROM meta WHERE key = ?', key)
			.toArray()[0]?.value;
	}

	private setMeta(key: string, value: string) {
		this.store.rows(
			'INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2',
			key,
			value
		);
	}

	/** The installation's address, which signs its pushes: an alarm has no request to read it from. */
	private address: string | undefined;
	private rememberAddress(origin: string) {
		if (this.address === origin) return;
		if (this.meta('address') !== origin) this.setMeta('address', origin);
		this.address = origin;
	}

	/**
	 * Sets the one alarm to the next thing due: a reminder, a review, or a push to send again. With nobody in
	 * the family yet there's nothing to wake for. `reminded` starts at the first call, so an installation that
	 * already has events isn't told about the past. What was written stays written if this fails: the alarm then
	 * comes in a few minutes and tries again.
	 */
	private async schedule() {
		if (!this.memberCount()) return;
		try {
			await this.ctx.storage.setAlarm(this.nextAlarm(this.clock()));
			if (this.meta('behind')) this.ctx.storage.sql.exec("DELETE FROM meta WHERE key = 'behind'");
		} catch (error) {
			await this.retryLater(error);
		}
	}

	/** After an error the alarm comes in a few minutes, and until then what was due counts as not sent. */
	private async retryLater(error: unknown) {
		console.error('Reminders failed', error instanceof Error ? error.name : typeof error);
		await this.ctx.storage.setAlarm(this.clock() + alarmRetry);
		this.setMeta('behind', '1');
	}

	/**
	 * With no alarm overdue, and none put off by an error, everything due until now has gone out, and is
	 * remembered so before a change: what the change brings back from the past (a Done undone at 16:05, the
	 * 16:00 repeat) then stays past.
	 */
	private async settle() {
		if (this.meta('behind')) return;
		const time = this.clock();
		const alarm = await this.ctx.storage.getAlarm();
		if (alarm !== null && alarm > time && Number(this.meta('reminded') ?? time) < time)
			this.setMeta('reminded', String(time));
	}

	private nextAlarm(time: number) {
		let reminded = Number(this.meta('reminded') ?? 0);
		if (!reminded) this.setMeta('reminded', String((reminded = time)));
		const [waiting] = this.ctx.storage.sql
			.exec<{ at: number | null }>('SELECT MIN(due_at) AS at FROM pushes')
			.toArray();
		return Math.max(Math.min(nextDue(this.store, reminded), waiting?.at ?? Infinity), time);
	}

	/**
	 * The alarm: composes what's due into `pushes`, sends them, and sets the next alarm, whatever happens. An
	 * alarm that throws is tried again only six times, so nothing gets out of here.
	 */
	override async alarm() {
		try {
			this.compose();
			await this.sendPushes();
			await this.schedule();
		} catch (error) {
			await this.retryLater(error);
		}
	}

	/** Everything due up to now becomes pushes, one per device, in the same transaction that remembers it. */
	private compose() {
		const { sql } = this.ctx.storage;
		// A device whose session ran out is nobody's any more: the family's reminders go to those who are left.
		for (const { id: expired } of sql
			.exec<{ id: string }>('SELECT id FROM devices WHERE expires_at <= ?', Date.now())
			.toArray())
			this.removeDevice(expired);
		const time = this.clock();
		const reminded = Number(this.meta('reminded') ?? time);
		this.ctx.storage.transactionSync(() => {
			const devices = sql
				.exec<{ id: string; member_id: string; language: string }>(
					'SELECT id, member_id, language FROM devices WHERE id IN (SELECT device_id FROM push_subscriptions)'
				)
				.toArray();
			for (const { members, payload, expiresAt, about } of messagesDue(
				this.store,
				reminded,
				time
			)) {
				for (const device of devices) {
					if (!members.includes(device.member_id)) continue;
					// A newer word on the same occurrence takes the place of one still waiting.
					if (about)
						sql.exec(
							'DELETE FROM pushes WHERE device_id = ? AND event_id = ? AND occurrence = ?',
							device.id,
							about.eventId,
							about.occurrence
						);
					sql.exec(
						`INSERT INTO pushes (device_id, event_id, occurrence, payload, due_at, expires_at)
						 VALUES (?, ?, ?, ?, ?, ?)`,
						device.id,
						about?.eventId ?? null,
						about?.occurrence ?? null,
						JSON.stringify(payload(messages[localeOf(device.language)])),
						time,
						expiresAt
					);
				}
			}
			this.setMeta('reminded', String(Math.max(time, reminded)));
		});
	}

	/** Sends the pushes that are due, at most `pushGroup`; `schedule` comes right back for the rest. */
	private async sendPushes() {
		const { sql } = this.ctx.storage;
		const time = this.clock();
		sql.exec(
			'DELETE FROM pushes WHERE expires_at <= ? OR device_id NOT IN (SELECT device_id FROM push_subscriptions)',
			time
		);
		const due = sql
			.exec<
				PushTarget & {
					id: number;
					device_id: string;
					payload: string;
					attempt: number;
					expires_at: number;
				}
			>(
				`SELECT pushes.id, device_id, payload, attempt, expires_at, endpoint, p256dh, auth
				 FROM pushes JOIN push_subscriptions USING (device_id) WHERE due_at <= ? ORDER BY pushes.id LIMIT ?`,
				time,
				pushGroup
			)
			.toArray();
		if (!due.length) return;
		const secret = this.vapidSecret();
		const subject = this.meta('address') ?? 'https://homebase.invalid';
		await Promise.all(
			due.map(async ({ id: pushId, device_id, payload, attempt, expires_at, ...target }) => {
				const content = JSON.parse(payload) as PushPayload;
				const outcome = await sendPush(secret, target, content, {
					subject,
					ttl: Math.max(60, Math.ceil((expires_at - time) / 1000)),
					topic: (await hash(content.tag)).slice(0, 32),
					fetcher: this.fetcher
				});
				if (outcome === 'gone')
					sql.exec(
						'DELETE FROM push_subscriptions WHERE device_id = ? AND endpoint = ?',
						device_id,
						target.endpoint
					);
				if (outcome === 'again' && attempt < pushRetries)
					sql.exec(
						'UPDATE pushes SET attempt = attempt + 1, due_at = ? WHERE id = ?',
						this.clock() + minute,
						pushId
					);
				else sql.exec('DELETE FROM pushes WHERE id = ?', pushId);
				if (outcome === 'refused') console.error('Push refused');
			})
		);
	}

	// ── The real-time channel ────────────────────────────────────────────────────────────────────────────

	/**
	 * Opens the real-time channel with the Hibernation API, so an idle connection costs nothing. The socket is
	 * tagged with its device, which removing the device closes (code 4001).
	 */
	private openChannel(request: Request, session: Session) {
		if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
			fail(426, 'upgrade_required');
		const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
		this.ctx.acceptWebSocket(server, [session.deviceId]);
		server.serializeAttachment({
			deviceId: session.deviceId,
			memberId: session.memberId,
			connectedAt: Date.now()
		} satisfies Attachment);
		server.send(JSON.stringify({ type: 'hello', rev: this.rev() } satisfies ServerMessage));
		return new Response(null, { status: 101, webSocket: client });
	}

	private broadcast(message: ServerMessage) {
		const text = JSON.stringify(message);
		for (const socket of this.ctx.getWebSockets()) {
			try {
				socket.send(text);
			} catch {
				// Closing; its app catches up when it connects again.
			}
		}
	}

	/** Apps send only `ping`, which the auto-response answers; anything else is ignored. */
	override async webSocketMessage() {}

	override async webSocketClose(ws: WebSocket, code: number, reason: string) {
		// Completes the closing handshake where the runtime doesn't already reply to a close.
		try {
			ws.close(code, reason);
		} catch {
			// Already closed.
		}
	}
}
