import { type APIRequestContext, expect, test } from "@playwright/test";

/*
 * The whole check-in journey (REQ-M1-05, TASK-084): a manager issues a classroom screen, a
 * student books a slot open for check-in now, the screen shows the code, the student checks in
 * with it and the statistics count one more check-in. The room E2E-CHECKIN is open all day and
 * retired again at the end. Slots are switched to 30 minutes for the test and put back: with
 * 30-minute slots some slot is open for check-in at any minute, with 60 there are gaps.
 */

const PASSWORD = process.env.SEED_DEMO_PASSWORD || "Campus@2026";
const API = process.env.E2E_API_URL ?? "http://localhost:5180";
const ROOM = {
  code: "E2E-CHECKIN",
  name: "端到端签到用自习室",
  building: "测试楼",
  floor: 1,
  openFrom: "00:00",
  openTo: "23:59",
  departmentId: null,
  width: 8,
  height: 6,
};
const SLOT_KEY = "reservation.slotMinutes";
/** The slot length to put back, while the test has it changed. */
let restoreSlotTo: string | null = null;
const SLOT_MS = 30 * 60_000;
const MARGIN_MS = 15 * 60_000;

type Api = APIRequestContext;
const auth = (token: string) => ({ authorization: `Bearer ${token}` });

async function tokenOf(api: Api, username: string): Promise<string> {
  const res = await api.post(`${API}/api/platform/auth/login`, {
    data: { username, password: PASSWORD },
  });
  return ((await res.json()) as { data: { accessToken: string } }).data.accessToken;
}

async function call<T>(
  api: Api,
  token: string,
  method: "get" | "post" | "put",
  path: string,
  data?: object,
) {
  const res = await api[method](`${API}${path}`, { headers: auth(token), data });
  expect(res.ok(), `${method} ${path}: ${res.status()} ${await res.text()}`).toBe(true);
  return ((await res.json()) as { data: T }).data;
}

interface Detail {
  room: { id: string; version: number; isActive: boolean };
  seats: { id: string; code: string }[];
}

/** E2E-CHECKIN in use with one seat, however the last run left it. */
async function roomWithOneSeat(
  api: Api,
  admin: string,
): Promise<{ roomId: string; seatId: string }> {
  const rooms = await call<{ id: string; code: string }[]>(
    api,
    admin,
    "get",
    "/api/m1/admin/rooms",
  );
  const found = rooms.find((r) => r.code === ROOM.code);
  let detail = found
    ? await call<Detail>(api, admin, "get", `/api/m1/admin/rooms/${found.id}`)
    : (await call<{ detail: Detail }>(api, admin, "post", "/api/m1/admin/rooms", ROOM)).detail;
  const id = detail.room.id;
  if (!detail.room.isActive) {
    detail = (
      await call<{ detail: Detail }>(api, admin, "post", `/api/m1/admin/rooms/${id}/restore`, {
        version: detail.room.version,
      })
    ).detail;
  }
  const kept = detail.seats.find((s) => s.code === "01");
  detail = (
    await call<{ detail: Detail }>(api, admin, "put", `/api/m1/admin/rooms/${id}/layout`, {
      version: detail.room.version,
      seats: [{ ...(kept ? { id: kept.id } : {}), code: "01", x: 2, y: 2, isActive: true }],
      outlets: [],
    })
  ).detail;
  const seat = detail.seats.find((s) => s.code === "01");
  if (!seat) throw new Error("seat 01 was not saved");
  return { roomId: id, seatId: seat.id };
}

/** The 30-minute slot open for check-in now: the one under way, or the next one. */
function slotOpenNow(now: number): { from: Date; to: Date } {
  const current = Math.floor(now / SLOT_MS) * SLOT_MS;
  // The slot under way can be booked until 15 minutes after its start; the next one opens for
  // check-in 15 minutes before its start. Keep a minute clear of either edge.
  const from = now - current <= MARGIN_MS - 60_000 ? current : current + SLOT_MS;
  return { from: new Date(from), to: new Date(from + SLOT_MS) };
}

