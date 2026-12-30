// Dates, repeats, people and reminders as the screens write them, from the dictionary (src/lib/i18n).

import {
	hhmm,
	reminderTimes,
	type Confirmation,
	type Instance,
	type Profile,
	type Remind,
	type Repeat
} from '#lib/calendar';
import { t } from '#lib/i18n';
import { fromEpochMs } from '#lib/time';
import { capital, namesOf } from '#lib/reminder-words.ts';

/** Members' names in order, "Ema and Dad"; an id no longer in the family is left out. */
export const peopleText = namesOf;

/**
 * "17. 12.", with the year only when the date is more than half a year away: E2 writes "do 2. 1." in December,
 * but "15. 1. 2028." would be ambiguous without it.
 */
export function shortDate(date: Temporal.PlainDate, today: Temporal.PlainDate) {
	const text = t.dates.short(date.day, date.month);
	const away = Math.abs(today.until(date, { largestUnit: 'day' }).days);
	return away <= 183 ? text : t.dates.withYear(text, date.year);
}

/** "Thursday, 17 December", with the year when it isn't this one. */
export function longDate(date: Temporal.PlainDate, today: Temporal.PlainDate) {
	const text = t.dates.long(
		t.weekdays[date.dayOfWeek - 1]!,
		date.day,
		t.monthsGenitive[date.month - 1]!
	);
	return date.year === today.year ? text : t.dates.withYear(text, date.year);
}

/** The quick entry's "When": "Tomorrow · Saturday, 19 December", or the long date. */
export function whenText(date: Temporal.PlainDate, today: Temporal.PlainDate) {
	const days = today.until(date, { largestUnit: 'day' }).days;
	const word = days === 0 ? t.dates.today : days === 1 ? t.dates.tomorrow : null;
	const long = longDate(date, today);
	return word ? t.dates.relative(word, long) : long;
}

/** A month's title: its name and year, apart, as E2 greys the year. */
export function monthTitle(month: Temporal.PlainYearMonth) {
	return { name: t.months[month.month - 1]!, year: String(month.year) };
}

/** A repeat rule in words: "Svaki utorak", "Svaki mjesec 15. · do 1. 6.". */
export function repeatText(rule: Repeat, startDate: string, today: Temporal.PlainDate) {
	const words = t.repeat;
	const start = Temporal.PlainDate.from(startDate);
	let base: string;
	switch (rule.freq) {
		case 'daily':
			base = rule.interval === 1 ? words.daily : words.everyDays(rule.interval);
			break;
		case 'weekly': {
			const days = [...rule.days].sort();
			const list =
				days.join() === '1,2,3,4,5'
					? words.workdays
					: days.join() === '6,7'
						? words.weekend
						: days.length === 1
							? words.every[days[0]! - 1]!
							: days.map((day) => t.weekdaysShort[day - 1]!).join(', ');
			base = rule.interval === 1 ? list : words.everyWeeksOn(rule.interval, list);
			break;
		}
		case 'monthly': {
			const weekday = start.dayOfWeek - 1;
			base =
				rule.nth === null
					? rule.day >= 31
						? words.lastDay
						: words.monthlyDay(rule.day)
					: rule.nth === -1
						? words.monthlyLast(words.feminine[weekday]!, words.weekdaysLower[weekday]!)
						: words.monthlyNth(rule.nth, words.weekdaysLower[weekday]!);
			if (rule.interval > 1) base = `${base} (${words.everyMonths(rule.interval)})`;
			break;
		}
		case 'yearly':
			base =
				rule.interval === 1
					? words.yearly(rule.day, rule.month)
					: `${words.yearly(rule.day, rule.month)} (${words.everyYears(rule.interval)})`;
			break;
	}
	const parts = [capital(base)];
	if (rule.until) parts.push(words.until(shortDate(Temporal.PlainDate.from(rule.until), today)));
	if (rule.count) parts.push(words.count(rule.count));
	return words.join(parts);
}

/** Who tapped Done, and when: "Dad: done at 16:40", "Dad: done 12. 1.". */
export function doneText(
	done: Confirmation,
	members: ReadonlyArray<{ id: string; name: string }>,
	today: Temporal.PlainDate
) {
	const name = peopleText([done.byMember], members) || t.detail.unknownMember;
	const at = fromEpochMs(done.at);
	return at.toPlainDate().equals(today)
		? t.detail.doneBy(name, hhmm(at.toPlainDateTime()))
		: t.detail.doneByOn(name, shortDate(at.toPlainDate(), today));
}

/** What a profile does for an entry, with the time its last reminder comes at (the second line of "Reminder"). */
export function reminderText(profile: Profile, instance: Instance) {
	const words = t.reminderSummary[profile];
	if (instance.kind === 'task') return words.task;
	if (instance.allDay) return words.allDay;
	const event = { ...instance.event, profile, remind: null };
	const at = hhmm(
		reminderTimes({ ...instance, event })
			.at(-1)!
			.at.toPlainDateTime()
	);
	return event.travelMin ? words.travel(at) : words.timed(at);
}

/** An exact reminder: "Thursday, 14 January at 13:45", or for a repeat "the day before at 13:45". */
export function remindText(
	remind: Remind,
	entry: { date: string; repeats: boolean },
	today: Temporal.PlainDate
) {
	if (entry.repeats) return t.entry.remindAt(t.entry.daysBefore(remind.days), remind.time);
	const date = Temporal.PlainDate.from(entry.date).subtract({ days: remind.days });
	return t.entry.remindAt(whenText(date, today), remind.time);
}

/** "10:00–11:00", or "10:00" without an end. */
export function timeText(start: string | null, end: string | null) {
	if (!start) return '';
	return end ? t.dates.timeRange(start, end) : start;
}
