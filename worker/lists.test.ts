// The shared lists' API through the Worker as an app reaches it, in workerd: who added and who
// ticked off, two phones changing the same thing, a tick on something deleted meanwhile, "treba opet" and
// "Undo", the limits, an app from before lists, and that a list never moves the reminders' alarm.

import { reset, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { afterEach, describe, expect, it } from 'vitest';
import type { MemberInput, SyncPage, Ticket, Written } from '#lib/api.ts';
import { firstListId, maxItems, maxLists, maxOrder, type List, type ListItem } from '#lib/lists.ts';
import type { Family } from './family.ts';

const origin = 'https://homebase.example';
const family = () => env.FAMILY.get(env.FAMILY.idFromName('family'));

afterEach(() => reset());

type Jar = { cookie?: string };

async function call(path: string, method = 'GET', body?: unknown, browser: Jar = {}) {
	const response = await exports.default.fetch(`${origin}${path}`, {
		method,
		headers: {
			Origin: origin,
			...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
			...(browser.cookie ? { Cookie: browser.cookie } : {})
		},
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	for (const header of response.headers.getSetCookie()) {
		const [, value] = /^hb_session=([^;]*)/.exec(header) ?? [];
		if (value) browser.cookie = `hb_session=${value}`;
	}
	return response;
}

async function json<T>(response: Promise<Response>): Promise<T> {
	const answer = await response;
	expect(answer.ok, `${answer.status} ${answer.ok ? '' : await answer.clone().text()}`).toBe(true);
	return (await answer.json()) as T;
}

async function refusal(response: Promise<Response>) {
	const answer = await response;
	return `${answer.status} ${((await answer.json()) as { error: string }).error}`;
}

/** Ana's phone and Ivan's. */
async function setUp() {
	const members = ['Ana', 'Ivan'].map((name): MemberInput => ({
		id: crypto.randomUUID(),
		name,
		color: 'blue',
		glyph: name[0]!
	}));
	const [ana, ivan] = members.map(({ id }) => id) as [string, string];
	const phones: Jar[] = [];
	for (const memberId of [ana, ivan]) {
		const phone: Jar = {};
		const { ticket } = await json<Ticket>(call('/api/setup', 'POST', { code: 'K7QM-2XR0-9TP1' }));
		await json(
			call(
				'/api/join/claim',
				'POST',
				{ ticket, memberId, device: 'android', ...(phones.length ? {} : { members }) },
				phone
			)
		);
		phones.push(phone);
	}
	return { ana, ivan, anas: phones[0]!, ivans: phones[1]! };
}

const know = 'members,events,overrides,confirmations,lists,items';
const sync = (phone: Jar, since = 0, params = `&know=${know}`) =>
	json<SyncPage>(call(`/api/sync?since=${since}${params}`, 'GET', undefined, phone));

const putList = (phone: Jar, id: string, name: string) =>
	call(`/api/lists/${id}`, 'PUT', { name }, phone);
const putItem = (phone: Jar, id: string, body: unknown) =>
	call(`/api/items/${id}`, 'PUT', body, phone);
const remove = (phone: Jar, path: string) => call(path, 'DELETE', undefined, phone);
const recordOf = async <R extends List | ListItem>(response: Promise<Response>) =>
	(await json<Written<R>>(response)).record;

/** A list with one thing on it, added by Ana. */
async function withMilk() {
	const world = await setUp();
	await json(putList(world.anas, firstListId, 'Kupovina'));
	const milk = crypto.randomUUID();
	const record = await recordOf<ListItem>(
		putItem(world.anas, milk, { listId: firstListId, text: 'Mlijeko' })
	);
	return { ...world, milk, record };
}

const inObject = <T>(run: (instance: Family, state: DurableObjectState) => T | Promise<T>) =>
	runInDurableObject(family(), run);

describe('a thing on a list', () => {
	it('remembers who added it and who ticked it off, and both phones get it', async () => {
		const { ana, ivan, anas, ivans, milk, record } = await withMilk();
		expect(record).toMatchObject({
			listId: firstListId,
			text: 'Mlijeko',
			addedBy: ana,
			doneAt: null,
			doneBy: null,
			deleted: false
		});
		const ticked = await recordOf<ListItem>(putItem(ivans, milk, { done: true }));
		expect(ticked).toMatchObject({ text: 'Mlijeko', addedBy: ana, doneBy: ivan });
		expect(ticked.doneAt).toBeGreaterThanOrEqual(record.addedAt);
		const { records } = await sync(anas, record.rev);
		expect(records).toEqual([{ entity: 'items', record: ticked }]);
	});

	it('sent again after a lost answer is the same one, also once someone ticked it', async () => {
		const { anas, ivans, milk, record } = await withMilk();
		const body = { listId: firstListId, text: 'Mlijeko' };
		expect(await recordOf<ListItem>(putItem(anas, milk, body))).toEqual(record);
		const ticked = await recordOf<ListItem>(putItem(ivans, milk, { done: true }));
		expect(await recordOf<ListItem>(putItem(anas, milk, body))).toEqual(ticked);
		expect(await recordOf<ListItem>(putItem(ivans, milk, { done: true }))).toEqual(ticked);
	});

	it('keeps one phone’s tick and another’s correction of its words', async () => {
		const { anas, ivans, milk, ivan } = await withMilk();
		await json(putItem(ivans, milk, { done: true }));
		const both = await recordOf<ListItem>(putItem(anas, milk, { text: '2 mlijeka' }));
		expect(both).toMatchObject({ text: '2 mlijeka', doneBy: ivan });
	});

	it('unticked goes back where it was; needed again, it is added anew', async () => {
		const { anas, ivans, ana, ivan, milk, record } = await withMilk();
		await inObject((instance) => void (instance.clock = () => Date.now() + 60_000));
		await json(putItem(ivans, milk, { done: true }));
		const undone = await recordOf<ListItem>(putItem(ivans, milk, { done: false }));
		expect(undone).toMatchObject({
			addedAt: record.addedAt,
			addedBy: ana,
			doneAt: null,
			doneBy: null
		});
		await json(putItem(anas, milk, { done: true }));
		const again = await recordOf<ListItem>(putItem(ivans, milk, { again: true }));
		expect(again).toMatchObject({ addedBy: ivan, doneAt: null, doneBy: null });
		expect(again.addedAt).toBeGreaterThan(record.addedAt);
		// Asked by both at once, it's one thing, needed once.
		expect(await recordOf<ListItem>(putItem(anas, milk, { again: true }))).toEqual(again);
	});

	it('deleted stays deleted when a tick made offline comes late, and “Undo” brings it back', async () => {
		const { anas, ivans, milk, record } = await withMilk();
		const gone = await recordOf<ListItem>(remove(anas, `/api/items/${milk}`));
		expect(gone.deleted).toBe(true);
		expect(await recordOf<ListItem>(remove(anas, `/api/items/${milk}`))).toEqual(gone);
		expect(await recordOf<ListItem>(putItem(ivans, milk, { done: true }))).toEqual(gone);
		const back = await recordOf<ListItem>(putItem(anas, milk, { restore: true }));
		expect(back).toMatchObject({
			text: 'Mlijeko',
			addedAt: record.addedAt,
			doneAt: null,
			deleted: false
		});
	});

	it('ticked off in a shop without a signal keeps when, not when it was sent', async () => {
		const { anas, ivans, ivan, milk } = await withMilk();
		const at = Date.now() - 20 * 60_000;
		const ticked = await recordOf<ListItem>(putItem(ivans, milk, { done: true, at }));
		expect(ticked).toMatchObject({ doneAt: at, doneBy: ivan, ticks: [{ at, by: ivan }] });
		// A phone whose clock is ahead: when it came. And an app from before ticks sends no time.
		await json(putItem(anas, milk, { again: true, restore: true }));
		const ahead = await recordOf<ListItem>(
			putItem(ivans, milk, { done: true, at: Date.now() + 3_600_000 })
		);
		expect(ahead.doneAt).toBeLessThanOrEqual(Date.now());
		expect(ahead.ticks).toHaveLength(2);
		await json(putItem(anas, milk, { again: true }));
		await inObject((instance) => void (instance.clock = () => Date.now() + 60_000));
		const old = await recordOf<ListItem>(putItem(ivans, milk, { done: true }));
		expect(old.ticks).toHaveLength(3);
		expect(old.ticks.at(-1)).toEqual({ at: old.doneAt, by: ivan });
	});

	it('remembers its ticks when needed again, but not one that was undone', async () => {
		const { anas, ivans, ana, ivan, milk } = await withMilk();
		const at = Date.now() - 1000;
		await json(putItem(ivans, milk, { done: true, at }));
		const again = await recordOf<ListItem>(putItem(anas, milk, { again: true, restore: true }));
		expect(again).toMatchObject({ doneAt: null, addedBy: ana, ticks: [{ at, by: ivan }] });
		// "Undo" after that: as it was, ticked by Ivan, once.
		const undone = await recordOf<ListItem>(putItem(anas, milk, { done: true, at }));
		expect(undone).toMatchObject({ doneAt: at, doneBy: ivan, ticks: [{ at, by: ivan }] });
		const never = await recordOf<ListItem>(putItem(ivans, milk, { done: false }));
		expect(never).toMatchObject({ doneAt: null, ticks: [] });
	});

	it('deleted and typed again is the same one, added anew, with what it remembers', async () => {
		const { anas, ivans, ivan, milk, record } = await withMilk();
		await inObject((instance) => void (instance.clock = () => Date.now() + 60_000));
		const { ticks } = await recordOf<ListItem>(putItem(anas, milk, { done: true }));
		const gone = await recordOf<ListItem>(remove(anas, `/api/items/${milk}`));
		expect(gone).toMatchObject({ deleted: true, ticks });
		// Without `restore`, a deletion wins, as it does over a late tick.
		expect(await recordOf<ListItem>(putItem(ivans, milk, { again: true }))).toEqual(gone);
		const back = await recordOf<ListItem>(
			putItem(ivans, milk, { again: true, restore: true, text: 'Mlijeko trajno' })
		);
		expect(back).toMatchObject({
			text: 'Mlijeko trajno',
			addedBy: ivan,
			doneAt: null,
			deleted: false,
			ticks
		});
		expect(back.addedAt).toBeGreaterThan(record.addedAt);
	});

	it('is checked before it is kept', async () => {
		const { anas, milk } = await withMilk();
		const fresh = () => crypto.randomUUID();
		const on = { listId: firstListId };
		expect(await refusal(putItem(anas, fresh(), { ...on, text: ' \n ' }))).toBe('400 text');
		expect(await refusal(putItem(anas, fresh(), { ...on, text: 'a'.repeat(201) }))).toBe(
			'400 text'
		);
		expect(await refusal(putItem(anas, fresh(), { text: 'Kruh' }))).toBe('400 invalid');
		expect(await refusal(putItem(anas, fresh(), { ...on }))).toBe('400 invalid');
		expect(await refusal(putItem(anas, 'nije-uuid', { ...on, text: 'Kruh' }))).toBe('400 invalid');
		expect(await refusal(putItem(anas, fresh(), { listId: fresh(), text: 'Kruh' }))).toBe(
			'404 unknown_list'
		);
		expect(await refusal(putItem(anas, milk, { done: 'da' }))).toBe('400 invalid');
		for (const at of ['danas', -1, 0, 1.5, null])
			expect(await refusal(putItem(anas, milk, { done: true, at }))).toBe('400 invalid');
		expect(await refusal(putItem(anas, milk, { cijena: 3 }))).toBe('400 invalid');
		expect(await refusal(putItem(anas, milk, { listId: fresh() }))).toBe('400 invalid');
		expect(await refusal(remove(anas, `/api/items/${fresh()}`))).toBe('404 not_found');
		const clean = await recordOf<ListItem>(
			putItem(anas, fresh(), { ...on, text: '  Kruh\u0000  crni ' })
		);
		expect(clean.text).toBe('Kruh crni');
	});
});

describe('a list', () => {
	it('started by two phones at once is one', async () => {
		const { anas, ivans } = await setUp();
		const first = await recordOf<List>(putList(anas, firstListId, 'Kupovina'));
		expect(await recordOf<List>(putList(ivans, firstListId, 'Kupovina'))).toEqual(first);
	});

	it('keeps its place when renamed, and a new one goes last', async () => {
		const { anas } = await setUp();
		const second = crypto.randomUUID();
		await json(putList(anas, firstListId, 'Kupovina'));
		expect(await recordOf<List>(putList(anas, second, 'Ljekarna'))).toMatchObject({ sort: 1 });
		expect(await recordOf<List>(putList(anas, firstListId, 'Dućan'))).toMatchObject({
			name: 'Dućan',
			sort: 0
		});
		expect(await refusal(putList(anas, second, '  '))).toBe('400 name');
		expect(await refusal(putList(anas, second, 'a'.repeat(41)))).toBe('400 name');
	});

	it('has a paper and an order, and of what it is only what’s sent changes', async () => {
		const { anas, ivans } = await setUp();
		const put = (phone: Jar, body: unknown) =>
			call(`/api/lists/${firstListId}`, 'PUT', body, phone);
		// An app from before papers sends only a name, and the list gets the first free one.
		expect(await recordOf<List>(put(anas, { name: 'Lidl' }))).toMatchObject({
			color: 'yellow',
			sorting: 'added'
		});
		const other = await recordOf<List>(putList(anas, crypto.randomUUID(), 'Ljekarna'));
		expect(other.color).toBe('pink');
		// Two phones change two things about it at once: both stay, and a renaming by an older app keeps them.
		await json(put(anas, { color: 'purple' }));
		await json(put(ivans, { sorting: 'route' }));
		const both = await recordOf<List>(put(ivans, { name: 'LIDL' }));
		expect(both).toMatchObject({ name: 'LIDL', color: 'purple', sorting: 'route', sort: 0 });
		expect(await recordOf<List>(put(anas, { color: 'purple' }))).toEqual(both);
		for (const body of [
			{ color: 'red' },
			{ sorting: 'price' },
			{ color: null },
			{ colour: 'pink' }
		])
			expect(await refusal(put(anas, body)), JSON.stringify(body)).toBe('400 invalid');
		expect(
			await refusal(call(`/api/lists/${crypto.randomUUID()}`, 'PUT', { color: 'blue' }, anas))
		).toBe('400 invalid');
	});

	it('keeps the family’s own order and its place among the lists, and changes only what’s sent', async () => {
		const { anas, ivans, milk } = await withMilk();
		const second = crypto.randomUUID();
		await json(putList(anas, second, 'Ljekarna'));
		const put = (phone: Jar, body: unknown) =>
			call(`/api/lists/${firstListId}`, 'PUT', body, phone);
		const order = [crypto.randomUUID(), milk];
		expect(await recordOf<List>(put(anas, { sorting: 'custom', order }))).toMatchObject({
			sorting: 'custom',
			order,
			sort: 0
		});
		await json(call(`/api/lists/${second}`, 'PUT', { sort: 0 }, ivans));
		const moved = await recordOf<List>(put(ivans, { sort: 1 }));
		expect(moved).toMatchObject({ name: 'Kupovina', order, sort: 1 });
		expect(await recordOf<List>(put(anas, { sort: 1 }))).toEqual(moved);
		// As long as a list can be.
		const long = Array.from({ length: maxOrder }, () => crypto.randomUUID());
		expect((await recordOf<List>(put(anas, { order: long }))).order).toEqual(long);
		for (const body of [
			{ order: [milk, milk] },
			{ order: ['mlijeko'] },
			{ order: 'abc' },
			{ sort: -1 },
			{ sort: 1.5 }
		])
			expect(await refusal(put(anas, body)), JSON.stringify(body)).toBe('400 invalid');
		expect(await refusal(put(anas, { order: [...long, milk] }))).toBe('400 invalid');
	});

	it('deleted is gone for good, and nothing more goes on it', async () => {
		const { anas, ivans, milk } = await withMilk();
		expect(await recordOf<List>(remove(anas, `/api/lists/${firstListId}`))).toMatchObject({
			deleted: true
		});
		expect(await refusal(putList(ivans, firstListId, 'Kupovina'))).toBe('410 deleted');
		expect(
			await refusal(putItem(ivans, crypto.randomUUID(), { listId: firstListId, text: 'Kruh' }))
		).toBe('404 unknown_list');
		// A tick on its way when it was deleted isn't an error.
		await json(putItem(ivans, milk, { done: true }));
	});

	it('has a limit, as does their number', async () => {
		const { anas, milk } = await withMilk();
		await inObject((_instance, { storage }) => {
			storage.sql.exec(
				`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
				 INSERT INTO list_items (id, list_id, text, added_at, rev, updated_at) SELECT 'i' || i, ?, 'x', 0, 0, 0 FROM n`,
				maxItems - 1,
				firstListId
			);
			storage.sql.exec(
				`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
				 INSERT INTO lists (id, name, sort, rev, updated_at) SELECT 'l' || i, 'x', i, 0, 0 FROM n`,
				maxLists - 1
			);
		});
		expect(
			await refusal(putItem(anas, crypto.randomUUID(), { listId: firstListId, text: 'Kruh' }))
		).toBe('409 too_many_items');
		expect(await refusal(putList(anas, crypto.randomUUID(), 'Još jedan'))).toBe(
			'409 too_many_lists'
		);
		// What's there can still be ticked and renamed.
		await json(putItem(anas, milk, { done: true }));
		await json(putList(anas, firstListId, 'Dućan'));
	});
});

describe('beside the calendar', () => {
	it('an app from before lists gets none, and still catches up', async () => {
		const { anas, milk } = await withMilk();
		const old = await sync(anas, 0, '');
		expect(new Set(old.records.map(({ entity }) => entity))).toEqual(new Set(['members']));
		const now = await sync(anas);
		expect(now.records.some(({ record }) => record.id === milk)).toBe(true);
		expect(old.rev).toBe(now.rev);
		// Names it doesn't know are no reason to refuse.
		const newer = await sync(anas, 0, '&know=lists,recipes');
		expect(newer.records.map(({ entity }) => entity)).toEqual(['lists']);
	});

	it('pages never lose or repeat one', async () => {
		const { anas } = await withMilk();
		for (const text of ['Kruh', 'Jaja', 'Sir'])
			await json(putItem(anas, crypto.randomUUID(), { listId: firstListId, text }));
		const whole = await sync(anas);
		const paged = [];
		for (let since = 0; ;) {
			const page = await sync(anas, since, `&know=${know}&limit=2`);
			paged.push(...page.records);
			since = page.rev;
			if (!page.more) break;
		}
		expect(paged).toEqual(whole.records);
	});

	it('a list never moves the reminders’ alarm, and a tick costs few rows', async () => {
		const { anas, milk } = await withMilk();
		const start = Temporal.Now.plainDateISO('Europe/Zagreb').add({ days: 3 }).toString();
		await json(
			call(
				`/api/events/${crypto.randomUUID()}`,
				'PUT',
				{ kind: 'event', title: 'Zubar', startDate: start, startTime: '17:00' },
				anas
			)
		);
		const alarm = () => inObject((_instance, { storage }) => storage.getAlarm());
		const before = await alarm();
		expect(before).not.toBeNull();
		await inObject((instance) => void (instance.rowsWritten = 0));
		await json(putItem(anas, milk, { done: true }));
		expect(await inObject((instance) => instance.rowsWritten)).toBeLessThanOrEqual(6);
		expect(await alarm()).toBe(before);
	});
});
