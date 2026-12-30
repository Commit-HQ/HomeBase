# Architecture

One repository, one Worker, one address.

```text
phone ── static files ──────────────► Cloudflare Static Assets (build/)
      ── /api/*, WebSocket ─► Worker (worker/index.ts) ─► Family, a Durable Object with SQLite
                                                              └─ alarm ─► push services ─► phone
```

```text
src/
  lib/
    calendar/         The calendar's rules: repeats, reminders, grids, holidays, the quick entry's parser
    time/             The family's zone and conversions, on Temporal
    i18n/             Croatian and English interface copy, and the choice between them
    store/            Records on the phone: IndexedDB, sync, the outbox
    views/            Records turned into what a screen draws, without Svelte
    calendar-ui/      The calendar's screens and sheets
    lists-ui/         The lists' screens
    family/           Members, phones, this device's settings
    onboarding/       Setting up, joining, installing, allowing notifications
    ui/               Shared components, design tokens, fonts
  routes/             Addresses; the calendar's four are drawn by the layout
  service-worker/     Offline shell, notifications and their buttons
worker/
  index.ts            Checks the request, serves the manifest, hands the rest to the family's object
  family.ts           The object: migrations, access, API, live connections, the alarm
  calendar.ts         Events, exceptions, confirmations
  lists.ts            Lists and their items
  reminders.ts        What's due, and its words
  push.ts             Web Push encryption and signing
scripts/              Development, secrets, deploying, icons, the smoke test
static/               Icons, headers, third-party notices
```

## Serving

SvelteKit builds a single-page app with no server rendering. Cloudflare serves `build/` as static assets and answers any address that isn't a file with the shell, so opening the app never runs the Worker. Only `/api/*` does.

`worker/index.ts` checks `Origin` on WebSocket handshakes and on requests that change something, and sets the API's security headers. The manifest comes from the Worker because an iPhone must get one without `start_url`: the app added to its Home Screen then opens at the address it was added from, which carries the join code.

## The family's object

All state is in one Durable Object, `idFromName('family')`. Migrations run in its constructor, from the version in the `schema_version` table.

Every synced record has an `id` made on the phone, a `rev`, and a `deleted` mark. Each written row takes the next `rev` from one counter, so `GET /api/sync?since=<rev>` returns exactly what a phone is missing. The app names the kinds of record it knows, so an older app keeps working when a new kind appears. Writes are idempotent by `id`, and the last one wins.

The live connection only speeds things up. The server sends each change to open phones, and a phone that missed some asks for them with `sync`. The connection uses the WebSocket Hibernation API, and pings are answered without waking the object.

## Access

`GET /api/state`, `POST /api/setup`, `POST /api/join`, `POST /api/join/claim` and the manifest are public. Everything else goes through `requireSession`.

A setup or join code gives a ticket that lasts ten minutes and works once, for "Who are you?". Claiming it makes the session. A join code can be tied to the member who asked for it, which is how signing in moves from a phone's browser to the app installed from it.

## Reminders

`src/lib/calendar/schedule.ts` works out an occurrence's reminders from its records ([calendar.md](calendar.md#reminders)). After every change the object sets its one alarm to the next instant. When it fires, whatever fell due since the last time goes into the `pushes` queue and is sent, at most 40 at once. Each message is written in the language of the device it goes to, then encrypted for it (RFC 8291) and signed (RFC 8292) with Web Crypto.

The service worker shows the notification and answers its buttons. Done and Snooze go through the same outbox as the app's own changes, so they work without a signal and reach the server once. iPhones show no buttons, so a tap opens the reminder's card.

## Offline

The service worker keeps the shell and every built file. The app draws from IndexedDB first and then syncs. New entries, answers and everything about lists wait in the outbox. Editing or deleting a calendar entry needs the network, because two phones changing one series apart can't be merged sensibly.

A new version installs in the background and takes over while the app is hidden, or at a cold start.

## Language

`src/lib/i18n/index.ts` chooses the language once, as the app loads: the device's saved choice, or else its browser's language. `t` is then a constant, and a change saves the choice and reloads. The server keeps each device's language with its session. Code shared with the Worker takes the words as a parameter.

## Time

Dates and times are stored as local text (`2027-01-14`, `17:00`) in one zone, `ZONE` in `src/lib/time`. `src/lib/time` and `src/lib/calendar` run in the browser and in the Worker, take the current time as an argument, and never touch `Temporal` while loading, because the polyfill may not be there yet. `src/lib/purity.test.ts` holds them to it.

## Interface conventions

- All words are in the dictionaries, none in components. Sentences with values are functions.
- Colours come from the roles in `src/lib/ui/tokens.css`. `src/lib/design-tokens.test.ts` fails on any colour elsewhere.
- Text sizes are `fs-<px>`, which follow the phone's text size. What holds text has a minimum height, not a fixed one.
- Buttons are `Button.svelte`. Targets are at least 44 px. Sheets are native `<dialog>` elements.
- No `style=` attributes and no inline scripts: the Content Security Policy blocks them. Dynamic values use `style:prop={…}`.
- Imports are `#lib/…` with the file's extension.
