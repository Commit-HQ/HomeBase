// The view models the screens draw (docs/calendar.md): the month with its open week, Deadlines,
// the time grids, the quick entry's rows and the edit scopes, and where the calendar's addresses lead.

import { describe, expect, it } from 'vitest';
import { parse, readRepeat, type Repeat } from '#lib/calendar';
import { zoned } from '#lib/time';
import { deadlineRows } from './deadlines.ts';
import {
	changesOf,
	draftOf,
	draftOfInstance,
	draftProblem,
	editAll,
	editFollowing,
	fieldsOfDraft,
	firstRemind,
	moveDraft,
	moveOnly,
	parseAt,
	remindDays,
	rowsOf,
	scopesFor,
	setRepeat,
	type Draft
} from './entry.ts';
import { gridHeight, timeGrid, toPx } from './grid.ts';
import { monthView, openFit, wideRow, type CellItem } from './month.ts';
import { readDay, step, swipeDirection, viewHref, viewOf } from './nav.ts';
import { done, event, family } from './testing.ts';
import { longDate, repeatText, whenText } from './words.ts';
import { instances } from '#lib/calendar';

const day = (text: string) => Temporal.PlainDate.from(text);
const today = day('2026-12-17');
const rule = (shape: Record<string, unknown>) => readRepeat(shape) as Repeat;

describe('the month (E2)', () => {
	const december = Temporal.PlainYearMonth.from('2026-12');

	it('opens today’s week, with its items in order; holidays keep their dots', () => {
		const rows = monthView({
			month: december,
			today,
			members: family,
			confirmations: [],
			overrides: [],
			events: [
				event('plati', { kind: 'task', title: 'Plati vrtić', members: ['ana'] }),
				event('zubar', { title: 'Zubar', startTime: '17:00', members: ['ema'] }),
				event('klijent', { title: 'Klijent', startTime: '10:00', members: ['tata'] }),
				event('bazen', {
					title: 'Bazen',
					startDate: '2026-12-01',
					startTime: '19:00',
					members: ['ema'],
					repeat: rule({ freq: 'weekly', days: [4] })
				}),
				event('ruca', { title: 'Ručak', startDate: '2026-12-26', startTime: '12:00' })
			]
		});
		expect(rows.map((row) => row.open)).toEqual([false, false, true, false, false]);
		const thursday = rows[2]!.cells[3]!;
		expect(thursday.isToday).toBe(true);
		expect(thursday.items.map((item) => [item.title, item.time, item.routine])).toEqual([
			['Plati vrtić', null, false],
			['Klijent', '10:00', false],
			['Zubar', '17:00', false],
			['Bazen', '19:00', true]
		]);
		expect(thursday.items[0]).toMatchObject({ task: true, dueToday: true, mark: 'blue' });
		const stStephen = rows[3]!.cells[5]!;
		expect(stStephen.holidays).toEqual(['Sv. Stjepan']);
		expect(stStephen.marks).toEqual(['neutral']);
		expect(stStephen.label).toContain('Sveti Stjepan');
		expect(stStephen.label).toContain('Ručak 12:00');
		// A closed week has no items, only dots.
		expect(rows[0]!.cells[3]!.items).toEqual([]);
		expect(rows[0]!.cells[3]!.marks).toEqual(['green']);
	});

	it('draws a bar across weeks, saying where it ends once it continues (E2 "Kindergarten closed until 2. 1.")', () => {
		const rows = monthView({
			month: december,
			today,
			members: family,
			confirmations: [],
			overrides: [],
			events: [
				event('vrtic', {
					title: 'Vrtić zatvoren',
					startDate: '2026-12-24',
					endDate: '2027-01-02',
					members: ['ema']
				})
			]
		});
		expect(rows[3]!.bars).toEqual([
			{ key: 'vrtic_2026-12-24', col: 3, span: 4, lane: 0, label: 'Vrtić zatvoren', mark: 'green' }
		]);
		expect(rows[4]!.bars[0]).toMatchObject({ col: 0, span: 6, label: 'Vrtić zatvoren do 2. 1.' });
	});

	it('leaves the end date out of a bar too short for it; a wide day has more room', () => {
		const bar = (openAll: boolean, endDate: string) =>
			monthView({
				month: december,
				today,
				members: family,
				confirmations: [],
				overrides: [],
				events: [event('vrtic', { title: 'Vrtić zatvoren', startDate: '2026-12-24', endDate })],
				openAll
			})[4]!.bars[0]!.label;
		expect(bar(false, '2026-12-29')).toBe('Vrtić zatvoren');
		expect(bar(true, '2026-12-29')).toBe('Vrtić zatvoren do 29. 12.');
		expect(bar(true, '2026-12-28')).toBe('Vrtić zatvoren');
		expect(bar(false, '2026-12-31')).toBe('Vrtić zatvoren do 31. 12.');
	});

	it('makes a wide month’s weeks as low as the screen needs, but never unreadable or too high', () => {
		expect(wideRow(678, 5)).toBe(135);
		expect(wideRow(300, 6)).toBe(90);
		expect(wideRow(2000, 5)).toBe(150);
	});

	it('shows "+n" rather than cutting what doesn’t fit the open week', () => {
		const item = (task: boolean): CellItem => ({
			key: String(Math.random()),
			title: 'x',
			time: task ? null : '10:00',
			mark: 'neutral',
			routine: false,
			task,
			dueToday: false,
			done: false
		});
		expect(
			openFit(
				Array.from({ length: 5 }, () => item(false)),
				0,
				false
			)
		).toBe(5);
		const many = Array.from({ length: 9 }, () => item(false));
		const fit = openFit(many, 0, false);
		expect(fit).toBeLessThan(9);
		expect(fit * 33 + 14).toBeLessThanOrEqual(222 - 30 - 4);
		expect(openFit(many, 2, true)).toBeLessThan(fit);
	});
});

