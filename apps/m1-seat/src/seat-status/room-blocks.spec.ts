import { ReservationCancelReason, SeatBlockRule } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import { type ActiveBlock, blockRejection, cancelReasonFor, deriveSegments } from "./room-blocks";

const at = (hour: number, day = 23) => new Date(Date.UTC(2026, 11, day, hour));
const NOW = at(6);
const FOREVER = new Date("2099-12-31T23:59:59.999Z");

const repair = (from: Date, to = FOREVER, refId = "t-1"): ActiveBlock => ({
  source: "M3_REPAIR",
  refId,
  from,
  to,
});
const booking = (from: Date, to: Date, refId = "b-1"): ActiveBlock => ({
  source: "M2_ROOM_BOOKING",
  refId,
  from,
  to,
});

describe("deriveSegments", () => {
  it("returns nothing when the room has no blocks", () => {
    expect(deriveSegments([], NOW)).toEqual([]);
  });

  it("keeps a single future block as it is", () => {
    expect(deriveSegments([booking(at(8), at(11))], NOW)).toEqual([
      { source: "M2_ROOM_BOOKING", refId: "b-1", from: at(8), to: at(11) },
    ]);
  });

  it("starts at now, so the past part of a block is left to history", () => {
    expect(deriveSegments([repair(at(2))], NOW)).toEqual([
      { source: "M3_REPAIR", refId: "t-1", from: NOW, to: FOREVER },
    ]);
  });

  it("drops blocks that have already ended", () => {
    expect(deriveSegments([booking(at(1), at(3))], NOW)).toEqual([]);
  });

  it("lets a repair cover a booking it overlaps, and keeps the booking's uncovered part", () => {
    const segments = deriveSegments([booking(at(8), at(12)), repair(at(10), at(11))], NOW);

    expect(segments).toEqual([
      { source: "M2_ROOM_BOOKING", refId: "b-1", from: at(8), to: at(10) },
      { source: "M3_REPAIR", refId: "t-1", from: at(10), to: at(11) },
      { source: "M2_ROOM_BOOKING", refId: "b-1", from: at(11), to: at(12) },
    ]);
  });

  it("shows the booking again once its time comes after the repair ends", () => {
    const segments = deriveSegments([repair(NOW, at(9)), booking(at(8), at(12))], NOW);

    expect(segments).toEqual([
      { source: "M3_REPAIR", refId: "t-1", from: NOW, to: at(9) },
      { source: "M2_ROOM_BOOKING", refId: "b-1", from: at(9), to: at(12) },
    ]);
  });

  it("merges back-to-back pieces of the same block and leaves gaps open", () => {
    const segments = deriveSegments(
      [booking(at(8), at(10), "b-1"), booking(at(12), at(14), "b-2")],
      NOW,
    );

    expect(segments).toEqual([
      { source: "M2_ROOM_BOOKING", refId: "b-1", from: at(8), to: at(10) },
      { source: "M2_ROOM_BOOKING", refId: "b-2", from: at(12), to: at(14) },
    ]);
  });

  it("gives an equal-priority overlap to the block that started first, whatever the input order", () => {
    const a = booking(at(8), at(12), "b-2");
    const b = booking(at(10), at(14), "b-1");

    expect(deriveSegments([a, b], NOW)).toEqual(deriveSegments([b, a], NOW));
    expect(deriveSegments([a, b], NOW)).toEqual([
      { source: "M2_ROOM_BOOKING", refId: "b-2", from: at(8), to: at(12) },
      { source: "M2_ROOM_BOOKING", refId: "b-1", from: at(12), to: at(14) },
    ]);
  });

  it("breaks a tie between blocks that start together by their reference", () => {
    const segments = deriveSegments(
      [booking(at(8), at(10), "b-2"), booking(at(8), at(10), "b-1")],
      NOW,
    );

    expect(segments).toEqual([
      { source: "M2_ROOM_BOOKING", refId: "b-1", from: at(8), to: at(10) },
    ]);
  });
});

describe("blockRejection", () => {
  it("refuses a new room booking while the room is under repair, whatever day it is for", () => {
    const existing = [repair(at(2))];

    expect(blockRejection("M2_ROOM_BOOKING", "b-9", existing, NOW)).toBe(
      SeatBlockRule.ROOM_UNDER_REPAIR,
    );
  });

  it("accepts a room booking while a repair is only scheduled, not yet started", () => {
    expect(blockRejection("M2_ROOM_BOOKING", "b-9", [repair(at(7))], NOW)).toBeNull();
    expect(blockRejection("M2_ROOM_BOOKING", "b-9", [repair(NOW)], NOW)).toBe(
      SeatBlockRule.ROOM_UNDER_REPAIR,
    );
  });

  it("accepts a room booking once the repair has ended, including one that ends right now", () => {
    expect(blockRejection("M2_ROOM_BOOKING", "b-9", [repair(at(1), at(5))], NOW)).toBeNull();
    expect(blockRejection("M2_ROOM_BOOKING", "b-9", [repair(at(1), NOW)], NOW)).toBeNull();
  });

  it("refuses a different booking under repair even when the room already holds other bookings", () => {
    const existing = [booking(at(8), at(9), "b-1"), repair(at(2))];

    expect(blockRejection("M2_ROOM_BOOKING", "b-9", existing, NOW)).toBe(
      SeatBlockRule.ROOM_UNDER_REPAIR,
    );
  });

  it("accepts another booking when the room holds only bookings and no repair", () => {
    expect(
      blockRejection("M2_ROOM_BOOKING", "b-9", [booking(at(8), at(9), "b-1")], NOW),
    ).toBeNull();
  });

  it("accepts a repeat of a booking the room already holds, so retries stay idempotent", () => {
    const existing = [booking(at(8), at(9), "b-9"), repair(at(2))];

    expect(blockRejection("M2_ROOM_BOOKING", "b-9", existing, NOW)).toBeNull();
  });

  it("always accepts a repair, even over approved bookings or another repair", () => {
    expect(blockRejection("M3_REPAIR", "t-2", [booking(at(8), at(9))], NOW)).toBeNull();
    expect(blockRejection("M3_REPAIR", "t-2", [repair(at(2), FOREVER, "t-1")], NOW)).toBeNull();
  });
});

describe("cancelReasonFor", () => {
  it("names the module that took the room so the student sees why", () => {
    expect(cancelReasonFor("M3_REPAIR")).toBe(ReservationCancelReason.ROOM_REPAIR);
    expect(cancelReasonFor("M2_ROOM_BOOKING")).toBe(ReservationCancelReason.ROOM_BOOKING);
  });
});
