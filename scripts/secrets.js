// The installation's two secrets, created only when missing, after BubbleBoard's
// scripts/push-key.js and scripts/setup-link.js:
//
// - SETUP_CODE: 12 Crockford symbols, `XXXX-XXXX-XXXX` (24 before 0.2.1, which still work), which sets up the
//   family and gets back in. 60 bits are plenty: the code lives only in a Worker secret, so it can only be
//   guessed online, at 10 tries an hour for the whole installation.
// - VAPID_KEY: the key that signs pushes. Phones subscribe with its public half, so an existing one is never
//   replaced: a new key would silently end every phone's notifications.
//
//   node scripts/secrets.js                   the deployed Worker's secrets (`npm run deploy`, before deploying)
//   node scripts/secrets.js --new-setup-code  a new SETUP_CODE in Cloudflare, in place of the old one, and
//                                             nothing else (`npm run setup-code`); the old code stops working
//   node scripts/secrets.js --local           .dev.vars, for `npm run dev`, `npm run preview` and the smoke test
//   … --local --new-setup-code                a new SETUP_CODE in .dev.vars
//
// A secret is never printed, so no terminal, log or agent sees it: deploying puts it into Cloudflare with
// `wrangler secret put` from stdin, and keeps a copy in .secrets/ (ignored by Git, readable only by you) for the
// owner's password manager; locally it's in .dev.vars. Only the paths are printed. A copy in .secrets/ whose
// secret Cloudflare doesn't have, as after moving to another account, is put back rather than replaced.

