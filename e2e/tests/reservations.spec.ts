import { expect, type Page, test } from "@playwright/test";

const STUDENT = { username: "student", password: process.env.SEED_DEMO_PASSWORD || "Campus@2026" };
const API = process.env.E2E_API_URL ?? "http://localhost:5180";

async function login(page: Page): Promise<string> {
  await page.goto("/login");
  await page.getByLabel("用户名").fill(STUDENT.username);
  await page.getByLabel("密码").fill(STUDENT.password);
  await page.getByRole("button", { name: /进\s*入/ }).click();
  // Everyone lands on the workbench (REQ-M1-14); a student goes on to find a seat from there.
  await page.getByRole("link", { name: "去找座位" }).click();
  await expect(page).toHaveURL(/\/m1\/rooms/);
  const session = await page.evaluate(() => localStorage.getItem("campus-space.session"));
  return (JSON.parse(session ?? "{}") as { accessToken?: string }).accessToken ?? "";
}

/**
 * Leaves no BOOKED reservation behind so the run is repeatable (seat and user overlap rules).
 * One under way can still be cancelled until its check-in closes; later ones are refused and stay.
 */
async function cancelAllMine(page: Page, token: string): Promise<void> {
  const list = await page.request.get(`${API}/api/m1/reservations/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const body = (await list.json()) as { data: Array<{ id: string; status: string; to: string }> };
  for (const r of body.data) {
    if (r.status === "BOOKED" && new Date(r.to) > new Date()) {
      await page.request.delete(`${API}/api/m1/reservations/${r.id}`, {
        headers: { authorization: `Bearer ${token}` },
      });
    }
  }
}

/** Opens LIB-301 for tomorrow, so the offered start is always in the future. */
async function openRoomTomorrow(page: Page): Promise<void> {
  await page.locator('[data-room-code="LIB-301"]').click();
  await expect(page.locator(".seat-map [data-seat-code]").first()).toBeVisible();
  await page.getByRole("radiogroup", { name: "日期" }).getByText(/明天/).click();
  await expect(page).toHaveURL(/date=\d{4}-\d{2}-\d{2}/);
}

const seatOnMap = (page: Page, code: string) =>
  page.locator(`.seat-map [data-seat-code="${code}"]`);

test.describe("time-first seat reservation (REQ-M1-04, REQ-M1-11)", () => {
  test("student picks a start, reserves a free seat in place, sees it listed and cancels it", async ({
    page,
  }) => {
    const token = await login(page);
    await cancelAllMine(page, token);
    await openRoomTomorrow(page);

    // Every seat is free for the chosen start; the summary and the map agree.
    await expect(page.getByTestId("seat-summary")).toContainText("空闲 40 / 40");
    await expect(seatOnMap(page, "05")).toHaveAttribute("data-state", "FREE");

    await page.getByRole("button", { name: "预约座位 05" }).click();
    const card = page.getByTestId("selection-card");
    await expect(card).toContainText("05");
    await expect(card.getByLabel("时长")).toBeVisible();
    await card.getByRole("button", { name: /确认预约/ }).click();

    await expect(page.locator(".ant-message")).toContainText("05 号座已预约");
    await expect(card).toBeHidden();
    await expect(seatOnMap(page, "05")).toHaveAttribute("data-state", "MINE");
    await expect(page.getByTestId("held-banner")).toContainText("05 号座");
    await expect(page.getByTestId("seat-summary")).toContainText("空闲 39 / 40");

    await page.getByRole("link", { name: "我的预约" }).first().click();
    await expect(page).toHaveURL(/\/m1\/reservations$/);
    // The student's own no-show record (REQ-M1-06), as the API counts it.
    const record = await page.request.get(`${API}/api/m1/violations/me`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const { count } = ((await record.json()) as { data: { count: number } }).data;
    await expect(page.getByTestId("violations")).toHaveAttribute("data-count", String(count));
    await expect(page.getByTestId("violations")).toContainText(
      count === 0 ? "近 30 天没有违约" : `近 30 天违约 ${count} 次`,
    );
    // A reservation that is already running (cannot be cancelled) may also be listed for the
    // seat, so count the cancel buttons rather than the cards.
    const cancelButton = page.getByTestId("cancel-05");
    await expect(cancelButton).toHaveCount(1);
    await cancelButton.click();
    await page.locator(".ant-popconfirm").getByRole("button", { name: "取消预约" }).click();
    await expect(page.locator(".ant-message")).toContainText("已取消");
    await expect(cancelButton).toHaveCount(0);
  });

  test("a second seat in the same period cannot be booked and says why, and the first is released from the map", async ({
    page,
  }) => {
    const token = await login(page);
    await cancelAllMine(page, token);
    await openRoomTomorrow(page);

    await page.getByRole("button", { name: "预约座位 06" }).click();
    await page
      .getByTestId("selection-card")
      .getByRole("button", { name: /确认预约/ })
      .click();
    await expect(seatOnMap(page, "06")).toHaveAttribute("data-state", "MINE");

    await page.getByRole("button", { name: "预约座位 07" }).click();
    const card = page.getByTestId("selection-card");
    // The server refuses it too (reservations.int-spec.ts); the card says so before trying.
    await expect(card.getByTestId("holds-another")).toContainText("一人一时段只能约一个");
    await expect(card.getByRole("button", { name: /确认预约/ })).toBeDisabled();
    await expect(seatOnMap(page, "07")).toHaveAttribute("data-state", "FREE");

    // Own seats are buttons too; the card then offers cancellation instead of booking.
    await page.getByRole("button", { name: "我的座位 06" }).click();
    await card.getByRole("button", { name: /取消预约/ }).click();
    await page.locator(".ant-popconfirm").getByRole("button", { name: "取消预约" }).click();
    await expect(page.locator(".ant-message")).toContainText("06 号座的预约已取消");
    await expect(seatOnMap(page, "06")).toHaveAttribute("data-state", "FREE");
    await cancelAllMine(page, token);
  });
});

const auth = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });

/** 10:00-12:00 Shanghai tomorrow, as UTC instants. */
function tomorrowAtTen(): { from: string; to: string } {
  const shanghai = new Date(Date.now() + 8 * 3_600_000 + 24 * 3_600_000);
  const day = shanghai.toISOString().slice(0, 10);
  return { from: `${day}T02:00:00.000Z`, to: `${day}T04:00:00.000Z` };
}

test.describe("search and history (REQ-M1-07)", () => {
  test("re-booking from the history selects the same seat and length at the server's earliest window", async ({
    page,
  }) => {
    const token = await login(page);
    await cancelAllMine(page, token);
    const rooms = await page.request.get(`${API}/api/m1/rooms?keyword=LIB-301`, auth(token));
    const roomId = ((await rooms.json()) as { data: Array<{ id: string }> }).data[0]?.id ?? "";
    const seats = await page.request.get(`${API}/api/m1/rooms/${roomId}/seats`, auth(token));
    const seatId =
      (
        (await seats.json()) as { data: { seats: Array<{ id: string; code: string }> } }
      ).data.seats.find((s) => s.code === "12")?.id ?? "";
    // A past reservation of seat 12 for two hours: booked, then cancelled into the history.
    const created = await page.request.post(`${API}/api/m1/reservations`, {
      ...auth(token),
      data: { seatId, ...tomorrowAtTen() },
    });
    expect(created.status()).toBe(201);
    const pastId = ((await created.json()) as { data: { id: string } }).data.id;
    await page.request.delete(`${API}/api/m1/reservations/${pastId}`, auth(token));

    // A booking under way that a previous run could no longer cancel must not count as this one.
    const bookedNow = async () => {
      const mine = await page.request.get(`${API}/api/m1/reservations/me`, auth(token));
      return (
        (await mine.json()) as {
          data: Array<{ id: string; seatId: string; status: string; from: string; to: string }>;
        }
      ).data.filter((r) => r.status === "BOOKED" && r.seatId === seatId);
    };
    const before = new Set((await bookedNow()).map((r) => r.id));

    await page.goto("/m1/reservations");
    await page.locator(".reservations-history summary").click();
    await page.getByTestId(`rebook-${pastId}`).click();

    // The page asked the server for the seat's earliest two-hour window and moved there.
    const answer = await page.request.get(
      `${API}/api/m1/reservations/next-slot?seatId=${seatId}&minutes=120`,
      auth(token),
    );
    const slot = ((await answer.json()) as { data: { slot: { from: string; to: string } } }).data
      .slot;
    await expect(page.getByTestId("rebook-note")).toContainText("已选好原来的座位");
    await expect(page).not.toHaveURL(/rebook=/);
    const card = page.getByTestId("selection-card");
    await expect(card).toContainText("12");
    await expect(card.getByRole("button", { name: "2 小时" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await card.getByRole("button", { name: /确认预约/ }).click();
    await expect(page.locator(".ant-message")).toContainText("12 号座已预约");
    await expect(page.getByTestId("rebook-note")).toBeHidden();

    const added = (await bookedNow()).filter((r) => !before.has(r.id));
    expect(added).toEqual([expect.objectContaining({ from: slot.from, to: slot.to })]);
    await cancelAllMine(page, token);
  });

  test("the room list filters by building and keeps the filter through a room and back", async ({
    page,
  }) => {
    const token = await login(page);
    const all = await page.request.get(
      `${API}/api/m1/rooms?building=${encodeURIComponent("逸夫楼")}`,
      auth(token),
    );
    const inYifu = ((await all.json()) as { meta: { total: number } }).meta.total;
    expect(inYifu).toBeGreaterThan(0);

    const buildings = page.locator(".rooms-buildings");
    await buildings.getByText("逸夫楼").click();
    await expect(page).toHaveURL(/building=/);
    const cards = page.locator(".room-card");
    await expect(cards).toHaveCount(inYifu);
    for (const meta of await page.locator(".room-card__meta").allTextContents()) {
      expect(meta).toContain("逸夫楼");
    }

    await cards.first().click();
    await expect(page.locator(".seat-map, .seat-list").first()).toBeVisible();
    await page.locator(".m1-head__crumb").getByRole("link", { name: "自习室" }).click();
    await expect(cards).toHaveCount(inYifu);
    await expect(buildings.locator(".ant-segmented-item-selected")).toContainText("逸夫楼");
  });

  test("the room list pages by 20, keeps the page in the address and starts over on a new filter (TASK-016)", async ({
    page,
  }) => {
    const token = await login(page);
    // The demo data has a handful of rooms; 45 made-up ones show the page numbers without adding
    // rooms that could never be deleted again. The server's paging is in rooms.int-spec.ts.
    const real = await page.request.get(`${API}/api/m1/rooms?keyword=LIB-301`, auth(token));
    const sample = ((await real.json()) as { data: Record<string, unknown>[] }).data[0];
    await page.route(/\/api\/m1\/rooms\?/, async (route) => {
      const url = new URL(route.request().url());
      const pageNo = Number(url.searchParams.get("page"));
      const rooms = Array.from({ length: 45 }, (_, i) => ({
        ...sample,
        id: `fake-${i + 1}`,
        code: `F-${String(i + 1).padStart(2, "0")}`,
        name: `假的自习室 ${i + 1}`,
      })).slice((pageNo - 1) * 20, pageNo * 20);
      await route.fulfill({
        json: {
          success: true,
          data: rooms,
          error: null,
          meta: { total: 45, page: pageNo, pageSize: 20 },
        },
      });
    });
    await page.reload();
    const cards = page.locator(".room-card");
    await expect(cards).toHaveCount(20);
    await expect(page.locator(".rooms-pages")).toContainText("共 45 间");

    await page.locator(".rooms-pages").getByTitle("2").click();
    await expect(page).toHaveURL(/page=2/);
    await expect(cards.first()).toHaveAttribute("data-room-code", "F-21");
    await page.reload();
    await expect(cards.first()).toHaveAttribute("data-room-code", "F-21");

    await page.locator(".rooms-pages").getByTitle("3").click();
    await expect(cards).toHaveCount(5);
    await page.goBack();
    await expect(page).toHaveURL(/page=2/);

    await page.locator(".rooms-buildings").getByText("图书馆").click();
    await expect(page).not.toHaveURL(/page=/);
    await expect(cards.first()).toHaveAttribute("data-room-code", "F-01");
  });
});
