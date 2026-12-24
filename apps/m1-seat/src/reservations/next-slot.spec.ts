import { describe, expect, it } from "vitest";
import { bookableMinutes, nextFreeSlot } from "./next-slot";
import type { ReservationSettings } from "./reservation-rules";

const settings: ReservationSettings = {
  maxHours: 4,
  slotMinutes: 60,
  timezone: "Asia/Shanghai",
  bookAheadDays: 3,
  maxUpcoming: 3,
};
const room = { openFrom: "07:00", openTo: "22:30" };
const now = new Date("2026-11-10T01:30:00.000Z"); // 09:30 Shanghai
const utc = (iso: string) => new Date(`2026-11-${iso}:00.000Z`);
const span = (from: string, to: string) => ({ from: utc(from), to: utc(to) });

describe("bookableMinutes", () => {
  it("rounds down to whole slots and caps at the longest reservation", () => {
    expect(bookableMinutes(120, settings)).toBe(120);
    expect(bookableMinutes(150, settings)).toBe(120);
    expect(bookableMinutes(600, settings)).toBe(240);
    expect(bookableMinutes(30, settings)).toBe(60);
  });
});

describe("nextFreeSlot", () => {
  it("offers the slot under way while it can still be booked", () => {
    // 09:30: the 09:00 slot started half an hour ago, past the 15 minutes, so 10:00 is next.
    expect(nextFreeSlot(now, 120, room, settings, [])).toEqual(span("10T02:00", "10T04:00"));
    const early = new Date("2026-11-10T01:10:00.000Z"); // 09:10, ten minutes into 09:00
    expect(nextFreeSlot(early, 120, room, settings, [])).toEqual(span("10T01:00", "10T03:00"));
  });

  it("skips windows that overlap the seat's statuses or the student's own reservations", () => {
    // 10:00-11:00 taken by someone, 13:00-14:00 held by the student elsewhere.
    const busy = [span("10T02:00", "10T03:00"), span("10T05:00", "10T06:00")];
    expect(nextFreeSlot(now, 120, room, settings, busy)).toEqual(span("10T03:00", "10T05:00"));
  });

  it("treats a status that only meets the window's edge as no overlap", () => {
    const busy = [span("10T00:00", "10T02:00")];
    expect(nextFreeSlot(now, 60, room, settings, busy)).toEqual(span("10T02:00", "10T03:00"));
  });

  it("keeps inside opening hours and moves to the next morning when today is full", () => {
    // Taken until 20:00 local; 20:00-22:00 still fits before 22:30, 21:00-23:00 would not.
    expect(nextFreeSlot(now, 120, room, settings, [span("10T01:00", "10T12:00")])).toEqual(
      span("10T12:00", "10T14:00"),
    );
    expect(nextFreeSlot(now, 120, room, settings, [span("10T01:00", "10T13:00")])).toEqual(
      span("10T23:00", "11T01:00"),
    );
  });

  it("finds nothing when the seat is held through the last book-ahead day", () => {
    const repair = { from: utc("10T00:00"), to: new Date("2099-12-31T23:59:59.999Z") };
    expect(nextFreeSlot(now, 120, room, settings, [repair])).toBeNull();
    const oneDay = { ...settings, bookAheadDays: 1 };
    expect(nextFreeSlot(now, 120, room, oneDay, [span("10T01:00", "10T14:00")])).toBeNull();
    // The third day is still offered with the default three.
    expect(nextFreeSlot(now, 120, room, settings, [span("10T01:00", "11T23:00")])).toEqual(
      span("11T23:00", "12T01:00"),
    );
  });

  it("stops offering the slot under way once its 15 minutes are over", () => {
    const onTheHour = new Date("2026-11-10T02:00:00.000Z");
    const lastMinute = new Date("2026-11-10T02:15:00.000Z");
    const tooLate = new Date("2026-11-10T02:15:00.001Z");
    expect(nextFreeSlot(onTheHour, 60, room, settings, [])?.from).toEqual(utc("10T02:00"));
    expect(nextFreeSlot(lastMinute, 60, room, settings, [])?.from).toEqual(utc("10T02:00"));
    expect(nextFreeSlot(tooLate, 60, room, settings, [])?.from).toEqual(utc("10T03:00"));
  });
});
