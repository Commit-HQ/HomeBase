// The time and calendar code decides dates from its arguments alone (docs/calendar.md): no device clock or
// zone except through `now()`/`today()` in src/lib/time/index.ts, no locale formatting, and no Temporal read
// when a module loads, so the polyfill can be put in place first (src/lib/temporal.ts). Outside the folders the
// Worker's tsconfig includes, as it reads files with Node.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const folders = ['src/lib/time', 'src/lib/calendar'];
const banned = [
	/new Date\b/,
	/\bDate\.now\b/,
	/getTimezoneOffset/,
	/toLocale/,
	/\bIntl\./,
	/Temporal\.Now/
];

const sources = folders.flatMap((folder) =>
	readdirSync(folder)
		.filter(
			(name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.setup.ts')
		)
		.map((name) => join(folder, name))
);

describe('the machine', () => {
	// `npm run test:tz` runs the suite under several zones; this proves each run really was in its zone.
	it.runIf(process.env.TZ)(`is in the zone TZ names (${process.env.TZ})`, () => {
		expect(Temporal.Now.timeZoneId()).toBe(process.env.TZ);
		expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(process.env.TZ);
	});
});

describe('the time and calendar code', () => {
	it('loads without Temporal', async () => {
		const saved = globalThis.Temporal;
		// @ts-expect-error: gone on purpose, as in a browser before the polyfill has loaded.
		delete globalThis.Temporal;
		try {
			const calendar = await import('#lib/calendar');
			await import('#lib/calendar/selfcheck.ts');
			await import('#lib/time');
			expect(typeof calendar.instances).toBe('function');
		} finally {
			globalThis.Temporal = saved;
		}
	});

	it('reads no clock, zone or locale of the device', () => {
		expect(sources.length).toBeGreaterThan(15);
		const found: string[] = [];
		for (const file of sources) {
			const lines = readFileSync(file, 'utf8').split('\n');
			lines.forEach((line, i) => {
				if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
				for (const pattern of banned)
					if (pattern.test(line)) found.push(`${file}:${i + 1}: ${line.trim()}`);
			});
		}
		// The one allowed place: `now()` in src/lib/time/index.ts, which `today()` uses.
		expect(found).toEqual([
			`src/lib/time/index.ts:12: return Temporal.Now.zonedDateTimeISO(ZONE);`
		]);
	});
});
