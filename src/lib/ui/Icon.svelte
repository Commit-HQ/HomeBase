<script lang="ts" module>
	// The interface's icons as inline SVG: 24 px, stroke 2, round, drawn as in the prototypes (E2's bottom
	// bar). A path list per icon, so no icon library ships to the phone.
	const icons = {
		calendar: [
			'M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z',
			'M3 10h18M8 3v4M16 3v4'
		],
		plus: ['M12 5v14M5 12h14'],
		lists: [
			'M12 6.5h8M12 12h8M12 17.5h8',
			'M4 6l1.6 1.6L8.5 4.8',
			'M4 11.5l1.6 1.6 2.9-2.8',
			'M4 17l1.6 1.6 2.9-2.8'
		],
		family: [
			'M12.2 8a3.2 3.2 0 1 1-6.4 0a3.2 3.2 0 1 1 6.4 0z',
			'M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6',
			'M19.6 9a2.6 2.6 0 1 1-5.2 0a2.6 2.6 0 1 1 5.2 0z',
			'M16 14.2c2.9.2 5 2.6 5 5.8'
		],
		close: ['M6 6l12 12M18 6L6 18'],
		check: ['M5 12.5l4.5 4.5L19 7.5'],
		back: ['M15 5l-7 7 7 7'],
		forward: ['M9 5l7 7-7 7'],
		// Safari's Share button, as the install steps name it.
		share: [
			'M12 14V3',
			'M8 7l4-4 4 4',
			'M8 10H6.5A2.5 2.5 0 0 0 4 12.5v6A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-6a2.5 2.5 0 0 0-2.5-2.5H16'
		],
		addSquare: [
			'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z',
			'M12 8v8M8 12h8'
		],
		// Chrome's ⋮ menu.
		more: ['M12 5.5v.01M12 12v.01M12 18.5v.01'],
		edit: [
			'M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19 4 20z',
			'M14.5 6l3.5 3.5'
		],
		trash: [
			'M4.5 6.5h15M9.5 6.5V4h5v2.5',
			'M6.5 6.5l.8 12a1.8 1.8 0 0 0 1.8 1.5h5.8a1.8 1.8 0 0 0 1.8-1.5l.8-12'
		],
		/** Up and down: to put in order. */
		order: ['M8 19V5M4.5 8.5L8 5l3.5 3.5', 'M16 5v14M12.5 15.5L16 19l3.5-3.5'],
		up: ['M6 14.5l6-6 6 6'],
		down: ['M6 9.5l6 6 6-6'],
		grip: ['M5 9h14M5 15h14'],
		bell: ['M6 9a6 6 0 0 1 12 0c0 6.5 2.5 8.5 2.5 8.5h-17S6 15.5 6 9z', 'M10 21a2.2 2.2 0 0 0 4 0'],
		download: ['M12 3v12', 'M7 10.5l5 5 5-5', 'M5 20.5h14'],
		/** A phone that rings. */
		ring: [
			'M9.5 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
			'M4 9v6M1 10.5v3M20 9v6M23 10.5v3'
		],
		/** Leaves the app for another page. */
		external: ['M7 17L17 7M9 7h8v8'],
		phone: [
			'M8 2.5h8a2.5 2.5 0 0 1 2.5 2.5v14a2.5 2.5 0 0 1-2.5 2.5H8A2.5 2.5 0 0 1 5.5 19V5A2.5 2.5 0 0 1 8 2.5z',
			'M11 18.5h2'
		]
	} satisfies Record<string, string[]>;

	export type IconName = keyof typeof icons;
</script>

<script lang="ts">
	let {
		name,
		size = 24,
		strokeWidth = 2
	}: { name: IconName; size?: number; strokeWidth?: number } = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width={strokeWidth}
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	focusable="false"
>
	{#each icons[name] as d (d)}<path {d} />{/each}
</svg>
