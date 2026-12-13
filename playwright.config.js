import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
	use: { trace: 'retain-on-failure' },
	testDir: './test/browser',
	fullyParallel: true,
	workers: 2,
	projects: [
		{ name: 'chromium', use: { ...devices['Desktop Chrome'] } },
		{ name: 'firefox', use: { ...devices['Desktop Firefox'] } },
		{ name: 'webkit', use: { ...devices['Desktop Safari'] } },
	],
});
