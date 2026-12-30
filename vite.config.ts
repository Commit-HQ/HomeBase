import { cloudflareTest } from '@cloudflare/vitest-plugin';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

// The commit a build comes from, "-dirty" with uncommitted changes, or "unknown" without Git (BubbleBoard's
// vite.config.ts). /dijagnostika shows it, so a phone's app can be traced to what it was built from.
function commit() {
	try {
		const git = (command: string) =>
			execSync(`git ${command}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
		const sha = git('rev-parse --short HEAD');
		return git('status --porcelain') ? `${sha}-dirty` : sha;
	} catch {
		return 'unknown';
	}
}
// One stamp for the whole build: Vite evaluates this file more than once per build, and SvelteKit names the
// global its chunks share after the version, so the environment keeps the first one.
const stamp = (process.env.BUILD_STAMP ??= Date.now().toString(36));

// SvelteKit 3 has no svelte.config.js: its options go to the plugin here.
export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Runes everywhere in the project; libraries decide for themselves.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// A single-page app (src/routes/+layout.ts): the shell is adapter-static's fallback, which
			// Cloudflare's static assets serve for every address that isn't a file (wrangler.jsonc).
			adapter: adapter({ fallback: 'index.html' }),
			// The version the service worker caches under and an open app compares with the server's. New
			// with every build, even of the same commit.
			version: { name: `${version}+${commit()}.${stamp}` },
			csp: {
				mode: 'hash',
				// A <meta> tag in the shell. Everything falls back to default-src, and SvelteKit adds the hash
				// of its inline bootstrap script. frame-ancestors can't be in a <meta> CSP (SvelteKit drops it),
				// so it's in static/_headers.
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					// SvelteKit's route announcer has one fixed inline style attribute. This allows exactly that
					// value, not inline styles in general; src/csp.test.ts fails when SvelteKit changes it.
					// Dynamic styles go through `style:prop` (CSSOM), which style-src doesn't govern.
					'style-src-attr': [
						'unsafe-hashes',
						'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='
					],
					'base-uri': ['none'],
					'form-action': ['self'],
					'object-src': ['none']
				}
			}
		})
	],
	build: {
		// Every asset is a file of its own rather than a data: URI, so the CSP stays 'self'-only.
		assetsInlineLimit: 0
	},
	server: {
		// `npm run dev` (scripts/dev.js) runs `wrangler dev` beside Vite; the API and its WebSocket go there.
		proxy: { '/api': { target: 'http://localhost:8787', ws: true } }
	},
	test: {
		// The property tests go through thousands of dates, which a busy or slower machine, such as CI's, needs more
		// than Vitest's five seconds for.
		testTimeout: 30_000,
		projects: [
			{
				extends: true,
				test: {
					name: 'app',
					include: ['src/**/*.test.ts'],
					exclude: ['src/**/*.svelte.test.ts'],
					environment: 'node'
				}
			},
			{
				// Runes as a screen runs them: Svelte's client build, where effects run and a derived value
				// wakes only what reads it when it changes (src/lib/store/reactive.svelte.test.ts).
				extends: true,
				resolve: { conditions: ['browser'] },
				test: {
					name: 'app-client',
					include: ['src/**/*.svelte.test.ts'],
					environment: './scripts/vitest-client.js'
				}
			},
			{
				// The time and calendar tests again on temporal-polyfill (src/lib/time/polyfill.setup.ts), as
				// phones without native Temporal run that code. Not the oracle test: the reference library is no
				// code of ours that reaches a phone.
				extends: true,
				test: {
					name: 'app-polyfill',
					include: ['src/lib/time/**/*.test.ts', 'src/lib/calendar/**/*.test.ts'],
					exclude: ['**/*.oracle.test.ts'],
					environment: 'node',
					setupFiles: ['src/lib/time/polyfill.setup.ts']
				}
			},
			{
				// The Worker and the Durable Object, in workerd, with wrangler.jsonc's bindings. The secrets are
				// fixed test values here, whatever a local .dev.vars holds: worker/family.test.ts types the setup
				// code in, and the VAPID key is one made for these tests only.
				plugins: [
					cloudflareTest({
						wrangler: { configPath: './wrangler.jsonc' },
						miniflare: {
							bindings: {
								SETUP_CODE: 'K7QM-2XR0-9TP1',
								VAPID_KEY:
									'RwKu3U_lL4JVakBoYXpOj-Cyz6qXaU0fXTOHE1ClkqU.iDaIW7jMSNEUKYs3maoWzFv30HPTPcczz2zczpA0pyA.0sK8K4H_wenQnjnKvUP8ZIhPq4-iZnH2KpsdyZ7JrPQ'
							}
						}
					})
				],
				test: { name: 'worker', include: ['worker/**/*.test.ts'] }
			}
		]
	}
});
