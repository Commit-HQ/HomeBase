<script lang="ts">
	import { page } from '$app/state';
	import { t } from '#lib/i18n';
</script>

<svelte:head><title>{t.app.name}</title></svelte:head>

<header class="flex min-h-16 items-center px-4 pt-3 pb-2">
	<h1 class="font-display fs-28 font-semibold tracking-[-0.01em]">
		{page.status === 404 ? t.error.notFound : t.error.other}
	</h1>
</header>

<p class="mx-4 mt-2">
	<a class="fs-15 font-semibold text-link hover:text-link-hover" href="/">{t.error.home}</a>
</p>
