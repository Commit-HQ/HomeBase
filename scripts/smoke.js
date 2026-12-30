// Starts HomeBase locally on an empty store, checks what the app promises, and stops everything it
// started:
//
// - `npm run smoke -- dev`: `npm run dev` (Vite + `wrangler dev`), everything through Vite's proxy.
// - `npm run smoke -- built`: `wrangler dev` alone on the last `npm run build`, as Cloudflare serves it: any
//   address such as /tjedan gets the shell with its CSP, and the manifest.
//
// Either way, as devices with cookie jars of their own: /api/state of an empty installation; the channel refused
// without a session; setting up with SETUP_CODE (read from .dev.vars, never printed), members and a session;
// the channel's hello and ping → pong; a join code, normalised, claimed from a second jar and refused a second
// time; a handoff code (0.2.1), which signs a second jar in as its own member and refuses any other; removing
// that device, which closes its channel with 4001 and makes its next request 401; getting back in with
// SETUP_CODE, which keeps the family; and Origin checks.
//
// `--browser` does the same through the screens in headless Chrome (scripts/chrome.js), at 390 × 844: setup and
// members on the empty installation, "Who are you?", the notification step, the computer's "Add your phone"
// (also at 1280 × 800), whose handoff code signs an Android Chrome jar in as the same member without "Who are
// you?", Family with "Add a phone", a phone joining from the QR's link as Android Chrome and as an iPhone,
// removing it, signing in with SETUP_CODE in an Android browser, whose install step shows a handoff code that an
// installed app with its own cookie jar (standalone) signs in with, recovery, /dijagnostika with "Check
// the time" (which must pass on Chrome's Temporal), the sheet's focus, the calendar (a change from
// another device on screen in under 2 s, 10 of 10; the quick entry; Done; three entries and a Done made
// offline that reach the server exactly once; the wide layout at 1280 × 800 and 1024 × 768), reminders (
// "Now", its Done, "Undo" and Snooze, the reminder's card, the reviews; built, also pushes, their buttons,
// a tap, and Background Sync), no CSP violations or uncaught errors, and (built) the app opening offline with
// the calendar from its cache, and a new version arriving by the second opening (scripts/update-check.js).
// Screenshots of every screen, light and dark, go to .wrangler/screens/<mode>/; each is also checked with axe-core,
// and on a phone at 320 px and with the phone's text 1.3 and 2 times as large (`<screen>-text2.png`).
//
// The two modes have ports of their own and may run at once, started a few seconds apart: two wranglers that
// start together can pick the same inner port.
//
// It runs in the foreground and kills its process group however it ends.

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { checkChannel } from './check-channel.js';
import { closeAll, found, killAll, openChrome, portsFrom, userAgents } from './chrome.js';
import { devVar, localSecrets } from './secrets.js';
import { openingsAfterUpdate } from './update-check.js';

mkdirSync('.wrangler', { recursive: true });

const mode = process.argv[2] ?? 'dev';
if (mode !== 'dev' && mode !== 'built') throw new Error(`Unknown mode ${mode}: dev or built`);
const inBrowser = process.argv.includes('--browser');
const screens = `.wrangler/screens/${mode}`;

// An empty store of its own, so every run starts as a new installation, and nothing touches `npm run dev`'s.
const store = mkdtempSync('.wrangler/smoke-store-');
await localSecrets();
const setupCode = devVar('SETUP_CODE');
if (!setupCode) throw new Error('.dev.vars has no SETUP_CODE');

// Not Vite's usual 5173, which another project's dev server may hold, nor 5199, which BubbleCam's does.
const vitePort = 5207;
const vite = `http://localhost:${vitePort}`;
// Ports of its own for each mode, so both can run at once.
const port = mode === 'dev' ? 8787 : 8797;
if (mode === 'built') portsFrom(9433);
const wrangler = `http://localhost:${port}`;
const app = mode === 'dev' ? vite : wrangler;

const command =
	mode === 'dev'
		? ['node', ['scripts/dev.js', '--port', String(vitePort), '--strictPort']]
		: [
				'node_modules/.bin/wrangler',
				[
					'dev',
					'--port',
					String(port),
					// Links the Worker makes point here.
					'--local-upstream',
					`localhost:${port}`,
					'--show-interactive-dev-session=false',
					'--persist-to',
					store
				]
			];
// A group of its own, so one signal stops it and every process under it (Vite, wrangler, workerd).
const child = spawn(command[0], command[1], {
	detached: true,
	stdio: ['ignore', 'pipe', 'pipe'],
	env: { ...process.env, HOMEBASE_PERSIST: store }
});
let output = '';
child.stdout.on('data', (chunk) => (output += chunk));
child.stderr.on('data', (chunk) => (output += chunk));

function stop() {
	try {
		process.kill(-child.pid, 'SIGTERM');
	} catch {
		// Already gone.
	}
}
process.on('exit', () => {
	stop();
	killAll();
	try {
		rmSync(store, { recursive: true, force: true });
	} catch {
		// workerd was still writing; .wrangler/ is ignored.
	}
});
for (const signal of ['SIGINT', 'SIGTERM'])
	process.on(signal, () => {
		stop();
		process.exit(1);
	});

/** Waits until an address answers at all. */
async function ready(url, seconds = 60) {
	const until = Date.now() + seconds * 1000;
	while (Date.now() < until) {
		if (child.exitCode !== null) throw new Error(`exited early:\n${output}`);
		try {
			await fetch(url);
			return;
		} catch {
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
	}
	throw new Error(`${url} didn't answer in ${seconds} s:\n${output}`);
}

const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** A promise's value, or `fallback` after `seconds`. */
const within = (promise, seconds, fallback) =>
	Promise.race([promise, sleep(seconds).then(() => fallback)]);

let failed = false;
function check(name, ok, detail = '') {
	console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
	if (!ok) failed = true;
	const page = firstError ? undefined : pages.find(({ errors }) => errors.length);
	if (page) firstError = { by: name, text: page.errors[0] };
}
/** The browsers open so far, and the first uncaught error on any, with the check it was noticed at. */
const pages = [];
let firstError;

const origin = new URL(app).origin;

// ── Devices from Node ─────────────────────────────────────────────────────────────────────────────────────

/** One device: a cookie jar of one, holding the session the server set. The cookie is never printed. */
function device() {
	let cookie = '';
	async function request(method, path, body, { from = origin } = {}) {
		const headers = { Origin: from };
		if (cookie) headers.Cookie = cookie;
		if (body !== undefined) headers['Content-Type'] = 'application/json';
		const response = await fetch(`${app}${path}`, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		const setCookie = response.headers.getSetCookie();
		for (const line of setCookie) {
			const pair = line.split(';')[0];
			if (pair.startsWith('hb_session=')) cookie = pair === 'hb_session=' ? '' : pair;
		}
		const text = await response.text();
		let json;
		try {
			json = JSON.parse(text);
		} catch {
			json = undefined;
		}
		return { status: response.status, json, setCookie };
	}
	return {
		request,
		get cookie() {
			return cookie;
		}
	};
}

/** The real-time channel, as a device with `cookie` opens it. */
function openSocket(cookie) {
	const url = new URL('/api/ws', app);
	url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
	const socket = new WebSocket(url, {
		headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}) }
	});
	const messages = [];
	socket.addEventListener('message', ({ data }) => messages.push(String(data)));
	const opened = new Promise((resolve) => {
		socket.addEventListener('open', () => resolve(true));
		socket.addEventListener('error', () => resolve(false));
		socket.addEventListener('close', () => resolve(false));
	});
	const closed = new Promise((resolve) =>
		socket.addEventListener('close', ({ code }) => resolve(code))
	);
	return { socket, messages, opened, closed };
}

/**
 * Access from Node: setup, sessions, the channel, a join code from a second jar, removal, and
 * recovery. `fresh`: the installation is still empty, so this sets it up; otherwise the browser did, and the
 * owner here gets in with the setup code, as on recovery.
 */
async function apiFlows({ fresh }) {
	const refused = openSocket('');
	check(
		'the channel refuses a device without a session',
		(await within(refused.opened, 5, true)) === false
	);

	const owner = device();
	if (fresh) {
		const wrong = await owner.request('POST', '/api/setup', { code: 'WRONG-CODE-0000-1111' });
		check(
			'a wrong setup code is refused',
			wrong.status === 403 && wrong.json?.error === 'wrong_code',
			String(wrong.status)
		);
		// Typed loosely: lower case, spaces for dashes.
		const setup = await owner.request('POST', '/api/setup', {
			code: setupCode.toLowerCase().replaceAll('-', ' ')
		});
		check(
			'SETUP_CODE opens the empty installation',
			setup.status === 200 && setup.json?.members.length === 0,
			String(setup.status)
		);
		const ana = { id: crypto.randomUUID(), name: 'Ana', color: 'blue', glyph: 'A' };
		const marko = { id: crypto.randomUUID(), name: 'Marko', color: 'orange', glyph: 'M' };
		const claim = await owner.request('POST', '/api/join/claim', {
			ticket: setup.json?.ticket,
			memberId: ana.id,
			members: [ana, marko],
			device: 'computer'
		});
		const attributes = claim.setCookie.find((line) => line.startsWith('hb_session=')) ?? '';
		check(
			'members, then "Ovo sam ja" sets an HttpOnly, Secure, SameSite=Strict cookie for /api',
			claim.status === 200 &&
				Boolean(owner.cookie) &&
				/HttpOnly/.test(attributes) &&
				/Secure/.test(attributes) &&
				/SameSite=Strict/.test(attributes) &&
				/Path=\/api(;|$)/.test(attributes),
			attributes.replace(/hb_session=[^;]*/, 'hb_session=…')
		);
	} else {
		const setup = await owner.request('POST', '/api/setup', { code: setupCode });
		const ana = setup.json?.members.find((member) => member.name === 'Ana');
		await owner.request('POST', '/api/join/claim', {
			ticket: setup.json?.ticket,
			memberId: ana?.id,
			device: 'computer'
		});
	}
	const state = await owner.request('GET', '/api/state');
	check(
		'/api/state knows the session',
		state.json?.signedIn === true && state.json.me?.member.name === 'Ana',
		`signedIn ${state.json?.signedIn}`
	);

	try {
		const { hello, helloMs, pongMs } = await checkChannel(app, owner.cookie);
		check(
			`with a session, ${origin.replace('http', 'ws')}/api/ws says hello`,
			true,
			`${hello} in ${helloMs} ms`
		);
		check('ping → pong', true, `${pongMs} ms`);
	} catch (error) {
		check('the channel with a session', false, error.message);
	}

	const issued = await owner.request('POST', '/api/join-codes');
	const code = issued.json?.code ?? '';
	check(
		'"Dodaj mobitel" issues a code of 8 and its link',
		issued.status === 200 &&
			/^[0-9A-HJKMNP-TV-Z]{8}$/.test(code) &&
			issued.json.link === `${origin}/pridruzi#kod=${code}`,
		issued.json?.link ?? String(issued.status)
	);

	const phone = device();
	// As someone might type it: lower case, with the dash, O for 0 and l for 1.
	const loose = `${code.slice(0, 4)}-${code.slice(4)}`
		.toLowerCase()
		.replaceAll('0', 'o')
		.replaceAll('1', 'l');
	const joined = await phone.request('POST', '/api/join', { code: loose });
	check(
		'a second jar joins with the code typed loosely',
		joined.status === 200 && joined.json?.members.length >= 2,
		`${loose}: ${joined.status}`
	);
	const marko = joined.json?.members.find((member) => member.name === 'Marko');
	const claimed = await phone.request('POST', '/api/join/claim', {
		ticket: joined.json?.ticket,
		memberId: marko?.id,
		device: 'android'
	});
	check(
		'"Tko si ti?" → Marko gives the second jar its own session',
		claimed.status === 200 &&
			Boolean(phone.cookie) &&
			phone.cookie !== owner.cookie &&
			claimed.json?.me.member.name === 'Marko'
	);
	const again = await device().request('POST', '/api/join', { code });
	check('the code works once', again.status === 403, String(again.status));

	// A handoff code (0.2.1): Ana's own, for another browser of hers.
	const handoff = await owner.request('POST', '/api/join-codes', { forMe: true });
	const anaId = state.json?.me?.member.id;
	check(
		'a signed-in device gets a handoff code for its own member',
		handoff.status === 200 &&
			/^[0-9A-HJKMNP-TV-Z]{8}$/.test(handoff.json?.code ?? '') &&
			handoff.json.memberId === anaId,
		String(handoff.status)
	);
	const otherJar = device();
	const bound = await otherJar.request('POST', '/api/join', { code: handoff.json?.code });
	check(
		'/api/join says whose a handoff code is',
		bound.status === 200 && bound.json?.memberId === anaId,
		String(bound.status)
	);
	const stolen = await otherJar.request('POST', '/api/join/claim', {
		ticket: bound.json?.ticket,
		memberId: marko?.id,
		device: 'android'
	});
	check(
		'a handoff code can’t be claimed for another member',
		stolen.status === 403 && stolen.json?.error === 'wrong_member' && !otherJar.cookie,
		`${stolen.status} ${stolen.json?.error}`
	);
	const handedOff = await otherJar.request('POST', '/api/join/claim', {
		ticket: bound.json?.ticket,
		memberId: anaId,
		device: 'android'
	});
	check(
		'… and signs the second jar in as its own member',
		handedOff.status === 200 &&
			handedOff.json?.me.member.id === anaId &&
			Boolean(otherJar.cookie) &&
			otherJar.cookie !== owner.cookie,
		String(handedOff.status)
	);
	await otherJar.request('DELETE', `/api/devices/${handedOff.json?.me.deviceId}`);

	const channel = openSocket(phone.cookie);
	await within(channel.opened, 5, false);
	await within(
		(async () => {
			while (!channel.messages.some((message) => message.includes('"hello"'))) await sleep(0.05);
		})(),
		5
	);
	const listed = await owner.request('GET', '/api/devices');
	const target = listed.json?.devices.find((entry) => entry.id === claimed.json?.me.deviceId);
	check(
		'the device list has the phone, its member and kind',
		target?.label === 'android' && target.memberId === marko?.id && target.current === false
	);
	const removed = await owner.request('DELETE', `/api/devices/${target?.id}`);
	// Node's WebSocket reports the close only once the server ends the connection, which local workerd does
	// about 10 s after the closing handshake; the app acts on `revoked` at once (joinInChrome below).
	const removedAt = Date.now();
	const closedWith = await within(channel.closed, 20, 'nothing');
	const closedAfter = Date.now() - removedAt;
	check(
		'"Ukloni" sends the phone {type:"revoked"} and closes its channel with 4001',
		removed.status === 204 &&
			channel.messages.includes('{"type":"revoked"}') &&
			closedWith === 4001,
		`${removed.status}, closed with ${closedWith} after ${closedAfter} ms, heard ${channel.messages.join(' ')}`
	);
	const after = await phone.request('GET', '/api/members');
	check(
		'the removed phone gets 401',
		after.status === 401 && after.json?.error === 'signed_out',
		String(after.status)
	);

	const crossSite = await owner.request('POST', '/api/join-codes', undefined, {
		from: 'https://evil.example'
	});
	check(
		'a request from another site is refused',
		crossSite.status === 403,
		String(crossSite.status)
	);

	const lost = device();
	const recovery = await lost.request('POST', '/api/setup', { code: setupCode });
	const names = recovery.json?.members.map((member) => member.name) ?? [];
	check(
		'SETUP_CODE gets back in, and the family is still there',
		recovery.status === 200 && names.includes('Ana') && names.includes('Marko'),
		names.join(', ')
	);
	const regained = await lost.request('POST', '/api/join/claim', {
		ticket: recovery.json?.ticket,
		memberId: recovery.json?.members.find((member) => member.name === 'Ana')?.id,
		device: 'iphone'
	});
	check('… and "Ovo sam ja" makes a session', regained.status === 200 && Boolean(lost.cookie));
}

