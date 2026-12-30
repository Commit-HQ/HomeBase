// A device's session (BubbleBoard's src/lib/server/session.ts): 32 random bytes in an HttpOnly,
// Secure, SameSite=Strict cookie for /api only. The server keeps only their SHA-256, so its storage can't sign
// anyone in. A session lasts 180 days from its last use, renewed at most once a week, so most requests
// don't write.

import { fromBase64Url, toBase64Url } from '#lib/base64url.ts';
import { JOIN_CODE_LIFETIME } from '#lib/codes.ts';

export const cookieName = 'hb_session';
export const tokenBytes = 32;

const day = 24 * 60 * 60 * 1000;
export const sessionLifetime = 180 * day;
export const renewAfter = 7 * day;
/** "Last seen" is written at most this often. */
export const seenEvery = 60 * 60 * 1000;
/** A ticket for "Who are you?" and a join code both last ten minutes. */
export const ticketLifetime = 10 * 60 * 1000;
export const joinCodeLifetime = JOIN_CODE_LIFETIME;

/** New random bytes, as a token's text. */
export function newToken(bytes = tokenBytes) {
	return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** How the server keeps a token, a code or a ticket: the SHA-256 of its text, in base64url. */
export async function hash(text: string) {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return toBase64Url(new Uint8Array(digest));
}

/** The session token a request carries, if it's one at all. */
export function sessionToken(request: Request) {
	const cookies = request.headers.get('Cookie') ?? '';
	for (const part of cookies.split(';')) {
		const [name, value] = part.trim().split('=', 2);
		if (name === cookieName && value && fromBase64Url(value)?.length === tokenBytes) return value;
	}
	return undefined;
}

/** The cookie that keeps a session, or that ends one with an empty value. */
export function sessionCookie(token: string, maxAge = sessionLifetime) {
	return `${cookieName}=${token}; Max-Age=${Math.floor(maxAge / 1000)}; Path=/api; HttpOnly; Secure; SameSite=Strict`;
}

export const endedCookie = () => sessionCookie('', 0);
