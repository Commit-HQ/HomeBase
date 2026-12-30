// The time grid of the week and the day, and the wide layout's week (docs/calendar.md). Minutes
// on the wall clock from midnight; the grid shows 07:00–21:00, and components turn minutes into pixels
// (44 px an hour in the prototypes) through `style:top`/`style:height`, never `style=` (CSP).
//
// The clocks change between 02:00 and 03:00 in Zagreb, outside 07–21, so those days lay out like any other;
// only what's before 07:00 differs (02:30 on the spring night shows as 03:30, "↑ 03:30").

import { zoned } from '#lib/time';
import { hhmm, minutesOf } from './dates.ts';
import { isBar } from './bars.ts';
import { instanceKey, type Instance } from './instances.ts';

export interface GridOptions {
	/** First minute shown (07:00). */
	from: number;
	/** Minute the grid ends (21:00). */
	to: number;
	/** How tall a short occurrence is drawn, so it never covers its neighbour. */
	minLength: number;
	/** Columns side by side before the rest go into "+n" (phone week 2, day and wide 3). */
	maxCols: number;
}

export const gridDefaults: GridOptions = { from: 420, to: 1260, minLength: 20, maxCols: 3 };

export interface Block {
	id: string;
	eventId: string;
	occurrence: string;
	/** Minutes from midnight, within [from, to). */
	top: number;
	length: number;
	col: number;
	cols: number;
	/** It started before what's shown (before 07:00 or the day before): the label needs the real time. */
	cutStart: boolean;
	/** It goes on after what's shown. */
	cutEnd: boolean;
	instance: Instance;
}

/** Occurrences outside the shown hours: how many, and the first one's time ("↑ 06:30", "↓ 21:30"). */
export interface Outside {
	count: number;
	first: string;
}

export interface DayColumn {
	blocks: Block[];
	before: Outside | null;
	after: Outside | null;
	/** Per group of overlapping occurrences that had more columns than fit: "+n" at the group's top. */
	more: Array<{ top: number; count: number }>;
}

const dayMinutes = 24 * 60;

/** An occurrence's part of a day, in wall-clock minutes 0–1440, or null when it doesn't touch the day. */
function clip(instance: Instance, date: Temporal.PlainDate) {
	const dayStart = date.toPlainDateTime();
	const dayEnd = date.add({ days: 1 }).toPlainDateTime();
	if (
		Temporal.PlainDateTime.compare(instance.start, dayEnd) >= 0 ||
		Temporal.PlainDateTime.compare(instance.end, dayStart) <= 0
	)
		return null;
	const start =
		Temporal.PlainDateTime.compare(instance.start, dayStart) <= 0 ? 0 : minutesOf(instance.start);
	const end =
		Temporal.PlainDateTime.compare(instance.end, dayEnd) >= 0
			? dayMinutes
			: minutesOf(instance.end);
	return { start, end };
}

function outside(list: Array<{ start: number }>): Outside | null {
	if (!list.length) return null;
	const first = Math.min(...list.map(({ start }) => start));
	return {
		count: list.length,
		first: `${String(Math.floor(first / 60)).padStart(2, '0')}:${String(first % 60).padStart(2, '0')}`
	};
}

/**
 * One day's column: occurrences with a time, cut to the day and to the shown hours, packed into columns.
 * A group is the occurrences that overlap in a chain; each goes into its group's first column free by its
 * start, and the group's `cols` is how many it needed (Dentist 17:00 and Shopping 17:30 side by side).
 * Overlap is judged with at least `minLength` minutes, so a 5-minute occurrence isn't drawn over the next.
 */
