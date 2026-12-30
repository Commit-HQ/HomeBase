// Press and hold, the same everywhere: hold a thing to get what can be done with it, or hold it and drag to move
// it. With a mouse a right click does the same, and so does the keyboard's menu key. It's a shortcut only: whatever
// it opens is also behind a visible button, since nothing on the screen says that something can be held.
// What's held needs the `holdable` class (app.css), or the phone selects its text or shows its own menu for a link.
// Browser-only.
//
// Touch events rather than pointer events for fingers: only a `touchmove` that isn't passive can still keep the
// page from scrolling once the hold has begun, and until then scrolling must work as always.

import { tick } from 'svelte';
import type { Attachment } from 'svelte/attachments';

export interface Point {
	x: number;
	y: number;
}

export interface Hold {
	/** Held and let go, or right clicked. */
	onhold?: (at: Point) => void;
	/**
	 * It's a row that can be dragged among its siblings: `element`, or what it's in, has `data-row` with its id.
	 * `after` is the id of the row it was dropped under, or null at the top.
	 */
	onmove?: (id: string, after: string | null) => void | Promise<unknown>;
	/** A handle, only for dragging: no need to wait. */
	atOnce?: boolean;
}

/** A little sooner than the phone's own menu would open. */
const delay = 450;
/** A finger is never quite still; more than this and it's scrolling (px). */
const slop = 10;

/** Events a held thing inside another has taken: a calendar's entry, not the day it's on. */
const taken = new WeakSet<Event>();

const swallow = (event: Event) => {
	event.preventDefault();
	event.stopPropagation();
};

