// What the quick entry's grammars share (docs/calendar.md): the text cut into tokens, what has been found so far,
// and the rules no language changes, such as which Friday "Friday" is. A grammar (parse-hr.ts, parse-en.ts) has
// the words and the patterns; parse.ts runs them and makes sense of what they found.

import { compareDates, mondayOf, monthDay } from './dates.ts';
import type { Nth, Repeat, Weekday } from './recurrence.ts';

export type Guess =
	| 'today'
	| 'tomorrow'
	| 'past'
	| 'pm'
	| 'partOfDay'
	| 'nextWeek'
	| 'weekStart'
	| 'weekend'
	| 'nextMonth'
	| 'nextYear'
	| 'earliest'
	| 'midnight'
	| 'deadlineTime'
	| 'invalidDate'
	| 'conflict';

export interface Parsed {
	kind: 'event' | 'task';
	/** The text without what was understood; '' when there's nothing left, and the quick entry asks for it. */
	title: string;
	/** `YYYY-MM-DD`: the start (a task's deadline; a repeating event's first occurrence). Never empty. */
	date: string;
	/** Over several days, or past midnight. */
	endDate: string | null;
	/** `HH:MM`; null is all day (an event) or no time (a task). */
	time: string | null;
	endTime: string | null;
	repeat: Repeat | null;
	/** Member ids, as they appear. */
	members: string[];
	lead: string | null;
	travelMin: number | null;
	/** null is the default, Normal. */
	profile: 'obicno' | 'uporno' | 'tiho' | null;
	firstStep: string | null;
	guesses: Guess[];
	/** Which part of the text became which field. */
	spans: Array<{ start: number; end: number; field: keyof Parsed }>;
}

export interface ParseMember {
	id: string;
	name: string;
}

// ── Text ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The text the parser reads, and the title and spans refer to: NFC, en and em dashes as hyphens, single
 * spaces, trimmed, and without punctuation after the last word ("Ema." → "Ema"; "do 15." keeps its dot).
 */
export function normalize(text: string) {
	return text
		.normalize('NFC')
		.replace(/[\u2013\u2014]/g, '-')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/(\p{L})[.,!?]+$/u, '$1');
}

const folds: Record<string, string> = { č: 'c', ć: 'c', š: 's', ž: 'z', đ: 'd' };

/** Lower case without diacritics, one character for one, so positions stay those of the text. */
export function fold(text: string) {
	let out = '';
	for (const char of text) {
		const lower = char.toLowerCase();
		const same = lower.length === char.length ? lower : char;
		out += folds[same] ?? same;
	}
	return out;
}

export interface Token {
	/** Folded. */
	text: string;
	type: 'word' | 'num' | 'punct';
	start: number;
	end: number;
	/** No space before it: "17h", "15.1.". */
	glued: boolean;
}

function tokenize(folded: string): Token[] {
	const tokens: Token[] = [];
	for (const match of folded.matchAll(/\p{L}+|\d+|[^\s\p{L}\d]/gu)) {
		const start = match.index;
		const text = match[0];
		tokens.push({
			text,
			type: /^\d/.test(text) ? 'num' : /^\p{L}/u.test(text) ? 'word' : 'punct',
			start,
			end: start + text.length,
			glued: start > 0 && folded[start - 1] !== ' '
		});
	}
	return tokens;
}
export type Part = 'morning' | 'forenoon' | 'afternoon' | 'evening' | 'night';

// ── Times and dates ───────────────────────────────────────────────────────────────────────────────────────

/** A time as written, before the rules decide morning or afternoon. */
export interface RawTime {
	hour: number;
	minute: number;
	/** Written so it means exactly this: a leading zero ("05:30"), "podne". */
	exact: boolean;
}

export interface DateSpec {
	day: number;
	month: number;
	year: number | null;
}

/** A real date. */
function exactDate(year: number, month: number, day: number): Temporal.PlainDate | null {
	try {
		return Temporal.PlainDate.from({ year, month, day }, { overflow: 'reject' });
	} catch {
		return null;
	}
}

/**
 * A date as written: with a year exactly that, without one the first such date on or after `base` (`later`
 * when that's in a later year; 29 February waits for a leap year). Null when it doesn't exist (31. 2.).
 */
