<script lang="ts">
	// The app's language on this device: each named as its own speakers call it, the current one raised, in the
	// look of Day · Week · Month. A tap loads the app again in the other one (src/lib/language.ts).
	import { language, localeNames, locales, t } from '#lib/i18n';
	import { chooseLanguage } from '#lib/language.ts';

	const id = $props.id();
</script>

<div role="group" aria-labelledby="{id}-label">
	<p id="{id}-label" class="mb-1.5 fs-14 font-medium text-ink-muted">{t.family.language}</p>
	<div class="grid grid-cols-2 gap-[3px] rounded-row bg-fill p-[3px]">
		{#each locales as locale (locale)}
			<button
				type="button"
				lang={locale}
				aria-pressed={locale === language}
				class="flex min-h-11 items-center justify-center rounded-[9px] px-2 fs-15 font-medium text-ink aria-pressed:bg-canvas aria-pressed:font-semibold aria-pressed:shadow-[0_1px_2px_var(--line-strong)]"
				onclick={() => void chooseLanguage(locale)}
			>
				{localeNames[locale]}
			</button>
		{/each}
	</div>
</div>
