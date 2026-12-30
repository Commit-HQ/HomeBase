// Notifications on this device, after BubbleBoard's src/lib/notifications.ts. One tap asks
// for permission, straight from the tap as Safari requires, then subscribes with the installation's VAPID key,
// tells the server, and asks it for a test notification in its own words. Browser-only.

import type { PushSubscriptionInput } from './api.ts';
import { api } from './api-client.ts';
import { fromBase64Url, toBase64Url } from './base64url.ts';
import { t } from './i18n/index.ts';
import { install, isStandalone } from './installing.svelte.ts';
import { occurrenceOfTag } from './push.ts';

export type NotificationState = 'unsupported' | 'blocked' | 'off' | 'on';

/** How "Turn on notifications" went, and what to say about it. */
export type Enabled = { state: NotificationState | 'failed'; say?: string };

/** "Turn on notifications" with what to tell the person, whatever happened. */
export async function enable(): Promise<Enabled> {
	try {
		const state = await turnOn();
		if (state === 'blocked') return { state, say: blockedHelp() };
		return { state, say: state === 'on' ? t.notifications.on : undefined };
	} catch (error) {
		if (error instanceof PushUnavailableError)
			return {
				state: 'failed',
				say: error.brave ? t.notifications.brave : t.notifications.unavailable
			};
		return { state: 'failed', say: t.notifications.failed };
	}
}

/** Where to allow notifications again once they were refused: the browser won't ask a second time. */
export function blockedHelp() {
	const { blocked } = t.notifications;
	if (install.platform === 'ios' || install.platform === 'ios-in-app') return blocked.ios;
	if (install.platform.startsWith('android') && isStandalone()) return blocked.android;
	return blocked.other;
}

/** The browser's push service refused to subscribe, as in Brave until Google's push messaging is allowed. */
export class PushUnavailableError extends Error {
	readonly brave = 'brave' in navigator;
	constructor(options?: ErrorOptions) {
		super('Push service unavailable', options);
		this.name = 'PushUnavailableError';
	}
}

export function notificationsSupported() {
	return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function currentSubscription() {
	const registration = await navigator.serviceWorker.getRegistration();
	return (await registration?.pushManager.getSubscription()) ?? undefined;
}

export async function notificationState(): Promise<NotificationState> {
	if (!notificationsSupported()) return 'unsupported';
	if (Notification.permission === 'denied') return 'blocked';
	if (Notification.permission !== 'granted') return 'off';
	return (await currentSubscription()) ? 'on' : 'off';
}

/** What the server keeps for this device: where to push, and the keys the browser made. */
function subscriptionOf(subscription: PushSubscription): PushSubscriptionInput {
	const key = (name: 'p256dh' | 'auth') => {
		const bytes = subscription.getKey(name);
		return bytes ? toBase64Url(new Uint8Array(bytes)) : '';
	};
	return { endpoint: subscription.endpoint, p256dh: key('p256dh'), auth: key('auth') };
}

async function installationKey() {
	const { key } = await api<{ key: string }>('GET', '/api/push');
	return fromBase64Url(key)!;
}

/** Whether a subscription was made with the installation's key, or undefined where the browser doesn't say. */
function madeWith(subscription: PushSubscription, key: Uint8Array<ArrayBuffer>) {
	const used = subscription.options.applicationServerKey;
	if (!used) return undefined;
	const bytes = new Uint8Array(used);
	return bytes.length === key.length && bytes.every((byte, index) => byte === key[index]);
}

function subscribe(registration: ServiceWorkerRegistration, key: Uint8Array<ArrayBuffer>) {
	return registration.pushManager
		.subscribe({ userVisibleOnly: true, applicationServerKey: key })
		.catch((cause: unknown) => {
			throw new PushUnavailableError({ cause });
		});
}

/**
 * "Turn on notifications", from a tap. The permission request comes first, before anything else awaits, or Safari
 * refuses it. Then the subscription, the server, and the server's test notification.
 */
export async function turnOn(): Promise<NotificationState> {
	const permission = await Notification.requestPermission();
	if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
	const [key, registration] = await Promise.all([installationKey(), navigator.serviceWorker.ready]);
	let subscription = await registration.pushManager.getSubscription();
	// A subscription made with another key would never get this installation's pushes.
	if (subscription && madeWith(subscription, key) !== true) {
		await subscription.unsubscribe();
		subscription = null;
	}
	subscription ??= await subscribe(registration, key);
	await api('PUT', '/api/push', subscriptionOf(subscription));
	await sendTest();
	return 'on';
}

/** "Send a test notification": the server's words, to this device. */
export async function sendTest() {
	await api('POST', '/api/push/test');
}

/**
 * Sends this device's subscription again when the app starts, which keeps it with this device's session, as
 * after joining again on a phone that had one. One made with an earlier key is renewed first.
 */
export async function syncSubscription(): Promise<NotificationState> {
	if ((await notificationState()) !== 'on') return notificationState();
	const registration = await navigator.serviceWorker.getRegistration();
	let subscription = await registration?.pushManager.getSubscription();
	if (!registration || !subscription) return 'off';
	const key = await installationKey();
	if (madeWith(subscription, key) === false) {
		await subscription.unsubscribe();
		subscription = await subscribe(registration, key).catch(() => null);
		if (!subscription) {
			await api('DELETE', '/api/push');
			return 'off';
		}
	}
	await api('PUT', '/api/push', subscriptionOf(subscription));
	return 'on';
}

/**
 * Closes this device's notifications whose occurrence `answered` says needs nothing more, as after a Done on
 * another phone. (The next push would replace it, but after Done none comes.)
 */
export async function closeNotifications(
	answered: (about: { eventId: string; occurrence: string }) => boolean
) {
	const registration = await navigator.serviceWorker?.getRegistration();
	for (const notification of (await registration?.getNotifications?.()) ?? []) {
		const about = occurrenceOfTag(notification.tag);
		if (about && answered(about)) notification.close();
	}
}