describe('DEADLINES', () => {
	it('keeps a missed task grey until Done, then shows the next; nearest first (P-K2)', () => {
		const events = [
			event('reg', { kind: 'task', title: 'Registracija auta', startDate: '2027-01-15' }),
			event('vrtic', { kind: 'task', title: 'Plati vrtić', startDate: '2026-12-17' }),
			event('najam', {
				kind: 'task',
				title: 'Najam',
				startDate: '2026-11-15',
				repeat: rule({ freq: 'monthly', day: 15 })
			}),
			event('zubar', { title: 'Zubar', startTime: '17:00' })
		];
		const before = deadlineRows({ today, events, overrides: [], confirmations: [] });
		expect(
			before.rows.map((row) => [row.instance.event.title, row.date.toString(), row.state])
		).toEqual([
			['Najam', '2026-11-15', 'overdue'],
			['Plati vrtić', '2026-12-17', 'today'],
			['Registracija auta', '2027-01-15', 'upcoming']
		]);
		const after = deadlineRows({
			today,
			events,
			overrides: [],
			confirmations: [done('najam', '2026-11-15')]
		});
		expect(after.rows[0]).toMatchObject({ state: 'overdue' });
		expect(after.rows[0]!.date.toString()).toBe('2026-12-15');
	});

	it('has nothing when there are no tasks, so the card isn’t shown', () => {
		expect(
			deadlineRows({
				today,
				events: [event('a', { startTime: '10:00' })],
				overrides: [],
				confirmations: []
			}).rows
		).toEqual([]);
	});
});

