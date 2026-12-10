// Copied verbatim from sertantai-hub devkit/e2e/screens.ts (the fleet e2e standard).
// sgk isn't a fleet app, so drift.sh doesn't check this copy: re-copy by hand when the master changes.
// Master: sertantai-hub devkit/e2e/screens.ts (copied to frontend/e2e/sertantai/).
// The design kit's page checks (devkit/e2e/README.md, "The screens spec"): each
// page at phone and desktop width, light and dark, with no horizontal scroll;
// screenshots when SCREENS_DIR is set (keep it outside the repo).
import { expect, type Page } from '@playwright/test';

export const VIEWPORTS = [
	{ name: 'phone', width: 390, height: 844 },
	{ name: 'desktop', width: 1280, height: 900 }
] as const;

export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const SCREENS_DIR = process.env.SCREENS_DIR;

/** The OS scheme and the kit's stored choice (`sertantai-theme`), before the page loads. */
export async function setTheme(page: Page, theme: Theme): Promise<void> {
	await page.emulateMedia({ colorScheme: theme });
	await page.addInitScript((value) => {
		try {
			localStorage.setItem('sertantai-theme', value);
		} catch {
			/* storage blocked: the OS scheme above still applies */
		}
	}, theme);
}

/** Fails if the page scrolls sideways (the kit's phone rule). */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
	const over = await page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
	expect(over, 'the page scrolls horizontally').toBeLessThanOrEqual(0);
}

/** `/settings/profile` → `settings-profile`, `/` → `home`. */
export function slug(path: string): string {
	return path === '/' ? 'home' : path.replace(/^\//, '').replace(/[/?#=&]+/g, '-');
}

/**
 * Opens `path`, waits for the network to settle, checks the width, and writes
 * `<SCREENS_DIR>/<slug>--<label>.png` when SCREENS_DIR is set.
 */
export async function checkPage(page: Page, path: string, label: string): Promise<void> {
	await page.goto(path);
	await page.waitForLoadState('networkidle');
	await expectNoHorizontalScroll(page);
	if (SCREENS_DIR) {
		await page.screenshot({ path: `${SCREENS_DIR}/${slug(path)}--${label}.png`, fullPage: true });
	}
}
