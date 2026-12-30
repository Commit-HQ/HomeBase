// `npm run dev`: the app and its API in one command. Vite serves the app and sends /api, the
// WebSocket included, to `wrangler dev` on port 8787 (`server.proxy` in vite.config.ts), which runs the Worker
// and the family's Durable Object locally, with its data in .wrangler/ (or HOMEBASE_PERSIST, which the smoke
// test points at a fresh directory). Arguments go to Vite, such as `npm run dev -- --host` to open it from a
// phone on the same network. Either process ending stops both. SETUP_CODE and VAPID_KEY are in .dev.vars,
// made on the first run (scripts/secrets.js).

import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import './fonts.js';
import { localSecrets } from './secrets.js';

// wrangler.jsonc's static assets come from build/, which only `npm run build` fills; here Vite serves them.
mkdirSync('build', { recursive: true });
await localSecrets();

const windows = process.platform === 'win32';
const bin = (name) => `node_modules/.bin/${name}${windows ? '.cmd' : ''}`;
const persist = process.env.HOMEBASE_PERSIST ? ['--persist-to', process.env.HOMEBASE_PERSIST] : [];

// `wrangler dev` answers as its own address, localhost:8787. Behind Vite the app's address is
// Vite's, so links the Worker makes, such as a join code's, must point there. The port is Vite's `--port`, or
// its default. Opened from a phone (`-- --host`), links still say localhost.
const args = process.argv.slice(2);
const portArg = args.findIndex((arg) => arg === '--port' || arg.startsWith('--port='));
const vitePort =
	portArg === -1
		? '5173'
		: args[portArg].includes('=')
			? args[portArg].split('=')[1]
			: args[portArg + 1];

const children = [
	// No keyboard shortcuts: the terminal's keys are Vite's.
	spawn(
		bin('wrangler'),
		[
			'dev',
			'--port',
			'8787',
			'--local-upstream',
			`localhost:${vitePort}`,
			'--show-interactive-dev-session=false',
			...persist
		],
		{ stdio: ['ignore', 'inherit', 'inherit'], shell: windows }
	),
	spawn(bin('vite'), ['dev', ...args], { stdio: 'inherit', shell: windows })
];

let stopping = false;
function stop(code = 0) {
	if (stopping) return;
	stopping = true;
	process.exitCode = code;
	for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
}

for (const child of children) child.on('exit', (code) => stop(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop());
