import { describe, expect, it } from 'vitest';
import {
	CROCKFORD,
	codeFromHash,
	groupCode,
	JOIN_CODE_LENGTH,
	normalizeCode,
	randomCode,
	readJoinCode,
	SETUP_CODE_LENGTH,
	setupCodeComplete,
	typingJoinCode,
	typingSetupCode
} from './codes.ts';

// The codes people type: read the same however they're typed, and never shown with a symbol
// that can be mistaken for another.

describe('the Crockford alphabet', () => {
	it('has 32 symbols, without I, L, O and U', () => {
		expect(CROCKFORD).toHaveLength(32);
		expect(new Set(CROCKFORD).size).toBe(32);
		for (const letter of 'ILOU') expect(CROCKFORD).not.toContain(letter);
	});
});

describe('normalizeCode', () => {
	it.each([
		['k7qm-2xrd', 'K7QM2XRD'],
		['K7QM2XRD', 'K7QM2XRD'],
		[' k7qm 2xrd ', 'K7QM2XRD'],
		['K7QM–2XRD', 'K7QM2XRD'],
		['oO0', '000'],
		['iIlL1', '11111'],
		['abcd-efgh-jkmn-pqrs-tvwx-yz01', 'ABCDEFGHJKMNPQRSTVWXYZ01']
	])('reads %j as %j', (typed, code) => expect(normalizeCode(typed)).toBe(code));
});

describe('readJoinCode', () => {
	it('takes 8 symbols in any case, with or without the dash, O as 0 and I/L as 1', () => {
		expect(readJoinCode('k7qm-2xrd')).toBe('K7QM2XRD');
		expect(readJoinCode('K7QM2XRD')).toBe('K7QM2XRD');
		expect(readJoinCode('a0b1-cOdL')).toBe('A0B1C0D1');
		expect(readJoinCode('ioli-loio')).toBe('10111010');
	});

	it('refuses what can’t be a code', () => {
		for (const typed of ['', 'K7QM', 'K7QM2XRDX', 'K7QM-2XRU', 'K7QM 2XR!', 'Ć7QM2XRD'])
			expect(readJoinCode(typed), typed).toBeUndefined();
	});
});

describe('showing a code', () => {
	it('groups it in fours', () => {
		expect(groupCode('K7QM2XRD')).toBe('K7QM-2XRD');
		expect(groupCode('ABCDEFGHJKMNPQRSTVWXYZ01')).toBe('ABCD-EFGH-JKMN-PQRS-TVWX-YZ01');
		expect(groupCode('')).toBe('');
	});

	it('formats it while it’s typed, dropping what can’t be in it', () => {
		expect(typingJoinCode('k7')).toBe('K7');
		expect(typingJoinCode('k7qm')).toBe('K7QM');
		expect(typingJoinCode('k7qm2')).toBe('K7QM-2');
		expect(typingJoinCode('K7QM-2XRD-EXTRA')).toBe('K7QM-2XRD');
		expect(typingJoinCode('k7 qm.2u!x')).toBe('K7QM-2X');
		expect(typingJoinCode('olio')).toBe('0110');
	});
});

describe('randomCode', () => {
	it('uses every symbol, and only those', () => {
		const seen = new Set(randomCode(4000));
		expect([...seen].sort().join('')).toBe([...CROCKFORD].sort().join(''));
	});

	it('maps a byte’s low five bits to a symbol, so none is likelier than another', () => {
		const counting = (bytes: Uint8Array<ArrayBuffer>) => bytes.map((_, index) => index);
		expect(randomCode(32, counting)).toBe(CROCKFORD);
		const high = (bytes: Uint8Array<ArrayBuffer>) => bytes.map((_, index) => 224 + index);
		expect(randomCode(32, high)).toBe(CROCKFORD);
	});

	it('makes codes of the lengths the plan names', () => {
		expect(readJoinCode(randomCode(JOIN_CODE_LENGTH))).toBeDefined();
		expect(SETUP_CODE_LENGTH).toBe(12);
		const setup = randomCode(SETUP_CODE_LENGTH);
		expect(setup).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
		expect(groupCode(setup)).toMatch(
			/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/
		);
		// 60 bits against 10 tries an hour for the whole installation.
		expect(2 ** (5 * SETUP_CODE_LENGTH)).toBeGreaterThan(1.15e18);
		expect(2 ** (5 * SETUP_CODE_LENGTH) / (10 * 24 * 365)).toBeGreaterThan(1e13);
	});
});

describe('the setup code field', () => {
	it('writes the code in groups of four as it’s typed, like the join code', () => {
		expect(typingSetupCode('k7')).toBe('K7');
		expect(typingSetupCode('k7qm')).toBe('K7QM');
		expect(typingSetupCode('k7qm2')).toBe('K7QM-2');
		expect(typingSetupCode('k7qm2xrd9')).toBe('K7QM-2XRD-9');
		expect(typingSetupCode('k7qm-2xrd-9tp1')).toBe('K7QM-2XRD-9TP1');
		// Pasted with spaces, en dashes, or the dash where the field would put it anyway.
		expect(typingSetupCode(' k7qm – 2xrd  9tp1 ')).toBe('K7QM-2XRD-9TP1');
		expect(typingSetupCode('K7QM-')).toBe('K7QM');
	});

	it('reads any case, O as 0 and I or L as 1, and drops what can’t be in a code', () => {
		expect(typingSetupCode('ko7q-mi2l')).toBe('K07Q-M121');
		expect(typingSetupCode('k7qm!2u.xrd')).toBe('K7QM-2XRD');
		expect(typingSetupCode('ćžš')).toBe('');
	});

	it('still takes a 24-symbol code made before 0.2.1, and nothing longer', () => {
		const old = 'abcd-efgh-jkmn-pqrs-tvwx-yz01';
		expect(typingSetupCode(old)).toBe('ABCD-EFGH-JKMN-PQRS-TVWX-YZ01');
		expect(typingSetupCode(`${old}-2345`)).toBe('ABCD-EFGH-JKMN-PQRS-TVWX-YZ01');
		expect(normalizeCode(typingSetupCode(old))).toBe(normalizeCode(old));
	});

	it('is ready to try once it has 12 symbols', () => {
		expect(setupCodeComplete('')).toBe(false);
		expect(setupCodeComplete('K7QM-2XRD-9TP')).toBe(false);
		expect(setupCodeComplete('K7QM-2XRD-!!!!')).toBe(false);
		expect(setupCodeComplete('k7qm 2xrd 9tpl')).toBe(true);
		expect(setupCodeComplete('ABCD-EFGH-JKMN-PQRS-TVWX-YZ01')).toBe(true);
	});

	it('gives the server what it compares: the same normalised code however it was typed', () => {
		for (const typed of ['k7qm-2xro-9tpl', 'K7QM2XR09TP1', ' K7QM 2XR0 9TPI '])
			expect(normalizeCode(typingSetupCode(typed))).toBe('K7QM2XR09TP1');
	});
});

describe('codeFromHash', () => {
	it('finds the code in a join link’s fragment', () => {
		expect(codeFromHash('#kod=K7QM2XRD')).toBe('K7QM2XRD');
		expect(codeFromHash('#kod=k7qm-2xrd')).toBe('K7QM2XRD');
		expect(codeFromHash('kod=K7QM2XRD')).toBe('K7QM2XRD');
		expect(codeFromHash('#kod=K7QM')).toBeUndefined();
		expect(codeFromHash('')).toBeUndefined();
		expect(codeFromHash('#other=1')).toBeUndefined();
	});
});
