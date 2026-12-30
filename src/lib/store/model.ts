// The app's copy of the family's records, as plain data and functions, so the rules
// that keep it right are tested without a browser: a record is replaced only by a newer one (by `rev`, which the
// server gives every row it writes), so `sync` pages and channel messages can arrive in any order and any number
// of times; the sync cursor moves only over revs it has really seen; and writes wait in an outbox, in order,
// until the server has answered each one.

import type { EntityName, EntityRecord, SyncRecord } from '../api.ts';

/** Every record the app knows, by entity and id, tombstones too (a later sync must not bring a deleted one back). */
export type Tables = {
	[E in EntityName]: Map<string, Extract<EntityRecord, { entity: E }>['record']>;
};

export function emptyTables(): Tables {
	return {
		members: new Map(),
		events: new Map(),
		overrides: new Map(),
		confirmations: new Map(),
		lists: new Map(),
		items: new Map()
	};
}

/** The entities this version of the app knows. The server is told (`syncPath`), and sends no others. */
export const entityNames = Object.keys(emptyTables()) as readonly EntityName[];

export const syncPath = (since: number) => `/api/sync?since=${since}&know=${entityNames.join()}`;

type Table = Map<string, SyncRecord>;
const table = (tables: Tables, entity: EntityName) => tables[entity] as unknown as Table;

/** Whether a record is news against the one kept, if any: by rev, wherever it's kept (the tables, IndexedDB). */
export const isNewer = (item: EntityRecord, kept: { rev: number } | undefined) =>
	!kept || kept.rev < item.record.rev;

/**
 * Keeps a record if it's newer than the one kept (by rev). Returns whether anything changed: the same record
 * twice, or an older one after a newer, changes nothing. Nor does one of an entity this version doesn't know,
 * which the channel may bring from a newer server.
 */
export function merge(tables: Tables, item: EntityRecord): boolean {
	const own = table(tables, item.entity) as Table | undefined;
	if (!own) return false;
	if (!isNewer(item, own.get(item.record.id))) return false;
	own.set(item.record.id, item.record);
	return true;
}

/** Every record of the tables, for the cache. */
export function allRecords(tables: Tables): EntityRecord[] {
	return entityNames.flatMap((entity) =>
		[...table(tables, entity).values()].map((record) => ({ entity, record }) as EntityRecord)
	);
}

/**
 * Where the next `sync` starts. A channel message moves it only when it's the very next rev: every row the
 * server writes takes the next number and is broadcast in order, so a gap means something was missed (the
 * socket opened later), and the next sync fetches it.
 */
export function advance(cursor: number, rev: number) {
	return rev === cursor + 1 ? rev : cursor;
}

// ── The outbox ─────────────────────────────────────────────────────────────────────────────────────────────

/** A write the app makes, as the API takes it. Every one is idempotent on the server. */
export type Write =
	| { kind: 'put'; entity: Exclude<EntityName, 'confirmations'>; id: string; body: unknown }
	| { kind: 'delete'; entity: EntityName; id: string }
	/** "This and following": `body` is `{from, next: {id, ...fields}}`. */
	| { kind: 'split'; eventId: string; body: { from: string; next: { id: string } } }
	| {
			kind: 'confirm';
			eventId: string;
			occurrence: string;
			state: 'done' | 'snoozed';
			body: { id: string; minutes?: number | 'tomorrow' };
	  };

/** A write waiting for the server's answer, and what the app shows meanwhile. */
export interface Pending {
	/** Its place in the queue (IndexedDB's key): writes go in this order. */
	seq: number;
	write: Write;
	/** The records as they'll be, shown at once (optimistic), until the server's own arrive. */
	shows: EntityRecord[];
	/** When it was made (ms), for /dijagnostika. */
	at: number;
}

