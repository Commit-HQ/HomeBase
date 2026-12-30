import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { cleanName, glyphFor, initialOf, isGlyph, memberColors } from './members.ts';
import { readPayload } from './push.ts';

describe('members', () => {
	it('have a colour for every name the palette in tokens.css defines', () => {
		const tokens = readFileSync('src/lib/ui/tokens.css', 'utf8');
		const defined = new Set(
			[...tokens.matchAll(/\[data-member='(\w+)'\]/g)].map((match) => match[1])
		);
		expect([...defined].sort()).toEqual([...memberColors].sort());
	});

	it('keep names clean and take their initial in capitals', () => {
		expect(cleanName('  Ema \n Marija\u0000 ')).toBe('Ema Marija');
		expect(initialOf(' ema')).toBe('E');
		expect(initialOf('čedo')).toBe('Č');
		expect(initialOf('')).toBe('');
	});

	it('take an initial, two letters or an emoji as a glyph, and nothing longer', () => {
		for (const glyph of ['E', 'EM', 'Č', '🦊', '👧🏽', '👨‍👩‍👧', '🇭🇷'])
			expect(isGlyph(glyph), glyph).toBe(true);
		for (const glyph of ['', 'EMA', ' E', 'E E', '🦊🦊🦊', 42, null])
			expect(isGlyph(glyph)).toBe(false);
		expect(glyphFor('Ema', '')).toBe('E');
		expect(glyphFor('Ema', ' 🦊 ')).toBe('🦊');
		expect(glyphFor('ema', 'way too long')).toBe('E');
	});
});

describe('push payloads (the service worker’s reading)', () => {
	it('keeps what it knows and drops the rest', () => {
		expect(readPayload({ title: 'T', body: 'B', tag: 'x', url: '/?potvrdi=a/2026-12-20' })).toEqual(
			{
				title: 'T',
				body: 'B',
				tag: 'x',
				url: '/?potvrdi=a/2026-12-20'
			}
		);
		expect(
			readPayload({
				title: 'T',
				tag: 'x',
				url: '/',
				actions: [
					{ action: 'done', title: 'Gotovo' },
					{ action: 'snooze', title: 'Odgodi 10 min' },
					{ action: 'third', title: 'Treća' }
				],
				extra: 'ignored'
			})
		).toEqual({
			title: 'T',
			tag: 'x',
			url: '/',
			actions: [
				{ action: 'done', title: 'Gotovo' },
				{ action: 'snooze', title: 'Odgodi 10 min' }
			]
		});
	});

	it('refuses anything that would open another site, or isn’t a payload', () => {
		for (const url of [
			'https://evil.example/',
			'//evil.example/',
			'/\\evil.example',
			'javascript:x'
		])
			expect(readPayload({ title: 'T', tag: 'x', url })).toBeUndefined();
		for (const value of [null, 'text', 42, { title: 'T' }, { tag: 'x', url: '/' }])
			expect(readPayload(value)).toBeUndefined();
	});
});
