// The family's records on this device: one reactive store of members, the calendar
// (events, overrides, confirmations) and the shared lists. It opens from the cache at once, catches up with `GET /api/sync` (pages of 500,
// again while `more`), takes the channel's `change` messages as they come, and writes through the outbox:
// shown at once, sent in order, each exactly once (src/lib/store/model.ts says how). A 401 means this device was
// removed: the layout then clears it all. The cache and the network are given to it, so the tests run it in Node.

import type { CalendarEvent, Confirmation, Override } from '#lib/calendar';
import type { EntityRecord, MemberRecord, ServerMessage, SyncPage } from '../api.ts';
import type { List, ListItem } from '../lists.ts';
import type { Cache } from './cache.ts';
import {
	advance,
	emptyTables,
	flushQueue,
	live,
	merge,
	outcomeOf,
	overlay,
	requestOf,
	syncPath,
	type Pending,
	type Tables,
	type Write
} from './model.ts';

/** A request to the API: its status (0 without an answer) and JSON. */
export type Send = (
	method: string,
	path: string,
	body?: unknown
) => Promise<{ status: number; json: unknown }>;

export interface StoreOptions {
	cache: Cache;
	send: Send;
	/** The server said 401. */
	onSignedOut: () => void;
	/** Whether the device says it's offline (`navigator.onLine`). */
	deviceOffline?: () => boolean;
	clock?: () => number;
	/** Runs the sending of the outbox while the service worker doesn't (src/lib/store/outbox.ts). */
	exclusively?: <T>(task: () => Promise<T>) => Promise<T>;
	/** Writes are left waiting for the network. */
	onWaiting?: () => void;
}

/** JSON in and out: what IndexedDB and the server get is plain data, never a Svelte proxy. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Runs `task` once at a time; a call while it runs asks for one more run after it. */
function serial(task: () => Promise<void>) {
	let running: Promise<void> | null = null;
	let again = false;
	return () => {
		if (running) {
			again = true;
			return running;
		}
		running = (async () => {
			try {
				do {
					again = false;
					await task();
				} while (again);
			} finally {
				running = null;
			}
		})();
		return running;
	};
}

/** Writes IndexedDB couldn't keep get places from here on, after all of its own. */
const memorySeqs = 1e12;

export class Store {
	/** The cache has been read: the screens can draw. */
	ready = $state(false);
	/** The last request got no answer. */
	offline = $state(false);
	/** The server refused a write for good (its error code), for a calm line; '' when nothing is wrong. */
	problem = $state('');

	#version = $state(0);
	#pending = $state.raw<Pending[]>([]);
	#server: Tables = emptyTables();
	#cursor = 0;
	#memorySeq = memorySeqs;
	#options: StoreOptions;

	constructor(options: StoreOptions) {
		this.#options = options;
	}

	#changes = 0;

