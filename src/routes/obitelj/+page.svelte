<script lang="ts">
	// Family: the family's members, which anyone may add or change; "Add a phone";
	// the phones with access, each removable; my daily reviews; and this phone. Someone else's phone can be made to
	// ring from their row, through Apple's or Google's page.
	import type { Device, Member, MemberInput } from '#lib/api.ts';
	import { api, errorCode } from '#lib/api-client.ts';
	import { channel } from '#lib/channel.svelte.ts';
	import AddPhone from '#lib/family/AddPhone.svelte';
	import RingPhone from '#lib/family/RingPhone.svelte';
	import Reviews from '#lib/family/Reviews.svelte';
	import ThisDevice from '#lib/family/ThisDevice.svelte';
	import { t } from '#lib/i18n';
	import { install } from '#lib/installing.svelte.ts';
	import { formatPastDay, fromEpochMs, today } from '#lib/time';
	import { phoneToRing } from '#lib/ring.ts';
	import { session } from '#lib/session.svelte.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import MemberForm from '#lib/ui/MemberForm.svelte';
	import Notice from '#lib/ui/Notice.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';

	let members = $state<Member[]>([]);
	let devices = $state<Device[]>([]);
	let loaded = $state(false);
	let problem = $state('');

	let editing = $state(false);
	let edited = $state<MemberInput>();
	let form = $state(0);
	let saving = $state(false);

	let addingPhone = $state(false);
	let removing = $state<Device>();
	let confirmingRemoval = $state(false);

	let ringing = $state(false);
	let rung = $state<{ member: Member; phone: Device }>();

	const byId = $derived(new Map(members.map((member) => [member.id, member])));
	const mine = $derived(session.me?.member.id);

	async function load() {
		try {
			const [listed, connected] = await Promise.all([
				api<{ members: Member[] }>('GET', '/api/members'),
				api<{ devices: Device[] }>('GET', '/api/devices')
			]);
			members = listed.members;
			devices = connected.devices;
			loaded = true;
			problem = '';
		} catch (error) {
			problem = errorCode(error) === 'network' ? t.errors.network : t.errors.other;
		}
	}

	// On opening, and whenever the family changes on another phone.
	$effect(() => {
		void channel.changes;
		void load();
	});

	function editMember(member: MemberInput | undefined) {
		edited = member;
		form++;
		editing = true;
	}

	async function saveMember(member: MemberInput) {
		saving = true;
		try {
			const { member: saved } = await api<{ member: Member }>(
				'PUT',
				`/api/members/${member.id}`,
				member
			);
			const index = members.findIndex(({ id }) => id === saved.id);
			members = index < 0 ? [...members, saved] : members.with(index, saved);
			if (session.me && saved.id === session.me.member.id) session.me.member = saved;
			editing = false;
		} catch (error) {
			problem = errorCode(error) === 'network' ? t.errors.network : t.errors.other;
			editing = false;
		} finally {
			saving = false;
		}
	}

	async function remove(device: Device) {
		try {
			await api('DELETE', `/api/devices/${device.id}`);
			devices = devices.filter(({ id }) => id !== device.id);
		} catch (error) {
			problem = errorCode(error) === 'network' ? t.errors.network : t.errors.other;
		}
	}

	const deviceName = (device: Device) =>
		t.family.device(byId.get(device.memberId)?.name ?? '', t.devices[device.label]);

	const here = $derived(
		install.platform === 'computer' ? t.family.thisComputer : t.family.thisPhone
	);
	const lastSeen = (device: Device) =>
		t.family.lastSeen(
			formatPastDay(fromEpochMs(device.lastSeenAt).toPlainDate(), today(), t.time.day)
		);
</script>

<svelte:head><title>{t.family.title} · {t.app.name}</title></svelte:head>

<header class="flex min-h-16 items-center px-4 pt-3 pb-2">
	<h1 class="font-display fs-28 font-semibold tracking-[-0.01em]">{t.family.title}</h1>
</header>

