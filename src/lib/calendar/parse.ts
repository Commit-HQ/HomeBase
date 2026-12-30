// The quick entry's parser (docs/calendar.md): one line, typed or dictated, in Croatian or English, into
// what to save. It never guesses silently: every assumption is a `guess` that the quick entry shows under its row, and what it
// didn't understand stays in the title, where it's seen before saving. A pure function of the text, the family's
// wall clock and its members; it never throws.
// The words and patterns are each language's own (parse-hr.ts, parse-en.ts); what they mean together is here.
//
// Matching works on a folded copy of the text (lower case, no diacritics: "cetvrtak", "veceras" and "ozujka"
// work), which has the same positions as the text, so what's cut out of one is cut out of the other. At each
// place the longest pattern wins; a second date or time stays in the title (`conflict`).

import type { Locale } from '#lib/i18n/locale.ts';
import { compareDates } from './dates.ts';
import { english } from './parse-en.ts';
import { croatian } from './parse-hr.ts';
import {
	createReader,
	normalize,
	resolveSpec,
	type Grammar,
	type Match,
	type Parsed,
	type ParseMember,
	type Part,
	type RawTime,
	type Token
} from './parse-reader.ts';
import { firstOnOrAfter, ruleOf, type Pattern, type Repeat, type Weekday } from './recurrence.ts';

export { fold, normalize, type Guess, type Parsed, type ParseMember } from './parse-reader.ts';

const grammars: Record<Locale, Grammar> = { hr: croatian, en: english };

/** The time a part of the day means on its own (guess `partOfDay`). */
const partTimes: Partial<Record<Part, number>> = {
	morning: 8,
	forenoon: 10,
	afternoon: 16,
	evening: 19
};

/**
 * A time without a part of the day: 1–6 is the afternoon (`pm`), 7–12 as written, 0 and 13–23
 * as written. Morning, forenoon and night keep it; afternoon and evening add 12 to 1–11.
 */
function resolveHour(
	raw: RawTime,
	part: Part | null
): { hour: number; minute: number; pm: boolean } {
	const { hour, minute } = raw;
	if (raw.exact || part === 'morning' || part === 'forenoon' || part === 'night')
		return { hour, minute, pm: false };
	if (part === 'afternoon' || part === 'evening')
		return { hour: hour >= 1 && hour <= 11 ? hour + 12 : hour, minute, pm: false };
	if (hour >= 1 && hour <= 6) return { hour: hour + 12, minute, pm: true };
	return { hour, minute, pm: false };
}

