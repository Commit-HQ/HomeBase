// Installing HomeBase and where a phone may join, after BubbleBoard's src/lib/install.ts. Plain
// functions of the user agent, shared by the app and the Worker (worker/manifest.ts); what needs the browser is
// in installing.svelte.ts.

import type { DeviceKind } from './api.ts';

/**
 * What installing takes on this device.
 *
 * - `ios`: Safari, or another browser on iPhone or iPad, adds HomeBase from its Share menu. The Home Screen app
 *   doesn't share Safari's storage, so a phone joins only in the app.
 * - `ios-in-app`: a browser inside another app (Viber, WhatsApp) can't add to the Home Screen, so the link is
 *   opened in Safari first.
 * - `android`: Chrome installs HomeBase, and the app it installs shares Chrome's cookies, so a phone joins in
 *   the browser and installs afterwards.
 * - `android-other`: another Android browser (Samsung Internet, Firefox) installs from its menu, with Chrome as
 *   the way out.
 * - `android-in-app`: a browser inside another app, and Brave, which adds only a shortcut that opens the
 *   browser (brave/brave-browser#56133), so the link is opened in Chrome first.
 * - `computer`: anything else. Not a target of v1, but a computer's browser is where it's used, so it joins
 *   there, as in BubbleBoard.
 */
export type InstallPlatform =
	'ios' | 'ios-in-app' | 'android' | 'android-other' | 'android-in-app' | 'computer';

/** Whether a device is an iPhone, iPad, or iPod touch. iPadOS reports itself as a Mac, which has no touch screen. */
export function isAppleTouch(userAgent: string, touchPoints: number) {
	return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
}

/**
 * Which install steps a device needs, from its user agent, how many touch points its screen takes, and whether
 * the browser says it's Brave, which hides in Chrome's user agent.
 */
export function installPlatform(
	userAgent: string,
	touchPoints: number,
	brave = false
): InstallPlatform {
	const ios = isAppleTouch(userAgent, touchPoints);
	if (!ios && !/Android/.test(userAgent)) return 'computer';
	// Browsers inside other apps name the app, or are Android's web view. On iPhone and iPad every real browser
	// says `Safari/`, and the web view inside an app doesn't.
	const inApp =
		/FBAN|FBAV|Instagram|LinkedInApp|Snapchat|TikTok|Line\/|MicroMessenger|GSA\/|Viber|WhatsApp|; wv\)/.test(
			userAgent
		) ||
		(ios && !/Safari\//.test(userAgent));
	if (ios) return inApp ? 'ios-in-app' : 'ios';
	if (inApp || brave) return 'android-in-app';
	const chrome =
		/Chrome\//.test(userAgent) &&
		!/SamsungBrowser|Firefox\/|EdgA\/|OPR\/|OPT\/|HuaweiBrowser|MiuiBrowser|UCBrowser|DuckDuckGo/.test(
			userAgent
		);
	return chrome ? 'android' : 'android-other';
}

/**
 * Whether a join or setup code may be used here: only where the session it makes stays with the
 * app. That is the installed app anywhere, an Android browser, whose installed app shares its cookies, and a
 * computer's browser. Safari on iPhone installs first, and a browser inside another app hands the link on.
 */
export function claimsHere(platform: InstallPlatform, standalone: boolean) {
	return (
		standalone || platform === 'android' || platform === 'android-other' || platform === 'computer'
	);
}

/**
 * The browser's name and major version from its user agent, for /dijagnostika: an installed app belongs to the
 * browser that installed it and has that browser's cookies, so seeing "Chrome" in the app and "Samsung
 * Internet" in the browser explains a join screen where a session was expected. Specific names come first,
 * since most browsers also claim to be Chrome or Safari. Brave says it's Chrome. Undefined when unknown.
 */
export function browserName(userAgent: string): string | undefined {
	const named: [RegExp, string][] = [
		[/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
		[/EdgA?\/(\d+)|EdgiOS\/(\d+)/, 'Edge'],
		[/OPR\/(\d+)|OPT\/(\d+)|OPiOS\/(\d+)/, 'Opera'],
		[/Firefox\/(\d+)|FxiOS\/(\d+)/, 'Firefox'],
		[/DuckDuckGo\/(\d+)|Ddg\/(\d+)/, 'DuckDuckGo'],
		[/MiuiBrowser\/(\d+)/, 'Mi Browser'],
		[/HuaweiBrowser\/(\d+)/, 'Huawei Browser'],
		[/UCBrowser\/(\d+)/, 'UC Browser'],
		[/Instagram (\d+)/, 'Instagram'],
		[/FBAV\/(\d+)/, 'Facebook'],
		[/Viber\/(\d+)/, 'Viber'],
		[/WhatsApp\/(\d+)/, 'WhatsApp'],
		[/GSA\/(\d+)/, 'Google'],
		[/; wv\).*Chrome\/(\d+)/, 'Android WebView'],
		[/CriOS\/(\d+)/, 'Chrome'],
		[/Chrome\/(\d+)/, 'Chrome'],
		[/Version\/(\d+)[\d.]* (?:Mobile\/\S+ )?Safari\//, 'Safari']
	];
	for (const [pattern, name] of named) {
		const match = pattern.exec(userAgent);
		if (!match) continue;
		const version = match.slice(1).find(Boolean);
		return version ? `${name} ${version}` : name;
	}
	// A web view inside an iPhone app that doesn't name itself.
	return isAppleTouch(userAgent, 0) ? 'WebKit' : undefined;
}

/** What the device list calls a device. */
export function deviceKind(userAgent: string, touchPoints = 0): DeviceKind {
	if (/iPhone|iPod/.test(userAgent)) return 'iphone';
	if (isAppleTouch(userAgent, touchPoints)) return 'ipad';
	if (/Android/.test(userAgent)) return 'android';
	return 'computer';
}

/**
 * The address that opens a link in Chrome on Android, from any other browser there: an Android intent naming
 * Chrome's package. The link's fragment, which carries the code, stays, since Android takes the intent's fields
 * from the last `#`, and browsers that don't know the package fall back to the link itself.
 */
export function chromeLink(link: string) {
	const { host, pathname, search, hash } = new URL(link);
	const fallback = encodeURIComponent(link);
	return `intent://${host}${pathname}${search}${hash}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
}

/** The address that opens a link in Safari on iPhone and iPad, from a browser inside another app (iOS 17+). */
export function safariLink(link: string) {
	return link.replace(/^https:/, 'x-safari-https:');
}

/**
 * Whether a browser, given a manifest without start_url, adds the app with the address of the page it was
 * added from, fragment and all, to a Home Screen app that doesn't share its storage: Safari and the other
 * browsers on iPhone and iPad, where WebKit falls back to the page's address. iPadOS reports a Mac; Safari on a
 * Mac gets the same manifest, which does no harm there. (BubbleBoard's `startsWhereAdded`.)
 */
export function startsWhereAdded(userAgent: string) {
	return (
		/iPhone|iPad|iPod/.test(userAgent) ||
		(/Macintosh/.test(userAgent) && !/Chrome\/|Firefox\/|Edg\//.test(userAgent))
	);
}