// ── Devices in Chrome ─────────────────────────────────────────────────────────────────────────────────────

const heading = (text) =>
	`document.querySelector('h1')?.textContent.trim() === ${JSON.stringify(text)}`;
const shows = (text) => `document.body.innerText.includes(${JSON.stringify(text)})`;
const hasButton = (text) =>
	`[...document.querySelectorAll('button')].some((button) => button.textContent.trim() === ${JSON.stringify(text)})`;

async function chrome(options) {
	const page = await openChrome({ screens, ...options });
	pages.push(page);
	return page;
}

/** What a page showed when a flow went wrong, for the report. */
async function where(page) {
	try {
		await page.shots('failed');
		const errors = page.errors.length ? `\n  errors: ${page.errors.join('\n')}` : '';
		return `on "${await page.heading()}" at ${await page.evaluate('location.href')}${errors}`;
	} catch {
		return '';
	}
}

/**
 * The owner's first visit to an empty installation, through the screens: the setup code, the
 * members, "Who are you?", the notification step, then home, Family and its sheets. Returns the owner's page and
 * the code "Add a phone" showed.
 */
async function setUpInChrome() {
	const owner = await chrome();
	try {
		await owner.go(`${app}/`);
		await owner.until(heading('Postavljanje'), 15);
		check(
			'an empty installation shows only "Unesi kod za postavljanje"',
			await owner.evaluate(
				`document.querySelectorAll('input').length === 1 && !document.querySelector('nav') && ${shows('Unesi kod za postavljanje')}`
			)
		);
		await owner.shots('01-setup');
		const field = `document.querySelector('input')`;
		await owner.type('input', 'k7qm2xro9tp');
		const partial = await owner.evaluate(
			`[${field}.value, document.querySelector('button[type=submit]').disabled]`
		);
		await owner.type('input', 'k7qm 2xro 9tpl');
		const whole = await owner.evaluate(`${field}.value`);
		const attributes = await owner.evaluate(
			`['autocapitalize', 'autocomplete', 'spellcheck'].map((name) => ${field}.getAttribute(name)).join(' ') + ' ' + getComputedStyle(${field}).fontFamily.split(',')[0]`
		);
		check(
			'the setup field writes XXXX-XXXX-XXXX as typed, O as 0 and L as 1, and waits for 12 symbols',
			partial[0] === 'K7QM-2XR0-9TP' &&
				partial[1] === true &&
				whole === 'K7QM-2XR0-9TP1' &&
				/^characters off false /.test(attributes) &&
				/mono|Menlo|Courier|SF Mono|Consolas/i.test(attributes),
			`${partial[0]} → ${whole}; ${attributes}`
		);
		await owner.shots('01a-setup-typed');
		await owner.type('input', 'WRONG-CODE-1234');
		await owner.click('Dalje');
		await owner.until(shows('Kod nije točan.'));
		await owner.shots('02-setup-wrong-code');
		// The local code is as `npm run dev` made it: 24 symbols before 0.2.1, which must still work.
		await owner.type('input', setupCode.toLowerCase());
		check(
			`the field takes this ${setupCode.replaceAll('-', '').length}-symbol SETUP_CODE whole`,
			(await owner.evaluate(`${field}.value`)) === setupCode.toUpperCase()
		);
		await owner.click('Dalje');
		await owner.until(heading('Tko je u obitelji?'));
		await owner.shots('03-members-empty');
		for (const [name, glyph] of [
			['Ana', ''],
			['Marko', ''],
			['Ema', '🦊']
		]) {
			await owner.click('Dodaj člana');
			await owner.until(`document.querySelector('dialog[open]')`);
			await owner.wait(0.3);
			await owner.type('dialog[open] input[autocomplete="given-name"]', name);
			if (glyph) await owner.type('dialog[open] input[autocomplete="off"]', glyph);
			if (name === 'Ema') await owner.shots('04-member-form');
			await owner.click('Spremi');
			await owner.until(`!document.querySelector('dialog[open]') && ${shows(name)}`);
			await owner.wait(0.4);
		}
		await owner.shots('05-members');
		await owner.click('Dalje');
		await owner.until(heading('Tko si ti?'));
		await owner.shots('06-who');
		await owner.click('Ana');
		await owner.until(heading('Obavijesti'));
		await owner.shots('07-notifications');
		await owner.click('Ne sad');
		const handoff = await owner.until(
			`${heading('Dodaj svoj mobitel')} && document.querySelector('svg[role="img"]') && /\\b[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\\b/.exec(document.body.innerText)?.[0]`,
			10
		);
		check(
			'a computer then offers "Dodaj svoj mobitel": a QR, its code, and a quiet "Gotovo"',
			(await owner.evaluate(
				`${hasButton('Gotovo')} && document.querySelector('svg[role="img"]').getAttribute('aria-label').includes(${JSON.stringify(handoff)})`
			)) && !(await owner.evaluate(`document.querySelector('nav')`)),
			handoff
		);
		await owner.wait(0.3);
		await owner.shots('07a-add-your-phone');
		await owner.viewport(1280, 800, 1);
		await owner.wait(0.3);
		await owner.shots('07b-add-your-phone-1280');
		await owner.viewport(390, 844);
		await owner.wait(0.3);
		// The phone uses the code before "Done", as someone would: the computer stays signed in.
		await handoffFromComputer(handoff);
		await owner.click('Gotovo');
		await owner.until(`document.querySelector('nav')`);
		check(
			'setup → members → "Ovo sam ja" → notifications → "Dodaj svoj mobitel" → home, in Chrome',
			(await owner.evaluate(`fetch('/api/state').then((answer) => answer.json())`)).me?.member
				.name === 'Ana'
		);
		await owner.wait(0.5);
		check(
			'home offers notifications again, quietly',
			await owner.evaluate(shows('Uključi obavijesti na ovom računalu')),
			`permission ${await owner.evaluate('Notification.permission')}`
		);
		check(
			'home renders the month, with today',
			await owner.evaluate(
				`${shows('Kalendar')} && Boolean(document.querySelector('[aria-current="date"]'))`
			)
		);
		await owner.shots('08-home');

		// + opens the sheet; a real Escape key closes it and gives focus back to +.
		await owner.evaluate(`document.querySelector('button[aria-label="Novo"]').click()`);
		await owner.wait(0.5);
		const opened = await owner.evaluate(`Boolean(document.querySelector('dialog[open]'))`);
		await owner.press('Escape', 'Escape', 27);
		await owner.wait(0.5);
		const closed = await owner.evaluate(`!document.querySelector('dialog[open]')`);
		const focus = await owner.evaluate(`document.activeElement?.getAttribute('aria-label')`);
		check(
			'+ opens the sheet, Escape closes it, focus returns to +',
			opened && closed && focus === 'Novo',
			`opened ${opened}, closed ${closed}, focus on ${focus}`
		);

		await owner.evaluate(`document.querySelector('a[href="/obitelj"]').click()`);
		await owner.until(`${shows('Dodaj člana')} && ${shows('Ema')}`);
		check(
			'a tap on Obitelj navigates in the app, with the route announcer',
			await owner.evaluate(
				`location.pathname === '/obitelj' && Boolean(document.getElementById('svelte-announcer'))`
			)
		);
		check(
			'Obitelj lists the members, this phone, and suggests adding one',
			await owner.evaluate(
				`${shows('Marko')} && ${shows('Ana · Računalo')} && ${shows('ovo računalo')} && ${shows('Dodaj mobitel partnera')}`
			)
		);
		await owner.shots('09-family');
		await owner.click('Marko');
		await owner.until(`document.querySelector('dialog[open]') && ${shows('Uredi člana')}`);
		await owner.wait(0.3);
		await owner.shots('10-edit-member');
		await owner.press('Escape', 'Escape', 27);
		await owner.until(`!document.querySelector('dialog[open]')`);
		await owner.wait(0.4);

		await owner.click('Dodaj mobitel');
		const code = await owner.until(
			`document.querySelector('dialog[open] svg[role="img"]') && /\\b[0-9A-Z]{4}-[0-9A-Z]{4}\\b/.exec(document.querySelector('dialog[open]').innerText)?.[0]`
		);
		check(
			'"Dodaj mobitel" shows a QR and a code valid 10 minutes',
			await owner.evaluate(shows('Vrijedi još 10 min, jednom.')),
			code
		);
		await owner.wait(0.3);
		await owner.shots('11-add-phone');
		await owner.press('Escape', 'Escape', 27);
		await owner.until(`!document.querySelector('dialog[open]')`);
		await owner.wait(0.4);

		await owner.click('Odjavi ovo računalo');
		await owner.until(`document.querySelector('dialog[open]')`);
		await owner.wait(0.3);
		await owner.shots('12-sign-out');
		await owner.click('Odustani');
		await owner.until(`!document.querySelector('dialog[open]')`);
		await owner.wait(0.4);
		return { owner, code };
	} catch (error) {
		throw new Error(`setup in Chrome: ${error.message} ${await where(owner)}`);
	}
}

/**
 * A phone joining from the QR's link as Android Chrome, then removed from the owner's Family,
 * which sends it back to the join screen.
 */
async function joinInChrome(owner, code) {
	const phone = await chrome({ userAgent: userAgents.android });
	try {
		await phone.go(`${app}/pridruzi#kod=${code.replace('-', '')}`);
		await phone.until(heading('Tko si ti?'), 10);
		check('the link opens "Tko si ti?" on Android Chrome', true);
		await phone.shots('13-join-who');
		await phone.click('Nisam na popisu');
		await phone.until(heading('Dodaj sebe'));
		await phone.shots('14-add-yourself');
		await phone.click('Natrag');
		await phone.until(heading('Tko si ti?'));
		await phone.click('Marko');
		await phone.until(heading('Instaliraj HomeBase'));
		check(
			'after joining in Chrome, Android installs next',
			await phone.evaluate(
				`location.pathname === '/' && /^(#kod=[0-9A-Z]{8})?$/.test(location.hash) && (${shows('Instaliraj aplikaciju')} || ${hasButton('Instaliraj HomeBase')})`
			),
			// Chrome's own prompt, kept for our button, or the menu's steps where it didn't offer one.
			(await phone.evaluate(shows('Instaliraj aplikaciju')))
				? 'menu steps: Chrome fired no beforeinstallprompt'
				: 'our button: Chrome fired beforeinstallprompt'
		);
		await phone.shots('15-install-android');
		await phone.click('Nastavi u pregledniku');
		await phone.until(heading('Obavijesti'));
		check(
			'leaving the install step takes the handoff code out of the address',
			await phone.until(`location.pathname === '/' && !location.hash`, 3).catch(() => false),
			await phone.evaluate('location.href')
		);
		await phone.click('Ne sad');
		await phone.until(`document.querySelector('nav')`);
		check('… then notifications, then home', true);

		await owner.go(`${app}/obitelj`);
		await owner.until(shows('Marko · Android'));
		await owner.wait(0.3);
		await owner.shots('16-family-phones');
		await owner.evaluate(
			`document.querySelector('button[aria-label="Zazvoni mobitel: Marko"]').click()`
		);
		await owner.until(`document.querySelector('dialog[open]')`);
		await owner.wait(0.3);
		check(
			'Zazvoni leads to Google’s page for an Android phone, outside the app, and my own row has none',
			await owner.evaluate(
				`(() => { const link = document.querySelector('dialog[open] a'); return link.href === 'https://www.google.com/android/find' && link.target === '_blank' && document.querySelectorAll('button[aria-label^="Zazvoni mobitel"]').length === 1; })()`
			)
		);
		await owner.shots('16a-ring-phone');
		await owner.press('Escape', 'Escape', 27);
		await owner.until(`!document.querySelector('dialog[open]')`);
		await owner.wait(0.4);
		await owner.evaluate(
			`[...document.querySelectorAll('li')].find((row) => row.innerText.includes('Marko · Android')).querySelector('button').click()`
		);
		await owner.until(`document.querySelector('dialog[open]')`);
		await owner.wait(0.3);
		await owner.shots('17-remove-phone');
		await owner.click('Ukloni');
		await phone.until(heading('Pridruži se obitelji'), 8);
		check('a removed phone goes back to the join screen at once', true);
		await owner.until(`!${shows('Marko · Android')}`);
		await phone.shots('18-join');
		await phone.type('input', 'k7qm2xrd');
		check(
			'the join field writes a typed code as XXXX-XXXX',
			(await phone.evaluate(`document.querySelector('input').value`)) === 'K7QM-2XRD'
		);
		await phone.click('Dalje');
		await phone.until(shows('Kod ne vrijedi.'));
		await phone.shots('19-join-wrong-code');
	} catch (error) {
		throw new Error(`joining in Chrome: ${error.message} ${await where(phone)}`);
	}
}

