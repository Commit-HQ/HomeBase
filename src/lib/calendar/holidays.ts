// Croatian public holidays (docs/calendar.md): article 1 of the Zakon o blagdanima, spomendanima i neradnim
// danima u Republici Hrvatskoj (NN 110/2019, 72/2025). All of them are days off; a holiday on a Sunday isn't
// moved (article 4). Memorial days (article 2) aren't shown. Dates only, so the zone never matters. The names
// are in src/lib/i18n/hr.ts (`calendar.holidays`); this gives ids.

export const holidayIds = [
	'newYear',
	'epiphany',
	'easter',
	'easterMonday',
	'corpusChristi',
	'labour',
	'statehood',
	'antifascist',
	'victory',
	'assumption',
	'allSaints',
	'remembrance',
	'christmas',
	'stStephen'
] as const;
export type HolidayId = (typeof holidayIds)[number];

/** The fixed ones, as month and day. */
const fixed: Array<[HolidayId, number, number]> = [
	['newYear', 1, 1],
	['epiphany', 1, 6],
	['labour', 5, 1],
	['statehood', 5, 30],
	['antifascist', 6, 22],
	['victory', 8, 5],
	['assumption', 8, 15],
	['allSaints', 11, 1],
	['remembrance', 11, 18],
	['christmas', 12, 25],
	['stStephen', 12, 26]
];

/**
 * Easter Sunday of a Gregorian year: the anonymous algorithm (Meeus/Jones/Butcher), integers only. Checked
 * against Gauss's formula as PTB publishes it for 1900–2200 and against published tables for 2026–2036.
 */
export function easter(year: number): Temporal.PlainDate {
	const a = year % 19;
	const b = Math.floor(year / 100);
	const c = year % 100;
	const d = Math.floor(b / 4);
	const e = b % 4;
	const f = Math.floor((b + 8) / 25);
	const g = Math.floor((b - f + 1) / 3);
	const h = (19 * a + b - d - g + 15) % 30;
	const i = Math.floor(c / 4);
	const k = c % 4;
	const l = (32 + 2 * e + 2 * i - h - k) % 7;
	const m = Math.floor((a + 11 * h + 22 * l) / 451);
	const month = Math.floor((h + l - 7 * m + 114) / 31);
	const day = ((h + l - 7 * m + 114) % 31) + 1;
	return Temporal.PlainDate.from({ year, month, day }, { overflow: 'reject' });
}

/** A year's holidays, in date order. */
export function holidays(year: number): Array<{ date: Temporal.PlainDate; id: HolidayId }> {
	const sunday = easter(year);
	const all = [
		...fixed.map(([id, month, day]) => ({
			id,
			date: Temporal.PlainDate.from({ year, month, day }, { overflow: 'reject' })
		})),
		{ id: 'easter' as const, date: sunday },
		{ id: 'easterMonday' as const, date: sunday.add({ days: 1 }) },
		{ id: 'corpusChristi' as const, date: sunday.add({ days: 60 }) }
	];
	// Stable, so on a shared date (Corpus Christi on 30 May or 22 June) the fixed holiday comes first.
	return all.sort((a, b) => Temporal.PlainDate.compare(a.date, b.date));
}

const byYear = new Map<number, Map<string, HolidayId[]>>();

/** The holidays on a date: usually none, at most two (Corpus Christi can share a day). */
export function holidaysOn(date: Temporal.PlainDate): HolidayId[] {
	let year = byYear.get(date.year);
	if (!year) {
		year = new Map();
		for (const { date: day, id } of holidays(date.year)) {
			const key = day.toString();
			year.set(key, [...(year.get(key) ?? []), id]);
		}
		byYear.set(date.year, year);
	}
	return year.get(date.toString()) ?? [];
}
