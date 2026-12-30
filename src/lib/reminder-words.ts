// The words of a reminder, the same in a push the server composes, in "Now" and on the reminder's card: whose it
// is ("Dentist · Ema") and how far ("leave in 20 min", "due today"). Shared by the app and the Worker, which
// says them in the language of each device it reminds (`words`); the app has only its own.

import { hhmm, stageOf, type CalendarEvent, type Instance } from '#lib/calendar';
import { t, type Messages } from '#lib/i18n';
import { formatRelative } from '#lib/time';

export const capital = (text: string) => (text ? text[0]!.toUpperCase() + text.slice(1) : text);

/** A time as a sentence says it: "9:00", not "09:00". */
export const spokenTime = (time: string) => time.replace(/^0(?=\d:)/, '');

/** Members' names in the event's order; an id no longer in the family is left out. */
export function namesOf(
	ids: readonly string[],
	members: ReadonlyArray<{ id: string; name: string }>,
	words: Messages = t
) {
	return words.detail.people(
		ids.flatMap((id) => members.find((member) => member.id === id)?.name ?? [])
	);
}

/** "Dentist · Ema". */
export function nameOf(
	event: Pick<CalendarEvent, 'title' | 'members'>,
	members: ReadonlyArray<{ id: string; name: string }>,
	words: Messages = t
) {
	const people = namesOf(event.members, members, words);
	return people ? words.stage.name(event.title, people) : event.title;
}

/** "leave in 20 min", "in 40 min", "now", "started at 17:00", "tomorrow", "due today", "was due 12. 1.". */
export function stageText(instance: Instance, now: Temporal.ZonedDateTime, words: Messages = t) {
	const stage = stageOf(instance, now);
	switch (stage.kind) {
		case 'leave':
			return stage.parts.now
				? words.stage.leaveNow
				: words.stage.leave(formatRelative(stage.parts, words.time.relative));
		case 'start':
			return formatRelative(stage.parts, words.time.relative);
		case 'leaveNow':
			return words.stage.leaveNow;
		case 'started':
			return words.stage.started(spokenTime(hhmm(instance.start)));
		case 'day': {
			const { days } = stage;
			const date = words.dates.short(instance.start.day, instance.start.month);
			if (instance.kind === 'task')
				return days < 0
					? words.stage.deadlineWas(-days, date)
					: words.stage.deadline(words.stage.days(days));
			return days < 0 ? words.stage.wasDays(-days, date) : words.stage.days(days);
		}
	}
}