/** What the server says about a page's own session. */
const whoAmI = (page) =>
	page.evaluate(
		`fetch('/api/state', { cache: 'no-store' }).then((answer) => answer.json()).then((state) => state.me ? { name: state.me.member.name, deviceId: state.me.deviceId } : null)`
	);

/** The handoff code on an install step, `XXXX-XXXX`, once it's there. */
const handoffOnPage = `/Ako aplikacija traži kod, upiši:\\s*([0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4})/.exec(document.body.innerText)?.[1]`;

/**
 * The computer's "Add your phone" scanned by Android Chrome, a cookie jar of its own (0.2.1): the phone is
 * Ana at once, without "Who are you?", and installs next, with a handoff code of its own on the install step.
 * It signs itself out after, so Family still has one phone, as the rest of the run expects.
 */
async function handoffFromComputer(code) {
	const phone = await chrome({ userAgent: userAgents.android });
	try {
		await phone.go(`${app}/pridruzi#kod=${code.replace('-', '')}`);
		await phone.until(heading('Instaliraj HomeBase'), 10);
		const headings = await phone.headings();
		const me = await whoAmI(phone);
		check(
			'the computer’s QR signs Android Chrome in as the same member, without "Tko si ti?"',
			me?.name === 'Ana' && !headings.includes('Tko si ti?'),
			`${headings.join(' → ')}; signed in as ${me?.name}`
		);
		const next = await phone.until(handoffOnPage, 10);
		check(
			'… and its install step shows a handoff code of its own, also in the address',
			next !== code && (await phone.evaluate(`location.hash`)) === `#kod=${next.replace('-', '')}`,
			next
		);
		await phone.wait(0.3);
		await phone.shots('07c-handoff-install-android');
		await phone.evaluate(`fetch('/api/devices/${me?.deviceId}', { method: 'DELETE' })`);
	} catch (error) {
		throw new Error(`handoff from the computer: ${error.message} ${await where(phone)}`);
	}
}

/**
 * The owner's case (0.2.1): signing in with SETUP_CODE in an Android browser, then an installed app that
 * doesn't share that browser's cookies (installed from another browser). The install step shows a handoff
 * code; the app's join screen takes it and is the same member, without "Who are you?". The installation is set
 * up already by now, so the browser gets in as on recovery; after the setup code the screens are the same.
 */
async function androidSetupInChrome() {
	const browser = await chrome({ userAgent: userAgents.android });
	let code;
	try {
		await browser.go(`${app}/`);
		await browser.until(heading('Pridruži se obitelji'), 10);
		await browser.click('Nemam drugi mobitel');
		await browser.until(heading('Vrati pristup'));
		await browser.type('input', setupCode);
		await browser.click('Dalje');
		await browser.until(heading('Tko si ti?'));
		await browser.click('Ana');
		await browser.until(heading('Instaliraj HomeBase'), 10);
		code = await browser.until(handoffOnPage, 10);
		const hash = await browser.evaluate('location.hash');
		check(
			'after SETUP_CODE in an Android browser, the install step shows a handoff code, also in the address',
			hash === `#kod=${code.replace('-', '')}` && (await whoAmI(browser))?.name === 'Ana',
			`${code}, address ${hash}`
		);
		await browser.wait(0.3);
		await browser.shots('24-install-handoff');
	} catch (error) {
		throw new Error(`Android browser setup: ${error.message} ${await where(browser)}`);
	}
	const installed = await chrome({ userAgent: userAgents.android, standalone: true });
	try {
		// The installed app opens at its start_url, without the browser's cookie.
		await installed.go(`${app}/`);
		await installed.until(heading('Pridruži se obitelji'), 10);
		check(
			'the installed app with a cookie jar of its own asks for a code, and says the browser showed one',
			(await installed.evaluate(`matchMedia('(display-mode: standalone)').matches`)) &&
				(await installed.evaluate(shows('Ako ti je preglednik pokazao kod, upiši ga ovdje.')))
		);
		await installed.shots('25-app-join');
		await installed.type('input', code.toLowerCase());
		await installed.click('Dalje');
		await installed.until(heading('Obavijesti'), 10);
		const headings = await installed.headings();
		const me = await whoAmI(installed);
		const browserMe = await whoAmI(browser);
		check(
			'… which signs the app in as the same member, without "Tko si ti?", and the browser stays in',
			me?.name === 'Ana' &&
				!headings.includes('Tko si ti?') &&
				browserMe?.name === 'Ana' &&
				browserMe.deviceId !== me.deviceId,
			headings.join(' → ')
		);
		await installed.click('Ne sad');
		await installed.until(`document.querySelector('nav')`);
		await installed.go(`${app}/dijagnostika`);
		await installed.until(`${shows('prijavljen · Ana')}`, 10);
		const text = await installed.text();
		check(
			'/dijagnostika in the app shows the browser, standalone, and the server’s session',
			/Preglednik\s+Chrome \d+/.test(text) &&
				/Način prikaza\s+standalone/.test(text) &&
				/Sesija \(server\)\s+prijavljen · Ana/.test(text),
			text.includes('Preglednik') ? '' : text
		);
		await installed.shots('26-diagnostics-app');
	} catch (error) {
		throw new Error(`installed app: ${error.message} ${await where(installed)}`);
	}
}

/** iPhone: installs first, keeping the code in the address; inside Instagram, Safari first. */
async function iphoneInChrome() {
	const iphone = await chrome({ userAgent: userAgents.iphone });
	try {
		await iphone.go(`${app}/pridruzi#kod=K7QM2XRD`);
		await iphone.until(heading('Instaliraj HomeBase'), 10);
		check(
			'Safari on iPhone shows the install steps and keeps the code in the address',
			await iphone.evaluate(
				`location.hash === '#kod=K7QM2XRD' && ${shows('Dodaj na početni zaslon')} && ${shows('Otvori kao web-aplikaciju')}`
			)
		);
		await iphone.shots('20-install-iphone');
	} catch (error) {
		throw new Error(`iPhone: ${error.message} ${await where(iphone)}`);
	}
	const instagram = await chrome({ userAgent: userAgents.iphoneInstagram });
	try {
		await instagram.go(`${app}/pridruzi#kod=K7QM2XRD`);
		await instagram.until(heading('Instaliraj HomeBase'), 10);
		check(
			'inside Instagram, "Otvori u Safariju" carries the link',
			await instagram.evaluate(
				`[...document.querySelectorAll('a')].some((link) => link.textContent.includes('Otvori u Safariju') && link.href.includes('kod=K7QM2XRD'))`
			)
		);
		await instagram.shots('21-install-in-app');
	} catch (error) {
		throw new Error(`Instagram: ${error.message} ${await where(instagram)}`);
	}
}

/** "I have no other phone": the setup code gets back in, and the family is kept. */
async function recoverInChrome() {
	const lost = await chrome();
	try {
		await lost.go(`${app}/`);
		await lost.until(heading('Pridruži se obitelji'), 10);
		await lost.click('Nemam drugi mobitel');
		await lost.until(heading('Vrati pristup'));
		await lost.shots('22-recovery');
		await lost.type('input', setupCode);
		await lost.click('Dalje');
		await lost.until(heading('Tko si ti?'));
		check(
			'recovery in Chrome finds the family as it was',
			await lost.evaluate(`${shows('Ana')} && ${shows('Marko')} && ${shows('Ema')}`)
		);
		await lost.click('Ema');
		await lost.until(heading('Obavijesti'));
		await lost.click('Ne sad');
		await lost.until(heading('Dodaj svoj mobitel'));
		await lost.click('Gotovo');
		await lost.until(`document.querySelector('nav')`);
		check('… and Ema is in, on this computer', true);
	} catch (error) {
		throw new Error(`recovery in Chrome: ${error.message} ${await where(lost)}`);
	}
}

/** /dijagnostika, signed in: the server, the channel, and this device. */
async function diagnosticsInChrome(owner) {
	await owner.go(`${app}/dijagnostika`);
	const ok = await owner
		.until(
			`[...document.querySelectorAll('dd')].filter((entry) => entry.textContent.trim().startsWith('radi')).length === 2`,
			10
		)
		.catch(() => false);
	const text = await owner.text();
	check(
		'/dijagnostika finds the server and the channel working, and shows this device',
		ok &&
			/rev [1-9]/.test(text) &&
			/Preglednik\s+Chrome \d+/.test(text) &&
			/Sesija \(server\)\s+prijavljen · Ana/.test(text) &&
			text.includes('beforeinstallprompt'),
		`Temporal ${text.includes('nativni') ? 'native' : 'polyfill'}` + (ok ? '' : `\n${text}`)
	);
	await owner.shots('23-diagnostics');
	// "Check the time": the calendar's date logic on this Chrome's Temporal, local ↔ UTC 2026–2036.
	const finished = await owner
		.until(
			`['pass', 'fail'].includes(document.querySelector('[data-time-check]')?.dataset.timeCheck)`,
			30
		)
		.catch(() => false);
	const verdict = await owner.evaluate(
		`document.querySelector('[data-time-check]')?.dataset.timeCheck ?? 'missing'`
	);
	const section = await owner.evaluate(
		`document.querySelector('[data-time-check]')?.innerText.replace(/\\s+/g, ' ') ?? ''`
	);
	check(
		'/dijagnostika: "Provjeri vrijeme" passes in Chrome',
		finished && verdict === 'pass',
		finished && verdict === 'pass'
			? (/(Lokalno.*?trenutaka).*?(svakih [^U]*?)(Prijelazi|$)/
					.exec(section)
					?.slice(1, 3)
					.join(' · ') ?? '') + ` · ${/Ukupno prolazi · (\d+ ms)/.exec(section)?.[1] ?? ''}`
			: `${verdict}\n${section}`
	);
	// From its heading, just above.
	await owner.evaluate(
		`document.querySelector('[data-time-check]')?.previousElementSibling?.scrollIntoView({ block: 'start' })`
	);
	await owner.shots('24-diagnostics-time');

	// The same on temporal-polyfill, as an iPhone before iOS 27.3 runs it: a Chrome whose pages have no
	// Temporal, so the app loads the polyfill first. No session needed: the page opens without one.
	const old = await openChrome({ screens, noTemporal: true });
	try {
		await old.go(`${app}/dijagnostika`);
		const done = await old
			.until(
				`['pass', 'fail'].includes(document.querySelector('[data-time-check]')?.dataset.timeCheck)`,
				60
			)
			.catch(() => false);
		const result = await old.evaluate(
			`document.querySelector('[data-time-check]')?.dataset.timeCheck ?? 'missing'`
		);
		const text = await old.evaluate(
			`document.querySelector('[data-time-check]')?.innerText.replace(/\\s+/g, ' ') ?? ''`
		);
		const polyfilled = /Ukupno prolazi · \d+ ms · polyfill/.test(text);
		check(
			'/dijagnostika: "Provjeri vrijeme" passes on temporal-polyfill',
			done && result === 'pass' && polyfilled,
			done && result === 'pass' && polyfilled
				? `${/svakih [^U]*?(?= Prijelazi)/.exec(text)?.[0] ?? ''} · ${/Ukupno prolazi · (\d+ ms)/.exec(text)?.[1] ?? ''}`
				: `${result}\n${text}`
		);
		const violations = await old.violations();
		check('no CSP violations with the polyfill', violations.length === 0, violations.join('; '));
	} finally {
		await old.close();
	}
}

// ── The calendar ─────────────────────────────────────────────────────────────────────────────────────

const zone = 'Europe/Zagreb';
const dayFrom = (days) => Temporal.Now.plainDateISO(zone).add({ days }).toString();

/** An event's fields as the API takes them, with what's left out empty. */
const eventFields = (fields) => ({
	kind: 'event',
	notes: '',
	endDate: fields.startDate,
	startTime: null,
	endTime: null,
	firstStep: null,
	travelMin: null,
	profile: 'obicno',
	repeat: null,
	lead: null,
	members: [],
	...fields
});

/** Every live record the server has, by entity, through `GET /api/sync` page by page. */
async function serverRecords(dev) {
	const out = {
		members: [],
		events: [],
		overrides: [],
		confirmations: [],
		lists: [],
		items: []
	};
	for (let since = 0; ;) {
		const { json } = await dev.request('GET', `/api/sync?since=${since}&know=${Object.keys(out)}`);
		for (const { entity, record } of json.records) if (!record.deleted) out[entity].push(record);
		since = json.rev;
		if (!json.more) return out;
	}
}

/** Polls `test` on the server's records until it holds, or `seconds` pass; the last records either way. */
async function serverUntil(dev, test, seconds = 15) {
	const end = Date.now() + seconds * 1000;
	for (;;) {
		const records = await serverRecords(dev);
		if (test(records) || Date.now() > end) return records;
		await sleep(0.25);
	}
}

/** Takes a page's network away, or gives it back. */
const networkOf = (page) => async (offline) => {
	await page.send('Network.enable');
	await page.send('Network.emulateNetworkConditions', {
		offline,
		latency: 0,
		downloadThroughput: -1,
		uploadThroughput: -1
	});
};

/**
 * The calendar through the screens: another device's changes on screen within 2 s, 10 of 10;
 * the quick entry; Done; three entries and a Done made offline, which reach the server exactly once; then
 * the month, week and day on a phone and the wide layout at 1280 × 800 and 1024 × 768.
 */
