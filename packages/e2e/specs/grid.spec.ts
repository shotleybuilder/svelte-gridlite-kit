import { test, expect, type Page, type Locator } from "@playwright/test";

// The grid's features in a real browser, on the main demo (every feature on):
// filtering, the cell menu, global search, sorting, grouping, the column menu,
// resizing, keyboard navigation and pagination. The demo seeds 60 employees in
// an in-memory PGLite on every load, so tests are independent.

const COLS = {
  id: 0,
  name: 1,
  department: 3,
  salary: 5,
  hireDate: 6,
  skills: 10,
};

async function open(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("table")).toBeVisible({ timeout: 30_000 });
  await expect(bodyRows(page).first()).toBeVisible();
}

const bodyRows = (page: Page) =>
  page.getByRole("table").getByRole("rowgroup").nth(1).getByRole("row");

const status = (page: Page) => page.getByText(/^Page \d+ of \d+/);

async function columnTexts(page: Page, col: number): Promise<string[]> {
  return bodyRows(page).evaluateAll(
    (rows, i) =>
      rows.map(
        (r) =>
          (r.children[i] as HTMLElement | undefined)?.innerText.trim() ?? "",
      ),
    col,
  );
}

/** "Filter", or "Filter 1" once a filter is active */
const filterButton = (page: Page) =>
  page.getByRole("button", { name: /^Filter( \d+)?$/ });

function columnMenu(page: Page, column: string): Locator {
  return page.getByRole("button", { name: `${column} column options` });
}

test.use({ viewport: { width: 1280, height: 900 } });

test.describe("filtering", () => {
  test("a condition built in the filter bar narrows the rows", async ({
    page,
  }) => {
    await open(page);
    await expect(status(page)).toContainText("(60 rows)");

    await filterButton(page).click();
    await page.getByRole("button", { name: "Add condition" }).click();
    await page.getByRole("button", { name: "Select field..." }).click();
    await page.getByRole("button", { name: "Department", exact: true }).click();
    await page.getByRole("textbox", { name: "Value" }).fill("Engineering");

    await expect(status(page)).not.toContainText("(60 rows)");
    const depts = await columnTexts(page, COLS.department);
    expect(depts.length).toBeGreaterThan(0);
    expect(new Set(depts)).toEqual(new Set(["Engineering"]));
  });

  test("the cell menu filters by and excludes a value", async ({ page }) => {
    await open(page);
    const cell = bodyRows(page).first().getByRole("cell").nth(COLS.department);
    const value = (await cell.innerText()).trim();

    await cell.click({ button: "right" });
    await page.getByRole("menuitem", { name: `Filter by "${value}"` }).click();
    await expect
      .poll(async () => new Set(await columnTexts(page, COLS.department)))
      .toEqual(new Set([value]));

    // Replace it with an exclusion: open the menu on a cell of the filtered grid
    // Filtering from a cell opens the filter panel and says so
    await expect(filterButton(page)).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("button", { name: "Clear all" }).click();
    await expect(status(page)).toContainText("(60 rows)");
    await bodyRows(page)
      .first()
      .getByRole("cell")
      .nth(COLS.department)
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: `Exclude "${value}"` }).click();
    await expect
      .poll(async () =>
        (await columnTexts(page, COLS.department)).includes(value),
      )
      .toBe(false);
  });

  test("Shift+F10 opens the cell menu from the keyboard", async ({ page }) => {
    await open(page);
    const cell = bodyRows(page).first().getByRole("cell").nth(COLS.department);
    await cell.focus();
    await page.keyboard.press("Shift+F10");
    const menu = page.getByRole("menu", { name: "Filter by Department" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(cell).toBeFocused();
  });

  test("global search matches across columns", async ({ page }) => {
    await open(page);
    await page
      .getByRole("textbox", { name: "Search all columns..." })
      .fill("alice");
    await expect(status(page)).not.toContainText("(60 rows)");
    const names = await columnTexts(page, COLS.name);
    for (const row of await bodyRows(page).allInnerTexts()) {
      expect(row.toLowerCase()).toContain("alice");
    }
    expect(names.length).toBeLessThan(10);
  });
});

