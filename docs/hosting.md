# Hosting HomeBase

One installation serves one family. It needs a [Cloudflare account](https://dash.cloudflare.com/sign-up); the free plan is enough.

## Deploy

You need Node.js 26 and this repository.

```sh
npm ci
npx wrangler login
cp .env.example .env
npm run deploy
```

Before the last command, decide on the address in `.env`:

- `HOMEBASE_DOMAIN=home.example.com` for a domain that's already in your Cloudflare account. Cloudflare makes the DNS record and the certificate.
- `HOMEBASE_DOMAIN=` left empty for `https://homebase.<your account>.workers.dev`.

**Choose before the family starts.** Sessions, the installed app and notifications belong to one address. After a change, every phone has to join and install again. The data stays.

`npm run deploy` builds the app, creates the two secrets if they're missing, and publishes. To see what it would publish without publishing, run `npm run deploy -- --dry-run`. If your account has several Workers, check with `npx wrangler whoami` that you're signed in to the right one.

## The two secrets

| Secret       | What it's for                                                                 |
| ------------ | ----------------------------------------------------------------------------- |
| `SETUP_CODE` | Sets up the family, and gets back in when no phone is signed in               |
| `VAPID_KEY`  | Signs notifications. Never replace it: every phone's notifications would stop |

They're kept in Cloudflare, with a copy in `.secrets/` that only you can read and Git ignores. Move the copies to a password manager. The scripts never print them.

If the setup code may have leaked, `npm run setup-code` replaces it. Then look through Family → Phones for a device you don't know.

## Set up the family

1. Open the address on your own phone or computer and enter the setup code.
2. Add everyone, children too, and say which one is you.
3. Install the app when it offers, and allow notifications. On an iPhone, notifications work only in the app added to the Home Screen.
4. For every other phone: Family → Add a phone, then scan the QR code with it. A code lasts 10 minutes and works once.

## A lost phone

On any other phone, open Family → Phones and tap Remove. That phone is signed out at once. If it was the only one, open the address on a new phone, choose "I have no other phone", and enter the setup code.

## Updating

```sh
git pull
npm ci
npm run deploy
```

The database migrates itself. Phones pick up a new version by themselves, by the second opening at the latest. Read [CHANGELOG.md](../CHANGELOG.md) first.

## Free plan limits

A family stays far below them. What the app does to keep it so:

- Pages and files are served as static assets, which don't count as Worker requests.
- Live connections hibernate, so an open app doesn't keep the server running.
- One alarm wakes the server when a reminder is due. It sends up to 40 notifications at a time, within the free plan's 50 outgoing requests per invocation, and continues right after.

Cloudflare's current numbers are in its [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [Workers](https://developers.cloudflare.com/workers/platform/limits/) documentation.

## Backups

HomeBase has no backup or restore of its own. A signed-in browser can open `/api/export` for a readable JSON copy, without sessions or secrets, but the app can't load it back. Cloudflare keeps [point-in-time recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#pitr-point-in-time-recovery-api) for the last 30 days of a SQLite-backed Durable Object, which takes some code to use.

## Something doesn't work

Open `/dijagnostika` in the app. It shows the version, whether the server and the live connection answer, the state of notifications on that device, and how late the last reminders came.

## Privacy, precisely

| Who                                 | What they can see                                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| The owner of the Cloudflare account | Everything. The data isn't end-to-end encrypted, and the owner also controls the code phones receive          |
| Cloudflare                          | Everything, technically. It's encrypted on their disks with their keys                                        |
| Google, Apple, Mozilla, Microsoft   | For notifications: that one was sent to a device, when, and how large. The words are encrypted for the device |
| Someone holding an unlocked phone   | What its owner sees. They can also add another device                                                         |
| Us, the people who wrote it         | Nothing. The app contacts only its own server                                                                 |

What the app does about it:

- A session is a random token in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie. The server keeps only its hash.
- Join codes last 10 minutes, work once, and all end after five wrong tries. Setup codes allow ten tries an hour for the whole installation, so someone who knows the address could keep the setup code busy, though not guess it.
- A strict Content Security Policy allows no script, font or image from elsewhere.
- Logs hold only unexpected errors, never titles or names.
