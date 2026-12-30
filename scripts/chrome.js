// Headless Chrome for scripts/smoke.js, driven over the DevTools protocol in real time, so timers, the service
// worker and the WebSocket run as on a phone. Each `openChrome()` is a fresh profile, which is a fresh cookie jar:
// another phone. It can pretend to be an iPhone or an Android phone (user agent and touch), switch between the
// light and dark themes, and take screenshots at a phone's 390 × 844. Every CSP violation is collected.
//
// CHROME names the browser, or it's in its usual place on macOS. Profiles live in the project's ignored
// .wrangler/ and are removed when their browser closes; `closeAll()` closes any still open, and `killAll()` is
// the last resort as the process exits.

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const open = new Set();
let nextPort = 9333;

/** Where the browsers' DevTools ports start, so two runs at once don't share one. */
export function portsFrom(port) {
	nextPort = port;
}

/** Closes every browser still open, and removes its profile. */
export async function closeAll() {
	await Promise.all([...open].map(({ close }) => close()));
}

/** Kills every browser still running, at once, for process.on('exit'), which can't wait. */
export function killAll() {
	for (const { browser, profile } of open) {
		browser.kill('SIGKILL');
		try {
			rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
		} catch {
			// Chrome was still writing; .wrangler/ is ignored, and the next run starts with a new profile.
		}
	}
	open.clear();
}

export const userAgents = {
	android:
		'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Mobile Safari/537.36',
	iphone:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
	iphoneInstagram:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 400.0.0.0 (iPhone17,1; iOS 26_1; hr_HR; hr)'
};

/** What `shots()` found wrong on the screens it took: `{ screen, problem }`. */
export const found = [];

/** axe-core's rules, run inside the page. Only the tests have it; the app never does. */
const axe = readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

/** WCAG 2.2 A and AA, and axe's own good practice, on what's on the screen now. */
const audit = `(async () => {
	const { violations } = await axe.run(document, {
		runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
		resultTypes: ['violations'],
		preload: false
	});
	// A day in the month says everything on it in full words, where the cell shows short ones and dots.
	const inFull = (id, target) => id === 'label-content-name-mismatch' && document.querySelector(target[0])?.closest('[data-calendar="month"]');
	return violations.flatMap(({ id, nodes }) => nodes.filter(({ target }) => !inFull(id, target)).map(({ target, any, all, none }) =>
		id + ': ' + target.join(' ') + ' — ' + ([...any, ...all, ...none][0]?.message ?? '')));
})()`;

/** What doesn't fit: a page wider than the screen, a control off its edge, words sticking out of a control. */
const misfits = `(() => {
	const layer = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
	const out = [];
	const wide = document.scrollingElement.scrollWidth;
	if (wide > innerWidth) out.push('the page is ' + wide + ' px wide on a screen of ' + innerWidth);
	const name = (element) => element.tagName.toLowerCase() + ' “' + (element.getAttribute('aria-label') ?? element.textContent).trim().replace(/\\s+/g, ' ').slice(0, 40) + '”';
	const scrolls = (element) => { for (let up = element.parentElement; up; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowX)) return true; return false; };
	for (const element of layer.querySelectorAll('button, a, input, textarea, select, h1, h2, h3, p, label')) {
		if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
		const { left, right, width } = element.getBoundingClientRect();
		if (width && (left < -0.5 || right > innerWidth + 0.5) && !(layer === document.body && scrolls(element))) out.push(name(element) + ' ends at ' + Math.round(right));
		if (!element.matches('button, a') || element.closest('[data-calendar], [data-mini]')) continue;
		if (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1) out.push(name(element) + ' is cut: ' + element.scrollWidth + '×' + element.scrollHeight + ' in ' + element.clientWidth + '×' + element.clientHeight);
	}
	return out;
})()`;

