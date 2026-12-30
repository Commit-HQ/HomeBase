// The quick entry's parser against docs/calendar.md's sentences, and its promises for any text: it
// never throws, the date is always real, the time is HH:MM or nothing, the parts it understood don't overlap,
// and the title is what's left.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { locales } from '#lib/i18n/locale.ts';
import { dstNote } from '#lib/time';
import { englishCases } from './parse-en.cases.ts';
import { cases, family, reference, type Case } from './parse.cases.ts';
import { fold, normalize, parse, parseUnsafe, type Guess, type Parsed } from './parse.ts';
import type { Repeat } from './recurrence.ts';

const guessNames = new Set<Guess>([
	'today',
	'tomorrow',
	'past',
	'pm',
	'partOfDay',
	'nextWeek',
	'weekStart',
	'weekend',
	'nextMonth',
	'nextYear',
	'earliest',
	'midnight',
	'deadlineTime',
	'invalidDate',
	'conflict'
]);

/**
 * The table's repeat column as JSON: `W/2[5]·do 2027-06-30`. `M` and `Y` repeat the date's day (and month);
 * `M=31` and `Y=2-29` name a day the date may be clamped from.
 */
function readRepeat(text: string, date: string): Repeat | null {
	if (!text) return null;
	const start = Temporal.PlainDate.from(date);
	const [rule, end] = text.split('·');
	const until = end?.startsWith('do ') ? end.slice(3) : null;
	const count = end?.startsWith('×') ? Number(end.slice(1)) : null;
	const base = { until, count };
	const weekly = /^W(?:\/(\d))?\[([\d,]+)\]$/.exec(rule!);
	if (weekly)
		return {
			freq: 'weekly',
			interval: Number(weekly[1] ?? 1),
			...base,
			days: weekly[2]!.split(',').map(Number) as never
		};
	if (rule === 'D') return { freq: 'daily', interval: 1, ...base };
	const yearly = /^Y(?:=(\d+)-(\d+))?$/.exec(rule!);
	if (yearly)
		return {
			freq: 'yearly',
			interval: 1,
			...base,
			month: Number(yearly[1] ?? start.month),
			day: Number(yearly[2] ?? start.day)
		};
	const nth = /^M#(-?\d)$/.exec(rule!);
	if (nth)
		return { freq: 'monthly', interval: 1, ...base, nth: Number(nth[1]) as never, day: null };
	const monthly = /^M(?:=(\d+))?$/.exec(rule!);
	if (monthly)
		return {
			freq: 'monthly',
			interval: 1,
			...base,
			nth: null,
			day: Number(monthly[1] ?? start.day)
		};
	throw new Error(`Unknown repeat ${text}`);
}

/** What a row of the table says the parser gives. */
function expected([, text, kind, when, time, repeat, who, title, other]: Case) {
	const [date, endDate = null] = when.split(' → ');
	const [start, end = null] = time === '—' ? [null] : time.split('–');
	const [people, led] = who.split(' · vodi ');
	const all = family.map(({ id }) => id);
	const notes = other ? other.split(', ') : [];
	const step = notes.find((note) => note.startsWith('prvi korak: '));
	return {
		text,
		parsed: {
			kind: kind === 'D' ? 'event' : 'task',
			title: title === '∅' ? '' : title,
			date: date!,
			endDate,
			time: start,
			endTime: end,
			repeat: readRepeat(repeat, date!),
			members: people === 'svi' ? all : people ? people.split(', ') : [],
			lead: led ?? null,
			travelMin: Number(notes.find((note) => note.startsWith('put '))?.slice(4)) || null,
			profile: notes.includes('uporno') ? 'uporno' : notes.includes('tiho') ? 'tiho' : null,
			firstStep: step ? step.slice('prvi korak: '.length) : null,
			guesses: notes.filter((note): note is Guess => guessNames.has(note as Guess)).sort()
		},
		dst: notes.includes('gap') ? 'gap' : notes.includes('fold') ? 'fold' : null
	};
}

const now = Temporal.PlainDateTime.from(reference);
const read = (text: string) => parse(text, now, family);

