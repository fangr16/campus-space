import { describe, expect, it } from "vitest";
import {
  cancelRule,
  localDayRange,
  localParts,
  type ReservationSettings,
  startOfCurrentSlot,
  validateReservationWindow,
} from "./reservation-rules";

const settings: ReservationSettings = {
  maxHours: 4,
  slotMinutes: 60,
  timezone: "Asia/Shanghai",
  bookAheadDays: 3,
  maxUpcoming: 3,
};
const room = { openFrom: "07:00", openTo: "22:30" };
/** 2026-11-10 is a Tuesday; local 10:00 in Shanghai is 02:00Z. */
const now = new Date("2026-11-10T01:30:00.000Z");
const utc = (hhmm: string, day = "2026-11-10") => new Date(`${day}T${hhmm}:00.000Z`);
const check = (from: Date, to: Date) =>
  validateReservationWindow({ from, to }, room, settings, now);

describe("localParts", () => {
  it("converts an instant to the local day and minutes of the zone", () => {
    expect(localParts(utc("14:30"), "Asia/Shanghai")).toEqual({
      day: "2026-11-10",
      minutes: 22 * 60 + 30,
    });
    expect(localParts(utc("16:00"), "Asia/Shanghai")).toEqual({ day: "2026-11-11", minutes: 0 });
  });
});

describe("localDayRange", () => {
  it("covers one local day, wherever the zone sits against UTC", () => {
    const range = (zone: string) => {
      const { from, to } = localDayRange("2026-12-24", zone);
      return [from.toISOString(), to.toISOString()];
    };
    expect(range("Asia/Shanghai")).toEqual([
      "2026-12-23T16:00:00.000Z",
      "2026-12-24T16:00:00.000Z",
    ]);
    expect(range("UTC")).toEqual(["2026-12-24T00:00:00.000Z", "2026-12-25T00:00:00.000Z"]);
    expect(range("America/Los_Angeles")).toEqual([
      "2026-12-24T08:00:00.000Z",
      "2026-12-25T08:00:00.000Z",
    ]);
    expect(range("Pacific/Kiritimati")).toEqual([
      "2026-12-23T10:00:00.000Z",
      "2026-12-24T10:00:00.000Z",
    ]);
  });

  it("runs across month and year ends", () => {
    expect(localDayRange("2026-12-31", "Asia/Shanghai").to.toISOString()).toBe(
      "2026-12-31T16:00:00.000Z",
    );
  });
});

describe("startOfCurrentSlot", () => {
  it("floors to the slot boundary", () => {
    expect(startOfCurrentSlot(now, 60).toISOString()).toBe("2026-11-10T01:00:00.000Z");
    expect(startOfCurrentSlot(now, 30).toISOString()).toBe("2026-11-10T01:30:00.000Z");
  });
});

