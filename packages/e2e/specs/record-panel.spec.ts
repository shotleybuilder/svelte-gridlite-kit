import { test, expect, type Page } from "@playwright/test";

// The record panel (#65) in a real browser: what jsdom can't see. Layout beside
// and under the grid, sticky under the demo's 48px header (--gl-panel-top: 56px),
// the deep link, keyboard, the unsaved-work guard, left-view and dark.
// The demo seeds 60 open tickets in PGLite on every load, so tests are independent.

const PAGE = "/examples/record-panel";

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Ticket" });
const row = (page: Page, id: number) =>
  page
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: String(id), exact: true }) });

async function open(page: Page, query = "") {
  await page.goto(PAGE + query);
  await expect(page.getByRole("table")).toBeVisible({ timeout: 30_000 });
}

test.describe("record panel", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("a deep link opens the ticket; its row is current", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await open(page, "?ticket=3");
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole("heading")).toHaveText(/ #3$/);
    await expect(row(page, 3)).toHaveAttribute("aria-current", "true");
    await expect(page.locator('[aria-current="true"]')).toHaveCount(1);
    // The deep link survives loading (SIF's report: it was dropped first)
    await expect(page).toHaveURL(/ticket=3/);
    expect(errors).toEqual([]);
  });

  test("sits beside the grid and sticks under the app header", async ({
    page,
  }) => {
    await open(page, "?ticket=3");
    const main = (await page.locator(".gridlite-main").boundingBox())!;
    const side = (await panel(page).boundingBox())!;
    expect(side.x).toBeGreaterThanOrEqual(main.x + main.width);
    expect(side.width / (main.width + side.width)).toBeGreaterThan(0.3);

    await page.mouse.wheel(0, 600);
    await expect
      .poll(async () => Math.round((await panel(page).boundingBox())!.y))
      .toBe(56);
  });

  test("stacks under the grid when the grid is narrow", async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 900 });
    await open(page, "?ticket=3");
    const main = (await page.locator(".gridlite-main").boundingBox())!;
    const side = (await panel(page).boundingBox())!;
    expect(side.y).toBeGreaterThanOrEqual(main.y + main.height - 1);
    expect(Math.abs(side.width - main.width)).toBeLessThan(2);
  });

  test("keyboard: Enter opens, Alt+arrows move, Escape closes back to the row", async ({
    page,
  }) => {
    await open(page);
    await expect(panel(page)).toHaveCount(0);
    const cell = row(page, 2).getByRole("cell").first();
    await cell.focus();
    await page.keyboard.press("Enter");
    await expect(panel(page)).toBeFocused();
    await expect(page).toHaveURL(/ticket=2/);

    await page.keyboard.press("Alt+ArrowDown");
    await expect(panel(page).getByRole("heading")).toContainText("#3");
    await expect(page).toHaveURL(/ticket=3/);

    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(row(page, 3).getByRole("cell").first()).toBeFocused();
    await expect(page).not.toHaveURL(/ticket=/);
  });

  test("the unsaved-note guard keeps the ticket unless confirmed", async ({
    page,
  }) => {
    await open(page, "?ticket=3");
    await panel(page).getByLabel("Resolution note").fill("half written");

    page.once("dialog", (d) => d.dismiss());
    await row(page, 7).click();
    await expect(panel(page).getByRole("heading")).toContainText("#3");

    page.once("dialog", (d) => d.accept());
    await row(page, 7).click();
    await expect(panel(page).getByRole("heading")).toContainText("#7");
  });

  test("resolving takes the ticket out of the queue; the panel keeps it and says so", async ({
    page,
  }) => {
    await open(page, "?ticket=3");
    await panel(page).getByLabel("Resolution note").fill("fixed");
    await panel(page).getByRole("button", { name: "Resolve" }).click();
    await expect(panel(page).getByRole("status")).toHaveText(/left the queue/);
    await expect(row(page, 3)).toHaveCount(0);
    await expect(page.getByText(/left-view 3/)).toBeVisible();
  });

  test("dark palette reaches the panel", async ({ page }) => {
    await open(page, "?ticket=3");
    await page.getByLabel("Dark").check();
    const bg = await panel(page).evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    // --gl-bg in the dark palette is #1a1b1e
    expect(bg).toBe("rgb(26, 27, 30)");
  });
});