export function requestOf(write: Write): { method: string; path: string; body?: unknown } {
	switch (write.kind) {
		case 'put':
			return { method: 'PUT', path: `/api/${write.entity}/${write.id}`, body: write.body };
		case 'delete':
			return { method: 'DELETE', path: `/api/${write.entity}/${write.id}` };
		case 'split':
			return { method: 'POST', path: `/api/events/${write.eventId}/split`, body: write.body };
		case 'confirm':
			return {
				method: 'POST',
				path: `/api/occurrences/${write.eventId}/${write.occurrence}/${write.state === 'done' ? 'done' : 'snooze'}`,
				body: write.body
			};
	}
}

/** The records in a server's answer to a write: `{record}` (PUT, DELETE, confirm) or `{records}` (split). */
export function answerRecords(write: Write, answer: unknown): EntityRecord[] {
	const body = (answer ?? {}) as { record?: SyncRecord; records?: Array<EntityRecord | null> };
	if (Array.isArray(body.records))
		return body.records.filter((item): item is EntityRecord => Boolean(item?.record));
	if (!body.record) return [];
	const entity: EntityName =
		write.kind === 'put' || write.kind === 'delete'
			? write.entity
			: write.kind === 'confirm'
				? 'confirmations'
				: 'events';
	return [{ entity, record: body.record } as EntityRecord];
}

/** What sending a write came to. */
export type Outcome =
	/** The server took it (2xx), or had it already: its records. */
	| { kind: 'done'; records: EntityRecord[] }
	/** No answer, or not the server's own (5xx, 429, a page put in between): try again later, in the same order. */
	| { kind: 'retry' }
	/** The server refused it for good (4xx): it never will, so it goes. */
	| { kind: 'refused'; code: string }
	/** This device has no session any more. */
	| { kind: 'signedOut' };

/** An HTTP answer as an outcome. Status 0 is no answer at all. */
export function outcomeOf(write: Write, status: number, answer: unknown): Outcome {
	if (status >= 200 && status < 300) return { kind: 'done', records: answerRecords(write, answer) };
	if (status === 401) return { kind: 'signedOut' };
	if (status === 0 || status === 408 || status === 429 || status >= 500) return { kind: 'retry' };
	// Every refusal of ours says why (worker/http.ts). One that doesn't came from something on the way, such as
	// Cloudflare's own block page or a hotel's Wi-Fi, and mustn't cost what was typed.
	const code = (answer as { error?: unknown } | null | undefined)?.error;
	return typeof code === 'string' ? { kind: 'refused', code } : { kind: 'retry' };
}

export type Settled = Extract<Outcome, { kind: 'done' | 'refused' }>;

/**
 * Sends the queue, oldest first, one at a time. A write leaves the queue only once the server has answered
 * it (`done` or `refused`), so none is lost; one with no answer stops the run there, so none overtakes another;
 * and the server is idempotent by each write's id, so one sent again after a lost answer is still one. Together:
 * every write arrives exactly once. Returns why it stopped.
 */
export async function flushQueue(
	queue: () => readonly Pending[],
	send: (write: Write) => Promise<Outcome>,
	settle: (pending: Pending, outcome: Settled) => Promise<void>
): Promise<'empty' | 'retry' | 'signedOut'> {
	for (;;) {
		const next = queue()[0];
		if (!next) return 'empty';
		const outcome = await send(next.write);
		if (outcome.kind === 'retry' || outcome.kind === 'signedOut') return outcome.kind;
		await settle(next, outcome);
	}
}

/**
 * What the screens see: the server's records with the outbox's shown on top, in the outbox's order, until each
 * write is answered. The last write wins on the server too.
 */
export function overlay(tables: Tables, pending: readonly Pending[]): Tables {
	if (!pending.length) return tables;
	const out = emptyTables();
	for (const entity of entityNames) {
		const copy = table(out, entity);
		for (const [id, record] of table(tables, entity)) copy.set(id, record);
	}
	for (const { shows } of pending)
		for (const item of shows) table(out, item.entity).set(item.record.id, item.record);
	return out;
}

/** The records of an entity that aren't tombstones. */
export function live<E extends EntityName>(tables: Tables, entity: E) {
	return [...table(tables, entity).values()].filter(
		(record) => !record.deleted
	) as unknown as Array<Extract<EntityRecord, { entity: E }>['record']>;
}