async function calendarInChrome(owner) {
	// Another device of Ana's, from Node, writing as a second phone would.
	const other = device();
	const setup = await other.request('POST', '/api/setup', { code: setupCode });
	const ana = setup.json?.members.find((member) => member.name === 'Ana');
	const marko = setup.json?.members.find((member) => member.name === 'Marko');
	await other.request('POST', '/api/join/claim', {
		ticket: setup.json?.ticket,
		memberId: ana?.id,
		device: 'android'
	});
	const put = (fields, id = crypto.randomUUID()) =>
		other
			.request('PUT', `/api/events/${id}`, eventFields(fields))
			.then((answer) => ({ id, answer }));
	const weekly = (days) => ({ freq: 'weekly', days, interval: 1, until: null, count: null });
	const weekday = Temporal.Now.plainDateISO(zone).dayOfWeek;
	try {
		await put({
			title: 'Iz predmemorije',
			startDate: dayFrom(0),
			startTime: '07:00',
			members: [ana.id]
		});
		await put({ kind: 'task', title: 'Plati vrtić', startDate: dayFrom(0), members: [ana.id] });
		await put({
			kind: 'task',
			title: 'Registracija auta',
			startDate: dayFrom(20),
			members: [marko.id]
		});
		await put({
			title: 'Bazen',
			startDate: dayFrom(0),
			startTime: '19:00',
			endTime: '20:00',
			repeat: weekly([weekday]),
			members: [marko.id],
			lead: ana.id
		});
		await put({
			title: 'Vrtić zatvoren',
			startDate: dayFrom(3),
			endDate: dayFrom(9),
			members: [marko.id]
		});

		// Live: a change written elsewhere shows on this screen within 2 s, 10 times of 10.
		const live = dayFrom(2);
		await owner.go(`${app}/dan?d=${live}`);
		await owner.until(`document.querySelector('[data-calendar="day"]')`, 15);
		const times = [];
		const made = [];
		for (let i = 1; i <= 10; i++) {
			const start = Date.now();
			const { id } = await put({
				title: `Uživo ${i}`,
				startDate: live,
				startTime: `${String(8 + i).padStart(2, '0')}:00`,
				endTime: `${String(8 + i).padStart(2, '0')}:30`
			});
			made.push(id);
			const shown = await owner.until(shows(`Uživo ${i}`), 5).catch(() => false);
			times.push(shown ? Date.now() - start : Infinity);
		}
		check(
			'another device’s change is on screen in under 2 s, 10 of 10',
			times.every((ms) => ms < 2000),
			times.map((ms) => (Number.isFinite(ms) ? `${ms} ms` : 'never')).join(', ')
		);
		for (const id of made) await other.request('DELETE', `/api/events/${id}`);
		check('… and its deletions too', await owner.until(`!${shows('Uživo')}`, 5).catch(() => false));

		// The quick entry: + → a sentence → Save, and the server has it as the rows said.
		await owner.go(`${app}/`);
		await owner.until(`document.querySelector('[data-calendar="month"]')`, 15);
		await owner.click('Novo', { inDialog: false });
		await owner.until(`document.querySelector('dialog[open] [data-entry-text]')`);
		await owner.type('[data-entry-text]', 'sutra 17h zubar Ana put 20 min');
		await owner.until(shows('Razumio sam'));
		const rows = await owner.evaluate(`document.querySelector('dialog[open]').innerText`);
		check(
			'the quick entry shows what it understood, row by row',
			/Kad\s+Sutra/.test(rows) &&
				/U koliko\s+17:00/.test(rows) &&
				/Što\s+Zubar/.test(rows) &&
				/Tko\s+Ana/.test(rows) &&
				/Put\s+20 min/.test(rows),
			rows.replace(/\s+/g, ' ').slice(0, 300)
		);
		await owner.wait(0.3);
		await owner.shots('30-entry');
		await owner.press('Enter', 'Enter', 13);
		await owner.until(`!document.querySelector('dialog[open]')`);
		const entered = await serverUntil(other, (records) =>
			records.events.some((event) => event.title === 'Zubar')
		);
		const zubar = entered.events.find((event) => event.title === 'Zubar');
		check(
			'… and Spremi puts it on the server as shown',
			zubar?.startDate === dayFrom(1) &&
				zubar.startTime === '17:00' &&
				zubar.travelMin === 20 &&
				zubar.members.join() === ana.id,
			JSON.stringify(zubar ?? null)
		);
		await owner.shots('31-month');

		// Done on an occurrence's card.
		await owner.go(`${app}/dan?d=${dayFrom(1)}`);
		await owner.click('Zubar', { inDialog: false });
		await owner.until(`document.querySelector('dialog[open]') && ${shows('Prebaci na sutra')}`);
		await owner.wait(0.3);
		await owner.shots('32-detail');
		await owner.click('Gotovo');
		const confirmed = await serverUntil(other, (records) =>
			records.confirmations.some((item) => item.eventId === zubar?.id)
		);
		check(
			'Gotovo on the card reaches the server',
			confirmed.confirmations.filter((item) => item.eventId === zubar?.id).length === 1
		);
		await owner.until(`!document.querySelector('dialog[open]')`);
		await owner.shots('33-day');
		await owner.go(`${app}/tjedan`);
		await owner.until(`document.querySelector('[data-calendar="week"]')`, 15);
		await owner.shots('34-week');

		// Offline: three entries and a Done wait on this phone, then reach the server exactly once.
		await owner.go(`${app}/`);
		await owner.until(`document.querySelector('[data-calendar="month"]')`, 15);
		await owner.send('Network.enable');
		const network = networkOf(owner);
		await network(true);
		// DevTools cuts only the page's network: the service worker would send what waits at once (Background
		// Sync, checked with the reminders below).
		await owner.evaluate(
			`Object.assign(globalThis.SyncManager?.prototype ?? {}, { register: async () => {} }) && true`
		);
		for (const thing of ['mlijeko', 'kruh', 'jaja']) {
			await owner.click('Novo', { inDialog: false });
			await owner.until(`document.querySelector('dialog[open] [data-entry-text]')`);
			await owner.type('[data-entry-text]', `prekosutra 11h offline ${thing}`);
			await owner.until(shows('Razumio sam'));
			await owner.press('Enter', 'Enter', 13);
			await owner.until(`!document.querySelector('dialog[open]')`);
			await owner.wait(0.3);
		}
		await owner.click('Plati vrtić', { inDialog: false });
		await owner.until(`document.querySelector('dialog[open]') && ${shows('Prebaci na sutra')}`);
		await owner.click('Gotovo');
		await owner.until(`!document.querySelector('dialog[open]')`);
		check('offline, the calendar says so', await owner.evaluate(shows('Bez interneta')));
		await owner.shots('35-offline');
		const waiting = await serverRecords(other);
		check(
			'… and nothing reaches the server meanwhile',
			!waiting.events.some((event) => event.title.startsWith('Offline'))
		);
		await network(false);
		const task = waiting.events.find((event) => event.title === 'Plati vrtić');
		const count = (records) => ({
			entries: records.events.filter((event) => event.title.startsWith('Offline')).length,
			done: records.confirmations.filter((item) => item.eventId === task?.id).length
		});
		const arrived = count(
			await serverUntil(
				other,
				(records) => {
					const { entries, done } = count(records);
					return entries >= 3 && done >= 1;
				},
				30
			)
		);
		await owner.wait(3);
		const later = count(await serverRecords(other));
		await owner.go(`${app}/`);
		await owner.wait(3);
		const reloaded = count(await serverRecords(other));
		check(
			'back online, 3 entries and 1 Gotovo reach the server exactly once',
			[arrived, later, reloaded].every(({ entries, done }) => entries === 3 && done === 1),
			[arrived, later, reloaded].map(({ entries, done }) => `${entries}+${done}`).join(' → ')
		);
		check(
			'… and the offline line is gone',
			await owner.until(`!${shows('Bez interneta')}`, 5).catch(() => false)
		);

		// Wide: the left column, the month with the side column, the week, the entry as a dialog, Family.
		await owner.viewport(1280, 800, 1);
		await owner.go(`${app}/`);
		await owner.until(`document.querySelector('[data-calendar="month"]')`, 15);
		check(
			'at 1280 × 800 home is the month, with the left column and no bottom bar',
			await owner.evaluate(
				`document.querySelector('aside').checkVisibility() && ![...document.querySelectorAll('nav')].some((nav) => nav.classList.contains('fixed') && nav.checkVisibility()) && document.querySelector('aside').textContent.includes('Sljedeće')`
			)
		);
		check(
			'… and the whole month is on the screen',
			await owner.evaluate(
				`document.documentElement.scrollHeight <= innerHeight && document.querySelectorAll('[data-day]').length >= 28`
			),
			await owner.evaluate(`document.documentElement.scrollHeight + ' of ' + innerHeight`)
		);
		await owner.click('Tjedan', { inDialog: false });
		await owner.until(
			`location.pathname === '/tjedan' && document.querySelector('[data-calendar="week"]')`,
			15
		);
		await owner.shots('36-wide-week');
		// By keyboard alone: past the left column, then an edit, which closes the card and says it's saved.
		const focused = `(document.activeElement?.textContent ?? '').trim()`;
		await owner.press('Tab', 'Tab', 9);
		const skip = await owner.evaluate(focused);
		await owner.shots('36a-skip-link');
		await owner.press('Enter', 'Enter', 13);
		check(
			'the first Tab offers to skip the left column, and Enter does',
			skip === 'Preskoči na sadržaj' &&
				(await owner.evaluate(`document.activeElement?.matches('main')`)),
			skip
		);
		const frizer = await put({ title: 'Frizer', startDate: dayFrom(1), startTime: '12:00' });
		await owner.go(`${app}/dan?d=${dayFrom(1)}`);
		await owner.until(`document.querySelector('[data-calendar="day"]') && ${shows('Frizer')}`, 15);
		await owner.click('Frizer', { inDialog: false });
		await owner.click('Uredi');
		await owner.until(`document.querySelector('dialog[open]') && ${shows('Spremi')}`);
		if (!(await owner.evaluate(`Boolean(document.querySelector('[data-editor="what"] input'))`)))
			await owner.click('Što');
		await owner.until(`document.querySelector('[data-editor="what"] input')`);
		await owner.shots('36b-wide-edit');
		await owner.type('[data-editor="what"] input', 'Frizerka');
		await owner.click('Spremi');
		check(
			'a saved edit closes its card and says so where a screen reader hears it',
			await owner
				.until(
					`!document.querySelector('dialog[open]') && document.querySelector('[role="status"] [data-toast]')?.textContent.includes('Spremljeno') && document.querySelector('main').textContent.includes('Frizerka')`,
					5
				)
				.catch(() => false)
		);
		await other.request('DELETE', `/api/events/${frizer.id}`);
		await owner.go(`${app}/`);
		await owner.until(`document.querySelector('[data-calendar="month"]')`, 15);
		await owner.click('Novo', { inDialog: false });
		await owner.until(`document.querySelector('dialog[open] [data-entry-text]')`);
		await owner.type('[data-entry-text]', 'svaki utorak 18h bazen Marko');
		await owner.wait(0.4);
		await owner.shots('37-wide-entry');
		await owner.press('Escape', 'Escape', 27);
		await owner.until(`!document.querySelector('dialog[open]')`);
		await owner.go(`${app}/mjesec`);
		await owner.until(`document.querySelector('[data-calendar="month"]')`, 15);
		await owner.shots('38-wide-month');
		await owner.go(`${app}/obitelj`);
		// The headings are upper case on screen; innerText says so.
		await owner.until(`document.body.textContent.includes('Mobiteli')`);
		await owner.shots('39-wide-family');
		await owner.viewport(1024, 768, 1);
		await owner.go(`${app}/tjedan`);
		await owner.until(`document.querySelector('[data-calendar="week"]')`, 15);
		await owner.shots('40-1024-week');
		await owner.go(`${app}/`);
		await owner.until(`document.querySelector('[data-calendar="month"]')`, 15);
		await owner.shots('41-1024-month');
		await owner.viewport(390, 844);

		// /dijagnostika keeps this device's quick-entry times (a median under 5 s in 10 tries).
		await owner.go(`${app}/dijagnostika`);
		const median = await owner.until(
			`document.querySelector('[data-entry-median]')?.textContent.trim()`
		);
		check(
			'/dijagnostika shows the quick entry’s median time on this device',
			/^\d+(\.\d)? s · 4 unosa$/.test(median),
			median
		);
		await owner.go(`${app}/`);
		await owner.until(`document.querySelector('[data-calendar="month"]')`, 15);
	} catch (error) {
		throw new Error(`the calendar in Chrome: ${error.message} ${await where(owner)}`);
	}
}

// ── Lists ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The shared lists through the screens: + types into the list, several things at once; another
 * phone's changes on screen; a tick and "Undo"; ticks and additions made offline, which arrive exactly once;
 * something ticked off that comes back instead of doubling; a second list; and the wide screen with all of them.
 */