test.describe("sorting and grouping", () => {
  test("the column menu sorts descending and the header says so", async ({
    page,
  }) => {
    await open(page);
    await columnMenu(page, "Salary").click();
    await page.getByRole("menuitemradio", { name: "Sort Z → A" }).click();

    await expect(
      page.getByRole("columnheader", { name: /^Salary/ }),
    ).toHaveAttribute("aria-sort", "descending");
    await expect
      .poll(async () => {
        const v = (await columnTexts(page, COLS.salary)).map(Number);
        return v.every((x, i) => i === 0 || v[i - 1] >= x) && v.length === 10;
      })
      .toBe(true);
  });

  test("group by a column, then expand a group", async ({ page }) => {
    await open(page);
    await columnMenu(page, "Department").click();
    await page.getByRole("menuitem", { name: "Group by this field" }).click();

    // Group headers stay table rows; each has a real toggle button
    const groups = page.locator("tr.gridlite-group-row");
    await expect(groups.first()).toBeVisible();
    await expect(groups.first()).not.toHaveAttribute("role");
    const toggle = groups.first().getByRole("button");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    const count = Number(
      await groups.first().locator(".gridlite-group-count").innerText(),
    );
    expect(count).toBeGreaterThan(0);

    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("tr.gridlite-group-child")).toHaveCount(count);
  });
});

test.describe("columns", () => {
  test("hide a column from its menu", async ({ page }) => {
    await open(page);
    await columnMenu(page, "Email").click();
    await page.getByRole("menuitem", { name: "Hide field" }).click();
    await expect(
      page.getByRole("columnheader", { name: /^Email/ }),
    ).toHaveCount(0);
  });

  test("move a column right from its menu", async ({ page }) => {
    await open(page);
    await columnMenu(page, "Name").click();
    await page.getByRole("menuitem", { name: "Move right" }).click();
    const headers = await page
      .getByRole("columnheader")
      .evaluateAll((hs) => hs.map((h) => h.textContent?.trim().split(/\s/)[0]));
    expect(headers.slice(0, 3)).toEqual(["ID", "Email", "Name"]);
  });

  test("rename a column from its menu", async ({ page }) => {
    await open(page);
    await columnMenu(page, "Title").click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Job title");
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("columnheader", { name: /^Job title/ }),
    ).toBeVisible();
  });

  test("resize a column with the keyboard and the mouse", async ({ page }) => {
    await open(page);
    const header = page.getByRole("columnheader", { name: /^Name/ });
    const handle = page.getByRole("separator", { name: "Resize Name column" });
    const width = async () => (await header.boundingBox())!.width;

    const before = await width();
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect.poll(width).toBeGreaterThan(before + 5);

    const mid = await width();
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect.poll(width).toBeGreaterThan(mid + 40);
  });

  test("arrow keys move between cells", async ({ page }) => {
    await open(page);
    const first = bodyRows(page).first().getByRole("cell").first();
    await first.focus();
    await page.keyboard.press("ArrowRight");
    await expect(bodyRows(page).first().getByRole("cell").nth(1)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(bodyRows(page).nth(1).getByRole("cell").nth(1)).toBeFocused();
  });
});

test.describe("pagination and cells", () => {
  test("next page and page size", async ({ page }) => {
    await open(page);
    await expect(status(page)).toHaveText(/Page 1 of 6/);
    await page.getByRole("button", { name: "Next" }).click();
    await expect(status(page)).toHaveText(/Page 2 of 6/);
    expect((await columnTexts(page, COLS.id))[0]).toBe("11");

    await page
      .getByRole("combobox", { name: "Rows per page" })
      .selectOption({ index: 1 });
    await expect(status(page)).toHaveText(/Page 1 of 3/);
    await expect(bodyRows(page)).toHaveCount(25);
  });

  test("date and JSON cells are readable without a formatter", async ({
    page,
  }) => {
    await open(page);
    const row = bodyRows(page).first();
    await expect(row.getByRole("cell").nth(COLS.hireDate)).toHaveText(
      /^\d{4}-\d{2}-\d{2}$/,
    );
    await expect(row.getByRole("cell").nth(COLS.skills)).not.toHaveText(
      /object Object/,
    );
  });

  test("row detail opens on click and Escape returns focus to the row", async ({
    page,
  }) => {
    await open(page);
    const cell = bodyRows(page).nth(2).getByRole("cell").first();
    await cell.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(cell).toBeFocused();
  });
});
