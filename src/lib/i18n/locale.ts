// Which languages there are, apart from their words, for code that needs only the choice.

export const locales = ['hr', 'en'] as const;
export type Locale = (typeof locales)[number];

/** Each language as its own speakers call it. */
export const localeNames: Record<Locale, string> = { hr: 'Hrvatski', en: 'English' };

/** The language of everyone who hasn't said: the app was Croatian only before 0.8.0. */
export const defaultLocale: Locale = 'hr';

export const isLocale = (value: unknown): value is Locale => locales.includes(value as Locale);

/** Languages whose speakers read Croatian sooner than English. */
const readsCroatian = new Set(['hr', 'bs', 'sr', 'sh', 'cnr']);

/**
 * The app's language for a browser's preferred ones, as `navigator.languages` or an `Accept-Language` header
 * lists them, best first: the first that's English or read as Croatian, otherwise English.
 */
export function localeFor(preferred: readonly string[]): Locale {
	for (const tag of preferred) {
		const [language = ''] = tag.trim().toLowerCase().split(/[-_;]/);
		if (language === 'en') return 'en';
		if (readsCroatian.has(language)) return 'hr';
	}
	return 'en';
}