describe('the time grid', () => {
	const now = zoned('2026-12-17', '14:45');
	const days = Array.from({ length: 7 }, (_, i) => day('2026-12-14').add({ days: i }));

	it('puts overlapping occurrences side by side, with the real times and who', () => {
		const grid = timeGrid({
			days: [today],
			today,
			now,
			members: family,
			confirmations: [],
			overrides: [],
			maxCols: 3,
			events: [
				event('zubar', {
					title: 'Zubar',
					startTime: '17:00',
					endTime: '18:00',
					members: ['ema'],
					lead: 'tata',
					travelMin: 20
				}),
				event('kupovina', { title: 'Kupovina', startTime: '17:30', endTime: '18:15' })
			]
		});
		const [zubar, kupovina] = grid.columns[0]!.blocks;
		expect(zubar).toMatchObject({ left: 0, width: 0.5, top: toPx(17 * 60), height: 44 });
		expect(zubar!.meta).toBe('17:00–18:00 · Ema · vodi Tata');
		expect(kupovina).toMatchObject({ left: 0.5, width: 0.5 });
		expect(grid.columns[0]!.leaves).toEqual([
			{ key: 'zubar_2026-12-17', top: toPx(16 * 60 + 40), label: 'kreni 16:40', mark: 'green' }
		]);
	});

	it('draws the now line only today, and marks what’s outside 07–21', () => {
		const grid = timeGrid({
			days,
			today,
			now,
			members: family,
			confirmations: [],
			overrides: [],
			maxCols: 2,
			events: [
				event('rano', { startDate: '2026-12-15', startTime: '06:30', endTime: '06:50' }),
				event('kasno', { startDate: '2026-12-15', startTime: '21:30' })
			]
		});
		expect(grid.columns.map((column) => column.now?.label ?? null)).toEqual([
			null,
			null,
			null,
			'14:45',
			null,
			null,
			null
		]);
		expect(grid.columns[3]!.now!.top).toBe(toPx(14 * 60 + 45));
		expect(grid.columns[1]!.before).toEqual({ count: 1, first: '06:30' });
		expect(grid.columns[1]!.after).toEqual({ count: 1, first: '21:30' });
		expect(gridHeight).toBe(616);
	});

	it('lays the spring and autumn change days out like any other, 02:30 showing as 03:30', () => {
		const spring = day('2027-03-28');
		const grid = timeGrid({
			days: [spring],
			today,
			now,
			members: family,
			confirmations: [],
			overrides: [],
			maxCols: 3,
			events: [
				event('noc', { startDate: '2027-03-28', startTime: '02:30' }),
				event('dan', { startDate: '2027-03-28', startTime: '10:00', endTime: '11:00' }),
				event('jesen', { startDate: '2027-10-31', startTime: '10:00', endTime: '11:00' })
			]
		});
		expect(grid.columns[0]!.before).toEqual({ count: 1, first: '03:30' });
		expect(grid.columns[0]!.blocks[0]).toMatchObject({ top: toPx(600), height: 44 });
		const autumn = timeGrid({
			days: [day('2027-10-31')],
			today,
			now,
			members: family,
			confirmations: [],
			overrides: [],
			maxCols: 3,
			events: [event('jesen', { startDate: '2027-10-31', startTime: '10:00', endTime: '11:00' })]
		});
		expect(autumn.columns[0]!.blocks[0]).toMatchObject({ top: toPx(600), height: 44 });
	});

	it('puts tasks and one-day all-day events in the top row, and longer ones as bars', () => {
		const grid = timeGrid({
			days,
			today,
			now,
			members: family,
			confirmations: [done('plati', '2026-12-17')],
			overrides: [],
			maxCols: 2,
			events: [
				event('plati', { kind: 'task', title: 'Plati vrtić' }),
				event('izlet', { title: 'Izlet', startDate: '2026-12-19', endDate: '2026-12-22' })
			]
		});
		expect(grid.columns[3]!.chips).toMatchObject([
			{ title: 'Plati vrtić', dueToday: true, done: true }
		]);
		expect(grid.bars).toMatchObject([{ col: 5, span: 2, label: 'Izlet · do 22. 12.' }]);
	});
});

describe('an entry started on a day', () => {
	const now = Temporal.PlainDateTime.from('2026-12-17T14:45');
	const spot = { date: '2027-01-14', time: '10:00' };
	const at = (text: string) => {
		const { date, time, repeat, guesses } = parseAt(text, now, [], 'hr', spot);
		return { date, time, days: repeat?.freq === 'weekly' ? repeat.days : null, guesses };
	};

	it('is on that day, at the hour held, unless the words say when', () => {
		expect(at('zubar')).toEqual({ date: '2027-01-14', time: '10:00', days: null, guesses: [] });
		expect(at('zubar 9h')).toMatchObject({ date: '2027-01-14', time: '09:00', guesses: [] });
		expect(at('sutra zubar')).toMatchObject({ date: '2026-12-18', time: null });
		expect(parseAt('zubar', now, [], 'hr', null)).toEqual(parse('zubar', now, []));
	});

	it('starts a repeat on its first day from there', () => {
		// The 14th is a Thursday.
		expect(at('svaki utorak bazen')).toMatchObject({ date: '2027-01-19', days: [2] });
		expect(at('svaki tjedan bazen')).toMatchObject({ date: '2027-01-14', days: [4] });
	});
});

