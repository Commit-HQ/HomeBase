// The calendar screens' shared state: the window's width (which layout, `layoutFor`), the family's wall clock,
// ticking each half minute while the app is visible (the "now" line, "Today", "Next"), which occurrence's
// card is open, and the wide layout's member filter, a view's state rather than a setting.
// Browser-only.

import { layoutFor, type Instance } from '#lib/calendar';
import { now } from '#lib/time';
import type { Spot } from '#lib/views/entry.ts';

export const screen = $state({
	// The window's own width from the first frame, so a computer never draws the phone's layout first.
	width: typeof innerWidth === 'number' ? innerWidth : 390,
	/** How much of the window's bottom the phone's keyboard covers (px). */
	keyboard: 0
});

export const wide = () => layoutFor(screen.width) === 'wide';

/**
 * Keeps `screen.keyboard`; returns the stop. The keyboard lies over the page on both kinds of phone, and only the
 * visual viewport tells: what's fixed to the bottom would be said behind it.
 */
export function watchKeyboard() {
	const viewport = globalThis.visualViewport;
	if (!viewport) return;
	const measure = () => {
		const height = Math.max(innerHeight, document.documentElement.clientHeight);
		const covered = height - viewport.offsetTop - viewport.height;
		// Less is the browser's own bar on its way, and a page zoomed with two fingers has no keyboard over it.
		screen.keyboard = viewport.scale < 1.05 && covered > 120 ? Math.round(covered) : 0;
	};
	viewport.addEventListener('resize', measure);
	viewport.addEventListener('scroll', measure);
	return () => {
		viewport.removeEventListener('resize', measure);
		viewport.removeEventListener('scroll', measure);
	};
}

// Read first when a screen asks, not when this module loads: Temporal may still be the polyfill on its way.
let ticks = $state(0);
let current: Temporal.ZonedDateTime | null = null;

export const clock = {
	get now() {
		void ticks;
		return (current ??= now());
	},
	get today() {
		return this.now.toPlainDate();
	}
};

/** Keeps `clock` current while the app is shown; returns the stop. */
export function runClock() {
	const tick = () => {
		if (document.visibilityState !== 'visible') return;
		current = now();
		ticks++;
	};
	const timer = setInterval(tick, 30_000);
	document.addEventListener('visibilitychange', tick);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', tick);
	};
}

/** What the card opens on, when it was asked for before it was open. */
export type DetailStart = 'edit' | 'delete';

export const ui = $state({
	/** The occurrence whose card is open: its event and the date the rule gives. */
	detail: null as { eventId: string; occurrence: string; start?: DetailStart } | null,
	/** The quick entry is open, and where it was started, when a day was held. */
	adding: false,
	spot: null as Spot | null,
	/** Wide: the members whose occurrences show; none is everyone. */
	filter: [] as string[]
});

export function openDetail(
	{ eventId, occurrence }: Pick<Instance, 'eventId' | 'occurrence'>,
	start?: DetailStart
) {
	ui.detail = { eventId, occurrence, start };
}

/** The quick entry, for a new entry there. */
export function addOn(spot: Spot) {
	ui.spot = spot;
	ui.adding = true;
}

export function toggleFilter(memberId: string) {
	ui.filter = ui.filter.includes(memberId)
		? ui.filter.filter((id) => id !== memberId)
		: [...ui.filter, memberId];
}

/** Something to do about a toast's news, such as "Undo". */
export interface ToastAction {
	label: string;
	run: () => void;
}

/**
 * One calm line at a time ("Saved."), gone after a few seconds. `count` tells the same
 * words said twice apart, so a screen reader says them twice too.
 */
export const toast = $state({ message: '', action: null as ToastAction | null, count: 0 });
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function say(message: string, action: ToastAction | null = null) {
	toast.message = message;
	toast.action = action;
	toast.count++;
	release();
}

/** It stays while someone's focus or mouse is on it. */
export const hold = () => clearTimeout(toastTimer);

export function release() {
	clearTimeout(toastTimer);
	// Long enough to notice a mistake and reach for "Undo".
	toastTimer = setTimeout(hush, toast.action ? 7000 : 3000);
}

export function hush() {
	toast.message = '';
	toast.action = null;
}
