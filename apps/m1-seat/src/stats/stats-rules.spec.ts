import { NO_OUTCOMES } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import {
  dailyRows,
  hourlyRows,
  isOutcome,
  NO_TOTALS,
  openSeatHours,
  roundHours,
  sumTotals,
  totalsByKey,
} from "./stats-rules";

const row = (key: string, outcome: Parameters<typeof isOutcome>[0], n: number, planned = 0) => ({
  key,
  outcome: outcome as never,
  n,
  plannedHours: planned,
  usedHours: 0,
});

describe("totalsByKey", () => {
  it("adds the groups of one key, booked hours without cancelled bookings", () => {
    const totals = totalsByKey([
      { ...row("s1", "checkedIn", 2, 4), usedHours: 3.5 },
      row("s1", "noShow", 1, 2),
      row("s1", "pending", 1, 1),
      row("s1", "cancelledByStudent", 5, 9),
      row("s1", "cancelledBySystem", 1, 2),
      row("s2", "unjudged", 1, 2),
    ]);
    expect(totals.get("s1")).toEqual({
      counts: {
        ...NO_OUTCOMES,
        checkedIn: 2,
        noShow: 1,
        pending: 1,
        cancelledByStudent: 5,
        cancelledBySystem: 1,
      },
      bookedHours: 7,
      usedHours: 3.5,
    });
    expect(totals.get("s2")).toEqual({
      counts: { ...NO_OUTCOMES, unjudged: 1 },
      bookedHours: 2,
      usedHours: 0,
    });
  });

  it("sums totals of many keys, and none to nothing", () => {
    const totals = totalsByKey([row("a", "checkedIn", 1, 2), row("b", "noShowVoided", 1, 1)]);
    expect(sumTotals(totals.values())).toEqual({
      counts: { ...NO_OUTCOMES, checkedIn: 1, noShowVoided: 1 },
      bookedHours: 3,
      usedHours: 0,
    });
    expect(sumTotals([])).toEqual(NO_TOTALS);
  });
});

describe("isOutcome", () => {
  it("knows the outcomes of the contract and nothing else", () => {
    expect(isOutcome("noShowVoided")).toBe(true);
    expect(isOutcome("cancelled")).toBe(false);
  });
});

describe("dailyRows", () => {
  it("lists every day of the range, quiet ones with zeros", () => {
    const days = dailyRows(
      ["2026-12-09", "2026-12-10", "2026-12-11"],
      [
        { day: "2026-12-11", outcome: "checkedIn", n: 2 },
        { day: "2026-12-09", outcome: "noShow", n: 1 },
        { day: "2026-12-09", outcome: "checkedIn", n: 4 },
      ],
    );
    expect(days).toEqual([
      { day: "2026-12-09", counts: { ...NO_OUTCOMES, checkedIn: 4, noShow: 1 } },
      { day: "2026-12-10", counts: NO_OUTCOMES },
      { day: "2026-12-11", counts: { ...NO_OUTCOMES, checkedIn: 2 } },
    ]);
  });
});

describe("hourlyRows (组长 2026-12-24: 签到用了 + 约了没来)", () => {
  it("puts no-shows, voided ones and unjudged bookings in missed, and drops cancelled ones", () => {
    const hours = hourlyRows([
      { hour: 9, outcome: "checkedIn", seatHours: 3 },
      { hour: 9, outcome: "noShow", seatHours: 1 },
      { hour: 9, outcome: "noShowVoided", seatHours: 0.5 },
      { hour: 9, outcome: "unjudged", seatHours: 1 },
      { hour: 9, outcome: "pending", seatHours: 2 },
      { hour: 9, outcome: "cancelledByStudent", seatHours: 7 },
      { hour: 9, outcome: "cancelledBySystem", seatHours: 7 },
      { hour: 23, outcome: "checkedIn", seatHours: 1 / 3 },
    ]);
    expect(hours).toHaveLength(24);
    expect(hours[0]).toEqual({ hour: 0, checkedIn: 0, missed: 0, pending: 0 });
    expect(hours[9]).toEqual({ hour: 9, checkedIn: 3, missed: 2.5, pending: 2 });
    expect(hours[23]).toEqual({ hour: 23, checkedIn: 0.33, missed: 0, pending: 0 });
  });
});

describe("openSeatHours (估算)", () => {
  const shanghaiMidnight = (day: string) => new Date(`${day}T00:00:00+08:00`);
  const days = [shanghaiMidnight("2026-12-09"), shanghaiMidnight("2026-12-10")];
  const room = { isActive: true, seats: 10, openFrom: "08:00", openTo: "22:30" };

  it("is seats times opening hours of every day already over", () => {
    expect(openSeatHours(room, days, new Date("2026-12-11T09:00:00+08:00"))).toBe(290);
  });

  it("counts today only up to now, and nothing for days not begun or not open yet", () => {
    expect(openSeatHours(room, days, new Date("2026-12-10T10:15:00+08:00"))).toBe(145 + 22.5);
    expect(openSeatHours(room, days, new Date("2026-12-10T07:00:00+08:00"))).toBe(145);
    expect(openSeatHours(room, days, new Date("2026-12-08T12:00:00+08:00"))).toBe(0);
  });

  it("is nothing for a retired room or one without seats", () => {
    const now = new Date("2026-12-11T09:00:00+08:00");
    expect(openSeatHours({ ...room, isActive: false }, days, now)).toBe(0);
    expect(openSeatHours({ ...room, seats: 0 }, days, now)).toBe(0);
  });
});

describe("roundHours", () => {
  it("keeps hundredths", () => {
    expect(roundHours(0.1 + 0.2)).toBe(0.3);
    expect(roundHours(2 / 3)).toBe(0.67);
  });
});
