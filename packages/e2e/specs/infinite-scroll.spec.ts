import { test, expect, type Page } from "@playwright/test";

// Infinite scroll (#64) on /examples/infinite-scroll: 100,000 orders in an
// in-memory PGLite behind one scrollbar, with only the rows near the viewport
// fetched and rendered.

const PAGE = "/examples/infinite-scroll";
const TOTAL = 100_000;

const table = (page: Page) => page.getByRole("table");
const wrap = (page: Page) => page.locator(".gridlite-scroll-wrap");
/** Rendered data rows (loaded or placeholder), not spacers */
const domRows = (page: Page) => page.locator("tbody tr[data-index]");
const row = (page: Page, id: number) =>
  page.locator("tbody tr[data-index]").filter({
    has: page.locator("td:first-child", { hasText: new RegExp(`^${id}$`) }),
  });

async function open(page: Page) {
  await page.goto(PAGE);
  await expect(table(page)).toBeVisible({ timeout: 60_000 });
  await expect(row(page, 1)).toBeVisible({ timeout: 30_000 });
}

async function scrollTo(page: Page, top: number) {
  await wrap(page).evaluate((el, t) => {
    el.scrollTop = t;
  }, top);
}

test.use({ viewport: { width: 1280, height: 900 } });

test("the scrollbar spans every row while few are rendered", async ({
  page,
}) => {
  await open(page);
  await expect(table(page)).toHaveAttribute("aria-rowcount", String(TOTAL + 1));
  const { scrollHeight, clientHeight } = await wrap(page).evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(clientHeight).toBeLessThan(900);
  expect(scrollHeight).toBeGreaterThan(TOTAL * 20);
  expect(await domRows(page).count()).toBeLessThan(300);
});

test("scrolling to the bottom shows the last row, with few rows rendered", async ({
  page,
}) => {
  await open(page);
  for (const fraction of [0.25, 0.5, 0.75]) {
    const h = await wrap(page).evaluate((el) => el.scrollHeight);
    await scrollTo(page, h * fraction);
    await expect(domRows(page).first()).toBeVisible();
    expect(await domRows(page).count()).toBeLessThan(300);
  }
  await scrollTo(page, 1e9);
  await expect(row(page, TOTAL)).toBeVisible({ timeout: 10_000 });
  await expect(row(page, TOTAL)).toHaveAttribute(
    "aria-rowindex",
    String(TOTAL + 1),
  );
  expect(await domRows(page).count()).toBeLessThan(300);
});

test("keyboard: PageDown, Ctrl+End and ArrowUp move focus through unloaded rows", async ({
  page,
}) => {
  await open(page);
  const first = row(page, 1).getByRole("cell").first();
  await first.focus();
  await page.keyboard.press("PageDown");
  const afterPage = page.locator("td:focus");
  await expect(afterPage).toBeVisible();
  const paged = Number(
    await afterPage.evaluate((td) => td.parentElement!.dataset.index),
  );
  expect(paged).toBeGreaterThan(5);

  await page.keyboard.press("ControlOrMeta+End");
  await expect(row(page, TOTAL).getByRole("cell").first()).toBeFocused({
    timeout: 10_000,
  });
  await page.keyboard.press("ArrowUp");
  await expect(
    row(page, TOTAL - 1)
      .getByRole("cell")
      .first(),
  ).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Home");
  await expect(row(page, 1).getByRole("cell").first()).toBeFocused({
    timeout: 10_000,
  });
});

test("the focused row stays focused when it's scrolled far away", async ({
  page,
}) => {
  await open(page);
  const cell = row(page, 3).getByRole("cell").nth(1);
  await cell.focus();
  await scrollTo(page, 2_000_000);
  await expect(domRows(page).first()).toBeVisible();
  await page.waitForTimeout(500); // blocks settle and arrive
  await expect(cell).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, 4).getByRole("cell").nth(1)).toBeFocused();
});

test("columns keep their widths while scrolling", async ({ page }) => {
  await open(page);
  const widths = () =>
    page
      .getByRole("columnheader")
      .evaluateAll((hs) =>
        hs.map((h) => Math.round(h.getBoundingClientRect().width)),
      );
  const before = await widths();
  await scrollTo(page, 1_500_000);
  await page.waitForTimeout(500);
  expect(await widths()).toEqual(before);
});

test("live edits update the rows on screen and the row count", async ({
  page,
}) => {
  await open(page);
  const amount = row(page, 1).getByRole("cell").nth(3);
  const before = await amount.innerText();
  await page.getByRole("button", { name: "Add 1 to order 1" }).click();
  await expect(amount).not.toHaveText(before);

  await page.getByRole("button", { name: "Add an order" }).click();
  await expect(table(page)).toHaveAttribute("aria-rowcount", String(TOTAL + 2));
  await page.getByRole("button", { name: "Delete the last order" }).click();
  await expect(table(page)).toHaveAttribute("aria-rowcount", String(TOTAL + 1));
});

test("sorting resets to the top with a stable order across blocks", async ({
  page,
}) => {
  await open(page);
  await scrollTo(page, 500_000);
  await page.getByRole("button", { name: "Status column options" }).click();
  await page.getByRole("menuitemradio", { name: "Sort A → Z" }).click();
  await expect.poll(() => wrap(page).evaluate((el) => el.scrollTop)).toBe(0);
  // 'open' sorts first; ties broken by id, so the first rows are 4, 8, 12, ...
  await expect(domRows(page).first().getByRole("cell").first()).toHaveText("4");
  await expect(domRows(page).nth(1).getByRole("cell").first()).toHaveText("8");
});

test("the open record survives scrolling its row away, and next crosses blocks", async ({
  page,
}) => {
  await open(page);
  // Row 99 is the last of the first block: bring it into the window first
  await wrap(page).evaluate((el, total) => {
    el.scrollTop = (el.scrollHeight / total) * 90;
  }, TOTAL);
  await row(page, 99).getByRole("cell").first().click();
  const panel = page.getByRole("complementary");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("99");
  await scrollTo(page, 2_000_000);
  await page.waitForTimeout(500);
  await expect(panel).toContainText("99");
  await panel.getByRole("button", { name: /next/i }).click();
  await expect(panel).toContainText("100");
  await panel.getByRole("button", { name: /next/i }).click();
  await expect(panel).toContainText("101");
  await expect(row(page, 101)).toHaveAttribute("aria-current", "true");
});