describe('the sentences of docs/calendar.md', () => {
	it('has at least 120 of them, each once', () => {
		expect(cases.length).toBeGreaterThanOrEqual(120);
		expect(new Set(cases.map(([n]) => n)).size).toBe(cases.length);
		expect(new Set(cases.map(([, text]) => text)).size).toBe(cases.length);
	});

	it.each(cases.map((row) => [row[0], row[1], row] as const))('%i: %s', (_, text, row) => {
		const want = expected(row);
		const got = read(text);
		const { spans: _spans, ...rest } = got;
		expect({ ...rest, guesses: [...rest.guesses].sort() }).toEqual(want.parsed);
		if (got.time) expect(dstNote(got.date, got.time)).toBe(want.dst);
	});
});

describe('the English sentences of docs/calendar.md', () => {
	it('has at least 120 of them, each once', () => {
		expect(englishCases.length).toBeGreaterThanOrEqual(120);
		expect(new Set(englishCases.map(([, text]) => text)).size).toBe(englishCases.length);
	});

	it.each(englishCases.map((row) => [row[0], row[1], row] as const))('%i: %s', (_, text, row) => {
		const { spans: _spans, ...rest } = parse(text, now, family, 'en');
		expect({ ...rest, guesses: [...rest.guesses].sort() }).toEqual(expected(row).parsed);
	});
});

describe('reading the text', () => {
	it('folds case and diacritics one character for one, so positions stay', () => {
		const text = 'ČETVRTAK Večeras OŽUJKA đak ŠŽ';
		expect(fold(text)).toBe('cetvrtak veceras ozujka dak sz');
		expect(fold(text)).toHaveLength(text.length);
		fc.assert(fc.property(fc.string({ maxLength: 60 }), (any) => fold(any).length === any.length));
	});

	it('normalises dashes, spaces and the punctuation after the last word, keeping a date’s dot', () => {
		expect(normalize('  od 10 – 12h   zubar,  Ema.  ')).toBe('od 10 - 12h zubar, Ema');
		expect(normalize('Ema!?')).toBe('Ema');
		expect(normalize('platiti do 15.')).toBe('platiti do 15.');
	});

	it('knows a member by a name that isn’t a word of the language, in its forms', () => {
		const ivan = [{ id: 'ivan', name: 'Ivan' }];
		for (const form of ['Ivan', 'Ivana', 'Ivanu', 'Ivanom'])
			expect(parse(`sutra ${form} zubar`, now, ivan).members).toEqual(['ivan']);
		// A name of its own wins over another's inflected form.
		const both = [
			{ id: 'ivan', name: 'Ivan' },
			{ id: 'ivana', name: 'Ivana' }
		];
		expect(parse('sutra Ivana zubar', now, both).members).toEqual(['ivana']);
	});

	it('lets the evening and the morning change what a bare hour means', () => {
		expect(read('sutra u 5 ujutro let').time).toBe('05:00');
		expect(read('sutra u 9 navečer').time).toBe('21:00');
		expect(read('sutra u 11 prijepodne').time).toBe('11:00');
	});

	it('ends a range after its start: 12 hours later, or past midnight', () => {
		expect(read('sutra od 10 do 9 smjena')).toMatchObject({ time: '10:00', endTime: '21:00' });
		expect(read('sutra od 23 do 1 smjena')).toMatchObject({
			date: '2026-12-18',
			endDate: '2026-12-19',
			time: '23:00',
			endTime: '01:00'
		});
	});

	it('starts a repeat on the first occurrence that hasn’t gone', () => {
		// The 29th–31st from February: February itself has one, on its last day, and the rule keeps the day.
		const february = Temporal.PlainDateTime.from('2027-02-10T10:00');
		const inFebruary = (text: string) => parse(text, february, family);
		for (const [text, day] of [
			['svaki mjesec 31. kirija', 31],
			['svaki mjesec 30. kirija', 30],
			['svakog 30. kirija', 30],
			['svakog 29. u mjesecu kirija', 29],
			['zadnji dan u mjesecu kirija', 31],
			['svakog zadnjeg dana u mjesecu kirija', 31]
		] as const)
			expect(inFebruary(text), text).toMatchObject({
				title: 'Kirija',
				date: '2027-02-28',
				repeat: { freq: 'monthly', nth: null, day }
			});
		// In a leap February the 30th falls on the 29th; a day already gone this month starts next month.
		const leap = Temporal.PlainDateTime.from('2028-02-10T10:00');
		expect(parse('svaki mjesec 30. kirija', leap, family).date).toBe('2028-02-29');
		expect(parse('svaki mjesec 28. kirija', february, family).date).toBe('2027-02-28');
		expect(
			parse('svaki mjesec 15. kirija', Temporal.PlainDateTime.from('2027-02-16T10:00'), family).date
		).toBe('2027-03-15');
		// 29 February in a common year is the 28th, not four years away.
		expect(inFebruary('svake godine 29. 2. obljetnica')).toMatchObject({
			date: '2027-02-28',
			repeat: { freq: 'yearly', month: 2, day: 29 }
		});
		// Ordinals that aren't a day of the month stay unread rather than become one.
		expect(read('svaki 2. utorak plivanje').repeat).toBeNull();
		// All day starts today; a time that has gone starts tomorrow.
		expect(read('svaki dan šetnja')).toMatchObject({ date: '2026-12-17', guesses: [] });
		expect(read('svaki dan u 14 šetnja')).toMatchObject({
			date: '2026-12-18',
			guesses: ['tomorrow']
		});
	});
});

