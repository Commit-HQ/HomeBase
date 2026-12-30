/// <reference types="@sveltejs/kit" />

// HomeBase's service worker. Unlike BubbleBoard's, it keeps the app: the shell and every file
// of the build, under the build's version, so the installed app opens at once and without a network. Data
// comes from the API, which this never touches. It shows pushes as the server wrote them and opens the app on a
// tap (after BubbleBoard's src/service-worker.ts). "Done" and "Snooze" on the notification itself, and the
// outbox sent when the network is back, both also with the app closed (src/lib/store/outbox.ts).
//
// A new version installs in the background and waits: the open app asks it to take over while it's hidden
// (src/lib/update.ts), so nothing changes under someone's thumb.

import { dev, version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';
import { defaultLocale, messages } from '#lib/i18n';
import {
	isAppPath,
	occurrenceOfTag,
	readPayload,
	reminderPath,
	snoozeMinutes,
	type PushPayload
} from '#lib/push.ts';
import { indexedCache } from '#lib/store/cache.ts';
import { confirmation, outboxSync, sendLater, sendOutbox } from '#lib/store/outbox.ts';

const cacheName = `homebase-${version}`;

/** The shell: adapter-static's fallback, which static assets serve at /. */
const shell = '/';

const pathOf = (file: string) => new URL(file, self.registration.scope).pathname;

/**
 * What the app needs offline: the shell, the build's hashed files (JS, CSS, the Temporal polyfill's chunk), and
 * the static ones (fonts, icons). Not Cloudflare's own files, such as _headers, which it never serves.
 */
const files = [
	shell,
	...immutable.map(({ path }) => pathOf(path)),
	...assets.map(({ path }) => pathOf(path)).filter((path) => !/\/_[^/]*$/.test(path))
];
const cached = new Set(files);

self.addEventListener('install', (event) => {
	// The dev server's files change all the time and aren't in the manifest; nothing is kept there.
	if (dev) return;
	event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(files)));
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const name of await caches.keys()) if (name !== cacheName) await caches.delete(name);
			await self.clients.claim();
		})()
	);
});

self.addEventListener('message', (event) => {
	if ((event.data as { type?: string } | null)?.type === 'skip-waiting') void self.skipWaiting();
});

async function fromCache(path: string, request: Request) {
	return (await caches.match(path, { cacheName })) ?? fetch(request);
}

// ── Notifications ──────────────────────────────────────────────────────────────────────────

const cache = indexedCache();

/** Whether a notification that takes an older one's place may ring again. Safari's can't. */
const rings = typeof Notification === 'undefined' || 'renotify' in Notification.prototype;

/**
 * A push carries what to show, in the server's words. Every push shows a notification, as Safari requires; one
 * that can't be read shows a plain line of our own, which opens the app.
 */
self.addEventListener('push', (event) => {
	const arrived = Date.now();
	let payload: PushPayload | undefined;
	try {
		payload = readPayload(event.data?.json());
	} catch {
		payload = undefined;
	}
	event.waitUntil(
		Promise.all([
			payload ? show(payload) : showFallback(),
			// Something changed: an open app catches up now, not at its next focus.
			tellWindows(),
			payload?.at ? cache.arrived({ due: payload.at, at: arrived }).catch(() => {}) : undefined
		])
	);
});

async function showFallback() {
	const language = (await cache.language().catch(() => undefined)) ?? defaultLocale;
	const { app, push } = messages[language];
	await show({ title: app.name, body: push.fallback, tag: 'homebase', url: '/' });
}

const icon = '/icons/icon-192.png';
/** Android's status bar paints it one colour and keeps only its shape (scripts/icons.js). */
const badge = '/icons/badge-96.png';

/**
 * A picture out of the cache, as its own bytes. Given an address, Chrome shows nothing until the network has
 * answered for it, twice (icon and badge), so on a bad connection a reminder would wait for its picture.
 */
async function pictureData(path: string) {
	try {
		const kept = await caches.match(path, { cacheName });
		if (!kept) return path;
		const bytes = new Uint8Array(await kept.arrayBuffer());
		return `data:image/png;base64,${btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))}`;
	} catch {
		return path;
	}
}