async function listsInChrome(owner) {
	const network = networkOf(owner);
	const other = device();
	const setup = await other.request('POST', '/api/setup', { code: setupCode });
	const id = (name) => setup.json?.members.find((member) => member.name === name)?.id;
	await other.request('POST', '/api/join/claim', {
		ticket: setup.json?.ticket,
		memberId: id('Marko'),
		device: 'android'
	});
	const put = (itemId, body) => other.request('PUT', `/api/items/${itemId}`, body);
	const named = (records, text) => records.items.filter((item) => item.text === text);
	const rowsOf = (ticked) =>
		`[...document.querySelectorAll('[data-list] input[type="checkbox"]')].filter((box) => box.checked === ${ticked}).map((box) => box.closest('label').querySelector('span.break-words').textContent.trim())`;
	const needed = (...texts) =>
		`JSON.stringify(${rowsOf(false)}) === ${JSON.stringify(JSON.stringify(texts))}`;
	const tap = (text) =>
		owner.evaluate(
			`[...document.querySelectorAll('[data-list] label')].find((row) => row.textContent.includes(${JSON.stringify(text)})).click()`
		);
	const add = async (text) => {
		await owner.type('[data-add-item]', text);
		await owner.press('Enter', 'Enter', 13);
	};
	const fits = `document.documentElement.scrollWidth <= innerWidth`;
	try {
		await owner.go(`${app}/`);
		await owner.until(`document.querySelector('[data-calendar="month"]')`, 15);
		await owner.click('Popisi', { inDialog: false });
		await owner.until(`${heading('Popisi')} && ${shows('Popis je prazan.')}`, 15);
		check(
			'Popisi starts with Kupovina, empty and ready to type in',
			await owner.evaluate(
				`document.querySelector('main nav a[aria-current="page"]')?.textContent.trim() === 'Kupovina'`
			)
		);
		await owner.shots('60-lists-empty');
		await owner.click('Novo', { inDialog: false });
		check(
			'+ on Popisi types into the list',
			await owner.evaluate(
				`document.activeElement?.matches('[data-add-item]') && !document.querySelector('dialog[open]')`
			)
		);
		await add('mlijeko, kruh, 1,5 l soka');
		await owner.until(needed('Mlijeko', 'Kruh', '1,5 l soka'));
		const added = await serverUntil(other, (records) => records.items.length >= 3);
		check(
			'one line is three things, on top in the order typed, and the field stays ready',
			added.items.length === 3 &&
				added.lists.length === 1 &&
				added.lists[0].name === 'Kupovina' &&
				added.items.every((item) => item.addedBy === id('Ana')) &&
				(await owner.evaluate(
					`document.activeElement?.matches('[data-add-item]') && document.activeElement.value === ''`
				)) &&
				(await owner.until(needed('Mlijeko', 'Kruh', '1,5 l soka'), 3).catch(() => false)),
			JSON.stringify(added.items.map((item) => item.text))
		);
		const list = added.lists[0].id;

		const start = Date.now();
		await put(crypto.randomUUID(), { listId: list, text: 'Jaja' });
		await owner.until(needed('Jaja', 'Mlijeko', 'Kruh', '1,5 l soka'), 5);
		const addedIn = Date.now() - start;
		await put(named(added, 'Kruh')[0].id, { done: true });
		await owner.until(needed('Jaja', 'Mlijeko', '1,5 l soka'), 5);
		check(
			'what another phone adds and ticks shows here in under 2 s',
			addedIn < 2000 && (await owner.evaluate(`${rowsOf(true)}.join() === 'Kruh'`)),
			`${addedIn} ms`
		);

		await tap('Mlijeko');
		await serverUntil(other, (records) => named(records, 'Mlijeko')[0].doneAt !== null);
		await owner.until(needed('Jaja', '1,5 l soka'), 5);
		await owner.shots('61-lists');
		await owner.click('Poništi', { inDialog: false });
		await owner.until(needed('Jaja', 'Mlijeko', '1,5 l soka'), 5);
		const undone = await serverUntil(
			other,
			(records) => named(records, 'Mlijeko')[0].doneAt === null
		);
		check(
			'a tap ticks for everyone, and “Poništi” puts it back in its place',
			named(undone, 'Mlijeko')[0].doneAt === null
		);

		// A shop without a signal: a tick and two additions wait here, then arrive once.
		await network(true);
		await owner.evaluate(
			`Object.assign(globalThis.SyncManager?.prototype ?? {}, { register: async () => {} }) && true`
		);
		await tap('Jaja');
		await add('sir, kava');
		await owner.until(
			`${needed('Sir', 'Kava', 'Mlijeko', '1,5 l soka')} && ${shows('Bez interneta')}`
		);
		await owner.shots('62-lists-offline');
		const meanwhile = await serverRecords(other);
		const signal = Date.now();
		await network(false);
		const settled = (records) =>
			named(records, 'Sir').length === 1 &&
			named(records, 'Kava').length === 1 &&
			named(records, 'Jaja')[0].doneAt !== null;
		const arrived = await serverUntil(other, settled, 30);
		await owner.wait(2);
		const later = await serverRecords(other);
		check(
			'offline, ticks and additions wait on the phone, then arrive exactly once',
			!named(meanwhile, 'Sir').length &&
				named(meanwhile, 'Jaja')[0].doneAt === null &&
				settled(arrived) &&
				settled(later) &&
				later.items.length === 6,
			`${later.items.length} things`
		);
		check(
			'… and a tick keeps when it was made, not when it arrived',
			named(later, 'Jaja')[0].doneAt < signal &&
				named(later, 'Jaja')[0].ticks.at(-1).at === named(later, 'Jaja')[0].doneAt
		);

		await add('kruh, sir');
		const back = await serverUntil(other, (records) => named(records, 'Kruh')[0].doneAt === null);
		check(
			'something ticked off comes back instead of doubling, and what’s there already is said',
			back.items.length === 6 &&
				named(back, 'Kruh')[0].addedBy === id('Ana') &&
				(await owner.until(shows('Već je na popisu: Sir'), 5).catch(() => false)) &&
				(await owner
					.until(needed('Kruh', 'Sir', 'Kava', 'Mlijeko', '1,5 l soka'), 5)
					.catch(() => false))
		);

		// A thing's card: its words, and Delete with a way back.
		await owner.evaluate(`document.querySelector('[aria-label="Mogućnosti: Kava"]').click()`);
		await owner.click('Uredi');
		await owner.until(`document.querySelector('dialog[open]') && ${shows('Dodano: Ana')}`);
		await owner.wait(0.3);
		await owner.shots('63-lists-item');
		await owner.click('Obriši');
		await owner.until(needed('Kruh', 'Sir', 'Mlijeko', '1,5 l soka'), 5);
		await owner.click('Poništi', { inDialog: false });
		await owner.until(needed('Kruh', 'Sir', 'Kava', 'Mlijeko', '1,5 l soka'), 5);
		check('deleting a thing can be undone', true);

		// A list of another name, opened as soon as it's made.
		await owner.click('Novi popis', { inDialog: false });
		await owner.until(`document.querySelector('dialog[open] input')`);
		await owner.type('dialog[open] input', 'Ljekarna');
		await owner.wait(0.3);
		await owner.shots('64-lists-new');
		await owner.press('Enter', 'Enter', 13);
		await owner.until(
			`!document.querySelector('dialog[open]') && document.querySelector('main nav a[aria-current="page"]')?.textContent.trim() === 'Ljekarna'`
		);
		await add(`aspirin, ${'vrlodugačkariječ'.repeat(9)}`);
		await owner.until(`${rowsOf(false)}.length === 2`);
		check(
			'a new list opens to be typed in, and long words stay on the screen',
			await owner.evaluate(fits)
		);
		await owner.shots('65-lists-second');
		// "Lists" in the bar while on the second list: the same screen, without `?p=`.
		await owner.evaluate(
			`[...document.querySelectorAll('nav a[href="/popisi"]')].find((link) => link.offsetParent).click()`
		);
		await owner.until(`!location.search`);
		await owner.wait(0.3);
		check(
			'“Popisi” in the bar stays on the list that’s open',
			await owner.evaluate(
				`document.querySelector('main nav a[aria-current="page"]')?.textContent.includes('Ljekarna') ?? false`
			)
		);
		// Something with a very long name ticked off: "Undo" is still on the screen.
		await owner.evaluate(
			`[...document.querySelectorAll('main li')].find((row) => row.textContent.includes('rlodugačkariječ')).querySelector('input[type=checkbox]').click()`
		);
		await owner.until(`document.querySelector('[data-toast] button')`);
		await owner.wait(0.3);
		check(
			'a long name leaves the message, and “Poništi”, on the screen',
			await owner.evaluate(
				`[document.querySelector('[data-toast]'), document.querySelector('[data-toast] button')].every((part) => { const { left, right, height } = part.getBoundingClientRect(); return left >= 0 && right <= innerWidth && height >= 44 && height <= 72; })`
			),
			await owner.evaluate(
				`JSON.stringify([...document.querySelectorAll('[data-toast], [data-toast] button')].map((part) => part.getBoundingClientRect()).map(({ left, right, height }) => [left, right, height].map(Math.round)))`
			)
		);
		await owner.shots('69-lists-toast');
		await owner.click('Poništi', { inDialog: false });
		await owner.until(`${rowsOf(false)}.length === 2`);
		await owner.go(`${app}/popisi`);
		check(
			'Popisi opens on the list used last',
			await owner
				.until(
					`document.querySelector('main nav a[aria-current="page"]')?.textContent.includes('Ljekarna') && ${shows('Aspirin')}`,
					10
				)
				.catch(() => false)
		);

		// An app that has just learnt of a new kind of record asks for everything again.
		await serverUntil(other, (records) => named(records, 'Aspirin').length === 1);
		await owner.wait(0.5);
		await owner.evaluate(`new Promise((resolve, reject) => {
			const opening = indexedDB.open('homebase');
			opening.onerror = () => reject(opening.error);
			opening.onsuccess = () => {
				const tx = opening.result.transaction(['records', 'meta'], 'readwrite');
				tx.objectStore('meta').put('members,events', 'known');
				const keys = tx.objectStore('records').getAllKeys();
				keys.onsuccess = () => {
					for (const key of keys.result) if (key.startsWith('lists/') || key.startsWith('items/')) tx.objectStore('records').delete(key);
				};
				tx.oncomplete = () => (opening.result.close(), resolve(true));
			};
		})`);
		await owner.go(`${app}/popisi`);
		check(
			'an updated app fetches what its earlier version didn’t know',
			await owner
				.until(
					`${shows('Aspirin')} && document.querySelectorAll('main nav a[href^="/popisi?p="]').length === 2`,
					10
				)
				.catch(() => false)
		);

		await owner.viewport(1280, 800, 1);
		await owner.go(`${app}/popisi`);
		await owner.until(
			`document.querySelectorAll('[data-list]').length === 2 && ${shows('Aspirin')}`,
			10
		);
		check('on a wide screen every list is side by side', await owner.evaluate(fits));
		await owner.shots('66-wide-lists');
		await owner.viewport(1024, 768, 1);
		await owner.wait(0.3);
		await owner.shots('67-1024-lists');
		await owner.viewport(390, 844);

		// Deleting a list asks first, and leaves the other.
		await owner.go(`${app}/popisi`);
		await owner.until(shows('Aspirin'), 10);
		await owner.evaluate(`document.querySelector('[aria-label="Mogućnosti: Ljekarna"]').click()`);
		await owner.click('Obriši popis');
		await owner.until(shows('nestaje za sve'));
		await owner.wait(0.3);
		await owner.shots('68-lists-delete');
		await owner.evaluate(
			`[...document.querySelectorAll('dialog[open] button')].find((button) => button.textContent.trim() === 'Obriši').click()`
		);
		const left = await serverUntil(other, (records) => records.lists.length === 1);
		check(
			'a deleted list goes for everyone, and the first one is shown',
			left.lists.length === 1 &&
				left.lists[0].name === 'Kupovina' &&
				(await owner
					.until(`!document.querySelector('dialog[open]') && ${shows('Kava')}`, 5)
					.catch(() => false))
		);

		// Lines pasted from a message are as many things, not one long word.
		await owner.evaluate(`(() => {
			const data = new DataTransfer();
			data.setData('text/plain', '- ulje\\n- sol\\n');
			document.querySelector('[data-add-item]').dispatchEvent(
				new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
			);
		})()`);
		const pasted = await serverUntil(
			other,
			(records) => named(records, 'Ulje').length && named(records, 'Sol').length
		);
		check(
			'pasted lines are as many things',
			named(pasted, 'Ulje').length === 1 && named(pasted, 'Sol').length === 1
		);

		await owner.until(shows('Obriši gotovo'));
		await owner.click('Obriši gotovo', { inDialog: false });
		await owner.until(
			`document.querySelector('dialog[open]') && ${shows('će se obrisati 1 stvar.')}`
		);
		await owner.click('Obriši');
		const cleared = await serverUntil(other, (records) => !named(records, 'Jaja').length);
		check(
			'“Obriši gotovo” deletes what’s ticked off and nothing else',
			cleared.items
				.filter((item) => item.listId === list)
				.map((item) => item.text)
				.sort()
				.join() === '1,5 l soka,Kava,Kruh,Mlijeko,Sir,Sol,Ulje',
			cleared.items.map((item) => item.text.slice(0, 20)).join(', ')
		);
	} catch (error) {
		throw new Error(`lists in Chrome: ${error.message} ${await where(owner)}`);
	}
}

/**
 * What makes a list the family's own, through the screens: what was on it before, offered
 * from the first letter, by finger and by keys, with the phone's keyboard staying; its paper, on every phone; and
 * its order: as it was ticked off on two trips to the shop, still while someone is shopping, or by the alphabet.
 */
