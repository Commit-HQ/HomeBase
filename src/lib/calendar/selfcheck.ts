// The time checks /dijagnostika runs on a real phone (docs/calendar.md), and the tests run in Node: the
// phone's Temporal (native or the polyfill) and its time-zone data must give what the EU's rule gives, and the
// calendar's dates must be what published tables and hand-checked examples say. Each check names what it got
// and what it expected, so a failure on a phone can be read off the screen. Names are technical, as test names
// are; the words around them are in src/lib/i18n/hr.ts (`diagnostics.time`).

import { fromEpochMs, ZONE, zoned } from '#lib/time';
import { easter, holidays } from './holidays.ts';
import { monthMatrix } from './month.ts';
import { parse } from './parse.ts';
import { occurrences, readRepeat, type Repeat } from './recurrence.ts';
import { referenceOccurrences } from './reference.ts';

/** What a check is about, for the page to sum up by. */
export type CheckGroup = 'zone' | 'recurrence' | 'holidays' | 'grid' | 'parser';

export interface CheckResult {
	group: CheckGroup;
	name: string;
	ok: boolean;
	got: string;
	expected: string;
}

/**
 * Zagreb's clock changes 2026–2036 (docs/calendar.md): the last Sunday of March (23-hour day) and of
 * October (25 hours), at 01:00 UTC.
 */
export const transitions: Record<number, [string, string]> = {
	2026: ['2026-03-29', '2026-10-25'],
	2027: ['2027-03-28', '2027-10-31'],
	2028: ['2028-03-26', '2028-10-29'],
	2029: ['2029-03-25', '2029-10-28'],
	2030: ['2030-03-31', '2030-10-27'],
	2031: ['2031-03-30', '2031-10-26'],
	2032: ['2032-03-28', '2032-10-31'],
	2033: ['2033-03-27', '2033-10-30'],
	2034: ['2034-03-26', '2034-10-29'],
	2035: ['2035-03-25', '2035-10-28'],
	2036: ['2036-03-30', '2036-10-26']
};

/** Easter Sunday 2026–2036 as PTB's Osterfesttabelle and de.wikipedia "Osterdatum" publish it. */
export const easterTable: Record<number, string> = {
	2026: '2026-04-05',
	2027: '2027-03-28',
	2028: '2028-04-16',
	2029: '2029-04-01',
	2030: '2030-04-21',
	2031: '2031-04-13',
	2032: '2032-03-28',
	2033: '2033-04-17',
	2034: '2034-04-09',
	2035: '2035-03-25',
	2036: '2036-04-13'
};

const hourMs = 3_600_000;
const utcMs = (dateTime: Temporal.PlainDateTime) =>
	dateTime.toZonedDateTime('UTC').epochMilliseconds;

/** A year's summer time, as instants: from the last Sunday of March to that of October, both 01:00 UTC. */
function summer(year: number) {
	const lastSunday = (month: number) => {
		const last = Temporal.PlainDate.from({ year, month, day: 31 });
		return last.subtract({ days: last.dayOfWeek % 7 });
	};
	const at = (date: Temporal.PlainDate) => utcMs(date.toPlainDateTime({ hour: 1 }));
	return { start: at(lastSunday(3)), end: at(lastSunday(10)) };
}

const summers = new Map<number, { start: number; end: number }>();

/**
 * The instant of a local date and time in Zagreb by the EU's rule alone (CET, CEST from the last Sunday of
 * March to the last of October at 01:00 UTC), with `compatible`'s meaning: a skipped time moves an hour on, a
 * repeated one is the first. Arithmetic, no time-zone data: an oracle independent of the device's.
 */
export function euInstant(dateTime: Temporal.PlainDateTime): { instant: number; gap: boolean } {
	let range = summers.get(dateTime.year);
	if (!range) summers.set(dateTime.year, (range = summer(dateTime.year)));
	const wall = utcMs(dateTime);
	const inSummer = (instant: number) => instant >= range.start && instant < range.end;
	// Read as summer time (UTC+2) and as winter time (UTC+1): which readings are real? Both is the repeated
	// hour (the first, summer, counts); neither is the skipped one, read with the offset before the change.
	const asSummer = inSummer(wall - 2 * hourMs);
	const asWinter = !inSummer(wall - hourMs);
	return { instant: asSummer ? wall - 2 * hourMs : wall - hourMs, gap: !asSummer && !asWinter };
}

