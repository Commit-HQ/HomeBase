// What the build must give the phone, checked on its output. `npm run validate` builds
// before it tests; on its own, `npm test` skips these until there's a build.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const built = existsSync('build/index.html');

/** Every JavaScript file of the build, by its path from build/. */
function scripts(dir = 'build', prefix = ''): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = prefix ? `${prefix}/${entry.name}` : entry.name;
		if (entry.isDirectory()) return scripts(join(dir, entry.name), path);
		return entry.name.endsWith('.js') ? [path] : [];
	});
}

/** The chunks a script imports statically, which load with it, by their paths from build/. */
function staticImports(path: string): string[] {
	const code = readFileSync(join('build', path), 'utf8');
	const base = path.split('/').slice(0, -1);
	return [...code.matchAll(/(?:import|from)\s*["'](\.{1,2}\/[^"']+\.js)["']/g)].map(
		([, specifier]) => {
			const parts = [...base];
			for (const part of specifier!.split('/')) {
				if (part === '..') parts.pop();
				else if (part !== '.') parts.push(part);
			}
			return parts.join('/');
		}
	);
}

describe.skipIf(!built)('the build (after npm run build)', () => {
	const all = built ? scripts() : [];
	const html = built ? readFileSync('build/index.html', 'utf8') : '';

	it('loads the Temporal polyfill only as a chunk of its own, never with the app', () => {
		// src/lib/temporal.ts, which imports the polyfill only when `Temporal` is missing.
		const loaders = all.filter((path) =>
			readFileSync(join('build', path), 'utf8').includes('`Temporal`in globalThis')
		);
		expect(loaders).toHaveLength(1);
		const loader = readFileSync(join('build', loaders[0]!), 'utf8');
		const chunk = /import\(`\.\/([^`]+\.js)`\)/.exec(loader)?.[1];
		expect(chunk).toBeDefined();
		const polyfill = `${loaders[0]!.split('/').slice(0, -1).join('/')}/${chunk}`;
		// The chunk is temporal-polyfill: it defines Temporal and its types.
		expect(readFileSync(join('build', polyfill), 'utf8')).toMatch(
			/PlainYearMonth[\s\S]*ZonedDateTime/
		);

		// What the shell starts: its module scripts and preloads, and everything they import statically.
		const entries = [
			...html.matchAll(/(?:href|import\()\s*=?\s*["']\/?(_app\/[^"']+\.js)["']/g)
		].map((match) => match[1]!);
		expect(entries.length).toBeGreaterThan(0);
		const loaded = new Set<string>();
		const queue = [...entries];
		while (queue.length) {
			const path = queue.pop()!;
			if (loaded.has(path) || !existsSync(join('build', path))) continue;
			loaded.add(path);
			queue.push(...staticImports(path));
		}
		expect(loaded.has(loaders[0]!)).toBe(true);
		expect(loaded.has(polyfill)).toBe(false);
		expect(html).not.toContain(chunk);
	});

	it('has a service worker that caches under the build version', () => {
		const worker = readFileSync('build/service-worker.js', 'utf8');
		expect(worker).toContain('homebase-');
		expect(worker).toContain('skip-waiting');
	});

	it('has the icons the manifest and the notifications name', () => {
		for (const icon of [
			'icon-192.png',
			'icon-512.png',
			'icon-192-maskable.png',
			'icon-512-maskable.png',
			'apple-touch-icon.png',
			'badge-96.png'
		])
			expect(existsSync(`build/icons/${icon}`), icon).toBe(true);
	});
});
