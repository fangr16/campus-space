import { describe, expect, it } from "vitest";
import {
  addOutcomes,
  cancelledOf,
  checkInRate,
  judgedOf,
  MAX_STATS_DAYS,
  NO_OUTCOMES,
  noShowRate,
  type OutcomeCounts,
  RoomStatsQuerySchema,
  StatsQuerySchema,
  type StatsRoom,
  statsDayCount,
  statsDays,
  sumRooms,
  totalOf,
  utilization,
} from "./m1-stats";

/** The week of the brief: 100 bookings, 80 of them judged. */
const week: OutcomeCounts = {
  checkedIn: 70,
  noShow: 8,
  noShowVoided: 2,
  cancelledByStudent: 10,
  cancelledBySystem: 5,
  unjudged: 3,
  pending: 2,
};

describe("StatsQuerySchema", () => {
  it("takes a range of local days and a building", () => {
    expect(
      StatsQuerySchema.parse({ from: "2026-12-01", to: "2026-12-07", building: " 图书馆 " }),
    ).toEqual({ from: "2026-12-01", to: "2026-12-07", building: "图书馆" });
    expect(RoomStatsQuerySchema.safeParse({ from: "2026-12-07", to: "2026-12-07" }).success).toBe(
      true,
    );
  });

  it("refuses days that do not exist, a range running backwards and one over a year", () => {
    const bad = [
      { from: "2026-02-30", to: "2026-03-01" },
      { from: "2026-13-01", to: "2026-13-02" },
      { from: "2026-12-08", to: "2026-12-07" },
      { from: "2025-12-01", to: "2026-12-02" },
      { from: "2026-12-01" },
      { from: "20261201", to: "20261202" },
    ];
    for (const query of bad) expect(StatsQuerySchema.safeParse(query).success).toBe(false);
    expect(RoomStatsQuerySchema.safeParse(bad[2]).success).toBe(false);
  });

  it("allows exactly a year, a leap day included", () => {
    expect(statsDayCount("2024-01-01", "2024-12-31")).toBe(MAX_STATS_DAYS);
    expect(StatsQuerySchema.safeParse({ from: "2024-01-01", to: "2024-12-31" }).success).toBe(true);
    expect(StatsQuerySchema.safeParse({ from: "2024-01-01", to: "2025-01-01" }).success).toBe(
      false,
    );
  });
});

describe("statsDays", () => {
  it("lists every day of the range in order, across a month end", () => {
    expect(statsDays("2026-11-29", "2026-12-02")).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
    ]);
    expect(statsDays("2026-12-07", "2026-12-07")).toEqual(["2026-12-07"]);
  });
});

describe("rates (组长 2026-12-24: 只算结果已知的)", () => {
  it("divides by the bookings that were due and whose result is known", () => {
    expect(totalOf(week)).toBe(100);
    expect(judgedOf(week)).toBe(80);
    expect(checkInRate(week)).toBe(70 / 80);
    expect(noShowRate(week)).toBe(8 / 80);
    expect(cancelledOf(week)).toBe(15);
  });

  it("has no rate when nothing was judged yet", () => {
    const quiet = { ...NO_OUTCOMES, cancelledByStudent: 3, pending: 4, unjudged: 1 };
    expect(checkInRate(quiet)).toBeNull();
    expect(noShowRate(quiet)).toBeNull();
  });

  it("adds counts without touching either side", () => {
    const one = { ...NO_OUTCOMES, checkedIn: 1 };
    expect(addOutcomes(week, one)).toEqual({ ...week, checkedIn: 71 });
    expect(week.checkedIn).toBe(70);
    expect(one.checkedIn).toBe(1);
  });
});

describe("utilization and room totals", () => {
  const room = (patch: Partial<StatsRoom>): StatsRoom => ({
    id: "r",
    code: "R",
    name: "室",
    building: "楼",
    isActive: true,
    openFrom: "08:00",
    openTo: "22:00",
    seats: 10,
    counts: NO_OUTCOMES,
    usedSeatHours: 0,
    openSeatHours: 0,
    ...patch,
  });

  it("is used over open seat-hours, and none when the room was not open", () => {
    expect(utilization({ usedSeatHours: 30, openSeatHours: 120 })).toBe(0.25);
    expect(utilization({ usedSeatHours: 0, openSeatHours: 0 })).toBeNull();
  });

  it("sums rooms", () => {
    const sum = sumRooms([
      room({ counts: week, usedSeatHours: 30, openSeatHours: 120 }),
      room({ counts: { ...NO_OUTCOMES, noShow: 1 }, seats: 4, usedSeatHours: 2, openSeatHours: 8 }),
    ]);
    expect(sum).toEqual({
      counts: { ...week, noShow: 9 },
      seats: 14,
      usedSeatHours: 32,
      openSeatHours: 128,
    });
    expect(sumRooms([])).toEqual({
      counts: NO_OUTCOMES,
      seats: 0,
      usedSeatHours: 0,
      openSeatHours: 0,
    });
  });
});
