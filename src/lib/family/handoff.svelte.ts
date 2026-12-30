// A handoff code: a join code for this device's own member, which another browser or the
// installed app takes to sign in as the same person, without "Who are you?". The server stores whose it is; the
// app only asks for `{ forMe: true }`. A screen that shows one keeps it fresh: a new code comes half a minute
// before the shown one ends (that one stays good until then), and only while the page is visible, so a
// forgotten tab doesn't ask every ten minutes. Browser-only.

import type { JoinCode, JoinCodeRequest } from '#lib/api.ts';
import { api } from '#lib/api-client.ts';
import { JOIN_CODE_LIFETIME } from '#lib/codes.ts';

/** How long before its end a shown code is replaced. */
const renewBefore = 30_000;
const checkEvery = 5_000;
/** After a failed try, the next one waits this long. */
const retryAfter = 30_000;

export interface Handoff {
	/** The code to show, or none yet. */
	current?: JoinCode;
	/** The last try failed, and no good code is left to show. */
	failed: boolean;
}

/**
 * A handoff code that stays fresh while the calling component is mounted. `onIssued` hears every new one, as
 * the install step puts it in the address. Call it while a component initialises.
 */
export function keepHandoffCode(onIssued?: (code: JoinCode) => void): Handoff {
	const handoff = $state<Handoff>({ failed: false });
	// When to ask next, by this device's clock: the server's expiresAt is by its own, which a phone's may not
	// match.
	let next = 0;
	let asking = false;

	async function check() {
		if (asking || document.visibilityState !== 'visible' || Date.now() < next) return;
		asking = true;
		try {
			const body: JoinCodeRequest = { forMe: true };
			const issued = await api<JoinCode>('POST', '/api/join-codes', body);
			next = Date.now() + JOIN_CODE_LIFETIME - renewBefore;
			Object.assign(handoff, { current: issued, failed: false });
			onIssued?.(issued);
		} catch {
			// Offline, or the server can't now: the shown code may still be good for a while.
			next = Date.now() + retryAfter;
			if (!handoff.current || handoff.current.expiresAt <= Date.now()) {
				handoff.current = undefined;
				handoff.failed = true;
			}
		} finally {
			asking = false;
		}
	}

	$effect(() => {
		void check();
		const timer = setInterval(() => void check(), checkEvery);
		const onVisible = () => void check();
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	return handoff;
}
