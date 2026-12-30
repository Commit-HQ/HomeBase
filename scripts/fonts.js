// Copies the four font files HomeBase uses from @fontsource-variable into static/fonts under fixed names, so
// app.html can preload them and src/lib/ui/fonts.css can name them (npm run build and npm run dev do this
// first). Latin and Latin Extended (č ć đ š ž) of Inter and Space Grotesk, variable, nothing else: no other
// script is ever shown. The fonts are under the OFL-1.1 (static/third-party-notices.txt).

import { copyFileSync, mkdirSync } from 'node:fs';

const files = {
	'inter-latin.woff2': '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
	'inter-latin-ext.woff2': '@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2',
	'space-grotesk-latin.woff2':
		'@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2',
	'space-grotesk-latin-ext.woff2':
		'@fontsource-variable/space-grotesk/files/space-grotesk-latin-ext-wght-normal.woff2'
};

mkdirSync('static/fonts', { recursive: true });
for (const [name, source] of Object.entries(files))
	copyFileSync(`node_modules/${source}`, `static/fonts/${name}`);
