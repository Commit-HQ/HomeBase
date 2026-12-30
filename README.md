<p align="center">
  <img src="static/icons/icon-192.png" width="96" alt="">
</p>

<h1 align="center">HomeBase 🏡</h1>

<p align="center">
  <strong>The family calendar that doesn’t give up.</strong><br>
  A free, open-source app that keeps reminding until someone says “done”.
</p>

<p align="center">
  <a href="#run-it-locally">Try it</a> ·
  <a href="docs/hosting.md">Host your own</a> ·
  <a href="#contributing">Contribute</a>
</p>

---

“I thought _you_ were picking her up.” 😬

A calendar entry is easy to make and easy to miss. HomeBase reminds whoever is responsible, in time to leave the house and not when it's already starting. It asks again until someone confirms, and then everyone can see that it's taken care of.

No sign-ups, no ads, no tracking. Each family runs its own copy, on its own free Cloudflare account.

## What it does

- ✍️ **One line is enough.** Type or dictate “tomorrow 5pm dentist Ema travel 20 min” and check what it understood.
- 🔔 **Reminders that wait for an answer.** An hour before you have to leave, then three more times. “Done” from one phone settles it for all.
- 🚗 **It knows about the way there.** You're told when to leave, not when it starts.
- 👟 **A first step.** “Find the health card” is easier to begin than “dentist”.
- ☀️ **A morning and an evening review.** What's on today, what's on tomorrow, on each person's own phone.
- 🛒 **Shared lists.** Post-its in the family's colours that offer what you usually buy and learn the order you walk through the shop.
- 📶 **Works without a signal.** New entries, answers and lists wait on the phone and are sent once it's back.
- 🌍 **Croatian and English**, chosen on each device, installable on Android and iPhone.

Why it behaves the way it does is written down in [docs/decisions.md](docs/decisions.md).

## Run it locally

You need **Node.js 26** and npm. No Cloudflare account required.

```sh
npm ci
npm run dev
```

Open the address it prints. The app asks for a setup code, which the first run wrote to `.dev.vars`. Type it, add a few people, and the family is yours. The full walkthrough is in [docs/development.md](docs/development.md).

## Built small on purpose

Svelte 5 and SvelteKit in strict TypeScript, Tailwind CSS v4, and `Temporal` for everything about time. It runs on one Cloudflare Worker with one SQLite-backed Durable Object, which keeps the family's data, sends its reminders and tells open phones about changes.

No UI library, no calendar library, no ORM, no analytics, no separate backend. The phone gets as little code as possible, and we'd like a curious parent to be able to read the whole thing.

## Host it for your family

One installation is one family, and Cloudflare's free plan is plenty for it. [docs/hosting.md](docs/hosting.md) walks through deploying, your own address, adding phones, and what to do when one is lost.

HomeBase was made for a family in Croatia: it keeps time in the `Europe/Zagreb` zone and shows Croatian public holidays, whichever language you choose. If you live elsewhere, that's the first thing we'd love help with.

Not sure where to start? Write to us at [commit-devs@proton.me](mailto:commit-devs@proton.me) and we'll gladly help you get going.

## Privacy, honestly

Your family's data is in your own Cloudflare account and nowhere else, and it travels encrypted. It is **not** end-to-end encrypted: the server reads the calendar, because it's the server that works out the reminders and writes them. So whoever controls that Cloudflare account can read it, and so can Cloudflare. Notifications pass through Google's and Apple's push services encrypted, so they can't read them. The details are in the [hosting notes](docs/hosting.md#privacy-precisely).

## Contributing

Pull requests, ideas, and bug reports are all welcome. 💛

- Run `npm run validate` before opening a pull request. CI runs the same checks and never deploys.
- Add interface copy to both `src/lib/i18n/en.ts` and `hr.ts`.
- Bundling a new asset or library? Add its license to `static/third-party-notices.txt`.

Conventions live in the [architecture notes](docs/architecture.md), and the rules of time, repeats and reminders in [docs/calendar.md](docs/calendar.md).

## Made by Commit

[Commit](https://github.com/Commit-HQ) is a small team building free, open-source apps for the everyday problems regular people face. HomeBase is the calendar we needed at home. If it gets your family out of the door on time too, that's the whole point.

## License

[GNU AGPL v3.0](LICENSE). Bundled fonts and libraries keep their own licenses, listed in [`static/third-party-notices.txt`](static/third-party-notices.txt).
