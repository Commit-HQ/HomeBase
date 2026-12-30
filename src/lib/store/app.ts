// The app's one store (src/lib/store/store.svelte.ts), on IndexedDB and the network, and what makes it catch up:
// the channel connecting (src/lib/channel.svelte.ts calls `calendar.sync`), the app being shown
// or focused, the network coming back, and a push arriving (the service worker posts `{type: 'sync'}`). While
// writes wait, it tries again every 15 s. Browser-only.

import { signOut } from '../session.svelte.ts';
import { indexedCache } from './cache.ts';
import { exclusively, send, sendLater } from './outbox.ts';
import { Store } from './store.svelte.ts';

export const cache = indexedCache();

export const calendar = new Store({
	cache,
	send,
	onSignedOut: signOut,
	deviceOffline: () => navigator.onLine === false,
	exclusively,
	// The app may be closed before the network is back: the service worker then sends what waits.
	onWaiting: () =>
		void navigator.serviceWorker
			?.getRegistration()
			.then(sendLater)
			.catch(() => {})
});

const retryEvery = 15_000;

/** Runs the store while signed in; the returned function stops listening. */
export function runStore() {
	void calendar.start();
	const visible = () => document.visibilityState === 'visible';
	const catchUp = () => {
		if (visible()) void calendar.sync();
	};
	const onMessage = (event: MessageEvent) => {
		if ((event.data as { type?: string } | null)?.type === 'sync') void calendar.sync();
	};
	addEventListener('focus', catchUp);
	addEventListener('online', catchUp);
	document.addEventListener('visibilitychange', catchUp);
	navigator.serviceWorker?.addEventListener('message', onMessage);
	const retry = setInterval(() => {
		if (calendar.pendingCount && visible()) void calendar.flush();
	}, retryEvery);
	return () => {
		removeEventListener('focus', catchUp);
		removeEventListener('online', catchUp);
		document.removeEventListener('visibilitychange', catchUp);
		navigator.serviceWorker?.removeEventListener('message', onMessage);
		clearInterval(retry);
	};
}
