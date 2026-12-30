// The calendar's records on the server (docs/calendar.md): each synced entity is
// `{ table, validate, write, remove, read, since, afterWrite }`, so sync and every other route treat them alike
// (the registry is worker/entities.ts; the lists' two are in worker/lists.ts). Requests are checked by hand, field by field, and then against the
// calendar's own rules from #lib/calendar, the same ones the entry form can check before it saves.
//
// Every write takes a new `rev` per row, so revs are unique across tables and sync can page by them. Writes go
// through a `Store` that adds up the cursors' `rowsWritten`, which the row budget (≤ 30 a change) is measured
// with. Reminders are read from these records when they're due (worker/reminders.ts), so `afterWrite` has only
// one thing to do: drop the notifications still waiting to be sent about what was just confirmed or deleted.

import type {
	EntityName,
	EntityRecord,
	Member,
	MemberInput,
	MemberRecord,
	SyncRecord
} from '#lib/api.ts';
import {
	eventProblem,
	isDate,
	isTime,
	orphanedOverrides,
	overrideId,
	overrideProblem,
	profiles,
	readRepeat,
	type CalendarEvent,
	type Confirmation,
	type EventFields,
	type Override,
	type OverrideFields,
	type Profile,
	type Remind
} from '#lib/calendar';
import { maxMembers } from '#lib/members.ts';
import { fail, fields, id, invalid, member, string } from './http.ts';

type Fields = Record<string, unknown>;

/** SQL with the rows it writes counted, and the next `rev`. */
export interface Store {
	rows<T extends Record<string, SqlStorageValue>>(query: string, ...params: SqlStorageValue[]): T[];
	nextRev(): number;
}

/** Who writes, and when (ms). */
export interface Meta {
	by: string;
	at: number;
}

export type { EntityName, MemberRecord, SyncRecord };

/** One written row, as sync and the channel send it: `{type: 'change', entity, op, record, rev}`. */
export type Change = EntityRecord & { op: 'upsert' | 'delete'; rev: number };

export interface Entity<Input, Stored extends SyncRecord = SyncRecord> {
	table: string;
	/** Whether `PUT`/`DELETE /api/{entity}/{id}` take it (confirmations come through /api/occurrences). */
	direct: boolean;
	/** A request body for `id`, checked, or an HttpError. */
	validate(store: Store, id: string, body: Fields): Input;
	/** Creates or changes it; nothing when it's already exactly so (a repeated create). */
	write(store: Store, id: string, input: Input, meta: Meta): Change[];
	/** Tombstones it; nothing when it already is one. */
	remove(store: Store, id: string, meta: Meta): Change[];
	/** The record, tombstone too. */
	read(store: Store, id: string): Stored | undefined;
	/** Records with `rev > since`, by rev, at most `limit`. */
	since(store: Store, since: number, limit: number): Stored[];
	afterWrite(store: Store, change: Change): void;
}

const nothing = () => {};

/** Notifications not sent yet (worker/family.ts `pushes`) about an event, or one occurrence of it, go. */
function dropPushes(store: Store, eventId: string, occurrence?: string) {
	if (occurrence === undefined) store.rows('DELETE FROM pushes WHERE event_id = ?', eventId);
	else store.rows('DELETE FROM pushes WHERE event_id = ? AND occurrence = ?', eventId, occurrence);
}

// ── Fields ───────────────────────────────────────────────────────────────────────────────────────────────

export const maxTitleLength = 200;
export const maxNotesLength = 4000;
export const maxFirstStepLength = 200;
export const maxTravelMinutes = 720;

