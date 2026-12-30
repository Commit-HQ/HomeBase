// The time and calendar tests (vitest projects `app` and `app-polyfill`) under several machine time zones
// (docs/calendar.md): the family's clock is Europe/Zagreb whatever the device's zone, so every run must
// give the same results. src/lib/purity.test.ts checks that each run really was in its zone.
//
// `npm run test:tz` runs them one zone after another and stops at the first that fails. The zones: UTC; the
// family's own; New York and Tokyo (the brief's); Lord Howe (half-hour summer time), St John's (a half-hour
// offset) and Kiritimati (+14, the date ahead of Zagreb's most of the day). The `worker` project isn't run:
// workerd is always in UTC, whatever TZ says.

import { spawnSync } from 'node:child_process';

const zones = [
	'UTC',
	'Europe/Zagreb',
	'America/New_York',
	'Asia/Tokyo',
	'Australia/Lord_Howe',
	'America/St_Johns',
	'Pacific/Kiritimati'
];

for (const zone of zones) {
	const started = performance.now();
	const run = spawnSync(
		'npx',
		['vitest', 'run', '--project', 'app', '--project', 'app-polyfill', '--reporter', 'dot'],
		{ stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, TZ: zone }, encoding: 'utf8' }
	);
	const seconds = ((performance.now() - started) / 1000).toFixed(1);
	const summary = run.stdout.match(/Tests\s+.*$/m)?.[0] ?? '';
	if (run.status !== 0) {
		process.stdout.write(run.stdout);
		console.error(`TZ=${zone}: failed (${seconds} s)`);
		process.exit(run.status ?? 1);
	}
	console.log(`TZ=${zone}: ${summary.replace(/\s+/g, ' ').trim()} (${seconds} s)`);
}
