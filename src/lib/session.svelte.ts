// This device's place in the family, as the app knows it. The server is the truth: the app
// asks `GET /api/state` on every start. It also remembers the last answer, so an installed app opens at once and
// offline instead of waiting for the network. Nothing secret: the session itself is an HttpOnly
// cookie this code never sees. Browser-only.

import type { Me, State } from './api.ts';
import type { Welcome } from './welcome.ts';

/**
 * The step after joining that is next on this device: installing on Android, notifications, and adding your
 * phone on a computer (welcome.ts).
 */
export type { Welcome };

interface Known {
	empty: boolean;
	signedIn: boolean;
	me?: Me;
	welcome?: Welcome;
}

const storageKey = 'homebase:session';

export const session = $state<Known & { ready: boolean; offline: boolean }>({
	ready: false,
	offline: false,
	empty: false,
	signedIn: false
});

function remembered(): Known | undefined {
	try {
		const known = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Known | null;
		return known && typeof known.signedIn === 'boolean' ? known : undefined;
	} catch {
		return undefined;
	}
}

function remember() {
	const { empty, signedIn, me, welcome } = session;
	try {
		localStorage.setItem(storageKey, JSON.stringify({ empty, signedIn, me, welcome }));
	} catch {
		// Private browsing without storage: the app just asks the server every time.
	}
}

/** Shows what the app knew last time straight away, then asks the server. */
export function startSession() {
	const known = remembered();
	if (known) Object.assign(session, known, { ready: true });
	return refreshSession();
}

export async function refreshSession() {
	try {
		const response = await fetch('/api/state', { cache: 'no-store' });
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const state = (await response.json()) as State;
		const welcome = state.signedIn ? session.welcome : undefined;
		Object.assign(session, {
			empty: state.empty,
			signedIn: state.signedIn,
			me: state.me,
			welcome,
			ready: true,
			offline: false
		});
		remember();
	} catch {
		session.offline = true;
		session.ready = true;
	}
}

/** "That's me": this device has its session, and the steps after joining begin. */
export function signIn(me: Me, welcome: Welcome | undefined) {
	Object.assign(session, { signedIn: true, empty: false, me, welcome });
	remember();
}

/** The server said 401, or removed this device: back to the join screen. */
export function signOut() {
	if (!session.signedIn) return;
	Object.assign(session, { signedIn: false, me: undefined, welcome: undefined });
	remember();
}

/** Moves on from a step after joining. */
export function continueWelcome(next: Welcome | undefined) {
	session.welcome = next;
	remember();
}
