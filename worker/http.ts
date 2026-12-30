// Answers and request bodies for the family's API, checked by hand before anything reaches the database
// (BubbleBoard's src/lib/server/validate.ts). A check that fails throws an HttpError, which worker/family.ts
// turns into `{ error }` with its status.

import { isLocale, type Locale } from '#lib/i18n/locale.ts';
import { deviceKinds, type DeviceKind, type MemberInput } from '#lib/api.ts';
import { cleanName, isGlyph, isMemberColor, maxNameLength } from '#lib/members.ts';

export class HttpError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		readonly headers: Record<string, string> = {}
	) {
		super(code);
		this.name = 'HttpError';
	}
}

/** Stops the request with a status and a short code the app recognises. */
export function fail(status: number, code: string, headers?: Record<string, string>): never {
	throw new HttpError(status, code, headers);
}

export const invalid = (): never => fail(400, 'invalid');

type Fields = Record<string, unknown>;

/** Bodies are small JSON; the largest, a bootstrap with every member, is far below this. */
const maxBytes = 16 * 1024;

/** Reads a JSON object, refusing other types and stopping as soon as it's larger than `max` bytes. */
export async function readJson(request: Request, max = maxBytes): Promise<Fields> {
	if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json')
		fail(415, 'invalid');
	if (Number(request.headers.get('content-length')) > max) fail(413, 'too_large');
	const reader = request.body?.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	while (reader) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > max) {
			await reader.cancel();
			fail(413, 'too_large');
		}
		chunks.push(value);
	}
	const body = new Uint8Array(size);
	let at = 0;
	for (const chunk of chunks) {
		body.set(chunk, at);
		at += chunk.length;
	}
	try {
		return fields(JSON.parse(new TextDecoder().decode(body)));
	} catch (error) {
		if (error instanceof HttpError) throw error;
		return invalid();
	}
}

export function fields(value: unknown): Fields {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Fields)
		: invalid();
}

/** A string of at most `max` characters. */
export const string = (value: unknown, max: number) =>
	typeof value === 'string' && value.length <= max ? value : invalid();

/** An ID made on a device: a UUID, as `crypto.randomUUID()` writes it. */
export const id = (value: unknown) =>
	typeof value === 'string' &&
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
		? value
		: invalid();

export const deviceKind = (value: unknown): DeviceKind =>
	deviceKinds.includes(value as DeviceKind) ? (value as DeviceKind) : invalid();

/** One of the app's languages. */
export const locale = (value: unknown): Locale => (isLocale(value) ? value : invalid());

/** A member as the app sends one: a name, a colour of the palette, and an initial or an emoji. */
export function member(value: unknown): MemberInput {
	const { id: memberId, name, color, glyph } = fields(value);
	const clean = cleanName(string(name, 200));
	if (!clean || clean.length > maxNameLength || !isMemberColor(color) || !isGlyph(glyph))
		return invalid();
	return { id: id(memberId), name: clean, color, glyph };
}

export function list<T>(value: unknown, item: (value: unknown) => T, max: number): T[] {
	return Array.isArray(value) && value.length <= max ? value.map(item) : invalid();
}