const hhmm = (hour: number, minute: number) =>
	`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

/**
 * Reads a line of quick entry. `today` is the family's wall clock when it was typed (`now().toPlainDateTime()`):
 * "za 2 sata" and "17h is already gone" need the time, not just the date. Never throws.
 */
export function parse(
	text: string,
	today: Temporal.PlainDateTime,
	members: readonly ParseMember[],
	language: Locale = 'hr'
): Parsed {
	try {
		return parseUnsafe(text, today, members, language);
	} catch {
		// Nothing reaches here in the tests (the property test calls parseUnsafe); a typo must never lose the line.
		return {
			kind: 'event',
			title: normalize(String(text)),
			date: today.toPlainDate().toString(),
			endDate: null,
			time: null,
			endTime: null,
			repeat: null,
			members: [],
			lead: null,
			travelMin: null,
			profile: null,
			firstStep: null,
			guesses: ['today'],
			spans: []
		};
	}
}

/** `parse` without its safety net, for the tests. */
export function parseUnsafe(
	text: string,
	now: Temporal.PlainDateTime,
	family: readonly ParseMember[],
	language: Locale = 'hr'
): Parsed {
	const source = normalize(text);
	const grammar = grammars[language];
	const reader = createReader(source, now, family, grammar.nameForms);
	const { tokens, today, found } = reader;
	const { guesses } = found;
	const matchers = grammar.matchers(reader);

	// ── Scan: at each place the longest pattern, the earlier in the list when as long ──
	const used: boolean[] = tokens.map(() => false);
	const spans: Parsed['spans'] = [];
	for (let i = 0; i < tokens.length;) {
		let best: Match | null = null;
		for (const matcher of matchers) {
			const found = matcher(i);
			if (found && found.end > i && (!best || found.end > best.end)) best = found;
		}
		if (!best) {
			i++;
			continue;
		}
		const outcome = best.apply();
		if (outcome === 'ok') {
			for (let k = i; k < best.end; k++) used[k] = true;
			spans.push({ start: tokens[i]!.start, end: tokens[best.end - 1]!.end, field: best.field });
			if (best.day) found.dayEnd = best.end;
		} else if (outcome === 'conflict') guesses.add('conflict');
		else if (outcome === 'invalid') guesses.add('invalidDate');
		i = best.end;
	}

	// ── What it all means ──
	const tomorrow = today.add({ days: 1 });
	const later = (raw: { hour: number; minute: number }) =>
		Temporal.PlainTime.compare(new Temporal.PlainTime(raw.hour, raw.minute), now.toPlainTime()) > 0;

	let startTime: { hour: number; minute: number } | null = null;
	let finishTime: { hour: number; minute: number } | null = null;
	let overnight = false;
	if (found.time) {
		const start = resolveHour(found.time, found.part);
		startTime = start;
		if (start.pm) guesses.add('pm');
		const finishRaw = found.endTime;
		if (finishRaw) {
			let finish = resolveHour(finishRaw, found.part);
			const minutes = (t: { hour: number; minute: number }) => t.hour * 60 + t.minute;
			if (!found.spanDays && minutes(finish) <= minutes(start)) {
				// Rule 2: the end must come after the start; try 12 hours later, else it's the next morning.
				if (finish.hour + 12 < 24 && minutes(finish) + 720 > minutes(start))
					finish = { hour: finish.hour + 12, minute: finish.minute, pm: true };
				else {
					finish = { hour: finishRaw.hour, minute: finishRaw.minute, pm: false };
					overnight = true;
				}
			}
			if (finish.pm) guesses.add('pm');
			finishTime = finish;
		}
	} else if (
		found.part &&
		partTimes[found.part] !== undefined &&
		!found.exactMoment &&
		!found.midnight &&
		!found.allDay
	) {
		startTime = { hour: partTimes[found.part]!, minute: 0 };
		guesses.add('partOfDay');
	}
	if (found.allDay) {
		startTime = null;
		finishTime = null;
		overnight = false;
	}

	let start: Temporal.PlainDate;
	let repeatJson: Repeat | null = null;
	const fact = found.date ?? found.deadline;
	const rule = found.repeat;
	if (rule) {
		// A yearly rule repeats the day and month as written, from today when there's no year: "svake godine
		// 29. 2." first occurs on 28 February of a common year rather than waiting for a leap one.
		const spec = rule.freq === 'yearly' ? fact?.spec : undefined;
		const base = spec && spec.year === null ? today : (fact?.date ?? today);
		const pattern: Pattern =
			rule.freq === 'daily'
				? { freq: 'daily' }
				: rule.freq === 'weekly'
					? { freq: 'weekly', days: rule.days ?? [base.dayOfWeek as Weekday] }
					: rule.freq === 'yearly'
						? { freq: 'yearly', month: spec?.month ?? base.month, day: spec?.day ?? base.day }
						: 'nth' in rule
							? { freq: 'monthly', nth: rule.nth, weekday: rule.weekday }
							: { freq: 'monthly', day: rule.day ?? base.day };
		start = firstOnOrAfter(pattern, base);
		// Today only if it's still to come, or all day (rule 7).
		if (!fact && start.equals(today) && startTime && !later(startTime)) {
			start = firstOnOrAfter(pattern, tomorrow);
			guesses.add('tomorrow');
		}
		const untilDate = found.until ? (resolveSpec(found.until, start)?.date ?? null) : null;
		repeatJson = ruleOf(pattern, {
			interval: found.interval,
			until: untilDate?.toString() ?? null,
			count: found.count
		});
	} else if (found.exactMoment) {
		start = found.exactMoment.toPlainDate();
		startTime = { hour: found.exactMoment.hour, minute: found.exactMoment.minute };
	} else if (fact) {
		start = fact.date;
		for (const guess of fact.guesses) guesses.add(guess);
		// "danas u 9" when 9 has gone stays today, and says so.
		if (
			found.explicitDate &&
			found.kind === 'event' &&
			start.equals(today) &&
			startTime &&
			!later(startTime) &&
			!found.midnight
		)
			guesses.add('past');
	} else if (found.kind === 'task' || found.midnight) {
		start = today;
	} else if (startTime) {
		start = later(startTime) ? today : tomorrow;
		if (!later(startTime)) guesses.add('tomorrow');
	} else {
		start = today;
		guesses.add('today');
	}
	// "X u ponoć" is the midnight after X (rule 11).
	if (found.midnight && !rule) {
		start = start.add({ days: 1 });
		startTime = { hour: 0, minute: 0 };
		finishTime = null;
		guesses.add('midnight');
	}

	let last: Temporal.PlainDate | null = found.endDate && !rule ? found.endDate : null;
	if (overnight && !rule) last = start.add({ days: 1 });
	if (found.kind === 'task') {
		startTime = null;
		finishTime = null;
		last = null;
	}
	if (last && last.equals(start)) last = null;

	return {
		kind: found.kind,
		title: titleOf(source, tokens, used, grammar),
		date: start.toString(),
		endDate: last?.toString() ?? null,
		time: startTime ? hhmm(startTime.hour, startTime.minute) : null,
		endTime: finishTime ? hhmm(finishTime.hour, finishTime.minute) : null,
		repeat: repeatJson,
		members: found.members,
		lead: found.lead,
		travelMin: found.travelMin,
		profile: found.profile,
		firstStep: found.firstStep,
		guesses: [...guesses],
		spans
	};
}

/**
 * The title: the text outside what was understood, without connectors at either end, spaces single, the
 * first letter a capital and the rest as written.
 */
function titleOf(
	source: string,
	tokens: readonly Token[],
	used: readonly boolean[],
	{ leading, trailing }: Grammar
) {
	const left = tokens.map((token, i) => ({ token, i })).filter(({ i }) => !used[i]);
	while (left.length && leading.has(left[0]!.token.text)) left.shift();
	while (left.length && trailing.has(left.at(-1)!.token.text)) left.pop();
	let title = '';
	for (const [n, { token, i }] of left.entries()) {
		const previous = left[n - 1];
		if (previous) {
			// Next to each other in the text: as written between them; across a cut: one space.
			title += previous.i === i - 1 ? source.slice(previous.token.end, token.start) : ' ';
		}
		title += source.slice(token.start, token.end);
	}
	title = title.replace(/\s+/g, ' ').trim();
	// Only when the capital is the same letter: "ﬀ" in capitals is "FF", and "ᲀ" is "В", whose small letter
	// is "в"; either would no longer be the text as written.
	const first = title.charAt(0);
	const capital = first.toUpperCase();
	return (
		(capital.length === first.length && capital.toLowerCase() === first.toLowerCase()
			? capital
			: first) + title.slice(1)
	);
}
