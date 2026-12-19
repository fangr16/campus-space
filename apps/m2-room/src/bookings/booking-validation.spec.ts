import { describe, expect, it } from "vitest";
import { BookingInputSchema, overlaps, roomValidationError } from "./booking-validation";

const request = {
  roomId: "room-1",
  purpose: "seminar",
  attendees: 20,
  from: "2026-12-20T09:00:00+08:00",
  to: "2026-12-20T11:00:00+08:00",
};
const room = { id: "room-1", isActive: true, seatCount: 20, openFrom: "09:00", openTo: "18:00" };

describe("booking input", () => {
  it("parses valid input and rejects missing fields, invalid counts and reversed times", () => {
    expect(BookingInputSchema.safeParse(request).success).toBe(true);
    for (const change of [
      { purpose: "" },
      { roomId: "" },
      { attendees: 0 },
      { attendees: 1.5 },
      { from: request.to },
      { to: "invalid" },
    ]) {
      expect(BookingInputSchema.safeParse({ ...request, ...change }).success).toBe(false);
    }
  });
});

describe("room validation", () => {
  const input = BookingInputSchema.parse(request);
  it("accepts opening and capacity boundaries", () => {
    expect(roomValidationError(input, room, "Asia/Shanghai")).toBeUndefined();
    expect(
      roomValidationError(
        { ...input, to: new Date("2026-12-20T18:00:00+08:00") },
        room,
        "Asia/Shanghai",
      ),
    ).toBeUndefined();
  });
  it("rejects unavailable rooms, excess capacity and times outside opening hours", () => {
    expect(roomValidationError(input, { ...room, isActive: false }, "Asia/Shanghai")).toBe(
      "room unavailable",
    );
    expect(roomValidationError({ ...input, attendees: 21 }, room, "Asia/Shanghai")).toBe(
      "capacity exceeded",
    );
    expect(
      roomValidationError(
        { ...input, from: new Date("2026-12-20T08:59:00+08:00") },
        room,
        "Asia/Shanghai",
      ),
    ).toBe("outside opening hours");
    expect(
      roomValidationError(
        { ...input, to: new Date("2026-12-20T18:00:01+08:00") },
        room,
        "Asia/Shanghai",
      ),
    ).toBe("outside opening hours");
  });
});

describe("overlaps", () => {
  it("detects overlapping and contained intervals but permits adjacent intervals", () => {
    const interval = (from: number, to: number) => ({ from: new Date(from), to: new Date(to) });
    expect(overlaps(interval(0, 10), interval(5, 15))).toBe(true);
    expect(overlaps(interval(0, 10), interval(2, 4))).toBe(true);
    expect(overlaps(interval(0, 10), interval(10, 20))).toBe(false);
  });
});
