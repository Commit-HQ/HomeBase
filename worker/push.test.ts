// Push encryption and signing, in workerd's WebCrypto: RFC 8291's own example to the byte, a
// round trip of the server's JSON the way a browser reads it, the VAPID signature, and what a push service is
// sent and told.

import { describe, expect, it } from 'vitest';
import { fromBase64Url, toBase64Url } from '#lib/base64url.ts';
import type { PushPayload } from '#lib/push.ts';
import {
	createVapidSecret,
	encryptPayload,
	isPushEndpoint,
	maxPlaintext,
	pushKey,
	sendPush,
	vapidAuthorization,
	vapidKey,
	vapidPublicKey
} from './push.ts';
import { newDevice, readPush } from './testing.ts';

const bytes = (text: string) => fromBase64Url(text.replace(/\s+/g, ''))!;

/** An ECDH key pair from a raw public key and the private scalar, as RFC 8291 writes them. */
async function keyPair(publicKey: string, privateKey: string): Promise<CryptoKeyPair> {
	const point = bytes(publicKey);
	const jwk = {
		kty: 'EC',
		crv: 'P-256',
		x: toBase64Url(point.subarray(1, 33)),
		y: toBase64Url(point.subarray(33, 65))
	};
	const algorithm = { name: 'ECDH', namedCurve: 'P-256' };
	return {
		publicKey: await crypto.subtle.importKey('jwk', jwk, algorithm, true, []),
		privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: privateKey }, algorithm, true, [
			'deriveBits'
		])
	};
}

describe('encryptPayload', () => {
	it('gives RFC 8291’s example message, byte for byte (§5, Appendix A)', async () => {
		// https://www.rfc-editor.org/rfc/rfc8291 §5 and Appendix A, checked 2026-12-20.
		const plaintext = bytes('V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24');
		expect(new TextDecoder().decode(plaintext)).toBe('When I grow up, I want to be a watermelon');
		const sender = await keyPair(
			'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
			'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'
		);
		const body = await encryptPayload(
			{
				p256dh:
					'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
				auth: 'BTBZMqHH6r4Tts7J_aSIgg'
			},
			plaintext,
			{ salt: bytes('DGv6ra1nlYgDCS1FRnbzlw'), senderKeys: sender }
		);
		// The 86-octet header: salt, record size 4096, and the sender's key.
		expect(toBase64Url(body.subarray(0, 86))).toBe(
			'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
		);
		// The ciphertext of Appendix A, then the whole body of §5.
		expect(toBase64Url(body.subarray(86))).toBe(
			'8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ'
		);
		expect(toBase64Url(body)).toBe(
			'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
		);
	});

	it('carries the server’s JSON, which only the device it’s for can read', async () => {
		const device = await newDevice();
		const payload: PushPayload = {
			title: 'Obavijesti rade.',
			body: 'Ovako će stizati podsjetnici.',
			tag: 'test',
			url: '/'
		};
		const body = await encryptPayload(device, new TextEncoder().encode(JSON.stringify(payload)));
		expect(JSON.parse(await readPush(device, body))).toEqual(payload);
		// Every message has its own salt and key: the same words never look the same twice.
		const again = await encryptPayload(device, new TextEncoder().encode(JSON.stringify(payload)));
		expect(toBase64Url(again)).not.toBe(toBase64Url(body));
		// Another device's keys can't open it.
		await expect(readPush(await newDevice(), body)).rejects.toThrow();
	});

	it('refuses more than a push may carry, and keys that aren’t a browser’s', async () => {
		const device = await newDevice();
		await expect(encryptPayload(device, new Uint8Array(maxPlaintext + 1))).rejects.toThrow();
		expect((await encryptPayload(device, new Uint8Array(maxPlaintext))).length).toBe(
			86 + maxPlaintext + 1 + 16
		);
		await expect(
			encryptPayload({ ...device, auth: toBase64Url(new Uint8Array(8)) }, new Uint8Array(1))
		).rejects.toThrow();
	});
});