const iso = (ms: number) => Temporal.Instant.fromEpochMilliseconds(ms).toString();

/**
 * Every `step` minutes from 1 January of `from` to 31 December of `to` (and every 15 minutes on the days the
 * clocks change): `zoned` gives the EU rule's instant, and that instant reads back as the same wall clock,
 * except in the skipped hour, where it reads an hour later.
 */
export function zoneSweep(
	from: number,
	to: number,
	step = 15
): { count: number; failures: CheckResult[] } {
	const failures: CheckResult[] = [];
	const times = (minutes: number) =>
		Array.from({ length: (24 * 60) / minutes }, (_, i) =>
			Temporal.PlainTime.from({ hour: Math.floor((i * minutes) / 60), minute: (i * minutes) % 60 })
		);
	const sparse = times(step);
	const dense = times(15);
	const changeDays = new Set(
		Object.values(transitions)
			.flat()
			.flatMap((day) => [day, Temporal.PlainDate.from(day).add({ days: 1 }).toString()])
	);
	let count = 0;
	const last = Temporal.PlainDate.from({ year: to, month: 12, day: 31 });
	for (
		let date = Temporal.PlainDate.from({ year: from, month: 1, day: 1 });
		Temporal.PlainDate.compare(date, last) <= 0;
		date = date.add({ days: 1 })
	) {
		for (const time of changeDays.has(date.toString()) ? dense : sparse) {
			count++;
			const wall = date.toPlainDateTime(time);
			const instant = zoned(date, time).epochMilliseconds;
			const expected = euInstant(wall);
			const back = fromEpochMs(instant).toPlainDateTime();
			const backOk = back.equals(expected.gap ? wall.add({ hours: 1 }) : wall);
			if (instant !== expected.instant || !backOk)
				failures.push({
					group: 'zone',
					name: `zoned ${wall.toString()}`,
					ok: false,
					got: `${iso(instant)} → ${back.toString()}`,
					expected: `${iso(expected.instant)} → ${expected.gap ? wall.add({ hours: 1 }) : wall}`
				});
			if (failures.length >= 20) return { count, failures };
		}
	}
	return { count, failures };
}

const check = (name: string, got: unknown, expected: unknown): Omit<CheckResult, 'group'> => ({
	name,
	ok: String(got) === String(expected),
	got: String(got),
	expected: String(expected)
});

/** A small, fixed sample of rules held against the day-by-day definition (the property tests do thousands). */
function recurrenceSample(): Array<Omit<CheckResult, 'group'>> {
	const out: Array<Omit<CheckResult, 'group'>> = [];
	// A fixed generator, so every phone checks the same rules.
	let seed = 20261217;
	const next = (n: number) => {
		seed = (seed * 1103515245 + 12345) % 2147483648;
		return seed % n;
	};
	for (let i = 0; i < 60; i++) {
		const year = 2026 + next(11);
		const month = 1 + next(12);
		const days = Temporal.PlainYearMonth.from({ year, month }).daysInMonth;
		const day = next(3) === 0 ? days : 1 + next(days);
		const start = Temporal.PlainDate.from({ year, month, day });
		const freq = (['daily', 'weekly', 'monthly', 'yearly'] as const)[next(4)]!;
		const interval = 1 + next(3);
		const end = next(3);
		const shape: Record<string, unknown> = {
			freq,
			interval,
			until: end === 1 ? start.add({ days: 30 + next(700) }).toString() : null,
			count: end === 2 ? 1 + next(40) : null
		};
		if (freq === 'weekly') {
			const set = new Set([start.dayOfWeek, 1 + next(7)]);
			shape.days = [...set].sort((a, b) => a - b);
		}
		if (freq === 'monthly') {
			const nth = Math.ceil(start.day / 7);
			shape.nth =
				next(2) === 0 ? null : start.day + 7 > start.daysInMonth ? -1 : nth <= 4 ? nth : null;
			// A start on the month's last day may repeat on a later day the month lacks.
			shape.day = shape.nth !== null ? null : day === days ? day + next(32 - day) : day;
		}
		if (freq === 'yearly') {
			shape.month = month;
			shape.day = day === days && month === 2 ? 28 + next(2) : day;
		}
		const rule = readRepeat(shape) as Repeat;
		const from = start.add({ days: next(400) });
		const to = from.add({ days: 42 + next(700) });
		const got = occurrences(rule, start, from, to).join(',');
		const expected = referenceOccurrences(rule, start, from, to).join(',');
		if (got !== expected)
			out.push({
				name: `sample ${JSON.stringify(shape)} from ${start}`,
				ok: false,
				got,
				expected
			});
	}
	return out.length
		? out
		: [{ name: 'sample of 60 rules = definition', ok: true, got: '60', expected: '60' }];
}

