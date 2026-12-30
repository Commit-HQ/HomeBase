import type { ClientInit } from '@sveltejs/kit/hooks';
import { language } from '#lib/i18n';
import { watchInstall } from '#lib/installing.svelte.ts';
import { ensureTemporal } from '#lib/temporal.ts';

// Chrome may offer to install before any page has loaded, and fires its event only once.
const platformKnown = watchInstall();

// SvelteKit awaits this before it loads the first page, so every component can use Temporal and knows the
// platform for certain, Brave included.
export const init: ClientInit = async () => {
	document.documentElement.lang = language;
	await Promise.all([ensureTemporal(), platformKnown]);
};