import { execFileSync } from 'node:child_process';
import {
	chmodSync,
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { CROCKFORD, groupCode, SETUP_CODE_LENGTH } from '../src/lib/codes.ts';

const names = ['SETUP_CODE', 'VAPID_KEY'];
const saved = { SETUP_CODE: '.secrets/setup-code.txt', VAPID_KEY: '.secrets/vapid-key.txt' };

const make = {
	/** 60 random bits as Crockford symbols, in groups of four. */
	SETUP_CODE() {
		const bytes = crypto.getRandomValues(new Uint8Array(SETUP_CODE_LENGTH));
		return groupCode([...bytes].map((byte) => CROCKFORD[byte & 31]).join(''));
	},
	/** The private key's x, y and d in base64url, joined by dots (worker/push.ts). */
	async VAPID_KEY() {
		const { privateKey } = await crypto.subtle.generateKey(
			{ name: 'ECDSA', namedCurve: 'P-256' },
			true,
			['sign', 'verify']
		);
		const { x, y, d } = await crypto.subtle.exportKey('jwk', privateKey);
		return `${x}.${y}.${d}`;
	}
};

/** Writes a file only its owner can read. */
function writePrivate(path, text) {
	const directory = path.split('/').slice(0, -1).join('/');
	if (directory) {
		mkdirSync(directory, { recursive: true, mode: 0o700 });
		chmodSync(directory, 0o700);
	}
	writeFileSync(path, text, { mode: 0o600 });
	chmodSync(path, 0o600);
}

// ── Locally: .dev.vars ─────────────────────────────────────────────────────────────────────────────────

const devVars = () =>
	existsSync('.dev.vars') ? readFileSync('.dev.vars', 'utf8').split('\n').filter(Boolean) : [];

/** A variable's value in .dev.vars, for the smoke test, which types the setup code in. */
export function devVar(name) {
	const line = devVars().find((entry) => entry.startsWith(`${name}=`));
	return line?.slice(name.length + 1);
}

/** Adds whichever secret .dev.vars lacks, and says where it is. */
export async function localSecrets() {
	const lines = devVars();
	const missing = names.filter((name) => !lines.some((line) => line.startsWith(`${name}=`)));
	if (!missing.length) return;
	for (const name of missing) lines.push(`${name}=${await make[name]()}`);
	writePrivate('.dev.vars', `${lines.join('\n')}\n`);
	console.log(`Created ${missing.join(' and ')} for local use in .dev.vars.`);
}

/** Replaces only the local SETUP_CODE. */
export function localNewSetupCode() {
	const lines = devVars().filter((line) => !line.startsWith('SETUP_CODE='));
	lines.push(`SETUP_CODE=${make.SETUP_CODE()}`);
	writePrivate('.dev.vars', `${lines.join('\n')}\n`);
	console.log('Replaced SETUP_CODE for local use in .dev.vars.');
}

// ── Deployed: Cloudflare's secrets ─────────────────────────────────────────────────────────────────────

/** Wrangler, or a stand-in named by WRANGLER (to check this script without an account). */
const wranglerBin = process.env.WRANGLER ?? 'node_modules/.bin/wrangler';

/** Runs Wrangler with `input` on stdin. Its output is returned, never shown as it is. */
function wrangler(args, input) {
	return execFileSync(wranglerBin, args, {
		input,
		encoding: 'utf8',
		// No banner around the JSON that `secret list` prints.
		env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
		stdio: ['pipe', 'pipe', 'pipe'],
		shell: process.platform === 'win32'
	});
}

/** The deployed Worker's secrets, by name. A Worker that doesn't exist yet has none. */
function deployedSecrets() {
	try {
		const listed = wrangler(['secret', 'list', '--format', 'json']);
		const secrets = JSON.parse(listed.slice(listed.indexOf('['), listed.lastIndexOf(']') + 1));
		return new Set(secrets.map((secret) => secret.name));
	} catch (error) {
		const output = `${error.stdout ?? ''}${error.stderr ?? ''}`;
		if (/\[code: 10007\]|does not exist|not found/i.test(output)) return new Set();
		// Anything else, such as not being logged in, stops the deploy: guessing "missing" here would replace a
		// VAPID key every phone subscribed with.
		console.error(`Couldn't read the Worker's secrets:\n${output || error.message}`);
		throw new Error('wrangler secret list failed');
	}
}

export async function deployedSecretsEnsured() {
	const existing = deployedSecrets();
	for (const name of names) {
		if (existing.has(name)) continue;
		const path = saved[name];
		const kept = existsSync(path) ? readFileSync(path, 'utf8').trim() : '';
		const value = kept || (await make[name]());
		if (!kept) writePrivate(path, `${value}\n`);
		try {
			wrangler(['secret', 'put', name], value);
		} catch (error) {
			// What Wrangler said, without the value, should it ever repeat it.
			const said = `${error.stdout ?? ''}${error.stderr ?? ''}`.replaceAll(value, '[secret]');
			console.error(`Couldn't store ${name} in Cloudflare:\n${said || error.message}`);
			throw new Error(`wrangler secret put ${name} failed`);
		}
		console.log(
			kept
				? `${name} was missing in Cloudflare; put back the one saved in ${path}.`
				: `Created ${name} in Cloudflare. A copy is in ${path} (only you can read it): keep it in a password manager.`
		);
	}
}

/**
 * `npm run setup-code`: a new SETUP_CODE in Cloudflare, in place of the deployed one, such as a 24-symbol code
 * from before 0.2.1 or one that leaked. VAPID_KEY is never touched. The new code is written next
 * to the saved copy first and takes its place only once Cloudflare has it, so a failed put leaves the saved
 * copy matching what's deployed.
 */
export function deployedNewSetupCode() {
	const path = saved.SETUP_CODE;
	const pending = `${path}.new`;
	const value = make.SETUP_CODE();
	writePrivate(pending, `${value}\n`);
	try {
		wrangler(['secret', 'put', 'SETUP_CODE'], value);
	} catch (error) {
		rmSync(pending, { force: true });
		const said = `${error.stdout ?? ''}${error.stderr ?? ''}`.replaceAll(value, '[secret]');
		console.error(
			`Couldn't store SETUP_CODE in Cloudflare; nothing changed:\n${said || error.message}`
		);
		throw new Error('wrangler secret put SETUP_CODE failed');
	}
	renameSync(pending, path);
	chmodSync(path, 0o600);
	console.log(
		`Replaced SETUP_CODE in Cloudflare; the old code no longer works. The new one is in ${path} (only you can read it): keep it in a password manager.`
	);
}

if (import.meta.main) {
	const local = process.argv.includes('--local');
	const newSetupCode = process.argv.includes('--new-setup-code');
	try {
		if (local && newSetupCode) localNewSetupCode();
		else if (local) await localSecrets();
		else if (newSetupCode) deployedNewSetupCode();
		else await deployedSecretsEnsured();
	} catch {
		// Already said what went wrong.
		process.exitCode = 1;
	}
}
