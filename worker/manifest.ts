// The web app manifest. It depends on who asks, which static assets can't do, so the Worker
// answers it (BubbleBoard's manifest route, src/routes/(app)/[[locale=locale]]/app/manifest.webmanifest):
// Android's Chrome needs `start_url` to offer installing, while Safari and every browser on iPhone and iPad
// get none, so WebKit starts the Home Screen app at the address it was added from, fragment and all, which
// carries the join code (`/pridruzi#kod=…`). The icons are static files, made by scripts/icons.js.

import { localeFor, messages } from '#lib/i18n';
import { startsWhereAdded } from '#lib/install.ts';

/** The canvas of the light theme (`--canvas` in src/lib/ui/tokens.css), for the splash screen and bars. */
const canvas = '#FFFFFF';

export function manifest(request: Request) {
	const icon = (size: number, purpose: 'any' | 'maskable') => ({
		src: `/icons/icon-${size}${purpose === 'maskable' ? '-maskable' : ''}.png`,
		sizes: `${size}x${size}`,
		type: 'image/png',
		purpose
	});
	// A device's choice isn't known here: the request has no session it could be read from.
	const language = localeFor((request.headers.get('Accept-Language') ?? '').split(','));
	const { app } = messages[language];
	const start = startsWhereAdded(request.headers.get('User-Agent') ?? '') ? {} : { start_url: '/' };
	return Response.json(
		{
			id: '/',
			name: app.name,
			short_name: app.name,
			description: app.description,
			lang: language,
			dir: 'ltr',
			...start,
			scope: '/',
			display: 'standalone',
			orientation: 'portrait',
			background_color: canvas,
			theme_color: canvas,
			icons: [icon(192, 'any'), icon(512, 'any'), icon(192, 'maskable'), icon(512, 'maskable')]
		},
		{
			headers: { 'Content-Type': 'application/manifest+json', Vary: 'User-Agent, Accept-Language' }
		}
	);
}
