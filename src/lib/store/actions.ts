// What the screens do to the calendar (docs/calendar.md), as writes through the store: a new
// entry, "Done" (and undoing it), "Snooze", "Move to tomorrow", and an edit or deletion of one occurrence, this
// one and those after it, or all. Each write carries the records as they'll be, so the screens show it at once.
// New entries and answers to reminders wait for the network; edits and deletions need it and say so.
// Browser-only.

import {
	endBefore,
	fieldsOf,
	moveToTomorrow,
	overrideId,
	skipOccurrence,
	snoozeUntil,
	splitSeries,
	type CalendarEvent,
	type EventFields,
	type Instance,
	type Override,
	type OverrideFields
} from '#lib/calendar';
import type { EntityRecord, MemberInput, MemberRecord } from '../api.ts';
import { now } from '#lib/time';
import { session } from '../session.svelte.ts';
import {
	editAll,
	editFollowing,
	editSingle,
	moveOnly,
	type Draft,
	type Scope
} from '../views/entry.ts';
import { calendar } from './app.ts';
import { confirmation } from './outbox.ts';

export type Result = 'queued' | 'offline';

/** What every record carries, until the server's own arrives. */
function synced(updatedAt = Date.now()) {
	return { rev: 0, updatedAt, updatedBy: session.me?.member.id ?? null, deleted: false };
}

const eventRecord = (id: string, fields: EventFields, deleted = false): EntityRecord => ({
	entity: 'events',
	record: { ...fields, id, ...synced(), deleted }
});

const overrideRecord = (
	fields: OverrideFields & { id: string },
	deleted = false
): EntityRecord => ({
	entity: 'overrides',
	record: { ...fields, ...synced(), deleted }
});

const putEvent = (id: string, fields: EventFields, needsNetwork: boolean) =>
	calendar.write({ kind: 'put', entity: 'events', id, body: fields }, [eventRecord(id, fields)], {
		needsNetwork
	});

const deleteEvent = (event: CalendarEvent) =>
	calendar.write(
		{ kind: 'delete', entity: 'events', id: event.id },
		[eventRecord(event.id, fieldsOf(event), true)],
		{ needsNetwork: true }
	);

function putOverride({ id, ...fields }: OverrideFields & { id: string }) {
	return calendar.write(
		{ kind: 'put', entity: 'overrides', id, body: fields },
		[overrideRecord({ id, ...fields })],
		{ needsNetwork: true }
	);
}

/** A new event or task from the quick entry. */
export function createEvent(fields: EventFields): Promise<Result> {
	return putEvent(crypto.randomUUID(), fields, false);
}

type Occurrence = Pick<Instance, 'eventId' | 'occurrence'>;

const me = () => session.me?.member.id ?? null;

/** "Done" on an occurrence, for everyone. A new record with its own id, so it never conflicts. */
export function markDone(occurrence: Occurrence): Promise<Result> {
	const { write, shows } = confirmation(occurrence, { state: 'done' }, me());
	return calendar.write(write, shows);
}

/** "Snooze": the reminder comes back in 10 minutes, an hour, or at this time tomorrow. */
export function snooze(occurrence: Occurrence, minutes: number | 'tomorrow'): Promise<Result> {
	const until = snoozeUntil(now(), minutes).epochMilliseconds;
	const { write, shows } = confirmation(occurrence, { state: 'snoozed', minutes, until }, me());
	return calendar.write(write, shows);
}

/** "Undo" after a Done tapped by mistake: every Done of the occurrence goes, and it reminds again. */
export async function undoDone({ eventId, occurrence }: Occurrence) {
	for (const item of calendar.confirmations)
		if (item.state === 'done' && item.eventId === eventId && item.occurrence === occurrence)
			await calendar.write({ kind: 'delete', entity: 'confirmations', id: item.id }, [
				{ entity: 'confirmations', record: { ...item, deleted: true } }
			]);
}