describe('VAPID (RFC 8292)', () => {
	it('signs a push service’s authorization for its origin, verifiable with the key devices subscribe with', async () => {
		const secret = await createVapidSecret();
		const key = await vapidKey(secret);
		expect(key.publicKey).toBe(vapidPublicKey(secret));
		const now = Date.UTC(2026, 11, 20);
		const header = await vapidAuthorization(
			key,
			'https://fcm.googleapis.com/fcm/send/abc',
			'https://homebase.example',
			now
		);
		const [, token, publicKey] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
		expect(publicKey).toBe(key.publicKey);
		const [head, claims, signature] = token!.split('.');
		const read = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));
		expect(read(head!)).toEqual({ typ: 'JWT', alg: 'ES256' });
		expect(read(claims!)).toEqual({
			aud: 'https://fcm.googleapis.com',
			exp: now / 1000 + 12 * 60 * 60,
			sub: 'https://homebase.example'
		});
		const verifier = await crypto.subtle.importKey(
			'raw',
			fromBase64Url(publicKey!)!,
			{ name: 'ECDSA', namedCurve: 'P-256' },
			false,
			['verify']
		);
		expect(
			await crypto.subtle.verify(
				{ name: 'ECDSA', hash: 'SHA-256' },
				verifier,
				fromBase64Url(signature!)!,
				new TextEncoder().encode(`${head}.${claims}`)
			)
		).toBe(true);
	});

	it('refuses a secret that isn’t a P-256 key', () => {
		expect(() => vapidPublicKey('not.a.key')).toThrow();
	});
});

describe('where pushes go', () => {
	it('only to the push services browsers use, over HTTPS', () => {
		expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
		expect(isPushEndpoint('https://web.push.apple.com/QGuQyavXutnMH6Ll')).toBe(true);
		expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
		expect(isPushEndpoint('http://fcm.googleapis.com/fcm/send/abc')).toBe(false);
		expect(isPushEndpoint('https://fcm.googleapis.com.evil.example/x')).toBe(false);
		expect(isPushEndpoint('https://evil.example/fcm.googleapis.com')).toBe(false);
		expect(isPushEndpoint(42)).toBe(false);
	});

	it('takes browser keys and refuses points off the curve', async () => {
		const device = await newDevice();
		expect(await pushKey(device.p256dh, 65)).toBe(device.p256dh);
		expect(await pushKey(device.auth, 16)).toBe(device.auth);
		const offCurve = new Uint8Array(65);
		offCurve[0] = 4;
		expect(await pushKey(toBase64Url(offCurve), 65)).toBe(null);
		expect(await pushKey('not base64url!', 16)).toBe(null);
		expect(await pushKey(undefined, 16)).toBe(null);
	});

	it('sends with TTL, high urgency and the encoding, and reads the answer', async () => {
		const device = await newDevice();
		const secret = await createVapidSecret();
		const payload: PushPayload = { title: 'T', tag: 'test', url: '/' };
		const sent: Request[] = [];
		const answering = (status: number) =>
			(async (input: RequestInfo | URL, init?: RequestInit) => {
				sent.push(new Request(input, init));
				return new Response(null, { status });
			}) as typeof fetch;
		const options = { subject: 'https://homebase.example', ttl: 300, topic: 'test' };
		expect(await sendPush(secret, device, payload, { ...options, fetcher: answering(201) })).toBe(
			'sent'
		);
		const [request] = sent;
		expect(request!.url).toBe(device.endpoint);
		expect(request!.headers.get('TTL')).toBe('300');
		expect(request!.headers.get('Urgency')).toBe('high');
		expect(request!.headers.get('Topic')).toBe('test');
		expect(request!.headers.get('Content-Encoding')).toBe('aes128gcm');
		expect(request!.headers.get('Authorization')).toMatch(/^vapid t=.+, k=.+$/);
		const body = new Uint8Array(await request!.arrayBuffer());
		expect(JSON.parse(await readPush(device, body))).toEqual(payload);

		for (const [status, outcome] of [
			[404, 'gone'],
			[410, 'gone'],
			[429, 'again'],
			[503, 'again'],
			[400, 'refused']
		] as const)
			expect(
				await sendPush(secret, device, payload, { ...options, fetcher: answering(status) })
			).toBe(outcome);
		const unreachable = (async () => {
			throw new Error('offline');
		}) as typeof fetch;
		expect(await sendPush(secret, device, payload, { ...options, fetcher: unreachable })).toBe(
			'again'
		);
	});
});
