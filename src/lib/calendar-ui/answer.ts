// Answering a reminder from the app, the same from "Now" and from its card: Done with "Undo" for a slip of
// the thumb, and Snooze, which says when it comes back. And opening the card, whose address is `/?potvrdi=`, the
// same one a notification opens, so a reload keeps it.

import { goto } from '$app/navigation';
import { snoozeUntil, type Instance } from '#lib/calendar';
import { t } from '#lib/i18n';
import { reminderPath } from '#lib/push.ts';
import { markDone, snooze, undoDone } from '#lib/store/actions.ts';
import { now } from '#lib/time';
import { backText } from '#lib/views/now.ts';
import { say } from './ui.svelte.ts';

type Occurrence = Pick<Instance, 'eventId' | 'occurrence'>;

export type SnoozeChoice = number | 'tomorrow';
export const snoozeChoices: { choice: SnoozeChoice; label: string }[] = [
	{ choice: 10, label: t.now.snoozeFor.ten },
	{ choice: 60, label: t.now.snoozeFor.hour },
	{ choice: 'tomorrow', label: t.now.snoozeFor.tomorrow }
];

export async function answerDone(occurrence: Occurrence) {
	await markDone(occurrence);
	say(t.reminder.saidDone, {
		label: t.reminder.undo,
		run: () => void undoDone(occurrence)
	});
}

export async function answerLater(occurrence: Occurrence, choice: SnoozeChoice) {
	const at = now();
	await snooze(occurrence, choice);
	say(t.reminder.snoozed(backText(snoozeUntil(at, choice).epochMilliseconds, at)));
}

/** The card, over home. No step in the history: closing it, not going back, is what leads out of it. */
export const openReminder = ({ eventId, occurrence }: Occurrence) =>
	goto(reminderPath(eventId, occurrence), { replace: true, reset: false });

export const closeReminder = () => goto('/', { replace: true, reset: false });
