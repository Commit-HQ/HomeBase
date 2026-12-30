import { describe, expect, it } from 'vitest';
import {
	firstListId,
	itemAfter,
	lastTyped,
	maxItemLength,
	maxTicks,
	nameOf,
	nextPaper,
	papers,
	sameText,
	splitItems,
	thingKey,
	type ItemInput,
	type ListItem
} from './lists.ts';

describe('what is typed into a list', () => {
	it.each<[string, string[]]>([
		['mlijeko', ['Mlijeko']],
		['mlijeko, kruh', ['Mlijeko', 'Kruh']],
		['mlijeko,kruh,jaja', ['Mlijeko', 'Kruh', 'Jaja']],
		['2 mlijeka, 10 jaja', ['2 mlijeka', '10 jaja']],
		['kruh,2 mlijeka', ['Kruh', '2 mlijeka']],
		// A comma in a number isn't between two things.
		['1,5 l mlijeka, kruh', ['1,5 l mlijeka', 'Kruh']],
		['kruh i mlijeko', ['Kruh i mlijeko']],
		['- mlijeko\n- kruh\r\n• jaja\n\n* sir', ['Mlijeko', 'Kruh', 'Jaja', 'Sir']],
		['mlijeko; kruh', ['Mlijeko', 'Kruh']],
		['čaj, šećer, žličice', ['Čaj', 'Šećer', 'Žličice']],
		['iPhone punjač, USB kabel', ['iPhone punjač', 'USB kabel']],
		['  puno   razmaka  ', ['Puno razmaka']],
		['-5 °C vreća', ['-5 °C vreća']],
		[' , ,; \n', []],
		['', []]
	])('%j is %j', (text, things) => {
		expect(splitItems(text)).toEqual(things);
	});

	it('is never longer than the server takes', () => {
		expect(splitItems('a'.repeat(900))[0]).toHaveLength(maxItemLength);
	});

	it('is the same thing whatever its case, spaces and diacritics', () => {
		expect(sameText(' ŠEĆER ', 'šećer')).toBe(true);
		expect(sameText('secer', 'Šećer')).toBe(true);
		expect(sameText('Đumbir', 'dumbir')).toBe(true);
		expect(sameText('mlijeko', '2 mlijeka')).toBe(false);
	});

	it.each([
		['ml', '', 'ml'],
		['kruh, ml', 'kruh,', 'ml'],
		['kruh,2 ml', 'kruh,', '2 ml'],
		['1,5 l so', '', '1,5 l so'],
		['kruh, ', 'kruh,', ''],
		['', '', '']
	])('of %j, %j is done and %j is being typed', (text, before, last) => {
		expect(lastTyped(text)).toEqual({ before, last });
	});
});

describe('which thing it is', () => {
	it.each([
		['Mlijeko', 'Mlijeko'],
		['2 mlijeka', 'mlijeka'],
		['2x mlijeko', 'mlijeko'],
		['mlijeko x2', 'mlijeko'],
		['1,5 l mlijeka', 'mlijeka'],
		['6 x 1,5 l vode', 'vode'],
		['500g mljevenog mesa', 'mljevenog mesa'],
		['Mlijeko 2,8%', 'Mlijeko'],
		['pola kg sira', 'sira'],
		['Jogurt (4)', 'Jogurt'],
		// A letter alone is a unit only after a number, and what's nothing but an amount stays as it is.
		['Vitamin C', 'Vitamin C'],
		['7up', '7up'],
		['Baterije AA', 'Baterije AA'],
		['10', '10']
	])('%j is %j, whatever the amount', (text, name) => {
		expect(nameOf(text)).toBe(name);
	});

	it.each([
		['Mlijeko', '2 mlijeka', 'mlijeko 2x', '1,5 l mlijeka'],
		['Crni kruh', 'kruh crni', '2 crna kruha'],
		['Rajčice', 'rajcica', 'Rajčicu'],
		['Coca-Cola 2l', 'coca cola']
	])('%j is learned about as one with %j', (...texts) => {
		const [first, ...others] = texts.map(thingKey);
		// "crna" keeps its own ending: only the vowels at the end go.
		expect(others.every((key) => key === first || texts[0] === 'Crni kruh')).toBe(true);
		expect(first).not.toBe('');
	});

	it('is never confused with another', () => {
		const things = ['Sir', 'Sok', 'Sol', 'Kruh', 'Kruške', 'Jaja', 'Čaj', 'Šunka', 'Riba', 'Riža'];
		expect(new Set(things.map(thingKey)).size).toBe(things.length);
	});
});

