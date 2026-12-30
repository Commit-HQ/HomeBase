// The month as the screen draws it (docs/calendar.md): closed weeks with a day's number, its holiday and up to
// three dots, and the open week (today's) with the day's items in place, routines as a coloured edge and one-offs
// in their member's tint, bars across days, and "+n" for what doesn't fit, never cut without a trace.

import {
	barSpans,
	dayItems,
	dayMarks,
	filterByMembers,
	hhmm,
	instanceKey,
	instances,
	monthMatrix,
	weekBars,
	type CalendarEvent,
	type Confirmation,
	type Instance,
	type Mark,
	type Override
} from '#lib/calendar';
import { t } from '#lib/i18n';
import type { MemberColor } from '../members.ts';
import { colorsOf, doneByOccurrence, markOf } from './status.ts';
import { longDate, shortDate } from './words.ts';

export interface CellItem {
	key: string;
	title: string;
	/** `HH:MM`, or null all day and for a task. */
	time: string | null;
	mark: Mark;
	/** A repeating event: E2 draws it with a coloured edge only; a one-off in full tint. */
	routine: boolean;
	task: boolean;
	/** A task due today: its edge is today's red. */
	dueToday: boolean;
	done: boolean;
}

export interface MonthCell {
	date: Temporal.PlainDate;
	key: string;
	inMonth: boolean;
	isToday: boolean;
	/** Short names, as the cell has room for (E2: "Sv. Stjepan"). */
	holidays: string[];
	marks: Mark[];
	moreMarks: boolean;
	/** The open week's items that fit, and how many didn't. */
	items: CellItem[];
	hidden: number;
	/** For screen readers: the date, holidays and everything on it. */
	label: string;
}

export interface BarItem {
	key: string;
	col: number;
	span: number;
	lane: number;
	label: string;
	mark: Mark;
}

export interface MonthRow {
	start: Temporal.PlainDate;
	open: boolean;
	cells: MonthCell[];
	bars: BarItem[];
	/** Bars that didn't fit, per day. */
	hiddenBars: number[];
	/** An open week's height, px. */
	height: number;
	/** Lanes of bars drawn. */
	lanes: number;
}

/** E2's measures, in px: the open week's height and what each line in it takes. */
export const openMeasures = {
	row: 222,
	head: 30,
	lane: 17,
	holiday: 12,
	timed: 33,
	task: 21,
	more: 14
};

/** The wide month's: a week is shorter but its columns wide, so an item is one line, time first, in 12 px. */
export const wideMeasures: typeof openMeasures = {
	row: 150,
	head: 30,
	lane: 20,
	holiday: 15,
	timed: 24,
	task: 24,
	more: 16
};

/** The lowest a wide week gets, px: its number and two items, or one and "+n". */
const wideRowLeast = 90;

/** A wide week's height, so that the whole month is on the screen: its share of the room, within reason. */
export const wideRow = (room: number, weeks: number) =>
	Math.max(wideRowLeast, Math.min(wideMeasures.row, Math.floor(room / weeks)));

/** How many of a cell's items fit the open week, given the bars and a holiday above them. */
export function openFit(
	items: readonly CellItem[],
	lanes: number,
	holiday: boolean,
	m = openMeasures
) {
	const room = m.row - m.head - lanes * m.lane - (holiday ? m.holiday : 0) - 4;
	const height = (item: CellItem) => (item.task ? m.task : m.timed);
	let used = 0;
	let fit = 0;
	for (const item of items) {
		if (used + height(item) > room) break;
		used += height(item);
		fit++;
	}
	if (fit === items.length) return fit;
	// Room for the "+n" line.
	while (fit > 0 && used + m.more > room) used -= height(items[--fit]!);
	return fit;
}

/**
 * The label of a bar's segment: its title, and where it ends once it came from an earlier week, if the segment is
 * long enough to read both; the day and the card say it otherwise.
 */
function barLabel(
	instance: Instance,
	{ fromBefore, span }: { fromBefore: boolean; span: number },
	today: Temporal.PlainDate,
	wide: boolean
) {
	if (!fromBefore || span < (wide ? 2 : 4)) return instance.event.title;
	const last = instance.end.subtract({ nanoseconds: 1 }).toPlainDate();
	return `${instance.event.title} ${t.repeat.until(shortDate(last, today))}`;
}

export function monthView({
	month,
	today,
	events,
	overrides,
	members,
	confirmations,
	selected = new Set(),
	openAll = false,
	room = Infinity
}: {
	month: Temporal.PlainYearMonth;
	today: Temporal.PlainDate;
	events: readonly CalendarEvent[];
	overrides: readonly Override[];
	members: ReadonlyArray<{ id: string; color: MemberColor }>;
	confirmations: readonly Confirmation[];
	/** Wide: only these members' occurrences (`filterByMembers`); none is everyone. */
	selected?: ReadonlySet<string>;
	/** Wide: every week open, at `wideMeasures`. */
	openAll?: boolean;
	/** Wide: the height there is for all the weeks, px. */
	room?: number;
}): MonthRow[] {
	const matrix = monthMatrix(month.year, month.month, today);
	const measures = openAll
		? { ...wideMeasures, row: wideRow(room, matrix.weeks.length) }
		: openMeasures;
	const first = matrix.weeks[0]!.start;
	const last = matrix.weeks.at(-1)!.start.add({ days: 6 });
	const all = filterByMembers(instances(events, overrides, first, last), selected);
	const colors = colorsOf(members);
	const done = doneByOccurrence(confirmations);
	const spans = barSpans(all);
	const byKey = new Map(all.map((instance) => [instanceKey(instance), instance]));

	return matrix.weeks.map((week, row) => {
		const open = openAll || row === matrix.openRow;
		const { segments, hidden } = weekBars(spans, week.start, open ? 2 : 1);
		const bars = segments.map((segment) => {
			const instance = byKey.get(segment.id)!;
			return {
				key: segment.id,
				col: segment.col,
				span: segment.span,
				lane: segment.lane,
				label: barLabel(instance, segment, today, openAll),
				mark: markOf(instance, colors)
			};
		});
		const lanes = bars.reduce((most, bar) => Math.max(most, bar.lane + 1), 0);
		const cells = week.days.map((day) => {
			const items: CellItem[] = dayItems(all, day.date).map((instance) => ({
				key: instanceKey(instance),
				title: instance.event.title,
				time: instance.allDay ? null : hhmm(instance.start),
				mark: markOf(instance, colors),
				routine: instance.routine,
				task: instance.kind === 'task',
				dueToday: instance.kind === 'task' && day.date.equals(today),
				done: done.has(instanceKey(instance))
			}));
			const { marks, more } = dayMarks(all, day.date, members);
			const holidays = day.holidays.map((id) => t.calendar.holidays[id].short);
			const fit = open ? openFit(items, lanes, holidays.length > 0, measures) : 0;
			const said = [
				...day.holidays.map((id) => t.calendar.holidays[id].name),
				...items.map((item) => (item.time ? `${item.title} ${item.time}` : item.title))
			];
			return {
				date: day.date,
				key: day.date.toString(),
				inMonth: day.inMonth,
				isToday: day.isToday,
				holidays,
				marks,
				moreMarks: more,
				items: items.slice(0, fit),
				hidden: open ? items.length - fit : 0,
				label: t.views.dayLabel(longDate(day.date, today), said)
			};
		});
		return {
			start: week.start,
			open,
			cells,
			bars,
			hiddenBars: hidden,
			height: measures.row,
			lanes
		};
	});
}