export function dayColumn(
	instances: readonly Instance[],
	date: Temporal.PlainDate,
	options: Partial<GridOptions> = {}
): DayColumn {
	const { from, to, minLength, maxCols } = { ...gridDefaults, ...options };
	const before: Array<{ start: number }> = [];
	const after: Array<{ start: number }> = [];
	const shown: Array<{
		instance: Instance;
		start: number;
		end: number;
		top: number;
		bottom: number;
	}> = [];
	for (const instance of instances) {
		if (instance.allDay || isBar(instance)) continue;
		const part = clip(instance, date);
		if (!part) continue;
		if (part.end <= from) before.push(part);
		else if (part.start >= to) after.push(part);
		else
			shown.push({
				instance,
				...part,
				top: Math.max(part.start, from),
				bottom: Math.min(part.end, to)
			});
	}
	shown.sort(
		(a, b) =>
			a.top - b.top ||
			b.bottom - a.bottom ||
			(instanceKey(a.instance) < instanceKey(b.instance) ? -1 : 1)
	);
	const blocks: Block[] = [];
	const more: DayColumn['more'] = [];
	const visualEnd = (item: (typeof shown)[number]) => Math.max(item.bottom, item.top + minLength);
	for (let i = 0; i < shown.length;) {
		// One group: everything that starts before the latest end so far.
		const group = [shown[i]!];
		let groupEnd = visualEnd(shown[i]!);
		for (i++; i < shown.length && shown[i]!.top < groupEnd; i++) {
			group.push(shown[i]!);
			groupEnd = Math.max(groupEnd, visualEnd(shown[i]!));
		}
		const columnEnds: number[] = [];
		const placed = group.map((item) => {
			let col = columnEnds.findIndex((end) => end <= item.top);
			if (col === -1) col = columnEnds.push(0) - 1;
			columnEnds[col] = visualEnd(item);
			return { item, col };
		});
		const cols = Math.min(columnEnds.length, maxCols);
		let hiddenCount = 0;
		for (const { item, col } of placed) {
			if (col >= maxCols) {
				hiddenCount++;
				continue;
			}
			blocks.push({
				id: instanceKey(item.instance),
				eventId: item.instance.eventId,
				occurrence: item.instance.occurrence,
				top: item.top,
				length: item.bottom - item.top,
				col,
				cols,
				cutStart: item.start < from,
				cutEnd: item.end > to,
				instance: item.instance
			});
		}
		if (hiddenCount) more.push({ top: group[0]!.top, count: hiddenCount });
	}
	return { blocks, before: outside(before), after: outside(after), more };
}

/** The "now" line: minutes on the wall clock if `now` is on `date` and within the shown hours, else null. */
export function nowLine(
	now: Temporal.ZonedDateTime,
	date: Temporal.PlainDate,
	options: Partial<GridOptions> = {}
): { minutes: number; label: string } | null {
	const { from, to } = { ...gridDefaults, ...options };
	const wall = now.toPlainDateTime();
	if (!wall.toPlainDate().equals(date)) return null;
	const minutes = minutesOf(wall);
	return minutes >= from && minutes < to ? { minutes, label: hhmm(wall) } : null;
}

export interface LeaveMark {
	/** Minutes from midnight. */
	top: number;
	/** `HH:MM` of leaving, as "leave 16:40". */
	time: string;
	instance: Instance;
}

/**
 * When to leave for occurrences with a way to go (the day's dashed line in the member's colour): the start less the
 * travel time, in real time. A departure before the shown hours goes in `early`, one the day before (00:15 with
 * 30 minutes to go) is drawn on that day.
 */
export function leaveMarks(
	instances: readonly Instance[],
	date: Temporal.PlainDate,
	options: Partial<GridOptions> = {}
): { marks: LeaveMark[]; early: LeaveMark[]; late: LeaveMark[] } {
	const { from, to } = { ...gridDefaults, ...options };
	const marks: LeaveMark[] = [];
	const early: LeaveMark[] = [];
	const late: LeaveMark[] = [];
	for (const instance of instances) {
		const travel = instance.event.travelMin;
		if (instance.allDay || !travel) continue;
		const leave = zoned(instance.start.toPlainDate(), hhmm(instance.start))
			.subtract({ minutes: travel })
			.toPlainDateTime();
		if (!leave.toPlainDate().equals(date)) continue;
		const mark = { top: minutesOf(leave), time: hhmm(leave), instance };
		(mark.top < from ? early : mark.top >= to ? late : marks).push(mark);
	}
	return { marks, early, late };
}

/**
 * The row above the hours (34 px in the week, 30 px in the day): tasks due that day, then one-day all-day events. Longer ones
 * are bars (`weekBars`) in the same row, or one chip in the day.
 */
export function topRow(instances: readonly Instance[], date: Temporal.PlainDate): Instance[] {
	return instances
		.filter(
			(instance) => instance.allDay && !isBar(instance) && instance.start.toPlainDate().equals(date)
		)
		.sort((a, b) =>
			a.kind === b.kind ? (a.eventId < b.eventId ? -1 : 1) : a.kind === 'task' ? -1 : 1
		);
}
