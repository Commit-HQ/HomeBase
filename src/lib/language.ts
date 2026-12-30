// Choosing the app's language on this device (Family → This phone, and before signing in). Each device has its own:
// the app reads it as it loads (src/lib/i18n/index.ts), the server keeps it with the device and writes its pushes
// in it, and the service worker keeps it for the one line of its own. Browser-only.

import { api } from './api-client.ts';
import { language, languageKey, type Locale } from './i18n/index.ts';
import { session } from './session.svelte.ts';
import { indexedCache } from './store/cache.ts';

/**
 * Changes the language and loads the app again in it. Without a network the server hears of it at the next start
 * (`syncLanguage`), and until then its pushes stay in the old one.
 */
export async function chooseLanguage(next: Locale) {
	if (next === language) return;
	try {
		localStorage.setItem(languageKey, next);
	} catch {
		// No storage, no choice to keep: the app would come back in the browser's language.
		return;
	}
	if (session.signedIn) await api('PUT', '/api/language', { language: next }).catch(() => {});
	location.reload();
}

/** On every start: what the page says it's in, and the same language for the service worker and the server. */
export async function syncLanguage() {
	await indexedCache()
		.keepLanguage(language)
		.catch(() => {});
	const { me } = session;
	if (!me || (me.language ?? 'hr') === language) return;
	await api('PUT', '/api/language', { language });
	me.language = language;
}
