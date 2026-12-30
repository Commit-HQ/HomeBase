// What becomes of an occurrence's reminders: the final one comes again until someone taps Done,
// a snooze moves it, and Done ends it, for everyone. A pure function of the stored records, so the Durable
// Object, which sends them, and the app, which shows "Now" and "again at 16:30", can't disagree, and an
// edit needs nothing recomputed: the next look at the records is already right.

import { relativeParts, ZONE, zoned, type RelativeParts } from '#lib/time';
import { hhmm } from './dates.ts';
import { instanceKey, type Instance } from './instances.ts';
import type { CalendarEvent, Confirmation } from './records.ts';
import { anchor, eveningReview, reminderTimes, type ReminderKind } from './reminders.ts';

/** An unanswered final reminder comes this many times more, this many minutes apart. */
export const repeatTimes = 3;
export const repeatMinutes = 10;
/** Entered too late for its final reminder ("take the cake out in 20 min"): this long before, if there's still time. */
export const lateMinutes = 10;
/** A task entered on its own day after its reminder ("pay the kindergarten today" at 14:00): this long after. */
export const lateTaskMinutes = 60;

/** The two daily reviews, on the family's wall clock. */
export const morningReview = '07:30';
export { eveningReview };

export type DueKind = ReminderKind | 'repeat' | 'snooze';

export interface Due {
	kind: DueKind;
	/** The instant, ms. */
	at: number;
}

/** What the family has said about an occurrence. Done stands whatever comes after it. */
export interface Standing {
	done: Confirmation | null;
	snooze: Confirmation | null;
}

export const nothingSaid: Standing = { done: null, snooze: null };

/** Each occurrence's standing: its latest Done, or else its latest Snooze. */
export function standings(confirmations: readonly Confirmation[]) {
	const out = new Map<string, Standing>();
	for (const item of confirmations) {
		if (item.deleted) continue;
		const key = instanceKey(item);
		const own = out.get(key) ?? { ...nothingSaid };
		const slot = item.state === 'done' ? 'done' : 'snooze';
		if (!own[slot] || own[slot].at < item.at) own[slot] = item;
		out.set(key, own);
	}
	return out;
}

const minutes = (count: number) => count * 60_000;

/**
 * The final reminder's instant, which its repeats count from. Entered (or changed) after it had passed, an
 * occurrence would never remind, so it gets one that still helps: ten minutes before the start or leaving, or
 * right then when it's closer than that; for a task on its own day, an hour after it was entered.
 */
export function finalAt(instance: Instance): number {
	const final = reminderTimes(instance).find(({ kind }) => kind === 'final')!.at.epochMilliseconds;
	const entered = instance.changedAt;
	if (entered <= final) return final;
	if (instance.kind === 'task') {
		const later = entered + minutes(lateTaskMinutes);
		return dayOf(later).equals(instance.start.toPlainDate()) ? later : final;
	}
	const at = anchor(instance).epochMilliseconds;
	if (entered >= at) return final;
	return entered < at - minutes(lateMinutes) ? at - minutes(lateMinutes) : at;
}

/**
 * Every reminder an occurrence still gets or already got, in order: its profile's, the final one's repeats, and
 * after a snooze only what comes past its end, starting with the snooze itself. A snoozed early reminder comes
 * back once; from the final one on, a snooze repeats too. Quiet never repeats. Nothing after Done, and nothing
 * from before it was entered: "for tomorrow", entered at 10:00, doesn't owe the 9:00 reminder.
 */
export function dues(instance: Instance, standing: Standing = nothingSaid): Due[] {
	if (standing.done) return [];
	const times = reminderTimes(instance);
	const quiet = instance.event.profile === 'tiho';
	const first = finalAt(instance);
	const chain = (from: number) =>
		quiet
			? []
			: Array.from({ length: repeatTimes }, (_, i): Due => ({
					kind: 'repeat',
					at: from + minutes(repeatMinutes * (i + 1))
				}));
	const planned: Due[] = [
		...times
			.filter(({ kind }) => kind !== 'final')
			.map(({ kind, at }): Due => ({ kind, at: at.epochMilliseconds })),
		{ kind: 'final', at: first }
	];
	const until = standing.snooze?.until ?? null;
	if (until === null) return since(instance, [...planned, ...chain(first)]);
	return since(instance, [
		...planned.filter(({ at }) => at > until),
		{ kind: 'snooze' as const, at: until },
		...chain(Math.max(first, until))
	]);
}

const since = (instance: Instance, all: Due[]) =>
	all.filter(({ at }) => at >= instance.changedAt).sort((a, b) => a.at - b.at);

const dayOf = (ms: number) =>
	Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(ZONE).toPlainDate();

export interface Waiting {
	/** Since when it has waited for an answer: its final reminder, or the end of a snooze after it. */
	since: number;
	/** When it reminds again, or null after the last time. */
	next: number | null;
}

/**
 * Whether an occurrence waits for Done at `now` (the "Now" bar): its final reminder
 * is out, nobody has answered, and its day isn't over. Never one with "Quiet", which asks for nothing, and not
 * while it's snoozed.
 */
