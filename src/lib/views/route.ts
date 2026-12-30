// The order a list's things are ticked off in (`sorting: 'route'`). In a shop that's the order they
// stand in along the family's way, so nobody has to arrange anything: every trip teaches it a little more.
//
// Things ticked one after the other on a trip are compared in pairs, "milk came before cheese". First each thing
// gets the place likeliest with all of its pairs (Bradley and Terry's model of paired comparisons), and then it's
// moved among its neighbours if the pairs agree better with that. No trip has to be complete: ten things today and
// other eight on Saturday still make one order. And a shop is messy: people go back for something, tick off five
// things at once, or share a list between two of them, and shops get rearranged. The numbers below were chosen by
// simulating such trips (route.test.ts keeps a simulation). Plain data, tested in Node.

import { thingKey, type ListItem } from '#lib/lists.ts';

const second = 1000;
/** No tick for this long ends a trip. */
const tripGap = 20 * 60 * second;
/** Ticked at least this far apart, two things surely came one after the other. Closer, the pair counts for less. */
const apart = 30 * second;
/** A thing is compared with this many after it: the near ones say where it stands. */
const reach = 4;
/** What a trip counts for beside the next one, so a rearranged shop is soon learned anew. */
const fading = 0.95;
/** Older trips than these would hardly count any more. */
const maxTrips = 40;
/** How strongly a thing seen once or twice is held near the middle. */
const caution = 0.1;
const rounds = 30;
/** A thing moves among its neighbours only when more than this much of a pair speaks for it. */
const doubt = 0.5;
const passes = 4;

export interface Route {
	/** Where a thing comes, by its `thingKey`: 0 is the first. A thing never ticked off isn't here. */
	place: ReadonlyMap<string, number>;
	/** How many trips it was learned from. */
	trips: number;
}

interface Stop {
	key: string;
	at: number;
}

/**
 * The trips in a list's ticks, newest first: one person's ticks without a long pause. A trip still going on isn't
 * among them, so the list doesn't rearrange itself in the hands of whoever is shopping.
 */
export function tripsOf(items: readonly ListItem[], now: number): Stop[][] {
	const own = new Map<string | null, Stop[]>();
	for (const { text, ticks } of items) {
		if (!ticks?.length) continue;
		const key = thingKey(text);
		for (const { at, by } of ticks) {
			const kept = own.get(by);
			if (kept) kept.push({ key, at });
			else own.set(by, [{ key, at }]);
		}
	}
	const trips: Stop[][] = [];
	for (const stops of own.values()) {
		stops.sort((a, b) => a.at - b.at);
		let from = 0;
		for (let i = 1; i <= stops.length; i++) {
			if (i < stops.length && stops[i]!.at - stops[i - 1]!.at <= tripGap) continue;
			const trip = stops.slice(from, i);
			from = i;
			if (trip.at(-1)!.at > now - tripGap) continue;
			// Ticked twice, as when it was brought back: the last time is when it was taken.
			const last = new Map(trip.map((stop) => [stop.key, stop]));
			if (last.size > 1) trips.push(trip.filter((stop) => last.get(stop.key) === stop));
		}
	}
	return trips.sort((a, b) => b.at(-1)!.at - a.at(-1)!.at).slice(0, maxTrips);
}

interface Pair {
	sooner: number;
	later: number;
	weight: number;
}

/** The likeliest place of each of `size` things: Newton's steps, each halved so that all can be made at once. */
function likeliest(size: number, pairs: readonly Pair[]) {
	const place = new Float64Array(size);
	const pull = new Float64Array(size);
	const bend = new Float64Array(size);
	for (let round = 0; round < rounds; round++) {
		place.forEach((value, i) => {
			pull[i] = -caution * value;
			bend[i] = caution;
		});
		for (const { sooner, later, weight } of pairs) {
			const surprise = 1 / (1 + Math.exp(place[later]! - place[sooner]!));
			const force = weight * surprise;
			const stiffness = force * (1 - surprise);
			pull[sooner]! -= force;
			pull[later]! += force;
			bend[sooner]! += stiffness;
			bend[later]! += stiffness;
		}
		place.forEach((value, i) => {
			place[i] = value + (0.5 * pull[i]!) / bend[i]!;
		});
	}
	return place;
}

/**
 * Moves each thing in `order` to where its own pairs agree with it best. The model lets one odd trip, on which
 * something was forgotten and gone back for, pull it far from where it usually is.
 */
function settle(order: number[], pairs: readonly Pair[]) {
	/** For each thing, how much more often it came before each of the others than after it. */
	const leads = order.map(() => new Map<number, number>());
	const count = (thing: number, other: number, lead: number) =>
		leads[thing]!.set(other, (leads[thing]!.get(other) ?? 0) + lead);
	for (const { sooner, later, weight } of pairs) {
		count(sooner, later, weight);
		count(later, sooner, -weight);
	}
	const rank = new Int32Array(order.length);
	const number = () => order.forEach((thing, i) => (rank[thing] = i));
	number();
	for (let pass = 0, moved = true; moved && pass < passes; pass++) {
		moved = false;
		for (const thing of [...order]) {
			const from = rank[thing]!;
			const others = [...leads[thing]!]
				.map(([other, lead]) => ({ at: rank[other]!, lead }))
				.sort((a, b) => a.at - b.at);
			let to = from;
			let best = doubt;
			let gain = 0;
			for (const { at, lead } of others.toReversed()) {
				if (at > from) continue;
				gain += lead;
				if (gain > best) [best, to] = [gain, at];
			}
			gain = 0;
			for (const { at, lead } of others) {
				if (at < from) continue;
				gain -= lead;
				if (gain > best) [best, to] = [gain, at];
			}
			if (to === from) continue;
			order.splice(from, 1);
			order.splice(to, 0, thing);
			number();
			moved = true;
		}
	}
	return rank;
}

/** The order learned from every tick of these things, the deleted ones' too. */
export function learnRoute(items: readonly ListItem[], now: number): Route {
	const trips = tripsOf(items, now);
	const keys = [...new Set(trips.flat().map(({ key }) => key))].sort();
	const indexOf = new Map(keys.map((key, i) => [key, i]));
	const pairs: Pair[] = [];
	trips.forEach((trip, age) => {
		const worth = fading ** age;
		trip.forEach(({ key, at }, i) => {
			for (const next of trip.slice(i + 1, i + 1 + reach)) {
				const weight = worth * Math.min(1, (next.at - at) / apart);
				if (weight > 0)
					pairs.push({ sooner: indexOf.get(key)!, later: indexOf.get(next.key)!, weight });
			}
		});
	});
	// Rounded, so that two phones, which hold the records in another order, agree on the very last digit.
	const place = likeliest(keys.length, pairs).map((value) => Math.round(value * 1e6));
	const order = keys.map((_, i) => i).sort((a, b) => place[a]! - place[b]!);
	const rank = settle(order, pairs);
	return { place: new Map(keys.map((key, i) => [key, rank[i]!])), trips: trips.length };
}
