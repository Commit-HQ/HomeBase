// The lists' screen's shared state: the sheet for a list's name, and + from the bottom bar or the left column,
// which here types into a list. Browser-only.

export const listForm = $state({ open: false, id: null as string | null });

/** Opens the sheet: for the list with this id, or for a new one. */
export function editList(id: string | null) {
	listForm.id = id;
	listForm.open = true;
}

/** Into the field of the list on screen (the first one, where all are); without any list, to a new one. */
export function addToList() {
	const field = document.querySelector<HTMLInputElement>('[data-add-item]');
	if (field) field.focus();
	else editList(null);
}