export function waiting(
	instance: Instance,
	standing: Standing,
	now: Temporal.ZonedDateTime
): Waiting | null {
	if (standing.done || instance.event.profile === 'tiho') return null;
	const ms = now.epochMilliseconds;
	const all = dues(instance, standing);
	// A snooze past the final reminder took its place in the list.
	const asked =
		all.find(({ kind }) => kind === 'final') ?? all.find(({ kind }) => kind === 'snooze');
	// Entered after its time, it has nothing to ask.
	if (!asked || asked.at > ms) return null;
	const start = instance.start.toPlainDate();
	const last = Temporal.PlainDate.compare(start, dayOf(asked.at)) > 0 ? start : dayOf(asked.at);
	if (Temporal.PlainDate.compare(now.toPlainDate(), last) > 0) return null;
	return { since: asked.at, next: all.find(({ at }) => at > ms)?.at ?? null };
}

// ── Where it stands ──────────────────────────────────────────────────────────────────────────────────────

/** How far an occurrence is, for the words of a reminder, "Now" and its card (src/lib/reminder-words.ts). */
export type Stage =
	/** Close enough to count down: to leaving, or to the start without a way to go. */
	| { kind: 'leave' | 'start'; parts: RelativeParts }
	/** Time to go, not started yet. */
	| { kind: 'leaveNow' }
	/** Under way, or over, today. */
	| { kind: 'started' }
	/** A task, all day, or further off: days from today, 0 today, negative once it's gone. */
	| { kind: 'day'; days: number };

/** From how close a reminder counts down ("in 2 h 15 min") instead of naming the day. */
const countdownHours = 3;

export function stageOf(instance: Instance, now: Temporal.ZonedDateTime): Stage {
	const day = instance.start.toPlainDate();
	const days = now.toPlainDate().until(day, { largestUnit: 'day' }).days;
	if (instance.allDay) return { kind: 'day', days };
	const start = zoned(day, hhmm(instance.start));
	const compare = Temporal.ZonedDateTime.compare;
	if (compare(now, start) >= 0) return days === 0 ? { kind: 'started' } : { kind: 'day', days };
	const leave = anchor(instance);
	if (compare(now, leave) >= 0) return { kind: 'leaveNow' };
	if (compare(now.add({ hours: countdownHours }), leave) < 0) return { kind: 'day', days };
	return {
		kind: instance.event.travelMin ? 'leave' : 'start',
		parts: relativeParts(now, leave)
	};
}

// ── Who is reminded ──────────────────────────────────────────────────────────────────────────────────────

/** A member as reminders see them: someone with a device can be reminded, a child without one can't. */
export interface Person {
	id: string;
	hasDevice: boolean;
}

/**
 * Whose devices an occurrence reminds: its members who have one, and whoever leads. A child
 * without a leader is every adult's, and so is an event with nobody on it.
 */
export function recipients(
	event: Pick<CalendarEvent, 'members' | 'lead'>,
	people: readonly Person[]
): string[] {
	const adults = people.filter(({ hasDevice }) => hasDevice).map(({ id }) => id);
	const reachable = (id: string) => adults.includes(id);
	// A member no longer in the family is nobody, not a child.
	const known = event.members.filter((id) => people.some((person) => person.id === id));
	const own = [...new Set([...known, ...(event.lead ? [event.lead] : [])])].filter(reachable);
	const child = known.some((id) => !reachable(id));
	const led = event.lead !== null && reachable(event.lead);
	return own.length && (!child || led) ? own : adults;
}

// ── The daily reviews ────────────────────────────────────────────────────────────────────────────────────

export interface Review {
	kind: 'morning' | 'evening';
	at: number;
	/** The day it's about: that day in the morning, the next in the evening. */
	day: Temporal.PlainDate;
}

/** The reviews due after `after` and up to `until` (ms), in order. */
export function reviewsBetween(after: number, until: number): Review[] {
	const out: Review[] = [];
	const last = dayOf(until);
	for (
		let day = dayOf(after);
		Temporal.PlainDate.compare(day, last) <= 0;
		day = day.add({ days: 1 })
	)
		out.push(
			{ kind: 'morning', at: zoned(day, morningReview).epochMilliseconds, day },
			{
				kind: 'evening',
				at: zoned(day, eveningReview).epochMilliseconds,
				day: day.add({ days: 1 })
			}
		);
	return out.filter(({ at }) => at > after && at <= until);
}

/** The first review after an instant: at most half a day away. */
export function nextReview(after: number): Review {
	const day = dayOf(after);
	return reviewsBetween(after, zoned(day.add({ days: 2 }), '00:00').epochMilliseconds)[0]!;
}

/**
 * What a review tells one person about a day: what starts on it, is theirs, and isn't done, by time, with
 * all-day things and deadlines after the ones with a time.
 */
export function reviewItems(
	instances: readonly Instance[],
	day: Temporal.PlainDate,
	memberId: string,
	people: readonly Person[],
	said: ReadonlyMap<string, Standing>
): Instance[] {
	return instances
		.filter(
			(instance) =>
				instance.start.toPlainDate().equals(day) &&
				!said.get(instanceKey(instance))?.done &&
				recipients(instance.event, people).includes(memberId)
		)
		.sort(
			(a, b) =>
				Number(a.allDay) - Number(b.allDay) ||
				(a.allDay ? 0 : hhmm(a.start) < hhmm(b.start) ? -1 : hhmm(a.start) > hhmm(b.start) ? 1 : 0)
		);
}
