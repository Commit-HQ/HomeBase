// Croatian public holidays (docs/calendar.md): the table, 14 a year 2026–2036, Corpus Christi on Statehood
// Day in 2024, Easter on a Sunday 1583–4099, and the same Easter as Gauss's formula in PTB's form 1900–2200.

import { describe, expect, it } from 'vitest';
import { hr } from '#lib/i18n/hr.ts';
import { easterTable } from './selfcheck.ts';
import { easter, holidayIds, holidays, holidaysOn } from './holidays.ts';

/** Gauss's Easter formula as PTB publishes it (Lichtenberg's form): the day in March, past 31 into April. */
function gauss(year: number): Temporal.PlainDate {
	const k = Math.floor(year / 100);
	const m = 15 + Math.floor((3 * k + 3) / 4) - Math.floor((8 * k + 13) / 25);
	const s = 2 - Math.floor((3 * k + 3) / 4);
	const a = year % 19;
	const d = (19 * a + m) % 30;
	const r = Math.floor((d + Math.floor(a / 11)) / 29);
	const og = 21 + d - r;
	const sz = 7 - ((year + Math.floor(year / 4) + s) % 7);
	const oe = 7 - ((og - sz) % 7);
	const os = og + oe;
	return Temporal.PlainDate.from({ year, month: 3, day: 1 }).add({ days: os - 1 });
}

describe('Easter', () => {
	it('is the published date 2026–2036 (PTB, de.wikipedia)', () => {
		for (const [year, date] of Object.entries(easterTable))
			expect(easter(Number(year)).toString()).toBe(date);
	});

	it('is the same as Gauss’s formula in PTB’s form, 1900–2200', () => {
		for (let year = 1900; year <= 2200; year++)
			expect(easter(year).toString(), String(year)).toBe(gauss(year).toString());
	});

	it('is a Sunday between 22 March and 25 April, 1583–4099', () => {
		for (let year = 1583; year <= 4099; year++) {
			const date = easter(year);
			expect(date.dayOfWeek, String(year)).toBe(7);
			const inRange =
				Temporal.PlainDate.compare(date, { year, month: 3, day: 22 }) >= 0 &&
				Temporal.PlainDate.compare(date, { year, month: 4, day: 25 }) <= 0;
			expect(inRange, String(year)).toBe(true);
		}
	});
});

describe('holidays', () => {
	it('are the law’s 14, in date order, 2026–2036, Easter Monday a Monday and Corpus Christi a Thursday', () => {
		for (let year = 2026; year <= 2036; year++) {
			const list = holidays(year);
			expect(list).toHaveLength(14);
			expect(new Set(list.map(({ id }) => id))).toEqual(new Set(holidayIds));
			const sorted = [...list].sort((a, b) => Temporal.PlainDate.compare(a.date, b.date));
			expect(list).toEqual(sorted);
			const on = (id: string) => list.find((h) => h.id === id)!.date;
			expect(on('easter').dayOfWeek).toBe(7);
			expect(on('easterMonday').dayOfWeek).toBe(1);
			expect(on('corpusChristi').dayOfWeek).toBe(4);
			expect(list.every(({ date }) => date.year === year)).toBe(true);
		}
	});

	it('are on these dates in 2027', () => {
		expect(holidays(2027).map(({ date, id }) => `${date.toString().slice(5)} ${id}`)).toEqual([
			'01-01 newYear',
			'01-06 epiphany',
			'03-28 easter',
			'03-29 easterMonday',
			'05-01 labour',
			'05-27 corpusChristi',
			'05-30 statehood',
			'06-22 antifascist',
			'08-05 victory',
			'08-15 assumption',
			'11-01 allSaints',
			'11-18 remembrance',
			'12-25 christmas',
			'12-26 stStephen'
		]);
	});

	it('Easter Monday and Corpus Christi 2026–2036 as docs/calendar.md lists them', () => {
		const table: Record<number, [string, string]> = {
			2026: ['04-06', '06-04'],
			2027: ['03-29', '05-27'],
			2028: ['04-17', '06-15'],
			2029: ['04-02', '05-31'],
			2030: ['04-22', '06-20'],
			2031: ['04-14', '06-12'],
			2032: ['03-29', '05-27'],
			2033: ['04-18', '06-16'],
			2034: ['04-10', '06-08'],
			2035: ['03-26', '05-24'],
			2036: ['04-14', '06-12']
		};
		for (const [year, [monday, corpus]] of Object.entries(table)) {
			const list = holidays(Number(year));
			expect(list.find((h) => h.id === 'easterMonday')!.date.toString()).toBe(`${year}-${monday}`);
			expect(list.find((h) => h.id === 'corpusChristi')!.date.toString()).toBe(`${year}-${corpus}`);
		}
	});

	it('can share a day: Corpus Christi on Statehood Day in 2024, the fixed one first', () => {
		expect(holidaysOn(Temporal.PlainDate.from('2024-05-30'))).toEqual([
			'statehood',
			'corpusChristi'
		]);
		expect(holidaysOn(Temporal.PlainDate.from('2000-06-22'))).toEqual([
			'antifascist',
			'corpusChristi'
		]);
		expect(holidaysOn(Temporal.PlainDate.from('2027-05-30'))).toEqual(['statehood']);
		expect(holidaysOn(Temporal.PlainDate.from('2027-05-31'))).toEqual([]);
		// Not moved off a Sunday (article 4): 1 November 2026 is one.
		expect(Temporal.PlainDate.from('2026-11-01').dayOfWeek).toBe(7);
		expect(holidaysOn(Temporal.PlainDate.from('2026-11-01'))).toEqual(['allSaints']);
		expect(holidaysOn(Temporal.PlainDate.from('2026-11-02'))).toEqual([]);
	});

	it('leave out memorial days and Christmas Eve', () => {
		for (const day of [
			'2027-01-09',
			'2027-01-15',
			'2027-03-15',
			'2027-04-30',
			'2027-05-03',
			'2027-12-24',
			'2027-12-31'
		])
			expect(holidaysOn(Temporal.PlainDate.from(day)), day).toEqual([]);
	});

	it('have a name and a short name in hr.ts', () => {
		for (const id of holidayIds) {
			expect(hr.calendar.holidays[id].name.length).toBeGreaterThan(0);
			expect(hr.calendar.holidays[id].short.length).toBeLessThanOrEqual(
				hr.calendar.holidays[id].name.length
			);
		}
		expect(hr.calendar.holidays.statehood.name).toBe('Dan državnosti');
	});
});
