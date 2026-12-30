// The quick entry's English: its words, and the patterns they make (docs/calendar.md). The rules are the
// Croatian grammar's (parse-hr.ts), so a sentence means the same in both: "at 5" is the afternoon and says so,
// "Thursday" on a Thursday is a week away, "next Friday" is next calendar week's. Numeric dates are day first
// ("15/1"), as everywhere in the family's zone; "1/15" can only be the other way round and is read so.

import { zoned } from '#lib/time';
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
import type { Nth, Weekday } from './recurrence.ts';

const words = <T>(entries: Array<[T, string]>) => {
	const out = new Map<string, T>();
	for (const [value, forms] of entries) for (const form of forms.split(' ')) out.set(form, value);
	return out;
};

const weekdayWords = words<Weekday>([
	[1, 'monday mon'],
	[2, 'tuesday tue tues'],
	[3, 'wednesday wed weds'],
	[4, 'thursday thu thur thurs'],
	[5, 'friday fri'],
	[6, 'saturday sat'],
	[7, 'sunday sun']
]);
const habitWords = words<Weekday>([
	[1, 'mondays'],
	[2, 'tuesdays'],
	[3, 'wednesdays'],
	[4, 'thursdays'],
	[5, 'fridays'],
	[6, 'saturdays'],
	[7, 'sundays']
]);
const monthWords = words<number>([
	[1, 'january jan'],
	[2, 'february feb'],
	[3, 'march mar'],
	[4, 'april apr'],
	[5, 'may'],
	[6, 'june jun'],
	[7, 'july jul'],
	[8, 'august aug'],
	[9, 'september sep sept'],
	[10, 'october oct'],
	[11, 'november nov'],
	[12, 'december dec']
]);
const numberWords = words<number>([
	[1, 'one'],
	[2, 'two'],
	[3, 'three'],
	[4, 'four'],
	[5, 'five'],
	[6, 'six'],
	[7, 'seven'],
	[8, 'eight'],
	[9, 'nine'],
	[10, 'ten'],
	[11, 'eleven'],
	[12, 'twelve']
]);
const ordinalWords = words<Nth>([
	[1, 'first'],
	[2, 'second'],
	[3, 'third'],
	[4, 'fourth'],
	[-1, 'last']
]);
const partWords = words<Part>([
	['morning', 'morning'],
	['afternoon', 'afternoon'],
	['evening', 'evening night']
]);

const every = ['every', 'each'];
const minutes = ['min', 'mins', 'minute', 'minutes'];
const hours = ['h', 'hr', 'hrs', 'hour', 'hours'];
/** A name after these stays in the title: "present for Ema", "birthday at Luka's". */
const notMemberAfter = new Set(['for', 'from', 'at', 'of', 'to']);

const leading = new Set(['at', 'on', 'by', 'from', 'until', 'till', 'and', 'with', ',', '-', ':']);
const trailing = new Set([...leading, 'to', 'in', 'for', 'of', 'the', 'a', 'an']);

