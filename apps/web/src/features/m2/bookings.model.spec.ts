import { ErrorCode, Permission } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import { ApiClientError } from "../../lib/api-client";
import {
  bookingError,
  bookingTimes,
  canCancel,
  canDecide,
  canSubmit,
  decisionInput,
  formatBookingTime,
  STATUS_LABEL,
} from "./bookings.model";

describe("booking actions", () => {
  it("allows cancellation only for pending and approved bookings", () => {
    expect(
      Object.keys(STATUS_LABEL).filter((s) => canCancel(s as keyof typeof STATUS_LABEL)),
    ).toEqual(["PENDING", "APPROVED"]);
  });
  it("matches the permissions the M2 endpoints require", () => {
    expect(canSubmit([Permission.M2_BOOKING_APPLY])).toBe(true);
    expect(canDecide([Permission.M2_BOOKING_APPLY])).toBe(false);
    expect(canDecide([Permission.M2_BOOKING_APPROVE])).toBe(true);
    expect(canSubmit([Permission.M2_BOOKING_APPROVE])).toBe(false);
    // Role names decide nothing any more (REQ-X-07).
    expect(canSubmit(["room_manager", "admin"])).toBe(false);
    expect(canDecide(["approver"])).toBe(false);
  });
  it("requires a nonblank rejection comment and trims optional approval comments", () => {
    expect(decisionInput("REJECTED", "  ")).toBeNull();
    expect(decisionInput("REJECTED", " 原因 ")).toEqual({ decision: "REJECTED", comment: "原因" });
    expect(decisionInput("APPROVED")).toEqual({ decision: "APPROVED" });
    expect(decisionInput("APPROVED", " 同意 ")).toEqual({ decision: "APPROVED", comment: "同意" });
  });
});

describe("booking time", () => {
  it("converts Shanghai wall time to UTC and displays it in Shanghai", () => {
    const times = bookingTimes("2026-12-20T09:00", "2026-12-20T10:30");
    expect(times).toEqual({ from: "2026-12-20T01:00:00.000Z", to: "2026-12-20T02:30:00.000Z" });
    expect(formatBookingTime(times?.from ?? "")).toBe("2026-12-20 09:00");
    expect(formatBookingTime("invalid")).toBe("时间未知");
  });
  it("rejects missing, malformed and reversed times", () => {
    expect(bookingTimes("", "")).toBeNull();
    expect(bookingTimes("bad", "2026-12-20T10:30")).toBeNull();
    expect(bookingTimes("2026-12-20T11:00", "2026-12-20T10:30")).toBeNull();
    expect(bookingTimes("2026-12-20T10:30", "2026-12-20T10:30")).toBeNull();
  });
});

describe("booking errors", () => {
  it("provides actionable messages for known responses and a fallback", () => {
    for (const [status, text] of [
      [400, "输入"],
      [409, "冲突"],
      [403, "无权"],
      [404, "不存在"],
    ] as const) {
      expect(bookingError(new ApiClientError(ErrorCode.INTERNAL, "test", status))).toContain(text);
    }
    expect(bookingError(new Error("offline"))).toContain("稍后重试");
  });
});
