// The Deadlines card: tasks not yet done, nearest first. A missed one stays, grey, with "was due …", until
// someone taps Done: never red, never gone by itself. One row per task, so a repeating one shows its
// earliest open occurrence; Done on it brings the next. With nothing due the card isn't shown.

import {
	instanceKey,
	instances,
	type CalendarEvent,
	type Confirmation,
	type Instance,
	type Override
} from '#lib/calendar';
import { doneByOccurrence } from './status.ts';

export interface DeadlineRow {
	key: string;
	instance: Instance;
	date: Temporal.PlainDate;
	state: 'overdue' | 'today' | 'upcoming';
}

/** How far back a missed task is still shown, and how far ahead one due is. */
export const deadlineWindow = { back: 180, ahead: 31 };

export function deadlineRows({
	today,
	events,
	overrides,
	confirmations,
	max = 5
}: {
	today: Temporal.PlainDate;
	events: readonly CalendarEvent[];
	overrides: readonly Override[];
	confirmations: readonly Confirmation[];
	max?: number;
}): { rows: DeadlineRow[]; more: number } {
	const tasks = events.filter((event) => event.kind === 'task');
	const done = doneByOccurrence(confirmations);
	const found = instances(
		tasks,
		overrides,
		today.subtract({ days: deadlineWindow.back }),
		today.add({ days: deadlineWindow.ahead })
	);
	const first = new Map<string, DeadlineRow>();
	for (const instance of found) {
		if (done.has(instanceKey(instance)) || first.has(instance.eventId)) continue;
		const date = instance.start.toPlainDate();
		const order = Temporal.PlainDate.compare(date, today);
		first.set(instance.eventId, {
			key: instanceKey(instance),
			instance,
			date,
			state: order < 0 ? 'overdue' : order === 0 ? 'today' : 'upcoming'
		});
	}
	const rows = [...first.values()].sort(
		(a, b) =>
			Temporal.PlainDate.compare(a.date, b.date) ||
			(a.instance.event.title < b.instance.event.title ? -1 : 1)
	);
	return { rows: rows.slice(0, max), more: Math.max(0, rows.length - max) };
}
