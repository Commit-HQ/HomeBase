// Web Push (RFC 8030) from the family's Durable Object, after BubbleBoard's src/lib/server/push.ts.
// Signed with the installation's VAPID key (RFC 8292) and, unlike BubbleBoard, carrying the server's own
// words: `encryptKind` became `encryptPayload`, the same ECDH, HKDF and AES-GCM over any bytes (RFC 8291 in the
// aes128gcm encoding of RFC 8188), checked against RFC 8291's example in push.test.ts. A push service carries a
// body it can't read. No library: WebCrypto does it all.

import { fromBase64Url, toBase64Url } from '#lib/base64url.ts';
import type { PushPayload } from '#lib/push.ts';

/** Where to push one device, and the keys its browser made. */
export type PushTarget = { endpoint: string; p256dh: string; auth: string };
type VapidKey = { privateKey: CryptoKey; publicKey: string };
/** Bytes WebCrypto takes: a view of an ArrayBuffer of its own. */
type Bytes = Uint8Array<ArrayBuffer>;

/** The push services browsers subscribe with. Requests go only to these, never to any address a device names. */
const pushServices = [
	'fcm.googleapis.com',
	'push.services.mozilla.com',
	'web.push.apple.com',
	'notify.windows.com'
];

/** A push service must take a body of 4096 bytes, which leaves this much for the text (RFC 8291 §4). */
export const maxPlaintext = 3993;

export function isPushEndpoint(value: unknown): value is string {
	if (typeof value !== 'string' || value.length > 1024 || !URL.canParse(value)) return false;
	const { protocol, hostname } = new URL(value);
	return (
		protocol === 'https:' &&
		pushServices.some((service) => hostname === service || hostname.endsWith(`.${service}`))
	);
}

/** A browser's key of `bytes` bytes, with the public key's point checked to be on the curve. */
export async function pushKey(value: unknown, bytes: number) {
	if (typeof value !== 'string') return null;
	const raw = fromBase64Url(value);
	if (raw?.length !== bytes) return null;
	if (bytes === 65) {
		try {
			await crypto.subtle.importKey('raw', raw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
		} catch {
			return null;
		}
	}
	return value;
}

/** A new VAPID_KEY secret: the private key's x, y, and d in base64url, joined by dots (scripts/secrets.js). */
export async function createVapidSecret() {
	const { privateKey } = (await crypto.subtle.generateKey(
		{ name: 'ECDSA', namedCurve: 'P-256' },
		true,
		['sign', 'verify']
	)) as CryptoKeyPair;
	const { x, y, d } = (await crypto.subtle.exportKey('jwk', privateKey)) as JsonWebKey;
	return `${x}.${y}.${d}`;
}

/** The public key devices subscribe with, from the secret: its x and y as an uncompressed point. */
export function vapidPublicKey(secret: string) {
	const [x = '', y = ''] = secret.split('.');
	const [xBytes, yBytes] = [fromBase64Url(x), fromBase64Url(y)];
	if (xBytes?.length !== 32 || yBytes?.length !== 32)
		throw new Error('VAPID_KEY is not a P-256 key');
	const point = new Uint8Array(65);
	point.set([4]);
	point.set(xBytes, 1);
	point.set(yBytes, 33);
	return toBase64Url(point);
}

/** The installation's VAPID key, imported once and kept for as long as the object lives. */
let imported: { secret: string; key: Promise<VapidKey> } | undefined;
export function vapidKey(secret: string): Promise<VapidKey> {
	if (imported?.secret !== secret) imported = { secret, key: importVapidKey(secret) };
	return imported.key;
}
async function importVapidKey(secret: string): Promise<VapidKey> {
	const publicKey = vapidPublicKey(secret);
	const [x, y, d] = secret.split('.');
	const privateKey = await crypto.subtle.importKey(
		'jwk',
		{ kty: 'EC', crv: 'P-256', x, y, d },
		{ name: 'ECDSA', namedCurve: 'P-256' },
		false,
		['sign']
	);
	return { privateKey, publicKey };
}

/** A push service's Authorization header, signed for its origin and good for twelve hours (RFC 8292 §2). */
export async function vapidAuthorization(
	key: VapidKey,
	endpoint: string,
	subject: string,
	now = Date.now()
) {
	const encoder = new TextEncoder();
	const part = (value: object) => toBase64Url(encoder.encode(JSON.stringify(value)));
	const claims = {
		aud: new URL(endpoint).origin,
		exp: Math.floor(now / 1000) + 12 * 60 * 60,
		sub: subject
	};
	const token = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
	const signature = await crypto.subtle.sign(
		{ name: 'ECDSA', hash: 'SHA-256' },
		key.privateKey,
		encoder.encode(token)
	);
	return `vapid t=${token}.${toBase64Url(new Uint8Array(signature))}, k=${key.publicKey}`;
}

const join = (...parts: Uint8Array[]): Bytes => {
	const all = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
	let at = 0;
	for (const part of parts) {
		all.set(part, at);
		at += part.length;
	}
	return all;
};
/** A label, which RFC 8188 ends with a zero byte. */
const label = (text: string) => join(new TextEncoder().encode(text), new Uint8Array([0]));
/** HKDF (RFC 5869), whose extract and expand WebCrypto does in one step. */
async function hkdf(salt: Bytes, secret: Bytes, info: Bytes, bytes: number) {
	const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
	return new Uint8Array(
		await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8)
	);
}

