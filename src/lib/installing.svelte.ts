// Installing, in the browser: which platform this is, whether the app runs installed, and
// Chrome's install prompt. Chrome on Android often doesn't offer to install by itself, so the app shows its own
// "Install HomeBase": it keeps `beforeinstallprompt` when Chrome fires it, from the first moment
// (src/hooks.client.ts), and falls back to the menu steps when it doesn't. /dijagnostika shows whether it
// fired. Browser-only; the pure rules are in install.ts.

import { installPlatform, type InstallPlatform } from './install.ts';

/** Chromium's install prompt event, which the DOM types don't describe. */
export type InstallPrompt = Event & {
	prompt(): Promise<void>;
	userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export const install = $state({
	platform: 'computer' as InstallPlatform,
	prompt: undefined as InstallPrompt | undefined,
	/** Whether Chrome fired `beforeinstallprompt` since the app started. */
	fired: false,
	/** Whether Chrome said it installed the app (`appinstalled`). */
	installed: false
});

/** Whether this is the installed app: a standalone window, or the Home Screen app on iPhone and iPad. */
export function isStandalone() {
	return (
		matchMedia('(display-mode: standalone)').matches ||
		(navigator as Navigator & { standalone?: boolean }).standalone === true
	);
}

/** How the app is shown, for /dijagnostika. */
export function displayMode() {
	for (const mode of ['fullscreen', 'standalone', 'minimal-ui'])
		if (matchMedia(`(display-mode: ${mode})`).matches) return mode;
	return (navigator as Navigator & { standalone?: boolean }).standalone ? 'standalone' : 'browser';
}

/**
 * Whether this browser is Brave, which says so only when asked. The app's start waits for the answer, so it
 * waits at most a second: a browser that never answers is taken for what its user agent says.
 */
async function isBrave() {
	const { brave } = navigator as Navigator & { brave?: { isBrave?: () => Promise<boolean> } };
	if (!brave?.isBrave) return false;
	try {
		const late = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1000));
		return (await Promise.race([brave.isBrave(), late])) === true;
	} catch {
		return false;
	}
}

/**
 * Starts listening for Chrome's prompt and finds the platform. Called once, before the app starts. The promise
 * settles once the platform is final: Brave hides in Chrome's user agent and says so only asynchronously, and a
 * screen that decided before then took Brave for Chrome and let a code be used where the session stays in
 * Brave, away from the app installed from Chrome (0.2.1). The app's start awaits it (src/hooks.client.ts).
 */
export function watchInstall(): Promise<void> {
	install.platform = installPlatform(navigator.userAgent, navigator.maxTouchPoints);
	const platformKnown = isBrave().then((brave) => {
		if (brave)
			install.platform = installPlatform(navigator.userAgent, navigator.maxTouchPoints, true);
	});
	addEventListener('beforeinstallprompt', (event) => {
		// Our own button asks instead of Chrome's mini bar, at the moment it's useful.
		event.preventDefault();
		install.prompt = event as InstallPrompt;
		install.fired = true;
	});
	addEventListener('appinstalled', () => {
		install.installed = true;
		install.prompt = undefined;
	});
	return platformKnown;
}

/** Shows Chrome's install dialog, if Chrome offered one. Whether it was accepted. */
export async function promptInstall() {
	const prompt = install.prompt;
	if (!prompt) return false;
	install.prompt = undefined;
	await prompt.prompt();
	const { outcome } = await prompt.userChoice;
	if (outcome === 'accepted') install.installed = true;
	return outcome === 'accepted';
}
