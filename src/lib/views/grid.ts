// The time grids (week, day, the wide week; docs/calendar.md) as the screens draw them: 07:00–21:00
// at 44 px an hour, occurrences in columns side by side, what's outside the hours as "↑ 06:30" / "↓ 21:30", the
// red "now" line only today, "kreni" marks, the row of deadlines and all-day items, and bars across the week.
// Positions are pixels for `style:top`/`style:height` (never `style=`, the CSP).

import {
	barSpans,
	dayColumn,
	filterByMembers,
	gridDefaults,
	hhmm,
	instanceKey,
	instances,
	isBar,
	leaveMarks,
	minutesOf,
	nowLine,
	topRow,
	weekBars,
	type Block,
	type CalendarEvent,
	type Confirmation,
	type Instance,
	type Mark,
	type Outside,
	type Override
} from '#lib/calendar';
import { t } from '#lib/i18n';
import type { MemberColor } from '../members.ts';
import { colorsOf, doneByOccurrence, markOf } from './status.ts';
import { peopleText, shortDate, timeText } from './words.ts';

export const hourHeight = 44;
export const gridHours = Array.from(
	{ length: (gridDefaults.to - gridDefaults.from) / 60 },
	(_, i) => gridDefaults.from / 60 + i
);
/** The grid's height: 14 hours of 44 px. */
export const gridHeight = gridHours.length * hourHeight;

/** Minutes from midnight as pixels from the grid's top. */
export const toPx = (minutes: number, from = gridDefaults.from) =>
	((minutes - from) / 60) * hourHeight;

/** The hours a grid shows, in minutes from midnight. */
export interface GridRange {
	from: number;
	to: number;
}

/**
 * The hours of one day: 07–21, reaching out by whole hours to an occurrence earlier or later, so a day's
 * view shows everything on it. The week keeps 07–21 and points out of it with "↑ 06:30" (a link to the day).
 */
export function rangeFor(all: readonly Instance[], date: Temporal.PlainDate): GridRange {
	let { from, to } = gridDefaults;
	for (const instance of all) {
		if (instance.allDay || isBar(instance) || !instance.start.toPlainDate().equals(date)) continue;
		const start = minutesOf(instance.start);
		const end = instance.end.toPlainDate().equals(date) ? minutesOf(instance.end) : 1440;
		from = Math.min(from, Math.floor(start / 60) * 60);
		to = Math.max(to, Math.min(1440, Math.ceil(Math.max(end, start + 30) / 60) * 60));
	}
	return { from, to };
}

export interface GridBlock {
	key: string;
	instance: Instance;
	top: number;
	height: number;
	/** 0–1, of the column's width. */
	left: number;
	width: number;
	title: string;
	/** "10:00–11:00 · Ema · Dad leads": the real times, even when cut at the grid's edge. */
	meta: string;
	mark: Mark;
	done: boolean;
}

export interface Chip {
	key: string;
	instance: Instance;
	title: string;
	task: boolean;
	dueToday: boolean;
	done: boolean;
	mark: Mark;
}

export interface GridColumn {
	date: Temporal.PlainDate;
	key: string;
	isToday: boolean;
	blocks: GridBlock[];
	more: Array<{ top: number; label: string }>;
	before: Outside | null;
	after: Outside | null;
	now: { top: number; label: string } | null;
	leaves: Array<{ key: string; top: number; label: string; mark: Mark }>;
	chips: Chip[];
}

export interface GridBar {
	key: string;
	instance: Instance;
	col: number;
	span: number;
	lane: number;
	label: string;
	mark: Mark;
}

export interface TimeGrid {
	range: GridRange;
	/** The hours labelled down the side. */
	hours: number[];
	/** In px. */
	height: number;
	columns: GridColumn[];
	bars: GridBar[];
	lanes: number;
	hiddenBars: number[];
}

/** Who's in it: "Ema · Dad leads". */
export function peopleMeta(
	instance: Instance,
	members: ReadonlyArray<{ id: string; name: string }>
) {
	const { event } = instance;
	const people = peopleText(event.members, members);
	const lead = event.lead ? t.detail.leads(peopleText([event.lead], members)) : '';
	return [people, lead].filter(Boolean).join(' · ');
}

