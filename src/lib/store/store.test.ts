// The store's behaviour: records merge by rev, whatever the order and however often they
// come; the sync cursor never skips a change; writes in the outbox reach the server exactly once and in order,
// through offline spells and lost answers; the cache gives back what the store kept; and a 401 signs out.

import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import type { EntityRecord, ServerMessage } from '../api.ts';
import {
	advance,
	emptyTables,
	flushQueue,
	merge,
	outcomeOf,
	overlay,
	type Outcome,
	type Pending,
	type Write
} from './model.ts';
import { confirmation, sendOutbox } from './outbox.ts';
import { Store } from './store.svelte.ts';
import { fakeServer, memoryCache, pathOf } from './testing.ts';

const event = (id: string, title: string, rev: number, deleted = false) =>
	({
		entity: 'events',
		record: {
			id,
			kind: 'event',
			title,
			notes: '',
			startDate: '2027-01-04',
			endDate: '2027-01-04',
			startTime: '17:00',
			endTime: null,
			firstStep: null,
			travelMin: null,
			profile: 'obicno',
			repeat: null,
			lead: null,
			members: [],
			rev,
			updatedAt: 0,
			updatedBy: null,
			deleted
		}
	}) as EntityRecord;

const fields = (title: string) => {
	const { record } = event('x', title, 0);
	const {
		id: _id,
		rev: _rev,
		updatedAt: _at,
		updatedBy: _by,
		deleted: _deleted,
		...rest
	} = record as unknown as Record<string, unknown>;
	return rest;
};

const create = (id: string, title: string): [Write, EntityRecord[]] => [
	{ kind: 'put', entity: 'events', id, body: fields(title) },
	[event(id, title, 0)]
];

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function storeOn(server = fakeServer(), cache = memoryCache()) {
	const onSignedOut = vi.fn();
	const store = new Store({ cache, send: server.send, onSignedOut, clock: () => 0 });
	return { store, server, cache, onSignedOut };
}

