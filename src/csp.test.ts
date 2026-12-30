import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sha256 = (text: string) => `sha256-${createHash('sha256').update(text).digest('base64')}`;

// SvelteKit's route announcer has one inline style attribute, which the CSP in vite.config.ts allows by hash.
// In SvelteKit 3 it's in src/runtime/components/root.svelte. An update that changes it needs a new hash.
it('allows the route announcer style of the installed SvelteKit', () => {
	const root = readFileSync(
		'node_modules/@sveltejs/kit/src/runtime/components/root.svelte',
		'utf8'
	);
	const style = /id="svelte-announcer"[^>]*?\sstyle="([^"]+)"/.exec(root)?.[1];
	expect(style).toBeDefined();
	expect(readFileSync('vite.config.ts', 'utf8')).toContain(`'${sha256(style!)}'`);
});

it('keeps frame-ancestors in static/_headers, which a <meta> CSP cannot set', () => {
	expect(readFileSync('static/_headers', 'utf8')).toMatch(
		/^\/\*\n(?: {2}.+\n)*? {2}Content-Security-Policy: frame-ancestors 'none'$/m
	);
});

// The shell is adapter-static's fallback page; static assets serve it with no Worker to add headers, so its CSP
// is the <meta> tag. `npm run validate` builds before it tests.
describe.skipIf(!existsSync('build/index.html'))('the built shell (after npm run build)', () => {
	const html = existsSync('build/index.html') ? readFileSync('build/index.html', 'utf8') : '';
	const csp = /<meta http-equiv="content-security-policy" content="([^"]+)"/i.exec(html)?.[1] ?? '';
	const directive = (name: string) =>
		csp
			.split(';')
			.map((part) => part.trim().split(/\s+/))
			.find(([key]) => key === name)
			?.slice(1) ?? [];

	it('has a strict CSP <meta>', () => {
		expect(directive('default-src')).toEqual(["'self'"]);
		expect(directive('base-uri')).toEqual(["'none'"]);
		expect(directive('object-src')).toEqual(["'none'"]);
		expect(directive('script-src')).not.toContain("'unsafe-inline'");
		expect(directive('style-src')).not.toContain("'unsafe-inline'");
	});

	it('allows each inline script by its hash and nothing else inline', () => {
		const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
			(match) => match[1]!
		);
		expect(inline.length).toBeGreaterThan(0);
		for (const script of inline) expect(directive('script-src')).toContain(`'${sha256(script)}'`);
		expect(html).not.toMatch(/\sstyle="/);
	});
});
