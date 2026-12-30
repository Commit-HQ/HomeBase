// Who confirmed what: "Done" is for an occurrence and for everyone, kept with the date
// the rule gives (never the moved one), so moving an occurrence keeps its confirmation.

import {
	dues,
	instanceKey,
	instances,
	type CalendarEvent,
	type Confirmation,
	type Instance,
	type Mark,
	type Override
} from '#lib/calendar';
import type { MemberColor } from '../members.ts';

/** The "Done" of each occurrence that has one: the latest, by when it was tapped. */
export function doneByOccurrence(confirmations: readonly Confirmation[]) {
	const done = new Map<string, Confirmation>();
	for (const confirmation of confirmations) {
		if (confirmation.deleted || confirmation.state !== 'done') continue;
		const key = instanceKey(confirmation);
		const kept = done.get(key);
		if (!kept || kept.at < confirmation.at) done.set(key, confirmation);
	}
	return done;
}

/** An occurrence's colour: its first member's (docs/calendar.md), or neutral without one. */
export function markOf(
	instance: Pick<Instance, 'event'>,
	colors: ReadonlyMap<string, MemberColor>
): Mark {
	const first = instance.event.members.find((id) => colors.has(id));
	return first ? colors.get(first)! : 'neutral';
}

export const colorsOf = (members: ReadonlyArray<{ id: string; color: MemberColor }>) =>
	new Map(members.map((member) => [member.id, member.color]));

/**
 * One occurrence by its event and the date the rule gives (the card's key, src/lib/calendar-ui/ui.svelte.ts),
 * wherever it was moved; null once it's gone (deleted, skipped, or split off on another phone).
 */
export function findInstance(
	events: readonly CalendarEvent[],
	overrides: readonly Override[],
	eventId: string,
	occurrence: string
): Instance | null {
	const event = events.find((item) => item.id === eventId);
	if (!event) return null;
	const moved = overrides.find(
		(item) => !item.deleted && item.eventId === eventId && item.occurrence === occurrence
	);
	const date = Temporal.PlainDate.from(moved?.movedToDate ?? occurrence);
	return (
		instances([event], overrides, date, date).find((item) => item.occurrence === occurrence) ?? null
	);
}

/** Over how many days, today not counted, /dijagnostika says how many reminders were answered. */
export const confirmedDays = 28;

/**
 * Of the occurrences in the last four weeks whose final reminder came out, how many somebody confirmed. Today
 * doesn't count, as it can still be answered, nor does "Quiet", which asks for nothing. An occurrence changed
 * after its time is in neither number: what it asked back then isn't known any more.
 */
export function confirmedShare(
	records: {
		events: readonly CalendarEvent[];
		overrides: readonly Override[];
		confirmations: readonly Confirmation[];
	},
	today: Temporal.PlainDate
) {
	const done = doneByOccurrence(records.confirmations);
	const asked = instances(
		records.events,
		records.overrides,
		today.subtract({ days: confirmedDays }),
		today.subtract({ days: 1 })
	).filter(
		(instance) =>
			instance.event.profile !== 'tiho' &&
			Temporal.PlainDate.compare(instance.start.toPlainDate(), today) < 0 &&
			dues(instance).some(({ kind }) => kind === 'final')
	);
	return {
		all: asked.length,
		done: asked.filter((instance) => done.has(instanceKey(instance))).length
	};
}