async function papersInChrome(owner) {
	const other = device();
	const setup = await other.request('POST', '/api/setup', { code: setupCode });
	await other.request('POST', '/api/join/claim', {
		ticket: setup.json?.ticket,
		memberId: setup.json?.members.find((member) => member.name === 'Marko')?.id,
		device: 'android'
	});
	const put = (id, body) => other.request('PUT', `/api/items/${id}`, body);
	const field = '[data-add-item]';
	const rows = `[...document.querySelectorAll('[data-list] input[type="checkbox"]')].filter((box) => !box.checked).map((box) => box.closest('label').querySelector('span.break-words').textContent.trim())`;
	const needed = (...texts) => `${rows}.join('|') === ${JSON.stringify(texts.join('|'))}`;
	const offers = `[...document.querySelectorAll('[role="option"]')].map((option) => option.innerText.replace(/\\s+/g, ' ').trim()).join('|')`;
	const says = (text) =>
		owner
			.until(
				`document.querySelector('[data-toast]')?.innerText.includes(${JSON.stringify(text)})`,
				4
			)
			.catch(() => false);
	const openForm = async () => {
		await owner.evaluate(`document.querySelector('[aria-label="Mogućnosti: Kupovina"]').click()`);
		await owner.click('Uredi popis');
		await owner.until(`document.querySelector('dialog[open] input[value="route"]')`);
		await owner.wait(0.3);
	};
	const choose = (value) =>
		owner.evaluate(`document.querySelector('dialog[open] input[value="${value}"]').click()`);
	const save = async () => {
		await owner.click('Spremi');
		await owner.until(`!document.querySelector('dialog[open]')`);
	};
	try {
		await owner.go(`${app}/popisi`);
		await owner.until(shows('Kava'), 10);
		const before = await serverRecords(other);
		const [list] = before.lists;
		const idOf = (text) => before.items.find((item) => item.text === text).id;

		await owner.evaluate(
			`document.querySelector('${field}').addEventListener('blur', () => (globalThis.__blurs = (globalThis.__blurs ?? 0) + 1)) ?? true`
		);
		await owner.type(field, 'j');
		await owner.until(`${offers} === 'Jaja'`, 4);
		await owner.touch('[role="option"]');
		await owner.until(`${rows}[0] === 'Jaja'`, 4);
		check(
			'something deleted before is offered by its first letter, and a finger adds it with the keyboard still up',
			await owner.evaluate(
				`document.activeElement?.matches('${field}') && document.activeElement.value === '' && !globalThis.__blurs && !document.querySelector('[role="option"]')`
			)
		);
		await owner.type(field, 'kruh, s');
		await owner.until(`${offers}.split('|').length === 3`, 4);
		check(
			'what’s on the list already is marked, whichever of its words is typed',
			(await owner.evaluate(offers))
				.split('|')
				.every((offer) => /^(Sir|Sol|1,5 l soka) na popisu$/.test(offer)),
			await owner.evaluate(offers)
		);
		await owner.shots('70-lists-offered');
		await owner.press('ArrowDown', 'ArrowDown', 40);
		const marked = await owner.evaluate(
			`document.getElementById(document.activeElement.getAttribute('aria-activedescendant'))?.getAttribute('aria-selected')`
		);
		await owner.press('Escape', 'Escape', 27);
		const closed = await owner.evaluate(
			`!document.querySelector('[role="option"]') && document.activeElement.value === 'kruh, s'`
		);
		await owner.type(field, 'mli');
		await owner.until(`${offers} === 'Mlijeko na popisu'`, 4);
		await owner.press('ArrowDown', 'ArrowDown', 40);
		await owner.press('Enter', 'Enter', 13);
		check(
			'the arrow keys, Enter and Escape work it too',
			marked === 'true' && closed && Boolean(await says('Već je na popisu: Mlijeko'))
		);

		// Two trips to the shop, two days ago and yesterday, a minute between things.
		const day = 24 * 60 * 60_000;
		const walk = async (daysAgo, texts) => {
			const start = Date.now() - daysAgo * day;
			for (const [i, text] of texts.entries()) {
				await put(idOf(text), { done: true, at: start + i * 60_000 });
				await put(idOf(text), { again: true });
			}
		};
		await walk(2, ['Kruh', 'Mlijeko', 'Sir', 'Kava', 'Ulje', 'Sol']);
		await walk(1, ['Kruh', 'Mlijeko', 'Kava', 'Sol']);
		await openForm();
		await choose('blue');
		await choose('route');
		await owner.until(shows('Naučeno iz 2 kupovine.'), 5);
		await owner.shots('71-lists-form');
		await save();
		await owner.until(`document.querySelector('[data-list]').dataset.paper === 'blue'`, 4);
		const saved = await serverUntil(other, (records) => records.lists[0].color === 'blue');
		check(
			'a list’s paper and order are chosen once, for everyone',
			saved.lists[0].color === 'blue' &&
				saved.lists[0].sorting === 'route' &&
				saved.lists[0].name === 'Kupovina'
		);
		const route = ['Kruh', 'Mlijeko', 'Sir', 'Kava', 'Ulje', 'Sol'];
		check(
			'the list runs as the family walked through the shop, with what it never ticked off on top',
			await owner.until(needed('Jaja', '1,5 l soka', ...route), 4).catch(() => false),
			await owner.evaluate(`${rows}.join(', ')`)
		);
		await owner.shots('72-lists-route');
		for (const text of ['Sir', 'Kruh'])
			await owner.evaluate(
				`[...document.querySelectorAll('[data-list] label')].find((row) => row.textContent.includes('${text}')).click()`
			);
		await serverUntil(
			other,
			(records) =>
				records.items.filter((item) => item.doneAt !== null && /^(Sir|Kruh)$/.test(item.text))
					.length === 2
		);
		check(
			'and doesn’t rearrange itself while someone is shopping',
			await owner
				.until(needed('Jaja', '1,5 l soka', 'Mlijeko', 'Kava', 'Ulje', 'Sol'), 4)
				.catch(() => false),
			await owner.evaluate(`${rows}.join(', ')`)
		);

		await other.request('PUT', `/api/lists/${list.id}`, { sorting: 'abc', color: 'green' });
		check(
			'by the alphabet, how much of a thing doesn’t count, and another phone’s choice shows at once',
			await owner
				.until(
					`${needed('Jaja', 'Kava', 'Mlijeko', '1,5 l soka', 'Sol', 'Ulje')} && document.querySelector('[data-list]').dataset.paper === 'green'`,
					5
				)
				.catch(() => false),
			await owner.evaluate(`${rows}.join(', ')`)
		);

		// The phone's keyboard over the bottom of the page: Chrome on a computer has none, so its viewport says so.
		await owner.evaluate(
			`(Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => 500 }), visualViewport.dispatchEvent(new Event('resize')))`
		);
		await owner.type(field, 'limun');
		await owner.press('Enter', 'Enter', 13);
		check(
			'in any order but its own, what was added is said, above the phone’s keyboard',
			Boolean(await says('Dodano: Limun')) &&
				(await owner.evaluate(
					`document.querySelector('[data-toast]').getBoundingClientRect().bottom <= 500`
				))
		);
		await owner.evaluate(
			`(delete visualViewport.height, visualViewport.dispatchEvent(new Event('resize')))`
		);
		return other;
	} catch (error) {
		throw new Error(`papers in Chrome: ${error.message} ${await where(owner)}`);
	}
}

/**
 * Holding, everywhere: a finger held on a list's name, a thing on it, a day and an entry, and a right click on a
 * computer; dragging a thing to its place, and the same without dragging.
 */
async function holdingInChrome(owner, other) {
	const open = `document.querySelector('dialog[open]')`;
	const menu = `[...document.querySelectorAll('dialog[open] li button')].map((button) => button.textContent.trim()).join('|')`;
	const rows = `[...document.querySelectorAll('main li[data-row] input:not(:checked)')].map((box) => box.closest('label').querySelector('span.break-words').textContent.trim())`;
	const read = async () => (await owner.evaluate(`${rows}.join('|')`)).split('|');
	const reads = (texts) =>
		owner.until(`${rows}.join('|') === ${JSON.stringify(texts.join('|'))}`, 5).catch(() => false);
	const row = async (text) =>
		`[data-row="${await owner.evaluate(`[...document.querySelectorAll('main li[data-row]')].find((row) => row.textContent.includes(${JSON.stringify(text)})).dataset.row`)}"]`;
	const close = async () => {
		await owner.press('Escape', 'Escape', 27);
		await owner.until(`!${open}`);
		await owner.wait(0.3);
	};
	try {
		const lists = async () => (await serverRecords(other)).lists;
		const [first] = await lists();
		await other.request('PUT', `/api/lists/${first.id}`, { sorting: 'abc' });
		const second = crypto.randomUUID();
		await other.request('PUT', `/api/lists/${second}`, { name: 'Ljekarna' });
		await owner.go(`${app}/popisi?p=${first.id}`);
		await owner.until(`${rows}.length > 3 && ${shows('Ljekarna')}`, 10);
		await owner.wait(1);

		const before = await read();
		const [top, next, third] = before;
		await owner.hold(await row(top));
		check(
			'a thing held offers what can be done with it, and isn’t ticked',
			(await owner.evaluate(menu)) === 'Uredi|Promijeni redoslijed|Obriši' && (await reads(before)),
			await owner.evaluate(menu)
		);
		await owner.shots('73-hold-item');
		await close();

		const lifted = `Boolean(document.querySelector('[data-lifted]') && document.querySelector('[data-drop]'))`;
		let line = false;
		await owner.hold(await row(top), {
			to: await row(third),
			during: async () => {
				line = await owner.evaluate(lifted);
				await owner.shots('74-hold-drag', { passing: true });
			}
		});
		const moved = [next, third, top, ...before.slice(3)];
		const custom = await serverUntil(other, (records) =>
			records.lists.some((list) => list.sorting === 'custom')
		);
		check(
			'held and dragged, it goes where it’s dropped, for everyone, and the list is in its own order',
			line &&
				Boolean(await reads(moved)) &&
				custom.lists.find(({ id }) => id === first.id).order.length > 3 &&
				(await owner.evaluate(`!document.querySelector('[data-lifted], [data-drop]') && !${open}`)),
			(await read()).join(', ')
		);
		check(
			'… which is said, and “Poništi” takes it back',
			Boolean(await owner.until(shows('Popis je sada u vašem redoslijedu.'), 3).catch(() => false))
		);
		await owner.click('Poništi', { inDialog: false });
		check('… to the order it had', Boolean(await reads(before)), (await read()).join(', '));

		// A finger that moves at once scrolls, as always.
		await owner.evaluate(`scrollTo(0, 0)`);
		await owner.send('Input.synthesizeScrollGesture', {
			x: 150,
			y: 600,
			yDistance: -200,
			gestureSourceType: 'touch'
		});
		check(
			'a finger that doesn’t wait scrolls the page and moves nothing',
			(await owner.evaluate(
				`scrollY > 50 && !document.querySelector('[data-lifted]') && !${open}`
			)) && Boolean(await reads(before)),
			`${await owner.evaluate('scrollY')} px`
		);
		await owner.evaluate(`scrollTo(0, 0)`);

		// The same without dragging, and by the handle.
		await owner.evaluate(`document.querySelector('[aria-label="Mogućnosti: ${top}"]').click()`);
		await owner.click('Promijeni redoslijed');
		await owner.until(`document.querySelector('dialog[open] [data-handle]')`);
		await owner.wait(0.3);
		await owner.shots('75-order-sheet');
		await owner.click(`Pomakni dolje: ${top}`);
		await owner.until(
			`document.querySelector('dialog[open] [data-row]:nth-child(2)').textContent.includes(${JSON.stringify(top)})`
		);
		await owner.hold('dialog[open] [data-row]:first-child [data-handle]', {
			to: 'dialog[open] [data-row]:nth-child(3)'
		});
		await close();
		check(
			'the same order is made with the arrows and the handles of its sheet',
			Boolean(await reads([top, third, next, ...before.slice(3)])),
			(await read()).join(', ')
		);

		await owner.hold(`main nav a[href="/popisi?p=${second}"]`);
		check(
			'a list’s name held offers the same for the list, without opening it',
			(await owner.evaluate(menu)) === 'Uredi popis|Redoslijed popisa|Obriši popis' &&
				(await owner.evaluate(`location.search.includes('${first.id}')`)),
			await owner.evaluate(menu)
		);
		await owner.shots('76-hold-list');
		await owner.click('Redoslijed popisa');
		await owner.until(`document.querySelector('dialog[open] [data-handle]')`);
		await owner.wait(0.3);
		await owner.click('Pomakni gore: Ljekarna');
		const sorted = await serverUntil(
			other,
			(records) =>
				records.lists.find(({ id }) => id === second).sort === 0 &&
				records.lists.find(({ id }) => id === first.id).sort === 1
		);
		await close();
		check(
			'lists change places for everyone',
			sorted.lists.find(({ id }) => id === second).sort === 0 &&
				(await owner.evaluate(
					`document.querySelector('main nav a').textContent.includes('Ljekarna')`
				))
		);

		// Held and dragged, a name goes to its place at once, as a thing does.
		const placed = (records, ids) =>
			ids.every((id, sort) => records.lists.find((list) => list.id === id).sort === sort);
		const names = `[...document.querySelectorAll('main nav a')].map((link) => link.dataset.row).join('|')`;
		await owner.evaluate(`document.querySelector('main nav').scrollLeft = 0`);
		line = false;
		await owner.hold(`main nav a[data-row="${second}"]`, {
			to: `main nav a[data-row="${first.id}"]`,
			across: true,
			during: async () => {
				line = await owner.evaluate(lifted);
				await owner.shots('76b-hold-list-drag', { passing: true });
			}
		});
		const back = await serverUntil(other, (records) => placed(records, [first.id, second]));
		check(
			'a list’s name held and dragged puts the lists in order, with no menu and nothing opened',
			line &&
				placed(back, [first.id, second]) &&
				(await owner.evaluate(names)).startsWith(`${first.id}|${second}`) &&
				(await owner.evaluate(
					`!document.querySelector('[data-lifted], [data-drop]') && !${open} && location.search.includes('${first.id}')`
				)),
			await owner.evaluate(names)
		);

		// A computer: a right click, and the menu where the mouse is.
		await owner.viewport(1280, 800, 1);
		await owner.go(`${app}/popisi`);
		await owner.until(`${rows}.length > 3`, 10);
		await owner.wait(0.5);
		await owner.rightClick(await row(top));
		check(
			'on a computer a right click does it, beside the mouse',
			(await owner.evaluate(menu)) === 'Uredi|Promijeni redoslijed|Obriši' &&
				(await owner.evaluate(`${open}.getBoundingClientRect().width < 320`))
		);
		await owner.shots('77-wide-right-click');
		await close();
		const wideRows = await read();
		await owner.holdMouse(await row(wideRows[0]), await row(wideRows[1]));
		check(
			'… and a thing held with the mouse can be dragged, without being ticked',
			Boolean(await reads([wideRows[1], wideRows[0], ...wideRows.slice(2)])),
			(await read()).join(', ')
		);
		line = false;
		await owner.holdMouse(`[data-list="${first.id}"] h2`, `[data-list="${second}"] h2`, {
			across: true,
			during: async () => {
				line = await owner.evaluate(lifted);
				await owner.shots('77b-wide-list-drag', { passing: true });
			}
		});
		const swapped = await serverUntil(other, (records) => placed(records, [second, first.id]));
		check(
			'… and so can a whole list, by its name',
			line &&
				placed(swapped, [second, first.id]) &&
				(await owner.evaluate(`document.querySelector('[data-list]').dataset.list`)) === second &&
				(await owner.evaluate(`!document.querySelector('[data-lifted], [data-drop]') && !${open}`))
		);
		await owner.viewport(390, 844);

		// The calendar: a day tapped, a day held, and an entry.
		await owner.go(`${app}/`);
		await owner.until(`document.querySelector('[data-calendar="month"] [data-day]')`, 10);
		await owner.wait(0.3);
		await owner.hold('[data-calendar="month"] [data-day$="-15"]');
		check(
			'a day of the month held offers an entry, the day and its week',
			(await owner.evaluate(menu)) === 'Novi događaj|Otvori dan|Otvori tjedan',
			await owner.evaluate(menu)
		);
		await owner.shots('78a-hold-day-menu');
		await owner.click('Otvori tjedan');
		await owner.until(`document.querySelector('[data-calendar="week"]')`, 5);
		await owner.go(`${app}/`);
		await owner.until(`document.querySelector('[data-calendar="month"] [data-day]')`, 10);
		await owner.wait(0.3);
		await owner.evaluate(
			`document.querySelector('[data-calendar="month"] [data-day$="-15"]').click()`
		);
		await owner.until(`document.querySelector('dialog[open] [data-entry-text]')`, 4);
		const held = await owner.evaluate(`${open}.querySelector('header').textContent`);
		await owner.type('[data-entry-text]', 'proba držanja 9h');
		await owner.until(shows('09:00'));
		await owner.shots('78-tap-day');
		// Reminded at exactly 13:45, two days before.
		const reminderRow = `[...${open}.querySelectorAll('button[aria-expanded]')].find((button) => button.textContent.includes('Podsjetnik'))`;
		await owner.evaluate(`${reminderRow}.click()`);
		await owner.until(`document.querySelector('[data-remind-exact]')`, 4);
		await owner.evaluate(`document.querySelector('[data-remind-exact]').click()`);
		await owner.until(`document.querySelector('[data-remind-time]')`, 4);
		await owner.evaluate(`(() => {
			const set = (selector, value) => {
				const input = document.querySelector(selector);
				input.value = value;
				input.dispatchEvent(new Event('change', { bubbles: true }));
			};
			set('[data-remind-time]', '13:45');
			const date = document.querySelector('[data-remind-date]');
			set('[data-remind-date]', date.max.replace(/15$/, '13'));
			document.querySelector('[data-remind-exact]').scrollIntoView({ block: 'center' });
		})()`);
		await owner.until(shows('u 13:45'), 4);
		await owner.shots('78b-remind-exact');
		await owner.click('Spremi');
		const made = await serverUntil(other, (records) =>
			records.events.some(({ title }) => /^proba držanja$/i.test(title))
		);
		const event = made.events.find(({ title }) => /^proba držanja$/i.test(title));
		check(
			'a day tapped starts an entry on it',
			/15\. /.test(held) && event?.startDate.endsWith('-15') && event.startTime === '09:00',
			`${held} ${event?.startDate}`
		);
		check(
			'… and its reminder is at the exact day and time chosen',
			event?.remind?.days === 2 && event.remind.time === '13:45',
			JSON.stringify(event?.remind)
		);
		await owner.evaluate(
			`document.querySelector('[data-calendar="month"] [data-day$="-15"]').click()`
		);
		await owner.until(`document.querySelector('[data-that-day]')`, 4);
		check(
			'… and the same day tapped again shows it',
			await owner.evaluate(
				`/proba držanja/i.test(document.querySelector('[data-that-day]').textContent)`
			)
		);
		await owner.shots('78c-that-day');
		await owner.click('Otvori dan');
		await owner.until(`document.querySelector('[data-calendar="day"]')`, 5);
		await owner.go(`${app}/dan?d=${event.startDate}`);
		await owner.until(shows('Proba držanja'), 10);
		await owner.wait(0.3);
		await owner.evaluate(
			`[...document.querySelectorAll('[data-calendar] button')].find((button) => /proba držanja/i.test(button.textContent)).dataset.probe = ''`
		);
		await owner.hold('[data-probe]');
		check(
			'an entry held offers what its card does',
			(await owner.evaluate(menu)) === 'Gotovo|Prebaci na sutra|Uredi|Obriši',
			await owner.evaluate(menu)
		);
		await owner.shots('79-hold-entry');
		await owner.click('Uredi');
		await owner.until(`${open} && ${shows('Odustani')}`, 4);
		await owner.wait(0.3);
		await close();
		await owner.hold('[data-probe]');
		await owner.click('Obriši');
		await owner.until(shows('nestaje za sve'), 4).catch(() => {});
		await owner.wait(0.4);
		await owner.evaluate(
			`[...document.querySelectorAll('dialog[open]')].at(-1).querySelectorAll('button')[1].click()`
		);
		const gone = await serverUntil(
			other,
			(records) => !records.events.some(({ id }) => id === event.id)
		);
		check('… Uredi and Obriši too', !gone.events.some(({ id }) => id === event.id));
		// As the flows after this one know it.
		await other.request('DELETE', `/api/lists/${second}`);
	} catch (error) {
		throw new Error(`holding in Chrome: ${error.message} ${await where(owner)}`);
	}
}