export function resolveSpec(
	spec: DateSpec,
	base: Temporal.PlainDate
): { date: Temporal.PlainDate; later: boolean } | null {
	if (spec.year !== null) {
		const date = exactDate(spec.year, spec.month, spec.day);
		return date && { date, later: false };
	}
	for (let year = base.year; year <= base.year + 8; year++) {
		const date = exactDate(year, spec.month, spec.day);
		if (date && compareDates(date, base) >= 0) return { date, later: year > base.year };
	}
	return null;
}

/**
 * A date as written, day and month in either order of a language's own, that no calendar has (31 February),
 * is \`invalid\` when it's applied, and its words stay in the title.
 */
export type RepeatFact =
	| { freq: 'daily'; interval: number }
	| { freq: 'weekly'; interval: number; days: Weekday[] | null }
	| { freq: 'monthly'; day: number | null }
	| { freq: 'monthly'; nth: Nth; weekday: Weekday }
	| { freq: 'yearly' };

export interface DateFact {
	date: Temporal.PlainDate;
	guesses: Guess[];
	/** The date as written, when it was: a yearly rule repeats its day and month. */
	spec?: DateSpec;
}

/** What a pattern found, applied when it wins: `conflict` and `invalid` leave its words in the title. */
export type Outcome = 'ok' | 'conflict' | 'invalid' | 'keep';

export interface Match {
	end: number;
	field: keyof Parsed;
	/** A day or date: a bare number right after it is a time ("sub 10 tržnica"). */
	day?: boolean;
	apply: () => Outcome;
}

/** Looks for one pattern at a token. */
export type Matcher = (i: number) => Match | null;

/** One language's words and patterns. */
export interface Grammar {
	/** Its patterns, in order of preference when two are as long. */
	matchers: (reader: Reader) => Matcher[];
	/** The forms of a member's name in the cases a sentence uses, folded; the name itself first. */
	nameForms: (name: string) => string[];
	/** Words that belong to nothing at the start, or at the end, of what's left. */
	leading: ReadonlySet<string>;
	trailing: ReadonlySet<string>;
}

/** What's been found. The first of each wins. */
export interface Found {
	kind: Parsed['kind'];
	date: DateFact | null;
	explicitDate: boolean;
	endDate: Temporal.PlainDate | null;
	time: RawTime | null;
	endTime: RawTime | null;
	/** "from Friday at 18 to Sunday at 16": the end's time is on another day, so it needn't come after the start's. */
	spanDays: boolean;
	exactMoment: Temporal.PlainDateTime | null;
	midnight: boolean;
	part: Part | null;
	allDay: boolean;
	repeat: RepeatFact | null;
	interval: number;
	until: DateSpec | null;
	count: number | null;
	deadline: DateFact | null;
	members: string[];
	lead: string | null;
	travelMin: number | null;
	profile: Parsed['profile'];
	firstStep: string | null;
	guesses: Set<Guess>;
	/** The token after the last day or date: a bare number there is a time ("Sat 10 market"). */
	dayEnd: number;
}

export type Reader = ReturnType<typeof createReader>;