/**
 * In the service worker: remembers what it has shown. On a Mac, Chrome keeps notifications in the system's own
 * centre, and `getNotifications()` may leave one out that was shown a moment ago, or for good (measured
 * 2026-12-23: every push arrived and was shown, one in six wasn't listed), so a test can't rely on the list.
 */
const remember = `(() => {
	if (globalThis.__shown) return true;
	const kept = (globalThis.__shown = new Map());
	const { showNotification } = ServiceWorkerRegistration.prototype;
	const { close } = Notification.prototype;
	ServiceWorkerRegistration.prototype.showNotification = async function (title, options) {
		await showNotification.call(this, title, options);
		kept.set(options.tag, { title, options });
	};
	Notification.prototype.close = function () {
		kept.delete(this.tag);
		close.call(this);
	};
	return true;
})()`;

const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/**
 * A new headless Chrome with one page, 390 × 844 at 2×.
 * @param {{ userAgent?: string, touch?: boolean, screens?: string, standalone?: boolean, noTemporal?: boolean, languages?: string }} options
 *   `screens`: where screenshots go; `standalone`: the page answers `(display-mode: standalone)` as an installed
 *   app does; `noTemporal`: pages have no `Temporal`, as Safari before 27.3, so the app loads the polyfill.
 *   `languages`: what the browser prefers, which is what a new device's app starts in.
 *   Its profile is its own cookie jar either way, as an installed app from another browser would have.
 */