function matchers(reader: Reader): Matcher[] {
	const { source, now, today, family, tokens, found, hasDate, hasTime } = reader;
	const { at, is, punct, gluedPunct, match, memberAt } = reader;
	const { nextWeekday, thisWeekday, nextWeeksDay, deadlineWeekday, specFact, dayOfMonth } = reader;
	const { setDate, setTime, setDeadline, setRepeat, setLead, setMidnight } = reader;
	const { members, guesses } = found;

	const wordAt = (j: number) => (at(j)?.type === 'word' ? at(j)!.text : '');

	function numberAt(j: number) {
		const token = at(j);
		if (token?.type === 'num' && token.text.length <= 3)
			return { value: Number(token.text), end: j + 1, digits: token.text as string | null };
		const value = numberWords.get(wordAt(j));
		return value === undefined ? null : { value, end: j + 1, digits: null };
	}

	/** "Friday", "Fri", "Fri.". "Sun" before another word is the one in the sky: "sun cream". */
	function weekdayAt(j: number) {
		const day = weekdayWords.get(wordAt(j));
		if (!day) return null;
		if (is(j, 'sun') && !is(j - 1, 'on', 'next', 'this', 'by', 'until', 'till', 'and', ...every)) {
			const next = at(j + 1);
			if (next?.type === 'word' && !is(j + 1, 'at', 'from', 'noon')) return null;
		}
		return { day, end: j + 1 };
	}

	/** Weekdays joined by "and" or ",": "Tuesday and Thursday", "Mondays, Wednesdays and Fridays". */
	function weekdayListAt(j: number, habit = false) {
		const dayAt = (k: number) =>
			habitWords.get(wordAt(k)) ?? (habit ? undefined : weekdayAt(k)?.day);
		const first = dayAt(j);
		if (!first) return null;
		const days = new Set<Weekday>([first]);
		let end = j + 1;
		for (;;) {
			const k = punct(end, ',') && is(end + 1, 'and') ? end + 2 : end + 1;
			if (!is(end, 'and') && !punct(end, ',') && !punct(end, '&')) break;
			const next = dayAt(k);
			if (!next) break;
			days.add(next);
			end = k + 1;
		}
		return { days: [...days].sort((a, b) => a - b), end };
	}

	/** "15th", "1st": a number with its ending. */
	function numberedAt(j: number) {
		const token = at(j);
		if (token?.type !== 'num' || token.text.length > 2) return null;
		if (!is(j + 1, 'st', 'nd', 'rd', 'th') || !at(j + 1)!.glued) return null;
		return { value: Number(token.text), end: j + 2 };
	}

	/** "first", "2nd", "last". */
	function ordinalAt(j: number) {
		const nth = ordinalWords.get(wordAt(j));
		if (nth) return { nth, end: j + 1 };
		const numbered = numberedAt(j);
		return numbered && numbered.value >= 1 && numbered.value <= 4
			? { nth: numbered.value as Nth, end: numbered.end }
			: null;
	}

	/** "am", "pm", "a.m.", "p.m." after a number. */
	function halfAt(j: number) {
		if (is(j, 'am', 'pm')) return { pm: is(j, 'pm'), end: j + 1 };
		if (is(j, 'a', 'p') && gluedPunct(j + 1, '.') && is(j + 2, 'm') && at(j + 2)!.glued)
			return { pm: is(j, 'p'), end: gluedPunct(j + 3, '.') ? j + 4 : j + 3 };
		return null;
	}

	interface Clock {
		raw: RawTime;
		end: number;
		/** Written with am or pm. */
		half: boolean;
	}

	/**
	 * A time at `j`. `mode`: after "at", "from" or "to" any form, number words too ("at five"); right after a day,
	 * bare digits too ("Sat 10"); anywhere else only a marked time ("5pm", "17:30", "half past five", "noon").
	 */
	function clockAt(j: number, mode: 'at' | 'adjacent' | 'marked'): Clock | null {
		const ok = (hour: number, minute: number, exact: boolean, end: number): Clock | null => {
			if (hour > 23 || minute > 59) return null;
			const half = halfAt(end);
			if (!half) return { raw: { hour, minute, exact }, end, half: false };
			// "17pm" is 17; "12am" is midnight's 0, "12pm" noon.
			const real = hour > 12 ? hour : (hour % 12) + (half.pm ? 12 : 0);
			return { raw: { hour: real, minute, exact: true }, end: half.end, half: true };
		};
		if (is(j, 'noon', 'midday')) return ok(12, 0, true, j + 1);
		const quarter = is(j, 'quarter') ? j : is(j, 'a') && is(j + 1, 'quarter') ? j + 1 : -1;
		const past = is(j, 'half') && is(j + 1, 'past') ? 30 : quarter >= 0 ? 15 : 0;
		if (past) {
			const link = past === 30 ? j + 1 : quarter + 1;
			const number = is(link, 'past', 'to') ? numberAt(link + 1) : null;
			if (!number || number.value < 1 || number.value > 12) return null;
			if (is(link, 'past')) return ok(number.value, past, false, number.end);
			return ok(number.value === 1 ? 12 : number.value - 1, 45, false, number.end);
		}
		const number = numberAt(j);
		if (!number) return null;
		const zero = number.digits !== null && number.digits.length === 2 && number.digits[0] === '0';
		if (number.digits !== null && (gluedPunct(number.end, ':') || gluedPunct(number.end, '.'))) {
			const minute = at(number.end + 1);
			if (minute?.type === 'num' && minute.glued && minute.text.length === 2) {
				const clock = ok(number.value, Number(minute.text), zero, number.end + 2);
				// "3.50" is a price unless something says it's a time.
				if (!clock || punct(number.end, ':') || clock.half || mode !== 'marked') return clock;
			}
			return null;
		}
		if (halfAt(number.end)) return ok(number.value, 0, zero, number.end);
		if (is(number.end, 'o') && at(number.end + 1)?.type === 'punct' && is(number.end + 2, 'clock'))
			return ok(number.value, 0, zero, number.end + 3);
		if (is(number.end, 'oclock')) return ok(number.value, 0, zero, number.end + 1);
		if (mode === 'marked' || number.digits?.length === 3) return null;
		if (mode === 'adjacent' && number.digits === null) return null;
		// "in 3 days" isn't 3 o'clock, nor is "15th" or "15/1".
		if (numberedAt(j) || gluedPunct(number.end, '/')) return null;
		return ok(number.value, 0, zero, number.end);
	}

	/** A start's own half of the day from its end's: "5-6pm" is 17:00, "11-1pm" is 11:00. */
	function startOf(start: Clock, end: Clock): RawTime {
		if (start.half || start.raw.exact || !end.half || start.raw.hour > 12) return start.raw;
		const pm = end.raw.hour >= 12;
		const hour = start.raw.hour % 12;
		const sameHalf =
			hour * 60 + start.raw.minute < (end.raw.hour % 12) * 60 + end.raw.minute ? pm : !pm;
		return { hour: hour + (sameHalf ? 12 : 0), minute: start.raw.minute, exact: true };
	}

	/** ", 2027" or "2027" after a day and month. */
	function yearAt(j: number) {
		const k = punct(j, ',') ? j + 1 : j;
		const token = at(k);
		const year = token?.type === 'num' && token.text.length === 4 ? Number(token.text) : null;
		return year === null || year < 1900 ? { year: null, end: j } : { year, end: k + 1 };
	}

	/** "15 Jan", "the 15th of January 2027", "Jan 15", "January 15th, 2027", "15/1", "15/1/2027", "2027-01-15". */
	function dateSpecAt(from: number): { spec: DateSpec; end: number } | null {
		const j = is(from, 'the') ? from + 1 : from;
		const spec = (day: number, month: number, year: number | null, end: number) =>
			day >= 1 && day <= 31 && month >= 1 && month <= 12
				? { spec: { day, month, year }, end }
				: null;
		const month = monthWords.get(wordAt(j));
		if (month) {
			const k = gluedPunct(j + 1, '.') ? j + 2 : j + 1;
			const day = at(k);
			if (day?.type !== 'num' || day.text.length > 2) return null;
			const end = numberedAt(k)?.end ?? k + 1;
			// "March 5pm": the month has no day here.
			if (halfAt(end) || gluedPunct(end, ':')) return null;
			const year = yearAt(end);
			return spec(Number(day.text), month, year.year, year.end);
		}
		const first = at(j);
		if (first?.type !== 'num') return null;
		if (first.text.length === 4) {
			const [m, d] = [at(j + 2), at(j + 4)];
			if (!gluedPunct(j + 1, '-') || !gluedPunct(j + 3, '-')) return null;
			if (m?.type !== 'num' || !m.glued || d?.type !== 'num' || !d.glued) return null;
			if (m.text.length !== 2 || d.text.length !== 2) return null;
			return spec(Number(d.text), Number(m.text), Number(first.text), j + 5);
		}
		if (first.text.length > 2) return null;
		const day = Number(first.text);
		const numbered = numberedAt(j)?.end ?? j + 1;
		const named = is(numbered, 'of') ? numbered + 1 : numbered;
		const monthName = monthWords.get(wordAt(named));
		if (monthName) {
			const year = yearAt(gluedPunct(named + 1, '.') ? named + 2 : named + 1);
			return spec(day, monthName, year.year, year.end);
		}
		const second = at(j + 2);
		if (!gluedPunct(j + 1, '/') || second?.type !== 'num' || !second.glued) return null;
		if (second.text.length > 2) return null;
		let end = j + 3;
		let year: number | null = null;
		const last = at(j + 4);
		if (gluedPunct(j + 3, '/') && last?.type === 'num' && last.glued) {
			if (last.text.length !== 4 && last.text.length !== 2) return null;
			year = last.text.length === 4 ? Number(last.text) : 2000 + Number(last.text);
			end = j + 5;
		}
		const other = Number(second.text);
		return other > 12 && day <= 12 ? spec(other, day, year, end) : spec(day, other, year, end);
	}

	/** "the 15th" on its own, or "15th" where a day must follow: not "the 2nd Tuesday" or "the 3rd of May". */
	function dayOnlyAt(j: number, bare = false) {
		if (!bare && !is(j, 'the')) return null;
		const numbered = numberedAt(is(j, 'the') ? j + 1 : j);
		if (!numbered || numbered.value < 1 || numbered.value > 31) return null;
		if (weekdayAt(numbered.end) || monthWords.has(wordAt(numbered.end))) return null;
		return { day: numbered.value, end: numbered.end };
	}

	/** "of the month", "of every month", "in the month", "every month" after a day. */
	function ofMonthAt(j: number) {
		const k = is(j, 'of', 'in') ? j + 1 : j;
		if (is(k, ...every) && is(k + 1, 'month')) return k + 2;
		return k > j && is(k, 'the', 'a') && is(k + 1, 'month') ? k + 2 : -1;
	}

	/** Today, tomorrow, the day after; `part` for "tonight", "this morning". */
	function relativeDayAt(j: number): { date: Temporal.PlainDate; end: number; part?: Part } | null {
		if (is(j, 'today')) return { date: today, end: j + 1 };
		if (is(j, 'tonight')) return { date: today, end: j + 1, part: 'evening' };
		if (is(j, 'tomorrow', 'tomorow', 'tmrw')) return { date: today.add({ days: 1 }), end: j + 1 };
		const k = is(j, 'the') ? j + 1 : j;
		if (is(k, 'day') && is(k + 1, 'after') && is(k + 2, 'tomorrow'))
			return { date: today.add({ days: 2 }), end: k + 3 };
		const part = is(j, 'this') ? partWords.get(wordAt(j + 1)) : undefined;
		return part ? { date: today, end: j + 2, part } : null;
	}

	/** A day as a range's start or end. */
	function dateLikeAt(from: number) {
		const j = is(from, 'on') ? from + 1 : from;
		const spec = dateSpecAt(j);
		if (spec) return { end: spec.end, spec: spec.spec };
		const weekday = weekdayAt(j);
		if (weekday) return { end: weekday.end, weekday: weekday.day };
		const relative = relativeDayAt(j);
		return relative && !relative.part ? { end: relative.end, date: relative.date } : null;
	}

	/** "the end of the week", "end of month": the date it means. */
	function endOfAt(from: number) {
		const j = is(from, 'the') ? from + 1 : from;
		if (!is(j, 'end') || !is(j + 1, 'of')) return null;
		const k = is(j + 2, 'the', 'this') ? j + 3 : j + 2;
		if (is(k, 'week')) return { date: today.add({ days: 7 - today.dayOfWeek }), end: k + 1 };
		if (is(k, 'month')) return { date: today.with({ day: today.daysInMonth }), end: k + 1 };
		return null;
	}

	/** "20 min", "an hour", "half an hour", "2 hours", "1.5 h" stays unread. */
	function spanAt(j: number) {
		if (is(j, 'half') && is(j + 1, 'an') && is(j + 2, 'hour')) return { minutes: 30, end: j + 3 };
		if (is(j, 'an') && is(j + 1, 'hour')) return { minutes: 60, end: j + 2 };
		const number = numberAt(j);
		if (!number) return null;
		if (is(number.end, ...minutes)) return { minutes: number.value, end: number.end + 1 };
		if (is(number.end, ...hours)) return { minutes: number.value * 60, end: number.end + 1 };
		return null;
	}

	const weekly = (days: Weekday[] | null, interval = 1): RepeatFact => ({
		freq: 'weekly',
		interval,
		days
	});
	const workdays: Weekday[] = [1, 2, 3, 4, 5];

	return [
		// "first step: …" takes the rest of the line.
		(i) => {
			if (!is(i, 'first') || !is(i + 1, 'step')) return null;
			const rest = punct(i + 2, ':') ? i + 3 : i + 2;
			return match(tokens.length, 'firstStep', () => {
				if (found.firstStep !== null) return 'conflict';
				const from = at(rest)?.start ?? source.length;
				found.firstStep = source.slice(from).trim() || null;
				return 'ok';
			});
		},

		// ── Repeating ──
		(i) => {
			// "(every | on the) last day of the month", "first Monday of the month", "the 1st of every month".
			const lead = is(i, 'on') ? i + 1 : i;
			const j = is(lead, 'the', ...every) ? lead + 1 : lead;
			const ordinal = ordinalAt(j);
			if (ordinal?.nth === -1 && is(ordinal.end, 'day')) {
				const end = ofMonthAt(ordinal.end + 1);
				if (end > 0)
					return match(end, 'repeat', () => setRepeat({ freq: 'monthly', day: 31 }), true);
			}
			const weekday = ordinal && weekdayAt(ordinal.end);
			if (ordinal && weekday) {
				const end = ofMonthAt(weekday.end);
				if (end > 0)
					return match(
						end,
						'repeat',
						() => setRepeat({ freq: 'monthly', nth: ordinal.nth, weekday: weekday.day }),
						true
					);
			}
			const day = dayOnlyAt(j, true);
			const end = day ? ofMonthAt(day.end) : -1;
			if (day && end > 0)
				return match(end, 'repeat', () => setRepeat({ freq: 'monthly', day: day.day }), true);
			return null;
		},
		(i) => {
			if (!is(i, ...every)) return null;
			const j = i + 1;
			const repeats = (end: number, fact: RepeatFact, interval = 1) =>
				match(end, 'repeat', () => setRepeat(fact, interval), true);
			const part = partWords.get(wordAt(j));
			if (part)
				return match(j + 1, 'repeat', () => {
					const outcome = setRepeat({ freq: 'daily', interval: 1 });
					if (outcome === 'ok') found.part ??= part;
					return outcome;
				});
			if (is(j, 'weekday', 'workday')) return repeats(j + 1, weekly(workdays));
			if (is(j, 'working', 'work') && is(j + 1, 'day')) return repeats(j + 2, weekly(workdays));
			if (is(j, 'weekend')) return repeats(j + 1, weekly([6, 7]));
			// "every 15th": a day of the month alone, unless a weekday or a month follows.
			const day = dayOnlyAt(j, true);
			if (day && day.day > 4) return repeats(day.end, { freq: 'monthly', day: day.day });
			// "every (other | second | 2nd | 2 | two) …".
			const ordinal = ordinalAt(j);
			const step = is(j, 'other')
				? { value: 2, end: j + 1 }
				: ordinal && ordinal.nth > 1
					? { value: ordinal.nth as number, end: ordinal.end }
					: numberAt(j);
			const n = step?.value ?? 1;
			const k = step?.end ?? j;
			if (n < 1 || n > 99) return null;
			if (is(k, 'day', 'days')) return repeats(k + 1, { freq: 'daily', interval: n }, n);
			if (is(k, 'week', 'weeks')) {
				const days = weekdayListAt(is(k + 1, 'on') ? k + 2 : k + 1);
				return repeats(days ? days.end : k + 1, weekly(days?.days ?? null, n), n);
			}
			if (is(k, 'month', 'months')) {
				const on = dayOnlyAt(is(k + 1, 'on') ? k + 2 : k + 1, true);
				return repeats(on ? on.end : k + 1, { freq: 'monthly', day: on?.day ?? null }, n);
			}
			if (is(k, 'year', 'years')) return repeats(k + 1, { freq: 'yearly' }, n);
			const days = weekdayListAt(k);
			// "every 3 Tuesday" isn't English; "every other Tuesday" is.
			if (days && (!step || is(j, 'other') || ordinal))
				return repeats(days.end, weekly(days.days, n), n);
			return null;
		},
		(i) => {
			const repeats = (end: number, fact: RepeatFact) =>
				match(end, 'repeat', () => setRepeat(fact), true);
			if (is(i, 'daily')) return repeats(i + 1, { freq: 'daily', interval: 1 });
			if (is(i, 'weekly')) return repeats(i + 1, weekly(null));
			if (is(i, 'monthly')) return repeats(i + 1, { freq: 'monthly', day: null });
			if (is(i, 'yearly', 'annually')) return repeats(i + 1, { freq: 'yearly' });
			const j = is(i, 'on', 'at') ? i + 1 : i;
			if (is(j, 'weekdays', 'workdays')) return repeats(j + 1, weekly(workdays));
			if (is(j, 'weekends')) return repeats(j + 1, weekly([6, 7]));
			const habits = weekdayListAt(j, true);
			return habits && repeats(habits.end, weekly(habits.days));
		},
		// "10 times", after a repeat.
		(i) => {
			const number = numberAt(i);
			if (!number || !is(number.end, 'times') || !found.repeat) return null;
			return match(number.end + 1, 'repeat', () => {
				if (found.count !== null || found.until !== null || number.value < 1) return 'conflict';
				found.count = number.value;
				return 'ok';
			});
		},

		// ── Ranges ──
		// "from 23 Dec to 2 Jan", "23 Dec - 2 Jan", "from Friday at 6pm until Sunday at 4pm".
		(i) => {
			const withFrom = is(i, 'from');
			const from = dateLikeAt(withFrom ? i + 1 : i);
			if (!from) return null;
			const timeAfter = (j: number) =>
				is(j, 'at') ? clockAt(j + 1, 'at') : withFrom ? clockAt(j, 'marked') : null;
			const fromTime = timeAfter(from.end);
			const k = fromTime?.end ?? from.end;
			const linked = withFrom
				? is(k, 'to', 'until', 'till') || punct(k, '-')
				: punct(k, '-') || (Boolean(from.spec) && is(k, 'to', 'until', 'till'));
			if (!linked) return null;
			const to = dateLikeAt(k + 1);
			if (!to || to.date) return null;
			const toTime = timeAfter(to.end);
			return match(
				toTime?.end ?? to.end,
				'date',
				() => {
					const start: DateFact | null = from.spec
						? specFact(from.spec)
						: from.weekday
							? nextWeekday(from.weekday)
							: { date: from.date!, guesses: [] };
					if (!start) return 'invalid';
					const last = to.spec
						? (resolveSpec(to.spec, start.date)?.date ?? null)
						: start.date.add({ days: (to.weekday! - start.date.dayOfWeek + 7) % 7 });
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
		// "23-27 Dec": two days of one month.
		(i) => {
			const j = is(i, 'from') ? i + 1 : i;
			const first = at(j);
			const k = numberedAt(j)?.end ?? j + 1;
			if (first?.type !== 'num' || first.text.length > 2) return null;
			if (!punct(k, '-') && !(j > i && is(k, 'to'))) return null;
			const last = dateSpecAt(k + 1);
			// The month must be named: "10-12/5" could be anything.
			if (!last || !tokens.slice(k + 1, last.end).some(({ text }) => monthWords.has(text)))
				return null;
			return match(
				last.end,
				'date',
				() => {
					const start = specFact({ ...last.spec, day: Number(first.text) });
					const end = start && resolveSpec(last.spec, start.date)?.date;
					if (!start || !end || Number(first.text) >= last.spec.day) return 'invalid';
					if (hasDate()) return 'conflict';
					found.date = start;
					found.explicitDate = true;
					found.endDate = end;
					found.spanDays = true;
					return 'ok';
				},
				true
			);
		},
		// "from 10 to 12", "10-12pm", "between 5 and 6", "17:00-18:30".
		(i) => {
			const from = is(i, 'from', 'at');
			const between = is(i, 'between');
			const start = clockAt(from || between ? i + 1 : i, from || between ? 'at' : 'adjacent');
			if (!start) return null;
			const k = start.end;
			const linked = between ? is(k, 'and') : punct(k, '-') || is(k, 'to', 'until', 'till');
			if (!linked) return null;
			const marked = from || between || i === found.dayEnd;
			const end = clockAt(k + 1, marked ? 'at' : 'marked');
			// "2 to noon"? Only with a start that says it's a time, or a dash.
			if (!end || (!marked && is(k, 'to') && !start.half && start.raw.minute === 0)) return null;
			return match(end.end, 'time', () => setTime(startOf(start, end), end.raw));
		},

		// ── Deadlines and the end of a repeat ──
		(i) => {
			const until = is(i, 'until', 'till');
			const due = is(i, 'due');
			if (!until && !due && !is(i, 'by')) return null;
			const j = due && is(i + 1, 'by', 'on') ? i + 2 : i + 1;
			const spec = dateSpecAt(j);
			if (until) {
				if (!spec || !found.repeat) return null;
				return match(spec.end, 'repeat', () => {
					if (found.until !== null || found.count !== null) return 'conflict';
					found.until = spec.spec;
					return 'ok';
				});
			}
			if (spec) return match(spec.end, 'date', () => setDeadline(specFact(spec.spec)), true);
			const dayOnly = dayOnlyAt(j, true);
			if (dayOnly)
				return match(dayOnly.end, 'date', () => {
					const current = found.repeat;
					if (current?.freq === 'monthly' && 'day' in current && current.day === null) {
						// "every month by the 15th pay the nursery": a monthly task on the 15th.
						found.repeat = { freq: 'monthly', day: dayOnly.day };
						found.kind = 'task';
						return 'ok';
					}
					return current ? 'conflict' : setDeadline(dayOfMonth(dayOnly.day));
				});
			const nextWeek = is(j, 'next') ? weekdayAt(j + 1) : null;
			if (nextWeek)
				return match(
					nextWeek.end,
					'date',
					() => setDeadline({ date: nextWeeksDay(nextWeek.day), guesses: [] }),
					true
				);
			const weekday = weekdayAt(is(j, 'this') ? j + 1 : j);
			if (weekday)
				return match(weekday.end, 'date', () => setDeadline(deadlineWeekday(weekday.day)), true);
			const relative = relativeDayAt(j);
			if (relative)
				return match(
					relative.end,
					'date',
					() => setDeadline({ date: relative.date, guesses: [] }),
					true
				);
			const end = endOfAt(j);
			if (end)
				return match(end.end, 'date', () => setDeadline({ date: end.date, guesses: [] }), true);
			if (is(j, 'midnight'))
				return match(j + 1, 'date', () => setDeadline({ date: today, guesses: [] }), true);
			// "pay by 3pm": a task for today; a task has no time, so "by 3pm" stays in the title.
			const clock = clockAt(j, 'marked');
			if (clock)
				return match(clock.end, 'kind', () => {
					if (found.kind === 'task') return 'keep';
					found.kind = 'task';
					guesses.add('deadlineTime');
					return 'keep';
				});
			return null;
		},

		// ── Relative: "in 2 hours", "in 3 days", "in a week" ──
		(i) => {
			if (!is(i, 'in')) return null;
			const j = i + 1;
			const span = spanAt(j);
			if (span)
				return match(span.end, 'time', () => {
					if (hasDate() || hasTime()) return 'conflict';
					if (span.minutes < 1) return 'invalid';
					found.exactMoment = zoned(today, now.toPlainTime())
						.add({ minutes: span.minutes })
						.toPlainDateTime();
					return 'ok';
				});
			const number = is(j, 'a') ? { value: 1, end: j + 1 } : numberAt(j);
			if (!number || number.value < 1) return null;
			const { value, end } = number;
			const shift = (duration: Temporal.DurationLike) =>
				match(
					end + 1,
					'date',
					() => setDate({ date: today.add(duration), guesses: [] }, false),
					true
				);
			if (is(end, 'day', 'days')) return shift({ days: value });
			if (is(end, 'week', 'weeks')) return shift({ days: 7 * value });
			if (is(end, 'month', 'months')) return shift({ months: value });
			return null;
		},

		// ── Days ──
		(i) => {
			const relative = relativeDayAt(i);
			if (relative)
				return match(
					relative.end,
					'date',
					() => {
						const outcome = setDate({ date: relative.date, guesses: [] });
						if (outcome === 'ok' && relative.part) found.part ??= relative.part;
						return outcome;
					},
					true
				);
			const j = is(i, 'on') ? i + 1 : i;
			const weekend = is(i, 'this', 'on', 'at') && is(i + 1, 'the') ? i + 2 : i + 1;
			if (is(i, 'this', 'on', 'at') && is(weekend, 'weekend'))
				return match(
					weekend + 1,
					'date',
					() => {
						const outcome = setDate(nextWeekday(6), false);
						if (outcome === 'ok') found.date = { date: found.date!.date, guesses: ['weekend'] };
						return outcome;
					},
					true
				);
			const inWeek = (day: Weekday, end: number) =>
				match(end, 'date', () => setDate({ date: nextWeeksDay(day), guesses: [] }), true);
			const weekday = weekdayAt(j);
			if (weekday) {
				// "Friday next week".
				if (is(weekday.end, 'next') && is(weekday.end + 1, 'week'))
					return inWeek(weekday.day, weekday.end + 2);
				return match(weekday.end, 'date', () => setDate(nextWeekday(weekday.day)), true);
			}
			if (is(j, 'this')) {
				const own = weekdayAt(j + 1);
				if (own) return match(own.end, 'date', () => setDate(thisWeekday(own.day)), true);
			}
			if (is(j, 'next')) {
				const own = weekdayAt(j + 1);
				if (own) return inWeek(own.day, own.end);
				if (is(j + 1, 'weekend')) return inWeek(6, j + 2);
				if (is(j + 1, 'week')) {
					const day = weekdayAt(is(j + 2, 'on') ? j + 3 : j + 2);
					if (day) return inWeek(day.day, day.end);
					return match(
						j + 2,
						'date',
						() => setDate({ date: nextWeeksDay(1), guesses: ['weekStart'] }),
						true
					);
				}
			}
			const end = endOfAt(is(i, 'at') ? i + 1 : i);
			if (end) return match(end.end, 'date', () => setDate({ date: end.date, guesses: [] }), true);
			const spec = dateSpecAt(j);
			if (spec) return match(spec.end, 'date', () => setDate(specFact(spec.spec)), true);
			// "on the 15th"; "the 15th" alone may be anything's.
			const day = is(i, 'on') ? dayOnlyAt(j) : null;
			return day && match(day.end, 'date', () => setDate(dayOfMonth(day.day)), true);
		},

		// ── Times ──
		(i) => {
			const j = is(i, 'at') ? i + 1 : i;
			if (is(j, 'midnight')) return match(j + 1, 'time', () => setMidnight());
			const clock = is(i, 'at')
				? clockAt(j, 'at')
				: clockAt(i, i === found.dayEnd ? 'adjacent' : 'marked');
			return clock && match(clock.end, 'time', () => setTime(clock.raw));
		},
		// "in the morning", "at night"; right after a day or a time also bare: "tomorrow morning". "Movie night" isn't one.
		(i) => {
			const inThe = is(i, 'in') && is(i + 1, 'the');
			const j = inThe ? i + 2 : is(i, 'at') ? i + 1 : i;
			const part = partWords.get(wordAt(j));
			if (!part || (j === i && i !== found.dayEnd) || (is(i, 'at') && !is(j, 'night'))) return null;
			return match(j + 1, 'time', () => {
				if (found.part !== null) return 'conflict';
				found.part = part;
				return 'ok';
			});
		},
		(i) => {
			if (!is(i, 'all') || !is(i + 1, 'day')) return null;
			return match(i + 2, 'time', () => {
				found.allDay = true;
				return 'ok';
			});
		},

		// ── Who, how ──
		// "Dad leads", "Dad takes Ema", "led by Dad".
		(i) => {
			if (is(i, 'led') && is(i + 1, 'by')) {
				const who = memberAt(i + 2);
				return who ? match(i + 3, 'lead', () => setLead(who)) : null;
			}
			const who = memberAt(i);
			if (!who || !is(i + 1, 'leads', 'takes', 'drives')) return null;
			return match(i + 2, 'lead', () => setLead(who));
		},
		(i) => {
			const j = is(i, 'with') ? i + 1 : i;
			if (notMemberAfter.has(at(j - 1)?.text ?? '')) return null;
			const first = memberAt(j);
			if (!first) return null;
			const own = [first];
			let end = j + 1;
			// "Ema's dentist" is the dentist, Ema's.
			const possessive = (k: number) =>
				(punct(k, "'") || punct(k, '’')) && is(k + 1, 's') && at(k + 1)!.glued;
			if (possessive(end)) end += 2;
			else
				while (
					(is(end, 'and') || punct(end, ',') || punct(end, '&')) &&
					memberAt(end + 1) &&
					!is(end + 2, 'leads', 'takes', 'drives')
				) {
					own.push(memberAt(end + 1)!);
					end += 2;
				}
			return match(end, 'members', () => {
				for (const id of own) if (!members.includes(id)) members.push(id);
				return 'ok';
			});
		},
		(i) => {
			const whole = is(i, 'the') ? i + 1 : i;
			const end = is(i, 'everyone', 'everybody')
				? i + 1
				: is(i, 'all') && is(i + 1, 'of') && is(i + 2, 'us')
					? i + 3
					: is(whole, 'whole') && is(whole + 1, 'family')
						? whole + 2
						: -1;
			if (end < 0 || !family.length) return null;
			return match(end, 'members', () => {
				for (const { id } of family) if (!members.includes(id)) members.push(id);
				return 'ok';
			});
		},
		// "travel 20 min", "20 min drive", "20 min away".
		(i) => {
			const before = is(i, 'travel', 'drive');
			const span = spanAt(before ? i + 1 : i);
			if (!span || (!before && !is(span.end, 'travel', 'drive', 'away'))) return null;
			return match(before ? span.end : span.end + 1, 'travelMin', () => {
				if (found.travelMin !== null || span.minutes < 1 || span.minutes > 24 * 60)
					return 'conflict';
				found.travelMin = span.minutes;
				return 'ok';
			});
		},
		// "quiet" only where it can't be about something: "quiet place" stays.
		(i) => {
			const own = is(i, 'persistent', 'persistently', 'important')
				? 'uporno'
				: is(i, 'quietly') || (is(i, 'quiet') && at(i + 1)?.type !== 'word')
					? 'tiho'
					: null;
			if (!own) return null;
			return match(i + 1, 'profile', () => {
				if (found.profile !== null) return 'conflict';
				found.profile = own;
				return 'ok';
			});
		}
	];
}

export const english: Grammar = {
	matchers,
	nameForms: (name) => [fold(name.trim())],
	leading,
	trailing
};
