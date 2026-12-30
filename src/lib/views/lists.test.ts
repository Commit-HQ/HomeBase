import { describe, expect, it } from 'vitest';
import { firstListId, movedAfter, type List, type ListItem, type Tick } from '#lib/lists.ts';
import { additions, idsInOrder, listViews, suggestions } from './lists.ts';

const day = 24 * 60 * 60_000;
const now = 1000 * day;

const list = (id: string, sort: number, more: Partial<List> = {}): List => ({
	id,
	name: id,
	sort,
	color: 'pink',
	sorting: 'added',
	order: [],
	rev: 1,
	updatedAt: 0,
	updatedBy: null,
	deleted: false,
	...more
});

const item = (text: string, addedAt: number, more: Partial<ListItem> = {}): ListItem => ({
	id: text,
	listId: 'shop',
	text,
	addedAt,
	addedBy: 'ana',
	doneAt: null,
	doneBy: null,
	ticks: [],
	rev: addedAt,
	updatedAt: 0,
	updatedBy: null,
	deleted: false,
	...more
});

const texts = (items: ListItem[]) => items.map(({ text }) => text);

describe('the lists on screen', () => {
	it('start with one ready to type in, not stored yet', () => {
		expect(listViews([], [], 'Kupovina', now)).toMatchObject([
			{
				id: firstListId,
				name: 'Kupovina',
				color: 'yellow',
				sorting: 'added',
				made: false,
				open: [],
				done: [],
				gone: []
			}
		]);
	});

	it('are none once the family has deleted them all', () => {
		expect(listViews([list('shop', 0, { deleted: true })], [], 'Kupovina', now)).toEqual([]);
	});

	it('go in the order they were made, each with its own things', () => {
		const views = listViews(
			[list('b', 1), list('gone', 2, { deleted: true }), list('shop', 0)],
			[item('kruh', 1), item('aspirin', 2, { listId: 'b' }), item('x', 3, { listId: 'gone' })],
			'',
			now
		);
		expect(views.map(({ id, open }) => [id, texts(open)])).toEqual([
			['shop', ['kruh']],
			['b', ['aspirin']]
		]);
	});

	it('show what is needed newest first, and what is done last ticked first', () => {
		const [view] = listViews(
			[list('shop', 0)],
			[
				item('kruh', 1),
				item('jaja', 3),
				item('sir', 2),
				item('sol', 5, { doneAt: 10 }),
				item('ulje', 4, { doneAt: 20 }),
				item('mlijekk', 6, { deleted: true, updatedAt: 6 + 60_000 }),
				item('riža', 7, { deleted: true, updatedAt: 8, ticks: [{ at: 7, by: null }] }),
				item('grah', 8, { deleted: true, updatedAt: 8 + day })
			],
			'',
			now
		);
		expect(texts(view!.open)).toEqual(['jaja', 'sir', 'kruh']);
		expect(texts(view!.done)).toEqual(['ulje', 'sol']);
		// Deleted right after it was typed, it was a slip; the rest is remembered, ticked off or not.
		expect(texts(view!.gone)).toEqual(['riža', 'grah']);
	});

	it('put the later written on top of things added in the same millisecond', () => {
		const [view] = listViews(
			[list('shop', 0)],
			[item('prvo', 5, { rev: 7 }), item('drugo', 5, { rev: 8 })],
			'',
			now
		);
		expect(texts(view!.open)).toEqual(['drugo', 'prvo']);
	});

	it('are drawn also from what this phone kept before lists had papers and ticks', () => {
		const { color: _color, sorting: _sorting, order: _order, ...old } = list('shop', 0);
		const { ticks: _ticks, ...thing } = item('kruh', 1);
		const views = listViews([old as List], [thing as ListItem], '', now);
		expect(views).toMatchObject([{ color: 'yellow', sorting: 'added', gone: [] }]);
		expect(suggestions('kr', views[0]!, now)).toHaveLength(1);
	});
});

