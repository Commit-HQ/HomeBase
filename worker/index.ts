// The Worker, `main` in wrangler.jsonc. Cloudflare's static assets serve the app and every built file without
// running it; `run_worker_first` sends only /api/* here. It answers the web app manifest itself
// and hands the rest to the family's one Durable Object, then puts the API's security headers on the answer.

import { manifest } from './manifest.ts';

export { Family } from './family.ts';

/** Headers on every API answer. The shell's are in static/_headers, which static assets serve. */
const securityHeaders: Record<string, string> = {
	'Cache-Control': 'private, no-store',
	'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
	'Cross-Origin-Resource-Policy': 'same-origin',
	'Referrer-Policy': 'no-referrer',
	'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
	'X-Content-Type-Options': 'nosniff'
};

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Whether a request opens a WebSocket. */
export function isUpgrade(request: Request) {
	return request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
}

/**
 * Whether a request that changes something, or opens the real-time channel, comes from another site: its
 * `Origin` must be this address. The session cookie is SameSite=Strict as well, but a
 * WebSocket handshake isn't covered by SameSite everywhere, and the check costs nothing.
 */
export function crossSite(request: Request) {
	if (safeMethods.has(request.method) && !isUpgrade(request)) return false;
	return request.headers.get('Origin') !== new URL(request.url).origin;
}

function withSecurityHeaders(response: Response) {
	// A WebSocket's 101 goes back as it is: its headers are the handshake's.
	if (response.webSocket) return response;
	const secured = new Response(response.body, response);
	for (const [name, value] of Object.entries(securityHeaders)) secured.headers.set(name, value);
	return secured;
}

export default {
	async fetch(request, env) {
		const { pathname } = new URL(request.url);
		if (!pathname.startsWith('/api/'))
			return withSecurityHeaders(Response.json({ error: 'not_found' }, { status: 404 }));
		if (crossSite(request))
			return withSecurityHeaders(Response.json({ error: 'cross_site' }, { status: 403 }));
		if (pathname === '/api/manifest.webmanifest') return withSecurityHeaders(manifest(request));
		const family = env.FAMILY.get(env.FAMILY.idFromName('family'));
		return withSecurityHeaders(await family.fetch(request));
	}
} satisfies ExportedHandler<Env>;
