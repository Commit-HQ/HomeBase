<script lang="ts">
	// "If the app asks for a code, type: K7QM-2XRD" under the install steps of a phone that signed in in its
	// browser. Usually the installed app shares the browser's cookies, opens signed in, and
	// this code just runs out. When it doesn't, as when the app was installed from another browser, the app's
	// join screen takes this code and signs in as the same person, without "Who are you?". Kept fresh while shown.
	import type { JoinCode } from '#lib/api.ts';
	import { groupCode } from '#lib/codes.ts';
	import { t } from '#lib/i18n';
	import { keepHandoffCode } from './handoff.svelte.ts';

	let { onissued }: { onissued?: (code: JoinCode) => void } = $props();

	const handoff = keepHandoffCode((code) => onissued?.(code));
</script>

{#if handoff.current}
	<p class="fs-15 leading-relaxed text-ink-soft" aria-live="polite">
		{t.install.ifAsked}
		<strong class="font-mono fs-17 font-semibold tracking-[0.06em] whitespace-nowrap text-ink">
			{groupCode(handoff.current.code)}
		</strong>
	</p>
{/if}