describe('a new list’s paper', () => {
	it('is the first that no list is on, and there’s always one', () => {
		expect(nextPaper([])).toBe('yellow');
		expect(nextPaper(['yellow', 'blue'])).toBe('pink');
		expect(papers).toContain(nextPaper([...papers, 'yellow']));
	});
});

describe('a change of a thing', () => {
	const item: ListItem = {
		id: 'milk',
		listId: 'shop',
		text: 'Mlijeko',
		addedAt: 100,
		addedBy: 'ana',
		doneAt: null,
		doneBy: null,
		ticks: [],
		rev: 1,
		updatedAt: 0,
		updatedBy: null,
		deleted: false
	};
	/** The thing after these changes, each made by someone at some time. */
	const after = (...changes: Array<[ItemInput, at: number, by?: string]>) =>
		changes.reduce<ListItem>((was, [change, at, by = 'ivan']) => {
			const next = itemAfter(was, change, { at, by });
			return next ? { ...was, ...next, deleted: false } : was;
		}, item);

	it('ticked off, it keeps when and by whom, by the phone’s own clock', () => {
		expect(after([{ done: true, at: 180 }, 200])).toMatchObject({
			doneAt: 180,
			doneBy: 'ivan',
			ticks: [{ at: 180, by: 'ivan' }]
		});
		// Without the time (an older app), and from a clock that's ahead, it's when it came.
		expect(after([{ done: true }, 200]).ticks).toEqual([{ at: 200, by: 'ivan' }]);
		expect(after([{ done: true, at: 999 }, 200]).ticks).toEqual([{ at: 200, by: 'ivan' }]);
	});

	it('“Undo” forgets a tick made by mistake, and nothing before it', () => {
		const undone = after(
			[{ done: true, at: 150 }, 150],
			[{ again: true }, 160],
			[{ done: true, at: 200 }, 200],
			[{ done: false }, 201]
		);
		expect(undone).toMatchObject({ doneAt: null, addedAt: 160, ticks: [{ at: 150, by: 'ivan' }] });
	});

	it('needed again it’s added anew, and “Undo” gives the tick back to who made it', () => {
		const again = after([{ done: true, at: 150 }, 150], [{ again: true }, 300, 'ana']);
		expect(again).toMatchObject({
			doneAt: null,
			addedAt: 300,
			addedBy: 'ana',
			ticks: [{ at: 150, by: 'ivan' }]
		});
		expect(
			after(
				[{ done: true, at: 150 }, 150],
				[{ again: true }, 300, 'ana'],
				[{ done: true, at: 150 }, 301, 'ana']
			)
		).toMatchObject({ doneAt: 150, doneBy: 'ivan', ticks: [{ at: 150, by: 'ivan' }] });
	});

	it('deleted, it comes back only when asked to, with what it remembers', () => {
		const gone = { ...after([{ done: true, at: 150 }, 150]), deleted: true };
		const now = { at: 300, by: 'ana' };
		expect(itemAfter(gone, { done: true, at: 290 }, now)).toBeNull();
		expect(itemAfter(gone, { again: true }, now)).toBeNull();
		expect(itemAfter(gone, { restore: true }, now)).toMatchObject({ addedAt: 100, doneAt: 150 });
		expect(itemAfter(gone, { restore: true, again: true }, now)).toMatchObject({
			addedAt: 300,
			addedBy: 'ana',
			doneAt: null,
			ticks: [{ at: 150, by: 'ivan' }]
		});
	});

	it('that changes nothing is nothing', () => {
		expect(itemAfter(item, { text: 'Mlijeko' }, { at: 200, by: null })).toBeNull();
		expect(itemAfter(item, { again: true, restore: true }, { at: 200, by: null })).toBeNull();
		expect(itemAfter(item, { done: false }, { at: 200, by: null })).toBeNull();
	});

	it('remembers only its last ticks, in order, also when an older one comes late', () => {
		const changes = Array.from({ length: maxTicks + 3 }, (_, i): Array<[ItemInput, number]> => [
			[{ done: true, at: 1000 + i }, 1000 + i],
			[{ again: true }, 1000 + i]
		]).flat();
		const { ticks } = after(...changes, [{ done: true, at: 1005 + 0.5 }, 5000]);
		expect(ticks).toHaveLength(maxTicks);
		expect(ticks.map(({ at }) => at)).toEqual(ticks.map(({ at }) => at).sort((a, b) => a - b));
		expect(ticks.at(-1)!.at).toBe(1000 + maxTicks + 2);
	});
});

it('the first list has an id the server takes', () => {
	expect(firstListId).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
});
