// What the lists' screen does, as writes through the store: shown at once, on every phone in a
// moment, and all of it also without a network, because that's how shops are. Browser-only.

import type { EntityRecord } from '../api.ts';
import {
	itemAfter,
	movedAfter,
	nextPaper,
	type ItemInput,
	type List,
	type ListInput,
	type ListItem
} from '../lists.ts';
import { session } from '../session.svelte.ts';
import { idsInOrder, type ListView } from '../views/lists.ts';
import { calendar } from './app.ts';

const me = () => session.me?.member.id ?? null;

const synced = () => ({ rev: 0, updatedAt: Date.now(), updatedBy: me(), deleted: false });

const shown = (record: ListItem): EntityRecord[] => [{ entity: 'items', record }];

/** A list made, with all its fields, or changed, with those that are new. */
export function saveList(id: string, fields: ListInput) {
	const lists = calendar.lists;
	const was = lists.find((list) => list.id === id) ?? {
		name: '',
		sort: Math.max(-1, ...lists.map((list) => list.sort)) + 1,
		color: nextPaper([]),
		sorting: 'added' as const,
		order: []
	};
	const record: List = { ...was, ...fields, id, ...synced() };
	return calendar.write({ kind: 'put', entity: 'lists', id, body: fields }, [
		{ entity: 'lists', record }
	]);
}

/**
 * A thing moved to right after another (`after`), or to the top. The list is from then on in the family's own
 * order, which starts as the one it was in.
 */
export const moveItem = (view: ListView, id: string, after: string | null) =>
	saveList(view.id, { sorting: 'custom', order: movedAfter(idsInOrder(view), id, after) });

/**
 * A list moved to right after another, or to the front. Only those whose place changes are written, and the first
 * write shows them all, or they would change places one by one.
 */
export async function moveList(views: readonly ListView[], id: string, after: string | null) {
	const ids = movedAfter(
		views.map((view) => view.id),
		id,
		after
	);
	const moved = ids.flatMap((listId, sort): List[] => {
		const list = calendar.lists.find((own) => own.id === listId);
		return list && list.sort !== sort ? [{ ...list, sort, ...synced() }] : [];
	});
	for (const [i, { id, sort }] of moved.entries())
		await calendar.write(
			{ kind: 'put', entity: 'lists', id, body: { sort } },
			moved.slice(i).map((record) => ({ entity: 'lists', record }))
		);
}

export async function deleteList(id: string) {
	const list = calendar.lists.find((item) => item.id === id);
	if (!list) return;
	await calendar.write({ kind: 'delete', entity: 'lists', id }, [
		{ entity: 'lists', record: { ...list, deleted: true } }
	]);
}

/** As it is now: another phone may have changed it since it was drawn, or its card opened. */
const current = (item: ListItem) => calendar.items.find(({ id }) => id === item.id) ?? item;

async function change(id: string, was: ListItem | undefined, body: ItemInput) {
	const after = itemAfter(was, body, { at: Date.now(), by: me() });
	if (!after) return;
	await calendar.write(
		{ kind: 'put', entity: 'items', id, body },
		shown({ id, ...after, ...synced() })
	);
}

const edit = (item: ListItem, body: ItemInput) => change(item.id, current(item), body);

/** Puts a new thing on a list, and the list itself first when it isn't stored yet. */
export async function addItem({ id: listId, name, color, sorting, made }: ListView, text: string) {
	if (!made && !calendar.lists.some((list) => list.id === listId))
		await saveList(listId, { name, color, sorting });
	await change(crypto.randomUUID(), undefined, { listId, text });
}

/** Ticked off now; or as it was ticked off `at` that time, to take "treba opet" back. */
export const tick = (item: ListItem, at = Date.now()) => edit(item, { done: true, at });

/** "Undo" after a tick: back where it was, as if it never happened. */
export const untick = (item: ListItem) => edit(item, { done: false });

/** Needed again, ticked off or deleted: added now, by me. */
export const again = (item: ListItem, text?: string) =>
	edit(item, { again: true, restore: true, ...(text ? { text } : {}) });

export const rename = (item: ListItem, text: string) => edit(item, { text });

export const deleteItem = (item: ListItem) =>
	calendar.write(
		{ kind: 'delete', entity: 'items', id: item.id },
		shown({ ...current(item), deleted: true })
	);

/** "Undo" after deleting one. */
export const restoreItem = (item: ListItem) => edit(item, { restore: true });

/** "Clear done": what was ticked off when it was asked, and nothing ticked since. */
export async function clearDone(items: readonly ListItem[]) {
	for (const item of items) await deleteItem(item);
}
