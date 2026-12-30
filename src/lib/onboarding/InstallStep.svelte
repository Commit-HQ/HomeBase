<script lang="ts">
	// Installing, right after signing in in a phone's browser. The installed app usually shares
	// the browser's cookies and opens signed in. It doesn't when it belongs to another browser (installed from
	// Chrome, links opening in Samsung Internet), so the step also shows a handoff code for this person, which
	// the app's join screen takes (0.2.1). The code goes into the address too, `#kod=…`, so a Home Screen
	// shortcut that keeps the address carries it, and "Open in Chrome" hands it to Chrome. Leaving the step
	// takes it out again.
	import { goto } from '$app/navigation';
	import type { JoinCode } from '#lib/api.ts';
	import HandoffLine from '#lib/family/HandoffLine.svelte';
	import { t } from '#lib/i18n';
	import Button from '#lib/ui/Button.svelte';
	import InstallSteps from './InstallSteps.svelte';
	import Screen from './Screen.svelte';

	let { oncontinue }: { oncontinue: () => void } = $props();

	let link = $state<string>();

	/** Shallow, so nothing navigates: only the address changes. */
	const address = (hash: string) =>
		goto(`${location.pathname}${location.search}${hash}`, {
			shallow: true,
			replace: true,
			state: {}
		}).catch(() => {});

	function issued(code: JoinCode) {
		link = code.link;
		void address(`#kod=${code.code}`);
	}

	$effect(() => () => {
		if (location.hash.startsWith('#kod=')) void address('');
	});
</script>

<Screen title={t.install.title}>
	<!-- The link that "Open in Chrome" hands on carries the code once there is one. -->
	<InstallSteps {link} />
	<HandoffLine onissued={issued} />
	{#snippet actions()}
		<Button variant="quiet" size="row" onclick={oncontinue}>
			{t.install.continueHere}
		</Button>
	{/snippet}
</Screen>
