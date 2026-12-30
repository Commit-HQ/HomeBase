// "Now" and the reminder's card: what waits for this person's Done, what's next, and
// one reminder in full. Plain data from the records, the same rules the server reminds by (#lib/calendar's
// schedule.ts), so the strip can't say anything the notification didn't.

import {
	anchor,
	dues,
	finalAt,
	hhmm,
	instanceKey,
	instances,
	maxRemindDays,
	nextUp,
	nothingSaid,
	recipients,
	stageOf,
	standings,
	waiting,
	type CalendarEvent,
	type Confirmation,
	type Instance,
	type Mark,
	type Override,
	type Standing
} from '#lib/calendar';
import { t } from '#lib/i18n';
import { capital, nameOf, namesOf, spokenTime, stageText } from '#lib/reminder-words.ts';
import { formatRelative, fromEpochMs, zoned } from '#lib/time';
import type { MemberRecord } from '../api.ts';
import { colorsOf, findInstance, markOf } from './status.ts';
import { shortDate } from './words.ts';

/** Rows the strip shows before "2 more". */
export const nowRowsMost = 3;

interface Records {
	events: readonly CalendarEvent[];
	overrides: readonly Override[];
	confirmations: readonly Confirmation[];
	members: readonly MemberRecord[];
	now: Temporal.ZonedDateTime;
}

const startOf = (instance: Instance) => zoned(instance.start.toPlainDate(), hhmm(instance.start));

export interface NowRow {
	key: string;
	instance: Instance;
	/** "Dentist · Ema". */
	name: string;
	/** "leave in 12 min". */
	stage: string;
	mark: Mark;
}

/**
 * What waits for this person's answer: its reminder is out, nobody tapped Done, and its day isn't over. What's
 * still ahead comes first, what needs leaving for soonest on top, then what has begun, the latest on top, then deadlines and all-day
 * things.
 */
export function nowView({ me, ...records }: Records & { me: string }): {
	rows: NowRow[];
	more: number;
} {
	const { events, overrides, confirmations, members, now } = records;
	const today = now.toPlainDate();
	const near = [
		...instances(events, overrides, today, today.add({ days: 1 })),
		// An exact reminder may be out days before.
		...instances(
			events.filter(({ remind }) => remind),
			overrides,
			today.add({ days: 2 }),
			today.add({ days: maxRemindDays })
		).filter(({ start }) => Temporal.PlainDate.compare(start, today.add({ days: 1 })) > 0)
	];
	const known = new Set(near.map(instanceKey));
	// Put off to today from a day long gone: a deadline moved on with "Tomorrow".
	const put = confirmations.flatMap((item) => {
		if (item.deleted || item.until === null || known.has(instanceKey(item))) return [];
		if (!fromEpochMs(item.until).toPlainDate().equals(today)) return [];
		known.add(instanceKey(item));
		return findInstance(events, overrides, item.eventId, item.occurrence) ?? [];
	});
	const said = standings(confirmations);
	const colors = colorsOf(members);
	const rank = (instance: Instance) =>
		instance.allDay ? 2 : Temporal.ZonedDateTime.compare(startOf(instance), now) >= 0 ? 0 : 1;
	const rows = [...near, ...put]
		.filter(
			(instance) =>
				waiting(instance, said.get(instanceKey(instance)) ?? nothingSaid, now) &&
				recipients(instance.event, members).includes(me)
		)
		.sort((a, b) => {
			const order = Temporal.ZonedDateTime.compare(anchor(a), anchor(b));
			return rank(a) - rank(b) || (rank(a) === 1 ? -order : order);
		})
		.map((instance) => ({
			key: instanceKey(instance),
			instance,
			name: nameOf(instance.event, members),
			stage: stageText(instance, now),
			mark: markOf(instance, colors)
		}));
	return { rows: rows.slice(0, nowRowsMost), more: Math.max(0, rows.length - nowRowsMost) };
}

/** "Next: Dentist · Ema at 17:00 · in 2 h 15 min", or null with nothing in the next 24 hours. */
export function nextLine({ events, overrides, confirmations, members, now }: Records) {
	const today = now.toPlainDate();
	const said = standings(confirmations);
	const ahead = instances(events, overrides, today, today.add({ days: 1 })).filter(
		(instance) => !said.get(instanceKey(instance))?.done
	);
	const next = nextUp(ahead, now);
	if (!next) return null;
	const when = formatRelative(next.until, t.time.relative);
	return {
		instance: next.instance,
		text: t.now.next(
			nameOf(next.instance.event, members),
			spokenTime(hhmm(next.instance.start)),
			next.leave ? t.stage.leave(when) : when
		)
	};
}

