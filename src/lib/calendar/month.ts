// The month (the phone's home and the wide layout's mini month, docs/calendar.md): weeks from Monday, the days of the
// months either side in grey, and which week is open. Dates only, so the clock changes never matter.

import type { MemberColor } from '../members.ts';
import { holidaysOn, type HolidayId } from './holidays.ts';
import type { Instance } from './instances.ts';
import { isBar } from './bars.ts';

export interface MonthDay {
	date: Temporal.PlainDate;
	/** False for the neighbouring months' days that fill the first and last week. */
	inMonth: boolean;
	isToday: boolean;
	holidays: HolidayId[];
}

export interface MonthMatrix {
	weeks: Array<{ start: Temporal.PlainDate; days: MonthDay[] }>;
	/** The week the month opens: the one with today in it, even on a neighbouring month's day; none without today. */
	openRow: number | null;
}

/**
 * A month's grid: 4, 5 or 6 weeks, never padded to 6, as a padded week would be all another month's days
 * (February 2027 starts on a Monday and is exactly 4 weeks).
 */
export function monthMatrix(year: number, month: number, today: Temporal.PlainDate): MonthMatrix {
	const first = Temporal.PlainDate.from({ year, month, day: 1 }, { overflow: 'reject' });
	const last = first.add({ days: first.daysInMonth - 1 });
	const gridStart = first.subtract({ days: first.dayOfWeek - 1 });
	const gridEnd = last.add({ days: 7 - last.dayOfWeek });
	const weeks: MonthMatrix['weeks'] = [];
	let openRow: number | null = null;
	for (
		let start = gridStart;
		Temporal.PlainDate.compare(start, gridEnd) <= 0;
		start = start.add({ days: 7 })
	) {
		const days = Array.from({ length: 7 }, (_, i) => {
			const date = start.add({ days: i });
			const isToday = date.equals(today);
			if (isToday) openRow = weeks.length;
			return { date, inMonth: date.month === month, isToday, holidays: holidaysOn(date) };
		});
		weeks.push({ start, days });
	}
	return { weeks, openRow };
}

/** The row of a matrix that holds a date, or −1 (the wide layout's band of the chosen week). */
export function weekRow(matrix: MonthMatrix, date: Temporal.PlainDate) {
	return matrix.weeks.findIndex(({ days }) => days.some((day) => day.date.equals(date)));
}

/** Where an occurrence sits in a month cell: the day it starts. Bars are drawn across the days instead. */
const startsOn = (instance: Instance, date: Temporal.PlainDate) =>
	instance.start.toPlainDate().equals(date);

/** A day's items for an open week: tasks first (deadline chip), then all day, then by start. */
export function dayItems(instances: readonly Instance[], date: Temporal.PlainDate): Instance[] {
	const rank = (instance: Instance) => (instance.kind === 'task' ? 0 : instance.allDay ? 1 : 2);
	return instances
		.filter((instance) => !isBar(instance) && startsOn(instance, date))
		.sort(
			(a, b) =>
				rank(a) - rank(b) ||
				Temporal.PlainDateTime.compare(a.start, b.start) ||
				(a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0)
		);
}

/** A dot's colour: a member's, or `neutral` for an event without members (v1 has no "together" colour). */
export type Mark = MemberColor | 'neutral';

/**
 * A closed week's dots for a day: the different colours of its occurrences in order (tasks and all day
 * first), at most `max`, and whether there were more. Each occurrence's colour is its first member's. A
 * holiday's name doesn't replace them: the cell shows both.
 */
export function dayMarks(
	instances: readonly Instance[],
	date: Temporal.PlainDate,
	members: ReadonlyArray<{ id: string; color: MemberColor }>,
	max = 3
): { marks: Mark[]; more: boolean } {
	const colors = new Map(members.map((member) => [member.id, member.color]));
	const marks: Mark[] = [];
	for (const instance of dayItems(instances, date)) {
		const first = instance.event.members.find((id) => colors.has(id));
		const mark: Mark = first ? colors.get(first)! : 'neutral';
		if (!marks.includes(mark)) marks.push(mark);
	}
	return { marks: marks.slice(0, max), more: marks.length > max };
}
