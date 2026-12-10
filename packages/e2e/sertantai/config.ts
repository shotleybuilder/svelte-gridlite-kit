// Copied verbatim from sertantai-hub devkit/e2e/config.ts (the fleet e2e standard).
// sgk isn't a fleet app, so drift.sh doesn't check this copy: re-copy by hand when the master changes.
// Master: sertantai-hub devkit/e2e/config.ts (copied to frontend/e2e/sertantai/).
// The fleet's Playwright config (devkit/e2e/README.md). An app's playwright.config.ts:
//   import { sertantaiConfig } from './e2e/sertantai/config';
//   export default sertantaiConfig({ port: 5180 });
// Env:
//   PW_BROWSER          firefox (default) | chromium
//   PW_EXECUTABLE_PATH  a browser binary instead of Playwright's own (escape hatch only)
//   PLAYWRIGHT_BASE_URL the app's frontend (default http://localhost:<port>)
import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';

export type Browser = 'firefox' | 'chromium';

/** The browser a run uses: Firefox unless PW_BROWSER=chromium. */
export function browserName(env: Record<string, string | undefined> = process.env): Browser {
	return env.PW_BROWSER === 'chromium' ? 'chromium' : 'firefox';
}

export interface SertantaiConfigOptions extends PlaywrightTestConfig {
	/** The app's dev frontend port: the default baseURL. */
	port: number;
}

/**
 * The shared config. Anything else given is the app's own and wins, except
 * `use`, which is merged over the shared one.
 */
export function sertantaiConfig({ port, use, ...own }: SertantaiConfigOptions) {
	const browser = browserName();
	const executablePath = process.env.PW_EXECUTABLE_PATH;
	const device = browser === 'chromium' ? devices['Desktop Chrome'] : devices['Desktop Firefox'];
	return defineConfig({
		testDir: './e2e',
		fullyParallel: false,
		workers: 1,
		forbidOnly: !!process.env.CI,
		retries: process.env.CI ? 2 : 0,
		reporter: [['list'], ['html', { open: 'never' }]],
		timeout: 60_000,
		...own,
		use: {
			baseURL: process.env.PLAYWRIGHT_BASE_URL || `http://localhost:${port}`,
			trace: 'retain-on-failure',
			screenshot: 'only-on-failure',
			...use
		},
		projects: [
			{
				name: browser,
				use: { ...device, ...(executablePath ? { launchOptions: { executablePath } } : {}) }
			}
		]
	});
}
