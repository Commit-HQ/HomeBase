<script lang="ts">
	// Getting into the family on a device without a session, one task per screen:
	//
	// - An empty installation asks only for the setup code, then the family's members, then "Who are you?".
	// - A phone joining has the code in its link's fragment (`/pridruzi#kod=…`), or types it.
	// - "I have no other phone" takes the setup code instead, which gets back in and keeps everything.
	//
	// A code is used only where the session it makes stays with the app (`claimsHere`): in the installed app,
	// an Android browser or a computer. Safari on iPhone and a browser inside another app get the install steps
	// first; the link stays whole in the address bar for the Home Screen app or the browser it's handed to.
	//
	// A handoff code (0.2.1) is a join code for one member, shown by that person's own signed-in browser or
	// computer. The server says whose it is, and the app claims for them at once, without "Who are you?".
	import { goto } from '$app/navigation';
	import type { Me, MemberInput, Ticket } from '#lib/api.ts';
	import { api, errorCode } from '#lib/api-client.ts';
	import {
		codeFromHash,
		readJoinCode,
		setupCodeComplete,
		typingJoinCode,
		typingSetupCode
	} from '#lib/codes.ts';
	import { language, t } from '#lib/i18n';
	import { claimsHere, deviceKind } from '#lib/install.ts';
	import { install, isStandalone } from '#lib/installing.svelte.ts';
	import { notificationsSupported } from '#lib/notifications.ts';
	import { session, signIn } from '#lib/session.svelte.ts';
	import { welcomeAfterJoining } from '#lib/welcome.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import MemberForm from '#lib/ui/MemberForm.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { onMount } from 'svelte';
	import InstallSteps from './InstallSteps.svelte';
	import Screen from './Screen.svelte';

	type Step =
		| { name: 'install' }
		/** `keep`: members added at setup before the ticket ran out, kept for the next try. */
		| { name: 'setup'; recovery: boolean; keep: MemberInput[] }
		| { name: 'join' }
		| { name: 'checking' }
		| { name: 'members'; ticket: string; added: MemberInput[] }
		/** `added`: the new family's members, which the claim brings along; none when they exist already. */
		| { name: 'who'; ticket: string; members: MemberInput[]; added: MemberInput[]; setup: boolean }
		| { name: 'yourself'; ticket: string; members: MemberInput[]; setup: boolean };

	const fragmentCode = codeFromHash(location.hash);
	const here = claimsHere(install.platform, isStandalone());
	const firstStep = (): Step =>
		!here
			? { name: 'install' }
			: session.empty
				? { name: 'setup', recovery: false, keep: [] }
				: fragmentCode
					? { name: 'checking' }
					: { name: 'join' };

	let step = $state<Step>(firstStep());
	let typed = $state('');
	let problem = $state('');
	let busy = $state(false);

	// The member sheet of the setup's member list.
	let editing = $state(false);
	let edited = $state<MemberInput>();
	let form = $state(0);

	onMount(() => {
		if (step.name === 'checking' && fragmentCode) void useJoinCode(fragmentCode);
	});

	const problems: Record<string, string> = {
		network: t.errors.network,
		wrong_code: t.setup.wrong,
		too_many_attempts: t.setup.tooMany,
		setup_unavailable: t.setup.unavailable
	};

	function go(next: Step) {
		step = next;
		problem = '';
	}

	async function useSetupCode(keep: MemberInput[]) {
		if (busy || !setupCodeComplete(typed)) return;
		busy = true;
		problem = '';
		try {
			const { ticket, members } = await api<Ticket>('POST', '/api/setup', { code: typed });
			typed = '';
			go(
				members.length
					? { name: 'who', ticket, members, added: [], setup: true }
					: { name: 'members', ticket, added: keep }
			);
		} catch (error) {
			problem = problems[errorCode(error)] ?? t.errors.other;
		} finally {
			busy = false;
		}
	}

	async function useJoinCode(code: string) {
		busy = true;
		problem = '';
		let answer: Ticket;
		try {
			answer = await api<Ticket>('POST', '/api/join', { code });
			typed = '';
		} catch (error) {
			step = { name: 'join' };
			problem = errorCode(error) === 'network' ? t.errors.network : t.join.wrong;
			return;
		} finally {
			busy = false;
		}
		const { ticket, members, memberId } = answer;
		if (memberId) {
			// A handoff code: this person is signed in elsewhere already, so there's nothing to ask.
			step = { name: 'checking' };
			await claim(ticket, memberId, [], false);
		} else {
			go({ name: 'who', ticket, members, added: [], setup: false });
		}
	}

	/** "That's me". */
	async function claim(ticket: string, memberId: string, added: MemberInput[], setup: boolean) {
		if (busy) return;
		busy = true;
		problem = '';
		try {
			const { me } = await api<{ me: Me }>('POST', '/api/join/claim', {
				ticket,
				memberId,
				...(added.length ? { members: added } : {}),
				device: deviceKind(navigator.userAgent, navigator.maxTouchPoints),
				language
			});
			// The Home Screen app on iPhone keeps the address with the used code; with a session it's home. Home
			// first, so the steps after joining start on a settled address (the install step writes its own
			// code into it).
			if (location.pathname !== '/' || location.hash)
				await goto('/', { replace: true }).catch(() => {});
			signIn(me, welcomeAfterJoining(install.platform, isStandalone(), notificationsSupported()));
		} catch (error) {
			const code = errorCode(error);
			if (code === 'ticket_expired') {
				go(setup ? { name: 'setup', recovery: !session.empty, keep: added } : { name: 'join' });
				problem = t.join.expired;
			} else {
				// A handoff code's claim has no "Who are you?" to stay on.
				if (step.name === 'checking') step = { name: 'join' };
				problem = code === 'network' ? t.errors.network : t.errors.other;
			}
		} finally {
			busy = false;
		}
	}

	function editMember(member: MemberInput | undefined) {
		edited = member;
		form++;
		editing = true;
	}