/**
 * Every check but the sweep, which takes longer and runs on its own (`zoneSweep`). `year` is the current year,
 * for its holidays.
 */
export function selfCheck(year: number): CheckResult[] {
	const out: CheckResult[] = [];
	let group: CheckGroup = 'zone';
	const push = (...results: Array<Omit<CheckResult, 'group'>>) =>
		out.push(...results.map((result) => ({ ...result, group })));
	// 1. The clock changes, from the device's time-zone data.
	for (const [y, [spring, autumn]] of Object.entries(transitions)) {
		const first = Temporal.ZonedDateTime.from({
			year: Number(y),
			month: 1,
			day: 1,
			timeZone: ZONE
		});
		const a = first.getTimeZoneTransition('next');
		const b = a?.getTimeZoneTransition('next');
		push(
			check(`transitions ${y}`, `${a?.toPlainDate()} ${b?.toPlainDate()}`, `${spring} ${autumn}`)
		);
		push(
			check(
				`hoursInDay ${spring} ${autumn}`,
				`${zoned(spring, '12:00').hoursInDay}/${zoned(autumn, '12:00').hoursInDay}`,
				'23/25'
			)
		);
	}
	// 2. The clock changes' examples.
	const utc = (zdt: Temporal.ZonedDateTime) => zdt.toInstant().toString();
	push(
		check(
			'gap 2027-03-28 02:30',
			zoned('2027-03-28', '02:30').toString(),
			'2027-03-28T03:30:00+02:00[Europe/Zagreb]'
		)
	);
	push(check('fold 2027-10-31 02:30', utc(zoned('2027-10-31', '02:30')), '2027-10-31T00:30:00Z'));
	push(
		check(
			'hour before 2027-03-28 03:30',
			zoned('2027-03-28', '03:30').subtract({ minutes: 60 }).toPlainTime().toString(),
			'01:30:00'
		)
	);
	push(
		check(
			'hour before 2027-10-31 03:30',
			utc(zoned('2027-10-31', '03:30').subtract({ minutes: 60 })),
			'2027-10-31T01:30:00Z'
		)
	);
	push(
		check(
			'evening before 2027-03-28',
			utc(zoned(Temporal.PlainDate.from('2027-03-28').subtract({ days: 1 }), '20:00')),
			'2027-03-27T19:00:00Z'
		)
	);
	push(
		check('evening before 2027-10-31', utc(zoned('2027-10-30', '20:00')), '2027-10-30T18:00:00Z')
	);
	group = 'recurrence';
	// 3. Repeats: the month's last day, the 30th begun in February, 29 February, the last Friday, the second
	// Tuesday, and a sample.
	const monthly31 = readRepeat({ freq: 'monthly', day: 31 }) as Repeat;
	push(
		check(
			'monthly day 31 from 2027-01-31',
			occurrences(monthly31, '2027-01-31', '2027-01-01', '2027-07-31').join(' '),
			'2027-01-31 2027-02-28 2027-03-31 2027-04-30 2027-05-31 2027-06-30 2027-07-31'
		)
	);
	const monthly30 = readRepeat({ freq: 'monthly', day: 30 }) as Repeat;
	push(
		check(
			'monthly day 30 from 2027-02-28',
			occurrences(monthly30, '2027-02-28', '2027-01-01', '2027-05-31').join(' '),
			'2027-02-28 2027-03-30 2027-04-30 2027-05-30'
		)
	);
	const yearly = readRepeat({ freq: 'yearly', month: 2, day: 29 }) as Repeat;
	push(
		check(
			'yearly 29 Feb from 2027-02-28',
			occurrences(yearly, '2027-02-28', '2027-01-01', '2033-12-31').join(' '),
			'2027-02-28 2028-02-29 2029-02-28 2030-02-28 2031-02-28 2032-02-29 2033-02-28'
		)
	);
	push(
		check(
			'monthly last Friday',
			occurrences(
				readRepeat({ freq: 'monthly', nth: -1 }) as Repeat,
				'2026-12-25',
				'2026-12-01',
				'2027-03-31'
			).join(' '),
			'2026-12-25 2027-01-29 2027-02-26 2027-03-26'
		)
	);
	push(
		check(
			'monthly 2nd Tuesday',
			occurrences(
				readRepeat({ freq: 'monthly', nth: 2 }) as Repeat,
				'2027-01-12',
				'2027-01-01',
				'2027-04-30'
			).join(' '),
			'2027-01-12 2027-02-09 2027-03-09 2027-04-13'
		)
	);
	push(...recurrenceSample());
	group = 'holidays';
	// 4. Easter and Corpus Christi, and this year's holidays.
	for (const [y, date] of Object.entries(easterTable)) {
		const sunday = easter(Number(y));
		push(check(`easter ${y}`, `${sunday} ${sunday.dayOfWeek}`, `${date} 7`));
		push(check(`corpusChristi ${y}`, sunday.add({ days: 60 }).dayOfWeek, 4));
	}
	const these = holidays(year);
	push(check(`holidays ${year}`, these.length, 14));
	group = 'grid';
	// 5. Month grids.
	const today = Temporal.PlainDate.from('2026-12-17');
	push(check('month 2027-02', monthMatrix(2027, 2, today).weeks.length, 4));
	push(
		check(
			'month 2026-12',
			`${monthMatrix(2026, 12, today).weeks.length} ${monthMatrix(2026, 12, today).weeks[0]!.start}`,
			'5 2026-11-30'
		)
	);
	group = 'parser';
	// 6. The quick entry, as of Thursday 17 December 2026 at 14:45.
	const now = Temporal.PlainDateTime.from('2026-12-17T14:45');
	const family = [
		{ id: 'ema', name: 'Ema' },
		{ id: 'tata', name: 'Tata' }
	];
	const said = (text: string) => {
		const p = parse(text, now, family);
		return `${p.date} ${p.time ?? '—'} ${p.title} ${p.members.join(',')}`;
	};
	push(check('sutra 17h zubar Ema', said('sutra 17h zubar Ema'), '2026-12-18 17:00 Zubar ema'));
	push(
		check('u četvrtak 18:30 trening', said('u četvrtak 18:30 trening'), '2026-12-24 18:30 Trening ')
	);
	push(
		check(
			'prekosutra u pola 6 frizer',
			said('prekosutra u pola 6 frizer'),
			'2026-12-19 17:30 Frizer '
		)
	);
	push(check('31.12. u ponoć doček', said('31.12. u ponoć doček'), '2027-01-01 00:00 Doček '));
	push(
		check(
			'sutra 17h zubar Ema vodi Tata',
			said('sutra 17h zubar Ema vodi Tata'),
			'2026-12-18 17:00 Zubar ema'
		)
	);
	group = 'grid';
	// 7. Strict dates.
	let threw = false;
	try {
		Temporal.PlainDate.from('2027-02-31');
	} catch {
		threw = true;
	}
	push(check('PlainDate 2027-02-31 refused', threw, true));
	return out;
}
