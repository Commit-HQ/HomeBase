<script lang="ts">
	// A QR code of a join link, drawn as one SVG path from the `qr` library's modules, so nothing
	// inline reaches the CSP. Dark on light in both themes, with the quiet zone of four modules scanners want.
	import encodeQR from 'qr';

	let { text, label }: { text: string; label: string } = $props();

	const drawing = $derived.by(() => {
		// The quiet zone of four modules is part of the matrix.
		const modules = encodeQR(text, 'raw', { ecc: 'medium', border: 4 });
		let path = '';
		modules.forEach((row, y) =>
			row.forEach((dark, x) => {
				if (dark) path += `M${x} ${y}h1v1h-1z`;
			})
		);
		return { size: modules.length, path };
	});
</script>

<svg
	role="img"
	aria-label={label}
	viewBox="0 0 {drawing.size} {drawing.size}"
	shape-rendering="crispEdges"
	class="block aspect-square w-full rounded-card bg-qr-paper text-qr-ink"
>
	<path d={drawing.path} fill="currentColor" />
</svg>
