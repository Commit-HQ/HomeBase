// Time in HomeBase. The family lives in one zone, and everything stored is a local date
// (`YYYY-MM-DD`) and a local time (`HH:MM`) in it; an instant, such as a reminder's `due_at`, is computed from
// them here, the same way in the app and in the Durable Object. Temporal is native in the Worker, in Node 26,
// and in current Chrome and Safari; older phones get `temporal-polyfill` before the app starts
// (src/hooks.client.ts). So this module never touches `Temporal` while it loads, only when called.

/** The family's zone, the only one HomeBase knows. Also in the `meta` table of the Durable Object. */
export const ZONE = 'Europe/Zagreb';

/** Now, on the family's wall clock. */
export function now(): Temporal.ZonedDateTime {
	return Temporal.Now.zonedDateTimeISO(ZONE);
}

/** Today's date on the family's wall clock. */
export function today(): Temporal.PlainDate {
	return now().toPlainDate();
}

/**
 * The moment a local date and time name in the family's zone. `compatible` is the default, but it's the rule
 * reminders rely on, so it's written out: a time the spring change skips (02:30 on its night) moves an hour
 * later, to 03:30, and a time the autumn change repeats takes its first occurrence, still in summer time.
 */
export function zoned(
	date: Temporal.PlainDate | string,
	time: Temporal.PlainTime | string
): Temporal.ZonedDateTime {
	return Temporal.PlainDate.from(date)
		.toPlainDateTime(Temporal.PlainTime.from(time))
		.toZonedDateTime(ZONE, { disambiguation: 'compatible' });
}

/** The instant of a local date and time in the family's zone (`zoned`). */
export function toInstant(
	date: Temporal.PlainDate | string,
	time: Temporal.PlainTime | string
): Temporal.Instant {
	return zoned(date, time).toInstant();
}

/** The same as `toInstant`, in milliseconds since the epoch, as the server stores `due_at`. */
export function toEpochMs(
	date: Temporal.PlainDate | string,
	time: Temporal.PlainTime | string
): number {
	return zoned(date, time).epochMilliseconds;
}

/** An instant on the family's wall clock. */
export function fromEpochMs(ms: number): Temporal.ZonedDateTime {
	return Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(ZONE);
}

/**
 * What the night's clock change does to a local time (docs/calendar.md), for the quick entry to say before saving:
 * `gap` when the spring change skips it (02:30 becomes 03:30), `fold` when the autumn change repeats it (the
 * first one counts), otherwise null.
 */
export function dstNote(
	date: Temporal.PlainDate | string,
	time: Temporal.PlainTime | string
): 'gap' | 'fold' | null {
	const wall = Temporal.PlainDate.from(date).toPlainDateTime(Temporal.PlainTime.from(time));
	if (!zoned(date, time).toPlainDateTime().equals(wall)) return 'gap';
	const earlier = wall.toZonedDateTime(ZONE, { disambiguation: 'earlier' });
	const later = wall.toZonedDateTime(ZONE, { disambiguation: 'later' });
	return earlier.equals(later) ? null : 'fold';
}

export {
	formatPastDay,
	formatRelative,
	relativeParts,
	type DayWords,
	type RelativeParts,
	type RelativeWords
} from './relative.ts';
