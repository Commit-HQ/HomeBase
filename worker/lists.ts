// The shared lists' records on the server: `lists` and `items`, two more entities for
// the registry in worker/entities.ts, so sync, the channel and the outbox carry them as they carry the calendar.
// Nothing about them reminds anyone, so they never touch the alarm.

import {
	itemAfter,
	maxItemLength,
	maxItems,
	maxListNameLength,
	maxLists,
	nextPaper,
	papers,
	sortings,
	type ItemInput,
	type List,
	type ListInput,
	type ListItem,
	type Paper,
	type Sorting,
	type Tick
} from '#lib/lists.ts';
import { line, one, onlyKeys, synced, type Entity, type Store } from './calendar.ts';
import { fail, id, invalid } from './http.ts';

interface ListRow extends Record<string, SqlStorageValue> {
	id: string;
	name: string;
	sort: number;
	color: string;
	sorting: string;
	rev: number;
	updated_at: number;
	updated_by: string | null;
	deleted: number;
}

interface ItemRow extends Record<string, SqlStorageValue> {
	id: string;
	list_id: string;
	text: string;
	added_at: number;
	added_by: string | null;
	done_at: number | null;
	done_by: string | null;
	/** JSON: `Tick[]`. */
	ticks: string;
	rev: number;
	updated_at: number;
	updated_by: string | null;
	deleted: number;
}

const listRecord = (row: ListRow): List => ({
	id: row.id,
	name: row.name,
	sort: row.sort,
	color: row.color as Paper,
	sorting: row.sorting as Sorting,
	...synced(row)
});

const itemRecord = (row: ItemRow): ListItem => ({
	id: row.id,
	listId: row.list_id,
	text: row.text,
	addedAt: row.added_at,
	addedBy: row.added_by,
	doneAt: row.done_at,
	doneBy: row.done_by,
	ticks: JSON.parse(row.ticks) as Tick[],
	...synced(row)
});

const count = (store: Store, query: string, ...params: SqlStorageValue[]) =>
	store.rows<{ n: number }>(query, ...params)[0]!.n;

/** One line of 1 to `max` characters. */
function words(value: unknown, max: number, code: string) {
	const text = line(value, max);
	return text && text.length <= max ? text : fail(400, code);
}

const flag = (value: unknown) =>
	value === undefined ? undefined : typeof value === 'boolean' ? value : invalid();

/** One of `all`, or nothing sent. */
const oneOf = <T extends string>(all: readonly T[], value: unknown) =>
	value === undefined ? undefined : (all.find((one) => one === value) ?? invalid());

/** A moment on a phone's clock (ms). */
const moment = (value: unknown) =>
	value === undefined
		? undefined
		: Number.isSafeInteger(value) && (value as number) > 0
			? (value as number)
			: invalid();

const readList = (store: Store, listId: string) =>
	one(store.rows<ListRow>('SELECT * FROM lists WHERE id = ?', listId).map(listRecord));

export const lists: Entity<Required<ListInput>, List> = {
	table: 'lists',
	direct: true,
	validate(store, listId, body) {
		id(listId);
		onlyKeys(body, ['name', 'color', 'sorting']);
		const existing = readList(store, listId);
		if (existing?.deleted) fail(410, 'deleted');
		const name =
			body.name === undefined && existing
				? existing.name
				: words(body.name, maxListNameLength, 'name');
		const color = oneOf(papers, body.color);
		const sorting = oneOf(sortings, body.sorting) ?? existing?.sorting ?? 'added';
		if (existing) return { name, color: color ?? existing.color, sorting };
		const others = store.rows<{ color: Paper }>('SELECT color FROM lists WHERE deleted = 0');
		if (others.length >= maxLists) fail(409, 'too_many_lists');
		// An app from before lists had papers names none.
		return { name, color: color ?? nextPaper(others.map((list) => list.color)), sorting };
	},
	write(store, listId, { name, color, sorting }, meta) {
		const existing = readList(store, listId);
		if (existing?.name === name && existing.color === color && existing.sorting === sorting)
			return [];
		const rev = store.nextRev();
		// A new list goes last; a changed one keeps its place.
		store.rows(
			`INSERT INTO lists (id, name, sort, color, sorting, rev, updated_at, updated_by)
			 VALUES (?1, ?2, (SELECT COALESCE(MAX(sort), -1) + 1 FROM lists), ?3, ?4, ?5, ?6, ?7)
			 ON CONFLICT (id) DO UPDATE SET name = ?2, color = ?3, sorting = ?4, rev = ?5, updated_at = ?6,
			   updated_by = ?7`,
			listId,
			name,
			color,
			sorting,
			rev,
			meta.at,
			meta.by
		);
		return [{ entity: 'lists', op: 'upsert', record: readList(store, listId)!, rev }];
	},
	/** The things on it stay as they are: nothing shows them without their list. */
	remove(store, listId, meta) {
		const existing = readList(store, listId) ?? fail(404, 'not_found');
		if (existing.deleted) return [];
		const rev = store.nextRev();
		store.rows(
			'UPDATE lists SET deleted = 1, rev = ?, updated_at = ?, updated_by = ? WHERE id = ?',
			rev,
			meta.at,
			meta.by,
			listId
		);
		return [{ entity: 'lists', op: 'delete', record: readList(store, listId)!, rev }];
	},
	read: readList,
	since: (store, since, limit) =>
		store
			.rows<ListRow>('SELECT * FROM lists WHERE rev > ? ORDER BY rev LIMIT ?', since, limit)
			.map(listRecord),
	afterWrite: () => {}
};