/** Lets the store's background work (flushes after a write) finish. */
const settle = async (store: Store) => {
	for (let i = 0; i < 5; i++) {
		await store.flush();
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
};

describe('merge', () => {
	it('keeps a record only if it is newer, so repeats and old copies change nothing', () => {
		const tables = emptyTables();
		expect(merge(tables, event('a', 'Zubar', 2))).toBe(true);
		expect(merge(tables, event('a', 'Zubar', 2))).toBe(false);
		expect(merge(tables, event('a', 'Stari zubar', 1))).toBe(false);
		expect(tables.events.get('a')?.title).toBe('Zubar');
		expect(merge(tables, event('a', 'Zubar', 3, true))).toBe(true);
		expect(tables.events.get('a')?.deleted).toBe(true);
	});

	it('ends the same whatever order and however often records come (fast-check)', () => {
		const records = fc.array(
			fc.record({ id: fc.constantFrom('a', 'b', 'c'), rev: fc.integer({ min: 1, max: 30 }) }),
			{ maxLength: 30 }
		);
		fc.assert(
			fc.property(records, fc.func(fc.integer()), (list, order) => {
				const unique = [...new Map(list.map((item) => [item.rev, item])).values()];
				const one = emptyTables();
				const two = emptyTables();
				for (const item of unique) merge(one, event(item.id, `t${item.rev}`, item.rev));
				const shuffled = [...unique, ...unique].sort((a, b) => order(a) - order(b));
				for (const item of shuffled) merge(two, event(item.id, `t${item.rev}`, item.rev));
				expect([...two.events.entries()].sort()).toEqual([...one.events.entries()].sort());
			}),
			{ numRuns: 1000 }
		);
	});
});

describe('the sync cursor', () => {
	it('moves over a channel message only when it is the very next rev', () => {
		expect(advance(4, 5)).toBe(5);
		expect(advance(4, 7)).toBe(4);
		expect(advance(4, 3)).toBe(4);
	});

	it('follows sync pages until there is no more, and a gap in the channel waits for the next sync', async () => {
		const { store, server } = storeOn();
		for (let i = 1; i <= 5; i++) server.write('events', event(uuid(i), `E${i}`, 0).record);
		await store.start();
		expect(store.events.map(({ title }) => title).sort()).toEqual(['E1', 'E2', 'E3', 'E4', 'E5']);
		expect(store.rev).toBe(5);
		// rev 6 written while the socket was closed: rev 7 shows, but the cursor stays for sync to fetch 6.
		server.write('events', event(uuid(6), 'E6', 0).record);
		const seventh = server.write('events', event(uuid(7), 'E7', 0).record);
		store.receive({ type: 'change', op: 'upsert', rev: 7, ...seventh } as ServerMessage);
		expect(store.events.some(({ title }) => title === 'E7')).toBe(true);
		expect(store.rev).toBe(5);
		await store.sync();
		expect(store.events.some(({ title }) => title === 'E6')).toBe(true);
		expect(store.rev).toBe(7);
	});

	it('takes the same change twice, from the channel and from sync, as one', async () => {
		const { store, server } = storeOn();
		await store.start();
		const item = server.write('events', event(uuid(1), 'Zubar', 0).record);
		store.receive({ type: 'change', op: 'upsert', rev: 1, ...item } as ServerMessage);
		store.receive({ type: 'change', op: 'upsert', rev: 1, ...item } as ServerMessage);
		await store.sync();
		expect(store.events).toHaveLength(1);
		expect(store.rev).toBe(1);
	});
});

describe('the outbox', () => {
	it('shows a write at once and replaces it with the server’s record', async () => {
		const { store, server } = storeOn();
		await store.start();
		server.offline = true;
		await store.write(...create(uuid(1), 'Zubar'));
		expect(store.events.map(({ title }) => title)).toEqual(['Zubar']);
		expect(store.pendingCount).toBe(1);
		server.offline = false;
		await settle(store);
		expect(store.pendingCount).toBe(0);
		expect(store.events[0]?.rev).toBeGreaterThan(0);
	});

	it('sends 3 entries and a Done made offline exactly once, in order, after lost answers too', async () => {
		const { store, server } = storeOn();
		await store.start();
		server.received.length = 0;
		server.offline = true;
		for (let i = 1; i <= 3; i++) await store.write(...create(uuid(i), `Unos ${i}`));
		await store.write(
			{
				kind: 'confirm',
				eventId: uuid(1),
				occurrence: '2027-01-04',
				state: 'done',
				body: { id: uuid(9) }
			},
			[]
		);
		await settle(store);
		expect(server.received).toEqual([]);
		// Back, but the first answers get lost on the way: the server did the work, the app didn't hear.
		server.offline = false;
		server.loseAnswers = true;
		await store.flush();
		server.loseAnswers = false;
		await settle(store);
		expect(store.pendingCount).toBe(0);
		expect(server.count('events')).toBe(3);
		expect(server.count('confirmations')).toBe(1);
		const paths = server.received.map(({ path }) => path);
		expect(paths.indexOf(`/api/events/${uuid(1)}`)).toBeLessThan(
			paths.indexOf(`/api/events/${uuid(2)}`)
		);
	});

	it('any pattern of failures still gives every write exactly once, in order (fast-check)', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 1, max: 6 }),
				fc.array(fc.constantFrom('ok', 'offline', 'lost'), { minLength: 1, maxLength: 40 }),
				async (count, network) => {
					const server = fakeServer();
					const queue: Pending[] = Array.from({ length: count }, (_, i) => {
						const [write, shows] = create(uuid(i + 1), `Unos ${i}`);
						return { seq: i + 1, write, shows, at: 0 };
					});
					const put = async (write: Write): Promise<Outcome> => {
						const { status, json } = await server.send('PUT', pathOf(write), {
							...(write as { body: object }).body
						});
						return outcomeOf(write, status, json);
					};
					let step = 0;
					const flaky = (write: Write) => {
						const mode = network[step++ % network.length];
						server.offline = mode === 'offline';
						server.loseAnswers = mode === 'lost';
						return put(write);
					};
					let pending = [...queue];
					const done = async (item: Pending) => {
						pending = pending.filter(({ seq }) => seq !== item.seq);
					};
					for (let round = 0; round < network.length; round++)
						await flushQueue(() => pending, flaky, done);
					// Once the network behaves, nothing is left and nothing came twice.
					server.offline = false;
					server.loseAnswers = false;
					await flushQueue(() => pending, put, done);
					expect(pending).toEqual([]);
					expect(server.count('events')).toBe(count);
					const firsts = queue.map((item) =>
						server.received.findIndex(({ path }) => path === pathOf(item.write))
					);
					expect(firsts).toEqual([...firsts].sort((a, b) => a - b));
				}
			),
			{ numRuns: 300 }
		);
	});

	it('drops a write the server refuses for good, and says so', async () => {
		const { store } = storeOn();
		await store.start();
		await store.write({ kind: 'delete', entity: 'events', id: uuid(5) }, []);
		await settle(store);
		expect(store.pendingCount).toBe(0);
		expect(store.problem).toBe('not_found');
	});

	it('keeps a write that something other than the server turned away', () => {
		const [write] = create(uuid(1), 'Zubar');
		// A page of the network's own: not JSON, or not in the API's words.
		expect(outcomeOf(write, 403, undefined)).toEqual({ kind: 'retry' });
		expect(outcomeOf(write, 404, { message: 'blocked' })).toEqual({ kind: 'retry' });
		expect(outcomeOf(write, 410, { error: 'deleted' })).toEqual({
			kind: 'refused',
			code: 'deleted'
		});
	});

	it('refuses an edit offline instead of queueing it', async () => {
		const { store, server } = storeOn();
		await store.start();
		server.offline = true;
		await store.sync();
		expect(await store.write(...create(uuid(1), 'Zubar'), { needsNetwork: true })).toBe('offline');
		expect(store.pendingCount).toBe(0);
	});

	it('overlays writes in order over the server’s records', () => {
		const tables = emptyTables();
		merge(tables, event('a', 'Server', 5));
		const shown = overlay(tables, [
			{ seq: 1, write: create('a', 'Prvo')[0], shows: [event('a', 'Prvo', 0)], at: 0 },
			{ seq: 2, write: create('a', 'Drugo')[0], shows: [event('a', 'Drugo', 0)], at: 0 }
		]);
		expect(shown.events.get('a')?.title).toBe('Drugo');
		expect(tables.events.get('a')?.title).toBe('Server');
	});
});

