// What holding does in the calendar: an occurrence offers what its card does, without opening it first, and a day
// starts a new entry on it (src/lib/ui/hold.ts). Browser-only.

import { goto } from '$app/navigation';
import { instanceKey, type Instance } from '#lib/calendar';
import { t } from '#lib/i18n';
import { moveTomorrow, undoDone } from '#lib/store/actions.ts';
import { calendar } from '#lib/store/app.ts';
import { openActions } from '#lib/ui/actions.svelte.ts';
import { hold } from '#lib/ui/hold.ts';
import { doneByOccurrence } from '#lib/views/status.ts';
import { answerDone } from './answer.ts';
import { longDate } from '#lib/views/words.ts';
import { addOn, clock, openDetail, say } from './ui.svelte.ts';

async function tomorrow(instance: Instance) {
	const result = await moveTomorrow(instance, calendar.overrides);
	say(result === 'offline' ? t.detail.needsNetwork : t.entry.saved);
}

/** `read` is asked when it's held: the same element may show another occurrence by then. */
export const holdOccurrence = (read: () => Instance) =>
	hold(() => ({
		onhold: (at) => {
			const instance = read();
			const done = doneByOccurrence(calendar.confirmations).has(instanceKey(instance));
			openActions(
				instance.event.title,
				[
					done
						? { label: t.detail.notDone, icon: 'back', run: () => void undoDone(instance) }
						: { label: t.detail.done, icon: 'check', run: () => void answerDone(instance) },
					{ label: t.detail.tomorrow, icon: 'forward', run: () => void tomorrow(instance) },
					{ label: t.detail.edit, icon: 'edit', run: () => openDetail(instance, 'edit') },
					{ label: t.detail.delete, icon: 'trash', run: () => openDetail(instance, 'delete') }
				],
				at
			);
		}
	}));

/** A day of the month, where a tap already starts an entry: that, the day itself, and its week. */
export const holdMonthDay = (read: () => { date: Temporal.PlainDate; day: string; week: string }) =>
	hold(() => ({
		onhold: (at) => {
			const { date, day, week } = read();
			openActions(
				longDate(date, clock.today),
				[
					{
						label: t.entry.newOnDay,
						icon: 'plus',
						run: () => addOn({ date: date.toString(), time: null })
					},
					{ label: t.entry.openDay, icon: 'forward', run: () => void goto(day) },
					{ label: t.entry.openWeek, icon: 'calendar', run: () => void goto(week) }
				],
				at
			);
		}
	}));

/** A day; with `hourAt`, also the hour at a height in it (px from its top). */
export const holdDay = (read: () => { date: Temporal.PlainDate; hourAt?: (y: number) => number }) =>
	hold(() => ({
		onhold: ({ y }) => {
			const { date, hourAt } = read();
			const hour = hourAt?.(y);
			addOn({
				date: date.toString(),
				time: hour === undefined ? null : `${String(hour).padStart(2, '0')}:00`
			});
		}
	}));
