<script lang="ts">
	// A join code as another phone takes it: the QR of its link, which the camera opens, and the
	// eight characters as `K7QM-2XRD` for typing. "Add a phone" shows an ordinary code; a computer's "Add your
	// mobitel" a handoff code. A code that ran out is faded and struck through until a new one comes.
	import type { JoinCode } from '#lib/api.ts';
	import { groupCode } from '#lib/codes.ts';
	import { t } from '#lib/i18n';
	import QrCode from '#lib/ui/QrCode.svelte';

	let { code, expired = false }: { code: JoinCode; expired?: boolean } = $props();

	const grouped = $derived(groupCode(code.code));
</script>

<div class={['mx-auto w-full max-w-[16rem]', expired && 'opacity-30']}>
	<QrCode text={code.link} label={t.addPhone.qr(grouped)} />
</div>
<p
	class={[
		'text-center font-display fs-34 font-semibold tracking-[0.12em] tabular-nums',
		expired && 'text-ink-faint line-through'
	]}
	aria-live="polite"
>
	{grouped}
</p>
