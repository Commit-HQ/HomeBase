// What the API sends and takes, as types shared by the app and the Worker.

import type { CalendarEvent, Confirmation, Override } from '#lib/calendar';
import type { Locale } from './i18n/locale.ts';
import type { List, ListItem } from './lists.ts';
import type { MemberColor } from './members.ts';

export interface Member {
	id: string;
	name: string;
	color: MemberColor;
	glyph: string;
	sort: number;
	rev: number;
}

/** A member as the app sends one, new or changed. */
export interface MemberInput {
	id: string;
	name: string;
	color: MemberColor;
	glyph: string;
	/** Whether they want the reviews at 7:30 and 20:00; left out, it stays as it was (new: both). */
	morning?: boolean;
	evening?: boolean;
}

/** What kind of device a session is on, which the device list names. */
export const deviceKinds = ['iphone', 'ipad', 'android', 'computer'] as const;
export type DeviceKind = (typeof deviceKinds)[number];

export interface Device {
	id: string;
	memberId: string;
	label: DeviceKind;
	lastSeenAt: number;
	/** The device asking. */
	current: boolean;
}

/** This device's session. */
export interface Me {
	deviceId: string;
	member: Member;
	/** The language its pushes are in. */
	language?: Locale;
}

/** `GET /api/state`, the app's first request. */
export interface State {
	/** No family yet: the app shows only "Enter the setup code". */
	empty: boolean;
	signedIn: boolean;
	me?: Me;
	/** The schema's version. */
	version: number;
	/** The server's clock in the family's zone. */
	now: string;
	/** Signed in: the newest change's number, as the channel's `hello` says it. */
	rev?: number;
}

/** `POST /api/setup` and `POST /api/join`: a short-lived ticket for "Who are you?", and who to choose from. */
export interface Ticket {
	ticket: string;
	members: Member[];
	/** From a handoff code: the only member this ticket may claim, so the app skips "Who are you?". */
	memberId?: string;
}

/** `POST /api/join/claim`: an existing member, or new members (bootstrap, "Add yourself") and which is me. */
export interface Claim {
	ticket: string;
	memberId: string;
	members?: MemberInput[];
	device: DeviceKind;
	/** The app's language on this device; left out, Croatian. */
	language?: Locale;
}

/** `POST /api/join-codes`, optionally `{ forMe: true }` for a handoff code of this device's own member. */
export interface JoinCodeRequest {
	forMe?: boolean;
}

/** A new join code. `memberId`: a handoff code, which signs in as that member only. */
export interface JoinCode {
	code: string;
	expiresAt: number;
	link: string;
	memberId?: string;
}

/** `PUT /api/push`: where to push this device, and the keys its browser made. */
export interface PushSubscriptionInput {
	endpoint: string;
	p256dh: string;
	auth: string;
}

/** A member as sync sends it: with what every synced record carries, tombstones too. */
export type MemberRecord = Member & {
	/** Whether a device is signed in as them. Without one (a child), others are reminded. */
	hasDevice: boolean;
	/** The reviews they get. */
	morning: boolean;
	evening: boolean;
	updatedAt: number;
	updatedBy: string | null;
	deleted: boolean;
};

/** A synced record with the entity it belongs to. */
export type EntityRecord =
	| { entity: 'members'; record: MemberRecord }
	| { entity: 'events'; record: CalendarEvent }
	| { entity: 'overrides'; record: Override }
	| { entity: 'confirmations'; record: Confirmation }
	| { entity: 'lists'; record: List }
	| { entity: 'items'; record: ListItem };
export type EntityName = EntityRecord['entity'];
export type SyncRecord = EntityRecord['record'];

/**
 * `GET /api/sync?since=rev&know=entity,…[&limit=n]`: records changed after `since`, tombstones too, by rev. With `more`, ask
 * again with `since = rev` (the last record's); without, `rev` is the newest change's.
 */
export interface SyncPage {
	records: EntityRecord[];
	rev: number;
	more: boolean;
}

/** `PUT`/`DELETE /api/{entity}/{id}`, `POST /api/occurrences/…`: the record as stored, and the newest rev. */
export interface Written<R extends SyncRecord = SyncRecord> {
	record: R;
	rev: number;
}

/** `POST /api/occurrences/{eventId}/{date}/snooze`: 1–1440 minutes of real time, or the same time tomorrow. */
export interface SnoozeRequest {
	id: string;
	minutes: number | 'tomorrow';
}

/** What the server sends over the real-time channel: `change` for every row written. */
export type ServerMessage =
	| { type: 'hello'; rev: number }
	| ({ type: 'change'; op: 'upsert' | 'delete'; rev: number } & EntityRecord)
	| { type: 'revoked' };