const shanghaiDay = (at: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(at);
const shanghaiClock = (at: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);

/** Check-ins the statistics count for E2E-CHECKIN on the Shanghai day the slot starts. */
async function checkedInOn(api: Api, admin: string, day: string): Promise<number> {
  const stats = await call<{ rooms: { code: string; counts: { checkedIn: number } }[] }>(
    api,
    admin,
    "get",
    `/api/m1/admin/stats?from=${day}&to=${day}`,
  );
  return stats.rooms.find((r) => r.code === ROOM.code)?.counts.checkedIn ?? 0;
}

test("a student checks in with the code on the classroom screen, and the statistics count it", async ({
  browser,
  request: api,
}) => {
  // Close to the 15-minute edge neither slot is safely open, so wait until it has passed.
  test.setTimeout(4 * 60_000);
  const minute = (Date.now() % SLOT_MS) / 60_000;
  if (minute > 13.5 && minute < 15.5) {
    await new Promise((resolve) => setTimeout(resolve, (15.6 - minute) * 60_000));
  }
  const slot = slotOpenNow(Date.now());
  // The slot 23:30–24:00 ends after the latest closing time a room can have (23:59).
  test.skip(shanghaiClock(slot.from) === "23:30", "no slot open for check-in closes by 23:59");

  const admin = await tokenOf(api, "admin");
  const student = await tokenOf(api, "student");
  const settings = await call<{ key: string; value: string }[]>(
    api,
    admin,
    "get",
    "/api/m1/settings",
  );
  const slotBefore = settings.find((s) => s.key === SLOT_KEY)?.value ?? "60";
  const { roomId, seatId } = await roomWithOneSeat(api, admin);
  try {
    restoreSlotTo = slotBefore;
    await call(api, admin, "put", `/api/m1/settings/${SLOT_KEY}`, { value: "30" });
    const mine = await call<{ id: string; status: string; to: string }[]>(
      api,
      student,
      "get",
      "/api/m1/reservations/me",
    );
    for (const r of mine) {
      if (r.status === "BOOKED" && new Date(r.to) > new Date()) {
        await api.delete(`${API}/api/m1/reservations/${r.id}`, { headers: auth(student) });
      }
    }
    const screen = await call<{ path: string }>(
      api,
      admin,
      "post",
      `/api/m1/admin/rooms/${roomId}/screen`,
      {},
    );
    await call(api, student, "post", "/api/m1/reservations", {
      seatId,
      from: slot.from.toISOString(),
      to: slot.to.toISOString(),
    });
    // After 23:45 the slot is tomorrow's 00:00, counted on tomorrow.
    const slotDay = shanghaiDay(slot.from);
    const before = await checkedInOn(api, admin, slotDay);

    // The classroom screen needs no login.
    const wall = await browser.newContext();
    const screenPage = await wall.newPage();
    await screenPage.goto(screen.path);
    const shown = await screenPage.getByTestId("screen-code").textContent();
    const code = (shown ?? "").replace(/\D/g, "");
    expect(code).toMatch(/^\d{6}$/);
    await wall.close();

    // The student scans: the QR code opens the check-in page with the code filled in.
    const phone = await browser.newContext();
    const page = await phone.newPage();
    await page.goto("/login");
    await page.getByLabel("用户名").fill("student");
    await page.getByLabel("密码").fill(PASSWORD);
    await page.getByRole("button", { name: /进\s*入/ }).click();
    await expect(page.locator(".wb-head__title")).toBeVisible();
    await page.goto(`/m1/check-in/${roomId}/${code}`);
    await expect(page.getByRole("region", { name: "要签到的预约" })).toContainText(
      `${shanghaiClock(slot.from)}`,
    );
    await page.getByRole("button", { name: /签\s*到/ }).click();
    await expect(page).toHaveURL(/\/m1\/reservations$/);
    await expect(page.getByText(`${ROOM.name} 01 号座已签到`)).toBeVisible();
    await expect(page.locator(".reservation-cards")).toContainText("已签到");
    await phone.close();

    expect(await checkedInOn(api, admin, slotDay)).toBe(before + 1);
  } finally {
    // Each clean-up step runs even when the other fails, and neither hides the test's error.
    try {
      await call(api, admin, "put", `/api/m1/settings/${SLOT_KEY}`, { value: slotBefore });
      restoreSlotTo = null;
    } finally {
      const detail = await call<Detail>(api, admin, "get", `/api/m1/admin/rooms/${roomId}`);
      if (detail.room.isActive) {
        await call(api, admin, "post", `/api/m1/admin/rooms/${roomId}/retire`, {
          version: detail.room.version,
        });
      }
    }
  }
});

// A test stopped by its timeout skips its finally; put the slot length back here then.
test.afterAll(async ({ request: api }) => {
  if (restoreSlotTo === null) return;
  const admin = await tokenOf(api, "admin");
  await call(api, admin, "put", `/api/m1/settings/${SLOT_KEY}`, { value: restoreSlotTo });
  restoreSlotTo = null;
});
