import { expect, type Page, test } from "@playwright/test";

/**
 * REQ-M1-05 in the browser: the classroom screen and the page its QR code opens. A whole
 * successful check-in is check-in-journey.spec.ts; the server's rules are in
 * apps/m1-seat/src/check-in/check-in.int-spec.ts. The screen test issues its own link for the
 * room E2E-SCREEN, so a demo link replaced by hand in a development database cannot break it.
 */
const STUDENT = { username: "student", password: process.env.SEED_DEMO_PASSWORD || "Campus@2026" };
const API = process.env.E2E_API_URL ?? "http://localhost:5180";

const SCREEN_ROOM = {
  code: "E2E-SCREEN",
  name: "端到端屏幕用自习室",
  building: "测试楼",
  floor: 1,
  openFrom: "00:00",
  openTo: "23:59",
  departmentId: null,
  width: 6,
  height: 4,
};

interface AdminRoom {
  room: { id: string; version: number; isActive: boolean };
}

async function adminCall<T>(
  page: Page,
  token: string,
  method: "get" | "post",
  path: string,
  data?: object,
) {
  const res = await page.request[method](`${API}${path}`, {
    headers: { authorization: `Bearer ${token}` },
    data,
  });
  expect(res.ok(), `${method} ${path}: ${res.status()} ${await res.text()}`).toBe(true);
  return ((await res.json()) as { data: T }).data;
}

/** E2E-SCREEN in use, however the last run left it, and an administrator's token. */
async function screenRoom(page: Page): Promise<{ id: string; admin: string }> {
  const login = await page.request.post(`${API}/api/platform/auth/login`, {
    data: { username: "admin", password: STUDENT.password },
  });
  const admin = ((await login.json()) as { data: { accessToken: string } }).data.accessToken;
  const rooms = await adminCall<{ id: string; code: string }[]>(
    page,
    admin,
    "get",
    "/api/m1/admin/rooms",
  );
  const found = rooms.find((r) => r.code === SCREEN_ROOM.code);
  let detail = found
    ? await adminCall<AdminRoom>(page, admin, "get", `/api/m1/admin/rooms/${found.id}`)
    : (
        await adminCall<{ detail: AdminRoom }>(
          page,
          admin,
          "post",
          "/api/m1/admin/rooms",
          SCREEN_ROOM,
        )
      ).detail;
  if (!detail.room.isActive) {
    detail = (
      await adminCall<{ detail: AdminRoom }>(
        page,
        admin,
        "post",
        `/api/m1/admin/rooms/${detail.room.id}/restore`,
        {
          version: detail.room.version,
        },
      )
    ).detail;
  }
  return { id: detail.room.id, admin };
}

async function libRoomId(page: Page): Promise<string> {
  const login = await page.request.post(`${API}/api/platform/auth/login`, {
    data: { username: STUDENT.username, password: STUDENT.password },
  });
  const token = ((await login.json()) as { data: { accessToken: string } }).data.accessToken;
  const rooms = await page.request.get(`${API}/api/m1/rooms?keyword=LIB-301`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const list = ((await rooms.json()) as { data: { id: string; code: string }[] }).data;
  return list.find((room) => room.code === "LIB-301")?.id ?? "";
}

test("the classroom screen shows a six-digit code and a QR code without anyone logging in", async ({
  page,
}) => {
  const { id, admin } = await screenRoom(page);
  try {
    const screen = await adminCall<{ path: string }>(
      page,
      admin,
      "post",
      `/api/m1/admin/rooms/${id}/screen`,
      {},
    );

    await page.goto(screen.path);

    await expect(page.getByRole("heading", { level: 1, name: SCREEN_ROOM.name })).toBeVisible();
    await expect(page.getByTestId("screen-code")).toHaveText(/^\d{3} \d{3}$/);
    await expect(page.getByRole("img", { name: "扫码签到" })).toBeVisible();
    await expect(page.getByRole("progressbar", { name: "距离换码" })).toBeVisible();
  } finally {
    const detail = await adminCall<AdminRoom>(page, admin, "get", `/api/m1/admin/rooms/${id}`);
    if (detail.room.isActive) {
      await adminCall(page, admin, "post", `/api/m1/admin/rooms/${id}/retire`, {
        version: detail.room.version,
      });
    }
  }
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
