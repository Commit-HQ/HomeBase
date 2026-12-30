// The `app-polyfill` test project (vite.config.ts): the same time and calendar tests on `temporal-polyfill`, as an
// iPhone before iOS 27.3 runs them. Only `temporal-polyfill/implementation` is the polyfill itself: the package's
// main entry and `/global` hand back the native Temporal wherever there is one, as in Node 26, and a test
// written that way would quietly test native Temporal again (docs/calendar.md). The modules under test
// read `Temporal` only when called, so swapping the global here, before they run, is enough.

import { Temporal as Polyfill } from 'temporal-polyfill/implementation';

const native = globalThis.Temporal;
/** Native Temporal, kept for the tests that compare against it directly. */
(globalThis as { nativeTemporal?: typeof Temporal }).nativeTemporal = native;
globalThis.Temporal = Polyfill as unknown as typeof Temporal;
if (globalThis.Temporal.PlainDate === native.PlainDate)
	throw new Error('The polyfill did not replace native Temporal');
