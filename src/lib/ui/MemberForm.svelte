<script lang="ts">
	// A member's name, colour and initial or emoji: adding someone at setup, "Add yourself",
	// and adding or changing a member in Family. The glyph defaults to the name's first letter, which the preview
	// shows as it's typed.
	import type { MemberInput } from '#lib/api.ts';
	import { t } from '#lib/i18n';
	import {
		glyphFor,
		initialOf,
		maxNameLength,
		memberColors,
		type MemberColor
	} from '#lib/members.ts';
	import { untrack } from 'svelte';
	import Avatar from './Avatar.svelte';
	import Button from './Button.svelte';
	import ColorPicker from './ColorPicker.svelte';
	import TextField from './TextField.svelte';

	let {
		member,
		taken = [],
		submit = t.actions.save,
		busy = false,
		onsave
	}: {
		/** The member to change; a new one without. */
		member?: MemberInput;
		/** Colours other members have, so a new one starts with a free colour. */
		taken?: MemberColor[];
		submit?: string;
		busy?: boolean;
		onsave: (member: MemberInput) => void;
	} = $props();

	// The form starts from the member it was opened for; whoever opens it makes a new one each time.
	const start = untrack(() => ({ member, taken }));
	let name = $state(start.member?.name ?? '');
	let color = $state<MemberColor>(
		start.member?.color ?? memberColors.find((free) => !start.taken.includes(free)) ?? 'blue'
	);
	let glyph = $state(
		start.member && start.member.glyph !== initialOf(start.member.name) ? start.member.glyph : ''
	);

	const preview = $derived(glyphFor(name, glyph) || '?');
	const ready = $derived(name.trim().length > 0);

	function onsubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!ready || busy) return;
		onsave({
			id: member?.id ?? crypto.randomUUID(),
			name: name.trim(),
			color,
			glyph: glyphFor(name, glyph)
		});
	}
</script>

<form class="flex flex-col gap-5" {onsubmit}>
	<div class="flex items-end gap-3">
		<div class="flex-1">
			<TextField
				label={t.memberForm.name}
				placeholder={t.memberForm.namePlaceholder}
				bind:value={name}
				maxlength={maxNameLength}
				autocomplete="given-name"
				autocapitalize="words"
				required
			/>
		</div>
		<div class="pb-1">
			<Avatar {color} glyph={preview} size="lg" />
		</div>
	</div>
	<ColorPicker bind:value={color} />
	<TextField
		label={t.memberForm.glyph}
		hint={t.memberForm.glyphHint}
		placeholder={initialOf(name) || 'A'}
		bind:value={glyph}
		maxlength={16}
		autocomplete="off"
		autocapitalize="characters"
	/>
	<Button type="submit" size="cta" disabled={!ready || busy}>{submit}</Button>
</form>
