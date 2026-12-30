// What's learned from ticks: first what each trip must teach, exactly, and then a simulation of a year of messy
// shopping, which the numbers in route.ts were chosen with.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ListItem, Tick } from '#lib/lists.ts';
import { learnRoute, tripsOf } from './route.ts';

const second = 1000;
const minute = 60 * second;
const day = 24 * 60 * minute;
const now = 1000 * day;

const thing = (text: string, ticks: Tick[], more: Partial<ListItem> = {}): ListItem => ({
	id: text,
	listId: 'shop',
	text,
	addedAt: 0,
	addedBy: null,
	doneAt: null,
	doneBy: null,
	ticks,
	rev: 1,
	updatedAt: 0,
	updatedBy: null,
	deleted: false,
	...more
});

/** Things with the ticks of these trips: each from its start, a minute between ticks unless told otherwise. */
function ticked(
	...trips: Array<{ at: number; things: string[]; by?: string; every?: number }>
): ListItem[] {
	const ticks = new Map<string, Tick[]>();
	for (const { at, things, by = 'ivan', every = minute } of trips)
		things.forEach((text, i) => {
			ticks.set(text, [...(ticks.get(text) ?? []), { at: at + i * every, by }]);
		});
	return [...ticks].map(([text, own]) => thing(text, own));
}

/** The things in the order learned. */
const learned = (items: ListItem[], at = now) =>
	[...learnRoute(items, at).place].sort(([, a], [, b]) => a - b).map(([key]) => key);

const abc = ['aa', 'bb', 'cc', 'dd', 'ee', 'ff', 'gg', 'hh'];

describe('trips to the shop', () => {
	it('are one person’s ticks without a long pause, the newest first', () => {
		const items = ticked(
			{ at: now - 3 * day, things: ['aa', 'bb'] },
			{ at: now - 3 * day + 30 * minute, things: ['cc', 'dd'] },
			{ at: now - 3 * day, things: ['ee', 'ff'], by: 'ana' },
			{ at: now - day, things: ['bb', 'aa'] }
		);
		expect(tripsOf(items, now).map((trip) => trip.map(({ key }) => key).join())).toEqual([
			'bb,aa',
			'cc,dd',
			'aa,bb',
			'ee,ff'
		]);
	});

	it('don’t count while they last, so the list stays still in the shop', () => {
		const items = ticked({ at: now - 10 * minute, things: ['aa', 'bb', 'cc'] });
		expect(tripsOf(items, now)).toEqual([]);
		expect(tripsOf(items, now + 30 * minute)).toHaveLength(1);
	});

	it('are of two things at least, and one ticked twice was taken the last time', () => {
		expect(tripsOf(ticked({ at: now - day, things: ['aa'] }), now)).toEqual([]);
		const twice = ticked({ at: now - day, things: ['aa', 'bb'] });
		twice[0]!.ticks.push({ at: now - day + 5 * minute, by: 'ivan' });
		expect(tripsOf(twice, now)[0]!.map(({ key }) => key)).toEqual(['bb', 'aa']);
	});

	it('are the same for "2 mlijeka" as for "Mlijeko"', () => {
		const items = ticked(
			{ at: now - 2 * day, things: ['Mlijeko', 'Kruh'] },
			{ at: now - day, things: ['2 mlijeka', 'kruh'] }
		);
		expect(learnRoute(items, now).place.size).toBe(2);
	});
});

