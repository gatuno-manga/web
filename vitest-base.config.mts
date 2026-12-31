import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		// Vitest would pick the Node build, which does not run in a browser.
		alias: { fflate: 'fflate/browser' },
		// Many tests wait for real time, and one page per core delays them.
		maxWorkers: 3,
	},
});
