// A Vitest environment that is Node with the client's transforms: Svelte compiles runes as a browser runs them,
// where effects run (vite.config.ts, project `app-client`). No DOM: the store needs none.

/** @type {import('vitest/environments').Environment} */
export default {
	name: 'client',
	viteEnvironment: 'client',
	setup() {
		return { teardown() {} };
	}
};
