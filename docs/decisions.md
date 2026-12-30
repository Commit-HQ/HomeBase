# Decisions

What HomeBase does on purpose, and why. When a change would go against one of these, change this page in the same pull request.

## The product

**A reminder isn't finished when it's shown, only when it's answered.** A notification that disappears with a swipe is how things get missed. The last reminder of an occurrence comes up to three more times, ten minutes apart, and stops for everyone as soon as one person taps Done. Three and no more: an app that never stops gets its notifications switched off.

**Remind before leaving, not before starting.** With travel time entered, everything counts from the moment to leave.

**Never guess silently.** The quick entry shows every row it understood before saving and marks what it assumed. What it didn't understand stays in the title, where it's seen.

**A missing day is worse than an extra one.** "Every month on the 31st" falls on the last day of a shorter month, and 29 February on the 28th in other years. The iCalendar standard would skip them ([calendar.md](calendar.md#repeats)).

**Red means now.** It marks today and the present moment. An overdue thing is never red: the app informs, it doesn't scold.

**A reminder always reaches someone.** If nobody it's meant for can get notifications, it goes to everyone who can.

**All adults are equal.** There are no roles or permissions inside a family. Children are members without a phone, and an adult can lead for them.

**HomeBase doesn't ring a phone itself.** A web app can't make a silenced phone ring, and neither Apple nor Google lets another app start it. So Family → Ring opens their own page, and says what's left to do there. Signing in for someone would mean keeping the password of their account.

**Lists stay simple.** Colour and order are set once, in the list's form, or the order by dragging one thing. A list never rearranges itself while someone is shopping.

**A tap on a day of the month starts an entry.** It's what people expect of a calendar's grid. What the day already has is under the field, and the day and the week are in the switch above.

**Holding is a shortcut, never the only way.** Nothing on the screen says that something can be held, so whatever a long press or a right click does is also behind a visible button. It's one gesture with one meaning: what can be done with this. Things with a single action, such as a family member, don't have it.

## Language

**Each device has its own language.** One person in a family may prefer Croatian and another English, so the choice is under Family → This phone, and the server writes each device's notifications in its language. A new device starts in its browser's language, or English. What people typed is never translated.

**The quick entry reads the app's language only.** Reading both at once would make short words ambiguous.

**A few addresses and stored values are Croatian**, such as `/obitelj`, `?potvrdi=` and the reminder profile `obicno`. They're in installed apps, sent links and saved records, and renaming them would break those for no one's benefit.

## One installation, one family

**No accounts and no shared server.** A family runs its own copy, so there's no one in the middle to trust with its days, to pay, or to shut down.

**No end-to-end encryption.** The server has to work out reminders and write their words while every phone is asleep. It would also mean that a lost phone could take the family's data with it. What that costs is written plainly in the [hosting notes](hosting.md#privacy-precisely).

**Joining is a code, not a password.** A signed-in phone shows a code that lasts ten minutes and works once. A device stays signed in for 180 days after it was last used, and any phone can remove another.

**One address for good.** Sessions, the installed app and push subscriptions belong to an origin and don't move to another.

## The code

**Reminders are computed, never stored.** The same function, over the same records, runs on the server that sends them and in the app that shows them. An edit has nothing to reschedule, and the two can't disagree.

**The calendar's rules are our own code** and small, tested against a reference library that never ships ([calendar.md](calendar.md#tests)).

**Temporal, no date library.** Browsers without it load a polyfill; the others never download it.

**One Worker and one Durable Object.** A single object with SQLite gives order, transactions, an alarm and live connections with nothing else to run. An idle family costs nothing, because connections sleep.

**Every dependency needs a reason.** The app ships two: the conditional Temporal polyfill and a QR code generator.
