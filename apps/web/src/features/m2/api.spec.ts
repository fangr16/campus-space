import { describe, expect, it, vi } from "vitest";
import {
  BookingSchema,
  cancelBooking,
  decideBooking,
  fetchMine,
  fetchPending,
  submitBooking,
} from "./api";

const calls = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("../../lib/app-context", () => ({ api: calls }));

const booking = {
  id: "b1",
  roomId: "r1",
  purpose: "会议",
  attendees: 12,
  from: "2026-12-20T01:00:00.000Z",
  to: "2026-12-20T02:00:00.000Z",
  status: "PENDING",
  currentLevel: 1,
  requiredLevels: 2,
  expiresAt: "2026-12-22T01:00:00.000Z",
  createdAt: "2026-12-20T01:00:00.000Z",
};

describe("M2 booking contract", () => {
  it("parses serialized rows and rejects invalid status, dates and levels", () => {
    expect(BookingSchema.parse({ ...booking, applicantId: "u1" })).toEqual(booking);
    for (const invalid of [{ status: "UNKNOWN" }, { from: "yesterday" }, { currentLevel: 0 }]) {
      expect(BookingSchema.safeParse({ ...booking, ...invalid }).success).toBe(false);
    }
  });
  it("uses the public endpoints and validates mutation responses", () => {
    fetchMine();
    fetchPending();
    const input = {
      roomId: booking.roomId,
      purpose: booking.purpose,
      attendees: booking.attendees,
      from: booking.from,
      to: booking.to,
    };
    submitBooking(input);
    cancelBooking("a/b");
    decideBooking("a/b", { decision: "REJECTED", comment: "原因" });
    expect(calls.get.mock.calls.map(([path]) => path)).toEqual([
      "/api/m2/bookings/mine",
      "/api/m2/bookings/pending-approvals",
    ]);
    expect(calls.post).toHaveBeenCalledWith("/api/m2/bookings", BookingSchema, input);
    expect(calls.post).toHaveBeenCalledWith("/api/m2/bookings/a%2Fb/cancel", BookingSchema, {});
    expect(calls.post).toHaveBeenCalledWith("/api/m2/bookings/a%2Fb/decisions", BookingSchema, {
      decision: "REJECTED",
      comment: "原因",
    });
  });
});
