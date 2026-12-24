import type { AdminViolation, SettingDto } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import { changedRules, ruleValues } from "./rules.model";
import {
  readViolationQuery,
  studentLabel,
  validReason,
  voidLabel,
  writeViolationQuery,
} from "./violations.model";

const violation = (patch: Partial<AdminViolation> = {}): AdminViolation => ({
  id: "v1",
  reservationId: "r1",
  roomId: "room-1",
  roomName: "图书馆三楼自习室",
  seatCode: "12",
  from: "2026-12-20T02:00:00.000Z",
  to: "2026-12-20T04:00:00.000Z",
  occurredAt: "2026-12-20T02:15:00.000Z",
  student: { id: "u1", username: "2023001", displayName: "张同学" },
  voided: null,
  ...patch,
});

describe("violation filters in the URL", () => {
  it("reads filters and ignores a malformed day", () => {
    expect(
      readViolationQuery(new URLSearchParams("roomId=r1&day=2026-12-20&student=%20张%20")),
    ).toEqual({
      roomId: "r1",
      day: "2026-12-20",
      student: "张",
    });
    expect(readViolationQuery(new URLSearchParams("day=20/12/2026")).day).toBeUndefined();
  });

  it("sets and clears filters without touching the others", () => {
    const next = writeViolationQuery(new URLSearchParams("roomId=r1&day=2026-12-20"), {
      day: undefined,
      student: "王",
    });
    expect(next.toString()).toBe("roomId=r1&student=%E7%8E%8B");
  });
});

describe("violation rows", () => {
  it("names the student, or shows a dash for bookings made before names were kept", () => {
    expect(studentLabel(violation())).toBe("张同学（2023001）");
    expect(
      studentLabel(violation({ student: { id: "u", username: "2023001", displayName: null } })),
    ).toBe("2023001");
    expect(
      studentLabel(violation({ student: { id: "u", username: null, displayName: null } })),
    ).toBe("—");
  });

  it("says who voided it, when and why", () => {
    expect(voidLabel(violation(), "Asia/Shanghai")).toBe("有效");
    const voided = violation({
      voided: { at: "2026-12-21T01:00:00.000Z", byName: "李老师", reason: "屏幕坏了" },
    });
    expect(voidLabel(voided, "Asia/Shanghai")).toBe("已作废：屏幕坏了（李老师，12月21日 09:00）");
  });

  it("asks for a reason of two to two hundred characters", () => {
    expect(validReason(" 坏 ")).toBe(false);
    expect(validReason("屏幕坏了")).toBe(true);
    expect(validReason("字".repeat(201))).toBe(false);
  });
});

describe("booking rules form", () => {
  const settings: SettingDto[] = [
    { key: "reservation.maxHours", value: "4", updatedAt: "2026-12-01T00:00:00.000Z" },
    { key: "reservation.slotMinutes", value: "60", updatedAt: "2026-12-01T00:00:00.000Z" },
    { key: "reservation.bookAheadDays", value: "3", updatedAt: "2026-12-01T00:00:00.000Z" },
    { key: "reservation.maxUpcoming", value: "3", updatedAt: "2026-12-01T00:00:00.000Z" },
  ];

  it("reads the stored rules as numbers and sends only the changed ones", () => {
    const values = ruleValues(settings);
    expect(values).toEqual({
      "reservation.maxHours": 4,
      "reservation.slotMinutes": 60,
      "reservation.bookAheadDays": 3,
      "reservation.maxUpcoming": 3,
    });
    expect(changedRules(settings, { ...values, "reservation.maxHours": 3 })).toEqual([
      { key: "reservation.maxHours", value: "3" },
    ]);
    expect(changedRules(settings, values)).toEqual([]);
  });
});
