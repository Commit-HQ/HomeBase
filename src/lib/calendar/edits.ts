// Changing a repeating event (docs/calendar.md): "only this" is an override, "all" is the event itself, and
// "this and following" ends the old series the day before and starts a new one, which the server does in one
// transaction (`POST /api/events/{id}/split`), so an interrupted connection can't leave occurrences twice or
// not at all. These are the pure parts, the same in the app and in the Durable Object.

import { addDays, compareDates, plainDate } from './dates.ts';
import type { Instance } from './instances.ts';
import {
	occursOn,
	overrideId,
	type CalendarEvent,
	type EventFields,
	type Override,
	type OverrideFields
} from './records.ts';
import { countBefore, isOccurrence, type Repeat } from './recurrence.ts';

/** The fields of an event, without what sync adds. */
export function fieldsOf(event: CalendarEvent): EventFields {
	const {
		kind,
		title,
		notes,
		startDate,
		endDate,
		startTime,
		endTime,
		firstStep,
		travelMin,
		profile,
		remind = null,
		repeat,
		lead,
		members
	} = event;
	return {
		kind,
		title,
		notes,
		startDate,
		endDate,
		startTime,
		endTime,
		firstStep,
		travelMin,
		profile,
		remind,
		repeat,
		lead,
		members
	};
}

/** "Only this" → cancel: an override that skips the occurrence. */
export const skipOccurrence = (
	eventId: string,
	occurrence: string
): OverrideFields & { id: string } => ({
	id: overrideId(eventId, occurrence),
	eventId,
	occurrence,
	movedToDate: null,
	movedToTime: null,
	skipped: true
});

/**
 * "Move to tomorrow": a repeating event's occurrence moves to the day after where it is now, at
 * the same time, as an override; a one-off event or task moves whole, its span with it.
 */
export function moveToTomorrow(
	instance: Instance,
	existing?: Override
): { override: OverrideFields & { id: string } } | { event: EventFields } {
	const { event } = instance;
	if (!event.repeat) {
		const fields = fieldsOf(event);
		return {
			event: {
				...fields,
				startDate: addDays(fields.startDate, 1).toString(),
				endDate: addDays(fields.endDate, 1).toString()
			}
		};
	}
	const current = existing && !existing.deleted && !existing.skipped ? existing : undefined;
	const date = plainDate(current?.movedToDate ?? instance.occurrence);
	return {
		override: {
			id: overrideId(event.id, instance.occurrence),
			eventId: event.id,
			occurrence: instance.occurrence,
			movedToDate: date.add({ days: 1 }).toString(),
			movedToTime: current?.movedToTime ?? null,
			skipped: false
		}
	};
}

/** Overrides an event's rule no longer gives (after "all" changed it): the server tombstones them. */
export function orphanedOverrides(event: EventFields, overrides: readonly Override[]): Override[] {
	return overrides.filter(
		(override) => !override.deleted && (!event.repeat || !occursOn(event, override.occurrence))
	);
}

/**
 * "Delete → this and following" from occurrence `from`: the series ends the day before, or goes altogether when
 * `from` is its first (null).
 */
export function endBefore(event: EventFields, from: string): EventFields | null {
	if (!event.repeat || compareDates(plainDate(from), plainDate(event.startDate)) <= 0) return null;
	return {
		...event,
		repeat: { ...event.repeat, until: addDays(from, -1).toString(), count: null }
	};
}

export interface Split {
	/** The old series, ending the day before `from`; null when `from` was its first occurrence. */
	old: EventFields | null;
	/** The new series from `from` on, with what's left of a count. */
	next: EventFields;
	/** Overrides from `from` on that the new rule gives, now the new event's. */
	moved: Array<OverrideFields & { id: string }>;
	/** Ids of the old event's overrides from `from` on, which go (tombstones). */
	dropped: string[];
}

/**
 * "This and following" from occurrence `from` of `event` (docs/calendar.md): the old series ends the day
 * before; the new one (`nextId`, fields `next`) takes over. A count is shared: the new series gets what the
 * old had left. The old event's overrides from `from` on move to the new one when its rule gives the same
 * occurrence, otherwise they go. Confirmations stay with the old event.
 */
export function splitSeries(
	event: CalendarEvent,
	overrides: readonly Override[],
	from: string,
	nextId: string,
	next: EventFields
): Split {
	const rule = event.repeat;
	if (!rule || !isOccurrence(rule, event.startDate, from))
		throw new RangeError('not_an_occurrence');
	const before = countBefore(rule, event.startDate, from);
	const old = before === 0 ? null : endBefore(fieldsOf(event), from);
	let repeat: Repeat | null = next.repeat;
	// X is an occurrence, so fewer than `count` came before it.
	if (repeat && rule.count !== null && repeat.until === null)
		repeat = { ...repeat, count: rule.count - before };
	const nextFields: EventFields = { ...next, repeat };
	const moved: Split['moved'] = [];
	const dropped: string[] = [];
	for (const override of overrides) {
		if (override.deleted || override.eventId !== event.id) continue;
		if (compareDates(plainDate(override.occurrence), plainDate(from)) < 0) continue;
		dropped.push(override.id);
		if (occursOn(nextFields, override.occurrence))
			moved.push({
				id: overrideId(nextId, override.occurrence),
				eventId: nextId,
				occurrence: override.occurrence,
				movedToDate: override.movedToDate,
				movedToTime: nextFields.startTime === null ? null : override.movedToTime,
				skipped: override.skipped
			});
	}
	return { old, next: nextFields, moved, dropped };
}