describe("validateReservationWindow", () => {
  it("accepts a whole-hour window inside opening hours", () => {
    expect(check(utc("02:00"), utc("04:00"))).toBeNull();
  });

  it("accepts the edges of the opening hours (07:00 start, 22:30 end with 30-minute slots)", () => {
    expect(check(utc("23:00"), utc("01:00", "2026-11-11"))).toBeNull(); // 07:00–09:00 local next day
    const halfHour = { ...settings, slotMinutes: 30 };
    expect(
      validateReservationWindow({ from: utc("12:30"), to: utc("14:30") }, room, halfHour, now),
    ).toBeNull(); // 20:30–22:30
  });

  it("rejects an end before or equal to the start as a duration problem", () => {
    expect(check(utc("04:00"), utc("02:00"))).toBe("duration");
    expect(check(utc("02:00"), utc("02:00"))).toBe("duration");
  });

  it("rejects windows that do not start or end on the slot boundary", () => {
    expect(check(utc("02:30"), utc("04:00"))).toBe("whole-hour");
    expect(check(utc("02:00"), utc("03:45"))).toBe("whole-hour");
    expect(check(new Date("2026-11-10T02:00:30.000Z"), utc("04:00"))).toBe("whole-hour");
  });

  it("rejects windows longer than maxHours or shorter than one slot", () => {
    expect(check(utc("02:00"), utc("07:00"))).toBe("duration");
    const halfHour = { ...settings, slotMinutes: 30 };
    expect(
      validateReservationWindow({ from: utc("02:00"), to: utc("02:30") }, room, halfHour, now),
    ).toBeNull();
  });

  it("honours a smaller maxHours set by the administrator", () => {
    expect(
      validateReservationWindow(
        { from: utc("02:00"), to: utc("05:00") },
        room,
        { ...settings, maxHours: 2 },
        now,
      ),
    ).toBe("duration");
  });

  it("rejects windows that start before the current slot", () => {
    expect(check(utc("00:00"), utc("02:00"))).toBe("in-the-past");
  });

  it("allows the current slot up to 15 minutes after its start", () => {
    const at = (iso: string) =>
      validateReservationWindow(
        { from: utc("01:00"), to: utc("03:00") },
        room,
        settings,
        new Date(iso),
      );

    expect(at("2026-11-10T01:10:00.000Z")).toBeNull();
    expect(at("2026-11-10T01:15:00.000Z")).toBeNull();
    // A late booker then gets 15 minutes from booking to check in (check-in-code.ts).
    expect(at("2026-11-10T01:15:00.001Z")).toBe("booking-closed");
    expect(check(utc("01:00"), utc("03:00"))).toBe("booking-closed");
  });

  it("accepts a window that ends at midnight in a room open until 24:00", () => {
    const allDay = { openFrom: "00:00", openTo: "24:00" };
    // 23:00-24:00 Shanghai on 11-10.
    expect(
      validateReservationWindow({ from: utc("15:00"), to: utc("16:00") }, allDay, settings, now),
    ).toBeNull();
    // Still refused when the room closes earlier, and across a real day boundary.
    expect(check(utc("15:00"), utc("16:00"))).toBe("opening-hours");
    expect(
      validateReservationWindow({ from: utc("15:00"), to: utc("17:00") }, allDay, settings, now),
    ).toBe("opening-hours");
  });

  it("allows booking up to the day after tomorrow by default and no further", () => {
    // Local 07:00 on 11-12 and on 11-13; today is 11-10.
    expect(check(utc("23:00", "2026-11-11"), utc("01:00", "2026-11-12"))).toBeNull();
    expect(check(utc("23:00", "2026-11-12"), utc("01:00", "2026-11-13"))).toBe("too-far-ahead");
  });

  it("honours a book-ahead window set by the administrator", () => {
    const todayOnly = { ...settings, bookAheadDays: 1 };
    const tomorrow = { from: utc("23:00"), to: utc("01:00", "2026-11-11") };

    expect(validateReservationWindow(tomorrow, room, todayOnly, now)).toBe("too-far-ahead");
    expect(
      validateReservationWindow({ from: utc("02:00"), to: utc("03:00") }, room, todayOnly, now),
    ).toBeNull();
  });

  it("rejects windows outside opening hours or crossing local midnight", () => {
    expect(check(utc("22:00"), utc("00:00", "2026-11-11"))).toBe("opening-hours"); // 06:00–08:00 local next day
    expect(check(utc("13:00"), utc("15:00"))).toBe("opening-hours"); // 21:00–23:00 local
    expect(check(utc("15:00"), utc("17:00"))).toBe("opening-hours"); // 23:00–01:00 local, next day
  });
});

describe("cancelRule", () => {
  const from = new Date("2026-11-10T02:00:00.000Z");
  const bookedEarly = new Date("2026-11-09T12:00:00.000Z");
  const at = (iso: string) => new Date(iso);
  const booked = { from, bookedAt: bookedEarly, checkedInAt: null };

  it("lets a student cancel before the start and after it until check-in closes", () => {
    expect(cancelRule(booked, at("2026-11-10T01:00:00.000Z"))).toBeNull();
    expect(cancelRule(booked, at("2026-11-10T02:10:00.000Z"))).toBeNull();
    expect(cancelRule(booked, at("2026-11-10T02:15:00.000Z"))).toBeNull();
    expect(cancelRule(booked, at("2026-11-10T02:15:00.001Z"))).toBe("already-started");
  });

  it("follows a late booking's check-in deadline, 15 minutes from the booking", () => {
    const late = { ...booked, bookedAt: at("2026-11-10T02:14:00.000Z") };
    expect(cancelRule(late, at("2026-11-10T02:29:00.000Z"))).toBeNull();
    expect(cancelRule(late, at("2026-11-10T02:29:00.001Z"))).toBe("already-started");
  });

  it("lets an early check-in be cancelled until the start, then keeps the seat", () => {
    const checkedIn = { ...booked, checkedInAt: at("2026-11-10T01:50:00.000Z") };
    expect(cancelRule(checkedIn, at("2026-11-10T01:55:00.000Z"))).toBeNull();
    expect(cancelRule(checkedIn, at("2026-11-10T01:59:59.999Z"))).toBeNull();
    expect(cancelRule(checkedIn, at("2026-11-10T02:00:00.000Z"))).toBe("already-checked-in");
    expect(cancelRule(checkedIn, at("2026-11-10T02:05:00.000Z"))).toBe("already-checked-in");
  });
});