/** `read` is asked at the moment of the press, so what it says may change; null is nothing to hold now. */
export function hold(read: () => Hold | null): Attachment<HTMLElement> {
	return (element) => {
		interface Press {
			from: Point;
			what: Hold;
			timer?: ReturnType<typeof setTimeout>;
			held: boolean;
			row: HTMLElement | null;
			drag: ReturnType<typeof dragging> | null;
		}
		let press: Press | null = null;

		function begin(event: Event, from: Point) {
			if (taken.has(event)) return;
			cancel();
			const what = read();
			if (!what) return;
			taken.add(event);
			const row = what.onmove ? element.closest<HTMLElement>('[data-row]') : null;
			press = { from, what, held: false, row, drag: null };
			if (what.atOnce) start();
			else press.timer = setTimeout(start, delay);
		}

		function start() {
			if (!press || press.held) return;
			clearTimeout(press.timer);
			press.held = true;
			// The phone's own long press comes about now, on whatever is under the finger by then.
			addEventListener('contextmenu', swallow, true);
			addEventListener('keydown', onkeydown, true);
			if (!press.what.atOnce) navigator.vibrate?.(10);
			if (press.row) press.row.dataset.lifted = '';
			else press.what.onhold?.(press.from);
		}

		/** Whether the movement is ours, and not a scroll. */
		function move(to: Point) {
			if (!press) return false;
			const far = Math.hypot(to.x - press.from.x, to.y - press.from.y);
			if (!press.held) {
				if (far > slop) cancel();
				return false;
			}
			if (press.row && !press.drag && (far > slop || press.what.atOnce))
				press.drag = dragging(press.row, press.from);
			press.drag?.to(to);
			return true;
		}

		/** Let go. Whether it was held, so it's no tap. */
		function end() {
			if (!press?.held) {
				cancel();
				return false;
			}
			const { row, drag, what, from } = press;
			press = null;
			unlisten();
			if (!row) return true;
			if (!drag) {
				delete row.dataset.lifted;
				if (!what.atOnce) what.onhold?.(from);
				return true;
			}
			const dropped = drag.drop();
			void (async () => {
				// It stays under the finger until the list is drawn in its new order, or it would jump back first.
				try {
					if (dropped) await what.onmove?.(row.dataset.row!, dropped.after);
					await tick();
				} finally {
					drag.clear();
				}
			})();
			return true;
		}

		function cancel() {
			if (!press) return;
			clearTimeout(press.timer);
			press.drag?.drop();
			press.drag?.clear();
			if (press.row) delete press.row.dataset.lifted;
			press = null;
			unlisten();
		}

		function unlisten() {
			removeEventListener('keydown', onkeydown, true);
			// After the events that letting go still brings.
			setTimeout(() => {
				if (!press?.held) removeEventListener('contextmenu', swallow, true);
			});
		}

		function onkeydown(event: KeyboardEvent) {
			if (event.key !== 'Escape' || !press?.row) return;
			swallow(event);
			cancel();
		}

		// ── Fingers ──
		const pointOf = ({ clientX, clientY }: Touch | MouseEvent): Point => ({
			x: clientX,
			y: clientY
		});
		function ontouchstart(event: TouchEvent) {
			if (event.touches.length === 1) begin(event, pointOf(event.touches[0]!));
			else cancel();
		}
		function ontouchmove(event: TouchEvent) {
			if (event.touches.length > 1) return cancel();
			if (move(pointOf(event.touches[0]!)) && event.cancelable) event.preventDefault();
		}
		function ontouchend(event: TouchEvent) {
			// No click follows, and no swipe.
			if (end()) swallow(event);
		}

		// ── A mouse ──
		function onpointerdown(event: PointerEvent) {
			if (event.pointerType !== 'mouse' || event.button !== 0) return;
			begin(event, pointOf(event));
			if (!press) return;
			addEventListener('pointermove', onpointermove);
			addEventListener('pointerup', onpointerup);
			addEventListener('pointercancel', onpointercancel);
		}
		const onpointermove = (event: PointerEvent) => void move(pointOf(event));
		function onpointerup() {
			stopMouse();
			if (!end()) return;
			addEventListener('click', swallow, true);
			setTimeout(() => removeEventListener('click', swallow, true));
		}
		function onpointercancel() {
			stopMouse();
			cancel();
		}
		function stopMouse() {
			removeEventListener('pointermove', onpointermove);
			removeEventListener('pointerup', onpointerup);
			removeEventListener('pointercancel', onpointercancel);
		}
		/** The browser would drag a link itself. */
		const ondragstart = (event: DragEvent) => event.preventDefault();

		function oncontextmenu(event: MouseEvent) {
			if (taken.has(event)) return;
			// Android's own long press, a moment before ours.
			if (press) {
				taken.add(event);
				event.preventDefault();
				return start();
			}
			const what = read();
			if (!what?.onhold) return;
			taken.add(event);
			event.preventDefault();
			what.onhold(pointOf(event));
		}

		element.addEventListener('touchstart', ontouchstart, { passive: true });
		element.addEventListener('touchmove', ontouchmove, { passive: false });
		element.addEventListener('touchend', ontouchend);
		element.addEventListener('touchcancel', cancel);
		element.addEventListener('pointerdown', onpointerdown);
		element.addEventListener('dragstart', ondragstart);
		element.addEventListener('contextmenu', oncontextmenu);
		return () => {
			stopMouse();
			cancel();
			element.removeEventListener('touchstart', ontouchstart);
			element.removeEventListener('touchmove', ontouchmove);
			element.removeEventListener('touchend', ontouchend);
			element.removeEventListener('touchcancel', cancel);
			element.removeEventListener('pointerdown', onpointerdown);
			element.removeEventListener('dragstart', ondragstart);
			element.removeEventListener('contextmenu', oncontextmenu);
		};
	};
}

/** What scrolls when the row is dragged past an edge: a sheet's content, a row of names, or the page. */
function scrollerOf(row: HTMLElement) {
	for (let up = row.parentElement; up && up !== document.body; up = up.parentElement)
		if (/auto|scroll/.test(getComputedStyle(up).overflowY)) return up;
	return document.scrollingElement as HTMLElement;
}

/** Near an edge the list scrolls, the faster the nearer (px, and px a second). */
const edge = 72;
const fastest = 900;

/**
 * A row under the finger: it follows it, a line shows where it would go, and near an edge the list scrolls. The
 * others stay where they are, so nothing moves away from where it was aimed at. Rows may also lie side by side, in
 * one line that scrolls sideways or in several lines of a grid; the order is then that of reading.
 */
