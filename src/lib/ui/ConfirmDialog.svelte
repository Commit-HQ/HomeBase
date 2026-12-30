<script lang="ts">
	// A question before something that can't be taken back, such as removing a phone (BubbleBoard's
	// ConfirmDialog.svelte): a native modal <dialog>, labelled by its title and described by its text. The safe
	// answer has focus, so Enter or a stray tap never removes anything.
	import { t } from '#lib/i18n';
	import Button from './Button.svelte';

	let {
		open = $bindable(false),
		title,
		body,
		confirm,
		onconfirm
	}: {
		open?: boolean;
		title: string;
		body: string;
		confirm: string;
		onconfirm: () => void;
	} = $props();

	const id = $props.id();
	let dialog = $state<HTMLDialogElement>();
	let returnTo: HTMLElement | null = null;

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) {
			returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
			dialog.showModal();
		} else if (!open && dialog.open) {
			dialog.close();
		}
	});
</script>

<dialog
	bind:this={dialog}
	aria-labelledby="{id}-title"
	aria-describedby="{id}-body"
	class="m-auto w-[min(22rem,calc(100%-2rem))] rounded-card border-0 bg-canvas p-5 text-ink shadow-sheet backdrop:bg-scrim"
	onclose={() => {
		open = false;
		returnTo?.focus();
	}}
>
	<h2 id="{id}-title" class="font-display text-xl font-semibold">{title}</h2>
	<p id="{id}-body" class="mt-2 fs-15 leading-relaxed text-ink-soft">{body}</p>
	<div class="mt-5 flex flex-wrap justify-end gap-2">
		<!-- svelte-ignore a11y_autofocus -->
		<Button variant="secondary" autofocus onclick={() => dialog?.close()}>
			{t.actions.cancel}
		</Button>
		<Button
			onclick={() => {
				dialog?.close();
				onconfirm();
			}}
		>
			{confirm}
		</Button>
	</div>
</dialog>
