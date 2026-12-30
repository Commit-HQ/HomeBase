// What the lists' screen draws, from the family's records: each list on its paper with what's
// still needed, in the order the family chose for it, and what's ticked off, last ticked first. And what typing
// into a list does to it, and offers. Plain data, tested in Node.

import { language } from '#lib/i18n';
import {
	firstListId,
	fold,
	lastTyped,
	maxOrder,
	nameOf,
	nextPaper,
	sameText,
	splitItems,
	thingKey,
	type List,
	type ListItem,
	type Paper,
	type Sorting
} from '#lib/lists.ts';
import { learnRoute } from './route.ts';

export interface ListView {
	id: string;
	name: string;
	color: Paper;
	sorting: Sorting;
	/** The family's own order (`List.order`), also while the list is in another. */
	ids: string[];
	/** Whether it's stored: the first list isn't until something is put on it. */
	made: boolean;
	open: ListItem[];
	done: ListItem[];
	/** Deleted, but remembered: still offered while typing, and still known to the order of the shop. */
	gone: ListItem[];
	/** The order of `open`. */
	order: (a: ListItem, b: ListItem) => number;
}

/** Newest first; of things added at the same moment, the one written last. */
const byAdded = (a: ListItem, b: ListItem) =>
	b.addedAt - a.addedAt || b.rev - a.rev || (a.id < b.id ? -1 : 1);

const byDone = (a: ListItem, b: ListItem) => (b.doneAt ?? 0) - (a.doneAt ?? 0) || byAdded(a, b);

const alphabet = new Intl.Collator(language, { numeric: true });

/** Deleted this soon after it was added, and never ticked off, it was a slip of the finger, not to be offered. */
const slip = 10 * 60_000;
const remembered = ({ ticks, addedAt, updatedAt }: ListItem) =>
	Boolean(ticks?.length) || updatedAt - addedAt > slip;

function orderOf(
	{ sorting, ids }: Pick<ListView, 'sorting' | 'ids'>,
	things: readonly ListItem[],
	now: number
): ListView['order'] {
	if (sorting === 'custom') {
		const place = new Map(ids.map((id, i) => [id, i]));
		// What nobody has put anywhere yet is new: on top, newest first, where it isn't missed.
		return (a, b) => (place.get(a.id) ?? -1) - (place.get(b.id) ?? -1) || byAdded(a, b);
	}
	if (sorting === 'abc')
		// "2 mlijeka" is under M.
		return (a, b) => alphabet.compare(nameOf(a.text), nameOf(b.text)) || byAdded(a, b);
	if (sorting === 'route') {
		const { place } = learnRoute(things, now);
		// What was never ticked off yet has no place of its own: on top, newest first, where it isn't missed.
		const placeOf = ({ text }: ListItem) => place.get(thingKey(text)) ?? -Infinity;
		return (a, b) => {
			const [first, second] = [placeOf(a), placeOf(b)];
			return first === second ? byAdded(a, b) : first - second;
		};
	}
	return byAdded;
}

/**
 * The lists in their order (`List.sort`), with their things. `lists` has the deleted ones too: a family that never
 * had any sees the first one (`first`, its name), ready to type in; one that deleted all of theirs doesn't. The
 * deleted things are remembered (`gone`). `now` (ms) tells a trip that's still going on from a finished one.
 */
export function listViews(
	lists: readonly List[],
	items: readonly ListItem[],
	first: string,
	now: number
): ListView[] {
	const own = new Map<string, ListItem[]>();
	for (const item of items) {
		const kept = own.get(item.listId);
		if (kept) kept.push(item);
		else own.set(item.listId, [item]);
	}
	const shown = lists.length
		? lists
				.filter(({ deleted }) => !deleted)
				.sort((a, b) => a.sort - b.sort || (a.id < b.id ? -1 : 1))
				// This phone may still hold a list as it was before lists had papers, or an order of their own.
				.map(({ id, name, color = 'yellow', sorting = 'added', order = [] }) => ({
					id,
					name,
					color,
					sorting,
					ids: order,
					made: true
				}))
		: [
				{
					id: firstListId,
					name: first,
					color: nextPaper([]),
					sorting: 'added' as const,
					ids: [],
					made: false
				}
			];
	return shown.map((list) => {
		const things = own.get(list.id) ?? [];
		const kept = things.filter(({ deleted }) => !deleted);
		const order = orderOf(list, things, now);
		return {
			...list,
			open: kept.filter(({ doneAt }) => doneAt === null).sort(order),
			done: kept.filter(({ doneAt }) => doneAt !== null).sort(byDone),
			gone: things.filter((item) => item.deleted && remembered(item)),
			order
		};
	});
}

