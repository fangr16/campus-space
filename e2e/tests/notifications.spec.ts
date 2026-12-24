import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

const STUDENT = { username: "student", password: process.env.SEED_DEMO_PASSWORD || "Campus@2026" };
const MANAGER = { username: "manager", password: process.env.SEED_DEMO_PASSWORD || "Campus@2026" };
const ENTER_BUTTON = /进\s*入/;
const SIGN_OUT_BUTTON = /退\s*出/;
const MARK_READ_BUTTON = /标\s*为\s*已\s*读/;

async function login(page: Page, username: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("用户名").fill(username);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: ENTER_BUTTON }).click();
  await expect(page.locator(".wb-head__title")).toBeVisible();
}

test("student reads one own notification and another account cannot see it", async ({
  page,
  request,
}) => {
  const ticketId = `e2e-notify-${randomUUID()}`;
  const loginResponse = await request.post("/api/platform/auth/login", { data: STUDENT });
  expect(loginResponse.ok()).toBeTruthy();
  const session = (await loginResponse.json()).data;
  const beforeResponse = await request.get("/api/platform/notifications", {
    headers: { authorization: `Bearer ${session.accessToken}` },
  });
  expect(beforeResponse.ok()).toBeTruthy();
  const beforeUnread: number = (await beforeResponse.json()).data.unreadCount;
  const sent = await request.post("/api/platform/notifications/internal/send", {
    headers: {
      "x-internal-token": process.env.INTERNAL_SERVICE_TOKEN ?? "dev-only-internal-token",
    },
    data: {
      eventKey: `e2e:${ticketId}`,
      template: "repair.sla_escalated",
      recipientIds: [session.user.sub],
      data: { ticketId },
    },
  });
  expect(sent.status()).toBe(200);
  expect((await sent.json()).data).toEqual({ created: 1 });
  const expectedUnread = beforeUnread + 1;

  await login(page, STUDENT.username, STUDENT.password);
  const nav = page.getByRole("navigation", { name: "模块导航" });
  const badge = nav.locator(".shell__unread");
  await expect(badge).toHaveText(expectedUnread > 99 ? "99+" : String(expectedUnread));
  await nav.getByRole("link", { name: /消息中心/ }).click();
  await expect(page).toHaveURL(/\/notifications$/);
  await expect(page.getByRole("heading", { level: 1, name: "消息中心" })).toBeVisible();

  const summary = page.getByTestId("notification-summary");
  await expect(summary).toHaveAttribute("data-unread-count", String(expectedUnread));
  await expect(summary).toContainText(`未读消息 ${expectedUnread} 条`);
  const card = page.locator(".notification-card").filter({ hasText: ticketId });
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute("data-unread", "true");
  await expect(card).toContainText("报修工单已超时升级");
  await expect(card).toContainText("已超过处理期限并升级");

  await card.getByRole("button", { name: MARK_READ_BUTTON }).click();
  await expect(card).toHaveAttribute("data-unread", "false");
  await expect(card.getByRole("button", { name: MARK_READ_BUTTON })).toHaveCount(0);
  await expect(summary).toHaveAttribute("data-unread-count", String(expectedUnread - 1));
  if (expectedUnread - 1 > 0) {
    await expect(badge).toHaveText(expectedUnread - 1 > 99 ? "99+" : String(expectedUnread - 1));
  } else {
    await expect(badge).toHaveCount(0);
  }

  await page.reload();
  await expect(page.locator(".notification-card").filter({ hasText: ticketId })).toHaveAttribute(
    "data-unread",
    "false",
  );
  await expect(summary).toHaveAttribute("data-unread-count", String(expectedUnread - 1));

  await page.getByRole("button", { name: SIGN_OUT_BUTTON }).click();
  await login(page, MANAGER.username, MANAGER.password);
  await page.goto("/notifications");
  await expect(page.getByRole("heading", { level: 1, name: "消息中心" })).toBeVisible();
  await expect(page.locator(".notification-card").filter({ hasText: ticketId })).toHaveCount(0);
});
