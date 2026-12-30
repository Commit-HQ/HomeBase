// The store as screens see it: through effects, which only wake when a value they read is a new one. Found in
// F2b: the records changed in place, `view` handed back the same object, and the screens stayed empty while the
// cache filled. The plain tests read the getters outside any effect, so they never saw it.

import { flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { Store } from './store.svelte.ts';
import { fakeServer, memoryCache } from './testing.ts';

const record = (id: string, title: string) => ({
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
	members: []
});

describe('the store in an effect', () => {
	it('wakes a screen when sync and the channel bring records', async () => {
		const server = fakeServer();
		server.write('events', record('00000000-0000-4000-8000-000000000001', 'Zubar'));
		const store = new Store({
			cache: memoryCache(),
			send: server.send,
			onSignedOut: vi.fn(),
			clock: () => 0
		});
		const seen: string[][] = [];
		const stop = $effect.root(() => {
			$effect(() => {
				seen.push(store.events.map(({ title }) => title));
			});
		});
		flushSync();
		await store.start();
		flushSync();
		expect(seen.at(-1)).toEqual(['Zubar']);

		const next = server.write('events', record('00000000-0000-4000-8000-000000000002', 'Bazen'));
		store.receive({ type: 'change', op: 'upsert', rev: next.record.rev, ...next } as never);
		flushSync();
		expect(seen.at(-1)?.sort()).toEqual(['Bazen', 'Zubar']);
		stop();
	});

	it('doesn’t wake the effect that clears it, as the layout does when signed out', async () => {
		const store = new Store({
			cache: memoryCache(),
			send: fakeServer().send,
			onSignedOut: vi.fn(),
			clock: () => 0
		});
		let runs = 0;
		const stop = $effect.root(() => {
			$effect(() => {
				// Past this, Svelte's own guard would throw; without one, the screen would hang.
				if (++runs < 50) void store.clear();
			});
		});
		flushSync();
		await Promise.resolve();
		flushSync();
		expect(runs).toBe(1);
		stop();
	});
});
