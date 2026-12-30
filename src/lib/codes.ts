// The codes people type: the 8-character code that adds a phone (or hands this member's
// session to another browser, a handoff code), and the 12-character SETUP_CODE. Both are
// Crockford base32 (https://www.crockford.com/base32.html): digits and capital letters without I, L, O and U, so
// 0/O and 1/I/L can't be confused. Whatever is typed is read the same way: any case, with or without dashes or
// spaces, O as 0, and I and L as 1. The server stores and compares only the hash of that reading. Shared by
// the app and the Worker.

/** The 32 symbols, in value order. */
export const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A join code's length, without its dash. */
export const JOIN_CODE_LENGTH = 8;

/** How long a join code is good for, handoff codes too: ten minutes. */
export const JOIN_CODE_LIFETIME = 10 * 60 * 1000;

/**
 * A generated SETUP_CODE's length, without its dashes: 60 random bits, `XXXX-XXXX-XXXX`. It lives only in a
 * Worker secret, so it can only be guessed online, and the whole installation allows 10 tries an hour: about
 * 87,600 a year against 2^60 ≈ 1.15 × 10^18 codes.
 */
export const SETUP_CODE_LENGTH = 12;

/** The longest setup code the field takes: 24, as made before 0.2.1, which still work. */
export const LONGEST_SETUP_CODE = 24;

const symbols = /^[0-9A-HJKMNP-TV-Z]*$/;

/** A code as typed, read as Crockford says: upper case, no dashes or spaces, O as 0, I and L as 1. */
export function normalizeCode(typed: string) {
	return typed
		.toUpperCase()
		.replace(/[\s\-‐‑‒–—]/g, '')
		.replaceAll('O', '0')
		.replace(/[IL]/g, '1');
}

/** The join code in what someone typed, or undefined when it can't be one. */
export function readJoinCode(typed: string) {
	const code = normalizeCode(typed);
	return code.length === JOIN_CODE_LENGTH && symbols.test(code) ? code : undefined;
}

/** A code in groups of four, as it's shown: `K7QM-2XRD`. */
export function groupCode(code: string) {
	return code.match(/.{1,4}/g)?.join('-') ?? '';
}

/** The Crockford symbols in what someone typed, read as Crockford says, without anything else. */
const codeSymbols = (typed: string) =>
	[...normalizeCode(typed)].filter((char) => symbols.test(char)).join('');

/**
 * What a join code field shows while someone types: read as Crockford, at most 8 symbols, with the dash after
 * the fourth. Characters that can't be in a code are dropped.
 */
export function typingJoinCode(typed: string) {
	return groupCode(codeSymbols(typed).slice(0, JOIN_CODE_LENGTH));
}

/**
 * What the setup code field shows while someone types: the same reading, in groups of four, `XXXX-XXXX-XXXX`.
 * It goes up to 24 symbols, so a code made before 0.2.1 can still be typed.
 */
export function typingSetupCode(typed: string) {
	return groupCode(codeSymbols(typed).slice(0, LONGEST_SETUP_CODE));
}

/** Whether a typed setup code is long enough to try: every try counts toward the hour's ten. */
export function setupCodeComplete(typed: string) {
	return codeSymbols(typed).length >= SETUP_CODE_LENGTH;
}

/**
 * A new random code of `length` symbols. 256 is a multiple of 32, so the low five bits of a random byte pick
 * every symbol equally often.
 */
export function randomCode(
	length: number,
	random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> = (bytes) =>
		crypto.getRandomValues(bytes)
) {
	return [...random(new Uint8Array(length))].map((byte) => CROCKFORD[byte & 31]).join('');
}

/** The code in a join link's fragment, `#kod=K7QM2XRD`, or undefined. */
export function codeFromHash(hash: string) {
	const value = new URLSearchParams(hash.replace(/^#/, '')).get('kod');
	return value ? readJoinCode(value) : undefined;
}
