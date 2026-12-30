# Changelog

What's new in each version of HomeBase, newest first. The version an installation runs is on `/dijagnostika`.

## 0.11.0 (2026-12-30)

The month on a computer, and a phone that can be found.

- **The calendar opens on the month on a computer too.** The whole month fits the screen, and the week is one click away, above it.
- **Ring someone's phone when they don't answer.** Family → Ring, beside a person, opens Apple's or Google's page for finding a phone and says what to tap there.

## 0.10.0 (2026-12-30)

The calendar, after a first day of real use.

- **Tap a day in the month to start an entry on it.** What's already on that day is listed under the field, with a way to open the day. Day · Week · Month is now above the month too, and holding a day offers its day and week.
- **A reminder can come at an exact time:** choose the day and the time of the notification, such as 13:45, or for a repeating entry how many days before.
- **Every kind of reminder says at what time it comes,** and what happens when nobody answers.
- **Lists can be dragged by their names** into the order you want.

## 0.9.0 (2026-12-30)

Press and hold.

- **Hold a thing to get what can be done with it;** on a computer, right click it. It works on lists, on what's on them, and on entries in the calendar. The ⋮ buttons open the same menu.
- **A list can have its own order.** Hold a thing and drag it to its place. What's ticked off keeps its place for next time.
- **Lists can be put in order too,** from the menu of any list.
- **Hold a day in the calendar** to start an entry on it, or an empty hour to start it then.

## 0.8.0 (2026-12-30)

English beside Croatian, and the first public source.

- **The app speaks Croatian and English.** Each device has its own language, under Family → This phone, and its notifications come in it. The first screens offer the other language too. Phones already in a family stay in Croatian.
- **The quick entry understands English:** "every other Tuesday 5pm swimming Marko travel 20 min until 30 June".
- The installation's address moved from `wrangler.jsonc` to `.env` (`HOMEBASE_DOMAIN`, see `.env.example`). `npm run deploy` stops when it isn't set.
- The documentation is in English.

## 0.7.0 (2026-12-23)

Lists for every day.

- **Every list is a post-it** in one of eight colours, the same on every phone.
- **What was on the list before is offered from the first letter,** what's bought most often lately first.
- **Each list has its order:** as entered, alphabetical, or as the family ticks things off in the shop, learned from every trip.
- A tick made without a signal keeps the time it was made.

## 0.6.0 (2026-12-23)

Polish on every screen.

- **Text follows the phone's text size,** up to twice as large, with nothing cut off.
- What's done stays readable, contrast is better, and screen readers announce messages.
- A saved edit closes its card and says so.
- Android's status bar shows a small house instead of a white square.
- `/dijagnostika` shows how many reminders were confirmed in the last four weeks.

## 0.5.1 (2026-12-23)

- **A reminder always reaches someone.** When nobody it's for can get notifications, it goes to everyone who can.
- Fixes in reminders after an outage, sync and lists.

## 0.5.0 (2026-12-23)

Shared lists.

- **Lists** have a place of their own. "milk, bread" adds two things, and a tap ticks one off for everyone.
- Everything about lists works without a network and is sent once it's back.
- An older app keeps working when the server learns new kinds of records.
- Fixed: a notification no longer waits for its icon to load.

## 0.4.0 (2026-12-22)

Reminders.

- **Reminders ask until someone answers:** three more times, ten minutes apart, counted from leaving when there's a way to go. Normal, Persistent or Quiet.
- **Done and Snooze** count for everyone, from the notification itself on Android or from the reminder's card.
- **"Now"** on the home screen shows what's waiting for you.
- **A morning and an evening review,** each on or off per person.
- Answers given without a network are sent later, even with the app closed where the browser allows it.

## 0.3.0 (2026-12-20)

The calendar.

- **Month, week and day,** with deadlines, bars for longer events, public holidays and when to leave.
- **The quick entry:** one line, with every row it understood shown before saving.
- **Repeating events,** changed one at a time, from a day on, or all at once. The 31st falls on a shorter month's last day.
- The calendar opens at once and offline, and changes appear on other phones right away.
- A wide layout for tablets and computers.

## 0.2.1 (2026-12-20)

- **Signing in moves from the browser to the installed app** with a code the app shows by itself.
- A family set up on a computer adds the first phone with a QR code.
- Shorter setup codes, and `npm run setup-code` to replace one.

## 0.2.0 (2026-12-20)

The family.

- Setting up with a code, members with colours, adding phones with a QR code, and removing them.
- Installing on Android and iPhone, and turning on notifications, step by step.
- Sessions that last 180 days from last use.

## 0.1.0 (2026-12-19)

The foundation: the installable app, its server, and time computed with Temporal.
