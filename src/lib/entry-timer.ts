// How long the quick entry takes on this device (from tapping + to saved, a median under 5 s in
// 10 tries): the last 10 times, kept in localStorage, for /dijagnostika. Nothing leaves the device.

const key = 'homebase:entry-ms';
const kept = 10;

/** The middle value, or the mean of the two middle ones; null for none. */
export function median(values: readonly number[]): number | null {
	if (!values.length) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** The last 10 times, oldest first. */
export function entryTimes(): number[] {
	try {
		const list: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
		return Array.isArray(list) ? list.filter((ms): ms is number => typeof ms === 'number') : [];
	} catch {
		return [];
	}
}

export function recordEntry(ms: number) {
	try {
		localStorage.setItem(key, JSON.stringify([...entryTimes(), Math.round(ms)].slice(-kept)));
	} catch {
		// Private browsing without storage: nothing to show later.
	}
}
