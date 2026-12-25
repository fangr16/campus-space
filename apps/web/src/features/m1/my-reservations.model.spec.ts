import type { ReservationDto } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import {
  CANCEL_WARNING,
  canCancel,
  cancelPrompt,
  checkInState,
  checkInTarget,
  describeStart,
  describeViolations,
  formatClock,
  groupReservations,
  historyStatus,
  mergePages,
  nextHistoryCursor,
  rebookLink,
  whyNotCancel,
} from "./my-reservations.model";

const now = new Date("2026-11-10T02:00:00.000Z");
const at = (hoursFromNow: number) =>
  new Date(now.getTime() + hoursFromNow * 3_600_000).toISOString();
let counter = 0;
function reservation(
  from: number,
  to: number,
  status: ReservationDto["status"] = "BOOKED",
): ReservationDto {
  counter += 1;
  return reservationWithId(`r${counter}`, from, to, status);
}
const reservationWithId = (
  id: string,
  from: number,
  to: number,
  status: ReservationDto["status"],
): ReservationDto => ({
  id,
  seatId: "s",
  seatCode: "05",
  roomId: "room",
  roomCode: "LIB-301",
  roomName: "图书馆",
  userId: "u",
  from: at(from),
  to: at(to),
  status,
  cancelReason: null,
  checkedInAt: null,
  createdAt: at(-48),
});

describe("groupReservations", () => {
  it("puts booked, unfinished reservations first by start and the rest newest first", () => {
    const later = reservation(5, 7);
    const soon = reservation(1, 3);
    const running = reservation(-1, 1);
    const finished = reservation(-5, -3);
    const cancelled = reservation(2, 4, "CANCELLED");
    const groups = groupReservations([later, cancelled, finished, soon, running], now);
    expect(groups.upcoming.map((r) => r.id)).toEqual([running.id, soon.id, later.id]);
    expect(groups.history.map((r) => r.id)).toEqual([cancelled.id, finished.id]);
  });

  it("keeps every loaded reservation in the history", () => {
    const many = Array.from({ length: 130 }, (_, i) => reservation(-i - 2, -i - 1));
    expect(groupReservations(many, now).history).toHaveLength(130);
  });
});

describe("older pages of the history (TASK-016)", () => {
  const page = (n: number) => Array.from({ length: n }, (_, i) => reservation(-i - 2, -i - 1));

  it("asks for 50 more after a full first page of 100, from its last reservation", () => {
    const first = page(100);
    const last = first[99];
    expect(nextHistoryCursor([first])).toEqual({
      before: last?.from,
      beforeId: last?.id,
      limit: 50,
    });
    expect(nextHistoryCursor([first, page(50)])).toMatchObject({ limit: 50 });
  });

  it("stops after a page shorter than it asked for, or before anything loaded", () => {
    expect(nextHistoryCursor([page(99)])).toBeUndefined();
    expect(nextHistoryCursor([page(100), page(49)])).toBeUndefined();
    expect(nextHistoryCursor([page(100), []])).toBeUndefined();
    expect(nextHistoryCursor([])).toBeUndefined();
    expect(nextHistoryCursor([[]])).toBeUndefined();
  });

  it("merges pages keeping each reservation once, in order", () => {
    const a = reservation(-2, -1);
    const b = reservation(-4, -3);
    const c = reservation(-6, -5);
    expect(
      mergePages([
        [a, b],
        [b, c],
      ]).map((r) => r.id),
    ).toEqual([a.id, b.id, c.id]);
  });
});

describe("describeStart", () => {
  it("describes minutes, hours, days and a running reservation", () => {
    expect(describeStart(at(0.5), at(2), now)).toBe("30 分钟后开始");
    expect(describeStart(at(2), at(4), now)).toBe("2 小时后开始");
    expect(describeStart(at(50), at(52), now)).toBe("2 天后开始");
    expect(describeStart(at(-1), at(1), now)).toBe("进行中");
    expect(describeStart(at(-3), at(-1), now)).toBe("已结束");
  });
});

describe("canCancel and whyNotCancel (REQ-M1-04)", () => {
  const minutes = (n: number) => n / 60;

  it("allows a booked reservation until check-in closes, like the server", () => {
    expect(canCancel(reservation(1, 3), now)).toBe(true);
    // Started 10 minutes ago, not checked in: still cancellable, without a violation.
    expect(canCancel(reservation(minutes(-10), 2), now)).toBe(true);
    expect(canCancel(reservation(minutes(-15), 2), now)).toBe(true);
    expect(whyNotCancel(reservation(minutes(-16), 2), now)).toBe("签到已截止，不能再取消");
  });

  it("follows a late booking's deadline, 15 minutes from the booking", () => {
    const late = { ...reservation(minutes(-20), 2), createdAt: at(minutes(-10)) };
    expect(canCancel(late, now)).toBe(true);
    expect(canCancel(late, new Date(now.getTime() + 5 * 60_000 + 1))).toBe(false);
  });

  it("lets an early check-in be cancelled until the start, and says why after it", () => {
    const early = { ...reservation(minutes(10), 2), checkedInAt: at(minutes(-2)) };
    expect(whyNotCancel(early, now)).toBeNull();
    const started = { ...reservation(minutes(-5), 2), checkedInAt: at(minutes(-8)) };
    expect(whyNotCancel(started, now)).toBe("已经签到，开始后不能取消");
    expect(whyNotCancel(reservation(1, 3, "CANCELLED"), now)).toBe("这条预约已经取消或结束了");
  });
});

