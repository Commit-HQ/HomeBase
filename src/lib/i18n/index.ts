// The app's language on this device, and its words. The choice is made once, when this first loads, so `t` is a
// plain constant everywhere; choosing another language in Family loads the app again (src/lib/language.ts).
//
// Outside a page (the Worker, the service worker, the tests) there's no device to ask, and `t` is Croatian: the
// Worker passes each device's own words to what it shares with the app (src/lib/reminder-words.ts).

import { en } from './en.ts';
import { hr, type Messages } from './hr.ts';
import { defaultLocale, isLocale, localeFor, type Locale } from './locale.ts';

export { defaultLocale, isLocale, localeFor, localeNames, locales, type Locale } from './locale.ts';
export type { Messages };

export const messages: Record<Locale, Messages> = { hr, en };

/** Where the choice is kept, beside the session (src/lib/session.svelte.ts). */
export const languageKey = 'homebase:language';

/** What a page has and the Worker, which compiles this too, doesn't. */
const page = globalThis as unknown as {
	document?: unknown;
	localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void };
	navigator: { languages: readonly string[] };
};

function chosen(): Locale {
	if (!page.document) return defaultLocale;
	const { languages } = page.navigator;
	try {
		const { localStorage } = page;
		const kept = localStorage.getItem(languageKey);
		if (isLocale(kept)) return kept;
		// In the family since before there was a choice, when the app was Croatian: it stays so.
		const known = JSON.parse(localStorage.getItem('homebase:session') ?? 'null') as {
			signedIn?: boolean;
		} | null;
		const first = known?.signedIn ? defaultLocale : localeFor(languages);
		localStorage.setItem(languageKey, first);
		return first;
	} catch {
		// Private browsing without storage: the browser's own language, every time.
		return localeFor(languages);
	}
}

export const language: Locale = chosen();

/** The interface's words. */
export const t: Messages = messages[language];