/** The text of one line, ready for a grammar's patterns. */
export function createReader(
	source: string,
	now: Temporal.PlainDateTime,
	family: readonly ParseMember[],
	nameForms: Grammar['nameForms']
) {
	const tokens = tokenize(fold(source));
	const today = now.toPlainDate();

	// Members by every form of their name; a name as written wins over another's inflected form.
	const byForm = new Map<string, string>();
	for (const member of family)
		for (const form of nameForms(member.name).slice(1))
			if (!byForm.has(form)) byForm.set(form, member.id);
	for (const member of family) byForm.set(nameForms(member.name)[0]!, member.id);

	const found: Found = {
		kind: 'event',
		date: null,
		explicitDate: false,
		endDate: null,
		time: null,
		endTime: null,
		spanDays: false,
		exactMoment: null,
		midnight: false,
		part: null,
		allDay: false,
		repeat: null,
		interval: 1,
		until: null,
		count: null,
		deadline: null,
		members: [],
		lead: null,
		travelMin: null,
		profile: null,
		firstStep: null,
		guesses: new Set(),
		dayEnd: -1
	};

	const hasDate = () =>
		found.date !== null || found.deadline !== null || found.exactMoment !== null;
	const hasTime = () => found.time !== null || found.exactMoment !== null || found.midnight;

	// ── Token helpers ──
	const at = (j: number) => tokens[j];
	const is = (j: number, ...words: string[]) => {
		const token = at(j);
		return token?.type === 'word' && words.includes(token.text);
	};
	const punct = (j: number, char: string) => {
		const token = at(j);
		return token?.type === 'punct' && token.text === char;
	};
	const gluedPunct = (j: number, char: string) => punct(j, char) && at(j)!.glued;

	/** The first such weekday after today: the same weekday is a week later (`nextWeek`). */
	const nextWeekday = (day: Weekday): DateFact => {
		const ahead = (day - today.dayOfWeek + 7) % 7 || 7;
		return { date: today.add({ days: ahead }), guesses: ahead === 7 ? ['nextWeek'] : [] };
	};
	/** This calendar week's weekday; if it's gone, next week's, which the entry form points out (`nextWeek`). */
	const thisWeekday = (day: Weekday): DateFact => {
		const date = mondayOf(today).add({ days: day - 1 });
		return compareDates(date, today) >= 0
			? { date, guesses: [] }
			: { date: nextWeekday(day).date, guesses: ['nextWeek'] };
	};
	/** The weekday of the next calendar week. */
	const nextWeeksDay = (day: Weekday) => mondayOf(today).add({ days: 7 + day - 1 });
	/** A deadline's weekday: the first from today on, today included (`earliest`): an earlier deadline is safer. */
	const deadlineWeekday = (day: Weekday): DateFact => {
		const ahead = (day - today.dayOfWeek + 7) % 7;
		return { date: today.add({ days: ahead }), guesses: ahead === 0 ? ['earliest'] : [] };
	};
	const specFact = (spec: DateSpec): DateFact | null => {
		const found = resolveSpec(spec, today);
		return found && { date: found.date, guesses: found.later ? ['nextYear'] : [], spec };
	};
	/** The next 15th: this month's if it hasn't gone (a 31st is the month's last day). */
	const dayOfMonth = (day: number): DateFact => {
		const month = today.toPlainYearMonth();
		const own = monthDay(month, day);
		return compareDates(own, today) >= 0
			? { date: own, guesses: [] }
			: { date: monthDay(month.add({ months: 1 }), day), guesses: ['nextMonth'] };
	};

	const setDate = (fact: DateFact | null, explicit = true): Outcome => {
		if (!fact) return 'invalid';
		if (hasDate()) return 'conflict';
		found.date = fact;
		found.explicitDate = explicit;
		return 'ok';
	};
	const setTime = (raw: RawTime, end: RawTime | null = null): Outcome => {
		if (hasTime()) return 'conflict';
		found.time = raw;
		found.endTime = end;
		return 'ok';
	};
	const setDeadline = (fact: DateFact | null): Outcome => {
		if (!fact) return 'invalid';
		if (hasDate()) return 'conflict';
		found.deadline = fact;
		found.kind = 'task';
		return 'ok';
	};
	const setRepeat = (fact: RepeatFact, every = 1): Outcome => {
		if (found.repeat) return 'conflict';
		found.repeat = fact;
		found.interval = every;
		return 'ok';
	};
	const match = (end: number, field: keyof Parsed, apply: () => Outcome, day = false): Match => ({
		end,
		field,
		apply,
		day
	});

	function memberAt(j: number) {
		const token = at(j);
		return token?.type === 'word' ? byForm.get(token.text) : undefined;
	}
	function setLead(who: string): Outcome {
		if (found.lead !== null) return 'conflict';
		found.lead = who;
		return 'ok';
	}
	function setMidnight(): Outcome {
		if (hasTime()) return 'conflict';
		found.midnight = true;
		return 'ok';
	}

	return {
		source,
		now,
		today,
		family,
		tokens,
		found,
		hasDate,
		hasTime,
		at,
		is,
		punct,
		gluedPunct,
		match,
		memberAt,
		nextWeekday,
		thisWeekday,
		nextWeeksDay,
		deadlineWeekday,
		specFact,
		dayOfMonth,
		setDate,
		setTime,
		setDeadline,
		setRepeat,
		setLead,
		setMidnight
	};
}
