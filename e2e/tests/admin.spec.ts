import { readFile } from "node:fs/promises";
import { type Browser, expect, type Page, test } from "@playwright/test";

/*
 * M1 management (TASK-014). Rooms are never deleted, so the floor-plan journey reuses one room,
 * E2E-ADMIN: reset through the API before the test and retired again at its end.
 */

const PASSWORD = process.env.SEED_DEMO_PASSWORD || "Campus@2026";
const API = process.env.E2E_API_URL ?? "http://localhost:5180";
const ROOM = {
  code: "E2E-ADMIN",
  name: "端到端测试用自习室",
  building: "测试楼",
  floor: 1,
  openFrom: "07:00",
  openTo: "22:30",
  departmentId: null,
  width: 14,
  height: 10,
};

async function login(page: Page, username: string): Promise<string> {
  await page.goto("/login");
  await page.getByLabel("用户名").fill(username);
  await page.getByLabel("密码").fill(PASSWORD);
  await page.getByRole("button", { name: /进\s*入/ }).click();
  await expect(page.locator(".wb-head__title")).toBeVisible();
  const session = await page.evaluate(() => localStorage.getItem("campus-space.session"));
  return (JSON.parse(session ?? "{}") as { accessToken?: string }).accessToken ?? "";
}

/** A token without touching the browser's session. */
async function tokenOf(page: Page, username: string): Promise<string> {
  const res = await page.request.post(`${API}/api/platform/auth/login`, {
    data: { username, password: PASSWORD },
  });
  return ((await res.json()) as { data: { accessToken: string } }).data.accessToken;
}

interface Detail {
  room: { id: string; version: number; isActive: boolean; screenIssuedAt: string | null };
  seats: { id: string; code: string; x: number; y: number; hasPowerOutlet?: boolean }[];
}

/** The test room, back in use with an empty plan, however the last run left it. */
async function freshRoom(page: Page, token: string): Promise<Detail> {
  const headers = { authorization: `Bearer ${token}` };
  const call = async (method: "get" | "post" | "put", path: string, data?: object) => {
    const res = await page.request[method](`${API}/api/m1/admin/rooms${path}`, { headers, data });
    expect(res.ok(), `${method} ${path}: ${res.status()}`).toBe(true);
    return (await res.json()).data;
  };
  const rooms: { id: string; code: string }[] = await call("get", "");
  const found = rooms.find((r) => r.code === ROOM.code);
  let detail: Detail = found
    ? await call("get", `/${found.id}`)
    : (await call("post", "", ROOM)).detail;
  if (!detail.room.isActive) {
    detail = (await call("post", `/${detail.room.id}/restore`, { version: detail.room.version }))
      .detail;
  }
  // Back to the original details, so the hours step below always changes something.
  detail = (await call("put", `/${detail.room.id}`, { ...ROOM, version: detail.room.version }))
    .detail;
  return (
    await call("put", `/${detail.room.id}/layout`, {
      version: detail.room.version,
      seats: [],
      outlets: [],
    })
  ).detail;
}