export async function openChrome({
	userAgent,
	touch = Boolean(userAgent),
	screens,
	standalone = false,
	noTemporal = false,
	languages = 'hr-HR,hr'
} = {}) {
	const chrome =
		process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
	mkdirSync('.wrangler', { recursive: true });
	const profile = mkdtempSync('.wrangler/chrome-');
	const port = nextPort++;
	const browser = spawn(
		chrome,
		[
			'--headless=new',
			'--disable-gpu',
			'--no-first-run',
			'--no-default-browser-check',
			'--hide-scrollbars',
			`--accept-lang=${languages}`,
			`--user-data-dir=${profile}`,
			`--remote-debugging-port=${port}`,
			'about:blank'
		],
		{ stdio: 'ignore' }
	);
	const entry = { browser, profile, close: () => close() };
	open.add(entry);

	async function close() {
		open.delete(entry);
		devtools?.close();
		if (browser.exitCode === null && browser.signalCode === null) {
			const exited = new Promise((resolve) => browser.once('exit', resolve));
			browser.kill('SIGTERM');
			await exited;
		}
		// Chrome's helper processes may still be finishing a write for a moment.
		rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
	}

	/** @type {WebSocket | undefined} */
	let devtools;
	/** @type {string[]} */
	const errors = [];
	let id = 0;
	/** @type {(method: string, params?: object) => Promise<any>} */
	let send;
	try {
		let target;
		for (let tries = 0; !target && tries < 80; tries++) {
			try {
				const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
				target = targets.find((candidate) => candidate.type === 'page');
			} catch {
				await sleep(0.25);
			}
		}
		if (!target) throw new Error('Chrome did not start');
		const socket = new WebSocket(target.webSocketDebuggerUrl);
		devtools = socket;
		await new Promise((resolve, reject) => {
			socket.addEventListener('open', resolve);
			socket.addEventListener('error', reject);
		});
		send = (method, params = {}) =>
			new Promise((resolve, reject) => {
				const mine = ++id;
				const listener = ({ data }) => {
					const message = JSON.parse(String(data));
					if (message.id !== mine) return;
					socket.removeEventListener('message', listener);
					if (message.error) reject(new Error(`${method}: ${message.error.message}`));
					else resolve(message.result);
				};
				socket.addEventListener('message', listener);
				socket.send(JSON.stringify({ id: mine, method, params }));
			});
		await send('Emulation.setDeviceMetricsOverride', {
			width: 390,
			height: 844,
			deviceScaleFactor: 2,
			mobile: Boolean(userAgent)
		});
		// Uncaught errors, for the report when a flow fails.
		socket.addEventListener('message', ({ data }) => {
			const message = JSON.parse(String(data));
			if (message.method === 'Runtime.exceptionThrown') {
				const { exceptionDetails } = message.params;
				errors.push(exceptionDetails.exception?.description ?? exceptionDetails.text);
			} else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
				errors.push(
					message.params.args
						.map((arg) => arg.description ?? arg.value ?? '')
						.join(' ')
						.slice(0, 2000)
				);
			}
		});
		await send('Runtime.enable');
		// Without the Page domain on, Chrome ran none of the scripts below on new documents (found in 0.2.1):
		// the CSP check of 0.2.0 saw no violations whatever happened.
		await send('Page.enable');
		if (userAgent) await send('Emulation.setUserAgentOverride', { userAgent });
		if (touch)
			await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
		// Every CSP violation the page meets, from its first script on.
		await send('Page.addScriptToEvaluateOnNewDocument', {
			source: `addEventListener('securitypolicyviolation', (event) => (globalThis.__violations ??= []).push(event.violatedDirective + ' ' + (event.blockedURI || event.sample)), true);`
		});
		// Every screen title the page showed, in order, so a flow can tell a screen never appeared.
		await send('Page.addScriptToEvaluateOnNewDocument', {
			source: `(() => { const seen = (globalThis.__headings = []); new MutationObserver(() => { const text = document.querySelector('h1')?.textContent.trim(); if (text && seen.at(-1) !== text) seen.push(text); }).observe(document, { subtree: true, childList: true, characterData: true }); })();`
		});
		// The installed app: display-mode queries answer as a standalone window's would. Real MediaQueryLists
		// ('all' matches, 'not all' doesn't), so listeners work as usual.
		if (noTemporal)
			await send('Page.addScriptToEvaluateOnNewDocument', {
				source: 'delete globalThis.Temporal;'
			});
		if (standalone)
			await send('Page.addScriptToEvaluateOnNewDocument', {
				source: `(() => { const real = matchMedia.bind(window); window.matchMedia = (query) => /display-mode/.test(query) ? real(/display-mode:\\s*standalone/.test(query) ? 'all' : 'not all') : real(query); })();`
			});
	} catch (error) {
		await close();
		throw error;
	}

	/** Runs an expression in the page and returns its value (awaited). */
	async function evaluate(expression) {
		const { result, exceptionDetails } = await send('Runtime.evaluate', {
			expression,
			returnByValue: true,
			awaitPromise: true
		});
		if (exceptionDetails)
			throw new Error(
				`${expression}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`
			);
		return result.value;
	}

	/** Waits until an expression is truthy, and returns it. */
	async function until(expression, seconds = 8) {
		const end = Date.now() + seconds * 1000;
		for (;;) {
			const value = await evaluate(expression).catch(() => undefined);
			if (value) return value;
			if (Date.now() > end) throw new Error(`waited ${seconds} s for ${expression}`);
			await sleep(0.1);
		}
	}

	/** A script that finds the visible button or link whose text, label, or one of whose parts, is `text`. */
	const finder = (text, within = 'document') => {
		const wanted = JSON.stringify(text);
		return `[...(${within}).querySelectorAll('button, a')].find((element) => element.checkVisibility() && (element.textContent.trim() === ${wanted} || element.getAttribute('aria-label') === ${wanted} || [...element.querySelectorAll('span')].some((part) => part.textContent.trim() === ${wanted})))`;
	};

	/** The window's size, as `viewport()` last set it. */
	let size = { width: 390, height: 844, deviceScaleFactor: 2 };

	/** The same screen on the smallest phone, and with the phone's text made larger: everything still fits. */
	async function inspect(name) {
		if (size.width >= 1024) return;
		const mobile = Boolean(userAgent);
		const cases = [
			['at 320 px', { width: 320, scale: 1 }],
			['with text × 1.3', { width: size.width, scale: 1.3 }],
			['with text × 2', { width: size.width, scale: 2 }]
		];
		for (const [how, { width, scale }] of cases) {
			await send('Emulation.setDeviceMetricsOverride', { ...size, width, mobile });
			await send('Emulation.setEmulatedOSTextScale', { scale });
			await sleep(0.08);
			for (const problem of await evaluate(misfits))
				found.push({ screen: `${name} ${how}`, problem });
			// The largest text, for the eyes too.
			if (scale !== 2) continue;
			const { data } = await send('Page.captureScreenshot', { format: 'png' });
			writeFileSync(`${screens}/${name}-text2.png`, Buffer.from(data, 'base64'));
		}
		await send('Emulation.setEmulatedOSTextScale', {});
		await send('Emulation.setDeviceMetricsOverride', { ...size, mobile });
		await sleep(0.08);
	}

	/** The id of the page's service worker registration, once the DevTools ServiceWorker domain has told it. */
	let registration;
	/** The script that moves the page's clock. */
	let shifted;

	/** Runs an expression in the app's service worker, which DevTools treats as a page of its own. */
	async function inWorker(expression) {
		const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
		const target = targets.find(({ type }) => type === 'service_worker');
		if (!target) throw new Error('no service worker is running');
		const socket = new WebSocket(target.webSocketDebuggerUrl);
		try {
			await new Promise((resolve, reject) => {
				socket.addEventListener('open', resolve);
				socket.addEventListener('error', reject);
			});
			const { result, exceptionDetails } = await new Promise((resolve, reject) => {
				socket.addEventListener('message', ({ data }) => {
					const message = JSON.parse(String(data));
					if (message.id !== 1) return;
					if (message.error) reject(new Error(message.error.message));
					else resolve(message.result);
				});
				socket.send(
					JSON.stringify({
						id: 1,
						method: 'Runtime.evaluate',
						params: { expression, returnByValue: true, awaitPromise: true }
					})
				);
			});
			if (exceptionDetails)
				throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
			return result.value;
		} finally {
			socket.close();
		}
	}

	const page = {
		send,
		inWorker,
		/** Allows notifications, and hands the service worker a push as the browser's push service would. */
		async push(payload) {
			const { origin } = new URL(await evaluate('location.href'));
			if (!registration) {
				// It refuses every permission it isn't given, and Background Sync is one.
				await send('Browser.grantPermissions', {
					permissions: ['notifications', 'backgroundSync'],
					origin
				});
				const known = new Promise((resolve) => {
					devtools.addEventListener('message', ({ data }) => {
						const { method, params } = JSON.parse(String(data));
						if (method !== 'ServiceWorker.workerRegistrationUpdated') return;
						const own = params.registrations.find(({ isDeleted }) => !isDeleted);
						if (own) resolve(own.registrationId);
					});
				});
				await send('ServiceWorker.enable');
				registration = await known;
			}
			// A worker that has been idle for 30 s has stopped: a message starts it, and then it can be told to remember.
			await evaluate(
				`navigator.serviceWorker.ready.then(({ active }) => (active.postMessage({ type: 'wake' }), true))`
			);
			for (let tries = 1; ; tries++) {
				try {
					await inWorker(remember);
					break;
				} catch (error) {
					if (tries === 30) throw error;
					await sleep(0.1);
				}
			}
			await send('ServiceWorker.deliverPushMessage', {
				origin,
				registrationId: registration,
				data: JSON.stringify(payload)
			});
		},
		/** The notifications the service worker has shown and not closed: `{ title, tag, actions, icon }`. */
		shown: () =>
			inWorker(
				`[...(globalThis.__shown ?? new Map()).values()].map(({ title, options: { tag, actions = [], icon } }) => ({ title, tag, actions: actions.length, icon: icon.slice(0, 5) }))`
			),
		/**
		 * Taps a shown notification (by its tag), or one of its buttons. A script can't tap a real one, so the
		 * worker gets the same event from itself; returns once it has finished with it.
		 */
		tap: (tag, action = '') =>
			inWorker(`(async () => {
				const tag = ${JSON.stringify(tag)};
				const listed = async () => (await registration.getNotifications({ tag }))[0];
				let notification = await listed();
				// Shown, but not listed (see \`remember\`): shown again until it is, as only a real one can be tapped.
				for (let tries = 0; !notification && tries < 40; tries++) {
					const own = globalThis.__shown?.get(tag);
					if (own && tries % 5 === 0) await registration.showNotification(own.title, own.options);
					await new Promise((resolve) => setTimeout(resolve, 100));
					notification = await listed();
				}
				const event = new NotificationEvent('notificationclick', { notification, action: ${JSON.stringify(action)} });
				let work;
				event.waitUntil = (promise) => (work = promise);
				dispatchEvent(event);
				await work;
				return true;
			})()`),
		/** Moves the page's clock (not the server's) by some minutes, from its next document on; 0 puts it back. */
		async shiftClock(minutes) {
			if (shifted) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: shifted });
			shifted = undefined;
			if (!minutes) return;
			({ identifier: shifted } = await send('Page.addScriptToEvaluateOnNewDocument', {
				source: `(() => { const real = Temporal.Now.zonedDateTimeISO.bind(Temporal.Now); Temporal.Now.zonedDateTimeISO = (zone) => real(zone).add({ minutes: ${minutes} }); })();`
			}));
		},
		errors,
		evaluate,
		until,
		wait: sleep,
		close,
		/** Opens an address, and waits for it to load. */
		async go(url) {
			await send('Page.navigate', { url });
			await until(`document.readyState === 'complete'`);
		},
		/** Taps a button or link by its text or label, in the open dialog if there is one. */
		async click(text, { inDialog = true } = {}) {
			const within = inDialog ? `(document.querySelector('dialog[open]') ?? document)` : 'document';
			await until(`Boolean(${finder(text, within)})`, 5).catch(() => {
				throw new Error(`nothing to tap called ${text}`);
			});
			await evaluate(`${finder(text, within)}.click()`);
		},
		/** Taps an element as a finger does, with whatever that does to the focus; `click()` is only the event. */
		async touch(selector) {
			const { x, y } = await evaluate(
				`(() => { const { left, top, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; })()`
			);
			await send('Input.synthesizeTapGesture', { x, y, gestureSourceType: 'touch' });
		},
		/**
		 * Holds a finger on an element, and lets go; with `to`, an element or a number of px down, drags it there
		 * first, or sideways with `across`. `during` runs before it lets go.
		 */
		async hold(selector, { to, during, across = false } = {}) {
			const middle = (which) =>
				evaluate(
					`(() => { const { left, top, width, height } = document.querySelector(${JSON.stringify(which)}).getBoundingClientRect(); return { x: left + Math.min(width / 2, 120), y: top + height / 2, height }; })()`
				);
			const from = await middle(selector);
			const touch = (type, y, x = from.x) =>
				send('Input.dispatchTouchEvent', {
					type,
					touchPoints: type === 'touchEnd' ? [] : [{ x, y }]
				});
			await touch('touchStart', from.y);
			await sleep(0.6);
			let y = from.y;
			if (across) {
				const end = await middle(to);
				const past = end.x + Math.sign(end.x - from.x) * 6;
				for (let i = 1; i <= 10; i++) {
					await touch('touchMove', y, from.x + ((past - from.x) * i) / 10);
					await sleep(0.03);
				}
			} else if (to !== undefined) {
				const end = typeof to === 'number' ? from.y + to : (await middle(to)).y + 6;
				for (let i = 1; i <= 10; i++) {
					y = from.y + ((end - from.y) * i) / 10;
					await touch('touchMove', y);
					await sleep(0.03);
				}
			}
			await during?.();
			await touch('touchEnd', y);
			await sleep(0.35);
		},
		/**
		 * Holds an element with the mouse, drags it to just past the middle of another, and lets go; `during` runs
		 * before that. `across`: to an element beside it, not under it.
		 */
		async holdMouse(selector, to, { during, across = false } = {}) {
			const middle = (which) =>
				evaluate(
					`(() => { const { left, top, width, height } = document.querySelector(${JSON.stringify(which)}).getBoundingClientRect(); return { x: left + ${across ? 'width / 2' : '80'}, y: top + height / 2 }; })()`
				);
			const [from, end] = [await middle(selector), await middle(to)];
			const past = across ? end.x + Math.sign(end.x - from.x) * 6 : from.x;
			const mouse = (type, y, x = past) =>
				send('Input.dispatchMouseEvent', {
					type,
					x,
					y,
					button: 'left',
					buttons: 1,
					clickCount: 1
				});
			await mouse('mousePressed', from.y, from.x);
			await sleep(0.6);
			for (let i = 1; i <= 8; i++) {
				await mouse(
					'mouseMoved',
					from.y + ((end.y + 6 - from.y) * i) / 8,
					from.x + ((past - from.x) * i) / 8
				);
				await sleep(0.03);
			}
			await during?.();
			await mouse('mouseReleased', end.y + 6);
			await sleep(0.35);
		},
		/** A right click with a mouse, in the middle of an element. */
		async rightClick(selector) {
			const { x, y } = await evaluate(
				`(() => { const { left, top, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; })()`
			);
			for (const type of ['mousePressed', 'mouseReleased'])
				await send('Input.dispatchMouseEvent', { type, x, y, button: 'right', clickCount: 1 });
			await sleep(0.2);
		},
		/** Types into a field, as a keyboard would, after emptying it. */
		async type(selector, text) {
			await evaluate(
				`(() => { const input = document.querySelector(${JSON.stringify(selector)}); input.focus(); input.select(); })()`
			);
			await send('Input.insertText', { text });
		},
		async press(key, code = key, keyCode = 0) {
			const event = { key, code, windowsVirtualKeyCode: keyCode };
			// Only an Enter that types something submits a form, as the keyboard's does.
			const text = key === 'Enter' ? { text: '\r' } : {};
			await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event, ...text });
			await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
		},
		text: () => evaluate('document.body.innerText'),
		heading: () => evaluate(`document.querySelector('h1')?.textContent.trim() ?? ''`),
		/** Every screen title this document showed, in order. */
		headings: () => evaluate('globalThis.__headings ?? []'),
		/** Another window size, such as a computer's 1280 × 800 at 1×; `viewport(390, 844)` goes back. */
		viewport: (width, height, deviceScaleFactor = 2) => {
			size = { width, height, deviceScaleFactor };
			return send('Emulation.setDeviceMetricsOverride', { ...size, mobile: Boolean(userAgent) });
		},
		violations: () => evaluate('globalThis.__violations ?? []'),
		/**
		 * A screenshot in the light theme and one in the dark, as `name-light.png` and `name-dark.png`, each checked.
		 * `passing`: a moment that lasts only while a finger is down, when a row lies over others: not checked.
		 */
		async shots(name, { passing = false } = {}) {
			if (!screens) return;
			mkdirSync(screens, { recursive: true });
			for (const theme of ['light', 'dark']) {
				await send('Emulation.setEmulatedMedia', {
					features: [{ name: 'prefers-color-scheme', value: theme }]
				});
				await sleep(0.35);
				const { data } = await send('Page.captureScreenshot', { format: 'png' });
				writeFileSync(`${screens}/${name}-${theme}.png`, Buffer.from(data, 'base64'));
				if (passing) continue;
				if (!(await evaluate(`typeof axe === 'object'`))) await evaluate(`${axe}; true`);
				for (const problem of await evaluate(audit))
					found.push({ screen: `${name}-${theme}`, problem });
			}
			if (!passing) await inspect(name);
			await send('Emulation.setEmulatedMedia', {
				features: [{ name: 'prefers-color-scheme', value: 'light' }]
			});
		}
	};
	return page;
}
