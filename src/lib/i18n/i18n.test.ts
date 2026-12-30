// Both languages say everything, each in its own words, and a device gets the one it should.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from './en.ts';
import { hr } from './hr.ts';
import { localeFor } from './locale.ts';

/** Every text of a dictionary by its path; a sentence with values is made from numbers, or from names. */
function texts(words: unknown, path = ''): [string, string][] {
	if (typeof words === 'string') return [[path, words]];
	if (typeof words === 'function') {
		const make = words as (...values: unknown[]) => unknown;
		for (const values of [[3, 4, 5], ['x', 'y', 'z'], [['x', 'y']], ['x', ['y']]]) {
			try {
				const text = make(...values);
				if (typeof text === 'string' && !/undefined|NaN/.test(text)) return [[path, text]];
			} catch {
				// Not the kind of values it takes.
			}
		}
		throw new Error(`${path} says nothing`);
	}
	if (typeof words !== 'object' || words === null) return [];
	return Object.entries(words).flatMap(([key, value]) =>
		texts(value, path ? `${path}.${key}` : key)
	);
}

describe('the two languages', () => {
	it('say the same things, none left empty in one only', () => {
		const [croatian, english] = [texts(hr), texts(en)];
		expect(english.map(([path]) => path)).toEqual(croatian.map(([path]) => path));
		for (const [i, [path, text]] of english.entries())
			expect(text === '', path).toBe(croatian[i]![1] === '');
	});

	it('leave no Croatian in English, but the names of places', () => {
		for (const [path, text] of texts(en))
			expect(text.replace('Škabrnja', ''), path).not.toMatch(/[čćžšđ]/i);
	});

	it('count in English', () => {
		expect([1, 2, 3, 11, 12, 13, 21, 22, 23, 31].map(en.repeat.monthlyDay)).toEqual(
			['1st', '2nd', '3rd', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st'].map(
				(day) => `every month on the ${day}`
			)
		);
		expect([en.lists.learned(1), en.lists.learned(2)]).toEqual([
			'Learned from 1 trip.',
			'Learned from 2 trips.'
		]);
	});
});

describe('the language of a browser', () => {
	it('is the first it prefers that the app has, and English for the rest', () => {
		expect(localeFor(['hr-HR', 'en-US'])).toBe('hr');
		expect(localeFor(['en-GB', 'hr'])).toBe('en');
		expect(localeFor(['de-AT', 'hr', 'en'])).toBe('hr');
		expect(localeFor(['bs', 'en'])).toBe('hr');
		expect(localeFor(['de'])).toBe('en');
		expect(localeFor(['hr;q=0.9', ' en;q=0.8'])).toBe('hr');
		expect(localeFor([])).toBe('en');
	});
});

describe('the language of a device', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.resetModules();
	});

	/** Loads the app's words as a page would, with what the device keeps and prefers. */
	async function open(kept: Record<string, string>, languages: string[]) {
		const storage = new Map(Object.entries(kept));
		vi.resetModules();
		vi.stubGlobal('document', {});
		vi.stubGlobal('navigator', { languages });
		vi.stubGlobal('localStorage', {
			getItem: (key: string) => storage.get(key) ?? null,
			setItem: (key: string, value: string) => storage.set(key, value)
		});
		const { language } = await import('./index.ts');
		return { language, kept: storage.get('homebase:language') };
	}

	it('is the chosen one, whatever the browser prefers', async () => {
		expect(await open({ 'homebase:language': 'en' }, ['hr'])).toEqual({
			language: 'en',
			kept: 'en'
		});
		expect(await open({ 'homebase:language': 'hr' }, ['en'])).toEqual({
			language: 'hr',
			kept: 'hr'
		});
	});

	it('is the browser’s on a new device, and stays that', async () => {
		expect(await open({}, ['en-US'])).toEqual({ language: 'en', kept: 'en' });
		expect(await open({}, ['hr-HR'])).toEqual({ language: 'hr', kept: 'hr' });
		expect(await open({ 'homebase:language': 'xx' }, ['hr'])).toEqual({
			language: 'hr',
			kept: 'hr'
		});
	});

	it('stays Croatian on a phone in the family since before there was a choice', async () => {
		const session = JSON.stringify({ empty: false, signedIn: true });
		expect(await open({ 'homebase:session': session }, ['en-US'])).toEqual({
			language: 'hr',
			kept: 'hr'
		});
	});

	it('writes the screens’ dates, repeats and people in English', async () => {
		await open({ 'homebase:language': 'en' }, []);
		const { longDate, repeatText, shortDate, whenText } = await import('#lib/views/words.ts');
		const { stageText, namesOf } = await import('#lib/reminder-words.ts');
		const { instances } = await import('#lib/calendar');
		const { zoned } = await import('#lib/time');
		const { event, family } = await import('#lib/views/testing.ts');
		const today = Temporal.PlainDate.from('2026-12-17');
		const date = Temporal.PlainDate.from('2026-12-18');
		expect(shortDate(date, today)).toBe('18 Dec');
		expect(shortDate(Temporal.PlainDate.from('2028-01-15'), today)).toBe('15 Jan 2028');
		expect(longDate(date, today)).toBe('Friday, 18 December');
		expect(whenText(date, today)).toBe('Tomorrow · Friday, 18 December');
		const weekly = { freq: 'weekly', interval: 2, until: '2027-06-01', count: null, days: [2, 4] };
		expect(repeatText(weekly as never, '2026-12-22', today)).toBe(
			'Every 2 weeks on Tue, Thu · until 1 Jun'
		);
		const nth = { freq: 'monthly', interval: 1, until: null, count: null, nth: 2, day: null };
		expect(repeatText(nth as never, '2027-01-12', today)).toBe('Every month on the 2nd Tuesday');
		expect(namesOf(['tata', 'ana'], family)).toBe('Tata and Ana');
		const made = event('x', { startDate: '2026-12-18', startTime: '17:00', travelMin: 20 });
		const [instance] = instances([made], [], date, date);
		expect(stageText(instance!, zoned('2026-12-18', '16:20'))).toBe('leave in 20 min');
	});
});