describe('the outbox the service worker shares', () => {
	const about = { eventId: uuid(1), occurrence: '2027-01-04' };
	const answered = () => confirmation(about, { state: 'done' }, null);

	it('takes "Done" from a notification while the app is open, and both arrive once, in order', async () => {
		const { store, server, cache } = storeOn();
		await store.start();
		server.offline = true;
		await store.write(...create(uuid(1), 'Zubar'));
		await settle(store);
		// The notification's button, with no network: into the same queue, behind the event it's about.
		const { write, shows } = answered();
		await cache.enqueue(write, shows, 0);
		expect(await sendOutbox(cache, server.send)).toBe('retry');
		await settle(store);
		expect(store.pendingCount).toBe(2);
		expect(store.confirmations).toHaveLength(1);

		server.offline = false;
		await settle(store);
		await sendOutbox(cache, server.send);
		expect(store.pendingCount).toBe(0);
		expect(
			server.received.filter(({ method }) => method !== 'GET').map(({ path }) => path)
		).toEqual([`/api/events/${uuid(1)}`, `/api/occurrences/${uuid(1)}/2027-01-04/done`]);
	});

	it('is sent by the service worker with the app closed, which then knows without a network', async () => {
		const cache = memoryCache();
		const server = fakeServer();
		const { write, shows } = answered();
		await cache.enqueue(write, shows, 0);
		expect(await sendOutbox(cache, server.send)).toBe('empty');
		expect(server.count('confirmations')).toBe(1);
		server.offline = true;
		const { store } = storeOn(server, cache);
		await store.start();
		expect(store.pendingCount).toBe(0);
		expect(store.confirmations).toHaveLength(1);
	});

	it('lets go of what the service worker sent meanwhile, and keeps what’s written during the reading', async () => {
		const { store, server, cache } = storeOn();
		await store.start();
		server.offline = true;
		await store.write(...create(uuid(1), 'Zubar'));
		await settle(store);
		server.offline = false;
		await sendOutbox(cache, server.send);
		const flushing = store.flush();
		await store.write(...create(uuid(2), 'Bazen'));
		await flushing;
		await settle(store);
		expect(store.pendingCount).toBe(0);
		expect(server.count('events')).toBe(2);
		expect(server.received.filter(({ path }) => path === `/api/events/${uuid(1)}`)).toHaveLength(1);
	});

	it('keeps showing what the service worker sent, before any sync', async () => {
		const { store, server, cache } = storeOn();
		await store.start();
		server.offline = true;
		await store.write(...create(uuid(1), 'Zubar'));
		await settle(store);
		server.offline = false;
		await sendOutbox(cache, server.send);
		await store.flush();
		expect(store.pendingCount).toBe(0);
		expect(store.events.map(({ title }) => title)).toEqual(['Zubar']);
		expect(server.received.filter(({ path }) => path.startsWith('/api/sync'))).toHaveLength(1);
	});

	it('undoes a Done even before it was sent', async () => {
		const { store, server } = storeOn();
		await store.start();
		server.offline = true;
		const { write, shows } = answered();
		await store.write(write, shows);
		const [own] = store.confirmations;
		await store.write({ kind: 'delete', entity: 'confirmations', id: own!.id }, [
			{ entity: 'confirmations', record: { ...own!, deleted: true } }
		]);
		expect(store.confirmations).toEqual([]);
		server.offline = false;
		await settle(store);
		expect(store.pendingCount).toBe(0);
		expect(store.confirmations).toEqual([]);
		expect([...server.rows.values()].map(({ record }) => record.deleted)).toEqual([true]);
	});

	it('asks to be woken when writes are left waiting', async () => {
		const server = fakeServer();
		const onWaiting = vi.fn();
		const store = new Store({
			cache: memoryCache(),
			send: server.send,
			onSignedOut: () => {},
			onWaiting
		});
		await store.start();
		expect(onWaiting).not.toHaveBeenCalled();
		server.offline = true;
		await store.write(...create(uuid(1), 'Zubar'));
		await settle(store);
		expect(onWaiting).toHaveBeenCalled();
	});
});