describe('the order learned', () => {
	it('is empty without ticks, and from records older than ticks', () => {
		expect(learnRoute([thing('aa', [])], now)).toEqual({ place: new Map(), trips: 0 });
		const old = { ...thing('aa', []), ticks: undefined } as unknown as ListItem;
		expect(learnRoute([old], now).trips).toBe(0);
	});

	it('after one trip is that trip, however long', () => {
		fc.assert(
			fc.property(
				fc.integer({ min: 2, max: 70 }),
				fc.integer({ min: 30, max: 900 }),
				(n, every) => {
					const things = Array.from({ length: n }, (_, i) => `x${String(i).padStart(2, '0')}`);
					const items = ticked({ at: now - 2 * day, things, every: every * second });
					expect(learned(items.toReversed())).toEqual(things);
				}
			),
			{ numRuns: 200 }
		);
	});

	it('joins trips that had only some things in common', () => {
		const items = ticked(
			{ at: now - 3 * day, things: ['aa', 'cc', 'ee'] },
			{ at: now - 2 * day, things: ['bb', 'cc', 'dd'] },
			{ at: now - day, things: ['aa', 'bb'] },
			{ at: now - day / 2, things: ['dd', 'ee'] }
		);
		expect(learned(items)).toEqual(['aa', 'bb', 'cc', 'dd', 'ee']);
	});

	it('hardly minds what was ticked off all at once, at the till or at home', () => {
		const items = ticked(
			{ at: now - 4 * day, things: abc },
			{ at: now - 3 * day, things: abc.toReversed(), every: second },
			{ at: now - 2 * day, things: abc.toReversed(), every: second / 2 },
			{ at: now - day, things: abc.toReversed(), every: 0 }
		);
		expect(learned(items)).toEqual(abc);
	});

	it('forgives a trip back for something forgotten', () => {
		const items = ticked(
			{ at: now - 4 * day, things: abc },
			{ at: now - 3 * day, things: ['bb', 'cc', 'dd', 'ee', 'ff', 'gg', 'hh', 'aa'] },
			{ at: now - 2 * day, things: abc }
		);
		expect(learned(items)).toEqual(abc);
	});

	it('follows a shop that was rearranged', () => {
		const before = Array.from({ length: 10 }, (_, i) => ({
			at: now - (60 - i) * day,
			things: abc
		}));
		const after = Array.from({ length: 10 }, (_, i) => ({
			at: now - (20 - i) * day,
			things: abc.toReversed()
		}));
		// A thing keeps its last ten ticks, so ten trips replace what was known.
		const items = ticked(...before, ...after).map((item) => ({
			...item,
			ticks: item.ticks.slice(-10)
		}));
		expect(learned(items)).toEqual(abc.toReversed());
	});

	it('counts deleted things, and doesn’t depend on the order they come in', () => {
		const items = ticked(
			{ at: now - 3 * day, things: abc },
			{ at: now - 2 * day, things: ['cc', 'aa', 'hh'] }
		).map((item, i) => ({ ...item, deleted: i % 2 === 0 }));
		expect(learned(items)).toHaveLength(abc.length);
		expect(learned(items.toReversed())).toEqual(learned(items));
	});
});

describe('a year of shopping', () => {
	/** Repeatable random numbers (mulberry32). */
	function randomFrom(seed: number) {
		let state = seed;
		return () => {
			state = (state + 0x6d2b79f5) | 0;
			let t = Math.imul(state ^ (state >>> 15), state | 1);
			t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
			return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
		};
	}

	/**
	 * Families with 60 things they buy, some often and some rarely, 6 to 23 at a time, in a shop where each stands
	 * somewhere along the way. They walk it, but go back for some, tick off a few at once, now and then everything
	 * at the till, and something at home before they go. Returns how many pairs of the next list, in %, would be the
	 * wrong way round after each of `after` trips.
	 */
	function wrongAfter(after: number[], families = 24) {
		const wrong = after.map(() => ({ pairs: 0, wrong: 0 }));
		for (let seed = 1; seed <= families; seed++) {
			const random = randomFrom(seed);
			const stands = Array.from({ length: 60 }, random);
			const items = stands.map((_, i) => thing(`x${i}`, []));
			for (let trip = 0; trip <= Math.max(...after); trip++) {
				const start = now - (400 - trip * 4) * day;
				const list = stands.map((_, i) => i).filter((i) => random() < 1.6 / (i + 4) ** 0.75);
				const measured = wrong[after.indexOf(trip)];
				if (measured) {
					const { place } = learnRoute(items, start);
					const known = list.filter((i) => place.has(`x${i}`));
					for (const a of known)
						for (const b of known) {
							if (stands[a]! >= stands[b]!) continue;
							measured.pairs++;
							if (place.get(`x${a}`)! > place.get(`x${b}`)!) measured.wrong++;
						}
				}
				const taken = list
					.map((i) => ({
						i,
						// A few are remembered only later on the way.
						along:
							random() < 0.07 ? Math.min(1, stands[i]! + random()) : stands[i]! + random() * 0.04
					}))
					.sort((a, b) => a.along - b.along);
				const atTill = random() < 0.1;
				let waiting: number[] = [];
				taken.forEach(({ i, along }, k) => {
					if (random() < 0.02) {
						items[i]!.ticks.push({ at: start - 40 * minute, by: 'ivan' });
						return;
					}
					waiting.push(i);
					const last = k === taken.length - 1;
					if (!last && (atTill || (random() < 0.35 && waiting.length < 4))) return;
					waiting.forEach((own, n) =>
						items[own]!.ticks.push({
							at: Math.round(start + (atTill ? 1 : along) * 25 * minute + n * 1.5 * second),
							by: 'ivan'
						})
					);
					waiting = [];
				});
				for (const item of items) item.ticks = item.ticks.slice(-10);
			}
		}
		return wrong.map(({ pairs, wrong }) => (100 * wrong) / pairs);
	}

	it('brings the list ever closer to the way through the shop', () => {
		const [three, ten, forty] = wrongAfter([3, 10, 40]);
		// Unordered, half of all pairs would be wrong.
		expect(three!).toBeLessThan(16);
		expect(ten!).toBeLessThan(11);
		expect(forty!).toBeLessThan(7);
		expect(forty!).toBeLessThan(ten!);
	}, 20_000);
});
