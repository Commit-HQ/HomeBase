// The lists' screen's shared state: the sheets for a list and for its order, what can be done with a list or a
// thing on it (held, or from its ⋮), and + from the bottom bar or the left column, which here types into a list.
// Browser-only.

import { say } from '#lib/calendar-ui/ui.svelte.ts';
import { t } from '#lib/i18n';
import type { ListItem } from '#lib/lists.ts';
import { deleteItem, restoreItem, saveList } from '#lib/store/lists.ts';
import { openActions } from '#lib/ui/actions.svelte.ts';
import type { Point } from '#lib/ui/hold.ts';
import type { ListView } from '#lib/views/lists.ts';

export const listForm = $state({ open: false, id: null as string | null });

/** Opens the sheet: for the list with this id, or for a new one. */
export function editList(id: string | null) {
	listForm.id = id;
	listForm.open = true;
}

type Before = Pick<ListView, 'id' | 'sorting' | 'ids'>;

/** The sheet for putting in order the things of one list (`before`: as it was), or the lists themselves (null). */
export const ordering = $state({ open: false, before: null as Before | null });

function order(view: ListView | null) {
	ordering.before = view && { id: view.id, sorting: view.sorting, ids: view.ids };
	ordering.open = true;
}

/** Said when someone's hand has put a list in an order of its own, which it wasn't in: it's so for everyone. */
export function sayOrdered({ id, sorting, ids }: Before) {
	if (sorting === 'custom') return;
	say(t.lists.nowCustom, {
		label: t.lists.undo,
		run: () => void saveList(id, { sorting, order: ids })
	});
}

/** The list whose deletion is being asked about. */
export const deletion = $state({ open: false, id: '', name: '' });

export function listActions(view: ListView, count: number, at: Point) {
	openActions(
		view.name,
		[
			{ label: t.lists.editList, icon: 'edit', run: () => editList(view.id) },
			...(count > 1
				? [{ label: t.lists.orderLists, icon: 'order' as const, run: () => order(null) }]
				: []),
			...(view.made
				? [
						{
							label: t.lists.deleteList,
							icon: 'trash' as const,
							run: () => Object.assign(deletion, { open: true, id: view.id, name: view.name })
						}
					]
				: [])
		],
		at
	);
}

export function removeItem(item: ListItem) {
	void deleteItem(item);
	say(t.lists.deleted, { label: t.lists.undo, run: () => void restoreItem(item) });
}

export function itemActions(
	item: ListItem,
	view: ListView,
	edit: (item: ListItem) => void,
	at: Point
) {
	openActions(
		item.text,
		[
			{ label: t.lists.itemTitle, icon: 'edit', run: () => edit(item) },
			...(item.doneAt === null && view.open.length > 1
				? [{ label: t.lists.orderItems, icon: 'order' as const, run: () => order(view) }]
				: []),
			{ label: t.lists.delete, icon: 'trash', run: () => removeItem(item) }
		],
		at
	);
}

/** Into the field of the list on screen (the first one, where all are); without any list, to a new one. */
export function addToList() {
	const field = document.querySelector<HTMLInputElement>('[data-add-item]');
	if (field) field.focus();
	else editList(null);
}