{#snippet heading(id: string, text: string)}
	<h2 {id} class="mb-2 fs-13 font-semibold tracking-[0.04em] text-ink-muted uppercase">
		{text}
	</h2>
{/snippet}

{#if problem}
	<div class="mx-4 mt-2"><Notice tone="problem">{problem}</Notice></div>
{/if}

<!-- Wide: members beside phones. -->
<div class="lg:grid lg:grid-cols-2 lg:items-start lg:gap-8">
	<section class="mt-4 px-4" aria-labelledby="members">
		{@render heading('members', t.family.members)}
		<ul class="flex flex-col gap-2">
			{#each members as member (member.id)}
				{const phone = $derived(member.id === mine ? undefined : phoneToRing(devices, member.id))}
				<li
					class="flex items-center rounded-card border border-line bg-surface-raised transition-transform duration-150 has-[[data-member-row]:active]:scale-[0.99]"
				>
					<button
						type="button"
						data-member-row
						class="flex min-h-[62px] min-w-0 flex-1 items-center gap-3 rounded-card px-4 py-2 text-left"
						onclick={() => editMember(member)}
					>
						<Avatar color={member.color} glyph={member.glyph} />
						<span class="min-w-0 flex-1 truncate fs-17 font-semibold">{member.name}</span>
						{#if member.id === mine}
							<span class="fs-14 text-ink-faint">{t.family.you}</span>
						{/if}
					</button>
					{#if phone}
						<div class="shrink-0 pr-2">
							<Button
								variant="secondary"
								aria-label={t.ring.label(member.name)}
								onclick={() => {
									rung = { member, phone };
									ringing = true;
								}}
							>
								<Icon name="ring" size={18} />
								{t.ring.action}
							</Button>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
		{#if loaded}
			<div class="mt-2">
				<Button variant="quiet" size="row" onclick={() => editMember(undefined)}>
					<Icon name="plus" size={20} />
					{t.family.addMember}
				</Button>
			</div>
		{/if}
	</section>

	<section class="mt-8 px-4 lg:mt-4" aria-labelledby="phones">
		{@render heading('phones', t.family.phones)}
		{#if loaded && devices.length <= 1}
			<p class="mb-3 fs-15 leading-relaxed text-ink-soft">{t.family.addPhoneHint}</p>
		{/if}
		<ul class="flex flex-col gap-2">
			{#each devices as device (device.id)}
				{const owner = $derived(byId.get(device.memberId))}
				<li
					class="flex min-h-16 items-center gap-3 rounded-card border border-line bg-surface-raised py-2 pr-2 pl-4"
				>
					{#if owner}<Avatar color={owner.color} glyph={owner.glyph} size="sm" />{/if}
					<div class="flex min-w-0 flex-1 flex-col">
						<span class="truncate fs-16 font-semibold">{deviceName(device)}</span>
						<span class="fs-14 text-ink-faint">
							{device.current ? here : lastSeen(device)}
						</span>
					</div>
					{#if !device.current}
						<Button
							variant="quiet"
							onclick={() => {
								removing = device;
								confirmingRemoval = true;
							}}
						>
							{t.family.remove}
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
		{#if loaded}
			<div class="mt-3">
				<Button size="cta" onclick={() => (addingPhone = true)}>
					<Icon name="phone" />
					{t.family.addPhone}
				</Button>
			</div>
		{/if}
	</section>
</div>

<!-- Wide: my reviews beside this computer. -->
<div class="lg:grid lg:grid-cols-2 lg:items-start lg:gap-8">
	<Reviews />
	<ThisDevice />
</div>

<Sheet
	bind:open={editing}
	title={edited ? t.memberForm.editTitle : t.memberForm.addTitle}
	opener={null}
>
	{#key form}
		<MemberForm
			member={edited}
			taken={members.map(({ color }) => color)}
			busy={saving}
			onsave={saveMember}
		/>
	{/key}
</Sheet>

<Sheet bind:open={addingPhone} title={t.addPhone.title} opener={null}>
	<!-- A new code each time it opens. -->
	{#if addingPhone}<AddPhone />{/if}
</Sheet>

<Sheet bind:open={ringing} title={t.ring.title} opener={null}>
	{#if rung}<RingPhone {...rung} />{/if}
</Sheet>

<ConfirmDialog
	bind:open={confirmingRemoval}
	title={t.family.removeTitle}
	body={removing ? t.family.removeBody(deviceName(removing)) : ''}
	confirm={t.family.remove}
	onconfirm={() => removing && void remove(removing)}
/>
