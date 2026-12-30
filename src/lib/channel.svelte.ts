// The real-time channel's client. Open only while the app is visible, which is what lets the
// family's Durable Object hibernate: it closes when the app is hidden and opens again when it's shown. A
// connection that breaks while visible is tried again after `backoff`. Every ~30 s the app sends `ping`, which
// the runtime answers without waking the object; it keeps the connection from being dropped as idle. Changes
// go to the store (`onMessage`, src/lib/store/app.ts) and count up `channel.changes`, so a screen can load
// again; every connection catches up (`onOpen`). `revoked`, or a close with 4001, means this device was
// removed. Browser-only.

import type { ServerMessage } from './api.ts';
import { backoff } from './backoff.ts';
import { refreshSession, session } from './session.svelte.ts';

export const channel = $state({
	status: 'closed' as 'connecting' | 'open' | 'closed',
	/** The newest change's number the server mentioned. */
	rev: 0,
	/** Counts changes as they come, for screens to follow. */
	changes: 0
});

const pingEvery = 30_000;

/**
 * Runs the channel until the returned function stops it. `onRevoked` runs when this device is removed,
 * `onOpen` on every (re)connection, so the app catches up with what it missed, and `onMessage` with every
 * `hello` and `change`.
 */
export function runChannel({
	onRevoked,
	onOpen,
	onMessage
}: {
	onRevoked: () => void;
	onOpen?: () => void;
	onMessage?: (message: ServerMessage) => void;
}) {
	let socket: WebSocket | undefined;
	let attempt = 0;
	let retry: ReturnType<typeof setTimeout> | undefined;
	let ping: ReturnType<typeof setInterval> | undefined;
	let stopped = false;

	const address = () =>
		`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/ws`;

	function connect() {
		if (stopped || socket || document.visibilityState !== 'visible') return;
		clearTimeout(retry);
		const current = new WebSocket(address());
		socket = current;
		let opened = false;
		channel.status = 'connecting';
		current.addEventListener('open', () => {
			opened = true;
			attempt = 0;
			channel.status = 'open';
			clearInterval(ping);
			ping = setInterval(() => {
				if (current.readyState === WebSocket.OPEN) current.send('ping');
			}, pingEvery);
			onOpen?.();
		});
		current.addEventListener('message', ({ data }) => {
			if (data === 'pong') return;
			let message: ServerMessage;
			try {
				message = JSON.parse(String(data)) as ServerMessage;
			} catch {
				return;
			}
			if (message.type === 'revoked') return onRevoked();
			if (message.type === 'hello') channel.rev = message.rev;
			else if (message.type === 'change') {
				channel.rev = Math.max(channel.rev, message.rev);
				channel.changes++;
			}
			onMessage?.(message);
		});
		current.addEventListener('close', ({ code }) => {
			// A socket replaced meanwhile, as when the app was hidden and shown again, is no longer ours.
			if (socket !== current) return;
			socket = undefined;
			clearInterval(ping);
			channel.status = 'closed';
			if (code === 4001) return onRevoked();
			if (stopped || document.visibilityState !== 'visible') return;
			// A handshake that never opened may have been refused for want of a session.
			if (!opened) void refreshSession().then(() => !session.signedIn && onRevoked());
			retry = setTimeout(connect, backoff(attempt++));
		});
	}

	function disconnect() {
		clearTimeout(retry);
		clearInterval(ping);
		const current = socket;
		socket = undefined;
		channel.status = 'closed';
		current?.close(1000, 'hidden');
	}

	const onVisibility = () => {
		if (document.visibilityState === 'visible') {
			attempt = 0;
			connect();
		} else {
			disconnect();
		}
	};
	const onOnline = () => {
		attempt = 0;
		connect();
	};
	document.addEventListener('visibilitychange', onVisibility);
	addEventListener('online', onOnline);
	connect();
	return () => {
		stopped = true;
		document.removeEventListener('visibilitychange', onVisibility);
		removeEventListener('online', onOnline);
		disconnect();
	};
}