/** The real times of an occurrence: its end only when it has one. */
export function instanceTimes(instance: Instance) {
	if (instance.allDay) return '';
	return timeText(hhmm(instance.start), instance.event.endTime ? hhmm(instance.end) : null);
}

export function timeGrid({
	days,
	today,
	now,
	events,
	overrides,
	members,
	confirmations,
	maxCols,
	maxLanes = 2,
	selected = new Set(),
	fit = false
}: {
	days: readonly Temporal.PlainDate[];
	today: Temporal.PlainDate;
	now: Temporal.ZonedDateTime;
	events: readonly CalendarEvent[];
	overrides: readonly Override[];
	members: ReadonlyArray<{ id: string; name: string; color: MemberColor }>;
	confirmations: readonly Confirmation[];
	maxCols: number;
	maxLanes?: number;
	/** Wide: only these members' occurrences (`filterByMembers`); none is everyone. */
	selected?: ReadonlySet<string>;
	/** One day's view: the hours reach every occurrence on it (`rangeFor`). */
	fit?: boolean;
}): TimeGrid {
	const first = days[0]!;
	const last = days.at(-1)!;
	const all = filterByMembers(instances(events, overrides, first, last), selected);
	const colors = colorsOf(members);
	const done = doneByOccurrence(confirmations);
	const range = fit && days.length === 1 ? rangeFor(all, first) : { ...gridDefaults };
	const at = (minutes: number) => toPx(minutes, range.from);
	const columns = days.map((date) => {
		const column = dayColumn(all, date, { maxCols, from: range.from, to: range.to });
		const line = nowLine(now, date, range);
		const blocks = column.blocks.map((block: Block) => {
			const instance = block.instance;
			const height = (Math.max(block.length, gridDefaults.minLength) / 60) * hourHeight;
			return {
				key: block.id,
				instance,
				top: at(block.top),
				height,
				left: block.col / block.cols,
				width: 1 / block.cols,
				title: instance.event.title,
				meta: [instanceTimes(instance), peopleMeta(instance, members)].filter(Boolean).join(' · '),
				mark: markOf(instance, colors),
				done: done.has(block.id)
			};
		});
		const leaves = leaveMarks(all, date, range).marks.map((mark) => ({
			key: instanceKey(mark.instance),
			top: at(mark.top),
			label: t.views.leave(mark.time),
			mark: markOf(mark.instance, colors)
		}));
		return {
			date,
			key: date.toString(),
			isToday: date.equals(today),
			blocks,
			more: column.more.map((group) => ({
				top: at(group.top),
				label: t.views.more(group.count)
			})),
			before: column.before,
			after: column.after,
			now: line && date.equals(today) ? { top: at(line.minutes), label: line.label } : null,
			leaves,
			chips: topRow(all, date).map((instance) => ({
				key: instanceKey(instance),
				instance,
				title: instance.event.title,
				task: instance.kind === 'task',
				dueToday: instance.kind === 'task' && date.equals(today),
				done: done.has(instanceKey(instance)),
				mark: markOf(instance, colors)
			}))
		};
	});
	const byKey = new Map(all.map((instance) => [instanceKey(instance), instance]));
	const { segments, hidden } = weekBars(barSpans(all), first, maxLanes);
	const bars = segments
		.filter((segment) => segment.col < days.length)
		.map((segment) => {
			const instance = byKey.get(segment.id)!;
			const end = instance.end.subtract({ nanoseconds: 1 }).toPlainDate();
			const label =
				days.length === 1 || segment.toAfter
					? `${instance.event.title} · ${t.repeat.until(shortDate(end, today))}`
					: instance.event.title;
			return {
				key: segment.id,
				instance,
				col: segment.col,
				span: Math.min(segment.span, days.length - segment.col),
				lane: segment.lane,
				label,
				mark: markOf(instance, colors)
			};
		});
	const hours = Array.from({ length: (range.to - range.from) / 60 }, (_, i) => range.from / 60 + i);
	return {
		range,
		hours,
		height: hours.length * hourHeight,
		columns,
		bars,
		lanes: bars.reduce((most, bar) => Math.max(most, bar.lane + 1), 0),
		hiddenBars: hidden.slice(0, days.length)
	};
}