describe('any text', () => {
	const letters = 'abcčćdđefghijklmnoprsštuvzž ';
	const words = [
		'sutra',
		'danas',
		'u',
		'od',
		'do',
		'za',
		'svaki',
		'utorak',
		'petak',
		'pet',
		'17h',
		'17:30',
		'17.30',
		'15.1.',
		'31.2.',
		'pola',
		'i',
		'pol',
		'5',
		'12',
		'ponoć',
		'podne',
		'navečer',
		'vodi',
		'put',
		'min',
		'Ema',
		'Mama',
		'svi',
		'mjesec',
		'u mjesecu',
		'zadnji',
		'drugi',
		'tjedna',
		'puta',
		'prvi korak:',
		'rok',
		'kraja',
		'mjeseca',
		'tjedna',
		'vikend',
		'sljedeći',
		'tjedan',
		',',
		'-',
		'.',
		'dana',
		'sati',
		'godine',
		...(
			'tomorrow today tonight at from to by until every other second last first day days week month of ' +
			'the on in next this noon midnight half past quarter pm am 5pm 15th Jan May 15/1 31/2 2027 friday ' +
			'tuesdays and an hour hours travel drive leads with due times weekend morning night end . : / 10-12'
		).split(' ')
	];
	const text = fc.oneof(
		fc.string({ maxLength: 200, unit: 'grapheme' }),
		fc.string({ unit: fc.constantFrom(...letters), maxLength: 200 }),
		fc
			.array(fc.constantFrom(...words), { maxLength: 30 })
			.map((parts) => parts.join(' ').slice(0, 200))
	);
	const moment = fc
		.record({
			days: fc.integer({ min: 0, max: 11 * 366 }),
			minutes: fc.integer({ min: 0, max: 1439 })
		})
		.map(({ days, minutes }) =>
			Temporal.PlainDate.from('2026-01-01')
				.add({ days })
				.toPlainDateTime({ hour: Math.floor(minutes / 60), minute: minutes % 60 })
		);

	it('never throws, always gives a real date, HH:MM or nothing, spans apart, and the rest as the title', () => {
		fc.assert(
			fc.property(text, moment, fc.constantFrom(...locales), (input, today, language) => {
				const parsed: Parsed = parseUnsafe(input, today, family, language);
				expect(Temporal.PlainDate.from(parsed.date).toString()).toBe(parsed.date);
				for (const time of [parsed.time, parsed.endTime])
					if (time !== null) expect(time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
				const spans = [...parsed.spans].sort((a, b) => a.start - b.start);
				for (let i = 1; i < spans.length; i++)
					expect(spans[i]!.start).toBeGreaterThanOrEqual(spans[i - 1]!.end);
				// The title's words are all outside the spans, in order.
				const source = normalize(input);
				let rest = '';
				let at = 0;
				for (const span of spans) {
					rest += source.slice(at, span.start) + ' ';
					at = span.end;
				}
				rest = (rest + source.slice(at)).replace(/\s+/g, ' ');
				const title = parsed.title;
				if (title) expect(fold(rest)).toContain(fold(title).split(' ')[0]!);
				for (const word of title.split(' ')) expect(fold(rest)).toContain(fold(word));
			}),
			{ numRuns: 10_000 } // Text is cheap: ten times the other properties (it once took 12 175 to find "ᲀ").
		);
	});
});
