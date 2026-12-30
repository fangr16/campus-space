import { expect, type Page, test } from "@playwright/test";

/*
 * The workbench and the M1 sidebar (REQ-M1-14, TASK-085): everyone lands on cards that fit
 * their roles, deadlines first; M1 pages are switched from a sidebar that shows only what the
 * person may use.
 */

const PASSWORD = process.env.SEED_DEMO_PASSWORD || "Campus@2026";

async function login(page: Page, username: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("用户名").fill(username);
  await page.getByLabel("密码").fill(PASSWORD);
  await page.getByRole("button", { name: /进\s*入/ }).click();
  await expect(page.locator(".wb-head__title")).toBeVisible();
}

const cardsShown = (page: Page) =>
  page
    .locator(".wb-grid > .wb-card")
    .evaluateAll((cards) => cards.map((c) => c.getAttribute("data-card")));

test.describe("workbench and M1 sidebar (REQ-M1-14)", () => {
  test("a student lands on their own cards and books from the sidebar", async ({ page }) => {
    await login(page, "student");
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(page.locator(".wb-head__title")).toContainText("张同学");
    await expect(page.locator(".wb-head__roles")).toHaveText("学生");
    expect(await cardsShown(page)).toEqual([
      "nextReservation",
      "findSeat",
      "myViolations",
      "myTickets",
      "messages",
    ]);

    await page.getByRole("link", { name: "去找座位" }).click();
    const side = page.getByRole("navigation", { name: "自习座位导航" });
    await expect(side.getByRole("link", { name: "找座位" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await side.getByRole("link", { name: "我的预约" }).click();
    await expect(page).toHaveURL(/\/m1\/reservations$/);
    await expect(side.getByRole("link", { name: "我的预约" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // The sidebar has no workbench link; the site title in the header goes back (组长 2026-12-24).
    await expect(side.getByRole("link", { name: "工作台" })).toHaveCount(0);
    await page.locator(".shell__brand").click();
    await expect(page.locator(".wb-head__title")).toBeVisible();
  });

  test("李老师 sees approvals before room management and no way to book", async ({ page }) => {
    await login(page, "manager");
    await expect(page.locator(".wb-head__roles")).toHaveText("教室管理员、审批人");
    expect(await cardsShown(page)).toEqual([
      "approvals",
      "myBookings",
      "rooms",
      "violations",
      "messages",
    ]);
    await expect(page.locator('[data-card="rooms"] .wb-figure b')).toHaveText(/^\d+$/);

    await page.locator('[data-card="rooms"]').getByRole("link", { name: "管理自习室" }).click();
    const side = page.getByRole("navigation", { name: "自习座位导航" });
    await expect(side.getByRole("link", { name: "自习室", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(side.getByRole("link", { name: "违约记录" })).toBeVisible();
    await expect(side.getByRole("link", { name: "找座位" })).toHaveCount(0);
    await expect(side.getByRole("link", { name: "预约规则" })).toHaveCount(0);
  });

  test("an administrator reaches every management page from the sidebar", async ({ page }) => {
    await login(page, "admin");
    // Administrators hold every permission, booking included (组长 2026-12-30, REQ-X-07).
    expect(await cardsShown(page)).toEqual([
      "approvals",
      "myBookings",
      "tickets",
      "rooms",
      "violations",
      "stats",
      "system",
      "nextReservation",
      "findSeat",
      "myViolations",
      "myTickets",
      "messages",
    ]);
    await page.goto("/m1/admin/rooms");
    const side = page.getByRole("navigation", { name: "自习座位导航" });
    const pages = [
      ["违约记录", /\/m1\/admin\/violations$/, "违约记录"],
      ["运营统计", /\/m1\/admin\/stats$/, "运营统计"],
      ["预约规则", /\/m1\/admin\/settings$/, "预约规则"],
      ["角色和权限", /\/m1\/admin\/roles$/, "角色和权限"],
      ["用户", /\/m1\/admin\/users$/, "用户"],
    ] as const;
    for (const [link, url, heading] of pages) {
      await side.getByRole("link", { name: link, exact: true }).click();
      await expect(page).toHaveURL(url);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(side.getByRole("link", { name: link, exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
    }
    await expect(side.getByRole("link", { name: "找座位" })).toBeVisible();
  });

  test("a card whose source fails says so and the others carry on", async ({ page }) => {
    await page.route(/\/api\/m2\/bookings\/pending-approvals/, (route) =>
      route.fulfill({
        status: 503,
        json: { success: false, data: null, error: { code: "INTERNAL", message: "down" } },
      }),
    );
    await login(page, "manager");
    const approvals = page.locator('[data-card="approvals"]');
    await expect(approvals.getByRole("alert")).toContainText("没能读出待审批的整教室申请");
    await expect(page.locator('[data-card="rooms"] .wb-figure b')).toHaveText(/^\d+$/);

    await page.unroute(/\/api\/m2\/bookings\/pending-approvals/);
    await approvals.getByRole("button", { name: "重试" }).click();
    await expect(approvals.locator(".wb-figure b")).toHaveText(/^\d+$/);
  });
});