/** A review turned on or off, for this member on all their devices. */
export function setReview(
	{ id, name, color, glyph, ...rest }: MemberRecord,
	review: 'morning' | 'evening',
	wanted: boolean
): Promise<Result> {
	const body: Omit<MemberInput, 'id'> = { name, color, glyph, [review]: wanted };
	return calendar.write(
		{ kind: 'put', entity: 'members', id, body },
		[{ entity: 'members', record: { ...rest, id, name, color, glyph, [review]: wanted } }],
		{ needsNetwork: true }
	);
}

const ownOverride = (instance: Instance, overrides: readonly Override[]) =>
	overrides.find((item) => item.id === overrideId(instance.eventId, instance.occurrence));

/** "Move to tomorrow": an override for a repeating event's occurrence, or the whole one-off a day later. */
export function moveTomorrow(instance: Instance, overrides: readonly Override[]): Promise<Result> {
	const change = moveToTomorrow(instance, ownOverride(instance, overrides));
	return 'override' in change
		? putOverride(change.override)
		: putEvent(instance.eventId, change.event, true);
}

/** An edited occurrence saved: a one-off whole, a repeating one as the scope says. */
export async function saveEdit(
	instance: Instance,
	after: Draft,
	scope: Scope | null,
	overrides: readonly Override[]
): Promise<Result> {
	const { event } = instance;
	if (!event.repeat || scope === null) return putEvent(event.id, editSingle(event, after), true);
	if (scope === 'all') return putEvent(event.id, editAll(event, after), true);
	if (scope === 'only') {
		const moved = moveOnly(event, instance.occurrence, after);
		const id = overrideId(event.id, instance.occurrence);
		if (moved.movedToDate === null && moved.movedToTime === null) {
			// Back where the rule puts it: the override goes.
			const kept = ownOverride(instance, overrides);
			if (!kept || kept.deleted) return 'queued';
			return calendar.write(
				{ kind: 'delete', entity: 'overrides', id },
				[overrideRecord(kept, true)],
				{ needsNetwork: true }
			);
		}
		return putOverride({
			id,
			eventId: event.id,
			occurrence: instance.occurrence,
			...moved,
			skipped: false
		});
	}
	return split(
		event,
		instance.occurrence,
		editFollowing(event, instance.occurrence, after),
		overrides
	);
}

/** "This and following": the server ends the old series and starts the new one in one transaction. */
function split(
	event: CalendarEvent,
	from: string,
	next: EventFields,
	overrides: readonly Override[]
): Promise<Result> {
	const nextId = crypto.randomUUID();
	const plan = splitSeries(
		event,
		overrides.filter((item) => item.eventId === event.id),
		from,
		nextId,
		next
	);
	const shows: EntityRecord[] = [
		plan.old ? eventRecord(event.id, plan.old) : eventRecord(event.id, fieldsOf(event), true),
		eventRecord(nextId, plan.next),
		...plan.moved.map((item) => overrideRecord(item)),
		...plan.dropped.flatMap((id) => {
			const kept = overrides.find((item) => item.id === id);
			return kept ? [overrideRecord(kept, true)] : [];
		})
	];
	return calendar.write(
		{ kind: 'split', eventId: event.id, body: { from, next: { ...next, id: nextId } } },
		shows,
		{ needsNetwork: true }
	);
}

/** "Delete": a one-off goes; a repeating occurrence, those from it on, or the whole series. */
export function deleteOccurrence(instance: Instance, scope: Scope | null): Promise<Result> {
	const { event } = instance;
	if (!event.repeat || scope === null || scope === 'all') return deleteEvent(event);
	if (scope === 'only') return putOverride(skipOccurrence(event.id, instance.occurrence));
	const ended = endBefore(fieldsOf(event), instance.occurrence);
	return ended ? putEvent(event.id, ended, true) : deleteEvent(event);
}
