# The calendar's rules

What `src/lib/time` and `src/lib/calendar` promise. The server and the app run the same code, so both are held to this page.

## Time

An entry has a local date and, if it isn't all day, a local time. Both belong to one zone, `Europe/Zagreb`. An instant is made with Temporal's `disambiguation: 'compatible'`: a time the spring change skips moves an hour later (02:30 becomes 03:30), and a time the autumn change repeats means the first one.

"An hour before" is real time. "The evening before at 20:00" is the calendar day before, at 20:00 on the clock.

## Entries

| Kind      | Has                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------- |
| **Event** | A first and last day (both included, at most 366 days), and optionally a start and an end time |
| **Task**  | A deadline: one day, no time                                                                   |

Either may have members, someone who leads, a first step, travel time, a reminder profile or an exact reminder, and a repeat.

## Repeats

A rule is JSON in the event: `freq`, `interval`, and either `until` (a date, included), `count`, or neither. The start date is always the first occurrence.

| Rule                          | Stored as                     | As an RRULE                                                          |
| ----------------------------- | ----------------------------- | -------------------------------------------------------------------- |
| Every _n_ days                | `daily`                       | `FREQ=DAILY`                                                         |
| Weekly on chosen days         | `weekly`, `days` 1–7          | `FREQ=WEEKLY;WKST=MO;BYDAY=TU,TH`                                    |
| Monthly on the 1st–28th       | `monthly`, `day`              | `FREQ=MONTHLY;BYMONTHDAY=15`                                         |
| Monthly on the 29th or 30th   | `monthly`, `day`              | `RSCALE=GREGORIAN;FREQ=MONTHLY;BYMONTHDAY=30;SKIP=BACKWARD`          |
| Monthly on the 31st, last day | `monthly`, `day: 31`          | `FREQ=MONTHLY;BYMONTHDAY=-1`                                         |
| Monthly on the _n_-th weekday | `monthly`, `nth` 1–4          | `FREQ=MONTHLY;BYDAY=2TU`                                             |
| Monthly on the last weekday   | `monthly`, `nth: -1`          | `FREQ=MONTHLY;BYDAY=-1FR`                                            |
| Yearly                        | `yearly`, `month`, `day`      | `FREQ=YEARLY;BYMONTH=5;BYMONTHDAY=4`                                 |
| Yearly on 29 February         | `yearly`, `month: 2, day: 29` | `RSCALE=GREGORIAN;FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;SKIP=BACKWARD` |

**Where this differs from RFC 5545.** The standard skips a date that doesn't exist, so "monthly from the 31st" has seven occurrences a year. Here the day moves back to the month's last. RFC 7529's `SKIP=BACKWARD` says the same thing.

That holds for the first month too, which is why the day is part of the rule. "Every month on the 30th", entered on 10 February, starts on 28 February and goes on to 30 March. Read from its start date, it would be stuck on the 28th.

## Exceptions

One occurrence of a series can be cancelled or moved. The exception is stored by the date the _rule_ gives, never the moved one, with the id `<event>_<date>`, so two phones changing the same occurrence write the same record.

- **Only this one** writes an exception.
- **This and following** ends the old series the day before and starts a new one with what's left of the count. Later exceptions go along if the new rule still gives their dates.
- **All** changes the event, and removes exceptions for dates its rule no longer gives.

## Reminders

Everything counts from the **anchor**: the start, or the moment to leave when there's travel time. An all-day event's anchor is 8:00, a task's 9:00 on its day.

| Profile        | Stored as | Reminders                                                                                                 | Asks again |
| -------------- | --------- | --------------------------------------------------------------------------------------------------------- | ---------- |
| **Normal**     | `obicno`  | The evening before at 20:00; 60 min before the anchor                                                     | Yes        |
| **Persistent** | `uporno`  | 9:00 three, two and one days before; the evening before at 20:00; 8:00 that day; 30 min before the anchor | Yes        |
| **Quiet**      | `tiho`    | At the anchor                                                                                             | No         |

An **exact reminder**, `remind: { days, time }`, takes the place of the profile's: one reminder at that time on the clock, that many days before (0 to 60) the occurrence's day. It belongs to the occurrence's day, so it moves with it, and a repeating entry gets it every time. It asks again like the last reminder of a profile, until someone answers.

- **Asking again** means three more times, ten minutes apart, after the last reminder in the row.
- **The evening before** is part of the evening review, so it isn't sent twice. The reviews come at 7:30 and 20:00, each person can turn them off, and an empty one isn't sent.
- **Done** ends an occurrence's reminders for everyone, and undoing it brings back only those still to come.
- **Snooze** moves them for everyone: ten minutes, an hour, or the same time tomorrow. Then it asks again as before.
- **Entered late,** after its last reminder would have come, an event reminds ten minutes before the anchor, or at the anchor if that has passed too. A task entered on its own day reminds an hour later.
- **It goes to** the event's members who have a phone, and whoever leads. When a child is among them and nobody leads, or nobody is named, it goes to everyone. The same goes when none of them can get notifications.
- **After an outage** the server sends an occurrence's latest reminder only, and drops one more than an hour late for something that has begun.

## Holidays

Croatian public holidays by the current law, on which people don't work, computed for any year. Easter comes from the Gregorian computus, and Easter Monday and Corpus Christi from it.

## The quick entry

`parse(text, today, members, language)` turns one line into an entry. It's a pure function and never throws. The rows it returns are shown before anything is saved.

What it reads, in either language: days and dates, times and ranges, parts of the day, durations, repeats and their ends, members, who leads, travel time, the first step, the reminder profile, and that something is a deadline.

- Letter case and diacritics don't matter.
- The longest reading at each place wins. A second date or time stays in the title.
- A weekday is the next one after today. For a deadline, today counts too: an earlier deadline is safer.
- A date without a year is the next such date.
- A time without a day is today, or tomorrow if it has passed.
- Every assumption is returned as a `guess`, and the form says it under the row.
- What's left is the title.

The languages differ in their words and patterns (`parse-hr.ts`, `parse-en.ts`); what these mean together is shared (`parse.ts`). In English, `5/6` is 5 June, as in Europe. The tables `parse.cases.ts` and `parse-en.cases.ts` are the full specification, sentence by sentence.

## Tests

- **Examples** for each rule here, and tables of sentences for the parsers.
- **Properties** with `fast-check`: the expansion equals a slow day-by-day definition, no period loses its occurrence, windows add up wherever they're split.
- **A reference:** repeats are compared with `rrule-temporal` through the RRULEs above.
- **Clock changes:** every quarter of an hour over several years, across both changes.
- **Twice over:** on native Temporal and on the polyfill, and with the machine set to seven time zones.
- **On real phones:** `/dijagnostika` runs the self-check in the browser that will be used.