test.describe("M1 management (TASK-014)", () => {
  test("students see neither the way in nor the pages", async ({ page }) => {
    await login(page, "student");
    // The workbench and the M1 sidebar offer a student no management page.
    await expect(page.locator('[data-card="rooms"]')).toHaveCount(0);
    await page.getByRole("link", { name: "去找座位" }).click();
    const side = page.getByRole("navigation", { name: "自习座位导航" });
    await expect(side.getByRole("link", { name: "找座位" })).toBeVisible();
    await expect(side.getByRole("link", { name: "自习室", exact: true })).toHaveCount(0);
    await page.goto("/m1/admin/rooms");
    await expect(page.getByRole("alert")).toContainText(
      '你没有"管理自习室或编辑平面图或管理签到屏幕链接"的权限',
    );
  });

  test("a room code already in use is refused in plain words", async ({ page }) => {
    await login(page, "manager");
    await page.getByRole("link", { name: "管理自习室" }).click();
    await page.getByRole("button", { name: "新建自习室" }).click();
    const form = page.getByTestId("room-form");
    await form.getByLabel("编号").fill("LIB-301");
    await form.getByLabel("名称").fill("重复编号");
    await form.getByLabel("楼宇").fill("图书馆");
    await form.getByRole("button", { name: "新建自习室" }).click();
    await expect(page.getByText("已经有自习室用了这个编号，换一个吧")).toBeVisible();
  });

  test("a manager lays out seats and outlets, issues a screen link and retires the room", async ({
    page,
    context,
  }) => {
    const token = await login(page, "manager");
    const room = await freshRoom(page, token);
    await page.goto("/m1/admin/rooms");
    await page.locator(`[data-room-code="${ROOM.code}"]`).click();
    await expect(page.getByRole("heading", { name: ROOM.name })).toBeVisible();

    // A block of 2 × 4 desks and a rail in the middle.
    await page.getByRole("button", { name: "加一片座位" }).click();
    await page.getByTestId("add-seats").getByRole("button", { name: "加上这些座位" }).click();
    await page.getByRole("button", { name: "加导轨插座" }).click();
    const tally = page.getByTestId("layout-tally");
    await expect(tally).toContainText("座位 8");
    await expect(tally).toContainText("插座 1");

    // Drag seat 08, at (8, 4), two units right and four down. A desk is 1.4 units wide, which
    // gives the scale even when the plan is letterboxed by its height cap.
    const canvas = page.getByTestId("layout-canvas");
    const seat = canvas.locator('[data-seat-code="08"] rect');
    // The drop point has to be on screen, so bring the seat to the middle first.
    await seat.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = await seat.boundingBox();
    if (!box) throw new Error("no geometry");
    const unit = box.width / 1.4;
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 2 * unit, start.y + 4 * unit, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByText("有没保存的改动")).toBeVisible();

    // Leaving the page and coming back keeps the unsaved plan.
    await page.getByRole("link", { name: "← 全部自习室" }).click();
    await page.locator(`[data-room-code="${ROOM.code}"]`).click();
    await expect(page.getByText("接着你上次没保存的改动")).toBeVisible();
    await expect(tally).toContainText("座位 8");
    const powered = Number((await tally.textContent())?.match(/有电的座位\s*(\d+)/)?.[1]);

    await page.getByTestId("save-layout").click();
    await expect(page.getByText("和学生看到的一样")).toBeVisible();

    // Students' view of the room matches the plan, power included.
    const seen = await page.request.get(`${API}/api/m1/rooms/${room.room.id}/seats`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const seats: Detail["seats"] = (await seen.json()).data.seats;
    expect(seats).toHaveLength(8);
    expect(seats.find((s) => s.code === "08")).toMatchObject({ x: 10, y: 8 });
    expect(seats.filter((s) => s.hasPowerOutlet)).toHaveLength(powered);

    // New closing time through the form; with no bookings outside it, it saves straight away.
    await page.getByRole("button", { name: "修改信息" }).click();
    const form = page.getByTestId("room-form");
    await form.getByLabel("几点关门").click();
    await page.keyboard.type("21:00");
    await page.keyboard.press("Enter");
    await form.getByRole("button", { name: "保存" }).click();
    await expect(page.getByText("07:00–21:00 开放")).toBeVisible();

    // The screen link opens the classroom screen.
    await page.getByRole("button", { name: "签到屏幕" }).click();
    // A room that had a screen before asks to confirm the replacement.
    if (room.room.screenIssuedAt) {
      await page.getByRole("button", { name: "换一个新链接" }).click();
      await page.getByRole("button", { name: "换新链接" }).click();
    } else {
      await page.getByRole("button", { name: "生成屏幕链接" }).click();
    }
    const link = (await page.getByTestId("screen-link").textContent())?.trim() ?? "";
    expect(link).toContain(`/m1/screen/${room.room.id}#key=`);
    const screen = await context.newPage();
    await screen.goto(link);
    await expect(screen.getByTestId("screen-code")).toHaveText(/^\d{3} \d{3}$/);
    await screen.close();
    await page.keyboard.press("Escape");

    // Retiring hides it from students.
    await page.getByRole("button", { name: "注销" }).click();
    await page.getByRole("button", { name: "注销", exact: true }).last().click();
    await expect(page.getByText("这间自习室已注销")).toBeVisible();
    const after = await page.request.get(`${API}/api/m1/rooms/${room.room.id}/seats`, {
      headers: { authorization: `Bearer ${await tokenOf(page, "student")}` },
    });
    expect(after.status()).toBe(404);
  });

  test("an administrator changes a booking rule and puts it back", async ({ page }) => {
    const token = await login(page, "admin");
    await page.goto("/m1/admin/settings");
    const form = page.getByTestId("rules-form");
    const upcoming = form.getByLabel("同时最多");
    const before = await upcoming.inputValue();
    const read = async () => {
      const res = await page.request.get(`${API}/api/m1/settings`, {
        headers: { authorization: `Bearer ${token}` },
      });
      const rows: { key: string; value: string }[] = (await res.json()).data;
      return rows.find((r) => r.key === "reservation.maxUpcoming")?.value;
    };
    try {
      await upcoming.fill(before === "4" ? "5" : "4");
      await form.getByRole("button", { name: "保存规则" }).click();
      await expect(page.getByText("已保存，新的预约马上按新规则来")).toBeVisible();
      expect(await read()).toBe(before === "4" ? "5" : "4");
    } finally {
      await upcoming.fill(before);
      await form.getByRole("button", { name: "保存规则" }).click();
      await expect.poll(read).toBe(before);
    }
  });

  test("the violations page lists by room and keeps the filter in the address", async ({
    page,
  }) => {
    await login(page, "manager");
    await page.goto("/m1/admin/violations");
    await page.getByLabel("按自习室筛选").click();
    await page.getByTitle(/LIB-301/).click();
    await expect(page).toHaveURL(/roomId=/);
    await expect(page.getByRole("table")).toBeVisible();
  });

  test("operations statistics agree with the API, export the room table and shade seats (REQ-M1-08)", async ({
    page,
  }) => {
    const token = await login(page, "admin");
    await page.locator('[data-card="stats"]').getByRole("link", { name: "运营统计" }).click();
    await expect(page.getByRole("heading", { name: "运营统计" })).toBeVisible();
    await page.getByRole("button", { name: "近 30 天" }).click();
    await expect(page.getByRole("button", { name: "近 30 天" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const from = await page.getByLabel("开始日期").inputValue();
    const to = await page.getByLabel("结束日期").inputValue();
    await expect(page).toHaveURL(new RegExp(`from=${from}&to=${to}`));

    // The page shows what the API counts for the same range.
    const res = await page.request.get(`${API}/api/m1/admin/stats?from=${from}&to=${to}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const rooms: { counts: Record<string, number> }[] = (await res.json()).data.rooms;
    const total = rooms.reduce(
      (sum, r) => sum + Object.values(r.counts).reduce((a, b) => a + b, 0),
      0,
    );
    await expect(page.getByRole("region", { name: "总数" })).toContainText(`预约${total} 次`);

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出表格（CSV）" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`运营统计_${from}_${to}.csv`);
    const text = await readFile(await file.path(), "utf8");
    expect(text.startsWith("\uFEFF编号,名称,楼宇,状态,座位,预约,")).toBe(true);
    expect(text).toContain("LIB-301,");

    await page.getByRole("link", { name: /LIB-301/ }).click();
    await expect(page.getByRole("heading", { name: /LIB-301/ })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`from=${from}&to=${to}`));
    await page.locator('.heat-map__seat[data-seat-code="01"]').focus();
    await expect(page.locator(".heat-map__readout")).toContainText("01 号座");
    await page.getByRole("link", { name: "← 回到运营统计" }).click();
    await expect(page.getByRole("heading", { name: "运营统计" })).toBeVisible();
  });

  test("statistics stay closed to anyone without 看运营统计", async ({ page }) => {
    await login(page, "manager");
    await page.goto("/m1/admin/stats");
    await expect(page.getByRole("alert")).toContainText('你没有"查看运营统计"的权限');
  });

  test("a role made and given by an administrator applies at once, and so does taking it away", async ({
    browser,
  }) => {
    const admin = await signedIn(browser, "admin");
    const student = await signedIn(browser, "student");
    const adminToken = await tokenOf(admin.page, "admin");
    const studentId = await userIdOf(admin.page, adminToken, "student");
    // A leftover from an interrupted run would make the name below ambiguous.
    await admin.page.request.delete(`${API}/api/platform/roles/e2e_voider`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    try {
      await admin.page.goto("/m1/admin/roles");
      await admin.page.getByRole("button", { name: "新建角色" }).click();
      const form = admin.page.getByTestId("role-form");
      await form.getByLabel("代码").fill("e2e_voider");
      await form.getByLabel("名称").fill("违约复核员");
      await form.getByLabel("作废违约").check();
      await form.getByRole("button", { name: "保存" }).click();
      // The new role's column in the role × permission matrix has voiding ticked, nothing else.
      const cell = (permission: string) =>
        admin.page.locator(`td[data-role-code="e2e_voider"][data-permission="${permission}"]`);
      await expect(cell("m1.violation.void")).toHaveAttribute("data-on", "true");
      await expect(cell("m2.booking.approve")).toHaveAttribute("data-on", "false");

      await admin.page.goto("/m1/admin/users?q=student");
      const row = admin.page.locator('[data-username="student"]');
      await row.getByRole("button", { name: "改角色" }).click();
      await admin.page.getByLabel(/违约复核员/).check();
      await admin.page.getByRole("button", { name: "保存" }).click();
      await expect(row).toContainText("违约复核员");

      // The student, still on the token from before, can now open the violations page only.
      await student.page.goto("/m1/admin/violations");
      await expect(student.page.getByRole("heading", { name: "违约记录" })).toBeVisible();
      await student.page.goto("/m1/admin/rooms");
      await expect(student.page.getByRole("alert")).toContainText("管理自习室");

      const res = await admin.page.request.put(`${API}/api/platform/users/${studentId}/roles`, {
        headers: { authorization: `Bearer ${adminToken}` },
        data: { roles: ["student"] },
      });
      expect(res.ok()).toBe(true);
      await student.page.goto("/m1/admin/violations");
      await expect(student.page.getByRole("alert")).toContainText("作废违约");
    } finally {
      await admin.page.request.delete(`${API}/api/platform/roles/e2e_voider`, {
        headers: { authorization: `Bearer ${adminToken}` },
      });
      await admin.context.close();
      await student.context.close();
    }
  });
});

/** A separate browser signed in as `username`, so two people can act side by side. */
async function signedIn(browser: Browser, username: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await login(page, username);
  return { context, page };
}

async function userIdOf(page: Page, token: string, username: string): Promise<string> {
  const res = await page.request.get(`${API}/api/platform/users?q=${username}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const users: { id: string; username: string }[] = (await res.json()).data;
  const found = users.find((u) => u.username === username);
  if (!found) throw new Error(`no user ${username}`);
  return found.id;
}
