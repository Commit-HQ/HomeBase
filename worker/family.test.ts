// The Worker and the family's Durable Object, in workerd with wrangler.jsonc's bindings
// (@cloudflare/vitest-plugin; CHANGELOG.md 0.1.0 says why this one).

import { reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, describe, expect, it } from 'vitest';
import { migrations, type Family } from './family.ts';

// The family's access, and the WebSocket that now needs a session, are in access.test.ts.

const origin = 'https://homebase.example';
const api = (path: string, init?: RequestInit) => exports.default.fetch(`${origin}${path}`, init);
const family = () => env.FAMILY.get(env.FAMILY.idFromName('family'));

afterEach(() => reset());

/** The calendar's tables (step 4), which an installation from before 0.3.0 doesn't have. */
const calendarTables = ['events', 'event_members', 'overrides', 'confirmations'];
const dropCalendar = (sql: SqlStorage) => {
	dropReminders(sql);
	for (const table of calendarTables) sql.exec(`DROP TABLE ${table}`);
};
/** What step 5 added, for reminders. */
const dropReminders = (sql: SqlStorage) => {
	dropLists(sql);
	sql.exec('DROP TABLE pushes');
	sql.exec('DROP INDEX confirmations_until');
	for (const column of ['morning', 'evening'])
		sql.exec(`ALTER TABLE members DROP COLUMN ${column}`);
};

/** What step 10 added. */
const dropRemind = (sql: SqlStorage) => sql.exec('ALTER TABLE events DROP COLUMN remind');

/** What step 8 added. */
const dropLanguage = (sql: SqlStorage) => sql.exec('ALTER TABLE devices DROP COLUMN language');

/** What step 6 added. */
const listTables = ['lists', 'list_items'];
const dropLists = (sql: SqlStorage) => {
	dropRemind(sql);
	dropLanguage(sql);
	for (const table of listTables) sql.exec(`DROP TABLE ${table}`);
};

const connect = (headers: Record<string, string>) =>
	api('/api/ws', { headers: { Upgrade: 'websocket', ...headers } });

