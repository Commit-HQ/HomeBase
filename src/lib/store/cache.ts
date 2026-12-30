// The app's records on this device: the last synced copy of every record and its rev, so home
// renders at once and offline, and the outbox of writes not yet answered. Plain IndexedDB behind a tiny wrapper,
// no library. Browser-only; src/lib/store/testing.ts has the same in memory for the tests.

import type { EntityRecord } from '../api.ts';
import type { Locale } from '../i18n/locale.ts';
import { entityNames, isNewer, type Pending, type Write } from './model.ts';

export interface Loaded {
	rev: number;
	records: EntityRecord[];
	/** Oldest first. */
	pending: Pending[];
}

export interface Cache {
	load(): Promise<Loaded>;
	/** Keeps records (each in place of an older one of the same entity and id) and, unless null, the sync cursor. */
	save(records: readonly EntityRecord[], rev: number | null): Promise<void>;
	/** Puts a write at the end of the outbox and gives it its place. */
	enqueue(write: Write, shows: readonly EntityRecord[], at: number): Promise<Pending>;
	dequeue(seq: number): Promise<void>;
	/** The outbox now, oldest first: the service worker writes to it and sends from it too. */
	pending(): Promise<Pending[]>;
	/** Forgets everything: this device was signed out. */
	clear(): Promise<void>;
}

const name = 'homebase';
const stores = ['records', 'meta', 'outbox'] as const;

const key = ({ entity, record }: EntityRecord) => `${entity}/${record.id}`;

/**
 * Which entities the cursor counts for, kept beside it. An earlier version of the app went past the records of
 * those it didn't know; the first start of one that knows more asks for everything again.
 */
const known = entityNames.join();

function request<T>(req: IDBRequest<T>) {
	return new Promise<T>((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

function finished(tx: IDBTransaction) {
	return new Promise<void>((resolve, reject) => {
		tx.oncomplete = () => resolve();
		tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('aborted'));
	});
}

function openDatabase() {
	return new Promise<IDBDatabase>((resolve, reject) => {
		const req = indexedDB.open(name, 1);
		req.onupgradeneeded = () => {
			const db = req.result;
			db.createObjectStore('records');
			db.createObjectStore('meta');
			db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
		};
		req.onsuccess = () => {
			// Another tab with a newer version asks to upgrade: let it.
			req.result.onversionchange = () => req.result.close();
			resolve(req.result);
		};
		req.onerror = () => reject(req.error);
		req.onblocked = () => reject(new Error('blocked'));
	});
}

/** A reminder's arrival on this device: when it was due and when the push came (ms). */
export interface Arrival {
	due: number;
	at: number;
}
const arrivalsKept = 20;

/** The cache in IndexedDB. Opened once, on first use. */
export function indexedCache(): Cache & {
	/** Remembers how late a reminder came, for /dijagnostika (under 60 s). */
	arrived(arrival: Arrival): Promise<void>;
	/** The last arrivals, oldest first. */
	arrivals(): Promise<Arrival[]>;
	/** The app's language, for the service worker's own words: it can't read the app's storage. */
	keepLanguage(language: Locale): Promise<void>;
	language(): Promise<Locale | undefined>;
} {
	let database: Promise<IDBDatabase> | undefined;
	const db = () => (database ??= openDatabase());

	return {
		async load() {
			const tx = (await db()).transaction(stores, 'readonly');
			const [records, rev, knownThen, pending] = await Promise.all([
				request(tx.objectStore('records').getAll() as IDBRequest<EntityRecord[]>),
				request(tx.objectStore('meta').get('rev') as IDBRequest<number | undefined>),
				request(tx.objectStore('meta').get('known') as IDBRequest<string | undefined>),
				request(tx.objectStore('outbox').getAll() as IDBRequest<Pending[]>)
			]);
			return {
				records,
				rev: knownThen === known ? (rev ?? 0) : 0,
				pending: pending.sort((a, b) => a.seq - b.seq)
			};
		},
		async save(records, rev) {
			const tx = (await db()).transaction(['records', 'meta'], 'readwrite');
			const own = tx.objectStore('records');
			for (const item of records) {
				const kept = own.get(key(item)) as IDBRequest<EntityRecord | undefined>;
				kept.onsuccess = () => {
					// The service worker's answer may come after the app has kept something newer.
					if (isNewer(item, kept.result?.record)) own.put(item, key(item));
				};
			}
			if (rev !== null) {
				tx.objectStore('meta').put(rev, 'rev');
				tx.objectStore('meta').put(known, 'known');
			}
			await finished(tx);
		},
		async enqueue(write, shows, at) {
			const tx = (await db()).transaction('outbox', 'readwrite');
			const value = { write, shows, at };
			const seq = await request(tx.objectStore('outbox').add(value));
			await finished(tx);
			return { ...value, shows: [...shows], seq: Number(seq) };
		},
		async dequeue(seq) {
			const tx = (await db()).transaction('outbox', 'readwrite');
			tx.objectStore('outbox').delete(seq);
			await finished(tx);
		},
		async arrived(arrival) {
			const tx = (await db()).transaction('meta', 'readwrite');
			const meta = tx.objectStore('meta');
			const kept = (await request(meta.get('arrivals') as IDBRequest<Arrival[] | undefined>)) ?? [];
			meta.put([...kept, arrival].slice(-arrivalsKept), 'arrivals');
			await finished(tx);
		},
		async arrivals() {
			const tx = (await db()).transaction('meta', 'readonly');
			return (
				(await request(
					tx.objectStore('meta').get('arrivals') as IDBRequest<Arrival[] | undefined>
				)) ?? []
			);
		},
		async keepLanguage(language) {
			const tx = (await db()).transaction('meta', 'readwrite');
			tx.objectStore('meta').put(language, 'language');
			await finished(tx);
		},
		async language() {
			const tx = (await db()).transaction('meta', 'readonly');
			return request(tx.objectStore('meta').get('language') as IDBRequest<Locale | undefined>);
		},
		async pending() {
			const tx = (await db()).transaction('outbox', 'readonly');
			const pending = await request(tx.objectStore('outbox').getAll() as IDBRequest<Pending[]>);
			return pending.sort((a, b) => a.seq - b.seq);
		},
		async clear() {
			const tx = (await db()).transaction(stores, 'readwrite');
			for (const store of stores) tx.objectStore(store).clear();
			await finished(tx);
		}
	};
}
