// Shared by the Worker's tests: a device that takes pushes and reads them as a browser does.

import { expect } from 'vitest';
import { fromBase64Url, toBase64Url } from '#lib/base64url.ts';

/** workerd's types spell ECDH's `public` as `$public` (push.ts). */
const ecdh = (key: CryptoKey) =>
	({ name: 'ECDH', public: key }) as unknown as SubtleCryptoDeriveKeyAlgorithm;

export type TestDevice = Awaited<ReturnType<typeof newDevice>>;

/** A device as a browser makes one: the key pushes are encrypted to, and the secret they're salted with. */
export async function newDevice() {
	const keys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
		'deriveBits'
	])) as CryptoKeyPair;
	const publicKey = new Uint8Array(
		(await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer
	);
	return {
		privateKey: keys.privateKey,
		publicKey,
		endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`,
		p256dh: toBase64Url(publicKey),
		auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16)))
	};
}

/**
 * Reads a push the way a browser does (RFC 8291, RFC 8188), written out here rather than shared with the code
 * that sends it, so a mistake in either one shows (BubbleBoard's push.test.ts).
 */
export async function readPush(device: TestDevice, body: Uint8Array): Promise<string> {
	const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
	const salt = body.slice(0, 16);
	const senderKey = body.slice(21, 21 + view.getUint8(20));
	const sealed = body.slice(21 + view.getUint8(20));
	const label = (text: string) => new Uint8Array([...new TextEncoder().encode(text), 0]);
	const derive = async (
		salt: Uint8Array<ArrayBuffer>,
		secret: Uint8Array<ArrayBuffer>,
		info: Uint8Array<ArrayBuffer>,
		length: number
	) => {
		const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
		return new Uint8Array(
			await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8)
		);
	};
	const sender = await crypto.subtle.importKey(
		'raw',
		senderKey,
		{ name: 'ECDH', namedCurve: 'P-256' },
		false,
		[]
	);
	const shared = new Uint8Array(
		await crypto.subtle.deriveBits(ecdh(sender), device.privateKey, 256)
	);
	const info = new Uint8Array([...label('WebPush: info'), ...device.publicKey, ...senderKey]);
	const secret = await derive(fromBase64Url(device.auth)!, shared, info, 32);
	const [contentKey, nonce] = await Promise.all([
		derive(salt, secret, label('Content-Encoding: aes128gcm'), 16),
		derive(salt, secret, label('Content-Encoding: nonce'), 12)
	]);
	const aes = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['decrypt']);
	const plain = new Uint8Array(
		await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aes, sealed)
	);
	// The record ends with the byte that says no more follow.
	expect(plain.at(-1)).toBe(2);
	return new TextDecoder().decode(plain.subarray(0, -1));
}
