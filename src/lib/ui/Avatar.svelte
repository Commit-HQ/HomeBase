<script lang="ts" module>
	// A member's initial or emoji in their colour. The colour comes from
	// `data-member` and the tokens, never inline. Decorative: the name next to it says who it is.
	export type AvatarSize = 'sm' | 'md' | 'lg';

	const sizes: Record<AvatarSize, string> = {
		sm: 'size-7 text-[13px]',
		md: 'size-10 text-[17px]',
		lg: 'size-12 text-[20px]'
	};
</script>

<script lang="ts">
	import type { MemberColor } from '#lib/members.ts';

	let {
		color,
		glyph,
		size = 'md'
	}: { color: MemberColor; glyph: string; size?: AvatarSize } = $props();
</script>

<span
	data-member={color}
	aria-hidden="true"
	class={[
		'inline-flex shrink-0 items-center justify-center rounded-full bg-member-tint leading-none font-semibold text-member-ink',
		sizes[size]
	]}
>
	{glyph}
</span>
