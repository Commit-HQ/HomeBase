// Test doubles for the store (src/lib/store/*.test.ts): a cache in memory that keeps what IndexedDB would
// (structured clones, so a Svelte proxy or a function fails here as it would there), and a server that answers
// like the family's Durable Object: idempotent by id, a rev for every row written, and a network that can fail.

import type { EntityRecord, SyncPage, SyncRecord } from '../api.ts';
import type { Cache, Loaded } from './cache.ts';
import { isNewer, requestOf, type Pending, type Write } from './model.ts';

export function memoryCache(): Cache & { snapshot(): Loaded } {
	let records = new Map<string, EntityRecord>();
	let rev = 0;
	let pending: Pending[] = [];
	let seq = 0;
	const snapshot = (): Loaded =>
		structuredClone({ records: [...records.values()], rev, pending: [...pending] });
	return {
		snapshot,
		async load() {
			return snapshot();
		},
		async save(list, newRev) {
			for (const item of structuredClone(list)) {
				const key = `${item.entity}/${item.record.id}`;
				if (isNewer(item, records.get(key)?.record)) records.set(key, item);
			}
			if (newRev !== null) rev = newRev;
		},
		async enqueue(write, shows, at) {
			const item = structuredClone({ seq: ++seq, write, shows: [...shows], at });
			pending.push(item);
			return structuredClone(item);
		},
		async dequeue(id) {
			pending = pending.filter((item) => item.seq !== id);
		},
		async pending() {
			return structuredClone(pending);
		},
		async clear() {
			records = new Map();
			rev = 0;
			pending = [];
		}
	};
}

/** A record as the server keeps one: what the app sent, with what sync adds. */
const stored = (record: Record<string, unknown>, rev: number) =>
	({ ...record, rev, updatedAt: 0, updatedBy: null, deleted: false }) as unknown as SyncRecord;

/**
 * A family server for the store's tests: PUT/DELETE of events and overrides, confirmations, and sync, each
 * idempotent as worker/family.ts is. `offline` makes every request fail before it arrives; `loseAnswers` makes
 * the server do the work and the answer get lost, the case that tempts an outbox to send twice.
 */
export function fakeServer() {
	let rev = 0;
	const rows = new Map<string, EntityRecord>();
	const received: Array<{ method: string; path: string }> = [];
	const server = {
		offline: false,
		loseAnswers: false,
		received,
		rows,
		/** How many records were created, by entity, tombstones included. */
		count(entity: EntityRecord['entity']) {
			return [...rows.values()].filter((item) => item.entity === entity).length;
		},
		/** The fetch the store gets: `{status, json}`, status 0 without a network. */
		async send(method: string, path: string, body?: unknown) {
			if (server.offline) return { status: 0, json: undefined };
			received.push({ method, path });
			const answer = handle(method, path, body);
			if (server.loseAnswers) return { status: 0, json: undefined };
			return answer;
		},
		/** Another device's write, as the channel would announce it. */
		write(entity: EntityRecord['entity'], record: object) {
			const item = {
				entity,
				record: stored(record as Record<string, unknown>, ++rev)
			} as EntityRecord;
			rows.set(`${entity}/${item.record.id}`, item);
			return item;
		}
	};

	function handle(method: string, path: string, body: unknown): { status: number; json: unknown } {
		if (method === 'GET' && path.startsWith('/api/sync')) {
			const since = Number(new URL(path, 'http://x').searchParams.get('since'));
			const records = [...rows.values()]
				.filter((item) => item.record.rev > since)
				.sort((a, b) => a.record.rev - b.record.rev);
			const page: SyncPage = { records: records.slice(0, 2), rev, more: records.length > 2 };
			if (page.more) page.rev = page.records.at(-1)!.record.rev;
			return { status: 200, json: page };
		}
		const put = /^\/api\/(events|overrides|members|confirmations|lists|items)\/([^/]+)$/.exec(path);
		if (put && method === 'PUT') {
			const entity = put[1] as 'events';
			const key = `${entity}/${put[2]}`;
			const kept = rows.get(key);
			const next = { ...(body as object), id: put[2] };
			if (!kept || JSON.stringify(strip(kept.record)) !== JSON.stringify(strip(next)))
				rows.set(key, { entity, record: stored(next, ++rev) } as EntityRecord);
			return { status: 200, json: { record: rows.get(key)!.record, rev } };
		}
		if (put && method === 'DELETE') {
			const key = `${put[1]}/${put[2]}`;
			const kept = rows.get(key);
			if (!kept) return { status: 404, json: { error: 'not_found' } };
			if (!kept.record.deleted)
				rows.set(key, {
					...kept,
					record: { ...kept.record, deleted: true, rev: ++rev }
				} as EntityRecord);
			return { status: 200, json: { record: rows.get(key)!.record, rev } };
		}
		const confirm = /^\/api\/occurrences\/([^/]+)\/([^/]+)\/(done|snooze)$/.exec(path);
		if (confirm && method === 'POST') {
			const { id } = body as { id: string };
			const key = `confirmations/${id}`;
			if (!rows.has(key))
				rows.set(key, {
					entity: 'confirmations',
					record: stored(
						{ id, eventId: confirm[1], occurrence: confirm[2], state: 'done', until: null },
						++rev
					)
				} as EntityRecord);
			return { status: 200, json: { record: rows.get(key)!.record, rev } };
		}
		return { status: 404, json: { error: 'not_found' } };
	}

	return server;
}

/** A record's own fields, without what the server adds. */
function strip(record: object) {
	const {
		rev: _rev,
		updatedAt: _at,
		updatedBy: _by,
		deleted: _deleted,
		...rest
	} = record as Record<string, unknown>;
	return rest;
}

/** A write's path, for counting what reached the server. */
export const pathOf = (write: Write) => requestOf(write).path;
