<script lang="ts">
	// The post-it under a list, in the colour of `data-paper` (tokens.css): square, a shade darker
	// where the glue is, with the bottom right corner turned up and a soft shadow. It lies behind what's written on
	// it, so nothing there is cut by its shape; the element it fills is `relative isolate`. Decorative.
	let { size = 'note' }: { size?: 'note' | 'swatch' } = $props();
</script>

<span class={['paper', size]} aria-hidden="true"><span class="sheet"></span></span>

<style>
	.paper {
		position: absolute;
		inset: 0;
		z-index: -1;
		pointer-events: none;
		filter: var(--note-shadow);
	}
	.note {
		--fold: 26px;
		--edge: 10px;
	}
	.swatch {
		--fold: 13px;
		--edge: 6px;
	}
	.sheet {
		position: absolute;
		inset: 0;
		border-radius: 2px;
		background-color: var(--paper);
		clip-path: polygon(
			0 0,
			100% 0,
			100% calc(100% - var(--fold)),
			calc(100% - var(--fold)) 100%,
			0 100%
		);
	}
	.paper::before,
	.paper::after {
		content: '';
		position: absolute;
		z-index: 1;
	}
	.paper::before {
		inset: 0 0 auto;
		height: var(--edge);
		border-radius: 2px 2px 0 0;
		background-color: var(--paper-edge);
	}
	.paper::after {
		right: 0;
		bottom: 0;
		width: var(--fold);
		height: var(--fold);
		border-top-left-radius: 3px;
		background-color: var(--paper-fold);
		clip-path: polygon(0 0, 100% 0, 0 100%);
	}
	/* Without colours of its own (Windows' high contrast) the paper needs an outline. */
	@media (forced-colors: active) {
		.sheet {
			clip-path: none;
			border: 1px solid;
		}
		.paper::before,
		.paper::after {
			display: none;
		}
	}
</style>
