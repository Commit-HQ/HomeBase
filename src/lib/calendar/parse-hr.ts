// The quick entry's Croatian: its words, and the patterns they make (docs/calendar.md). Matching is on folded text,
// so "cetvrtak", "veceras" and "ozujka" work without their diacritics.

import { zoned } from '#lib/time';
import type { Nth, Weekday } from './recurrence.ts';
import {
	fold,
	resolveSpec,
	type DateFact,
	type DateSpec,
	type Grammar,
	type Matcher,
	type Part,
	type RawTime,
	type Reader,
	type RepeatFact
} from './parse-reader.ts';

type DayForm = 'name' | 'habit';
const weekdayWords: Record<string, [Weekday, DayForm]> = {};
for (const [day, names, habits] of [
	[1, ['ponedjeljak', 'ponedjeljka', 'pon'], ['ponedjeljkom', 'ponedjeljcima']],
	[2, ['utorak', 'utorka', 'uto'], ['utorkom', 'utorcima']],
	[3, ['srijeda', 'srijedu', 'srijede', 'sri'], ['srijedom', 'srijedama']],
	[4, ['cetvrtak', 'cetvrtka', 'cet'], ['cetvrtkom', 'cetvrtcima']],
	// "pet" is always the number 5.
	[5, ['petak', 'petka'], ['petkom', 'petcima']],
	[6, ['subota', 'subotu', 'subote', 'sub'], ['subotom', 'subotama']],
	[7, ['nedjelja', 'nedjelju', 'nedjelje', 'ned'], ['nedjeljom', 'nedjeljama']]
] as Array<[Weekday, string[], string[]]>) {
	for (const name of names) weekdayWords[name] = [day, 'name'];
	for (const habit of habits) weekdayWords[habit] = [day, 'habit'];
}

const monthWords: Record<string, number> = {};
for (const [month, forms] of [
	'sijecanj sijecnja sijecnju',
	'veljaca veljace veljaci',
	'ozujak ozujka ozujku',
	'travanj travnja travnju',
	'svibanj svibnja svibnju',
	'lipanj lipnja lipnju',
	'srpanj srpnja srpnju',
	'kolovoz kolovoza kolovozu',
	'rujan rujna rujnu',
	'listopad listopada listopadu',
	'studeni studenoga studenog studenom',
	'prosinac prosinca prosincu'
].entries())
	for (const form of forms.split(' ')) monthWords[form] = month + 1;

const numberWords: Record<string, number> = {
	jedan: 1,
	jedna: 1,
	jednu: 1,
	dva: 2,
	dvije: 2,
	tri: 3,
	cetiri: 4,
	pet: 5,
	sest: 6,
	sedam: 7,
	osam: 8,
	devet: 9,
	deset: 10,
	jedanaest: 11,
	dvanaest: 12
};

const partWords: Record<string, Part> = {
	ujutro: 'morning',
	ujutru: 'morning',
	jutros: 'morning',
	prijepodne: 'forenoon',
	popodne: 'afternoon',
	poslijepodne: 'afternoon',
	navecer: 'evening',
	uvecer: 'evening',
	nocu: 'night'
};

const every = ['svaki', 'svakog', 'svakoga', 'svaku', 'svake', 'svakim', 'svaka'];
const thisWords = ['ovaj', 'ove', 'ovu', 'ovog', 'ovoga', 'ovo'];
const isNextWord = (word: string) => /^(sljede|slijede|idu)c(i|a|u|e|eg|ega)$/.test(word);
const ordinalStems: Record<string, Nth> = {
	prv: 1,
	drug: 2,
	trec: 3,
	cetvrt: 4,
	zadnj: -1,
	posljednj: -1
};
/** Words that, at either end of what's left, belong to nothing (docs/calendar.md). */
const connectors = new Set(['u', 'na', 'od', 'do', 'za', 's', 'sa', 'i', 'te', ',', '-', ':']);
/** A name after these stays in the title: "rođendan kod Luke", "poklon za Emu". */
const notMemberAfter = new Set(['kod', 'za', 'od']);

