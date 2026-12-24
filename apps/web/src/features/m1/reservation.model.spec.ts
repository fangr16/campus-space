import { describe, expect, it } from "vitest";
import { ApiClientError } from "../../lib/api-client";
import {
  buildWindow,
  dayOptions,
  describeError,
  describeRule,
  durationOptions,
  formatWindow,
  localDay,
  localMinutes,
  minutesToClock,
  parseFormSettings,
  startOptions,
  zonedToUtc,
} from "./reservation.model";

const settings = { maxHours: 4, slotMinutes: 60, timezone: "Asia/Shanghai", bookAheadDays: 3 };
const room = { openFrom: "07:00", openTo: "22:30" };
const now = new Date("2026-11-10T01:30:00.000Z"); // 09:30 Shanghai

describe("parseFormSettings", () => {
  it("reads the three keys with defaults", () => {
    expect(parseFormSettings([])).toEqual(settings);
    expect(
      parseFormSettings([
        { key: "reservation.maxHours", value: "2", updatedAt: "2026-01-01T00:00:00.000Z" },
      ]).maxHours,
    ).toBe(2);
  });

  it("falls back for a malformed or non-positive number instead of yielding NaN", () => {
    const at = "2026-01-01T00:00:00.000Z";
    expect(
      parseFormSettings([
        { key: "reservation.slotMinutes", value: "abc", updatedAt: at },
        { key: "reservation.maxHours", value: "0", updatedAt: at },
      ]),
    ).toEqual(settings);
  });
});

describe("localMinutes", () => {
  it("reads the wall-clock minutes in the room zone", () => {
    expect(localMinutes(now, "Asia/Shanghai")).toBe(9 * 60 + 30);
    expect(localMinutes(new Date("2026-11-10T16:00:00.000Z"), "Asia/Shanghai")).toBe(0);
  });
});

describe("zone conversion", () => {
  it("maps a Shanghai local time to the UTC instant and back to the same day", () => {
    const at = zonedToUtc("2026-11-10", 10 * 60, "Asia/Shanghai");
    expect(at.toISOString()).toBe("2026-11-10T02:00:00.000Z");
    expect(localDay(at, "Asia/Shanghai")).toBe("2026-11-10");
  });

  it("handles a local midnight that is the previous day in UTC", () => {
    expect(zonedToUtc("2026-11-10", 0, "Asia/Shanghai").toISOString()).toBe(
      "2026-11-09T16:00:00.000Z",
    );
  });

  it("formats clocks", () => {
    expect(minutesToClock(7 * 60)).toBe("07:00");
    expect(minutesToClock(22 * 60 + 30)).toBe("22:30");
  });
});

describe("dayOptions", () => {
  it("offers today and the next two days in the room zone by default", () => {
    expect(dayOptions(now, "Asia/Shanghai", 3)).toEqual(["2026-11-10", "2026-11-11", "2026-11-12"]);
  });

  it("offers as many days as the administrator allows", () => {
    expect(dayOptions(now, "Asia/Shanghai", 1)).toEqual(["2026-11-10"]);
  });
});

describe("startOptions", () => {
  it("lists slot boundaries from opening until a full slot still fits before closing", () => {
    const tomorrow = startOptions("2026-11-11", room, settings, now);
    expect(tomorrow[0]).toBe(7 * 60);
    expect(tomorrow[tomorrow.length - 1]).toBe(21 * 60); // 21:00–22:00 fits, 22:00–23:00 does not
    expect(tomorrow).toHaveLength(15);
  });

  it("keeps the current slot until 15 minutes after its start, like the server", () => {
    // At 09:30 the 09:00 slot can no longer be booked.
    expect(startOptions("2026-11-10", room, settings, now)[0]).toBe(10 * 60);
    const early = new Date("2026-11-10T01:15:00.000Z"); // 09:15
    expect(startOptions("2026-11-10", room, settings, early)[0]).toBe(9 * 60);
    const late = new Date("2026-11-10T01:15:00.001Z");
    expect(startOptions("2026-11-10", room, settings, late)[0]).toBe(10 * 60);
  });

  it("honours 30-minute slots", () => {
    const half = startOptions("2026-11-11", room, { ...settings, slotMinutes: 30 }, now);
    expect(half[0]).toBe(7 * 60);
    expect(half[half.length - 1]).toBe(22 * 60); // 22:00–22:30
  });
});

describe("durationOptions", () => {
  it("offers up to maxHours but never past closing", () => {
    expect(durationOptions(10 * 60, room, settings)).toEqual([1, 2, 3, 4]);
    expect(durationOptions(20 * 60, room, settings)).toEqual([1, 2]);
    expect(durationOptions(20 * 60, room, { ...settings, slotMinutes: 30 })).toEqual([
      1, 2, 3, 4, 5,
    ]);
  });
});

describe("buildWindow", () => {
  it("produces UTC ISO strings for the chosen local window", () => {
    expect(buildWindow("2026-11-11", 10 * 60, 2, settings)).toEqual({
      from: "2026-11-11T02:00:00.000Z",
      to: "2026-11-11T04:00:00.000Z",
    });
  });
});

describe("describeRule", () => {
  it("explains known rules in Chinese and falls back otherwise", () => {
    expect(describeRule("seat-overlap", "x")).toBe("这个座位在这个时段已经被约了");
    expect(describeRule("booking-closed", "x")).toContain("超过 15 分钟");
    expect(describeRule("nope", "fallback")).toBe("fallback");
    expect(describeRule(undefined, "fallback")).toBe("fallback");
  });
});

describe("formatWindow", () => {
  it("renders the window in the room zone", () => {
    expect(
      formatWindow("2026-11-11T02:00:00.000Z", "2026-11-11T04:00:00.000Z", "Asia/Shanghai"),
    ).toBe("11/11 10:00–12:00");
  });
});

describe("describeError", () => {
  const api = (status: number, details?: unknown) =>
    new ApiClientError("CONFLICT", "seat is already taken in this period", status, details);

  it("names the broken rule, and says which module took a blocked room", () => {
    expect(describeError(api(409, { rule: "too-many-upcoming", maxUpcoming: 3 }))).toContain(
      "上限",
    );
    expect(describeError(api(409, { rule: "seat-blocked", blockedBy: "M3_REPAIR" }))).toBe(
      "这间自习室正在维修，暂时不能预约",
    );
    expect(
      describeError(api(409, { rule: "seat-blocked", blockedBy: "M2_ROOM_BOOKING" })),
    ).toContain("整间借用");
  });

  it("explains failures without a rule by their kind, never with the server's English", () => {
    expect(describeError(api(401))).toBe("登录已过期，请重新登录");
    expect(describeError(api(403))).toBe("你没有权限做这件事");
    expect(describeError(api(404))).toContain("没有找到");
    expect(describeError(api(503))).toBe("服务暂时不可用，请稍后再试");
    expect(describeError(api(409))).toBe("操作没有成功，请稍后再试");
    expect(describeError(api(409), "预约失败")).toBe("预约失败");
  });

  it("calls a fetch that never reached the server a network failure", () => {
    expect(describeError(new TypeError("Failed to fetch"))).toBe("网络连接失败，请检查网络后重试");
    expect(describeError(new Error("not the caller's seat"), "取消失败")).toBe("取消失败");
  });
});
