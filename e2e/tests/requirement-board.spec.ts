import { execSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";

/*
 * The requirement board (TASK-086, ADR-0030) generated from this repository and opened from
 * disk the way a person double-clicks it: no server, real requirement files and task table.
 */

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
let pageUrl = "";

test.beforeAll(() => {
  execSync("pnpm req:board", { cwd: ROOT, stdio: "pipe" });
  pageUrl = pathToFileURL(`${ROOT}reports/requirements-board.html`).href;
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

test.describe("requirement board (TASK-086)", () => {
  test("filters, searches and opens one requirement with its links", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(pageUrl);
    await expect(page.getByRole("heading", { level: 1, name: "需求看板" })).toBeVisible();
    const total = Number(await page.locator("#total").textContent());
    expect(total).toBeGreaterThan(30);

    await page.getByRole("group", { name: "模块" }).getByRole("button", { name: /^M2/ }).click();
    await expect(page.locator("tr.row")).not.toHaveCount(0);
    for (const id of await page
      .locator("tr.row")
      .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-id")))) {
      expect(id).toMatch(/^REQ-M2-/);
    }
    // tasks.md writes "REQ-M2-02、05" on TASK-025: both requirements carry it.
    await expect(page.locator('tr.row[data-id="REQ-M2-05"] .tasks')).toContainText("TASK-025");

    await page
      .getByRole("group", { name: "模块" })
      .getByRole("button", { name: "全部模块" })
      .click();
    await page.getByRole("searchbox", { name: "搜索" }).fill("侧边栏");
    await expect(page.locator("tr.row")).toHaveCount(1);
    await page.getByRole("button", { name: "REQ-M1-14" }).press("Enter");
    const detail = page.locator("tr.detail");
    await expect(detail).toContainText("我的工作台");
    await expect(page.getByRole("button", { name: "REQ-M1-14" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(new URL(page.url()).hash).toBe("#REQ-M1-14");

    // A parent link jumps to that requirement and clears the search.
    await detail.getByRole("button", { name: "REQ-M1-13" }).click();
    await expect(page.locator("tr.detail")).toContainText("REQ-M1-14");
    await expect(page.getByRole("searchbox", { name: "搜索" })).toHaveValue("");
    expect(errors).toEqual([]);
  });

  test("opens the requirement named after # and shrugs off a broken address", async ({ page }) => {
    const errors = watchErrors(page);
    // A quote, a bracket and a broken percent escape: nothing opens and nothing throws.
    for (const hash of ["#a%22%5D%E0%A4%A", "#a%22%5D"]) {
      await page.goto("about:blank");
      await page.goto(`${pageUrl}${hash}`);
      await expect(page.locator("tr.row").first()).toBeVisible();
      await expect(page.locator("tr.detail")).toHaveCount(0);
    }

    // A fresh load, since changing only the part after # does not reload the page.
    await page.goto("about:blank");
    await page.goto(`${pageUrl}#REQ-M1-11`);
    await expect(page.getByRole("button", { name: "REQ-M1-11" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(errors).toEqual([]);
  });

  test("fits a phone screen without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`${pageUrl}#REQ-M1-14`);
    await expect(page.locator("tr.detail")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