/** The forms of a member's name in the cases a sentence uses, folded. */
function nameForms(name: string): string[] {
	const base = fold(name.trim());
	if (!/^\p{L}+$/u.test(base) || base.length < 2) return [base];
	const stem = base.slice(0, -1);
	if (base.endsWith('a')) return ['a', 'e', 'i', 'u', 'om', 'o'].map((ending) => stem + ending);
	if (base.endsWith('o')) return ['o', 'a', 'u', 'om', 'e'].map((ending) => stem + ending);
	if (/[aeiou]$/.test(base)) return [base];
	return [base, base + 'a', base + 'u', base + 'om', base + 'e'];
}

function matchers(reader: Reader): Matcher[] {
	const { source, now, today, family, tokens, found, hasDate, hasTime } = reader;
	const { at, is, punct, gluedPunct, match, memberAt } = reader;
	const { nextWeekday, thisWeekday, nextWeeksDay, deadlineWeekday, specFact, dayOfMonth } = reader;
	const { setDate, setTime, setDeadline, setRepeat, setLead, setMidnight } = reader;
	const { members, guesses } = found;

	function numberAt(j: number, words: boolean) {
		const token = at(j);
		if (token?.type === 'num' && token.text.length <= 3)
			return { value: Number(token.text), end: j + 1, digits: token.text };
		if (words && token?.type === 'word' && numberWords[token.text] !== undefined)
			return { value: numberWords[token.text]!, end: j + 1, digits: null };
		return null;
	}

	function weekdayAt(j: number, form?: DayForm) {
		const token = at(j);
		const found = token?.type === 'word' ? weekdayWords[token.text] : undefined;
		if (!found || (form && found[1] !== form)) return null;
		return { day: found[0], form: found[1], end: j + 1 };
	}

	/** Weekdays joined by "i" or ",": "utorkom i četvrtkom". */
	function weekdayListAt(j: number, form?: DayForm) {
		const first = weekdayAt(j, form);
		if (!first) return null;
		const days = new Set<Weekday>([first.day]);
		let end = first.end;
		for (;;) {
			if (!(is(end, 'i') || punct(end, ','))) break;
			const next = weekdayAt(end + 1, form);
			if (!next) break;
			days.add(next.day);
			end = next.end;
		}
		return { days: [...days].sort((a, b) => a - b), end };
	}

	function ordinalAt(j: number) {
		const token = at(j);
		if (token?.type !== 'word') return null;
		const match = /^(prv|drug|trec|cetvrt|zadnj|posljednj)(i|a|u|e|og|oga|eg|ega|oj)$/.exec(
			token.text
		);
		return match ? { nth: ordinalStems[match[1]!]!, end: j + 1 } : null;
	}

	/**
	 * A time at `j`. `mode`: after "u", "od" or "do" any form, number words too ("u pet", "u pola osam");
	 * right after a day, bare digits too ("sub 10"); anywhere else only a marked time ("17h", "17:30", "17.30",
	 * "17 sati").
	 */
	function clockAt(
		j: number,
		mode: 'u' | 'adjacent' | 'marked'
	): { raw: RawTime; end: number } | null {
		const ok = (hour: number, minute: number, exact: boolean, end: number) =>
			hour <= 23 && minute <= 59 ? { raw: { hour, minute, exact }, end } : null;
		if (is(j, 'podne')) return ok(12, 0, true, j + 1);
		if (is(j, 'pola') && mode !== 'marked') {
			const number = numberAt(j + 1, true);
			if (!number || number.value < 1 || number.value > 12) return null;
			// "pola 5" is 4:30, which rule 1 then makes 16:30; "pola 1" is 12:30.
			return ok(number.value === 1 ? 12 : number.value - 1, 30, false, number.end);
		}
		const number = numberAt(j, mode === 'u');
		if (!number) return null;
		const zero = number.digits !== null && number.digits.length === 2 && number.digits[0] === '0';
		const next = at(number.end);
		const minutesAt = (k: number) => {
			const token = at(k);
			return token?.type === 'num' && token.glued && token.text.length === 2
				? Number(token.text)
				: null;
		};
		if (number.digits !== null && gluedPunct(number.end, ':')) {
			const minute = minutesAt(number.end + 1);
			return minute === null ? null : ok(number.value, minute, zero, number.end + 2);
		}
		if (number.digits !== null && gluedPunct(number.end, '.')) {
			// Two digits after the dot and no dot after them: a time ("17.30"); otherwise a date (rule 3).
			const minute = minutesAt(number.end + 1);
			if (minute === null || gluedPunct(number.end + 2, '.')) return null;
			return ok(number.value, minute, zero, number.end + 2);
		}
		if (next?.type === 'word' && next.text === 'h') {
			const minute = next.glued ? minutesAt(number.end + 1) : null;
			return minute === null
				? ok(number.value, 0, zero, number.end + 1)
				: ok(number.value, minute, zero, number.end + 2);
		}
		if (is(number.end, 'sati', 'sata', 'sat')) return ok(number.value, 0, zero, number.end + 1);
		if (mode === 'marked' || number.digits?.length === 3) return null;
		if (is(number.end, 'i')) {
			if (is(number.end + 1, 'pol')) return ok(number.value, 30, zero, number.end + 2);
			const minute = at(number.end + 1);
			if (minute?.type === 'num' && minute.text.length === 2)
				return ok(number.value, Number(minute.text), zero, number.end + 2);
		}
		if (mode === 'adjacent' && number.digits === null) return null;
		return ok(number.value, 0, zero, number.end);
	}

	/** "15.1.", "15. 1. 2027", "17.3", "15.1.27", "3. ožujka", "20 prosinca 2027". */
	function dateSpecAt(j: number): { spec: DateSpec; end: number } | null {
		const dayToken = at(j);
		if (dayToken?.type !== 'num' || dayToken.text.length > 2) return null;
		const day = Number(dayToken.text);
		if (day < 1 || day > 31) return null;
		const dot = gluedPunct(j + 1, '.');
		const monthName = at(dot ? j + 2 : j + 1);
		if (monthName?.type === 'word' && monthWords[monthName.text]) {
			let end = (dot ? j + 2 : j + 1) + 1;
			let year: number | null = null;
			const yearToken = at(end);
			if (yearToken?.type === 'num' && yearToken.text.length === 4) {
				year = Number(yearToken.text);
				end++;
				if (gluedPunct(end, '.')) end++;
			}
			return { spec: { day, month: monthWords[monthName.text]!, year }, end };
		}
		if (!dot) return null;
		const monthToken = at(j + 2);
		if (monthToken?.type !== 'num' || monthToken.text.length > 2) return null;
		const month = Number(monthToken.text);
		if (month < 1 || month > 12) return null;
		const trailing = gluedPunct(j + 3, '.');
		if (!trailing && (!monthToken.glued || monthToken.text.length === 2)) return null;
		let end = trailing ? j + 4 : j + 3;
		let year: number | null = null;
		const yearToken = at(end);
		if (
			trailing &&
			yearToken?.type === 'num' &&
			(yearToken.text.length === 4 || (yearToken.text.length === 2 && yearToken.glued))
		) {
			year = yearToken.text.length === 4 ? Number(yearToken.text) : 2000 + Number(yearToken.text);
			end++;
			if (gluedPunct(end, '.')) end++;
		}
		return { spec: { day, month, year }, end };
	}

	/** "15." on its own: a day of the month. */
	function dayOnlyAt(j: number) {
		const token = at(j);
		if (token?.type !== 'num' || token.text.length > 2 || !gluedPunct(j + 1, '.')) return null;
		const next = at(j + 2);
		if (next?.type === 'num' && next.glued) return null;
		const day = Number(token.text);
		return day >= 1 && day <= 31 ? { day, end: j + 2 } : null;
	}

	/** A day as a range's start or end: a date, a weekday or a word such as "sutra". */
	function dateLikeAt(j: number) {
		const spec = dateSpecAt(j);
		if (spec) return { end: spec.end, spec: spec.spec };
		const weekday = weekdayAt(j, 'name');
		if (weekday) return { end: weekday.end, weekday: weekday.day };
		const relative = relativeDayAt(j);
		if (relative) return { end: j + 1, date: relative };
		return null;
	}

	function relativeDayAt(j: number) {
		if (is(j, 'danas', 'veceras')) return today;
		if (is(j, 'sutra')) return today.add({ days: 1 });
		if (is(j, 'prekosutra', 'preksutra')) return today.add({ days: 2 });
		return null;
	}

	return [
		// "prvi korak: …" takes the rest of the line.
		(i) => {
			if (!is(i, 'prvi') || !is(i + 1, 'korak')) return null;
			const rest = at(i + 2)?.text === ':' ? i + 3 : i + 2;
			return match(tokens.length, 'firstStep', () => {
				if (found.firstStep !== null) return 'conflict';
				const from = at(rest)?.start ?? source.length;
				found.firstStep = source.slice(from).trim() || null;
				return 'ok';
			});
		},

		// ── Repeating ──
		(i) => {
			const starts = is(i, ...every);
			const j = starts ? i + 1 : i;
			// "(svaki) zadnji dan u mjesecu", "svakog zadnjeg dana u mjesecu": day 31, which is every month's
			// last day.
			const ordinal = ordinalAt(j);
			if (ordinal?.nth === -1 && is(j + 1, 'dan', 'dana') && is(j + 2, 'u') && is(j + 3, 'mjesecu'))
				return match(j + 4, 'repeat', () => setRepeat({ freq: 'monthly', day: 31 }), true);
			// "(svaki) drugi utorak u mjesecu": "u mjesecu" wins over "every other Tuesday" (rule 9).
			if (ordinal) {
				const weekday = weekdayAt(ordinal.end);
				if (weekday && is(weekday.end, 'u') && is(weekday.end + 1, 'mjesecu'))
					return match(
						weekday.end + 2,
						'repeat',
						() => setRepeat({ freq: 'monthly', nth: ordinal.nth, weekday: weekday.day }),
						true
					);
			}
			// "(svakog) 1. u mjesecu".
			const dayOnly = dayOnlyAt(j);
			if (dayOnly && is(dayOnly.end, 'u') && is(dayOnly.end + 1, 'mjesecu'))
				return match(
					dayOnly.end + 2,
					'repeat',
					() => setRepeat({ freq: 'monthly', day: dayOnly.day }),
					true
				);
			if (!starts) return null;
			// "svakog 30.": a day of the month alone, not a date ("svakog 3. 5.") nor an ordinal ("svaki 2.
			// tjedan", "svaki 2. utorak"), which stay unread.
			const unit = (k: number) =>
				weekdayAt(k) !== null ||
				is(k, 'dan', 'dana', 'tjedan', 'tjedna', 'mjesec', 'mjeseca', 'godine', 'godinu', 'vikend');
			if (dayOnly && !dateSpecAt(j) && !unit(dayOnly.end))
				return match(
					dayOnly.end,
					'repeat',
					() => setRepeat({ freq: 'monthly', day: dayOnly.day }),
					true
				);
			if (is(j, 'dan'))
				return match(j + 1, 'repeat', () => setRepeat({ freq: 'daily', interval: 1 }), true);
			if (is(j, 'radni') && is(j + 1, 'dan'))
				return match(
					j + 2,
					'repeat',
					() => setRepeat({ freq: 'weekly', interval: 1, days: [1, 2, 3, 4, 5] }),
					true
				);
			if (is(j, 'vikend'))
				return match(
					j + 1,
					'repeat',
					() => setRepeat({ freq: 'weekly', interval: 1, days: [6, 7] }),
					true
				);
			if (is(j, 'mjesec', 'mjeseca')) {
				const day = dayOnlyAt(j + 1);
				return match(
					day ? day.end : j + 1,
					'repeat',
					() => setRepeat({ freq: 'monthly', day: day?.day ?? null }),
					true
				);
			}
			if (is(j, 'godine', 'godinu'))
				return match(j + 1, 'repeat', () => setRepeat({ freq: 'yearly' }), true);
			// "svaki (drugi | 2 | dva) tjedan/tjedna (u) petak".
			const step =
				ordinal && ordinal.nth > 1 ? { value: ordinal.nth, end: ordinal.end } : numberAt(j, true);
			const weekAt = is(j, 'tjedan', 'tjedna')
				? j
				: step && is(step.end, 'tjedan', 'tjedna')
					? step.end
					: -1;
			if (weekAt >= 0) {
				const n = weekAt === j ? 1 : step!.value;
				if (n < 1 || n > 99) return null;
				const daysFrom =
					is(weekAt + 1, 'u', 'na') && weekdayAt(weekAt + 2) ? weekAt + 2 : weekAt + 1;
				const days = weekdayListAt(daysFrom);
				return match(
					days ? days.end : weekAt + 1,
					'repeat',
					() => setRepeat({ freq: 'weekly', interval: n, days: days?.days ?? null }, n),
					true
				);
			}
			// "svaki drugi utorak": every two weeks.
			if (ordinal && ordinal.nth > 1) {
				const days = weekdayListAt(ordinal.end);
				if (days)
					return match(
						days.end,
						'repeat',
						() =>
							setRepeat({ freq: 'weekly', interval: ordinal.nth, days: days.days }, ordinal.nth),
						true
					);
			}
			const days = weekdayListAt(j);
			if (days)
				return match(
					days.end,
					'repeat',
					() => setRepeat({ freq: 'weekly', interval: 1, days: days.days }),
					true
				);
			return null;
		},
		(i) => {
			if (is(i, 'svakodnevno'))
				return match(i + 1, 'repeat', () => setRepeat({ freq: 'daily', interval: 1 }), true);
			if (is(i, 'tjedno'))
				return match(
					i + 1,
					'repeat',
					() => setRepeat({ freq: 'weekly', interval: 1, days: null }),
					true
				);
			if (is(i, 'mjesecno'))
				return match(i + 1, 'repeat', () => setRepeat({ freq: 'monthly', day: null }), true);
			if (is(i, 'godisnje'))
				return match(i + 1, 'repeat', () => setRepeat({ freq: 'yearly' }), true);
			if (is(i, 'vikendom'))
				return match(
					i + 1,
					'repeat',
					() => setRepeat({ freq: 'weekly', interval: 1, days: [6, 7] }),
					true
				);
			if (is(i, 'radnim') && is(i + 1, 'danom', 'danima'))
				return match(
					i + 2,
					'repeat',
					() => setRepeat({ freq: 'weekly', interval: 1, days: [1, 2, 3, 4, 5] }),
					true
				);
			const habits = weekdayListAt(i, 'habit');
			if (habits)
				return match(
					habits.end,
					'repeat',
					() => setRepeat({ freq: 'weekly', interval: 1, days: habits.days }),
					true
				);
			return null;
		},
		// "10 puta", after a repeat.
		(i) => {
			const number = numberAt(i, true);
			if (!number || !is(number.end, 'puta') || !found.repeat) return null;
			return match(number.end + 1, 'repeat', () => {
				if (found.count !== null || found.until !== null || number.value < 1 || number.value > 999)
					return 'conflict';
				found.count = number.value;
				return 'ok';
			});
		},

		// ── Ranges ──
		// "od 23.12. do 2.1.", "od petka u 18 do nedjelje u 16", "od sutra do nedjelje".
		(i) => {
			if (!is(i, 'od')) return null;
			const from = dateLikeAt(i + 1);
			if (!from) return null;
			let k = from.end;
			const fromTime = is(k, 'u') ? clockAt(k + 1, 'u') : null;
			if (fromTime) k = fromTime.end;
			if (!is(k, 'do')) return null;
			const to = dateLikeAt(k + 1);
			if (!to || to.date) return null;
			let end = to.end;
			const toTime = is(end, 'u') ? clockAt(end + 1, 'u') : null;
			if (toTime) end = toTime.end;
			return match(
				end,
				'date',
				() => {
					const start: DateFact | null = from.spec
						? specFact(from.spec)
						: from.weekday
							? nextWeekday(from.weekday)
							: { date: from.date!, guesses: [] };
					if (!start) return 'invalid';
					let last: Temporal.PlainDate | null;
					if (to.spec) last = resolveSpec(to.spec, start.date)?.date ?? null;
					else last = start.date.add({ days: (to.weekday! - start.date.dayOfWeek + 7) % 7 });
					if (!last) return 'invalid';
					if (hasDate() || (fromTime && hasTime())) return 'conflict';
					found.date = start;
					found.explicitDate = true;
					found.endDate = last;
					found.spanDays = !last.equals(start.date);
					if (fromTime) {
						found.time = fromTime.raw;
						found.endTime = toTime?.raw ?? null;
					}
					return 'ok';
				},
				true
			);
		},
		// "od 10 do 12", "10-12h", "17-18:30".
		(i) => {
			const withFrom = is(i, 'od');
			const start = clockAt(withFrom ? i + 1 : i, withFrom ? 'u' : 'adjacent');
			if (!start) return null;
			const k = start.end;
			if (!(punct(k, '-') || (withFrom && is(k, 'do')))) return null;
			const end = clockAt(k + 1, withFrom ? 'u' : 'marked');
			if (!end) return null;
			return match(end.end, 'time', () => setTime(start.raw, end.raw));
		},

		// ── Deadlines and the end of a repeat ──
		(i) => {
			const word = is(i, 'do') ? 'do' : is(i, 'rok') ? 'rok' : null;
			if (!word) return null;
			const j = i + 1;
			const spec = dateSpecAt(j);
			if (spec) {
				if (found.repeat && word === 'do')
					return match(spec.end, 'repeat', () => {
						if (found.until !== null || found.count !== null) return 'conflict';
						found.until = spec.spec;
						return 'ok';
					});
				return match(spec.end, 'date', () => setDeadline(specFact(spec.spec)), true);
			}
			const dayOnly = dayOnlyAt(j);
			if (dayOnly)
				return match(dayOnly.end, 'date', () => {
					const current = found.repeat as RepeatFact | null;
					if (current?.freq === 'monthly' && 'day' in current && current.day === null) {
						// "svaki mjesec do 15. platiti vrtić": a monthly task on the 15th.
						found.repeat = { freq: 'monthly', day: dayOnly.day };
						found.kind = 'task';
						return 'ok';
					}
					if (current) return 'conflict';
					// "do 15.": the next 15th.
					return setDeadline(dayOfMonth(dayOnly.day));
				});
			const weekday = weekdayAt(j, 'name');
			if (weekday)
				return match(weekday.end, 'date', () => setDeadline(deadlineWeekday(weekday.day)), true);
			if (word === 'do' && is(j, 'kraja') && is(j + 1, 'tjedna'))
				return match(
					j + 2,
					'date',
					() => setDeadline({ date: today.add({ days: 7 - today.dayOfWeek }), guesses: [] }),
					true
				);
			if (word === 'do' && is(j, 'kraja') && is(j + 1, 'mjeseca'))
				return match(
					j + 2,
					'date',
					() => setDeadline({ date: today.with({ day: today.daysInMonth }), guesses: [] }),
					true
				);
			if (word === 'do' && is(j, 'ponoci'))
				return match(j + 1, 'date', () => setDeadline({ date: today, guesses: [] }), true);
			// "platiti do 15h": a task for today; a task has no time in v1, so "do 15h" stays in the title.
			const clock = word === 'do' ? clockAt(j, 'marked') : null;
			if (clock)
				return match(clock.end, 'kind', () => {
					if (found.kind === 'task') return 'keep';
					found.kind = 'task';
					guesses.add('deadlineTime');
					return 'keep';
				});
			return null;
		},

		// ── Relative: "za 2 sata", "za 3 dana", "za vikend" ──
		(i) => {
			if (!is(i, 'za')) return null;
			const j = i + 1;
			const shift = (duration: Temporal.DurationLike) => () => {
				if (hasDate() || hasTime()) return 'conflict' as const;
				found.exactMoment = zoned(today, now.toPlainTime()).add(duration).toPlainDateTime();
				return 'ok' as const;
			};
			const shiftDate = (duration: Temporal.DurationLike) => () =>
				setDate({ date: today.add(duration), guesses: [] }, false);
			if (is(j, 'pola') && is(j + 1, 'sata')) return match(j + 2, 'time', shift({ minutes: 30 }));
			if (is(j, 'sat'))
				return match(is(j + 1, 'vremena') ? j + 2 : j + 1, 'time', shift({ hours: 1 }));
			if (is(j, 'tjedan') && is(j + 1, 'dana'))
				return match(j + 2, 'date', shiftDate({ days: 7 }), true);
			if (is(j, 'mjesec') && is(j + 1, 'dana'))
				return match(j + 2, 'date', shiftDate({ months: 1 }), true);
			if (is(j, 'vikend'))
				return match(
					j + 1,
					'date',
					() => {
						const outcome = setDate(nextWeekday(6), false);
						if (outcome === 'ok') found.date = { date: found.date!.date, guesses: ['weekend'] };
						return outcome;
					},
					true
				);
			const number = numberAt(j, true);
			if (!number || number.value < 1) return null;
			const k = number.end;
			const n = number.value;
			if (is(k, 'sati', 'sata', 'sat', 'h')) return match(k + 1, 'time', shift({ hours: n }));
			if (is(k, 'min', 'minuta', 'minute', 'minutu'))
				return match(k + 1, 'time', shift({ minutes: n }));
			if (is(k, 'dana', 'dan')) return match(k + 1, 'date', shiftDate({ days: n }), true);
			if (is(k, 'tjedana', 'tjedna', 'tjedan'))
				return match(k + 1, 'date', shiftDate({ days: 7 * n }), true);
			if (is(k, 'mjeseci', 'mjeseca', 'mjesec'))
				return match(k + 1, 'date', shiftDate({ months: n }), true);
			return null;
		},

		// ── Days ──
		(i) => {
			const relative = relativeDayAt(i);
			if (relative)
				return match(
					i + 1,
					'date',
					() => {
						const outcome = setDate({ date: relative, guesses: [] });
						if (outcome === 'ok' && is(i, 'veceras')) found.part ??= 'evening';
						return outcome;
					},
					true
				);
			// "u petak", "petak", "u subotu".
			const prefixed = is(i, 'u', 'na') ? i + 1 : i;
			const weekday = weekdayAt(prefixed, 'name');
			if (weekday) return match(weekday.end, 'date', () => setDate(nextWeekday(weekday.day)), true);
			if (is(i, ...thisWords)) {
				const own = weekdayAt(i + 1, 'name');
				if (own) return match(own.end, 'date', () => setDate(thisWeekday(own.day)), true);
			}
			if (at(i)?.type === 'word' && isNextWord(at(i)!.text)) {
				const day = weekdayAt(i + 1, 'name');
				if (day)
					return match(
						day.end,
						'date',
						() => setDate({ date: nextWeeksDay(day.day), guesses: [] }),
						true
					);
				if (is(i + 1, 'vikend'))
					return match(i + 2, 'date', () => setDate({ date: nextWeeksDay(6), guesses: [] }), true);
				if (is(i + 1, 'tjedan')) {
					const dayAt = is(i + 2, 'u', 'na') && weekdayAt(i + 3, 'name') ? i + 3 : i + 2;
					const inWeek = weekdayAt(dayAt, 'name');
					return match(
						inWeek ? inWeek.end : i + 2,
						'date',
						() =>
							setDate(
								inWeek
									? { date: nextWeeksDay(inWeek.day), guesses: [] }
									: { date: nextWeeksDay(1), guesses: ['weekStart'] }
							),
						true
					);
				}
			}
			if (is(i, 'kraj', 'krajem') && is(i + 1, 'tjedna'))
				return match(
					i + 2,
					'date',
					() => setDate({ date: today.add({ days: 7 - today.dayOfWeek }), guesses: [] }),
					true
				);
			if (is(i, 'kraj', 'krajem') && is(i + 1, 'mjeseca'))
				return match(
					i + 2,
					'date',
					() => setDate({ date: today.with({ day: today.daysInMonth }), guesses: [] }),
					true
				);
			const spec = dateSpecAt(i);
			if (spec) return match(spec.end, 'date', () => setDate(specFact(spec.spec)), true);
			return null;
		},

		// ── Times ──
		(i) => {
			if (is(i, 'u') && is(i + 1, 'ponoc')) return match(i + 2, 'time', () => setMidnight());
			if (is(i, 'ponoc')) return match(i + 1, 'time', () => setMidnight());
			const clock = is(i, 'u') ? clockAt(i + 1, 'u') : null;
			if (clock) return match(clock.end, 'time', () => setTime(clock.raw));
			const marked = clockAt(i, i === found.dayEnd ? 'adjacent' : 'marked');
			if (marked) return match(marked.end, 'time', () => setTime(marked.raw));
			return null;
		},
		(i) => {
			const own = at(i)?.type === 'word' ? partWords[at(i)!.text] : undefined;
			if (!own) return null;
			return match(i + 1, 'time', () => {
				if (found.part !== null) return 'conflict';
				found.part = own;
				return 'ok';
			});
		},
		(i) => {
			const end = is(i, 'cijeli') && is(i + 1, 'dan') ? i + 2 : is(i, 'cjelodnevno') ? i + 1 : -1;
			if (end < 0) return null;
			return match(end, 'time', () => {
				found.allDay = true;
				return 'ok';
			});
		},

		// ── Who, how ──
		(i) => {
			if (is(i, 'vodi')) {
				const who = memberAt(i + 1);
				if (who) return match(i + 2, 'lead', () => setLead(who));
				return null;
			}
			const who = memberAt(i);
			if (
				who &&
				is(i + 1, 'vodi') &&
				!memberAt(i + 2) &&
				!notMemberAfter.has(at(i - 1)?.text ?? '')
			)
				return match(i + 2, 'lead', () => setLead(who));
			return null;
		},
		(i) => {
			if (notMemberAfter.has(at(i - 1)?.text ?? '')) return null;
			const first = memberAt(i);
			if (!first) return null;
			const found = [first];
			let end = i + 1;
			// "Tata i Mama", "Ema, Marko", but not into "…, Tata vodi".
			while ((is(end, 'i') || punct(end, ',')) && memberAt(end + 1) && !is(end + 2, 'vodi')) {
				found.push(memberAt(end + 1)!);
				end += 2;
			}
			return match(end, 'members', () => {
				for (const id of found) if (!members.includes(id)) members.push(id);
				return 'ok';
			});
		},
		(i) => {
			const end = is(i, 'svi')
				? is(i + 1, 'zajedno')
					? i + 2
					: i + 1
				: is(i, 'cijela', 'cijelu', 'cijeloj') && is(i + 1, 'obitelj', 'obitelji')
					? i + 2
					: is(i, 'obitelj')
						? i + 1
						: -1;
			if (end < 0 || !family.length) return null;
			return match(end, 'members', () => {
				for (const { id } of family) if (!members.includes(id)) members.push(id);
				return 'ok';
			});
		},
		(i) => {
			if (!is(i, 'put')) return null;
			const j = i + 1;
			const set = (minutes: number) => () => {
				if (found.travelMin !== null || minutes < 1 || minutes > 24 * 60)
					return 'conflict' as const;
				found.travelMin = minutes;
				return 'ok' as const;
			};
			if (is(j, 'pola') && is(j + 1, 'sata')) return match(j + 2, 'travelMin', set(30));
			if (is(j, 'sat')) return match(is(j + 1, 'vremena') ? j + 2 : j + 1, 'travelMin', set(60));
			const number = numberAt(j, true);
			if (!number) return null;
			if (is(number.end, 'min', 'minuta', 'minute', 'minutu'))
				return match(number.end + 1, 'travelMin', set(number.value));
			if (is(number.end, 'h', 'sat', 'sata', 'sati'))
				return match(number.end + 1, 'travelMin', set(number.value * 60));
			return null;
		},
		(i) => {
			const own = is(i, 'uporno', 'vazno') ? 'uporno' : is(i, 'tiho') ? 'tiho' : null;
			if (!own) return null;
			return match(i + 1, 'profile', () => {
				if (found.profile !== null) return 'conflict';
				found.profile = own;
				return 'ok';
			});
		}
	];
}

export const croatian: Grammar = {
	matchers,
	nameForms,
	leading: connectors,
	trailing: connectors
};
