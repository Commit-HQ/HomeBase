# Development

You need Node.js 26 (`.nvmrc`; Volta reads it from `package.json`) and npm.

```sh
npm ci
npm run dev
```

The first run writes a setup code and a notifications key into `.dev.vars`, which Git ignores. Open the printed address, enter the `SETUP_CODE` from that file, and add a family. The data is in `.wrangler/`; delete `.wrangler/state` to start over.

## Commands

| Command                           | What it does                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm run dev`                     | Vite and `wrangler dev` together. Vite passes `/api` on, the WebSocket too. Arguments go to Vite       |
| `npm run build`                   | Copies the fonts and builds the app into `build/`                                                      |
| `npm run preview`                 | The last build, served as Cloudflare serves it                                                         |
| `npm run check`                   | Types: generated bindings, Svelte, the service worker, the Worker                                      |
| `npm run lint` / `npm run format` | Checks / fixes formatting                                                                              |
| `npm test`                        | Vitest: the app in Node, Svelte's effects, time again on the polyfill, and the Worker in workerd       |
| `npm run test:tz`                 | The time and calendar tests with the machine in seven time zones                                       |
| `npm run validate`                | All of the above, in the order CI runs it. Run it before a pull request                                |
| `npm run smoke -- dev`            | Starts the servers on an empty database and walks through access over HTTP. `-- built` tests the build |
| `npm run smoke -- dev --browser`  | The same through every screen in headless Chrome, with accessibility checks and screenshots            |
| `npm run gen`                     | Regenerates `worker-configuration.d.ts` after a change in `wrangler.jsonc`                             |
| `npm run icons`                   | Redraws the icons                                                                                      |
| `npm run deploy`                  | Publishes to your own Cloudflare account ([hosting.md](hosting.md))                                    |
| `npm run setup-code`              | Replaces your installation's setup code                                                                |

`npm run validate` builds before it tests, because some tests read the build. The smoke test needs Chrome. Its screenshots go to `.wrangler/screens/`, at 390 × 844 in light and dark, plus one with text at twice the size. It runs the app in Croatian, with a pass in English. The two modes use their own ports and can run at once; start them a few seconds apart.

The app needs a secure context: use `localhost` or `https://`. A plain `http://` network address opens, but without notifications or offline use.

## Changing things

- **Words** go into both `src/lib/i18n/hr.ts` and `en.ts`. The English file has the Croatian one's type, so a missing sentence fails `npm run check`.
- **The quick entry** has a grammar per language (`parse-hr.ts`, `parse-en.ts`) and a table of sentences for each. Add the sentence first.
- **The database** changes with a new step at the end of `migrations` in `worker/family.ts`. A step that has been released never changes.
- **A new API route** goes in `signedIn()` in `worker/family.ts` and in the list of protected routes in `worker/access.test.ts`.
- **A new screen** needs a stop in `scripts/smoke.js`, so it's checked in both themes and with large text.
- **A dependency** needs a good reason. Versions are pinned exactly.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): `feat: …`, `fix: …`, `docs: …`.

## Releasing

Changes collect on `main` and go out together as a version.

1. Add the version's entry at the top of `CHANGELOG.md`, `## 0.9.0 (date)` and a few plain lines about what's new, and commit it.
2. `npm version minor` (or `patch`, `major`) raises the version, commits it, and tags the commit `v0.9.0`. It stops before committing when the changelog has no entry for the new version; put `package.json` and `package-lock.json` back and start again from step 1.
3. `git push --follow-tags`. The tag gets its GitHub release, with the changelog entry as its notes. Nothing is deployed: every family updates its own installation.