/** One line of text as kept: no control characters, single spaces, trimmed. Emoji joiners stay. */
export const line = (value: unknown, max: number) =>
	string(value, max * 2)
		.replace(/\p{Cc}/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();

const nullable = <T>(value: unknown, read: (value: unknown) => T): T | null =>
	value === null || value === undefined ? null : read(value);

const date = (value: unknown) => (isDate(value) ? value : fail(400, 'date'));
const time = (value: unknown) => (isTime(value) ? value : fail(400, 'time'));

/** The keys a body may have: its fields and, echoed back by an app, what sync added. */
export function onlyKeys(body: Fields, allowed: readonly string[]) {
	const echoed = ['id', 'rev', 'updatedAt', 'updatedBy', 'deleted'];
	for (const key of Object.keys(body))
		if (!allowed.includes(key) && !echoed.includes(key)) invalid();
}

/** The member ids that exist, tombstones too: an event made offline may name someone removed since. */
function knownMembers(store: Store, ids: string[]) {
	if (!ids.length) return;
	const found = store.rows<{ n: number }>(
		'SELECT COUNT(*) AS n FROM members WHERE id IN (SELECT value FROM json_each(?))',
		JSON.stringify(ids)
	)[0]!.n;
	if (found !== new Set(ids).size) fail(400, 'unknown_member');
}

const eventKeys = [
	'kind',
	'title',
	'notes',
	'startDate',
	'endDate',
	'startTime',
	'endTime',
	'firstStep',
	'travelMin',
	'profile',
	'remind',
	'repeat',
	'lead',
	'members'
] as const;

/** An exact reminder; `eventProblem` checks its numbers. */
function readRemind(value: unknown): Remind {
	const body = fields(value);
	for (const key of Object.keys(body)) if (key !== 'days' && key !== 'time') invalid();
	return { days: body.days as number, time: time(body.time) };
}

/**
 * An event or task as the app sends it, whole (a PUT replaces it): `kind`, `title` and `startDate` are
 * required, the rest default to an all-day, one-day, non-repeating "Normal" event without members. An app from before
 * exact reminders doesn't send `remind`: its edit leaves the one `before` had.
 */
export function readEvent(store: Store, body: Fields, before?: CalendarEvent): EventFields {
	onlyKeys(body, eventKeys);
	const kind = body.kind === 'event' || body.kind === 'task' ? body.kind : invalid();
	const title = line(body.title, maxTitleLength);
	if (!title || title.length > maxTitleLength) fail(400, 'title');
	const notes =
		body.notes === undefined
			? ''
			: string(body.notes, maxNotesLength).replace(/[\p{Cc}--[\n\t]]/gv, '');
	const startDate = date(body.startDate);
	const endDate = body.endDate === undefined ? startDate : date(body.endDate);
	const firstStep = nullable(body.firstStep, (value) => line(value, maxFirstStepLength)) || null;
	if (firstStep && firstStep.length > maxFirstStepLength) invalid();
	const travelMin = nullable(body.travelMin, (value) =>
		Number.isInteger(value) && (value as number) > 0 && (value as number) <= maxTravelMinutes
			? (value as number)
			: invalid()
	);
	const profile: Profile =
		body.profile === undefined
			? 'obicno'
			: profiles.includes(body.profile as Profile)
				? (body.profile as Profile)
				: invalid();
	const repeat = nullable(body.repeat, (value) => readRepeat(value) ?? fail(400, 'repeat'));
	const lead = nullable(body.lead, id);
	const members = body.members === undefined ? [] : body.members;
	if (!Array.isArray(members) || members.length > maxMembers) invalid();
	const memberIds = (members as unknown[]).map(id);
	if (new Set(memberIds).size !== memberIds.length) invalid();
	knownMembers(store, [...memberIds, ...(lead ? [lead] : [])]);
	const event: EventFields = {
		kind,
		title,
		notes,
		startDate,
		endDate,
		startTime: nullable(body.startTime, time),
		endTime: nullable(body.endTime, time),
		firstStep,
		travelMin,
		profile,
		remind:
			body.remind === undefined ? (before?.remind ?? null) : nullable(body.remind, readRemind),
		repeat,
		lead,
		members: memberIds
	};
	const problem = eventProblem(event);
	if (problem) fail(400, problem);
	return event;
}

/** An override's id is its event's and the occurrence's: `<eventId>_<YYYY-MM-DD>` (docs/calendar.md). */
export function readOverrideId(value: string) {
	const match = /^(.{36})_(\d{4}-\d\d-\d\d)$/.exec(value) ?? invalid();
	return { eventId: id(match[1]), occurrence: date(match[2]) };
}

// ── Rows ─────────────────────────────────────────────────────────────────────────────────────────────────

interface EventRow extends Record<string, SqlStorageValue> {
	id: string;
	kind: 'event' | 'task';
	title: string;
	notes: string;
	start_date: string;
	end_date: string;
	start_time: string | null;
	end_time: string | null;
	first_step: string | null;
	travel_min: number | null;
	profile: Profile;
	remind: string | null;
	repeat: string | null;
	lead_member: string | null;
	rev: number;
	updated_at: number;
	updated_by: string | null;
	deleted: number;
}

interface OverrideRow extends Record<string, SqlStorageValue> {
	id: string;
	event_id: string;
	occurrence: string;
	moved_to_date: string | null;
	moved_to_time: string | null;
	skipped: number;
	rev: number;
	updated_at: number;
	updated_by: string | null;
	deleted: number;
}

interface ConfirmationRow extends Record<string, SqlStorageValue> {
	id: string;
	event_id: string;
	occurrence: string;
	state: 'done' | 'snoozed';
	until: number | null;
	by_member: string;
	at: number;
	rev: number;
	updated_at: number;
	updated_by: string | null;
	deleted: number;
}

interface MemberRow extends Record<string, SqlStorageValue> {
	id: string;
	name: string;
	color: Member['color'];
	glyph: string;
	sort: number;
	morning: number;
	evening: number;
	has_device: number;
	rev: number;
	updated_at: number;
	updated_by: string | null;
	deleted: number;
}

export const synced = (row: {
	rev: number;
	updated_at: number;
	updated_by: string | null;
	deleted: number;
}) => ({
	rev: row.rev,
	updatedAt: row.updated_at,
	updatedBy: row.updated_by,
	deleted: row.deleted === 1
});

const memberRecord = (row: MemberRow): MemberRecord => ({
	id: row.id,
	name: row.name,
	color: row.color,
	glyph: row.glyph,
	sort: row.sort,
	hasDevice: row.has_device === 1,
	morning: row.morning === 1,
	evening: row.evening === 1,
	...synced(row)
});

/** A member with whether a device is signed in as them: that decides who reminders can reach. */
const memberSelect =
	'SELECT *, EXISTS (SELECT 1 FROM devices WHERE member_id = members.id) AS has_device FROM members';

const overrideRecord = (row: OverrideRow): Override => ({
	id: row.id,
	eventId: row.event_id,
	occurrence: row.occurrence,
	movedToDate: row.moved_to_date,
	movedToTime: row.moved_to_time,
	skipped: row.skipped === 1,
	...synced(row)
});

const confirmationRecord = (row: ConfirmationRow): Confirmation => ({
	id: row.id,
	eventId: row.event_id,
	occurrence: row.occurrence,
	state: row.state,
	until: row.until,
	byMember: row.by_member,
	at: row.at,
	...synced(row)
});

/** Events from their rows, each with its members in order (one query for all of them). */
function eventRecords(store: Store, rows: EventRow[]): CalendarEvent[] {
	if (!rows.length) return [];
	const members = new Map<string, string[]>();
	for (const { event_id, member_id } of store.rows<{ event_id: string; member_id: string }>(
		`SELECT event_id, member_id FROM event_members
		 WHERE event_id IN (SELECT value FROM json_each(?)) ORDER BY event_id, sort`,
		JSON.stringify(rows.map((row) => row.id))
	))
		members.set(event_id, [...(members.get(event_id) ?? []), member_id]);
	return rows.map((row) => ({
		id: row.id,
		kind: row.kind,
		title: row.title,
		notes: row.notes,
		startDate: row.start_date,
		endDate: row.end_date,
		startTime: row.start_time,
		endTime: row.end_time,
		firstStep: row.first_step,
		travelMin: row.travel_min,
		profile: row.profile,
		remind: row.remind === null ? null : (JSON.parse(row.remind) as Remind),
		repeat: row.repeat === null ? null : (readRepeat(JSON.parse(row.repeat)) ?? null),
		lead: row.lead_member,
		members: members.get(row.id) ?? [],
		...synced(row)
	}));
}

export const readEvents = (store: Store, query: string, ...params: SqlStorageValue[]) =>
	eventRecords(store, store.rows<EventRow>(query, ...params));

export const readOverrides = (store: Store, query: string, ...params: SqlStorageValue[]) =>
	store.rows<OverrideRow>(query, ...params).map(overrideRecord);

export const readConfirmations = (store: Store, query: string, ...params: SqlStorageValue[]) =>
	store.rows<ConfirmationRow>(query, ...params).map(confirmationRecord);

export const one = <T>(list: T[]) => list[0];

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ── Members ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A member's record changed without an edit: their first device signed in, or their last one went. Its new rev
 * brings `hasDevice` to every app.
 */
export function touchMember(store: Store, memberId: string, at: number): Change[] {
	const rev = store.nextRev();
	store.rows(
		'UPDATE members SET rev = ?, updated_at = ? WHERE id = ? AND deleted = 0',
		rev,
		at,
		memberId
	);
	const record = members.read(store, memberId);
	return record && !record.deleted ? [{ entity: 'members', op: 'upsert', record, rev }] : [];
}

const members: Entity<MemberInput, MemberRecord> = {
	table: 'members',
	direct: true,
	validate(store, memberId, body) {
		const input = member({ ...fields(body), id: memberId });
		// Which reviews they want; an app that doesn't say leaves them as they are.
		for (const review of ['morning', 'evening'] as const) {
			const wanted = body[review];
			if (wanted === undefined) continue;
			input[review] = typeof wanted === 'boolean' ? wanted : invalid();
		}
		const existing = this.read(store, memberId);
		if (existing?.deleted) fail(410, 'deleted');
		if (!existing) {
			const count = store.rows<{ n: number }>(
				'SELECT COUNT(*) AS n FROM members WHERE deleted = 0'
			)[0]!.n;
			if (count >= maxMembers) fail(409, 'too_many_members');
		}
		return input;
	},
	write(store, memberId, input, meta) {
		const existing = this.read(store, memberId);
		const morning = input.morning ?? existing?.morning ?? true;
		const evening = input.evening ?? existing?.evening ?? true;
		if (
			existing &&
			!existing.deleted &&
			existing.name === input.name &&
			existing.color === input.color &&
			existing.glyph === input.glyph &&
			existing.morning === morning &&
			existing.evening === evening
		)
			return [];
		const rev = store.nextRev();
		// A new member goes last; a changed one keeps its place.
		store.rows(
			`INSERT INTO members (id, name, color, glyph, sort, rev, updated_at, updated_by, morning, evening)
			 VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(sort), -1) + 1 FROM members), ?5, ?6, ?7, ?8, ?9)
			 ON CONFLICT (id) DO UPDATE SET name = ?2, color = ?3, glyph = ?4, rev = ?5, updated_at = ?6,
			 updated_by = ?7, morning = ?8, evening = ?9`,
			memberId,
			input.name,
			input.color,
			input.glyph,
			rev,
			meta.at,
			meta.by,
			morning ? 1 : 0,
			evening ? 1 : 0
		);
		return [{ entity: 'members', op: 'upsert', record: this.read(store, memberId)!, rev }];
	},
	remove(store, memberId, meta) {
		const existing = this.read(store, memberId) ?? fail(404, 'not_found');
		if (existing.deleted) return [];
		// A member with a phone signed in is removed by removing the phone first (Family → Remove).
		if (store.rows('SELECT 1 FROM devices WHERE member_id = ? LIMIT 1', memberId).length)
			fail(409, 'member_has_devices');
		const rev = store.nextRev();
		store.rows(
			'UPDATE members SET deleted = 1, rev = ?, updated_at = ?, updated_by = ? WHERE id = ?',
			rev,
			meta.at,
			meta.by,
			memberId
		);
		return [{ entity: 'members', op: 'delete', record: this.read(store, memberId)!, rev }];
	},
	read: (store, memberId) =>
		one(store.rows<MemberRow>(`${memberSelect} WHERE id = ?`, memberId).map(memberRecord)),
	since: (store, since, limit) =>
		store
			.rows<MemberRow>(`${memberSelect} WHERE rev > ? ORDER BY rev LIMIT ?`, since, limit)
			.map(memberRecord),
	afterWrite: nothing
};

// ── Events ───────────────────────────────────────────────────────────────────────────────────────────────

const readEvent1 = (store: Store, eventId: string) =>
	one(readEvents(store, 'SELECT * FROM events WHERE id = ?', eventId));

/** Its members as rows: only what changed is written, so an edit that keeps them writes none. */
function writeEventMembers(store: Store, eventId: string, next: string[], previous: string[]) {
	const removed = previous.filter((memberId) => !next.includes(memberId));
	if (removed.length)
		store.rows(
			'DELETE FROM event_members WHERE event_id = ? AND member_id IN (SELECT value FROM json_each(?))',
			eventId,
			JSON.stringify(removed)
		);
	next.forEach((memberId, sort) => {
		const before = previous.indexOf(memberId);
		if (before === sort) return;
		store.rows(
			`INSERT INTO event_members (event_id, member_id, sort) VALUES (?1, ?2, ?3)
			 ON CONFLICT (event_id, member_id) DO UPDATE SET sort = ?3`,
			eventId,
			memberId,
			sort
		);
	});
}

/** Tombstones the overrides an event's rule no longer gives (after "all" changed it). */
function dropOrphans(store: Store, event: EventFields & { id: string }, meta: Meta): Change[] {
	const own = readOverrides(
		store,
		'SELECT * FROM overrides WHERE event_id = ? AND deleted = 0',
		event.id
	);
	return orphanedOverrides(event, own).flatMap((override) =>
		overrides.remove(store, override.id, meta)
	);
}

/** Writes an event's row and members, and drops overrides it no longer gives. */
export function writeEvent(
	store: Store,
	eventId: string,
	input: EventFields,
	meta: Meta
): Change[] {
	const existing = readEvent1(store, eventId);
	if (existing?.deleted) fail(410, 'deleted');
	if (existing && sameJson(fieldsOf(existing), input)) return [];
	const rev = store.nextRev();
	store.rows(
		`INSERT INTO events (id, kind, title, notes, start_date, end_date, start_time, end_time, first_step,
		   travel_min, profile, repeat, lead_member, rev, updated_at, updated_by,
		   remind)
		 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
		 ON CONFLICT (id) DO UPDATE SET kind = ?2, title = ?3, notes = ?4, start_date = ?5, end_date = ?6,
		   start_time = ?7, end_time = ?8, first_step = ?9, travel_min = ?10, profile = ?11, repeat = ?12,
		   lead_member = ?13, rev = ?14, updated_at = ?15, updated_by = ?16, remind = ?17`,
		eventId,
		input.kind,
		input.title,
		input.notes,
		input.startDate,
		input.endDate,
		input.startTime,
		input.endTime,
		input.firstStep,
		input.travelMin,
		input.profile,
		input.repeat === null ? null : JSON.stringify(input.repeat),
		input.lead,
		rev,
		meta.at,
		meta.by,
		input.remind ? JSON.stringify(input.remind) : null
	);
	writeEventMembers(store, eventId, input.members, existing?.members ?? []);
	// Moved: a push still waiting for a busy service would go out with the old time. Other edits leave it be, as
	// a reminder with an old title is worth more than none.
	if (
		existing &&
		(existing.startDate !== input.startDate ||
			existing.startTime !== input.startTime ||
			!sameJson(existing.remind, input.remind))
	)
		dropPushes(store, eventId);
	const changes: Change[] = [
		{ entity: 'events', op: 'upsert', record: readEvent1(store, eventId)!, rev }
	];
	if (
		existing &&
		(existing.startDate !== input.startDate || !sameJson(existing.repeat, input.repeat))
	)
		changes.push(...dropOrphans(store, { ...input, id: eventId }, meta));
	return changes;
}

/** The fields of a stored event, in the order `readEvent` gives them, to tell a repeated PUT. */
function fieldsOf(event: CalendarEvent): EventFields {
	const out = {} as Record<string, unknown>;
	for (const key of eventKeys) out[key] = event[key];
	return out as unknown as EventFields;
}

const events: Entity<EventFields, CalendarEvent> = {
	table: 'events',
	direct: true,
	validate: (store, eventId, body) => {
		id(eventId);
		return readEvent(store, body, readEvent1(store, eventId));
	},
	write: writeEvent,
	remove(store, eventId, meta) {
		const existing = readEvent1(store, eventId) ?? fail(404, 'not_found');
		if (existing.deleted) return [];
		const rev = store.nextRev();
		store.rows(
			'UPDATE events SET deleted = 1, rev = ?, updated_at = ?, updated_by = ? WHERE id = ?',
			rev,
			meta.at,
			meta.by,
			eventId
		);
		// Its overrides and confirmations stay: nothing shows them without the event, and export keeps them.
		return [{ entity: 'events', op: 'delete', record: readEvent1(store, eventId)!, rev }];
	},
	read: readEvent1,
	since: (store, since, limit) =>
		readEvents(store, 'SELECT * FROM events WHERE rev > ? ORDER BY rev LIMIT ?', since, limit),
	afterWrite(store, change) {
		if (change.op === 'delete') dropPushes(store, change.record.id);
	}
};

// ── Overrides ────────────────────────────────────────────────────────────────────────────────────────────

const readOverride1 = (store: Store, overrideKey: string) =>
	one(readOverrides(store, 'SELECT * FROM overrides WHERE id = ?', overrideKey));

const overrides: Entity<OverrideFields, Override> = {
	table: 'overrides',
	direct: true,
	validate(store, overrideKey, body) {
		const { eventId, occurrence } = readOverrideId(overrideKey);
		onlyKeys(body, ['eventId', 'occurrence', 'movedToDate', 'movedToTime', 'skipped']);
		if (body.eventId !== undefined && body.eventId !== eventId) invalid();
		if (body.occurrence !== undefined && body.occurrence !== occurrence) invalid();
		const skipped =
			body.skipped === undefined
				? false
				: typeof body.skipped === 'boolean'
					? body.skipped
					: invalid();
		const input: OverrideFields = {
			eventId,
			occurrence,
			// A cancelled occurrence isn't anywhere.
			movedToDate: skipped ? null : nullable(body.movedToDate, date),
			movedToTime: skipped ? null : nullable(body.movedToTime, time),
			skipped
		};
		const event = readEvent1(store, eventId);
		if (!event || event.deleted) fail(404, 'unknown_event');
		const problem = overrideProblem(event, input);
		if (problem) fail(400, problem);
		return input;
	},
	write(store, overrideKey, input, meta) {
		const existing = readOverride1(store, overrideKey);
		if (
			existing &&
			!existing.deleted &&
			existing.movedToDate === input.movedToDate &&
			existing.movedToTime === input.movedToTime &&
			existing.skipped === input.skipped
		)
			return [];
		const rev = store.nextRev();
		// A cancelled-then-restored occurrence is cancelled again with the same id: the tombstone comes back.
		store.rows(
			`INSERT INTO overrides (id, event_id, occurrence, moved_to_date, moved_to_time, skipped, rev, updated_at,
			   updated_by)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
			 ON CONFLICT (id) DO UPDATE SET moved_to_date = ?4, moved_to_time = ?5, skipped = ?6, rev = ?7,
			   updated_at = ?8, updated_by = ?9, deleted = 0`,
			overrideKey,
			input.eventId,
			input.occurrence,
			input.movedToDate,
			input.movedToTime,
			input.skipped ? 1 : 0,
			rev,
			meta.at,
			meta.by
		);
		return [{ entity: 'overrides', op: 'upsert', record: readOverride1(store, overrideKey)!, rev }];
	},
	remove(store, overrideKey, meta) {
		const existing = readOverride1(store, overrideKey) ?? fail(404, 'not_found');
		if (existing.deleted) return [];
		const rev = store.nextRev();
		store.rows(
			'UPDATE overrides SET deleted = 1, rev = ?, updated_at = ?, updated_by = ? WHERE id = ?',
			rev,
			meta.at,
			meta.by,
			overrideKey
		);
		return [{ entity: 'overrides', op: 'delete', record: readOverride1(store, overrideKey)!, rev }];
	},
	read: readOverride1,
	since: (store, since, limit) =>
		readOverrides(
			store,
			'SELECT * FROM overrides WHERE rev > ? ORDER BY rev LIMIT ?',
			since,
			limit
		),
	afterWrite(store, change) {
		// Moved or cancelled: words about the old time mustn't go out.
		if (change.entity === 'overrides')
			dropPushes(store, change.record.eventId, change.record.occurrence);
	}
};

// ── Confirmations ────────────────────────────────────────────────────────────────────────────────────────

export interface ConfirmationInput {
	eventId: string;
	occurrence: string;
	state: 'done' | 'snoozed';
	until: number | null;
}

const readConfirmation1 = (store: Store, confirmationId: string) =>
	one(
		store
			.rows<ConfirmationRow>('SELECT * FROM confirmations WHERE id = ?', confirmationId)
			.map(confirmationRecord)
	);

const confirmations: Entity<ConfirmationInput, Confirmation> = {
	table: 'confirmations',
	direct: false,
	validate: () => invalid(),
	write(store, confirmationId, input, meta) {
		const existing = readConfirmation1(store, confirmationId);
		// The same id again is the same tap, sent twice (an outbox after a lost answer): already done.
		if (existing) {
			if (
				existing.eventId !== input.eventId ||
				existing.occurrence !== input.occurrence ||
				existing.state !== input.state
			)
				fail(409, 'conflict');
			return [];
		}
		const rev = store.nextRev();
		store.rows(
			`INSERT INTO confirmations (id, event_id, occurrence, state, until, by_member, at, rev, updated_at,
			   updated_by)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?7, ?6)`,
			confirmationId,
			input.eventId,
			input.occurrence,
			input.state,
			input.until,
			meta.by,
			meta.at,
			rev
		);
		return [
			{
				entity: 'confirmations',
				op: 'upsert',
				record: readConfirmation1(store, confirmationId)!,
				rev
			}
		];
	},
	/** "Undo": a Done tapped by mistake would silence everyone's reminders. */
	remove(store, confirmationId, meta) {
		const existing = readConfirmation1(store, confirmationId);
		if (!existing) fail(404, 'unknown_confirmation');
		if (existing.deleted) return [];
		const rev = store.nextRev();
		store.rows(
			'UPDATE confirmations SET deleted = 1, rev = ?, updated_at = ?, updated_by = ? WHERE id = ?',
			rev,
			meta.at,
			meta.by,
			confirmationId
		);
		return [
			{
				entity: 'confirmations',
				op: 'delete',
				record: readConfirmation1(store, confirmationId)!,
				rev
			}
		];
	},
	read: readConfirmation1,
	since: (store, since, limit) =>
		store
			.rows<ConfirmationRow>(
				'SELECT * FROM confirmations WHERE rev > ? ORDER BY rev LIMIT ?',
				since,
				limit
			)
			.map(confirmationRecord),
	afterWrite(store, change) {
		if (change.entity === 'confirmations')
			dropPushes(store, change.record.eventId, change.record.occurrence);
	}
};

/** The members and the calendar, for the registry in worker/entities.ts. */
export const calendarEntities = { members, events, overrides, confirmations };
