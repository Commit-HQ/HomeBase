// Shared lists: Shopping and any other list the family keeps. What a list and a thing on it are,
// their limits, what a change makes of a thing, and how what's typed becomes things, and when two of them are
// the same. Shared by the app and the Worker: plain TypeScript, no DOM.

/**
 * The papers a list can be on, a post-it's colours (tokens.css, `data-paper`), in the order the picker shows them
 * and new lists take them.
 */
export const papers = [
	'yellow',
	'pink',
	'blue',
	'green',
	'orange',
	'purple',
	'teal',
	'white'
] as const;
export type Paper = (typeof papers)[number];

/**
 * How what's still needed is ordered: as it was put on the list, the last on top; by the alphabet; as the
 * family ticks it off, learned from every trip (src/lib/views/route.ts); or as the family put it itself, by hand
 * (`List.order`).
 */
export const sortings = ['added', 'abc', 'route', 'custom'] as const;
export type Sorting = (typeof sortings)[number];

/** A synced list. Lists show by `sort`: in the order they were made, until someone moves one. */
export interface List {
	id: string;
	name: string;
	sort: number;
	color: Paper;
	sorting: Sorting;
	/**
	 * The ids of its things in the family's own order, for `sorting: 'custom'`. Those ticked off keep their place in
	 * it, so what's needed again comes back to where it was. What isn't in it is new.
	 */
	order: string[];
	rev: number;
	updatedAt: number;
	updatedBy: string | null;
	deleted: boolean;
}

/** One time a thing was ticked off: when (ms), and by whom. */
export interface Tick {
	at: number;
	by: string | null;
}

/** One thing on a list. Ticked off, or even deleted, it's remembered, so next time it comes back with one tap. */
export interface ListItem {
	id: string;
	listId: string;
	text: string;
	/** When it was put on the list, last time (ms), and by whom. */
	addedAt: number;
	addedBy: string | null;
	/** When it was ticked off (ms), and by whom; null while it's still needed. */
	doneAt: number | null;
	doneBy: string | null;
	/** Its last times ticked off (`maxTicks`), oldest first: what the order of the shop is learned from. */
	ticks: Tick[];
	rev: number;
	updatedAt: number;
	updatedBy: string | null;
	deleted: boolean;
}

/** `PUT /api/lists/{id}`: a new one needs a name; of one that exists, only what's sent changes. */
export interface ListInput {
	name?: string;
	color?: Paper;
	sorting?: Sorting;
	order?: string[];
	/** Its place among the lists. A new list goes last by itself. */
	sort?: number;
}

/**
 * `PUT /api/items/{id}`: a new thing needs `listId` and `text`. For one that exists, only what's sent changes, so
 * one phone's tick and another's correction of the words both stay.
 */
export interface ItemInput {
	listId?: string;
	text?: string;
	done?: boolean;
	/**
	 * When it was ticked off (ms), with `done`. A shop without a signal sends its ticks all at once, later, and
	 * without this they'd have no order to learn from.
	 */
	at?: number;
	/** Needed again: it goes back on the list as if added now, by whoever asks. */
	again?: boolean;
	/** Even if it was deleted: "Undo" after deleting it, and with `again`, typed once more. */
	restore?: boolean;
}

export const maxListNameLength = 40;
export const maxItemLength = 200;
/** Far more than a family keeps; so a mistake can't fill the storage. */
export const maxLists = 50;
export const maxItems = 1000;
/** How many ids `List.order` keeps: every thing a list can have, and what's left is for deleted ones. */
export const maxOrder = 1200;
/** Enough to learn from, and small enough to send with every change of a thing. */
export const maxTicks = 10;

/**
 * The list every family starts with. It isn't stored until something is put on it, and always has this id, so
 * two phones that start it at once start the same one.
 */
export const firstListId = '00000000-0000-4000-8000-000000000001';

/** A new list's paper, until someone picks another: the first that no list is on. */
export const nextPaper = (used: readonly Paper[]): Paper =>
	papers.find((paper) => !used.includes(paper)) ?? papers[used.length % papers.length]!;

/** What a thing is, apart from its id and what syncing keeps. */
type Thing = Omit<ListItem, 'id' | 'rev' | 'updatedAt' | 'updatedBy' | 'deleted'>;

/**
 * What a change makes of a thing (`was`, or a new one), or null when it changes nothing. The server keeps what
 * this says, and the phone shows it before the server has answered, so the two can't disagree.
 */