	/**
	 * The records changed. Counted outside the state: `#version++` reads it too, and an effect that changes the
	 * store (the layout clears it when signed out) would then wake itself, forever.
	 */
	#changed() {
		this.#version = ++this.#changes;
	}

	/**
	 * The server's records with the outbox's on top. A new object every time: the tables change in place, and a
	 * derived value that is the same object as before wakes nothing that depends on it.
	 */
	readonly view = $derived.by(() => {
		void this.#version;
		return { ...overlay(this.#server, this.#pending) };
	});
	readonly members = $derived<MemberRecord[]>(
		live(this.view, 'members').sort((a, b) => a.sort - b.sort)
	);
	readonly events = $derived<CalendarEvent[]>(live(this.view, 'events'));
	/** Tombstones too: `instances` skips them, and "Move to tomorrow" reads the one it replaces. */
	readonly overrides = $derived<Override[]>([...this.view.overrides.values()]);
	readonly confirmations = $derived<Confirmation[]>(live(this.view, 'confirmations'));
	/** Tombstones too: a family that deleted its first list isn't offered it again (views/lists.ts). */
	readonly lists = $derived<List[]>([...this.view.lists.values()]);
	/** Tombstones too: what was once on a list is offered when it's typed again (views/lists.ts). */
	readonly items = $derived<ListItem[]>([...this.view.items.values()]);

	/** Writes not yet answered. */
	get pendingCount() {
		return this.#pending.length;
	}

	/** The sync cursor: every change up to it is here. */
	get rev() {
		return this.#cursor;
	}

	/** Without a network, as far as the app can tell. */
	get isOffline() {
		return this.offline || Boolean(this.#options.deviceOffline?.());
	}

	/** Reads the cache, then catches up. */
	async start() {
		try {
			const loaded = await this.#options.cache.load();
			for (const item of loaded.records) merge(this.#server, item);
			this.#cursor = Math.max(this.#cursor, loaded.rev);
			const known = new Set(this.#pending.map(({ seq }) => seq));
			this.#pending = [...this.#pending, ...loaded.pending.filter(({ seq }) => !known.has(seq))];
		} catch {
			// No IndexedDB (a private window): the app works from the network alone.
		}
		this.ready = true;
		this.#changed();
		await this.sync();
	}

	/** `GET /api/sync` from the cursor until there's no `more`, then the outbox. One run at a time. */
	readonly sync = serial(async () => {
		for (;;) {
			const { status, json } = await this.#options.send('GET', syncPath(this.#cursor));
			if (status === 401) return this.#signedOut();
			if (status !== 200) {
				if (status === 0) this.offline = true;
				return;
			}
			this.offline = false;
			const page = json as SyncPage;
			const changed = page.records.filter((item) => merge(this.#server, item));
			this.#cursor = Math.max(this.#cursor, page.rev);
			if (changed.length) this.#changed();
			await this.#persist(changed, this.#cursor);
			if (!page.more) break;
		}
		await this.flush();
	});

	/**
	 * The outbox as the cache has it: "Done" from a notification went into it, and out of it, without the app.
	 * What was written here meanwhile stays, as does what the cache couldn't keep.
	 */
	async #readOutbox() {
		const before = new Set(this.#pending.map(({ seq }) => seq));
		let kept: Pending[];
		let known: Set<number>;
		try {
			kept = await this.#options.cache.pending();
			known = new Set(kept.map(({ seq }) => seq));
			// Sent by the service worker, which left the server's answers in the cache: without them, what was just
			// typed would go from the screen until the next sync.
			if ([...before].some((seq) => seq < memorySeqs && !known.has(seq)))
				for (const item of (await this.#options.cache.load()).records) merge(this.#server, item);
		} catch {
			return;
		}
		const own = this.#pending.filter(
			({ seq }) => !known.has(seq) && (!before.has(seq) || seq >= memorySeqs)
		);
		if (!own.length && kept.length === before.size && kept.every(({ seq }) => before.has(seq)))
			return;
		this.#pending = [...kept, ...own].sort((a, b) => a.seq - b.seq);
		this.#changed();
	}

	/** Sends the outbox in order (model.ts `flushQueue`). One run at a time. */
	readonly flush = serial(async () => {
		const exclusively = this.#options.exclusively ?? ((task) => task());
		// Whoever sends now sends these too; the next try is in a moment.
		await exclusively(() => this.#flush()).catch(() => {});
		if (this.#pending.length) this.#options.onWaiting?.();
	});

	async #flush() {
		await this.#readOutbox();
		const result = await flushQueue(
			() => this.#pending,
			async (write) => {
				const { method, path, body } = requestOf(write);
				const { status, json } = await this.#options.send(method, path, body);
				this.offline = status === 0;
				return outcomeOf(write, status, json);
			},
			async (pending, outcome) => {
				if (outcome.kind === 'done') {
					const changed = outcome.records.filter((item) => merge(this.#server, item));
					await this.#persist(changed, null);
				} else {
					this.problem = outcome.code;
				}
				// Only now: had the app stopped before this, the write would go again, and count once.
				await this.#options.cache.dequeue(pending.seq).catch(() => {});
				this.#pending = this.#pending.filter(({ seq }) => seq !== pending.seq);
				this.#changed();
			}
		);
		if (result === 'signedOut') this.#signedOut();
	}

	/** A message from the channel: a change is kept if it's new, and `hello` with a newer rev catches up. */
	receive(message: ServerMessage) {
		if (message.type === 'hello') {
			if (message.rev > this.#cursor) void this.sync();
			return;
		}
		if (message.type !== 'change') return;
		const item = { entity: message.entity, record: message.record } as EntityRecord;
		const changed = merge(this.#server, item);
		const cursor = advance(this.#cursor, message.record.rev);
		const moved = cursor !== this.#cursor;
		this.#cursor = cursor;
		if (changed) this.#changed();
		if (changed || moved) void this.#persist(changed ? [item] : [], moved ? cursor : null);
	}

	/**
	 * Makes a write: kept in the outbox (IndexedDB), shown at once, and sent in the background. `needsNetwork`:
	 * an edit or a deletion, which the app does only online; offline it isn't made ('offline'). New entries
	 * and confirmations wait for the network instead.
	 */
	async write(
		write: Write,
		shows: EntityRecord[],
		{ needsNetwork = false }: { needsNetwork?: boolean } = {}
	): Promise<'queued' | 'offline'> {
		if (needsNetwork && this.isOffline) return 'offline';
		const data = plain({ write, shows });
		const at = this.#options.clock?.() ?? Date.now();
		let pending: Pending;
		try {
			pending = await this.#options.cache.enqueue(data.write, data.shows, at);
		} catch {
			pending = { seq: this.#memorySeq++, write: data.write, shows: data.shows, at };
		}
		// The outbox may have been read again since, with this one in it.
		if (!this.#pending.some(({ seq }) => seq === pending.seq))
			this.#pending = [...this.#pending, pending];
		this.#changed();
		void this.flush();
		return 'queued';
	}

	/** Forgets everything here and in the cache: this device was signed out. */
	async clear() {
		this.#server = emptyTables();
		this.#pending = [];
		this.#cursor = 0;
		this.ready = false;
		this.problem = '';
		this.#changed();
		await this.#options.cache.clear().catch(() => {});
	}

	async #persist(records: EntityRecord[], rev: number | null) {
		if (!records.length && rev === null) return;
		try {
			await this.#options.cache.save(records, rev);
		} catch {
			// Without a cache the app still works; it just opens from the network next time.
		}
	}

	#signedOut() {
		this.#options.onSignedOut();
	}
}