describe('the family’s own order', () => {
	const things = [
		item('kruh', 1),
		item('jaja', 3),
		item('sir', 2, { doneAt: 10 }),
		item('sol', 4, { deleted: true, ticks: [{ at: 5, by: null }] })
	];
	const viewOf = (more: Partial<List>, items = things) =>
		listViews([list('shop', 0, more)], items, '', now)[0]!;

	it('starts as the one the list was in, and moves only what was moved', () => {
		const order = movedAfter(idsInOrder(viewOf({})), 'jaja', 'kruh');
		expect(order).toEqual(['sol', 'sir', 'kruh', 'jaja']);
		expect(texts(viewOf({ sorting: 'custom', order }).open)).toEqual(['kruh', 'jaja']);
		expect(movedAfter(order, 'jaja', null)[0]).toBe('jaja');
	});

	it('has what’s new on top, and what comes back where it was', () => {
		const order = ['sol', 'kruh', 'sir', 'jaja'];
		const back = things.map((thing) => ({ ...thing, doneAt: null, deleted: false, addedAt: 99 }));
		const view = viewOf({ sorting: 'custom', order }, [...back, item('riža', 5), item('ulje', 6)]);
		expect(texts(view.open)).toEqual(['ulje', 'riža', 'sol', 'kruh', 'sir', 'jaja']);
	});
});

describe('the order of what’s needed', () => {
	it('by the alphabet is Croatian, and looks past how much', () => {
		const things = [
			'Šunka',
			'Žvakaće',
			'Čaj',
			'2 mlijeka',
			'Sir',
			'Ćevapi',
			'Cola',
			'Đumbir',
			'Dinja'
		];
		const [view] = listViews(
			[list('shop', 0, { sorting: 'abc' })],
			things.map((text, i) => item(text, i)),
			'',
			now
		);
		expect(texts(view!.open)).toEqual([
			'Cola',
			'Čaj',
			'Ćevapi',
			'Dinja',
			'Đumbir',
			'2 mlijeka',
			'Sir',
			'Šunka',
			'Žvakaće'
		]);
	});

	it('learned from ticks is the way through the shop, with what’s new to it on top', () => {
		const start = now - 2 * day;
		const taken = (minutes: number): Tick[] => [{ at: start + minutes * 60_000, by: 'ivan' }];
		const things = [
			item('kruh', 1, { ticks: taken(1) }),
			item('sir', 2, { ticks: taken(8) }),
			item('mlijeko', 3, { ticks: taken(5) }),
			item('svijeća', 4),
			item('konac', 5),
			// The one from before is deleted; the one needed now is another record of the same thing.
			item('Banane', 6, { ticks: taken(3), deleted: true }),
			item('3 banane', 7)
		];
		const order = (sorting: List['sorting']) =>
			texts(listViews([list('shop', 0, { sorting })], things, '', now)[0]!.open);
		expect(order('route')).toEqual(['konac', 'svijeća', 'kruh', '3 banane', 'mlijeko', 'sir']);
		expect(order('added')).toEqual(['3 banane', 'konac', 'svijeća', 'mlijeko', 'sir', 'kruh']);
	});
});