export function itemAfter(
	was: ListItem | undefined,
	change: ItemInput,
	{ at: now, by }: Tick
): Thing | null {
	// Deleted by someone else meanwhile: a tick made without a network has nothing left to tick.
	if (was?.deleted && !change.restore) return null;
	const wasDone = was?.doneAt != null;
	const done = change.again ? false : (change.done ?? wasDone);
	const text = change.text ?? was?.text ?? '';
	if (was && !was.deleted && was.text === text && wasDone === done) return null;

	const thing: Thing = {
		listId: was?.listId ?? change.listId ?? '',
		text,
		addedAt: was?.addedAt ?? now,
		addedBy: was ? was.addedBy : by,
		doneAt: was?.doneAt ?? null,
		doneBy: was?.doneBy ?? null,
		ticks: was?.ticks ?? []
	};
	if (was && change.again && (wasDone || was.deleted)) {
		thing.addedAt = now;
		thing.addedBy = by;
	}
	if (done && !wasDone) {
		const at = Math.min(change.at ?? now, now);
		// "Undo" after bringing it back: the tick it takes back is still here, with whoever made it.
		const before = thing.ticks.find((tick) => tick.at === at);
		thing.doneAt = at;
		thing.doneBy = before ? before.by : by;
		if (!before)
			thing.ticks = [...thing.ticks, { at, by }].sort((a, b) => a.at - b.at).slice(-maxTicks);
	} else if (!done && wasDone) {
		// Ticked by mistake: it was never taken. Needed again, it was.
		if (!change.again) thing.ticks = thing.ticks.filter(({ at }) => at !== was!.doneAt);
		thing.doneAt = null;
		thing.doneBy = null;
	}
	return thing;
}

/** Text as it's kept: no control characters, single spaces, trimmed. */
export const cleanText = (text: string) =>
	text
		.replace(/\p{Cc}/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();

/** What parts one thing from the next: a comma inside a number doesn't ("1,5 l mlijeka"). */
const between = /[\n\r;]|,(?!\d)|(?<!\d),/;

/**
 * What was typed, dictated or pasted, as things to put on a list: "mlijeko, kruh" is two, and so are two lines.
 * Each starts with a capital, as the keyboard would make the first; "iPhone punjač" is left alone.
 */
export function splitItems(text: string): string[] {
	return text
		.split(between)
		.map((part) =>
			cleanText(part.replace(/^\s*[-–—•*]\s+/, ''))
				.slice(0, maxItemLength)
				.trim()
				.replace(/^\p{Ll}(?!\p{Lu})/u, (letter) => letter.toUpperCase())
		)
		.filter(Boolean);
}

/** The thing being typed, and what's before it: of "kruh, ml", "ml" and "kruh,". */
export function lastTyped(text: string) {
	const last = text.split(between).at(-1)!;
	return { before: text.slice(0, text.length - last.length), last: cleanText(last) };
}

/** Text to compare by, whatever its case, spaces and diacritics: many type "secer" for "Šećer". */
export const fold = (text: string) =>
	cleanText(text).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');

/** Whether two things are the same to someone reading the list: "secer" and "Šećer". */
export const sameText = (a: string, b: string) => fold(a) === fold(b);

const units =
	'kg|dkg|dag|gr?|[dcm]?l|kil[aeu]|lit(?:ra|re|ara)?|kom(?:ada?)?|pak(?:eta?|iranj[ae])?|[x×%]';
/** "2", "1,5", "x2", "500g", "2,8%", "pola". */
const amount = new RegExp(`^\\(?(?:[x×]?\\d+(?:[.,/]\\d+)?(?:${units})?|pola)\\)?$`, 'i');
const unit = new RegExp(`^(?:${units})\\.?$`, 'i');

/** Which thing, without how much of it: "mlijeka" of "2 l mlijeka". */
export function nameOf(text: string) {
	const words = cleanText(text).split(' ');
	const kept = words.filter(
		(word, i) => !amount.test(word) && !(unit.test(word) && amount.test(words[i - 1] ?? ''))
	);
	return (kept.length ? kept : words).join(' ');
}

/**
 * Which thing it is, for learning about it: "Mlijeko", "2 mlijeka" and "mlijeko 2x" are one, and so are "crni
 * kruh" and "Kruh crni". The vowels that a Croatian word changes at its end are left out.
 */
export const thingKey = (text: string) =>
	fold(nameOf(text))
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean)
		.map((word) => (word.length > 3 ? word.replace(/(?<=..)[aeiou]+$/, '') : word))
		.sort()
		.join(' ');

/** `ids` with `id` moved to right after `after`, or to the front when that's null. */
export function movedAfter(ids: readonly string[], id: string, after: string | null): string[] {
	const rest = ids.filter((other) => other !== id);
	return rest.toSpliced(after === null ? 0 : rest.indexOf(after) + 1, 0, id);
}
