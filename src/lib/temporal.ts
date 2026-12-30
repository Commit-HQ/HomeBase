// Temporal in the browser. Native in Chrome 144+ and Safari 27.3+; anywhere else the polyfill
// loads before the app starts (src/hooks.client.ts). It's a chunk of its own, which a phone with native
// Temporal never downloads, and the service worker caches it like the rest of the build.

/** Where this page's Temporal came from, for /dijagnostika. */
export const temporal = { source: 'native' as 'native' | 'polyfill' };

/** Makes sure `Temporal` exists, loading the polyfill only where it doesn't. */
export async function ensureTemporal() {
	if ('Temporal' in globalThis) return;
	await import('temporal-polyfill/global');
	temporal.source = 'polyfill';
}
