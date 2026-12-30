import { describe, expect, it } from 'vitest';
import {
	browserName,
	chromeLink,
	claimsHere,
	deviceKind,
	installPlatform,
	safariLink,
	startsWhereAdded,
	type InstallPlatform
} from './install.ts';

// Which install steps a phone gets, and where it may use a code, from real user agents.

const agents = {
	iphoneSafari:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 27_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Mobile/15E148 Safari/604.1',
	iphoneChrome:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/144.0.7559.95 Mobile/15E148 Safari/604.1',
	iphoneViber:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Viber/25.1.0',
	iphoneWhatsApp:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
	ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Safari/605.1.15',
	androidChrome:
		'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Mobile Safari/537.36',
	samsung:
		'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
	androidFirefox: 'Mozilla/5.0 (Android 15; Mobile; rv:134.0) Gecko/134.0 Firefox/134.0',
	androidWebView:
		'Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/144.0.0.0 Mobile Safari/537.36',
	androidFacebook:
		'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Mobile Safari/537.36 [FBAN/EMA;FBLC/hr_HR;FBAV/400.0.0.0]',
	macChrome:
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36',
	windowsEdge:
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36 Edg/144.0.0.0'
};

describe('installPlatform', () => {
	it.each([
		['iphoneSafari', 5, 'ios'],
		['iphoneChrome', 5, 'ios'],
		['iphoneViber', 5, 'ios-in-app'],
		['iphoneWhatsApp', 5, 'ios-in-app'],
		['ipad', 5, 'ios'],
		['androidChrome', 5, 'android'],
		['samsung', 5, 'android-other'],
		['androidFirefox', 5, 'android-other'],
		['androidWebView', 5, 'android-in-app'],
		['androidFacebook', 5, 'android-in-app'],
		['macChrome', 0, 'computer'],
		['ipad', 0, 'computer'],
		['windowsEdge', 0, 'computer']
	] as [keyof typeof agents, number, InstallPlatform][])(
		'%s with %i touch points is %s',
		(agent, touchPoints, platform) =>
			expect(installPlatform(agents[agent], touchPoints)).toBe(platform)
	);

	it('sends Brave, which hides in Chrome’s user agent, to Chrome', () => {
		expect(installPlatform(agents.androidChrome, 5, true)).toBe('android-in-app');
	});
});

describe('claimsHere', () => {
	it('uses a code only where the session stays with the app', () => {
		const claims = (platform: InstallPlatform) => claimsHere(platform, false);
		// Chrome's installed app shares its cookies; a computer's browser is where it's used.
		expect(claims('android')).toBe(true);
		expect(claims('android-other')).toBe(true);
		expect(claims('computer')).toBe(true);
		// Safari's Home Screen app doesn't share Safari's storage; an in-app browser hands the link on.
		expect(claims('ios')).toBe(false);
		expect(claims('ios-in-app')).toBe(false);
		expect(claims('android-in-app')).toBe(false);
		// The installed app always may.
		for (const platform of ['ios', 'ios-in-app', 'android-in-app'] as const)
			expect(claimsHere(platform, true)).toBe(true);
	});
});

describe('browserName', () => {
	const more = {
		iphoneFirefox:
			'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/146.0 Mobile/15E148 Safari/605.1.15',
		iphoneEdge:
			'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 EdgiOS/144.0.3719.0 Mobile/15E148 Safari/605.1.15',
		androidEdge:
			'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Mobile Safari/537.36 EdgA/144.0.0.0',
		androidOpera:
			'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Mobile Safari/537.36 OPR/90.0.0.0',
		macSafari:
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Safari/605.1.15',
		macFirefox:
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 15.7; rv:146.0) Gecko/20100101 Firefox/146.0',
		iphoneInstagram:
			'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 400.0.0.0 (iPhone17,1; iOS 26_1; hr_HR; hr)'
	};

	it.each([
		[agents.androidChrome, 'Chrome 144'],
		[agents.samsung, 'Samsung Internet 27'],
		[agents.androidFirefox, 'Firefox 134'],
		[agents.androidWebView, 'Android WebView 144'],
		[agents.androidFacebook, 'Facebook 400'],
		[agents.iphoneSafari, 'Safari 27'],
		[agents.iphoneChrome, 'Chrome 144'],
		[agents.iphoneViber, 'Viber 25'],
		[agents.ipad, 'Safari 27'],
		[agents.macChrome, 'Chrome 144'],
		[agents.windowsEdge, 'Edge 144'],
		[more.iphoneFirefox, 'Firefox 146'],
		[more.iphoneEdge, 'Edge 144'],
		[more.androidEdge, 'Edge 144'],
		[more.androidOpera, 'Opera 90'],
		[more.macSafari, 'Safari 27'],
		[more.macFirefox, 'Firefox 146'],
		[more.iphoneInstagram, 'Instagram 400']
	])('reads %s as %s', (userAgent, name) => expect(browserName(userAgent)).toBe(name));

	it('says WebKit for an iPhone app’s web view that names nothing, and nothing for the unknown', () => {
		expect(browserName(agents.iphoneWhatsApp)).toBe('WebKit');
		expect(browserName('curl/8.7.1')).toBeUndefined();
		expect(browserName('')).toBeUndefined();
	});

	it('tells apart the two browsers of the case that stranded the owner', () => {
		expect(browserName(agents.samsung)).not.toBe(browserName(agents.androidChrome));
	});
});

describe('deviceKind', () => {
	it('names the device for the device list', () => {
		expect(deviceKind(agents.iphoneSafari)).toBe('iphone');
		expect(deviceKind(agents.ipad, 5)).toBe('ipad');
		expect(deviceKind(agents.ipad, 0)).toBe('computer');
		expect(deviceKind(agents.samsung)).toBe('android');
		expect(deviceKind(agents.windowsEdge)).toBe('computer');
	});
});

describe('links into another browser', () => {
	const link = 'https://homebase.example/pridruzi#kod=K7QM2XRD';

	it('opens Chrome on Android with the code still in the fragment', () => {
		expect(chromeLink(link)).toBe(
			'intent://homebase.example/pridruzi#kod=K7QM2XRD#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fhomebase.example%2Fpridruzi%23kod%3DK7QM2XRD;end'
		);
	});

	it('opens Safari on iPhone', () => {
		expect(safariLink(link)).toBe('x-safari-https://homebase.example/pridruzi#kod=K7QM2XRD');
	});
});

describe('startsWhereAdded', () => {
	it('is true for browsers on iPhone and iPad and Safari on a Mac, not for Chrome', () => {
		expect(startsWhereAdded(agents.iphoneSafari)).toBe(true);
		expect(startsWhereAdded(agents.iphoneChrome)).toBe(true);
		expect(startsWhereAdded(agents.ipad)).toBe(true);
		expect(startsWhereAdded(agents.androidChrome)).toBe(false);
		expect(startsWhereAdded(agents.macChrome)).toBe(false);
	});
});
