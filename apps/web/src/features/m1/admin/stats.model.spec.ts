import { NO_OUTCOMES, type StatsHourRow, type StatsRoom } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import {
  barsOf,
  compareRate,
  csvCell,
  csvFileName,
  dailyColumns,
  formatHours,
  formatRange,
  formatRate,
  formatTick,
  formatValue,
  headline,
  heatFill,
  heatInk,
  heatLevel,
  hourlyColumns,
  hourSpan,
  niceTicks,
  rangePresets,
  rangeProblem,
  readStatsQuery,
  roomRows,
  shiftDay,
  statsCsv,
  todayIn,
  writeStatsQuery,
} from "./stats.model";

const week = {
  checkedIn: 70,
  noShow: 8,
  noShowVoided: 2,
  cancelledByStudent: 10,
  cancelledBySystem: 5,
  unjudged: 3,
  pending: 2,
};

const room = (patch: Partial<StatsRoom>): StatsRoom => ({
  id: "r1",
  code: "LIB-301",
  name: "图书馆三楼",
  building: "图书馆",
  isActive: true,
  openFrom: "08:00",
  openTo: "22:00",
  seats: 40,
  counts: week,
  usedSeatHours: 120,
  openSeatHours: 480,
  ...patch,
});

describe("days and ranges", () => {
  it("knows today in the rooms' zone, not the browser's", () => {
    const lateEvening = new Date("2026-12-24T17:30:00Z"); // 01:30 on the 25th in Shanghai
    expect(todayIn("Asia/Shanghai", lateEvening)).toBe("2026-12-25");
    expect(todayIn("UTC", lateEvening)).toBe("2026-12-24");
  });

  it("offers the last 7 and 30 days, this month and last month", () => {
    expect(rangePresets("2026-03-05")).toEqual([
      { label: "近 7 天", from: "2026-02-27", to: "2026-03-05" },
      { label: "近 30 天", from: "2026-02-04", to: "2026-03-05" },
      { label: "本月", from: "2026-03-01", to: "2026-03-05" },
      { label: "上个月", from: "2026-02-01", to: "2026-02-28" },
    ]);
    expect(rangePresets("2026-01-10")[3]).toEqual({
      label: "上个月",
      from: "2025-12-01",
      to: "2025-12-31",
    });
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("reads the range from the address, and falls back to the last 7 days", () => {
    const read = (q: string) => readStatsQuery(new URLSearchParams(q), "2026-12-24");
    expect(read("from=2026-12-01&to=2026-12-07&building=图书馆")).toEqual({
      from: "2026-12-01",
      to: "2026-12-07",
      building: "图书馆",
    });
    expect(read("")).toEqual({ from: "2026-12-18", to: "2026-12-24" });
    expect(read("from=2026-12-09&to=2026-12-01&building=图书馆")).toEqual({
      from: "2026-12-18",
      to: "2026-12-24",
      building: "图书馆",
    });
  });

  it("writes a change into the address, dropping what was cleared", () => {
    const next = writeStatsQuery(new URLSearchParams("from=2026-12-01&building=图书馆"), {
      building: undefined,
      to: "2026-12-07",
    });
    expect(next.toString()).toBe("from=2026-12-01&to=2026-12-07");
  });

  it("explains a range it will not ask for", () => {
    expect(rangeProblem("2026-12-01", "2026-12-07")).toBeNull();
    expect(rangeProblem("", "2026-12-07")).toBe("请选择开始和结束日期");
    expect(rangeProblem("2026-12-08", "2026-12-07")).toBe("结束日期不能早于开始日期");
    expect(rangeProblem("2025-01-01", "2026-12-07")).toBe("一次最多看一年");
  });

  it("says a range in words", () => {
    expect(formatRange("2026-12-01", "2026-12-07")).toBe("12 月 1 日 – 12 月 7 日");
    expect(formatRange("2026-12-24", "2026-12-24")).toBe("12 月 24 日");
    expect(formatRange("2026-12-28", "2027-01-03")).toBe("2026 年 12 月 28 日 – 2027 年 1 月 3 日");
  });
});

describe("numbers", () => {
  it("prints rates to a tenth of a percent, and a dash for none", () => {
    expect(formatRate(70 / 80)).toBe("87.5%");
    expect(formatRate(1)).toBe("100%");
    expect(formatRate(2 / 3)).toBe("66.7%");
    expect(formatRate(null)).toBe("—");
    expect(formatHours(3.25)).toBe("3.3");
    expect(formatHours(4)).toBe("4");
    expect(formatValue(3)).toBe("3");
    expect(formatValue(1.25)).toBe("1.25");
    expect(formatValue(0.033)).toBe("0.03");
    expect(formatValue(12.25)).toBe("12.3");
    expect(formatTick(0.02, 0.01)).toBe("0.02");
    expect(formatTick(20, 10)).toBe("20");
    expect(formatTick(0.5, 0.5)).toBe("0.5");
  });

  it("finds clean axis ticks that reach the highest column", () => {
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(40)).toEqual([0, 10, 20, 30, 40]);
    expect(niceTicks(0.6)).toEqual([0, 0.2, 0.4, 0.6]);
    expect(niceTicks(130)).toEqual([0, 50, 100, 150]);
  });
});

describe("columns", () => {
  it("puts no-shows, voided ones and unjudged bookings in 约了没来", () => {
    expect(barsOf(week)).toEqual({ checkedIn: 70, missed: 13, pending: 2, cancelled: 15 });
  });

  it("labels about ten days under the axis and names each day with its weekday", () => {
    const daily = Array.from({ length: 30 }, (_, i) => ({
      day: shiftDay("2026-12-01", i),
      counts: NO_OUTCOMES,
    }));
    const columns = dailyColumns(daily);
    expect(columns.filter((c) => c.axisLabel !== "")).toHaveLength(10);
    // Narrow screens keep every other label: 12/1, 12/7, 12/13 …
    expect(columns.filter((c) => c.axisLabel !== "" && !c.minor).map((c) => c.axisLabel)).toEqual([
      "12/1",
      "12/7",
      "12/13",
      "12/19",
      "12/25",
    ]);
    expect(columns[0]).toMatchObject({ axisLabel: "12/1", title: "12 月 1 日（周二）" });
    expect(dailyColumns(daily.slice(0, 7)).every((c) => c.axisLabel !== "")).toBe(true);
  });

  const hourly: StatsHourRow[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    checkedIn: hour === 9 ? 6 : 0,
    missed: hour === 23 ? 2 : 0,
    pending: 0,
  }));

  it("shows the hours rooms are open, widened to any hour with bookings", () => {
    expect(hourSpan(hourly, [{ openFrom: "08:00", openTo: "22:30" }])).toEqual({
      first: 8,
      last: 23,
    });
    const quiet = hourly.map((h) => ({ ...h, checkedIn: 0, missed: 0 }));
    expect(hourSpan(quiet, [{ openFrom: "07:30", openTo: "22:00" }])).toEqual({
      first: 7,
      last: 21,
    });
    expect(hourSpan(quiet, [])).toEqual({ first: 8, last: 21 });
  });

  it("averages each clock hour over the days of the range", () => {
    const columns = hourlyColumns(hourly, 3, { first: 8, last: 10 });
    expect(columns.map((c) => c.key)).toEqual(["8", "9", "10"]);
    expect(columns[1]).toEqual({
      key: "9",
      axisLabel: "9",
      title: "9:00–10:00",
      values: { checkedIn: 2, missed: 0, pending: 0, cancelled: 0 },
    });
  });
});

