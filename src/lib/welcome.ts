// The steps right after joining, in order, as plain rules of the platform:
//
// - `install`: a phone that joined in its browser (Android) installs next. The step also shows a handoff code,
//   in case the installed app turns out not to share the browser's cookies.
// - `notifications`: one explained tap, where the browser can do notifications.
// - `phone`: a computer, which joins in the browser, offers to add the person's phone by QR (0.2.1).
//
// The app remembers which step is next (session.svelte.ts), so closing it in between continues there.

import type { InstallPlatform } from './install.ts';

export type Welcome = 'install' | 'notifications' | 'phone';

/** The first step after "That's me", or none. */
export function welcomeAfterJoining(
	platform: InstallPlatform,
	standalone: boolean,
	notifications: boolean
): Welcome | undefined {
	if (!standalone && (platform === 'android' || platform === 'android-other')) return 'install';
	return notifications ? 'notifications' : welcomeAfterNotifications(platform);
}

/** What comes once notifications are on, refused, or not possible here. */
export function welcomeAfterNotifications(platform: InstallPlatform): Welcome | undefined {
	return platform === 'computer' ? 'phone' : undefined;
}
