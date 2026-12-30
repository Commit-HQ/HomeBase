// Relative times, such as "in 2 h 15 min" or "leave in 12 min": a Duration between two
// instants in whole hours and minutes, which a dictionary turns into words (src/lib/i18n). Instants, not wall
// clock times, so the night the clocks change counts the hour that really passes.

/** How far away a moment is, in whole hours and minutes, and on which side of now. */
export interface RelativeParts {
	/** Under a minute away, either way. */
	now: boolean;
	/** Already gone. */
	past: boolean;
	hours: number;
	minutes: number;
}

/** The words of a relative time, from a dictionary (`time.relative` in src/lib/i18n/hr.ts). */
export interface RelativeWords {
	now: string;
	future: (span: string) => string;
	past: (span: string) => string;
	hours: (count: number) => string;
	minutes: (count: number) => string;
}

type Moment = Temporal.Instant | Temporal.ZonedDateTime;

const instant = (moment: Moment) =>
	moment instanceof Temporal.ZonedDateTime ? moment.toInstant() : moment;

/** How far `target` is from `from`, truncated to the minute. */
export function relativeParts(from: Moment, target: Moment): RelativeParts {
	const duration = instant(from).until(instant(target), {
		largestUnit: 'hour',
		smallestUnit: 'minute'
	});
	const hours = Math.abs(duration.hours);
	const minutes = Math.abs(duration.minutes);
	return { now: hours === 0 && minutes === 0, past: duration.sign < 0, hours, minutes };
}

/** The words for a day relative to today (`time.day` in src/lib/i18n/hr.ts). */
export interface DayWords {
	today: string;
	yesterday: string;
	daysAgo: (count: number) => string;
	date: (day: number, month: number) => string;
}

/** A past day in words, as "last seen" says it: today, yesterday, 3 days ago, then the date. */
export function formatPastDay(day: Temporal.PlainDate, today: Temporal.PlainDate, words: DayWords) {
	const days = day.until(today, { largestUnit: 'day' }).days;
	if (days <= 0) return words.today;
	if (days === 1) return words.yesterday;
	if (days < 7) return words.daysAgo(days);
	return words.date(day.day, day.month);
}

/** A relative time in words, such as "in 2 h 15 min", "5 min ago" or "now". */
export function formatRelative(parts: RelativeParts, words: RelativeWords): string {
	if (parts.now) return words.now;
	const span = [
		parts.hours > 0 ? words.hours(parts.hours) : '',
		parts.minutes > 0 ? words.minutes(parts.minutes) : ''
	]
		.filter(Boolean)
		.join(' ');
	return parts.past ? words.past(span) : words.future(span);
}