describe('GET /api/state', () => {
	it('answers from the Durable Object, with the schema version and its clock', async () => {
		const response = await api('/api/state');
		expect(response.status).toBe(200);
		const state = (await response.json()) as Record<string, unknown>;
		expect(state).toMatchObject({ empty: true, signedIn: false, version: migrations.length });
		// The server's own Temporal, in the family's zone.
		expect(Temporal.ZonedDateTime.from(String(state.now)).timeZoneId).toBe('Europe/Zagreb');
	});

	it('carries the API security headers', async () => {
		const response = await api('/api/state');
		expect(response.headers.get('Cache-Control')).toBe('private, no-store');
		expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
		expect(response.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
	});

	it('refuses a change from another site', async () => {
		const foreign = await api('/api/state', {
			method: 'POST',
			headers: { Origin: 'https://evil.example' }
		});
		expect(foreign.status).toBe(403);
		// From this address it gets as far as the session, which it doesn't have.
		const unknown = await api('/api/nothing', { method: 'POST', headers: { Origin: origin } });
		expect(unknown.status).toBe(401);
		// Outside /api, nothing reaches the object.
		expect((await api('/elsewhere')).status).toBe(404);
	});
});

describe('the schema', () => {
	it('is migrated to the newest version, once', async () => {
		await runInDurableObject(family(), (instance: Family, state) => {
			const { sql } = state.storage;
			const version = () =>
				sql.exec<{ version: number }>('SELECT version FROM schema_version').one().version;
			expect(version()).toBe(migrations.length);
			const meta = Object.fromEntries(
				sql
					.exec<{ key: string; value: string }>('SELECT key, value FROM meta')
					.toArray()
					.map((row) => [row.key, row.value])
			);
			expect(meta).toEqual({ rev: '0', timezone: 'Europe/Zagreb' });
			// The access tables, empty until the family is set up.
			for (const table of [
				'members',
				'devices',
				'push_subscriptions',
				'join_codes',
				'attempts',
				'tickets',
				'pushes',
				...calendarTables,
				...listTables
			])
				expect(sql.exec(`SELECT COUNT(*) AS n FROM ${table}`).one().n, table).toBe(0);
			// Running the migrations again changes nothing.
			(instance as unknown as { migrate(): void }).migrate();
			expect(version()).toBe(migrations.length);
			expect(sql.exec('SELECT * FROM schema_version').toArray()).toHaveLength(1);
			expect(sql.exec('SELECT * FROM meta').toArray()).toHaveLength(2);
		});
	});

	it('brings the first installation up to date without losing what it had', async () => {
		// An object at version 1, as first deployed, with a change counted.
		await runInDurableObject(family(), (instance: Family, state) => {
			const { sql } = state.storage;
			dropCalendar(sql);
			for (const table of [
				'tickets',
				'attempts',
				'join_codes',
				'push_subscriptions',
				'devices',
				'members'
			])
				sql.exec(`DROP TABLE ${table}`);
			sql.exec("UPDATE meta SET value = '7' WHERE key = 'rev'");
			sql.exec('UPDATE schema_version SET version = 1');
			(instance as unknown as { migrate(): void }).migrate();
			expect(sql.exec('SELECT version FROM schema_version').one().version).toBe(migrations.length);
			expect(sql.exec("SELECT value FROM meta WHERE key = 'rev'").one().value).toBe('7');
			expect(sql.exec('SELECT COUNT(*) AS n FROM members').one().n).toBe(0);
		});
	});

	it('brings a 0.2.0 installation up to date, keeping its codes and tickets as ordinary ones', async () => {
		await runInDurableObject(family(), (instance: Family, state) => {
			const { sql } = state.storage;
			// The tables as 0.2.0 (version 2) made them, with a code and a ticket waiting.
			dropCalendar(sql);
			for (const table of ['join_codes', 'tickets']) sql.exec(`DROP TABLE ${table}`);
			sql.exec(
				'CREATE TABLE join_codes (code_hash TEXT PRIMARY KEY, created_by TEXT, expires_at INTEGER NOT NULL) STRICT'
			);
			sql.exec(
				"CREATE TABLE tickets (ticket_hash TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('setup', 'join')), expires_at INTEGER NOT NULL) STRICT"
			);
			sql.exec("INSERT INTO join_codes VALUES ('code-hash', NULL, 1)");
			sql.exec("INSERT INTO tickets VALUES ('ticket-hash', 'join', 1)");
			sql.exec('UPDATE schema_version SET version = 2');
			(instance as unknown as { migrate(): void }).migrate();
			expect(sql.exec('SELECT version FROM schema_version').one().version).toBe(migrations.length);
			expect(sql.exec('SELECT code_hash, member_id FROM join_codes').toArray()).toEqual([
				{ code_hash: 'code-hash', member_id: null }
			]);
			expect(sql.exec('SELECT ticket_hash, member_id FROM tickets').toArray()).toEqual([
				{ ticket_hash: 'ticket-hash', member_id: null }
			]);
		});
	});

	it('brings a 0.2.1 installation up to date with the calendar, keeping its members and rev', async () => {
		await runInDurableObject(family(), (instance: Family, state) => {
			const { sql } = state.storage;
			dropCalendar(sql);
			sql.exec(
				"INSERT INTO members (id, name, color, glyph, sort, rev, updated_at) VALUES ('m', 'Ana', 'blue', 'A', 0, 3, 1)"
			);
			sql.exec("UPDATE meta SET value = '3' WHERE key = 'rev'");
			sql.exec('UPDATE schema_version SET version = 3');
			(instance as unknown as { migrate(): void }).migrate();
			expect(sql.exec('SELECT version FROM schema_version').one().version).toBe(migrations.length);
			// Step 5 gives every member a new rev, so apps get the record's new fields.
			expect(sql.exec("SELECT value FROM meta WHERE key = 'rev'").one().value).toBe('4');
			expect(sql.exec('SELECT name FROM members').toArray()).toEqual([{ name: 'Ana' }]);
			for (const table of [...calendarTables, ...listTables])
				expect(sql.exec(`SELECT COUNT(*) AS n FROM ${table}`).one().n, table).toBe(0);
			// Every synced table has the sync columns and an index on rev.
			for (const table of ['members', 'events', 'overrides', 'confirmations', ...listTables]) {
				const columns = sql
					.exec<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`)
					.toArray()
					.map(({ name }) => name);
				expect(columns, table).toEqual(
					expect.arrayContaining(['id', 'rev', 'updated_at', 'updated_by', 'deleted'])
				);
				const indexes = sql
					.exec<{ name: string }>(`SELECT name FROM pragma_index_list('${table}')`)
					.toArray()
					.map(({ name }) => name);
				expect(indexes, table).toContain(`${table}_rev`);
			}
		});
	});
});

describe('the step to reminders', () => {
	it('gives members both reviews and a new rev each, in their order, past everything known', async () => {
		await runInDurableObject(family(), (instance: Family, state) => {
			const { sql } = state.storage;
			dropReminders(sql);
			for (const [id, rev] of [
				['ana', 3],
				['marko', 1],
				['ema', 7]
			] as const)
				sql.exec(
					"INSERT INTO members (id, name, color, glyph, sort, rev, updated_at) VALUES (?1, ?1, 'blue', 'A', 0, ?2, 1)",
					id,
					rev
				);
			sql.exec("UPDATE meta SET value = '12' WHERE key = 'rev'");
			sql.exec('UPDATE schema_version SET version = 4');
			(instance as unknown as { migrate(): void }).migrate();
			expect(
				sql.exec('SELECT id, rev, morning, evening FROM members ORDER BY rowid').toArray()
			).toEqual([
				{ id: 'ana', rev: 13, morning: 1, evening: 1 },
				{ id: 'marko', rev: 14, morning: 1, evening: 1 },
				{ id: 'ema', rev: 15, morning: 1, evening: 1 }
			]);
			expect(sql.exec("SELECT value FROM meta WHERE key = 'rev'").one().value).toBe('15');
		});
	});
});

describe('the step to exact reminders', () => {
	it('leaves every event of a 0.9.0 family as it was, without one', async () => {
		await runInDurableObject(family(), (instance: Family, state) => {
			const { sql } = state.storage;
			dropRemind(sql);
			sql.exec(
				"INSERT INTO events (id, kind, title, start_date, end_date, start_time, profile, rev, updated_at) VALUES ('zubar', 'event', 'Zubar', '2027-01-04', '2027-01-04', '17:00', 'uporno', 4, 1)"
			);
			const [before] = sql.exec('SELECT * FROM events').toArray();
			sql.exec('UPDATE schema_version SET version = 9');
			(instance as unknown as { migrate(): void }).migrate();
			expect(sql.exec('SELECT * FROM events').toArray()).toEqual([{ ...before, remind: null }]);
		});
	});
});

describe('GET /api/ws', () => {
	it('refuses a handshake from another site, or without an origin', async () => {
		expect((await connect({ Origin: 'https://evil.example' })).status).toBe(403);
		expect((await connect({})).status).toBe(403);
	});

	it('needs a session before anything else', async () => {
		expect((await connect({ Origin: origin })).status).toBe(401);
		expect((await api('/api/ws')).status).toBe(401);
	});
});

describe('the web app manifest', () => {
	const manifest = async (userAgent: string) =>
		(await (
			await api('/api/manifest.webmanifest', { headers: { 'User-Agent': userAgent } })
		).json()) as Record<string, unknown>;

	it('starts at / on Android, where Chrome needs start_url to install', async () => {
		const android = await manifest(
			'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Mobile Safari/537.36'
		);
		expect(android).toMatchObject({
			name: 'HomeBase',
			start_url: '/',
			scope: '/',
			display: 'standalone'
		});
		expect(android.icons).toHaveLength(4);
	});

	it('describes itself in the browser’s language', async () => {
		const described = async (languages: string) => {
			const response = await api('/api/manifest.webmanifest', {
				headers: { 'Accept-Language': languages }
			});
			expect(response.headers.get('Vary')).toContain('Accept-Language');
			return (await response.json()) as { lang: string; description: string };
		};
		expect(await described('hr-HR,hr;q=0.9,en;q=0.8')).toMatchObject({ lang: 'hr' });
		expect(await described('en-GB,en;q=0.9')).toMatchObject({
			lang: 'en',
			description: 'A family calendar that keeps reminding until someone confirms.'
		});
	});

	it('has no start_url on iPhone, so the Home Screen app opens where it was added', async () => {
		const iphone = await manifest(
			'Mozilla/5.0 (iPhone; CPU iPhone OS 27_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Mobile/15E148 Safari/604.1'
		);
		expect(iphone).not.toHaveProperty('start_url');
		expect(iphone).toMatchObject({ name: 'HomeBase', scope: '/' });
	});
});

describe('the step to lists', () => {
	it('leaves a 0.4.0 family as it was: its members, events and rev, and no list yet', async () => {
		await runInDurableObject(family(), (instance: Family, state) => {
			const { sql } = state.storage;
			dropLists(sql);
			sql.exec(
				"INSERT INTO members (id, name, color, glyph, sort, rev, updated_at) VALUES ('ana', 'Ana', 'blue', 'A', 0, 3, 1)"
			);
			sql.exec(
				"INSERT INTO events (id, kind, title, start_date, end_date, rev, updated_at) VALUES ('zubar', 'event', 'Zubar', '2027-01-04', '2027-01-04', 4, 1)"
			);
			sql.exec("UPDATE meta SET value = '4' WHERE key = 'rev'");
			sql.exec('UPDATE schema_version SET version = 5');
			(instance as unknown as { migrate(): void }).migrate();
			expect(sql.exec('SELECT version FROM schema_version').one().version).toBe(migrations.length);
			expect(sql.exec("SELECT value FROM meta WHERE key = 'rev'").one().value).toBe('4');
			expect(sql.exec('SELECT id, rev FROM members').toArray()).toEqual([{ id: 'ana', rev: 3 }]);
			expect(sql.exec('SELECT id, rev FROM events').toArray()).toEqual([{ id: 'zubar', rev: 4 }]);
			for (const table of listTables)
				expect(sql.exec(`SELECT COUNT(*) AS n FROM ${table}`).one().n, table).toBe(0);
		});
	});
});

describe('the step to languages', () => {
	it('keeps every device of a 0.7.0 family signed in, in Croatian as it was', async () => {
		await runInDurableObject(family(), (instance: Family, state) => {
			const { sql } = state.storage;
			dropLanguage(sql);
			sql.exec('ALTER TABLE lists DROP COLUMN item_order');
			dropRemind(sql);
			sql.exec(
				"INSERT INTO members (id, name, color, glyph, sort, rev, updated_at) VALUES ('ana', 'Ana', 'blue', 'A', 0, 3, 1)"
			);
			sql.exec(
				"INSERT INTO devices (id, member_id, token_hash, label, created_at, last_seen_at, expires_at) VALUES ('d', 'ana', 'hash', 'iphone', 1, 2, 3)"
			);
			sql.exec('UPDATE schema_version SET version = 7');
			(instance as unknown as { migrate(): void }).migrate();
			expect(sql.exec('SELECT version FROM schema_version').one().version).toBe(migrations.length);
			expect(sql.exec('SELECT * FROM devices').toArray()).toEqual([
				{
					id: 'd',
					member_id: 'ana',
					token_hash: 'hash',
					label: 'iphone',
					created_at: 1,
					last_seen_at: 2,
					expires_at: 3,
					language: 'hr'
				}
			]);
		});
	});
});

describe('the step to papers and ticks', () => {
	it('puts each list on its own paper, keeps what was ticked off as a tick, and sends it all again', async () => {
		await runInDurableObject(family(), (instance: Family, state) => {
			const { sql } = state.storage;
			// The lists as 0.5.0 (version 6) made them.
			dropLists(sql);
			sql.exec(migrations[5]!);
			for (const [id, sort, rev, deleted] of [
				['kupovina', 0, 9, 0],
				['obrisan', 1, 4, 1],
				['ljekarna', 2, 5, 0]
			] as const)
				sql.exec(
					'INSERT INTO lists (id, name, sort, rev, updated_at, deleted) VALUES (?1, ?1, ?2, ?3, 1, ?4)',
					id,
					sort,
					rev,
					deleted
				);
			for (const [id, doneAt, doneBy, rev, deleted] of [
				['mlijeko', null, null, 8, 0],
				['kruh', 1000, 'ana', 7, 0],
				['sir', 2000, null, 6, 1]
			] as const)
				sql.exec(
					"INSERT INTO list_items (id, list_id, text, added_at, done_at, done_by, rev, updated_at, deleted) VALUES (?1, 'kupovina', ?1, 1, ?2, ?3, ?4, 1, ?5)",
					id,
					doneAt,
					doneBy,
					rev,
					deleted
				);
			sql.exec("UPDATE meta SET value = '9' WHERE key = 'rev'");
			sql.exec('UPDATE schema_version SET version = 6');
			(instance as unknown as { migrate(): void }).migrate();
			expect(sql.exec('SELECT version FROM schema_version').one().version).toBe(migrations.length);
			expect(sql.exec('SELECT id, color, sorting, rev FROM lists ORDER BY rev').toArray()).toEqual([
				{ id: 'obrisan', color: 'yellow', sorting: 'added', rev: 10 },
				{ id: 'ljekarna', color: 'pink', sorting: 'added', rev: 11 },
				{ id: 'kupovina', color: 'yellow', sorting: 'added', rev: 12 }
			]);
			expect(sql.exec('SELECT id, ticks, rev FROM list_items ORDER BY rev').toArray()).toEqual([
				{ id: 'sir', ticks: '[{"at":2000,"by":null}]', rev: 13 },
				{ id: 'kruh', ticks: '[{"at":1000,"by":"ana"}]', rev: 14 },
				{ id: 'mlijeko', ticks: '[]', rev: 15 }
			]);
			expect(sql.exec("SELECT value FROM meta WHERE key = 'rev'").one().value).toBe('15');
		});
	});
});
