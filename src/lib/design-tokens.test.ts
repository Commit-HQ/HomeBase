// The design discipline: screens and components speak only the
// roles of src/lib/ui/tokens.css, never a raw colour, and never ask which theme is on; and no element has a
// style attribute, which the strict CSP blocks: dynamic styles go through
// `style:prop`, colours of members through `data-member`. One test per file, named by its path.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..');

const RULES: { name: string; pattern: RegExp; only?: RegExp; except?: RegExp }[] = [
	{
		name: 'a colour literal (#hex, rgb(), hsl(), oklch()): add a role to src/lib/ui/tokens.css',
		pattern:
			/(?<![\w&])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b(?![-\w])|(?<![\w-])(?:rgba?|hsla?|oklch|oklab)\(/g
	},
	{
		name: 'a theme variant (dark:, light:): a component never knows the theme, the roles change instead',
		pattern: /(?<![\w-])(?:dark|light):(?=[\w[!@*-])/g
	},
	{
		name: 'a Tailwind palette colour or white/black: use a role',
		pattern:
			/\b(?:bg|text|border|ring|outline|fill|stroke|from|via|to|divide|shadow|accent|caret|decoration)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/g
	},
	{
		name: 'a style attribute (the CSP blocks a static one; a dynamic one goes through cssText): use classes or style:prop',
		pattern: /(?<![\w:-])style\s*=/g,
		only: /\.svelte$/
	},
	{
		name: 'a fixed text size, which ignores the text size set on the phone: use fs-<px> (tokens.css)',
		pattern: /(?<![\w-])text-\[[\d.]+(?:px|rem)\]/g,
		only: /\.svelte$/,
		// Drawn to measure: the calendar's grids and their day names, the small month, a letter in a circle.
		except: /\/(?:MonthGrid|TimeGridView|SidePanel|CalendarScreen|Avatar)\.svelte$/
	}
];

/** Files that may hold a raw value, and why. Keep it short. */
const ALLOWED: Record<string, string> = {
	'src/lib/ui/tokens.css': 'where the palette and the roles are defined',
	'src/app.html': "theme-color metas mirror tokens.css's canvas: a <meta> can't read CSS",
	'worker/manifest.ts': "the manifest's background and theme colour mirror tokens.css's canvas",
	'src/lib/design-tokens.test.ts': 'this test'
};

function sourceFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return sourceFiles(path);
		if (!/\.(svelte|ts|css|html)$/.test(entry.name) || /\.d\.ts$/.test(entry.name)) return [];
		return [path];
	});
}

const files = [...sourceFiles(join(ROOT, 'src')), ...sourceFiles(join(ROOT, 'worker'))]
	.map((path) => relative(ROOT, path))
	.filter((path) => !(path in ALLOWED))
	.sort();

describe('design tokens', () => {
	it('finds the sources', () => {
		expect(files).toContain('src/lib/ui/Button.svelte');
		expect(files).toContain('src/app.css');
	});

	it.each(files)('%s speaks only theme roles', (path) => {
		const text = readFileSync(join(ROOT, path), 'utf8');
		const found = RULES.filter(
			({ only, except }) => (!only || only.test(path)) && !except?.test(path)
		).flatMap(({ name, pattern }) =>
			[...text.matchAll(pattern)].map((match) => {
				const line = text.slice(0, match.index).split('\n').length;
				return `${path}:${line} ${match[0]} — ${name}`;
			})
		);
		expect(found).toEqual([]);
	});

	it('catches what it should', () => {
		const hit = (text: string) => RULES.some(({ pattern }) => text.match(pattern));
		expect(hit('color: #15171a;')).toBe(true);
		expect(hit('background: rgba(0, 0, 0, 0.5)')).toBe(true);
		expect(hit('class="dark:bg-canvas"')).toBe(true);
		expect(hit('class="bg-white"')).toBe(true);
		expect(hit('<div style="top: 0">')).toBe(true);
		expect(hit('<div style={css}>')).toBe(true);
		expect(hit('class="text-[15px]"')).toBe(true);
		expect(hit('class="fs-15 text-sm"')).toBe(false);
		expect(hit('<div style:top="{y}px">')).toBe(false);
		expect(hit('class="bg-canvas text-ink-muted"')).toBe(false);
		expect(hit("href='#main'")).toBe(false);
	});
});
