import { describe, expect, it } from "vitest";
import { ApiClientError } from "../../lib/api-client";
import { describeRebook, readRebook, rebookOutcome, settleRebook } from "./rebook.model";
import type { ReservationFormSettings } from "./reservation.model";

const settings: ReservationFormSettings = {
  maxHours: 4,
  slotMinutes: 60,
  timezone: "Asia/Shanghai",
  bookAheadDays: 3,
};
const request = { seatId: "seat-9", minutes: 120 };
// 11-11 14:00-16:00 Shanghai.
const slot = { from: "2026-11-11T06:00:00.000Z", to: "2026-11-11T08:00:00.000Z" };

describe("readRebook", () => {
  it("reads the seat and a positive whole length, and nothing else", () => {
    expect(readRebook(new URLSearchParams("rebook=seat-9&minutes=120"))).toEqual(request);
    expect(readRebook(new URLSearchParams("rebook=seat-9"))).toBeNull();
    expect(readRebook(new URLSearchParams("rebook=seat-9&minutes=-60"))).toBeNull();
    expect(readRebook(new URLSearchParams("rebook=seat-9&minutes=1.5"))).toBeNull();
    expect(readRebook(new URLSearchParams("minutes=120"))).toBeNull();
  });
});

describe("settleRebook", () => {
  it("drops the request, moves to the found window and keeps the other params", () => {
    const params = new URLSearchParams("rebook=seat-9&minutes=120&view=list&date=2026-11-10");
    expect(settleRebook(params, { day: "2026-11-11", start: 14 * 60 }).toString()).toBe(
      "view=list&date=2026-11-11&start=14%3A00",
    );
    expect(settleRebook(params, null).toString()).toBe("view=list&date=2026-11-10");
    // The input is left as it was.
    expect(params.get("rebook")).toBe("seat-9");
  });
});

describe("rebookOutcome and describeRebook", () => {
  it("selects the found window in the room's zone with the same length", () => {
    const outcome = rebookOutcome(request, { data: { slot } }, settings);
    expect(outcome).toEqual({
      kind: "found",
      window: { day: "2026-11-11", start: 14 * 60 },
      slots: 2,
      shortened: false,
    });
    expect(describeRebook(outcome, settings)).toBe(
      "已选好原来的座位和它最近能约的时段：11/11 14:00–16:00。想换时间可以在上面改。",
    );
  });

  it("says so when the length was capped at the longest reservation allowed", () => {
    const long = { seatId: "seat-9", minutes: 360 };
    const capped = { from: slot.from, to: "2026-11-11T10:00:00.000Z" };
    const outcome = rebookOutcome(long, { data: { slot: capped } }, settings);
    expect(outcome).toMatchObject({ kind: "found", slots: 4, shortened: true });
    expect(describeRebook(outcome, settings)).toContain("现在每次最多 4 小时，已按 4 小时选。");
  });

  it("explains a seat with no free window, a seat that is gone and other failures", () => {
    const none = rebookOutcome(request, { data: { slot: null } }, settings);
    expect(describeRebook(none, settings)).toBe(
      "原来的座位最近 3 天都没有连续 2 小时的空档，换个时间或座位吧。",
    );
    const gone = new ApiClientError("NOT_FOUND", "seat not found", 404);
    expect(describeRebook(rebookOutcome(request, { error: gone }, settings), settings)).toBe(
      "原来的座位已经撤掉了，换一个座位吧。",
    );
    const down = new ApiClientError("INTERNAL", "boom", 503);
    expect(describeRebook(rebookOutcome(request, { error: down }, settings), settings)).toBe(
      "服务暂时不可用，请稍后再试。也可以自己选一个时间。",
    );
  });
});