// ── Reminders ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * Reminders through the screens: "Now" with Done, "Undo" and Snooze, the reminder's
 * card from its address, and the reviews' switches. Built, where the service worker runs as deployed: a push
 * shown with its buttons, "Done" on it without the app's help, with and without a network, and a tap that
 * opens the card. When reminders go out is worker/alarm.test.ts's; here the page's clock is three minutes ahead,
 * so one that's due in a minute already waits.
 */
async function remindersInChrome(owner) {
	const network = networkOf(owner);
	const other = device();
	const setup = await other.request('POST', '/api/setup', { code: setupCode });
	const id = (name) => setup.json?.members.find((member) => member.name === name)?.id;
	await other.request('POST', '/api/join/claim', {
		ticket: setup.json?.ticket,
		memberId: id('Marko'),
		device: 'android'
	});
	const at = (minutes) => Temporal.Now.zonedDateTimeISO(zone).add({ minutes });
	const add = async (title, minutes, fields = {}) => {
		const start = at(minutes);
		const eventId = crypto.randomUUID();
		const startDate = start.toPlainDate().toString();
		await other.request(
			'PUT',
			`/api/events/${eventId}`,
			eventFields({
				title,
				startDate,
				startTime: start.toPlainTime().toString().slice(0, 5),
				...fields
			})
		);
		return { eventId, startDate, about: `${eventId}/${startDate}`, tag: `${eventId}_${startDate}` };
	};
	const doneOf = (eventId) => (records) =>
		records.confirmations.some((item) => item.eventId === eventId && item.state === 'done');
	const strip = `document.querySelector('[data-now]')?.textContent.replace(/\\s+/g, ' ') ?? ''`;
	const inRow = (title, label) =>
		`[...[...document.querySelectorAll('[data-now] li')].find((row) => row.textContent.includes(${JSON.stringify(title)})).querySelectorAll('button')].find((button) => button.textContent.trim() === ${JSON.stringify(label)}).click()`;
	try {
		// The earlier flows' events aren't what this is about.
		for (const event of (await serverRecords(other)).events)
			await other.request('DELETE', `/api/events/${event.id}`);
		await owner.go(`${app}/`);
		await owner.until(`document.querySelector('[data-calendar="month"]')`, 15);
		const ana = id('Ana');
		const dentist = await add('Zubar', 81, {
			travelMin: 20,
			members: [id('Ema')],
			lead: ana,
			firstStep: 'uzmi knjižicu'
		});
		const line = await owner
			.until(`document.querySelector('[data-next]')?.textContent.trim()`, 5)
			.catch(() => '');
		check(
			'with nothing waiting, home says what’s next and when to leave',
			/^Sljedeće: Zubar · Ema u \d+:\d\d · kreni za 1 h( 1 min)?$/.test(line),
			line
		);
		await owner.shots('50-next');

		await owner.shiftClock(3);
		await add('Banka', 62, { members: [ana] });
		await add('Trening', 62, { members: [ana, id('Marko')] });
		await add('Majstor', 63, {});
		await owner.go(`${app}/`);
		await owner.until(`document.querySelectorAll('[data-now] li').length === 3`, 15);
		const said = await owner.evaluate(strip);
		check(
			'"Sad" shows three reminders waiting for me, and how many more there are',
			/Zubar · Ema\s*kreni za \d+ min/.test(said) && /i još 1/.test(said),
			said
		);
		check(
			'… a long name is cut, and no row is wider than the screen',
			await owner.evaluate(
				`[...document.querySelectorAll('[data-now] li')].every((row) => row.getBoundingClientRect().right <= innerWidth - 16)`
			)
		);
		await owner.shots('51-now');
		await owner.evaluate(inRow('Banka', 'Odgodi'));
		await owner.until(shows('Sutra'));
		await owner.shots('52-now-later');
		await owner.evaluate(inRow('Banka', '10 min'));
		await owner.until(shows('Odgođeno, javim se'));
		check(
			'Odgodi puts one off and says when it’s back',
			await owner.until(`!(${strip}).includes('Banka')`, 5).catch(() => false),
			await owner.evaluate(strip)
		);
		await owner.evaluate(inRow('Trening', 'Gotovo'));
		await owner.until(`!(${strip}).includes('Trening')`, 5);
		await owner.shots('53-now-undo');
		await owner.click('Poništi');
		check(
			'Gotovo takes one tap, and "Poništi" takes it back',
			await owner.until(`(${strip}).includes('Trening')`, 5).catch(() => false)
		);

		// The card, from the address a notification opens.
		await owner.go(`${app}/?potvrdi=${dentist.about}`);
		await owner.until(`document.querySelector('dialog[open] [data-reminder]')`, 15);
		await owner.wait(0.3);
		const card = await owner.evaluate(
			`document.querySelector('dialog[open]').textContent.replace(/\\s+/g, ' ')`
		);
		check(
			'the reminder’s card opens from its address, with what it’s about',
			/Kreni za \d+ min/.test(card) &&
				/Zubar u \d+:\d\d/.test(card) &&
				/Ema · vodi Ana · put traje 20 min/.test(card) &&
				/Prvi korak: uzmi knjižicu/.test(card) &&
				// Ema has signed in on a computer by now, so she's asked too.
				/Tko zna za ovo.*Ana.*čeka.*Ema.*čeka.*Marko.*vidi status/.test(card) &&
				/Bez potvrde javim se opet (sutra )?u \d+:\d\d\./.test(card) &&
				/Marko i Ema će vidjeti tvoju potvrdu\./.test(card),
			card
		);
		await owner.shots('54-reminder');
		await owner.viewport(1280, 800, 1);
		await owner.wait(0.3);
		check(
			'on a computer the whole card is on the screen, without scrolling',
			await owner.evaluate(
				`[...document.querySelectorAll('dialog[open] *')].every((item) => item.scrollHeight <= item.clientHeight + 1 || getComputedStyle(item).overflowY === 'visible')`
			)
		);
		await owner.shots('55-wide-reminder');
		await owner.press('Escape', 'Escape', 27);
		await owner.until(`!document.querySelector('dialog[open]') && !location.search`);
		await owner.wait(0.3);
		await owner.shots('56-wide-now');
		await owner.viewport(390, 844);
		await owner.go(`${app}/?potvrdi=${crypto.randomUUID()}/${dentist.startDate}`);
		check(
			'a reminder whose event is gone says so',
			await owner
				.until(`${shows('Toga više nema u kalendaru.')} && !location.search`, 8)
				.catch(() => false)
		);

		if (mode === 'built') {
			const reminder = (thing, title) => ({
				title,
				body: 'U 17:00',
				tag: thing.tag,
				url: `/?potvrdi=${thing.about}`,
				eventId: thing.eventId,
				occurrence: thing.startDate,
				at: Date.now() - 1200,
				actions: [
					{ action: 'done', title: 'Gotovo' },
					{ action: 'snooze', title: 'Odgodi 10 min' }
				]
			});
			/** Pushes, waits until the service worker has shown it, and gives everything shown by then. */
			const pushed = async (payload) => {
				await owner.push(payload);
				for (const end = Date.now() + 8000; ; await owner.wait(0.1)) {
					const all = await owner.shown();
					if (all.some(({ title }) => title === payload.title)) return all;
					if (Date.now() > end)
						throw new Error(`“${payload.title}” was not shown, only ${JSON.stringify(all)}`);
				}
			};
			await pushed(reminder(dentist, 'Kreni za 55 min: Zubar · Ema'));
			const [first, ...rest] = await pushed(reminder(dentist, 'Kreni za 45 min: Zubar · Ema'));
			check(
				'a push is shown with its two buttons, and the next one about the same takes its place',
				!rest.length && first.actions === 2,
				JSON.stringify([first, ...rest])
			);
			// Chrome would hold the notification back until an icon with an address has loaded.
			check('… with its icon at hand, so it never waits for the network', first.icon === 'data:');
			// The page elsewhere, so whatever happens next is the service worker's doing.
			await owner.go('about:blank');
			await owner.tap(dentist.tag, 'done');
			const answered = await serverUntil(other, doneOf(dentist.eventId), 5);
			check(
				'Gotovo on the notification reaches the server with the app closed',
				doneOf(dentist.eventId)(answered)
			);
			await owner.go(`${app}/`);
			await owner.until(`document.querySelector('[data-now]')`, 15);
			check(
				'… and it’s gone from "Sad"',
				await owner.until(`!(${strip}).includes('Zubar')`, 5).catch(() => false)
			);

			// Background Sync: written without a network, and the app closed before there was one. Before the
			// check below, whose failed try makes Chrome wait minutes before the next.
			await network(true);
			await owner.click('Novo', { inDialog: false });
			await owner.until(`document.querySelector('dialog[open] [data-entry-text]')`);
			await owner.type('[data-entry-text]', 'sutra 11h ljekarna');
			await owner.until(shows('Razumio sam'));
			await owner.press('Enter', 'Enter', 13);
			await owner.until(`!document.querySelector('dialog[open]')`);
			await owner.wait(0.5);
			await owner.send('Page.navigate', { url: 'about:blank' });
			const later = await serverUntil(
				other,
				(records) => records.events.some(({ title }) => title === 'Ljekarna'),
				10
			);
			await network(false);
			check(
				'an entry made offline reaches the server from the service worker, with the app closed',
				later.events.filter(({ title }) => title === 'Ljekarna').length === 1
			);

			// A tap on the notification while the app is open elsewhere in it.
			const training = await add('Izlet', 67, { members: [ana], travelMin: 5 });
			await owner.go(`${app}/obitelj`);
			await owner.until(shows('Večernji pregled'), 15);
			await pushed(reminder(training, 'Kreni za 57 min: Izlet · Ana'));
			// Only a real tap may bring a window forward, so the worker is told it did.
			await owner.inWorker(
				`(WindowClient.prototype.focus = async function () { return this; }, true)`
			);
			await owner.tap(training.tag);
			check(
				'a tap on a notification turns the open app to the reminder’s card',
				await owner
					.until(
						`location.pathname === '/' && document.querySelector('dialog[open] [data-reminder]')?.textContent.includes('Izlet')`,
						8
					)
					.catch(() => false),
				await owner.evaluate('location.href')
			);
			await owner.press('Escape', 'Escape', 27);
			// Without a network: kept, and sent once there is one.
			await pushed(reminder(training, 'Kreni za 47 min: Izlet · Ana'));
			await owner.inWorker(
				`(globalThis.__fetch = fetch, globalThis.fetch = async () => { throw new TypeError('offline'); }, true)`
			);
			await owner.go('about:blank');
			await owner.tap(training.tag, 'done');
			const kept = await serverRecords(other);
			await owner.inWorker(`(globalThis.fetch = globalThis.__fetch, true)`);
			await owner.go(`${app}/`);
			const sent = await serverUntil(other, doneOf(training.eventId), 10);
			await owner.wait(1);
			const all = (await serverRecords(other)).confirmations.filter(
				({ eventId }) => eventId === training.eventId
			);
			check(
				'Gotovo on a notification without a network waits, and arrives once when there is one',
				!doneOf(training.eventId)(kept) && doneOf(training.eventId)(sent) && all.length === 1,
				`${all.length}`
			);
			await owner.go(`${app}/dijagnostika`);
			check(
				'/dijagnostika says how many reminders were confirmed in the last four weeks',
				await owner
					.until(
						`/^(\\d+ od \\d+ · \\d+ %|još nijedan.*)$/.test(document.querySelector('[data-confirmed]')?.textContent.trim())`,
						5
					)
					.catch(() => false),
				await owner.evaluate(`document.querySelector('[data-confirmed]')?.textContent.trim()`)
			);
			const late = await owner.until(
				`document.querySelector('[data-arrivals]')?.textContent.trim().replace(/^još.*/, '')`,
				5
			);
			check(
				'/dijagnostika shows how late reminders came to this device',
				/^4 od 4 ispod 60 s · najviše \d\.\d s$/.test(late),
				late
			);
		}

		// Each person's own reviews, in Family.
		await owner.shiftClock(0);
		await owner.go(`${app}/obitelj`);
		await owner.until(shows('Večernji pregled'), 15);
		await owner.evaluate(
			`[...document.querySelectorAll('[role="switch"]')].find((item) => item.textContent.includes('Večernji')).click()`
		);
		const members = await serverUntil(other, (records) =>
			records.members.some((member) => member.id === ana && !member.evening)
		);
		const own = members.members.find((member) => member.id === ana);
		check(
			'the evening review turns off for me alone, at once',
			own?.evening === false &&
				own.morning === true &&
				members.members.every((member) => member.id === ana || member.evening) &&
				(await owner.evaluate(
					`document.querySelectorAll('[role="switch"][aria-checked="true"]').length === 1`
				)),
			JSON.stringify(own)
		);
		await owner.evaluate(
			`document.querySelector('[role="switch"]').scrollIntoView({ block: 'center' })`
		);
		await owner.wait(0.3);
		await owner.shots('57-reviews');
		await owner.viewport(1280, 800, 1);
		await owner.shots('58-wide-reviews');
		await owner.viewport(390, 844);
		// The last check of a run opens the app without a server and looks for this.
		await add('Iz predmemorije', 5, { members: [ana] });
		await owner.go(`${app}/`);
		await owner.until(shows('Iz predmemorije'), 10);
	} catch (error) {
		throw new Error(`reminders in Chrome: ${error.message} ${await where(owner)}`);
	}
}

