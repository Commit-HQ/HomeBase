// New versions. The app asks for one each time it's shown (and SvelteKit every hour,
// `updated.current`); it's fetched and installed in the background and waits, so the app never changes under
// someone's thumb. It takes over in one of two moments: when the app starts and nobody has touched it yet, which
// is one reload before the first tap, or while the app is hidden, and then the app reloads into it the next time
// it's shown. Browser-only. `npm run smoke -- built --browser` checks that it arrives by the second opening at
// the latest.

/** Asks the browser for the service worker again: whether there's a new version on the server. */
export async function checkForUpdate() {
	const registration = await navigator.serviceWorker?.getRegistration();
	await registration?.update();
}

/** Lets a waiting version take over, at the start or out of sight, and reloads into it. Returns the stop. */
export function adoptUpdates() {
	if (!('serviceWorker' in navigator)) return () => {};
	const { serviceWorker } = navigator;
	// The page that loads first has no controller; one taking over later is a new version.
	const hadController = Boolean(serviceWorker.controller);
	let replaced = false;
	let touched = false;
	const onTouch = () => (touched = true);
	const letIn = async () => {
		const registration = await serviceWorker.getRegistration();
		registration?.waiting?.postMessage({ type: 'skip-waiting' });
	};
	let starting = false;
	// Left waiting from last time: in now, before anyone has touched anything.
	if (hadController) {
		starting = true;
		void letIn().catch(() => {});
		// Whatever installs later than this waits for the app to be hidden.
		setTimeout(() => (starting = false), 3000);
	}
	const onControllerChange = () => {
		if (!hadController) return;
		if (starting && !touched) location.reload();
		else replaced = true;
	};
	const onVisibilityChange = () => {
		if (document.visibilityState === 'hidden') void letIn().catch(() => {});
		else if (replaced) location.reload();
		else void checkForUpdate().catch(() => {});
	};
	const touches = ['pointerdown', 'keydown'] as const;
	for (const type of touches) addEventListener(type, onTouch, { capture: true, once: true });
	serviceWorker.addEventListener('controllerchange', onControllerChange);
	document.addEventListener('visibilitychange', onVisibilityChange);
	return () => {
		for (const type of touches) removeEventListener(type, onTouch, { capture: true });
		serviceWorker.removeEventListener('controllerchange', onControllerChange);
		document.removeEventListener('visibilitychange', onVisibilityChange);
	};
}
