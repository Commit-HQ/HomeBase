<script lang="ts">
	// What can be done with the thing that was held, right clicked, or whose ⋮ was tapped (actions.svelte.ts): a row
	// for each action. On a phone a sheet with the thing's name; from 1024 px a small menu where the mouse is, kept
	// inside the window, which the arrow keys walk too. Both are modal dialogs: Escape or a tap beside closes them.
	import { wide } from '#lib/calendar-ui/ui.svelte.ts';
	import { tick } from 'svelte';
	import { menu, type Action } from './actions.svelte.ts';
	import Icon from './Icon.svelte';
	import Sheet from './Sheet.svelte';

	let dialog = $state<HTMLDialogElement>();
	const small = $derived(menu.open && wide());

	$effect(() => {
		if (!dialog) return;
		if (!small) return void (dialog.open && dialog.close());
		if (!dialog.open) dialog.showModal();
		// Measured only now, when it's drawn.
		const { width, height } = dialog.getBoundingClientRect();
		dialog.style.left = `${Math.max(8, Math.min(menu.at.x, innerWidth - width - 8))}px`;
		dialog.style.top = `${Math.max(8, Math.min(menu.at.y, innerHeight - height - 8))}px`;
	});

	async function choose(action: Action) {
		menu.open = false;
		await tick();
		action.run();
	}

	function onkeydown(event: KeyboardEvent) {
		const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
		if (!step || !dialog) return;
		event.preventDefault();
		const buttons = [...dialog.querySelectorAll('button')];
		const at = buttons.findIndex((button) => button === document.activeElement);
		buttons[(at + step + buttons.length) % buttons.length]?.focus();
	}
</script>

{#snippet rows(roomy: boolean)}
	{#each menu.actions as action (action.label)}
		<li class={roomy ? 'border-line-soft not-first:border-t' : ''}>
			<button
				type="button"
				class={[
					'flex w-full items-center text-left font-medium hover:bg-fill active:bg-fill',
					roomy
						? 'min-h-14 gap-3.5 px-4 py-2 fs-17'
						: 'min-h-11 gap-3 rounded-chip px-3 py-1.5 fs-15'
				]}
				onclick={() => void choose(action)}
			>
				<span class="shrink-0 text-ink-muted"><Icon name={action.icon} size={20} /></span>
				<span class="min-w-0 break-words">{action.label}</span>
			</button>
		</li>
	{/each}
{/snippet}

<Sheet
	bind:open={() => menu.open && !wide(), (open) => !open && !wide() && (menu.open = false)}
	title={menu.title}
	opener={null}
>
	<ul class="holdable overflow-hidden rounded-card border border-line bg-surface-raised">
		{@render rows(true)}
	</ul>
</Sheet>

<dialog
	bind:this={dialog}
	aria-label={menu.title}
	class="holdable fixed m-0 w-max max-w-72 min-w-52 rounded-row border border-line-strong bg-surface-raised p-1 text-ink shadow-fab backdrop:bg-transparent"
	onclose={() => wide() && (menu.open = false)}
	onclick={(event) => event.target === dialog && dialog?.close()}
	oncontextmenu={(event) => {
		// A right click beside it closes it, as on any computer.
		event.preventDefault();
		if (event.target === dialog) dialog?.close();
	}}
	{onkeydown}
>
	<ul>{@render rows(false)}</ul>
</dialog>
