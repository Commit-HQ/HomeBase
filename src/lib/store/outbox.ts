// The outbox as the app and the service worker share it: both put writes in the same
// IndexedDB queue, and only one of them sends at a time (a Web Lock), so "Done" from a notification and what
// the open app sends stay in order and each arrives once. A write nobody could send wakes the service worker when
// the network is back, where the browser can do that (Background Sync: Chrome, so Android); elsewhere it goes
// when the app is next open. Plain functions, no DOM: the service worker imports this.

import type { Confirmation } from '#lib/calendar';
import type { EntityRecord } from '../api.ts';
import type { Cache } from './cache.ts';
import { flushQueue, outcomeOf, requestOf, type Write } from './model.ts';

/** The Background Sync tag. */
export const outboxSync = 'outbox';
const lock = 'homebase-outbox';
/** How long one side waits for the other to finish sending. */
const patience = 25_000;

/** Runs `task` while nothing else of this app sends the outbox. */
export async function exclusively<T>(task: () => Promise<T>): Promise<T> {
	if (!navigator.locks) return task();
	return (await navigator.locks.request(
		lock,
		{ signal: AbortSignal.timeout(patience) },
		task
	)) as T;
}

/** A request that never throws: status 0 when there's no answer within 15 s. */
export async function send(method: string, path: string, body?: unknown) {
	try {
		const response = await fetch(path, {
			method,
			cache: 'no-store',
			headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.timeout(15_000)
		});
		const json: unknown = await response.json().catch(() => undefined);
		return { status: response.status, json };
	} catch {
		return { status: 0, json: undefined };
	}
}

/** "Done" or "Snooze" as a write, with the record it shows until the server's own arrives. */
export function confirmation(
	{ eventId, occurrence }: { eventId: string; occurrence: string },
	answer: { state: 'done' } | { state: 'snoozed'; minutes: number | 'tomorrow'; until: number },
	by: string | null
): { write: Write; shows: EntityRecord[] } {
	const id = crypto.randomUUID();
	const at = Date.now();
	const record: Confirmation = {
		id,
		eventId,
		occurrence,
		state: answer.state,
		until: answer.state === 'snoozed' ? answer.until : null,
		byMember: by ?? '',
		at,
		rev: 0,
		updatedAt: at,
		updatedBy: by,
		deleted: false
	};
	const body = answer.state === 'snoozed' ? { id, minutes: answer.minutes } : { id };
	return {
		write: { kind: 'confirm', eventId, occurrence, state: answer.state, body },
		shows: [{ entity: 'confirmations', record }]
	};
}

type SyncRegistration = ServiceWorkerRegistration & {
	sync?: { register(tag: string): Promise<void> };
};

/** Asks the browser to wake the service worker once there's a network. */
export async function sendLater(registration: ServiceWorkerRegistration | undefined) {
	// Not every browser has it, and one may refuse it (battery saver, a private window).
	await (registration as SyncRegistration | undefined)?.sync?.register(outboxSync).catch(() => {});
}

/** The service worker's way to send the outbox: the queue as IndexedDB has it, without the app. */
export function sendOutbox(cache: Cache, request: typeof send = send) {
	return exclusively(async () => {
		let queue = await cache.pending();
		return flushQueue(
			() => queue,
			async (write) => {
				const { method, path, body } = requestOf(write);
				const { status, json } = await request(method, path, body);
				return outcomeOf(write, status, json);
			},
			async ({ seq }, outcome) => {
				// Kept, so the app opened offline still has it: in a shop without a signal, too.
				if (outcome.kind === 'done') await cache.save(outcome.records, null).catch(() => {});
				await cache.dequeue(seq);
				queue = queue.filter((item) => item.seq !== seq);
			}
		);
	});
}
