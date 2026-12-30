// Checks the real-time channel of a running HomeBase from the terminal, with Node's own WebSocket:
// `node scripts/check-channel.js http://localhost:5173` (npm run dev, through Vite's proxy), or the address of
// `wrangler dev` or of the deployed Worker. It must say hello, and answer `ping` with `pong`. It sends the
// address as its Origin, as a browser on that page would (worker/index.ts refuses any other). The channel needs
// a session: the cookie goes in HOMEBASE_COOKIE (`hb_session=…`), or the server refuses the handshake.

/**
 * Opens the channel of the HomeBase at `address` and resolves with what it said, or rejects. Also used by
 * scripts/smoke.js.
 * @param {string | URL} address
 * @param {string} [cookie] the session's `hb_session=…`
 * @returns {Promise<{ hello: string, helloMs: number, pongMs: number }>}
 */
export function checkChannel(address, cookie) {
	const origin = new URL(address);
	const url = new URL('/api/ws', origin);
	url.protocol = origin.protocol === 'https:' ? 'wss:' : 'ws:';
	return new Promise((resolve, reject) => {
		const headers = { Origin: origin.origin, ...(cookie ? { Cookie: cookie } : {}) };
		const socket = new WebSocket(url, { headers });
		const started = performance.now();
		let hello = '';
		let helloMs = 0;
		let pinged = 0;
		const fail = (/** @type {string} */ reason) => {
			clearTimeout(timer);
			socket.close();
			reject(new Error(`${url}: ${reason}`));
		};
		const timer = setTimeout(() => fail(hello ? 'no pong in 5 s' : 'no hello in 5 s'), 5000);
		socket.addEventListener('message', ({ data }) => {
			if (data === 'pong' && hello) {
				clearTimeout(timer);
				socket.close(1000);
				resolve({ hello, helloMs, pongMs: Math.round(performance.now() - pinged) });
				return;
			}
			const message = JSON.parse(String(data));
			if (message.type !== 'hello') return fail(`unexpected ${data}`);
			hello = String(data);
			helloMs = Math.round(performance.now() - started);
			pinged = performance.now();
			socket.send('ping');
		});
		socket.addEventListener('error', (event) =>
			fail(/** @type {{ message?: string }} */ (event).message ?? 'error')
		);
	});
}

if (import.meta.main) {
	try {
		const { hello, helloMs, pongMs } = await checkChannel(
			process.argv[2] ?? 'http://localhost:5173',
			process.env.HOMEBASE_COOKIE
		);
		console.log(`✓ hello ${hello} in ${helloMs} ms`);
		console.log(`✓ ping → pong in ${pongMs} ms`);
	} catch (error) {
		console.error(`✗ ${/** @type {Error} */ (error).message}`);
		process.exitCode = 1;
	}
}