describe('the quick entry', () => {
	const at = Temporal.PlainDateTime.from('2026-12-17T14:45');
	const members = [
		{ id: 'ema', name: 'Ema' },
		{ id: 'tata', name: 'Tata' }
	];

	it('shows When, What time, What, Who and Reminder, and the rest only when found', () => {
		const parsed = parse('u subotu 10h rođendan kod Luke Ema', at, members);
		const rows = rowsOf(draftOf(parsed), {
			guesses: parsed.guesses,
			locked: new Set(),
			today,
			members
		});
		expect(rows.map((row) => [row.label, row.value])).toEqual([
			['Kad', 'Subota, 19. prosinca'],
			['U koliko', '10:00'],
			['Što', 'Rođendan kod Luke'],
			['Tko', 'Ema'],
			['Podsjetnik', 'Obično']
		]);
		expect(rows.at(-1)!.notes).toEqual(['večer prije u 20:00 i sat prije, u 09:00']);
		const more = parse('svaki utorak 18h bazen Ema vodi Tata put 20 min', at, members);
		expect(
			rowsOf(draftOf(more), { guesses: more.guesses, locked: new Set(), today, members }).map(
				(row) => row.key
			)
		).toEqual(['when', 'time', 'what', 'who', 'reminder', 'repeat', 'lead', 'travel']);
	});

	it('offers an exact reminder at the time Normal would ask, and says its day and time', () => {
		const now = zoned('2026-12-17', '14:45');
		const draft = draftOf(parse('u subotu 10h rođendan', at, members));
		expect(firstRemind(draft)).toEqual({ days: 0, time: '09:00' });
		const row = (remind: Draft['remind'], patch: Partial<Draft> = {}) => {
			const found = rowsOf(
				{ ...draft, ...patch, remind },
				{ guesses: [], locked: new Set(), today, members, now }
			).find(({ key }) => key === 'reminder')!;
			return [found.value, ...found.notes];
		};
		expect(row({ days: 1, time: '13:45' })).toEqual(['Sutra · petak, 18. prosinca u 13:45']);
		expect(row({ days: 2, time: '13:45' })).toEqual([
			'Danas · četvrtak, 17. prosinca u 13:45',
			'To vrijeme je već prošlo.'
		]);
		const repeat = rule({ freq: 'weekly', days: [6] });
		expect(row({ days: 2, time: '13:45' }, { repeat })).toEqual(['2 dana prije u 13:45']);
		// The day chosen is never after the entry's, and an edit keeps it.
		expect(remindDays(draft, '2026-12-25')).toBe(0);
		expect(remindDays(draft, '2026-12-12')).toBe(7);
		const saved = event('r', {
			...fieldsOfDraft({ ...draft, remind: { days: 1, time: '13:45' } })
		});
		const [instance] = instances([saved], [], '2026-12-19', '2026-12-19');
		expect(draftOfInstance(instance!).remind).toEqual({ days: 1, time: '13:45' });
	});

	it('writes a guess under its row, and a row fixed by a tap shows none', () => {
		const parsed = parse('zubar u 5', at, members);
		const draft = draftOf(parsed);
		const rows = rowsOf(draft, { guesses: parsed.guesses, locked: new Set(), today, members });
		expect(rows.find((row) => row.key === 'time')!.notes).toEqual([
			'popodne — dodirni ako je ujutro'
		]);
		const fixed = rowsOf(draft, {
			guesses: parsed.guesses,
			locked: new Set(['time']),
			today,
			members
		});
		expect(fixed.find((row) => row.key === 'time')!.notes).toEqual([]);
	});

	it('says what the spring night does to 02:30, and a task has a deadline instead of a time', () => {
		const night = { ...draftOf(parse('let', at, members)), date: '2027-03-28', time: '02:30' };
		const rows = rowsOf(night, { guesses: [], locked: new Set(), today, members });
		expect(rows.find((row) => row.key === 'time')!.notes).toEqual([
			'Te noći sat ide naprijed: bit će 03:30.'
		]);
		const task = parse('registracija do 15. 1.', at, members);
		const taskRows = rowsOf(draftOf(task), {
			guesses: task.guesses,
			locked: new Set(),
			today,
			members
		});
		expect(taskRows.map((row) => row.label).slice(0, 2)).toEqual(['Rok', 'Što']);
		expect(fieldsOfDraft(draftOf(task))).toMatchObject({
			kind: 'task',
			startDate: '2027-01-15',
			endDate: '2027-01-15',
			startTime: null
		});
	});

	it('waits for "What" before saving, and moves a repeat with its day', () => {
		const empty = draftOf(parse('sutra 17h', at, members));
		expect(draftProblem(empty)).toBe('what');
		const weekly = draftOf(parse('svaki utorak bazen', at, members));
		expect(weekly.date).toBe('2026-12-22');
		const moved = { ...weekly, ...moveDraft(weekly, '2026-12-24') };
		expect(moved.repeat).toMatchObject({ freq: 'weekly', days: [4] });
		expect(moved.date).toBe('2026-12-24');
		expect(draftProblem(moved)).toBe(null);
		const daily = { ...weekly, ...setRepeat(weekly, rule({ freq: 'daily' })) };
		expect(daily.repeat).toMatchObject({ freq: 'daily' });
	});
});

