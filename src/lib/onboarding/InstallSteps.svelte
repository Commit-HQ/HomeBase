<script lang="ts">
	// How to install HomeBase on this phone, by platform (src/lib/install.ts):
	//
	// - iPhone and iPad, Safari: three steps drawn after what Safari shows, the third with "Otvori kao
	//   web-aplikaciju" on, since iOS 26 lets it be turned off and that app gets no notifications.
	// - Android, Chrome: our own "Install HomeBase" when Chrome offered its prompt, otherwise the menu steps
	//   (⋮ → "Install app"); Chrome doesn't always offer it by itself.
	// - Another Android browser: its menu, with Chrome as the way out.
	// - A browser inside another app, or Brave: one button that opens the link in Safari or Chrome.
	import { t } from '#lib/i18n';
	import { chromeLink, safariLink } from '#lib/install.ts';
	import { install, promptInstall } from '#lib/installing.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon, { type IconName } from '#lib/ui/Icon.svelte';
	import Notice from '#lib/ui/Notice.svelte';

	/** The address to hand to Safari or Chrome, with the code in its fragment when there is one. */
	let { link = location.href }: { link?: string } = $props();

	const i = t.install;
</script>

{#snippet step(number: number, text: string, picture: import('svelte').Snippet)}
	<li class="flex items-center gap-4 rounded-card border border-line bg-surface-raised p-4">
		<span
			class="flex size-8 shrink-0 items-center justify-center rounded-full bg-fill fs-15 font-semibold text-ink"
			aria-hidden="true"
		>
			{number}
		</span>
		<div class="flex min-w-0 flex-1 flex-col gap-2">
			<span class="fs-16 leading-snug font-medium">{text}</span>
			{@render picture()}
		</div>
	</li>
{/snippet}

{#snippet glyph(name: IconName, strokeWidth = 2)}
	<span
		class="flex size-10 items-center justify-center rounded-row bg-fill text-link"
		aria-hidden="true"
	>
		<Icon {name} {strokeWidth} />
	</span>
{/snippet}

{#snippet menuRow(name: IconName, label: string)}
	<span
		class="flex min-h-11 items-center justify-between gap-2 rounded-row bg-fill px-3 py-1 fs-15 text-ink"
		aria-hidden="true"
	>
		{label}
		<Icon {name} size={20} />
	</span>
{/snippet}

{#snippet steps(texts: readonly string[], pictures: import('svelte').Snippet[])}
	<ol class="flex flex-col gap-3">
		{#each texts as text, index (text)}
			{@render step(index + 1, text, pictures[index]!)}
		{/each}
	</ol>
{/snippet}

{#if install.platform === 'ios'}
	{#snippet share()}{@render glyph('share')}{/snippet}
	{#snippet addToHome()}{@render menuRow('addSquare', i.addToHome)}{/snippet}
	{#snippet webApp()}
		<span
			class="flex min-h-11 items-center justify-between gap-2 rounded-row bg-fill px-3 py-1 fs-15 text-ink"
			aria-hidden="true"
		>
			{i.webApp}
			<span class="flex h-[26px] w-11 items-center justify-end rounded-full bg-on p-0.5">
				<span class="size-[22px] rounded-full bg-canvas"></span>
			</span>
		</span>
	{/snippet}
	<p class="fs-16 leading-relaxed text-ink-soft">{i.iosLead}</p>
	{@render steps(i.iosSteps, [share, addToHome, webApp])}
	<p class="fs-15 text-ink-soft">{i.iosAfter}</p>
{:else if install.platform === 'ios-in-app' || install.platform === 'android-in-app'}
	<p class="fs-16 leading-relaxed text-ink-soft">{i.inAppLead}</p>
	{#if install.platform === 'ios-in-app'}
		<Button size="cta" href={safariLink(link)}>{i.openInSafari}</Button>
	{:else}
		<Button size="cta" href={chromeLink(link)}>{i.openInChrome}</Button>
	{/if}
	<p class="fs-14 text-ink-faint">{i.inAppMenu}</p>
{:else}
	{#if install.installed}
		<Notice>{i.installed}</Notice>
	{:else if install.prompt}
		<p class="fs-16 leading-relaxed text-ink-soft">{i.androidLead}</p>
		<Button size="cta" onclick={() => void promptInstall()}>
			<Icon name="download" />
			{i.button}
		</Button>
	{:else if install.platform === 'android'}
		{#snippet more()}{@render glyph('more', 3)}{/snippet}
		{#snippet installRow()}{@render menuRow('download', i.installApp)}{/snippet}
		{#snippet confirm()}{/snippet}
		<p class="fs-16 leading-relaxed text-ink-soft">{i.androidLead}</p>
		{@render steps(i.menuSteps, [more, installRow, confirm])}
	{:else if install.platform === 'android-other'}
		{#snippet nothing()}{/snippet}
		<p class="fs-16 leading-relaxed text-ink-soft">{i.androidLead}</p>
		{@render steps(i.otherSteps, [nothing, nothing, nothing])}
		<a class="fs-15 font-semibold text-link hover:text-link-hover" href={chromeLink(link)}>
			{i.chromeWayOut}
		</a>
	{:else}
		<p class="fs-16 leading-relaxed text-ink-soft">{i.computerLead}</p>
	{/if}
{/if}
