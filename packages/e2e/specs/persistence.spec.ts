import { test, expect, type Page } from "@playwright/test";

// The column layout survives a reload: GridLite saves it through the PGLite
// adapter into _gridlite_* tables, here in an IndexedDB-backed database. Each
// test gets a fresh browser context, so a fresh IndexedDB.

const PAGE = "/examples/persistence";

async function open(page: Page) {
  await page.goto(PAGE);
  await expect(page.getByRole("table")).toBeVisible({ timeout: 30_000 });
}

const headers = (page: Page) =>
  page
    .getByRole("columnheader")
    .evaluateAll((hs) => hs.map((h) => h.textContent?.trim().split(/\s/)[0]));

const menu = (page: Page, column: string) =>
  page.getByRole("button", { name: `${column} column options` });

/** GridLite debounces saves (300ms); a reload doesn't flush a pending one. */
const settleSave = (page: Page) => page.waitForTimeout(1000);

test.use({ viewport: { width: 1280, height: 900 } });

test("hidden, moved, renamed and resized columns come back after a reload", async ({
  page,
}) => {
  await open(page);
  expect(await headers(page)).toEqual([
    "id",
    "name",
    "owner",
    "status",
    "budget",
  ]);

  await menu(page, "owner").click();
  await page.getByRole("menuitem", { name: "Hide field" }).click();

  await menu(page, "name").click();
  await page.getByRole("menuitem", { name: "Move right" }).click();

  await menu(page, "status").click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("State");
  await page.keyboard.press("Enter");

  const budget = page.getByRole("columnheader", { name: /^budget/ });
  const before = (await budget.boundingBox())!.width;
  await page.getByRole("separator", { name: "Resize budget column" }).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await expect
    .poll(async () => (await budget.boundingBox())!.width)
    .toBeGreaterThan(before + 20);
  const widened = Math.round((await budget.boundingBox())!.width);

  const expected = ["id", "State", "name", "budget"];
  expect(await headers(page)).toEqual(expected);

  await settleSave(page);
  await page.reload();
  await expect(page.getByRole("table")).toBeVisible({ timeout: 30_000 });

  await expect.poll(() => headers(page)).toEqual(expected);
  const after = Math.round(
    (await page.getByRole("columnheader", { name: /^budget/ }).boundingBox())!
      .width,
  );
  expect(Math.abs(after - widened)).toBeLessThanOrEqual(1);
});
