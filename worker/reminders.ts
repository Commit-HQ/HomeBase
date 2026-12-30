// Reminders on the server: what's due and in which words. Nothing is planned ahead in a table:
// what's due between two instants is read from the events, their moves and what the family said about them, with
// the app's own code (#lib/calendar's schedule.ts), so an edit, "Done" or "Snooze" can't leave a stale reminder
// behind. The object keeps one instant, up to when it has reminded (`reminded` in `meta`), and one alarm, at the
// next thing due; the two daily reviews are always among them, so it never sleeps past half a day.

import {
	dues,
	finalAt,
	instanceKey,
	instances,
	isDate,
	maxRemindDays,
	nextReview,
	nothingSaid,
	recipients,
	repeatMinutes,
	repeatTimes,
	reviewItems,
	reviewsBetween,
	hhmm,
	standings,
	type Due,
	type Instance,
	type Person,
	type Review,
	type Standing
} from '#lib/calendar';
import type { Messages } from '#lib/i18n';
import { reminderPath, reminderTag, type PushPayload } from '#lib/push.ts';
import { capital, nameOf, namesOf, spokenTime, stageText } from '#lib/reminder-words.ts';
import { fromEpochMs } from '#lib/time';
import { readConfirmations, readEvents, readOverrides, type Store } from './calendar.ts';

const minute = 60_000;
const hour = 60 * minute;
/** How long a push service keeps a reminder for a phone that's off, and how late one may still go out. */
export const reminderLifetime = hour;
export const reviewLifetime = 4 * hour;
/** Lines a review lists before "3 more". */
const reviewLines = 5;

/** A member as reminders need them. */
export interface Recipient extends Person {
	name: string;
	/** Whether they want the reviews at 7:30 and 20:00. */
	morning: boolean;
	evening: boolean;
	/** Whether a push can get to them: a device can be signed in with its notifications off. */
	hasPush: boolean;
}

export function readPeople(store: Store): Recipient[] {
	return store
		.rows<{
			id: string;
			name: string;
			morning: number;
			evening: number;
			has_device: number;
			has_push: number;
		}>(
			`SELECT id, name, morning, evening,
			   EXISTS (SELECT 1 FROM devices WHERE member_id = members.id) AS has_device,
			   EXISTS (SELECT 1 FROM devices JOIN push_subscriptions ON device_id = devices.id
			     WHERE member_id = members.id) AS has_push
			 FROM members WHERE deleted = 0 ORDER BY sort, rowid`
		)
		.map((row) => ({
			id: row.id,
			name: row.name,
			morning: row.morning === 1,
			evening: row.evening === 1,
			hasDevice: row.has_device === 1,
			hasPush: row.has_push === 1
		}));
}

/**
 * Whose devices get an occurrence's push: those it's for (`recipients`), or, when not one of them can get any,
 * everyone who can. A reminder nobody hears is the one thing this app mustn't do.
 */
function reached(event: Instance['event'], people: readonly Recipient[]) {
	const asked = recipients(event, people);
	const able = people.filter(({ hasPush }) => hasPush).map(({ id }) => id);
	return asked.some((id) => able.includes(id)) ? asked : able;
}

/** The occurrences shown from one day to another, from what's stored. */
export function readInstances(
	store: Store,
	from: Temporal.PlainDate | string,
	to: Temporal.PlainDate | string,
	/** Only those with an exact reminder. */
	exact = false
) {
	const [first, last] = [from.toString(), to.toString()];
	const events = readEvents(
		store,
		`SELECT * FROM events WHERE deleted = 0 AND (
		   (start_date <= ?2 AND (repeat IS NOT NULL OR end_date >= ?1))
		   OR id IN (SELECT event_id FROM overrides WHERE deleted = 0 AND moved_to_date BETWEEN ?1 AND ?2)
		 )${exact ? ' AND remind IS NOT NULL' : ''}`,
		first,
		last
	);
	const overrides = readOverrides(
		store,
		'SELECT * FROM overrides WHERE deleted = 0 AND event_id IN (SELECT value FROM json_each(?))',
		JSON.stringify(events.filter((event) => event.repeat).map((event) => event.id))
	);
	return instances(events, overrides, first, last);
}

/**
 * Occurrences whose snooze ends, or still repeats, in the window but whose own day may be long past ("Tomorrow" on
 * a deadline, again and again).
 */