describe('editing an occurrence', () => {
	const series = event('setnja', {
		title: 'Šetnja',
		startDate: '2026-12-01',
		startTime: '09:00',
		endTime: '09:30',
		repeat: rule({ freq: 'daily' })
	});
	const [occurrence] = instances([series], [], '2026-12-18', '2026-12-18');
	const before = draftOfInstance(occurrence!);

	it('offers "only this" for a move, and "this and following" or "all" for other changes', () => {
		expect(scopesFor(changesOf(before, { ...before, time: '10:00' }))).toEqual([
			'only',
			'following',
			'all'
		]);
		expect(scopesFor(changesOf(before, { ...before, date: '2026-12-19' }))).toEqual(['only']);
		expect(scopesFor(changesOf(before, { ...before, title: 'Trčanje' }))).toEqual([
			'following',
			'all'
		]);
		expect(
			scopesFor(changesOf(before, { ...before, title: 'Trčanje', date: '2026-12-19' }))
		).toEqual([]);
	});

	it('moves one occurrence, or changes the series from there or all of it', () => {
		const later = { ...before, time: '10:00', endTime: '10:30' };
		expect(moveOnly(series, '2026-12-18', later)).toEqual({
			movedToDate: null,
			movedToTime: '10:00'
		});
		expect(editFollowing(series, '2026-12-18', later)).toMatchObject({
			startDate: '2026-12-18',
			startTime: '10:00'
		});
		expect(editAll(series, { ...later, title: 'Trčanje' })).toMatchObject({
			startDate: '2026-12-01',
			title: 'Trčanje',
			startTime: '10:00'
		});
	});
});

describe('words and addresses', () => {
	it('writes dates and repeats as people say them', () => {
		expect(longDate(day('2026-12-17'), today)).toBe('Četvrtak, 17. prosinca');
		expect(longDate(day('2027-01-04'), today)).toBe('Ponedjeljak, 4. siječnja 2027.');
		expect(whenText(day('2026-12-18'), today)).toBe('Sutra · petak, 18. prosinca');
		expect(repeatText(rule({ freq: 'weekly', days: [3] }), '2026-12-16', today)).toBe(
			'Svaku srijedu'
		);
		expect(repeatText(rule({ freq: 'weekly', days: [1, 2, 3, 4, 5] }), '2026-12-14', today)).toBe(
			'Radnim danom'
		);
		expect(
			repeatText(rule({ freq: 'monthly', nth: -1, until: '2027-06-01' }), '2026-12-30', today)
		).toBe('Svaki mjesec zadnja srijeda · do 1. 6.');
		expect(repeatText(rule({ freq: 'monthly', day: 31 }), '2026-12-31', today)).toBe(
			'Zadnji dan u mjesecu'
		);
	});

	it('keeps the view and the date in the address, today without one', () => {
		expect(viewHref('day', today, today)).toBe('/dan');
		expect(viewHref('month', day('2027-01-01'), today)).toBe('/?d=2027-01-01');
		expect(viewHref('week', today, today)).toBe('/tjedan');
		expect(viewHref('month', today, today)).toBe('/');
		expect(viewOf('/')).toBe('month');
		expect(viewOf('/mjesec')).toBe('month');
		expect(readDay('2027-02-31', today)).toEqual(today);
		expect(readDay('2027-02-28', today).toString()).toBe('2027-02-28');
	});

	it('steps a month to its first day, or to today in today’s month', () => {
		expect(step('month', today, 1, today).toString()).toBe('2027-01-01');
		expect(step('month', day('2027-01-01'), -1, today)).toEqual(today);
		expect(step('week', today, -1, today).toString()).toBe('2026-12-10');
		expect(step('day', today, 1, today).toString()).toBe('2026-12-18');
		expect(swipeDirection(-80, 10)).toBe(1);
		expect(swipeDirection(80, 10)).toBe(-1);
		expect(swipeDirection(80, 70)).toBe(null);
		expect(swipeDirection(30, 0)).toBe(null);
	});
});