/** What a test fixes that is otherwise random for every message: the salt and this message's own key pair. */
export type EncryptionFixture = { salt: Bytes; senderKeys: CryptoKeyPair };

/**
 * Bytes encrypted for one device (RFC 8291) in the aes128gcm encoding (RFC 8188), as one record. The key comes
 * from this message's own key agreed with the device's and is salted with the device's secret, so only that
 * device can read it.
 */
export async function encryptPayload(
	device: Pick<PushTarget, 'p256dh' | 'auth'>,
	plaintext: Uint8Array,
	fixture?: EncryptionFixture
) {
	if (plaintext.length > maxPlaintext) throw new Error('Push payload too large');
	const theirPublic = fromBase64Url(device.p256dh);
	const authSecret = fromBase64Url(device.auth);
	if (theirPublic?.length !== 65 || authSecret?.length !== 16) throw new Error('Bad push keys');
	const salt = fixture?.salt ?? crypto.getRandomValues(new Uint8Array(16));
	const ours =
		fixture?.senderKeys ??
		((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
			'deriveBits'
		])) as CryptoKeyPair);
	const ourPublic = new Uint8Array(
		(await crypto.subtle.exportKey('raw', ours.publicKey)) as ArrayBuffer
	);
	const theirs = await crypto.subtle.importKey(
		'raw',
		theirPublic,
		{ name: 'ECDH', namedCurve: 'P-256' },
		false,
		[]
	);
	// workerd's types spell the key `$public`, its escape for a C++ keyword; the property is `public`.
	const ecdh = { name: 'ECDH', public: theirs } as unknown as SubtleCryptoDeriveKeyAlgorithm;
	const shared = new Uint8Array(await crypto.subtle.deriveBits(ecdh, ours.privateKey, 256));
	// The secret binds to both keys, so it's good for this one device only (RFC 8291 §3.3).
	const secret = await hkdf(
		authSecret,
		shared,
		join(label('WebPush: info'), theirPublic, ourPublic),
		32
	);
	const [contentKey, nonce] = await Promise.all([
		hkdf(salt, secret, label('Content-Encoding: aes128gcm'), 16),
		hkdf(salt, secret, label('Content-Encoding: nonce'), 12)
	]);
	const aes = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
	// One record: the text, then the byte that says no more records follow.
	const record = join(plaintext, new Uint8Array([2]));
	const sealed = new Uint8Array(
		await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, record)
	);
	// The header the device reads the message with: the salt, the record size, and this message's key.
	const header = new Uint8Array(21);
	header.set(salt);
	new DataView(header.buffer).setUint32(16, 4096);
	header[20] = ourPublic.length;
	return join(header, ourPublic, sealed);
}

/**
 * How a push went: `sent`; `gone`, when the push service no longer knows the subscription (404, 410), which is
 * then deleted; `again`, when it's busy or unreachable (429, 5xx); `refused` otherwise.
 */
export type Outcome = 'sent' | 'gone' | 'again' | 'refused';

export interface PushOptions {
	/** The installation's address, which the VAPID signature names as its contact. */
	subject: string;
	/** Seconds the push service keeps a push for a phone that's off: a stale reminder mustn't come tomorrow. */
	ttl: number;
	/** Lets a push service keep only the newest push of a topic; opaque, never content. */
	topic?: string;
	fetcher?: typeof fetch;
}

/** Sends one device the server's words. */
export async function sendPush(
	vapidSecret: string,
	device: PushTarget,
	payload: PushPayload,
	{ subject, ttl, topic, fetcher = fetch }: PushOptions
): Promise<Outcome> {
	let body: Bytes;
	let authorization: string;
	try {
		body = await encryptPayload(device, new TextEncoder().encode(JSON.stringify(payload)));
		authorization = await vapidAuthorization(await vapidKey(vapidSecret), device.endpoint, subject);
	} catch {
		return 'refused';
	}
	try {
		const response = await fetcher(device.endpoint, {
			method: 'POST',
			// Every push shows a notification, so each is high urgency: at `normal`, FCM holds pushes while an
			// Android phone sleeps (BubbleBoard).
			headers: {
				Authorization: authorization,
				TTL: String(ttl),
				Urgency: 'high',
				'Content-Encoding': 'aes128gcm',
				'Content-Type': 'application/octet-stream',
				...(topic ? { Topic: topic } : {})
			},
			body
		});
		await response.body?.cancel();
		if (response.ok) return 'sent';
		if (response.status === 404 || response.status === 410) return 'gone';
		return response.status === 429 || response.status >= 500 ? 'again' : 'refused';
	} catch {
		return 'again';
	}
}
