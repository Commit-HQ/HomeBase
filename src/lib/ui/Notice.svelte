<script lang="ts">
	// A calm line of news or trouble, such as "Poveznica je kopirana." or a code that didn't work. Never red
	// (no guilt): "waiting" amber for trouble, the muted surface for news.
	import type { Snippet } from 'svelte';

	let { tone = 'info', children }: { tone?: 'info' | 'problem'; children: Snippet } = $props();
</script>

<p
	role={tone === 'problem' ? 'alert' : 'status'}
	class={[
		'rounded-card px-4 py-3 fs-15 leading-snug',
		tone === 'problem' ? 'bg-waiting text-on-waiting' : 'bg-surface-muted text-ink-soft'
	]}
>
	{@render children()}
</p>