const readItem = (store: Store, itemId: string) =>
	one(store.rows<ItemRow>('SELECT * FROM list_items WHERE id = ?', itemId).map(itemRecord));

export const items: Entity<ItemInput, ListItem> = {
	table: 'list_items',
	direct: true,
	validate(store, itemId, body) {
		id(itemId);
		onlyKeys(body, ['listId', 'text', 'done', 'at', 'again', 'restore']);
		const existing = readItem(store, itemId);
		const input: ItemInput = {
			listId: body.listId === undefined ? undefined : id(body.listId),
			text: body.text === undefined ? undefined : words(body.text, maxItemLength, 'text'),
			done: flag(body.done),
			at: moment(body.at),
			again: flag(body.again),
			restore: flag(body.restore)
		};
		if (existing) {
			if (input.listId !== undefined && input.listId !== existing.listId) invalid();
			return input;
		}
		if (input.listId === undefined || input.text === undefined) return invalid();
		const list = readList(store, input.listId);
		if (!list || list.deleted) fail(404, 'unknown_list');
		const kept = count(
			store,
			'SELECT COUNT(*) AS n FROM list_items WHERE list_id = ? AND deleted = 0',
			input.listId
		);
		if (kept >= maxItems) fail(409, 'too_many_items');
		return input;
	},
	write(store, itemId, input, meta) {
		const item = itemAfter(readItem(store, itemId), input, meta);
		if (!item) return [];
		const rev = store.nextRev();
		store.rows(
			`INSERT INTO list_items (id, list_id, text, added_at, added_by, done_at, done_by, ticks, rev,
			   updated_at, updated_by)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
			 ON CONFLICT (id) DO UPDATE SET text = ?3, added_at = ?4, added_by = ?5, done_at = ?6, done_by = ?7,
			   ticks = ?8, rev = ?9, updated_at = ?10, updated_by = ?11, deleted = 0`,
			itemId,
			item.listId,
			item.text,
			item.addedAt,
			item.addedBy,
			item.doneAt,
			item.doneBy,
			JSON.stringify(item.ticks),
			rev,
			meta.at,
			meta.by
		);
		return [{ entity: 'items', op: 'upsert', record: readItem(store, itemId)!, rev }];
	},
	remove(store, itemId, meta) {
		const existing = readItem(store, itemId) ?? fail(404, 'not_found');
		if (existing.deleted) return [];
		const rev = store.nextRev();
		store.rows(
			'UPDATE list_items SET deleted = 1, rev = ?, updated_at = ?, updated_by = ? WHERE id = ?',
			rev,
			meta.at,
			meta.by,
			itemId
		);
		return [{ entity: 'items', op: 'delete', record: readItem(store, itemId)!, rev }];
	},
	read: readItem,
	since: (store, since, limit) =>
		store
			.rows<ItemRow>('SELECT * FROM list_items WHERE rev > ? ORDER BY rev LIMIT ?', since, limit)
			.map(itemRecord),
	afterWrite: () => {}
};