</script>

{#if step.name === 'install'}
	<Screen title={t.install.title} languages>
		<InstallSteps />
	</Screen>
{:else if step.name === 'setup'}
	{const current = $derived(step)}
	<Screen
		title={current.recovery ? t.setup.recoveryTitle : t.setup.title}
		lead={current.recovery ? t.setup.recoveryLead : t.setup.lead}
		back={current.recovery ? () => go({ name: 'join' }) : undefined}
		languages={!current.recovery && !current.keep.length}
	>
		<form
			id="setup-code"
			onsubmit={(event) => {
				event.preventDefault();
				void useSetupCode(current.keep);
			}}
		>
			<TextField
				label={t.setup.label}
				look="longCode"
				bind:value={typed}
				oninput={() => (typed = typingSetupCode(typed))}
				placeholder="XXXX-XXXX-XXXX"
				autocomplete="off"
				autocapitalize="characters"
				spellcheck={false}
				enterkeyhint="go"
				{problem}
				hint={current.recovery ? undefined : t.setup.hint}
			/>
		</form>
		{#snippet actions()}
			<Button
				type="submit"
				form="setup-code"
				size="cta"
				disabled={busy || !setupCodeComplete(typed)}
			>
				{t.actions.next}
			</Button>
		{/snippet}
	</Screen>
{:else if step.name === 'join' || step.name === 'checking'}
	{const checking = $derived(step.name === 'checking')}
	<Screen
		title={t.join.title}
		lead={checking ? t.join.checking : t.join.lead}
		languages={!checking}
	>
		{#if !checking}
			<form
				id="join-code"
				onsubmit={(event) => {
					event.preventDefault();
					const code = readJoinCode(typed);
					if (code && !busy) void useJoinCode(code);
				}}
			>
				<TextField
					label={t.join.label}
					look="code"
					bind:value={typed}
					oninput={() => (typed = typingJoinCode(typed))}
					placeholder="K7QM-2XRD"
					autocomplete="one-time-code"
					autocapitalize="characters"
					spellcheck={false}
					enterkeyhint="go"
					{problem}
					hint={isStandalone() ? t.join.fromBrowser : undefined}
				/>
			</form>
		{/if}
		{#snippet actions()}
			{#if !checking}
				<Button type="submit" form="join-code" size="cta" disabled={busy || !readJoinCode(typed)}>
					{t.actions.next}
				</Button>
				<Button
					variant="quiet"
					size="row"
					onclick={() => go({ name: 'setup', recovery: true, keep: [] })}
				>
					{t.join.noOtherPhone}
				</Button>
			{/if}
		{/snippet}
	</Screen>
{:else if step.name === 'members'}
	{const current = $derived(step)}
	<Screen title={t.membersStep.title} lead={t.membersStep.lead}>
		{#if current.added.length}
			<ul class="flex flex-col gap-2">
				{#each current.added as member (member.id)}
					<li>
						<button
							type="button"
							class="flex min-h-16 w-full items-center gap-3 rounded-card border border-line bg-surface-raised px-4 py-2 text-left transition-transform duration-150 active:scale-[0.99]"
							onclick={() => editMember(member)}
						>
							<Avatar color={member.color} glyph={member.glyph} />
							<span class="fs-17 font-semibold">{member.name}</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		<Button variant="secondary" size="row" onclick={() => editMember(undefined)}>
			<Icon name="plus" size={20} />
			{t.membersStep.add}
		</Button>
		{#snippet actions()}
			<Button
				size="cta"
				disabled={!current.added.length}
				onclick={() =>
					go({
						name: 'who',
						ticket: current.ticket,
						members: current.added,
						added: current.added,
						setup: true
					})}
			>
				{t.actions.next}
			</Button>
		{/snippet}
	</Screen>
	<Sheet
		bind:open={editing}
		title={edited ? t.memberForm.editTitle : t.memberForm.addTitle}
		opener={null}
	>
		{#key form}
			<MemberForm
				member={edited}
				taken={current.added.map(({ color }) => color)}
				onsave={(member) => {
					const index = current.added.findIndex(({ id }) => id === member.id);
					const added = index < 0 ? [...current.added, member] : current.added.with(index, member);
					step = { ...current, added };
					editing = false;
				}}
			/>
		{/key}
	</Sheet>
{:else if step.name === 'who'}
	{const current = $derived(step)}
	<Screen
		title={t.who.title}
		lead={t.who.lead}
		back={current.added.length
			? () => go({ name: 'members', ticket: current.ticket, added: current.added })
			: undefined}
	>
		<ul class="flex flex-col gap-3">
			{#each current.members as member (member.id)}
				<li>
					<button
						type="button"
						disabled={busy}
						class="flex min-h-[72px] w-full items-center gap-4 rounded-card border border-line bg-surface-raised px-4 py-2 text-left transition-transform duration-150 active:scale-[0.99] disabled:opacity-60"
						onclick={() => claim(current.ticket, member.id, current.added, current.setup)}
					>
						<Avatar color={member.color} glyph={member.glyph} size="lg" />
						<span class="fs-18 font-semibold">{member.name}</span>
					</button>
				</li>
			{/each}
		</ul>
		{#if problem}<Notice tone="problem">{problem}</Notice>{/if}
		{#snippet actions()}
			{#if !current.added.length}
				<Button
					variant="quiet"
					size="row"
					onclick={() =>
						go({
							name: 'yourself',
							ticket: current.ticket,
							members: current.members,
							setup: current.setup
						})}
				>
					{t.who.notListed}
				</Button>
			{/if}
		{/snippet}
	</Screen>
{:else if step.name === 'yourself'}
	{const current = $derived(step)}
	<Screen title={t.addYourself.title} back={() => go({ ...current, name: 'who', added: [] })}>
		<MemberForm
			taken={current.members.map(({ color }) => color)}
			submit={t.addYourself.cta}
			{busy}
			onsave={(member) => claim(current.ticket, member.id, [member], current.setup)}
		/>
		{#if problem}<Notice tone="problem">{problem}</Notice>{/if}
	</Screen>
{/if}
