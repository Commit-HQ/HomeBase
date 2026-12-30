// The one menu of what can be done with a thing, opened by holding it, by a right click (hold.ts), or by its ⋮. On a
// phone it's a sheet; on a wide screen it opens where the mouse is (ActionMenu.svelte, in the layout). Browser-only.

import type { Point } from './hold.ts';
import type { IconName } from './Icon.svelte';

export interface Action {
	label: string;
	icon: IconName;
	/** Runs once the menu is closed, so it may open another sheet or say something. */
	run: () => void;
}

export const menu = $state({
	open: false,
	title: '',
	actions: [] as Action[],
	at: { x: 0, y: 0 } as Point
});

/** With only one thing to do, it's done at once: a menu of one is a tap for nothing. */
export function openActions(title: string, actions: Action[], at: Point) {
	if (actions.length === 1) return actions[0]!.run();
	Object.assign(menu, { title, actions, at, open: actions.length > 0 });
}

/** Under a button, for the menu it opens. */
export function under(event: MouseEvent & { currentTarget: HTMLElement }): Point {
	const { left, bottom } = event.currentTarget.getBoundingClientRect();
	return { x: left, y: bottom };
}