function dragging(row: HTMLElement, start: Point) {
	const scroller = scrollerOf(row);
	const page = scroller === document.scrollingElement;
	const startScroll = { x: scroller.scrollLeft, y: scroller.scrollTop };
	const rows = () =>
		[...(row.parentElement?.children ?? [])].filter(
			(child): child is HTMLElement =>
				child instanceof HTMLElement && child.dataset.row !== undefined
		);
	// `offsetTop` is where a row lies, wherever it's been dragged to.
	const [first, second] = rows();
	const across = !!first && !!second && second.offsetTop < first.offsetTop + first.offsetHeight / 2;
	/** One line that scrolls sideways: there's no up or down to go. */
	const sideways = across && !page;
	let at = start;
	let marked: HTMLElement | undefined;
	let target: { after: string | null } | null = null;
	let frame = requestAnimationFrame(scroll);
	let last = performance.now();

	/**
	 * How many of the others are before the finger, and how many of those in its line or above. Side by side it's
	 * the row's own edge that counts, as a wide one may be held at its very end: it changes places with a
	 * neighbour once it covers half of it. `x` is how far to the side it's been dragged.
	 */
	function count(all: HTMLElement[], others: HTMLElement[], x: number) {
		if (!across) {
			const below = others.findIndex((other) => {
				const { top, height } = other.getBoundingClientRect();
				return at.y < top + height / 2;
			});
			return { before: below < 0 ? others.length : below, line: others.length };
		}
		const reference = others[0];
		if (!reference) return { before: 0, line: 0 };
		const y = at.y - reference.getBoundingClientRect().top + reference.offsetTop;
		const tops = all.map((one) => one.offsetTop);
		const line = Math.max(Math.min(...tops), ...tops.filter((top) => top <= y));
		const own = all.indexOf(row);
		const before = others.findIndex((other) => {
			if (other.offsetTop !== line) return other.offsetTop > line;
			// Its left edge against those before it, its right one against those after, its middle in another line.
			const part = row.offsetTop !== line ? 0.5 : all.indexOf(other) < own ? 0 : 1;
			return row.offsetLeft + x + row.offsetWidth * part < other.offsetLeft + other.offsetWidth / 2;
		});
		return {
			before: before < 0 ? others.length : before,
			line: others.filter((other) => other.offsetTop <= line).length
		};
	}

	function place() {
		const x = at.x - start.x + scroller.scrollLeft - startScroll.x;
		const y = at.y - start.y + scroller.scrollTop - startScroll.y;
		row.style.translate = `${across ? x : 0}px ${sideways ? 0 : y}px`;
		const all = rows();
		const others = all.filter((other) => other !== row);
		const { before, line } = count(all, others, x);
		unmark();
		// Where it already is.
		target =
			before === all.indexOf(row) ? null : { after: others[before - 1]?.dataset.row ?? null };
		if (!target) return;
		// At the end of a line the mark is there, not at the start of the next one.
		const next = before < line ? others[before] : undefined;
		marked = next ?? others[before - 1] ?? others[before];
		if (!marked) return;
		const ahead = marked === others[before];
		marked.dataset.drop = across ? (ahead ? 'left' : 'right') : ahead ? 'before' : 'after';
	}

	function unmark() {
		if (marked) delete marked.dataset.drop;
		marked = undefined;
	}

	/** How far into the edges, from -1 to 1: past the first is back, past the last is on. */
	const into = (value: number, from: number, to: number) => {
		const by = value < from + edge ? value - from - edge : Math.max(0, value - to + edge);
		return Math.max(-1, Math.min(1, by / edge));
	};

	function scroll(now: number) {
		const seconds = Math.min(now - last, 50) / 1000;
		last = now;
		const box = scroller.getBoundingClientRect();
		// The bottom bar (BottomBar.svelte) lies over the page.
		const bar = page ? (document.querySelector('[data-bottom-bar]')?.clientHeight ?? 0) : 0;
		const by = sideways
			? into(at.x, box.left, box.right)
			: into(at.y, page ? 0 : box.top, page ? innerHeight - bar : box.bottom);
		if (by) {
			const side = sideways ? 'scrollLeft' : 'scrollTop';
			const before = scroller[side];
			scroller[side] += by * fastest * seconds;
			if (scroller[side] !== before) place();
		}
		frame = requestAnimationFrame(scroll);
	}

	return {
		to(now: Point) {
			at = now;
			place();
		},
		/** Let go: where to, or null when it stays where it was. */
		drop() {
			cancelAnimationFrame(frame);
			unmark();
			return target;
		},
		/** Down again, drawn wherever the list now has it. */
		clear() {
			row.style.translate = '';
			delete row.dataset.lifted;
		}
	};
}