/**
 * The app in English: a phone whose browser prefers it joins, reads and writes in English, and goes over to
 * Croatian from Family, while the family's other devices stay as they were.
 */
async function englishInChrome(owner) {
	const phone = await chrome({
		userAgent: userAgents.android,
		standalone: true,
		languages: 'en-GB,en'
	});
	/** What the server writes this device's pushes in. */
	const language = () =>
		phone.evaluate(
			`fetch('/api/state', { cache: 'no-store' }).then((answer) => answer.json()).then(({ me }) => me?.language)`
		);
	try {
		await phone.go(`${app}/`);
		await phone.until(heading('Join the family'), 15);
		check(
			'an English browser gets the app in English, and the page says so',
			await phone.evaluate(
				`document.documentElement.lang === 'en' && document.title === 'Join the family · HomeBase'`
			)
		);
		await phone.wait(0.3);
		await phone.shots('80-en-join');
		await phone.click('Hrvatski');
		await phone.until(heading('Pridruži se obitelji'), 10);
		await phone.click('English');
		await phone.until(heading('Join the family'), 10);
		check('the first screen goes over to Croatian and back', true);

		const code = await owner.evaluate(
			`fetch('/api/join-codes', { method: 'POST' }).then((answer) => answer.json()).then(({ code }) => code)`
		);
		await phone.type('input', code);
		await phone.click('Next');
		await phone.until(heading('Who are you?'));
		await phone.click('Marko');
		await phone.until(heading('Notifications'));
		await phone.shots('81-en-notifications');
		await phone.click('Not now');
		await phone.until(`document.querySelector('[data-calendar="month"]')`, 15);
		check('… and its session is an English one on the server', (await language()) === 'en');
		await phone.wait(0.5);
		await phone.shots('82-en-month');

		await phone.click('New', { inDialog: false });
		await phone.until(`document.querySelector('dialog[open] [data-entry-text]')`);
		await phone.wait(0.3);
		await phone.shots('83-en-entry-empty');
		await phone.type(
			'[data-entry-text]',
			'every other Tuesday 5pm swimming Marko travel 20 min until 30 June'
		);
		await phone.until(shows('Understood'));
		const rows = await phone.evaluate(`document.querySelector('dialog[open]').innerText`);
		check(
			'the quick entry understands English',
			/When\s+\S/.test(rows) &&
				/Time\s+17:00/.test(rows) &&
				/What\s+Swimming/.test(rows) &&
				/Who\s+Marko/.test(rows) &&
				/Repeats\s+Every 2 weeks on Tuesday · until 30 Jun/.test(rows) &&
				/Travel\s+20 min/.test(rows),
			rows.replace(/\s+/g, ' ').slice(0, 400)
		);
		await phone.wait(0.3);
		await phone.shots('84-en-entry');
		await phone.press('Enter', 'Enter', 13);
		await phone.until(`!document.querySelector('dialog[open]')`);
		await phone.until(shows('Saved.'));

		await phone.go(`${app}/popisi`);
		await phone.until(heading('Lists'), 15);
		await phone.wait(0.5);
		await phone.shots('85-en-lists');
		await phone.go(`${app}/dan`);
		await phone.until(`document.querySelector('[data-calendar="day"]')`, 15);
		await phone.wait(0.5);
		await phone.shots('86-en-day');

		await phone.go(`${app}/obitelj`);
		await phone.until(`${shows('Language')} && ${hasButton('Hrvatski')}`, 15);
		await phone.wait(0.3);
		await phone.shots('87-en-family');
		await phone.evaluate(
			`document.querySelector('[role="group"] button[lang="hr"]').scrollIntoView({ block: 'center' })`
		);
		await phone.wait(0.2);
		await phone.shots('88-en-language');
		await phone.click('Hrvatski');
		await phone.until(`${heading('Obitelj')} && document.documentElement.lang === 'hr'`, 15);
		check('Family changes the language, for the pushes too', (await language()) === 'hr');
		check(
			'… and the owner’s app stays Croatian',
			await owner.evaluate(`document.documentElement.lang === 'hr'`)
		);
	} catch (error) {
		throw new Error(`English in Chrome: ${error.message} ${await where(phone)}`);
	}
}

try {
	await ready(`${wrangler}/api/state`);
	if (mode === 'dev') await ready(vite);

	const shell = await fetch(`${app}${mode === 'dev' ? '/' : '/tjedan'}`);
	const html = await shell.text();
	// Built, the shell starts /_app/ files; in dev, Vite serves the sources.
	const isShell =
		shell.status === 200 &&
		html.includes('<div class="contents">') &&
		!html.includes('%sveltekit') &&
		html.includes(mode === 'dev' ? '/runtime/client/entry.js' : '/_app/immutable/entry/');
	check(
		`GET ${mode === 'dev' ? '/' : '/tjedan'} is the shell`,
		isShell,
		`${shell.status}, ${shell.headers.get('content-type')}${isShell ? '' : `\n${html.slice(0, 3000)}`}`
	);
	if (mode === 'built') {
		check(
			'the shell has its CSP <meta>',
			/<meta http-equiv="content-security-policy" content="default-src 'self'/.test(html)
		);
		check(
			'the shell has the static headers, not the Worker’s',
			shell.headers.get('content-security-policy') === "frame-ancestors 'none'" &&
				shell.headers.get('x-content-type-options') === 'nosniff' &&
				shell.headers.get('cache-control') !== 'private, no-store'
		);
		const manifest = await fetch(`${app}/api/manifest.webmanifest`, {
			headers: { 'User-Agent': userAgents.android }
		});
		const body = await manifest.json();
		check(
			'GET /api/manifest.webmanifest',
			manifest.status === 200 && body.start_url === '/',
			manifest.headers.get('content-type') ?? ''
		);
	}

	const state = await fetch(`${app}/api/state`);
	const json = await state.text();
	check(
		'GET /api/state of a new installation: empty, signed out',
		state.status === 200 && /"empty":true,"signedIn":false,"version":\d+/.test(json),
		json
	);

	if (inBrowser) {
		rmSync(screens, { recursive: true, force: true });
		// In a Chrome and on a port of its own, alongside the rest.
		const updating =
			mode === 'built'
				? openingsAfterUpdate(8799).catch((error) => [`${error.message}`])
				: Promise.resolve(null);
		const { owner, code } = await setUpInChrome();
		await apiFlows({ fresh: false });
		await joinInChrome(owner, code);
		// After joining: its install step's handoff code would end "Add a phone"'s, the oldest of three.
		await androidSetupInChrome();
		await iphoneInChrome();
		await recoverInChrome();
		await diagnosticsInChrome(owner);
		await calendarInChrome(owner);
		await listsInChrome(owner);
		const other = await papersInChrome(owner);
		// Marko's phone again: a fresh sign-in each time would run into the limit on setup codes.
		await holdingInChrome(owner, other);
		await remindersInChrome(owner);
		await englishInChrome(owner);
		const openings = await updating;
		if (openings)
			check(
				'a new version is there by the second opening, with nobody asked',
				openings[0] === 'old' && openings.at(-1) === 'new',
				openings.join(' → ')
			);
		const violations = (await Promise.all(pages.map((page) => page.violations()))).flat();
		check('no CSP violations', violations.length === 0, violations.join('; '));
		// Every screenshot above was checked too (scripts/chrome.js `shots`), in both themes.
		const byProblem = new Map();
		for (const { screen, problem } of found)
			byProblem.set(problem, [...(byProblem.get(problem) ?? []), screen]);
		check(
			'every screen passes the accessibility rules, and fits a small phone and larger text',
			!byProblem.size,
			[...byProblem]
				.map(
					([problem, on]) =>
						`\n    ${problem} (${on.slice(0, 3).join(', ')}${on.length > 3 ? ` + ${on.length - 3}` : ''})`
				)
				.join('')
		);
		check(
			'no uncaught errors on any page',
			!firstError,
			firstError && `first seen at "${firstError.by}": ${firstError.text.slice(0, 1500)}`
		);
		for (const page of pages) if (page !== owner) await page.close();
		console.log(`  Screenshots: ${screens}/`);
		if (mode === 'built') {
			// Last, as it stops the server: the installed app opens without it.
			stop();
			const until = Date.now() + 10_000;
			for (;;) {
				try {
					await fetch(app);
				} catch {
					break;
				}
				if (Date.now() > until) throw new Error('the server did not stop');
				await sleep(0.2);
			}
			await owner.go(`${app}/`).catch(() => {});
			await owner.wait(2);
			const offline = await owner.text();
			check(
				'with the server stopped, the app opens from the service worker, the calendar from its cache',
				offline.includes('Kalendar') &&
					offline.includes('Iz predmemorije') &&
					(await owner.evaluate(`Boolean(document.querySelector('[aria-current="date"]'))`)),
				offline.includes('Iz predmemorije') ? '' : offline.slice(0, 500)
			);
			await owner.go(`${app}/popisi`).catch(() => {});
			check(
				'… and so do the lists',
				await owner.until(`${shows('Kava')} && ${shows('Bez interneta')}`, 10).catch(() => false)
			);
		}
	} else {
		await apiFlows({ fresh: true });
	}
} catch (error) {
	check('the run', false, error.message);
} finally {
	stop();
	await closeAll().catch((error) => check('Chrome closes', false, error.message));
	if (child.exitCode === null && child.signalCode === null)
		await within(new Promise((resolve) => child.once('exit', resolve)), 10);
	await sleep(0.5);
	rmSync(store, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
	process.exitCode = failed ? 1 : 0;
}