describe("headline", () => {
  it("leads with the check-in rate and says what stays out of the rates", () => {
    expect(headline(week)).toEqual({
      total: 100,
      judged: 80,
      checkInRate: "87.5%",
      noShowRate: "10%",
      cancelled: "学生取消 10 · 系统取消 5",
      apart: "作废的违约 2 次，没法判断 3 次，还没结束 2 次",
    });
    expect(headline({ ...NO_OUTCOMES, checkedIn: 1 }).apart).toBeNull();
  });
});

describe("room table", () => {
  it("adds the rates and the estimated utilization to each room", () => {
    const [row] = roomRows([room({})]);
    expect(row).toMatchObject({
      total: 100,
      checkInRate: 70 / 80,
      noShowRate: 0.1,
      cancelled: 15,
      utilization: 0.25,
    });
  });

  it("keeps rooms without a rate last whichever way the column is sorted", () => {
    const rates = [0.5, null, 0.9];
    const ascend = [...rates].sort((a, b) => compareRate(a, b, "ascend"));
    // The table negates the comparison for a descending sort.
    const descend = [...rates].sort((a, b) => -compareRate(a, b, "descend"));
    expect(ascend).toEqual([0.5, 0.9, null]);
    expect(descend).toEqual([0.9, 0.5, null]);
    expect(compareRate(null, null)).toBe(0);
  });

  it("exports CSV that Excel opens in Chinese and never reads as a formula", () => {
    const csv = statsCsv([
      room({}),
      room({ id: "r2", code: "OLD", name: '=HYPERLINK("x"),旧馆', isActive: false, seats: 0 }),
    ]);
    const lines = csv.split("\r\n");
    expect(csv.startsWith("\uFEFF编号,名称,楼宇,状态,座位,预约,签到,")).toBe(true);
    expect(lines[1]).toBe(
      "LIB-301,图书馆三楼,图书馆,开放,40,100,70,8,2,10,5,3,2,87.5%,10%,120,480,25%",
    );
    expect(lines[2]).toContain(`OLD,"'=HYPERLINK(""x""),旧馆",图书馆,已注销,0,`);
    expect(lines.at(-1)).toBe("");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell(12)).toBe("12");
    expect(csvFileName({ from: "2026-12-01", to: "2026-12-07" })).toBe(
      "运营统计_2026-12-01_2026-12-07.csv",
    );
    expect(csvFileName({ from: "2026-12-01", to: "2026-12-07", building: "图书馆" })).toBe(
      "运营统计_2026-12-01_2026-12-07_图书馆.csv",
    );
    expect(csvFileName({ from: "2026-12-01", to: "2026-12-01", building: 'A/B\\C "东" 楼' })).toBe(
      "运营统计_2026-12-01_2026-12-01_A-B-C-东-楼.csv",
    );
  });
});

describe("heat map", () => {
  it("shades by share of the busiest seat, from tinted to strong green", () => {
    expect(heatLevel(5, 10)).toBe(0.5);
    expect(heatLevel(12, 10)).toBe(1);
    expect(heatLevel(0, 0)).toBe(0);
    expect(heatFill(0)).toBe("oklch(95.0% 0.030 168)");
    expect(heatFill(1)).toBe("oklch(42.0% 0.100 168)");
    expect(heatInk(0.2)).toBe("dark");
    expect(heatInk(0.9)).toBe("light");
  });
});
