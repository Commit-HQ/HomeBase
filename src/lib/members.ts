// Members of the family: a name, a colour from the fixed palette in src/lib/ui/tokens.css
// (`[data-member]`), and an initial or an emoji. Children are ordinary members. Shared by the app and the
// Worker, which checks what it's sent with these.

/** The palette, in the order the colour picker shows it; `data-member` takes these names. */
export const memberColors = ['blue', 'orange', 'green', 'purple', 'rose', 'gold'] as const;
export type MemberColor = (typeof memberColors)[number];

export const maxNameLength = 40;
/** Far more than a family has. */
export const maxMembers = 30;

export function isMemberColor(value: unknown): value is MemberColor {
	return memberColors.includes(value as MemberColor);
}

const graphemes = (text: string) => [
	...new Intl.Segmenter('hr', { granularity: 'grapheme' }).segment(text)
];

/** A name as it's kept: no control characters, single spaces, trimmed. */
export function cleanName(value: string) {
	return value
		.replace(/\p{Cc}|\p{Cf}/gu, '')
		.replace(/\s+/g, ' ')
		.trim();
}

/** The first letter of a name, in capitals, for a member without a glyph of their own. */
export function initialOf(name: string) {
	return graphemes(cleanName(name))[0]?.segment.toLocaleUpperCase('hr') ?? '';
}

/**
 * Whether a glyph is one or two visible characters: an initial or two, or an emoji, which may be several code
 * points joined into one.
 */
export function isGlyph(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > 16) return false;
	if (/\s|\p{Cc}/u.test(value)) return false;
	const count = graphemes(value).length;
	return count >= 1 && count <= 2;
}

/** A glyph as typed, or the name's initial when nothing usable was typed. */
export function glyphFor(name: string, typed: string) {
	const glyph = typed.trim();
	return isGlyph(glyph) ? glyph : initialOf(name);
}
