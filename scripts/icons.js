// Draws HomeBase's placeholder icon into static/icons (npm run icons): a white house outline with a red dot,
// near today's colour, on the black of the main action, in the palette of the prototypes (src/lib/ui/tokens.css).
// No image tool or dependency: the shapes are a few strokes and a circle, rasterised here with anti-aliased
// distance fields and written as PNG with node:zlib, so the same script gives the same bytes anywhere.
//
// - icon-192.png, icon-512.png: the manifest's `any` icons, full bleed, as Android shows them.
// - icon-192-maskable.png, icon-512-maskable.png: the drawing inside the maskable safe zone (a circle of 40 %
//   of the size), so any launcher shape keeps it whole.
// - apple-touch-icon.png: 180 px, full bleed; iOS rounds the corners itself.
// - icon.svg: the favicon, the same drawing with rounded corners.
// - badge-96.png: the small picture in Android's status bar, which keeps only its transparency and paints it one
//   colour: the house in white on nothing, thicker, as it's drawn at 24 dp.

import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const ink = [0x15, 0x17, 0x1a];
const white = [0xff, 0xff, 0xff];
const red = [0xd9, 0x2d, 0x33];

// The drawing, on a 512 grid centred on (256, 256).
const stroke = 34;
const lines = [
	// The roof.
	[
		[150, 252],
		[256, 158],
		[362, 252]
	],
	// The walls and the floor.
	[
		[186, 230],
		[186, 354],
		[326, 354],
		[326, 230]
	]
];
const dot = { x: 256, y: 290, r: 30 };

/** The distance from a point to a segment. */
function toSegment(px, py, [ax, ay], [bx, by]) {
	const dx = bx - ax;
	const dy = by - ay;
	const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
	return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * How much of the house and of the dot covers each pixel at `size` px (0 to 1), with the drawing scaled by
 * `scale` around the centre, for `paint(at, house, dot)` to turn into the pixel's bytes.
 */
function trace(size, scale, width, paint) {
	const unit = size / 512;
	// One pixel's width on the grid, to blend the edges over it.
	const pixel = 1 / (unit * scale);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			// The pixel's centre on the 512 grid, before scaling the drawing.
			const gx = 256 + ((x + 0.5) / unit - 256) / scale;
			const gy = 256 + ((y + 0.5) / unit - 256) / scale;
			let distance = Infinity;
			for (const line of lines)
				for (let i = 1; i < line.length; i++)
					distance = Math.min(distance, toSegment(gx, gy, line[i - 1], line[i]));
			const house = Math.max(0, Math.min(1, (width / 2 - distance) / pixel + 0.5));
			const inDot = Math.max(
				0,
				Math.min(1, (dot.r - Math.hypot(gx - dot.x, gy - dot.y)) / pixel + 0.5)
			);
			paint(y * size + x, house, inDot);
		}
	}
}

/** RGB pixels of the icon. */
function draw(size, scale) {
	const pixels = Buffer.alloc(size * size * 3);
	trace(size, scale, stroke, (at, house, inDot) => {
		for (let c = 0; c < 3; c++) {
			let value = ink[c] + (white[c] - ink[c]) * house;
			value += (red[c] - value) * inDot;
			pixels[at * 3 + c] = Math.round(value);
		}
	});
	return pixels;
}

/** RGBA pixels of the badge: white, and only its transparency draws. */
function drawBadge(size, scale) {
	const pixels = Buffer.alloc(size * size * 4, 0xff);
	trace(size, scale, stroke * 1.15, (at, house, inDot) => {
		pixels[at * 4 + 3] = Math.round(255 * Math.max(house, inDot));
	});
	return pixels;
}

function chunk(type, data) {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length);
	const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(body));
	return Buffer.concat([length, body, crc]);
}

/** A PNG of RGB pixels, or with four `channels` of RGBA. */
function png(size, pixels, channels = 3) {
	const row = size * channels;
	const header = Buffer.alloc(13);
	header.writeUInt32BE(size, 0);
	header.writeUInt32BE(size, 4);
	header[8] = 8; // bits per channel
	header[9] = channels === 4 ? 6 : 2; // RGBA or RGB
	const rows = Buffer.alloc(size * (row + 1));
	for (let y = 0; y < size; y++) pixels.copy(rows, y * (row + 1) + 1, y * row, (y + 1) * row);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', deflateSync(rows, { level: 9 })),
		chunk('IEND', Buffer.alloc(0))
	]);
}

/** The favicon as SVG, the drawing at `scale`. */
function svg(scale) {
	const at = (v) => +(256 + (v - 256) * scale).toFixed(2);
	const hex = (rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
	const paths = lines.map((line) => `M${line.map(([x, y]) => `${at(x)} ${at(y)}`).join('L')}`);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" rx="112" fill="${hex(ink)}"/>
<path d="${paths.join('')}" fill="none" stroke="${hex(white)}" stroke-width="${+(stroke * scale).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="${at(dot.x)}" cy="${at(dot.y)}" r="${+(dot.r * scale).toFixed(2)}" fill="${hex(red)}"/>
</svg>
`;
}

// Full bleed: the drawing larger. Maskable: as drawn, inside the safe zone.
const full = 1.35;
const out = 'static/icons';
mkdirSync(out, { recursive: true });
for (const size of [192, 512]) {
	writeFileSync(`${out}/icon-${size}.png`, png(size, draw(size, full)));
	writeFileSync(`${out}/icon-${size}-maskable.png`, png(size, draw(size, 1)));
}
writeFileSync(`${out}/apple-touch-icon.png`, png(180, draw(180, full)));
writeFileSync(`${out}/badge-96.png`, png(96, drawBadge(96, 2), 4));
writeFileSync(`${out}/icon.svg`, svg(full));
