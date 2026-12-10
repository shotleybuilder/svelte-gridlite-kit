import { test, expect, type Page } from "@playwright/test";
import {
  VIEWPORTS,
  THEMES,
  expectNoHorizontalScroll,
  slug,
  SCREENS_DIR,
  type Theme,
} from "../sertantai/screens";

// The fleet's screens spec: every demo route at phone and desktop width, light and
// dark, with no horizontal page scroll (the grid scrolls inside its own wrapper).
// Screenshots are for review only, written when SCREENS_DIR is set.

const ROUTES = [
  "/",
  "/wide-table",
  "/examples/minimal",
  "/examples/filtering",
  "/examples/grouping",
  "/examples/custom-cells",
  "/examples/raw-query",
  "/examples/record-panel",
  "/examples/persistence",
  "/examples/infinite-scroll",
];

/**
 * sgk's dark palette is opt-in (#43): it never follows the OS scheme. Put the
 * attribute on <html> before load, so every grid on the page is themed.
 */
async function setGridTheme(page: Page, theme: Theme) {
  await page.emulateMedia({ colorScheme: theme });
  // Chromium runs init scripts before <html> exists; set it when it appears
  await page.addInitScript((value) => {
    const set = () => {
      const html = document.documentElement;
      if (html) html.dataset.gridliteTheme = value;
      return Boolean(html);
    };
    if (!set()) {
      new MutationObserver((_, observer) => {
        if (set()) observer.disconnect();
      }).observe(document, { childList: true });
    }
  }, theme);
}

for (const viewport of VIEWPORTS) {
  for (const theme of THEMES) {
    test.describe(`${viewport.name} ${theme}`, () => {
      test.use({
        viewport: { width: viewport.width, height: viewport.height },
      });

      for (const path of ROUTES) {
        test(path, async ({ page }) => {
          const errors: string[] = [];
          page.on("pageerror", (e) => errors.push(e.message));
          await setGridTheme(page, theme);
          await page.goto(path);
          // PGLite boots in the page; wait for the grid, not just the network
          await expect(page.locator(".gridlite-table").first()).toBeVisible({
            timeout: 30_000,
          });
          await page.waitForLoadState("networkidle");
          await expectNoHorizontalScroll(page);
          expect(errors, "uncaught page errors").toEqual([]);
          if (SCREENS_DIR) {
            await page.screenshot({
              path: `${SCREENS_DIR}/sgk-${slug(path)}--${viewport.name}-${theme}.png`,
              fullPage: true,
            });
          }
        });
      }
    });
  }
}