describe('the cache', () => {
	it('opens a new store with the same records, cursor and waiting writes', async () => {
		const cache = memoryCache();
		const first = storeOn(fakeServer(), cache);
		first.server.write('events', event(uuid(1), 'Zubar', 0).record);
		await first.store.start();
		first.server.offline = true;
		await first.store.write(...create(uuid(2), 'Bazen'));
		await settle(first.store);

		// Reopened without a network: home draws from the cache alone.
		const offline = fakeServer();
		offline.offline = true;
		const second = storeOn(offline, cache);
		await second.store.start();
		expect(second.store.events.map(({ title }) => title).sort()).toEqual(['Bazen', 'Zubar']);
		expect(second.store.rev).toBe(first.store.rev);
		expect(second.store.pendingCount).toBe(1);
		expect(second.store.isOffline).toBe(true);
	});

	it('is forgotten when the device is signed out', async () => {
		const { store, server, cache, onSignedOut } = storeOn();
		server.write('events', event(uuid(1), 'Zubar', 0).record);
		await store.start();
		const signedOut = { ...server, send: async () => ({ status: 401, json: undefined }) };
		const removed = new Store({
			cache,
			send: signedOut.send,
			onSignedOut,
			clock: () => 0
		});
		await removed.start();
		expect(onSignedOut).toHaveBeenCalled();
		await removed.clear();
		expect(cache.snapshot()).toEqual({ records: [], rev: 0, pending: [] });
		expect(removed.events).toEqual([]);
	});
});

describe('entities of another version', () => {
	it('asks the server only for those it knows', async () => {
		const { store, server } = storeOn();
		await store.start();
		const { path } = server.received[0]!;
		expect(new URL(path, 'http://x').searchParams.get('know')).toBe(
			'members,events,overrides,confirmations,lists,items'
		);
	});

	it('takes no notice of one it has never heard of, and keeps syncing', async () => {
		const { store, server } = storeOn();
		await store.start();
		const strange = server.write('recipes' as 'events', { id: uuid(1) });
		expect(() =>
			store.receive({ type: 'change', op: 'upsert', rev: 1, ...strange } as ServerMessage)
		).not.toThrow();
		server.write('events', event(uuid(2), 'Zubar', 0).record);
		await store.sync();
		expect(store.events.map(({ title }) => title)).toEqual(['Zubar']);
	});
});

describe('the outbox sent by the service worker', () => {
	it('leaves what it sent in the cache, never over something newer', async () => {
		const { store, server, cache } = storeOn();
		await store.start();
		server.offline = true;
		await store.write({ kind: 'put', entity: 'events', id: uuid(1), body: { title: 'Zubar' } }, [
			event(uuid(1), 'Zubar', 0)
		]);
		server.offline = false;
		await sendOutbox(cache, server.send);
		expect(cache.snapshot().pending).toEqual([]);
		expect(cache.snapshot().records.map(({ record }) => record.id)).toEqual([uuid(1)]);
		const newer = { ...cache.snapshot().records[0]!.record, rev: 9 };
		await cache.save([{ entity: 'events', record: newer } as EntityRecord], 9);
		await cache.save([{ entity: 'events', record: { ...newer, rev: 2 } } as EntityRecord], null);
		expect(cache.snapshot().records[0]!.record.rev).toBe(9);
	});
});
