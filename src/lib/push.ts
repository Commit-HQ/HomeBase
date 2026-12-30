// What a push carries: JSON the server composes and encrypts for one device (RFC 8291), which the
// service worker shows as it is. Shared by the Worker and the service worker. Well under 1 KB, within the 3993
// bytes of plain text a push may carry.

export interface PushPayload {
	title: string;
	body?: string;
	/** Notifications with the same tag replace each other instead of piling up. */
	tag: string;
	/** Where a tap opens the app: a path of this address. */
	url: string;
	eventId?: string;
	occurrence?: string;
	actions?: { action: string; title: string }[];
	/** When it was due (ms): the device measures how late it came (/dijagnostika). */
	at?: number;
}

/** A reminder's tag is its occurrence, so the next one takes its place, and a tap can tell what it was about. */
export const reminderTag = (eventId: string, occurrence: string) => `${eventId}_${occurrence}`;

/** "Snooze 10 min" on the notification, and the first choice in the app. */
export const snoozeMinutes = 10;

/** Where a reminder opens the app: its card. */
export const reminderPath = (eventId: string, occurrence: string) =>
	`/?potvrdi=${eventId}/${occurrence}`;

/** What `?potvrdi=` asks about, or null when it's nothing sensible. */
export function readReminder(value: string | null) {
	const [, eventId, occurrence] = /^([0-9a-f-]{36})\/(\d{4}-\d\d-\d\d)$/.exec(value ?? '') ?? [];
	return eventId && occurrence ? { eventId, occurrence } : null;
}

// Safari gets each repeat under a tag of its own (`#` and when it was due): see the service worker.
const about = /^([0-9a-f-]{36})_(\d{4}-\d\d-\d\d)(#\d+)?$/;

/** The occurrence a tag names, or null for a review or a test. */
export function occurrenceOfTag(tag: string) {
	const [, eventId, occurrence] = about.exec(tag) ?? [];
	return eventId && occurrence ? { eventId, occurrence } : null;
}

const text = (value: unknown, max: number) =>
	typeof value === 'string' && value.length <= max ? value : undefined;

/** A path of this address, never another site's. */
export const isAppPath = (value: unknown): value is string =>
	typeof value === 'string' &&
	value.startsWith('/') &&
	!value.startsWith('//') &&
	!value.includes('\\') &&
	value.length < 512;

/** Reads a push's JSON, or undefined when it isn't one: the service worker then shows its own words. */
export function readPayload(value: unknown): PushPayload | undefined {
	if (typeof value !== 'object' || value === null) return undefined;
	const fields = value as Record<string, unknown>;
	const title = text(fields.title, 200);
	const tag = text(fields.tag, 100);
	if (!title || !tag || !isAppPath(fields.url)) return undefined;
	const actions = Array.isArray(fields.actions)
		? fields.actions.slice(0, 2).flatMap((item: unknown) => {
				const action = item as Record<string, unknown> | null;
				const name = text(action?.action, 40);
				const label = text(action?.title, 40);
				return name && label ? [{ action: name, title: label }] : [];
			})
		: [];
	const body = text(fields.body, 500);
	const eventId = text(fields.eventId, 64);
	const occurrence = text(fields.occurrence, 10);
	const at = Number.isSafeInteger(fields.at) ? (fields.at as number) : undefined;
	return {
		title,
		tag,
		url: fields.url,
		...(body ? { body } : {}),
		...(eventId ? { eventId } : {}),
		...(occurrence ? { occurrence } : {}),
		...(actions.length ? { actions } : {}),
		...(at === undefined ? {} : { at })
	};
}