/** When a reminder comes back: "at 16:50", "tomorrow at 16:40", "12. 1. at 8:00". */
export function backText(ms: number, now: Temporal.ZonedDateTime) {
	const at = fromEpochMs(ms);
	const time = spokenTime(hhmm(at.toPlainDateTime()));
	const date = at.toPlainDate();
	const today = now.toPlainDate();
	if (date.equals(today)) return t.reminder.at(time);
	if (date.equals(today.add({ days: 1 }))) return t.reminder.tomorrowAt(time);
	return t.reminder.dateAt(shortDate(date, today), time);
}

export interface ReminderView {
	/** "16:20": since when it waits, or now. */
	since: string;
	/** "Leave in 20 min". */
	stage: string;
	/** "Dentist at 17:00". */
	what: string;
	/** "Ema · Dad leads · 20 min away". */
	meta: string;
	mark: Mark;
	/** Whether Done also means "I'm on my way". */
	leaving: boolean;
	/** Those with a phone: who is reminded, and who only sees. */
	people: { member: MemberRecord; you: boolean; reminded: boolean }[];
	/** When it reminds again without an answer. */
	again: string | null;
	/** While it's put off: until when. */
	snoozed: string | null;
	done: Confirmation | null;
	/** Everyone else with a phone: they see the answer. */
	watchers: string;
}

const standingOf = (instance: Instance, confirmations: readonly Confirmation[]): Standing =>
	standings(confirmations).get(instanceKey(instance)) ?? nothingSaid;

/** Until when an occurrence is put off, or null. */
export function snoozedUntil(
	instance: Instance,
	confirmations: readonly Confirmation[],
	now: Temporal.ZonedDateTime
) {
	const { done, snooze } = standingOf(instance, confirmations);
	const until = snooze?.until ?? null;
	return !done && until !== null && until > now.epochMilliseconds ? until : null;
}

/** Whether an occurrence's reminder has anything to answer yet: a task always, an event once its last one is due. */
export function answerable(
	instance: Instance,
	confirmations: readonly Confirmation[],
	now: Temporal.ZonedDateTime
) {
	const { done, snooze } = standingOf(instance, confirmations);
	return (
		instance.kind === 'task' ||
		done !== null ||
		snooze !== null ||
		now.epochMilliseconds >= finalAt(instance)
	);
}

export function reminderView(
	instance: Instance,
	{
		confirmations,
		members,
		me,
		now
	}: Pick<Records, 'confirmations' | 'members' | 'now'> & { me: string }
): ReminderView {
	const { event } = instance;
	const standing = standingOf(instance, confirmations);
	const reminded = recipients(event, members);
	const stage = stageOf(instance, now);
	const wait = waiting(instance, standing, now);
	const snoozed = snoozedUntil(instance, confirmations, now);
	const again = dues(instance, standing).find(({ at }) => at > now.epochMilliseconds);
	const lead = event.lead ? namesOf([event.lead], members) : '';
	return {
		since: spokenTime(hhmm((wait ? fromEpochMs(wait.since) : now).toPlainDateTime())),
		stage: capital(stageText(instance, now)),
		what: instance.allDay
			? event.title
			: t.reminder.what(event.title, spokenTime(hhmm(instance.start))),
		meta: [
			namesOf(event.members, members),
			lead ? t.detail.leads(lead) : '',
			event.travelMin ? t.reminder.travel(event.travelMin) : ''
		]
			.filter(Boolean)
			.join(' · '),
		mark: markOf(instance, colorsOf(members)),
		leaving: stage.kind === 'leave' || stage.kind === 'leaveNow',
		people: members
			.filter(({ hasDevice }) => hasDevice)
			.map((member) => ({
				member,
				you: member.id === me,
				reminded: reminded.includes(member.id)
			}))
			.sort((a, b) => Number(b.reminded) - Number(a.reminded)),
		again: snoozed === null && again ? backText(again.at, now) : null,
		snoozed: snoozed === null ? null : backText(snoozed, now),
		done: standing.done,
		watchers: namesOf(
			members.filter(({ id, hasDevice }) => hasDevice && id !== me).map(({ id }) => id),
			members
		)
	};
}
