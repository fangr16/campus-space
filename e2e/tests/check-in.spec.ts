import { expect, type Page, test } from "@playwright/test";

/**
 * REQ-M1-05 in the browser: the classroom screen and the page its QR code opens. Checking in
 * itself depends on a reservation starting within 15 minutes of now, which a suite run at any
 * hour cannot arrange; apps/m1-seat/src/check-in/check-in.int-spec.ts covers that flow.
 * The demo screen key is seeded for local and test environments only.
 */
const STUDENT = { username: "student", password: process.env.SEED_DEMO_PASSWORD || "Campus@2026" };
const API = process.env.E2E_API_URL ?? "http://localhost:5180";

async function libRoomId(page: Page): Promise<string> {
  const login = await page.request.post(`${API}/api/platform/auth/login`, {
    data: { username: STUDENT.username, password: STUDENT.password },
  });
  const token = ((await login.json()) as { data: { accessToken: string } }).data.accessToken;
  const rooms = await page.request.get(`${API}/api/m1/rooms`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const list = ((await rooms.json()) as { data: { id: string; code: string }[] }).data;
  return list.find((room) => room.code === "LIB-301")?.id ?? "";
}

test("the classroom screen shows a six-digit code and a QR code without anyone logging in", async ({
  page,
}) => {
  const roomId = await libRoomId(page);

  await page.goto(`/m1/screen/${roomId}#key=demo-screen-LIB-301`);

  await expect(page.getByRole("heading", { level: 1, name: "图书馆三楼自习室" })).toBeVisible();
  await expect(page.getByTestId("screen-code")).toHaveText(/^\d{3} \d{3}$/);
  await expect(page.getByRole("img", { name: "扫码签到" })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "距离换码" })).toBeVisible();
});

test("a screen link with the wrong key explains itself instead of showing a code", async ({
  page,
}) => {
  const roomId = await libRoomId(page);

  await page.goto(`/m1/screen/${roomId}#key=not-the-key`);

  await expect(page.getByRole("status")).toContainText("屏幕链接无效");
  await expect(page.getByTestId("screen-code")).toHaveCount(0);
});

test("a scanned code without a reservation open for check-in says what to do", async ({ page }) => {
  const roomId = await libRoomId(page);

  // Signed out, the scan sends the student to the login and back to the same check-in link.
  await page.goto(`/m1/check-in/${roomId}/123456`);
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("用户名").fill(STUDENT.username);
  await page.getByLabel("密码").fill(STUDENT.password);
  await page.getByRole("button", { name: /进\s*入/ }).click();

  await expect(page).toHaveURL(new RegExp(`/m1/check-in/${roomId}/123456$`));
  await expect(page.getByTestId("no-check-in")).toContainText("没有你可以签到的预约");
});