function snoozedInstances(store: Store, after: number, until: number, known: ReadonlySet<string>) {
	const found = readConfirmations(
		store,
		`SELECT * FROM confirmations WHERE until > ? AND until <= ? AND state = 'snoozed' AND deleted = 0`,
		after - repeatTimes * repeatMinutes * minute,
		until
	);
	const out = new Map<string, Instance>();
	for (const item of found) {
		const key = instanceKey(item);
		if (known.has(key) || out.has(key) || !isDate(item.occurrence)) continue;
		const events = readEvents(
			store,
			'SELECT * FROM events WHERE id = ? AND deleted = 0',
			item.eventId
		);
		const overrides = readOverrides(
			store,
			'SELECT * FROM overrides WHERE event_id = ? AND occurrence = ? AND deleted = 0',
			item.eventId,
			item.occurrence
		);
		const day = overrides[0]?.movedToDate ?? item.occurrence;
		const instance = instances(events, overrides, day, day).find(
			({ occurrence }) => occurrence === item.occurrence
		);
		if (instance) out.set(key, instance);
	}
	return [...out.values()];
}

interface Window {
	/** Every occurrence that may remind in the window. */
	instances: Instance[];
	said: Map<string, Standing>;
}

/**
 * What may remind in `(after, until]`: at most three days before its day, or into the night after it. An exact
 * reminder may come much earlier, so those are looked for further ahead.
 */
function read(store: Store, after: number, until: number): Window {
	const from = fromEpochMs(after).toPlainDate().subtract({ days: 1 });
	const to = fromEpochMs(until).toPlainDate().add({ days: 4 });
	const near = readInstances(store, from, to);
	const known = new Set(near.map(instanceKey));
	const far = readInstances(
		store,
		to.add({ days: 1 }),
		to.add({ days: maxRemindDays }),
		true
	).filter((instance) => !known.has(instanceKey(instance)));
	for (const instance of far) known.add(instanceKey(instance));
	const all = [...near, ...far, ...snoozedInstances(store, after, until, known)];
	const said = readConfirmations(
		store,
		`SELECT * FROM confirmations WHERE (event_id, occurrence) IN
		   (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?))`,
		JSON.stringify(all.map(({ eventId, occurrence }) => [eventId, occurrence]))
	);
	return { instances: all, said: standings(said) };
}

/** An occurrence's reminders in the window. The evening before is the evening review's. */
const dueIn = ({ said }: Window, instance: Instance, after: number, until: number) =>
	dues(instance, said.get(instanceKey(instance)) ?? nothingSaid).filter(
		({ kind, at }) => kind !== 'pm' && at > after && at <= until
	);

/** When something is next due after an instant: a reminder, or the next review at the latest. */
export function nextDue(store: Store, after: number): number {
	const review = nextReview(after).at;
	const window = read(store, after, review);
	let next = review;
	for (const instance of window.instances)
		for (const { at } of dueIn(window, instance, after, review)) next = Math.min(next, at);
	return next;
}

/** One notification for some members' devices. */
export interface Message {
	members: string[];
	/** What it says, in the language of the device it goes to. */
	payload: (t: Messages) => PushPayload;
	/** How long it's still worth delivering (ms). */
	expiresAt: number;
	about?: { eventId: string; occurrence: string };
}

/**
 * The notifications due after `after` and by `now`: for each occurrence its latest reminder, so a late alarm
 * never sends three of the same, then the reviews. A reminder more than an hour late, of something that has
 * already begun, stays unsent, as does a review four hours late.
 */
export function messagesDue(store: Store, after: number, now: number): Message[] {
	const window = read(store, after, now);
	const people = readPeople(store);
	const out: Message[] = [];
	for (const instance of window.instances) {
		const due = dueIn(window, instance, after, now).at(-1);
		if (!due) continue;
		const over = instance.allDay ? instance.end : instance.start;
		const clock = fromEpochMs(now).toPlainDateTime();
		if (now - due.at > reminderLifetime && Temporal.PlainDateTime.compare(over, clock) <= 0)
			continue;
		out.push({
			members: reached(instance.event, people),
			payload: (t) => reminderPayload(instance, due, now, people, t),
			expiresAt: now + reminderLifetime,
			about: { eventId: instance.eventId, occurrence: instance.occurrence }
		});
	}
	const latest = new Map(reviewsBetween(after, now).map((review) => [review.kind, review]));
	for (const review of latest.values()) {
		if (now - review.at > reviewLifetime) continue;
		for (const person of people) {
			if (!person.hasDevice || !person[review.kind]) continue;
			const items = reviewItems(window.instances, review.day, person.id, people, window.said);
			// An empty day says nothing.
			if (!items.length) continue;
			out.push({
				members: [person.id],
				payload: (t) => reviewPayload(review, items, people, t),
				expiresAt: review.at + reviewLifetime
			});
		}
	}
	return out;
}

