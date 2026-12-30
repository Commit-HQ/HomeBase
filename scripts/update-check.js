// Whether a new version reaches an installed app by its second opening, in headless Chrome: a
// copy of the build is served and installed, a later "version" of the same files replaces it on the server, and
// the app is opened again without a touch. Only for the built app, from scripts/smoke.js.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { openChrome } from './chrome.js';

const types = {
	'.css': 'text/css',
	'.html': 'text/html',
	'.js': 'text/javascript',
	'.json': 'application/json',
	'.png': 'image/png',
	'.svg': 'image/svg+xml',
	'.woff2': 'font/woff2'
};

/** Which version is on the screen after each opening, the first being the one that installed it. */
export async function openingsAfterUpdate(port) {
	const root = mkdtempSync('.wrangler/update-');
	cpSync('build', root, { recursive: true });
	const server = createServer((request, response) => {
		const { pathname } = new URL(request.url ?? '/', 'http://localhost');
		const answer = (status, type, body) =>
			response.writeHead(status, { 'content-type': type, 'cache-control': 'no-cache' }).end(body);
		// An installation nobody has signed in to from here.
		if (pathname === '/api/state')
			return answer(200, types['.json'], '{"empty":false,"signedIn":false,"version":6}');
		if (pathname.startsWith('/api/')) return answer(401, types['.json'], '{"error":"signed_out"}');
		const file = extname(pathname) ? pathname : '/index.html';
		try {
			answer(
				200,
				types[extname(file)] ?? 'application/octet-stream',
				readFileSync(join(root, file))
			);
		} catch {
			answer(404, 'text/plain', '');
		}
	});
	await new Promise((resolve) => server.listen(port, resolve));
	const app = `http://localhost:${port}/`;
	const page = await openChrome();
	try {
		const shown = () => page.evaluate(`document.documentElement.dataset.build ?? 'old'`);
		const opened = async () => {
			await page.go('about:blank');
			await page.go(app);
			// Time enough for the new one to install, or to take over, with nobody touching anything.
			await page.wait(4);
			return shown();
		};
		await page.go(app);
		await page.until(
			`navigator.serviceWorker.ready.then(({ active }) => active?.state === 'activated')`,
			15
		);
		const openings = [await opened()];

		// The later version: another version string, so another service worker and cache, and a mark on the shell.
		const { version } = JSON.parse(readFileSync(join(root, '_app/version.json'), 'utf8'));
		const change = (file, turn) =>
			writeFileSync(join(root, file), turn(readFileSync(join(root, file), 'utf8')));
		for (const file of ['service-worker.js', '_app/version.json'])
			change(file, (text) => {
				if (!text.includes(version)) throw new Error(`${file} doesn't name its version`);
				return text.replaceAll(version, `${version}-next`);
			});
		change('index.html', (text) => {
			if (!text.includes('<html ')) throw new Error('index.html has no <html> to mark');
			return text.replace('<html ', '<html data-build="new" ');
		});

		openings.push(await opened(), await opened());
		return openings;
	} finally {
		await page.close();
		server.closeAllConnections();
		server.close();
		rmSync(root, { recursive: true, force: true });
	}
}
