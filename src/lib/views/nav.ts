// Where the calendar is: month (home), week and day, each at a date in the address (`?d=2026-12-17`, none for
// today), so the back button, a reload and a shared link all keep it.

import { isDate } from '#lib/calendar';

export type View = 'month' | 'week' | 'day';

/** The date in the address, or today when there's none or it isn't a real date. */
export function readDay(param: string | null, today: Temporal.PlainDate) {
	return param && isDate(param) ? Temporal.PlainDate.from(param) : today;
}

/** The address of a view at a date. */
export function viewHref(view: View, date: Temporal.PlainDate, today: Temporal.PlainDate) {
	const path = view === 'day' ? '/dan' : view === 'week' ? '/tjedan' : '/';
	return date.equals(today) ? path : `${path}?d=${date}`;
}

/** The view an address shows. */
export function viewOf(pathname: string): View | null {
	switch (pathname) {
		case '/':
		// The wide month's own address until 0.11.0, when the wide home was the week.
		case '/mjesec':
			return 'month';
		case '/tjedan':
			return 'week';
		case '/dan':
			return 'day';
		default:
			return null;
	}
}

/**
 * The date `steps` months, weeks or days on. A month goes to its first day, or to today when today is in it,
 * so the week the month opens is today's whenever it can be (docs/calendar.md).
 */
export function step(
	view: View,
	date: Temporal.PlainDate,
	steps: number,
	today: Temporal.PlainDate
) {
	if (view === 'day') return date.add({ days: steps });
	if (view === 'week') return date.add({ weeks: steps });
	const first = date.with({ day: 1 }).add({ months: steps });
	return first.year === today.year && first.month === today.month ? today : first;
}

/** A horizontal swipe: far enough and more sideways than down, or null. −1 is back, 1 is on. */
export function swipeDirection(dx: number, dy: number, min = 60): -1 | 1 | null {
	if (Math.abs(dx) < min || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
	return dx < 0 ? 1 : -1;
}
