// How long the real-time channel waits before connecting again: twice as long after every
// failure, 1 s, 2 s, 4 s … up to 30 s, and a random half of that on top of the other half, so phones that lost
// the server together don't all knock again at the same moment.

export function backoff(attempt: number, random = Math.random, base = 1000, cap = 30_000) {
	const ceiling = Math.min(cap, base * 2 ** Math.max(0, attempt));
	return Math.round(ceiling / 2 + (random() * ceiling) / 2);
}