type Names = ReadonlyArray<{ id: string; name: string }>;

/** A title within what the service worker takes (`readPayload`), however long the event's is. */
const clip = (text: string, max = 160) =>
	text.length <= max ? text : `${text.slice(0, max - 1)}…`;

/**
 * A reminder's words: "Leave in 20 min: Dentist · Ema" / "At 17:00 · Dad leads"; a task "Car registration:
 * due today" / "First step: call the garage, 5 min". Done and Snooze go with a reminder that asks for an
 * answer, and with a task, which can be done early; "in three days: dentist" has nothing to confirm yet.
 */
export function reminderPayload(
	instance: Instance,
	due: Due,
	now: number,
	members: Names,
	t: Messages
): PushPayload {
	const words = t.push;
	const { event } = instance;
	const name = nameOf(event, members, t);
	// An alarm fires a moment after its time; "za 59 min" would be that moment showing.
	const at = fromEpochMs(now).round({ smallestUnit: 'minute', roundingMode: 'halfExpand' });
	const stage = stageText(instance, at, t);
	const task = instance.kind === 'task';
	const date = instance.start.toPlainDate();
	const today = date.equals(at.toPlainDate());
	const dayText = t.dates.long(
		t.weekdays[date.dayOfWeek - 1]!,
		date.day,
		t.monthsGenitive[date.month - 1]!
	);
	const time = spokenTime(hhmm(instance.start));
	const when = task
		? ''
		: instance.allDay
			? today
				? words.allDay
				: dayText
			: today
				? words.at(time)
				: words.dateAt(dayText, time);
	const lead = event.lead ? namesOf([event.lead], members, t) : '';
	const first = [when, lead ? t.detail.leads(lead) : ''].filter(Boolean).join(' · ');
	const body = [capital(first), event.firstStep ? words.firstStep(event.firstStep) : '']
		.filter(Boolean)
		.join('\n');
	const asks = task || due.at >= finalAt(instance);
	return {
		title: task ? words.deadline(clip(name), stage) : clip(words.reminder(capital(stage), name)),
		...(body ? { body } : {}),
		tag: reminderTag(instance.eventId, instance.occurrence),
		url: reminderPath(instance.eventId, instance.occurrence),
		eventId: instance.eventId,
		occurrence: instance.occurrence,
		at: due.at,
		...(asks
			? {
					actions: [
						{ action: 'done', title: words.done },
						{ action: 'snooze', title: words.snooze }
					]
				}
			: {})
	};
}

/** A review's words: one thing says it whole, more say how many and when the first is, then list them. */
export function reviewPayload(
	review: Review,
	items: Instance[],
	members: Names,
	t: Messages
): PushPayload {
	const words = t.push.review;
	const day = words[review.kind];
	const time = (instance: Instance) => (instance.allDay ? '' : spokenTime(hhmm(instance.start)));
	const name = (instance: Instance) =>
		instance.kind === 'task'
			? words.deadline(nameOf(instance.event, members, t))
			: nameOf(instance.event, members, t);
	const base = {
		tag: review.kind,
		// The day it's about, whenever it's opened.
		url: `/dan?d=${review.day}`,
		at: review.at
	};
	const [first] = items;
	if (items.length === 1) {
		const lead = first!.event.lead ? namesOf([first!.event.lead], members, t) : '';
		const step = first!.event.firstStep;
		const body = [lead ? capital(t.detail.leads(lead)) : '', step ? t.push.firstStep(step) : '']
			.filter(Boolean)
			.join('\n');
		return {
			...base,
			title: words.one(day, clip(name(first!)), time(first!)),
			...(body ? { body } : {})
		};
	}
	const lines = items
		.slice(0, items.length > reviewLines ? reviewLines - 1 : reviewLines)
		.map((item) => clip(item.allDay ? name(item) : words.timed(time(item), name(item)), 90));
	if (items.length > lines.length) lines.push(words.more(items.length - lines.length));
	return {
		...base,
		title: words.many(day, items.length, time(first!)),
		body: lines.join('\n')
	};
}
