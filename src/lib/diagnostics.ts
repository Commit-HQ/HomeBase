// The checks /dijagnostika runs on a phone: the server answers, the real-time channel
// says hello and its ping is answered (with a session), and the time checks (docs/calendar.md). Browser-only. The app's own channel, which reconnects, is channel.svelte.ts.

import type { State } from './api.ts';
import { holidays } from './calendar/holidays.ts';
import { selfCheck, zoneSweep, type CheckResult } from './calendar/selfcheck.ts';
import type { Arrival } from './store/cache.ts';
import { today } from './time/index.ts';

/** `GET /api/state`, as worker/family.ts answers it: with `signedIn`, the server's word on this device. */
export type ServerState = State;

/** What a check found, and how long it took. */
export type Check<T> =
	{ ok: true; value: T; ms: number } | { ok: false; error: string; ms: number };

export async function checkState(): Promise<Check<ServerState>> {
	const started = performance.now();
	const ms = () => Math.round(performance.now() - started);
	try {
		const response = await fetch('/api/state', { cache: 'no-store' });
		if (!response.ok) return { ok: false, error: `HTTP ${response.status}`, ms: ms() };
		return { ok: true, value: (await response.json()) as ServerState, ms: ms() };
	} catch (error) {
		return { ok: false, error: String(error), ms: ms() };
	}
}

/** The server's hello, then how long a `ping` took to come back as `pong`. */
export interface SocketResult {
	rev: number;
	pongMs: number;
}

export function checkSocket(timeout = 5000): Promise<Check<SocketResult>> {
	const started = performance.now();
	const ms = () => Math.round(performance.now() - started);
	return new Promise((resolve) => {
		const socket = new WebSocket(
			`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/ws`
		);
		let rev: number | undefined;
		let pinged = 0;
		let done = false;
		const finish = (result: Check<SocketResult>) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			socket.close();
			resolve(result);
		};
		const timer = setTimeout(
			() => finish({ ok: false, error: rev === undefined ? 'no hello' : 'no pong', ms: ms() }),
			timeout
		);
		socket.addEventListener('message', ({ data }) => {
			if (data === 'pong' && rev !== undefined) {
				finish({
					ok: true,
					value: { rev, pongMs: Math.round(performance.now() - pinged) },
					ms: ms()
				});
				return;
			}
			try {
				const message = JSON.parse(String(data)) as { type?: string; rev?: number };
				if (message.type !== 'hello' || typeof message.rev !== 'number') return;
				rev = message.rev;
				pinged = performance.now();
				socket.send('ping');
			} catch {
				// Not a message this check knows.
			}
		});
		socket.addEventListener('error', () => finish({ ok: false, error: 'error', ms: ms() }));
		socket.addEventListener('close', ({ code }) =>
			finish({ ok: false, error: `closed (${code})`, ms: ms() })
		);
	});
}

/** How late reminders came to this device (under 60 s, ten of ten), or null before the first. */
export function lateness(arrivals: readonly Arrival[]) {
	const last = arrivals.slice(-10).map(({ due, at }) => Math.max(0, at - due));
	if (!last.length) return null;
	return {
		inTime: last.filter((ms) => ms < 60_000).length,
		count: last.length,
		worst: Math.max(...last)
	};
}

/** What "Check the time" found (docs/calendar.md). */
export interface TimeCheck {
	/** Local ↔ UTC, 2026–2036: how many instants, every `step` minutes (15 on the days the clocks change). */
	sweep: { count: number; step: number; failures: CheckResult[] };
	/** The clock changes, repeats, holidays, month grids and the quick entry (`selfCheck`). */
	results: CheckResult[];
	/** This year's holidays: how many, and the two that move with Easter. */
	holidays: {
		year: number;
		count: number;
		easter: Temporal.PlainDate;
		corpusChristi: Temporal.PlainDate;
	};
	ms: number;
}

const years = { from: 2026, to: 2036 };

/**
 * Runs the time checks on this device's Temporal (native or the polyfill), a year at a time so the page can
 * draw in between. 2026 goes every 15 minutes; how long that took decides the step for the other years, so
 * the whole sweep stays near `budget` ms on a slow phone: 15 minutes where it fits, else 30 or 60. The days
 * the clocks change, and the days after, always go every 15 minutes.
 */
export async function checkTime(budget = 2000): Promise<TimeCheck> {
	const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
	await pause();
	const started = performance.now();
	const first = zoneSweep(years.from, years.from, 15);
	const projected = (performance.now() - started) * (years.to - years.from + 1);
	const step = projected <= budget ? 15 : projected <= 2 * budget ? 30 : 60;
	let { count } = first;
	const failures = [...first.failures];
	for (let year = years.from + 1; year <= years.to; year++) {
		await pause();
		const part = zoneSweep(year, year, step);
		count += part.count;
		failures.push(...part.failures);
	}
	await pause();
	const year = today().year;
	const these = holidays(year);
	const on = (id: string) => these.find((holiday) => holiday.id === id)!.date;
	const results = selfCheck(year);
	return {
		sweep: { count, step, failures },
		results,
		holidays: {
			year,
			count: these.length,
			easter: on('easter'),
			corpusChristi: on('corpusChristi')
		},
		ms: Math.round(performance.now() - started)
	};
}