describe('typing into a list', () => {
	const milk = item('Mlijeko', 1);
	const bread = item('Kruh', 2, { doneAt: 9 });
	const sugar = item('Šećer', 3, { deleted: true, ticks: [{ at: 8, by: 'ana' }] });
	const view = { open: [milk], done: [bread], gone: [sugar] };

	it('adds what is new, so that the first typed ends on top', () => {
		expect(additions('jaja, sir', view)).toEqual({
			add: [{ text: 'Sir' }, { text: 'Jaja' }],
			already: []
		});
	});

	it('brings back what was ticked off instead of making a second one', () => {
		expect(additions('kruh', view)).toEqual({ add: [{ again: bread }], already: [] });
	});

	it('says what is on it already, and adds the rest', () => {
		expect(additions('mlijeko, sol', view)).toEqual({
			add: [{ text: 'Sol' }],
			already: ['Mlijeko']
		});
	});

	it('takes the same thing typed twice as one', () => {
		expect(additions('sol, Sol,  SOL', view).add).toEqual([{ text: 'Sol' }]);
	});

	it('brings back what was deleted too, and mends its spelling, but never spoils it', () => {
		expect(additions('šećer', view).add).toEqual([{ again: sugar }]);
		expect(additions('secer', view).add).toEqual([{ again: sugar }]);
		const plain = { ...sugar, text: 'Secer' };
		expect(additions('Šećer', { ...view, gone: [plain] }).add).toEqual([
			{ again: plain, text: 'Šećer' }
		]);
	});

	it('takes what was picked in place of the last thing typed', () => {
		expect(additions('jaja, še', view, sugar)).toEqual({
			add: [{ again: sugar }, { text: 'Jaja' }],
			already: []
		});
		expect(additions('ml', view, milk)).toEqual({ add: [], already: ['Mlijeko'] });
		expect(additions('kruh, kr', view, bread).add).toEqual([{ again: bread }]);
	});
});

describe('what’s offered while typing', () => {
	const bought = (...daysAgo: number[]): Partial<ListItem> => ({
		ticks: daysAgo.map((days) => ({ at: now - days * day, by: 'ana' })).reverse()
	});
	const view = {
		open: [item('Mlijeko', 1, bought(7))],
		done: [item('Crni kruh', 2, { doneAt: 1, ...bought(1, 8) })],
		gone: [
			item('Kruške', 3, { deleted: true, ...bought(200) }),
			item('Krumpir', 4, { deleted: true, ...bought(3, 10, 17) }),
			item('Šećer', 5, { deleted: true, ...bought(40) })
		]
	};
	const offered = (typed: string) =>
		suggestions(typed, view, now).map(({ item, needed }) =>
			needed ? `${item.text} ✓` : item.text
		);

	it('starts with the first letter of any word: those it starts with first, then the most bought', () => {
		expect(offered('k')).toEqual(['Krumpir', 'Kruške', 'Crni kruh']);
		expect(offered('kru')).toEqual(['Krumpir', 'Kruške', 'Crni kruh']);
		expect(offered('crni k')).toEqual(['Crni kruh']);
		expect(offered('ruh')).toEqual([]);
	});

	it('is nothing for nothing, and for what was never here', () => {
		expect(offered('')).toEqual([]);
		expect(offered('kruh, ')).toEqual([]);
		expect(offered('x')).toEqual([]);
	});

	it('is for the last thing typed, doesn’t ask for diacritics, and marks what’s needed already', () => {
		expect(offered('jaja, sec')).toEqual(['Šećer']);
		expect(offered('ml')).toEqual(['Mlijeko ✓']);
	});

	it('of a family that deletes and never ticks, starts with what was on the list last', () => {
		const deleted = (text: string, daysAgo: number) =>
			item(text, now - daysAgo * day, { deleted: true });
		const gone = [deleted('Banane', 60), deleted('Brašno', 2), deleted('Bademi', 20)];
		const found = suggestions('b', { open: [], done: [], gone }, now);
		expect(found.map(({ item }) => item.text)).toEqual(['Brašno', 'Bademi', 'Banane']);
	});

	it('is each thing once, and only a few', () => {
		const twice = {
			open: [],
			done: [],
			gone: [
				item('Sir', 1, { id: 'one', deleted: true, ...bought(1) }),
				item('sir', 2, { id: 'two', deleted: true, ...bought(2) }),
				...Array.from({ length: 9 }, (_, i) =>
					item(`Sok ${i}`, 3 + i, { deleted: true, ...bought(300) })
				)
			]
		};
		const all = suggestions('s', twice, now);
		expect(all).toHaveLength(5);
		expect(all.filter(({ item }) => item.text.toLowerCase() === 'sir')).toHaveLength(1);
	});
});