async function show({ title, body, tag, url, actions, at }: PushPayload) {
	const about = occurrenceOfTag(tag);
	let own = tag;
	if (!rings && about) {
		// Under the same tag Safari would swap the words in silence, and a repeat nobody hears isn't one. So the
		// older ones go, and this one comes as new.
		for (const old of await shown(tag)) old.close();
		own = `${tag}#${at ?? Date.now()}`;
	}
	const [iconData, badgeData] = await Promise.all([pictureData(icon), pictureData(badge)]);
	await self.registration.showNotification(title, {
		body,
		tag: own,
		icon: iconData,
		badge: badgeData,
		data: { url },
		// A reminder that replaces an earlier one with its tag still rings, and stays until it's answered.
		renotify: true,
		requireInteraction: Boolean(about),
		...(actions ? { actions } : {})
	} as NotificationOptions);
}

/** The notifications on the screen about the same occurrence, whichever repeat they are. */
async function shown(tag: string) {
	const all = await self.registration.getNotifications();
	return all.filter((item) => item.tag === tag || item.tag.startsWith(`${tag}#`));
}

/** The app's open windows, most recently focused first. */
async function appWindows() {
	const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
	return windows.filter((client) => new URL(client.url).origin === self.location.origin);
}

async function tellWindows() {
	for (const client of await appWindows()) client.postMessage({ type: 'sync' });
}

/** A tap brings the app forward on the notification's page, or opens it there. */
async function openApp(path: string) {
	const [open] = await appWindows();
	if (!open) {
		await self.clients.openWindow(path);
		return;
	}
	const focused = await open.focus().catch(() => open);
	// The running app turns to it by itself, at once and without losing anything; one that doesn't answer (it's
	// still loading, or from before reminders) is sent there.
	if (!(await turned(focused, path))) await focused.navigate(path).catch(() => undefined);
}

function turned(client: WindowClient, path: string) {
	return new Promise<boolean>((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = () => resolve(true);
		setTimeout(() => resolve(false), 1500);
		client.postMessage({ type: 'open', path }, [port2]);
	});
}

/**
 * "Done" or "Snooze 10 min" on the notification itself (Android), with the app closed: into the outbox first,
 * so it's never lost, then sent. Without a network it goes by itself when there is one (`sync` below).
 */
async function answer(about: { eventId: string; occurrence: string }, action: 'done' | 'snooze') {
	const { write, shows } = confirmation(
		about,
		action === 'done'
			? { state: 'done' }
			: { state: 'snoozed', minutes: snoozeMinutes, until: Date.now() + snoozeMinutes * 60_000 },
		null
	);
	await cache.enqueue(write, shows, Date.now());
	const result = await sendOutbox(cache).catch(() => 'retry' as const);
	if (result === 'retry') await sendLater(self.registration);
	await tellWindows();
}

self.addEventListener('notificationclick', (event) => {
	const { notification, action } = event;
	notification.close();
	const about = occurrenceOfTag(notification.tag);
	if (about && (action === 'done' || action === 'snooze')) {
		event.waitUntil(answer(about, action));
		return;
	}
	// Safari may not give `data` back; the tag says as much.
	const { url } = (notification.data ?? {}) as { url?: unknown };
	event.waitUntil(
		openApp(isAppPath(url) ? url : about ? reminderPath(about.eventId, about.occurrence) : '/')
	);
});

/** Background Sync: the network is back, and writes were waiting for it, perhaps with the app closed. */
self.addEventListener('sync', (event) => {
	const { tag, waitUntil } = event as ExtendableEvent & { tag: string };
	if (tag !== outboxSync) return;
	waitUntil.call(
		event,
		sendOutbox(cache).then(async (result) => {
			await tellWindows();
			// Failing asks the browser to try again later.
			if (result === 'retry') throw new Error('still no answer');
		})
	);
});

// ── Files ─────────────────────────────────────────────────────────────────────────────────────────────────

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (dev || request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
	if (cached.has(url.pathname)) {
		event.respondWith(fromCache(url.pathname, request));
	} else if (request.mode === 'navigate') {
		// Any address of the app, such as /dijagnostika, is the shell, as static assets serve it.
		event.respondWith(fromCache(shell, request));
	}
});
