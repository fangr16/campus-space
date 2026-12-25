import { describe, expect, it } from "vitest";
import {
  availabilityGap,
  blockNotice,
  checkInOpened,
  isSeatNotice,
  isStale,
  type NoticeSubject,
  noShowWindow,
  reminderWindows,
  SeatNotice,
  startLabel,
} from "./reminder-rules";

const NOW = new Date("2026-12-23T06:00:00.000Z");
const minutes = (m: number) => new Date(NOW.getTime() + m * 60_000);
const booked = (
  startInMinutes: number,
  checkedInAt: Date | null = null,
  bookedInMinutes = -600,
): NoticeSubject => ({
  from: minutes(startInMinutes),
  bookedAt: minutes(bookedInMinutes),
  status: "BOOKED",
  checkedInAt,
});

describe("reminderWindows", () => {
  it("opens the first reminder 15 minutes before the start and closes it at the start", () => {
    expect(reminderWindows(NOW).open).toEqual({ fromAfter: NOW, fromAtMost: minutes(15) });
  });

  it("sends the second reminder from 10 minutes after the start until check-in closes", () => {
    expect(reminderWindows(NOW).late).toEqual({
      fromAfter: minutes(-15),
      fromAtMost: minutes(-10),
    });
  });
});

describe("noShowWindow", () => {
  it("takes reservations started and booked over 15 minutes ago that have not ended", () => {
    const window = noShowWindow(NOW, minutes(-600));

    expect(window.startedAndBookedBefore).toEqual(minutes(-15));
    expect(window.toAfter).toEqual(NOW);
  });

  it("takes only reservations whose whole check-in window M1 was running for", () => {
    // Running since 13:15: a start at 13:30 or later, or a booking at 13:15 or later, was watched.
    const window = noShowWindow(NOW, minutes(-45));
    expect(window.openedAtLeast).toEqual(minutes(-30));
    expect(window.watchedSince).toEqual(minutes(-45));
  });
});

describe("checkInOpened", () => {
  it("opens 15 minutes before the start, or at the booking when that came later", () => {
    expect(checkInOpened(minutes(30), minutes(-600))).toEqual(minutes(15));
    expect(checkInOpened(minutes(-14), minutes(-1))).toEqual(minutes(-1));
  });
});

describe("availabilityGap", () => {
  it("is three scan intervals, but never under five minutes", () => {
    expect(availabilityGap(60_000)).toBe(5 * 60_000);
    expect(availabilityGap(0)).toBe(5 * 60_000);
    expect(availabilityGap(10 * 60_000)).toBe(30 * 60_000);
  });
});

describe("isStale", () => {
  it("keeps the first reminder until the start and the second until check-in closes", () => {
    expect(isStale(SeatNotice.CHECK_IN_OPEN, booked(1), NOW)).toBe(false);
    expect(isStale(SeatNotice.CHECK_IN_LATE, booked(-14), NOW)).toBe(false);
    expect(isStale(SeatNotice.CHECK_IN_LATE, booked(-15), NOW)).toBe(false);
  });

  it("drops a reminder that arrives too late to mean what it says", () => {
    expect(isStale(SeatNotice.CHECK_IN_OPEN, booked(0), NOW)).toBe(true);
    expect(isStale(SeatNotice.CHECK_IN_OPEN, booked(-5), NOW)).toBe(true);
    expect(
      isStale(
        SeatNotice.CHECK_IN_LATE,
        { ...booked(0), from: new Date(NOW.getTime() - 15 * 60_000 - 1) },
        NOW,
      ),
    ).toBe(true);
  });

  it("drops a reminder for a reservation that was checked in or cancelled", () => {
    expect(isStale(SeatNotice.CHECK_IN_OPEN, booked(5, minutes(-1)), NOW)).toBe(true);
    expect(isStale(SeatNotice.CHECK_IN_LATE, { ...booked(-12), status: "CANCELLED" }, NOW)).toBe(
      true,
    );
  });

  it("keeps the second reminder until 15 minutes after a late booking", () => {
    // Started 20 minutes ago, booked 8 minutes ago: check-in stays open until 7 minutes from now.
    expect(isStale(SeatNotice.CHECK_IN_LATE, booked(-20, null, -8), NOW)).toBe(false);
    expect(isStale(SeatNotice.CHECK_IN_LATE, booked(-20, null, -16), NOW)).toBe(true);
  });

  it("always delivers a cancellation notice, however late", () => {
    const cancelled = { ...booked(-600), status: "CANCELLED" as const };
    for (const kind of [SeatNotice.NO_SHOW, SeatNotice.ROOM_REPAIR, SeatNotice.ROOM_BOOKING]) {
      expect(isStale(kind, cancelled, NOW)).toBe(false);
    }
  });
});

describe("blockNotice and isSeatNotice", () => {
  it("names the module that took the room away", () => {
    expect(blockNotice("M3_REPAIR")).toBe(SeatNotice.ROOM_REPAIR);
    expect(blockNotice("M2_ROOM_BOOKING")).toBe(SeatNotice.ROOM_BOOKING);
  });

  it("recognises only M1's own notice kinds", () => {
    expect(isSeatNotice("seat.no_show")).toBe(true);
    expect(isSeatNotice("repair.sla_escalated")).toBe(false);
  });
});

describe("startLabel", () => {
  it("writes the start in the given zone, as month, day and 24-hour time", () => {
    expect(startLabel(new Date("2026-12-23T06:00:00.000Z"), "Asia/Shanghai")).toBe(
      "12月23日 14:00",
    );
    expect(startLabel(new Date("2026-12-31T16:05:00.000Z"), "Asia/Shanghai")).toBe("1月1日 00:05");
    expect(startLabel(new Date("2026-12-23T06:00:00.000Z"), "UTC")).toBe("12月23日 06:00");
  });
});