/** Every thing of a list as it stands now, as `List.order` keeps it: those ticked off and deleted in their places. */
export const idsInOrder = ({ open, done, gone, order }: ListView): string[] =>
	[...open, ...done, ...gone.slice(0, Math.max(0, maxOrder - open.length - done.length))]
		.sort(order)
		.map(({ id }) => id);

type Things = Pick<ListView, 'open' | 'done' | 'gone'>;

/** What a line typed into a list comes to. */
export interface Additions {
	/**
	 * Oldest first, so the first thing typed ends up on top: a new text, or something ticked off or deleted, needed
	 * again (`text`, when it's now spelled better).
	 */
	add: Array<{ text: string } | { again: ListItem; text?: string }>;
	/** What's on it already, as it's written there. */
	already: string[];
}

/** "Šećer" typed for a "secer" from before: the letters are the same, and now they're right. */
const betterSpelled = (typed: string, before: string) =>
	typed.toLowerCase() !== fold(typed) && typed.toLowerCase() !== before.toLowerCase();

/** `picked` was chosen from what was offered (`suggestions`) for the last thing typed, in place of it. */
export function additions(
	text: string,
	{ open, done, gone }: Things,
	picked?: ListItem
): Additions {
	const out: Additions = { add: [], already: [] };
	const seen: string[] = [];
	for (const thing of splitItems(picked ? lastTyped(text).before : text)) {
		if (seen.some((other) => sameText(other, thing))) continue;
		seen.push(thing);
		const same = (item: ListItem) => sameText(item.text, thing);
		const needed = open.find(same);
		const before = done.find(same) ?? gone.find(same);
		if (needed) out.already.push(needed.text);
		else if (!before) out.add.unshift({ text: thing });
		else if (betterSpelled(thing, before.text)) out.add.unshift({ again: before, text: thing });
		else out.add.unshift({ again: before });
	}
	if (picked && !seen.some((other) => sameText(other, picked.text))) {
		if (open.some(({ id }) => id === picked.id)) out.already.push(picked.text);
		else out.add.unshift({ again: picked });
	}
	return out;
}

/** Something that was on the list before, or is now (`needed`), offered while its first letters are typed. */
export interface Suggestion {
	item: ListItem;
	needed: boolean;
}

/** Enough to choose from at a glance, and they stay above the phone's keyboard. */
const maxSuggestions = 5;
/** Something bought this long ago counts half as much as something bought today. */
const halfLife = 30 * 24 * 60 * 60_000;

/**
 * What the last thing being typed may be: what this list has or had, by the first letters of any of its words,
 * those it starts with first, and then what's bought most often lately.
 */
export function suggestions(
	typed: string,
	{ open, done, gone }: Things,
	now: number
): Suggestion[] {
	const start = fold(lastTyped(typed).last);
	if (!start) return [];
	const found = new Map<string, Suggestion & { starts: boolean; use: number }>();
	const look = (items: readonly ListItem[], needed: boolean) => {
		for (const item of items) {
			const text = fold(item.text);
			if (!` ${text}`.includes(` ${start}`)) continue;
			// Some families only delete: then it's when it was last put on the list that counts.
			const times = item.ticks?.length ? item.ticks.map(({ at }) => at) : [item.addedAt];
			const use = times.reduce((sum, at) => sum + 0.5 ** ((now - at) / halfLife), 0);
			// The same words twice, as when two phones added them at once, are offered once.
			const same = found.get(text);
			if (same) same.use += use;
			else found.set(text, { item, needed, starts: text.startsWith(start), use });
		}
	};
	look(open, true);
	look(done, false);
	look(gone, false);
	return [...found.values()]
		.sort(
			(a, b) =>
				Number(b.starts) - Number(a.starts) ||
				b.use - a.use ||
				alphabet.compare(a.item.text, b.item.text)
		)
		.slice(0, maxSuggestions)
		.map(({ item, needed }) => ({ item, needed }));
}