describe("cancelPrompt", () => {
  it("warns that the seat goes to others, and after the start that it is no violation", () => {
    expect(cancelPrompt(reservation(1, 3), now)).toEqual({
      blocked: null,
      warning: CANCEL_WARNING,
    });
    expect(cancelPrompt(reservation(-0.1, 2), now)).toEqual({
      blocked: null,
      warning: "预约已经开始，现在取消不记违约，座位会放给别人。",
    });
    expect(cancelPrompt(reservation(-1, 1), now).blocked).toBe("签到已截止，不能再取消");
  });
});

describe("rebookLink (REQ-M1-07)", () => {
  it("opens the same room with the seat and the length of the reservation", () => {
    const past = { ...reservation(-26, -24), seatId: "seat-9", roomId: "room-7" };
    expect(rebookLink(past)).toEqual({
      pathname: "/m1/rooms/room-7",
      search: "?rebook=seat-9&minutes=120",
    });
  });
});

describe("historyStatus", () => {
  const cancelled = (cancelReason: string | null) => ({
    ...reservation(-3, -1, "CANCELLED"),
    cancelReason,
  });

  it("says why a reservation was cancelled when the room was taken offline", () => {
    expect(historyStatus(cancelled("room-repair"))).toEqual({
      text: "已取消：自习室维修",
      tone: "offline",
    });
    expect(historyStatus(cancelled("room-booking"))).toEqual({
      text: "已取消：自习室被整间借用",
      tone: "offline",
    });
    expect(historyStatus(cancelled("retired"))).toEqual({
      text: "已取消：座位停用",
      tone: "offline",
    });
    expect(historyStatus(cancelled("hours-changed"))).toEqual({
      text: "已取消：开放时间调整",
      tone: "offline",
    });
  });

  it("says when a manager voided the no-show", () => {
    expect(historyStatus({ ...cancelled("no-show"), violationVoided: false })).toEqual({
      text: "未签到，已自动取消（记违约）",
      tone: "no-show",
    });
    expect(historyStatus({ ...cancelled("no-show"), violationVoided: true })).toEqual({
      text: "未签到，已自动取消（违约已作废）",
      tone: "plain",
    });
  });

  it("keeps the plain label for the student's own cancellation and unknown reasons", () => {
    expect(historyStatus(cancelled("user"))).toEqual({ text: "已取消", tone: "plain" });
    expect(historyStatus(cancelled("something-new")).text).toBe("已取消");
    expect(historyStatus(cancelled(null)).text).toBe("已取消");
  });

  it("calls a booked reservation in the history finished", () => {
    expect(historyStatus(reservation(-3, -1))).toEqual({ text: "已结束", tone: "plain" });
  });

  it("says a no-show was cancelled automatically and recorded", () => {
    expect(historyStatus(cancelled("no-show"))).toEqual({
      text: "未签到，已自动取消（记违约）",
      tone: "no-show",
    });
  });
});

describe("describeViolations", () => {
  it("says plainly whether the student has violations in the window", () => {
    expect(describeViolations({ count: 0, days: 30 })).toBe("近 30 天没有违约");
    expect(describeViolations({ count: 2, days: 30 })).toBe("近 30 天违约 2 次");
  });
});

describe("checkInState (REQ-M1-05)", () => {
  const minutes = (m: number) => m / 60;

  it("opens 15 minutes before the start and closes 15 minutes after it", () => {
    expect(checkInState(reservation(minutes(16), 2), now)).toBe("not-open");
    expect(checkInState(reservation(minutes(15), 2), now)).toBe("open");
    expect(checkInState(reservation(minutes(-15), 2), now)).toBe("open");
    expect(checkInState(reservation(minutes(-16), 2), now)).toBe("closed");
  });

  it("reports a checked-in reservation as done and has nothing to say about cancelled ones", () => {
    expect(checkInState({ ...reservation(0, 2), checkedInAt: at(0) }, now)).toBe("done");
    expect(checkInState(reservation(0, 2, "CANCELLED"), now)).toBeNull();
  });

  it("keeps check-in open 15 minutes from the booking for a slot booked after it started", () => {
    // Started 20 minutes ago, booked 10 minutes ago.
    const late = { ...reservation(-20 / 60, 1), createdAt: at(-10 / 60) };
    expect(checkInState(late, now)).toBe("open");
    expect(checkInState(late, new Date(now.getTime() + 5 * 60_000 + 1))).toBe("closed");
  });
});

describe("checkInTarget", () => {
  it("picks the caller's reservation in that room that can be checked into now", () => {
    const later = reservation(3, 5);
    const open = reservation(0.1, 2);
    const elsewhere = { ...reservation(0, 2), roomId: "other-room" };

    expect(checkInTarget([later, elsewhere, open], "room", now)).toBe(open);
  });

  it("finds nothing when no reservation in the room is open for check-in", () => {
    expect(
      checkInTarget([reservation(3, 5), { ...reservation(0, 2), checkedInAt: at(0) }], "room", now),
    ).toBeUndefined();
  });
});

describe("formatClock", () => {
  it("shows an instant as local hours and minutes", () => {
    expect(formatClock("2026-11-10T02:05:00.000Z", "Asia/Shanghai")).toBe("10:05");
  });
});
