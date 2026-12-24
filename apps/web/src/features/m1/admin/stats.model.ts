import {
  checkInRate,
  judgedOf,
  MAX_STATS_DAYS,
  noShowRate,
  type OutcomeCounts,
  type StatsDayRow,
  type StatsHourRow,
  type StatsQuery,
  StatsQuerySchema,
  type StatsRoom,
  statsDayCount,
  totalOf,
  utilization,
} from "@campus/contracts";

/* Pure helpers of the operations statistics pages (REQ-M1-08, TASK-083). */

const DAY_MS = 86_400_000;

/** Today in the zone, as YYYY-MM-DD. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}

export function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export interface RangePreset {
  label: string;
  from: string;
  to: string;
}

/** The ranges a manager reaches for first, ending today or covering whole months. */
export function rangePresets(today: string): RangePreset[] {
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthEnd = shiftDay(monthStart, -1);
  return [
    { label: "近 7 天", from: shiftDay(today, -6), to: today },
    { label: "近 30 天", from: shiftDay(today, -29), to: today },
    { label: "本月", from: monthStart, to: today },
    { label: "上个月", from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
  ];
}

/** The range and building live in the URL; a missing or broken range means the last 7 days. */
export function readStatsQuery(params: URLSearchParams, today: string): StatsQuery {
  const parsed = StatsQuerySchema.safeParse({
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    building: params.get("building")?.trim() || undefined,
  });
  if (parsed.success) return parsed.data;
  const building = params.get("building")?.trim() || undefined;
  return { from: shiftDay(today, -6), to: today, ...(building ? { building } : {}) };
}

export function writeStatsQuery(
  params: URLSearchParams,
  change: Partial<StatsQuery>,
): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(change)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  return next;
}

/**
 * Why a range typed by hand cannot be asked for, or null. The date inputs can hold any pair;
 * the request is only sent for a valid one.
 */
export function rangeProblem(from: string, to: string): string | null {
  if (!from || !to) return "请选择开始和结束日期";
  const days = statsDayCount(from, to);
  if (Number.isNaN(days)) return "请选择开始和结束日期";
  if (days < 1) return "结束日期不能早于开始日期";
  if (days > MAX_STATS_DAYS) return "一次最多看一年";
  return null;
}

/** "12 月 1 日 – 12 月 7 日", or one day alone. */
export function formatRange(from: string, to: string): string {
  const day = (d: string) => `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`;
  const year = (d: string) => d.slice(0, 4);
  const start = year(from) === year(to) ? day(from) : `${year(from)} 年 ${day(from)}`;
  const end = year(from) === year(to) ? day(to) : `${year(to)} 年 ${day(to)}`;
  return from === to ? start : `${start} – ${end}`;
}

/** "87.5%", "100%", or a dash when there is nothing to divide. */
export function formatRate(rate: number | null): string {
  if (rate === null) return "—";
  return `${Number((rate * 100).toFixed(1))}%`;
}

/** Hours to one decimal, without a trailing ".0". */
export function formatHours(hours: number): string {
  return String(Number(hours.toFixed(1)));
}

/* ---- the four bars every chart stacks, in this order from the baseline ---- */

export type Bar = "checkedIn" | "missed" | "pending" | "cancelled";

export interface BarSeries {
  key: Bar;
  label: string;
  /** Validated as one palette with the dataviz checker on the white card (2026-12-24). */
  color: string;
}

export const BAR_SERIES: readonly BarSeries[] = [
  { key: "checkedIn", label: "签到了", color: "oklch(50% 0.1 168)" },
  { key: "missed", label: "约了没来", color: "oklch(70% 0.14 55)" },
  { key: "pending", label: "还没结束", color: "oklch(58% 0.11 250)" },
  { key: "cancelled", label: "取消", color: "oklch(74% 0.12 90)" },
];

export type BarValues = Record<Bar, number>;

/** No-shows, voided ones and bookings nobody could judge all count as "约了没来". */
export function barsOf(counts: OutcomeCounts): BarValues {
  return {
    checkedIn: counts.checkedIn,
    missed: counts.noShow + counts.noShowVoided + counts.unjudged,
    pending: counts.pending,
    cancelled: counts.cancelledByStudent + counts.cancelledBySystem,
  };
}

export interface Column {
  key: string;
  /** Under the column; empty to leave this one unlabelled. */
  axisLabel: string;
  /** A label dropped on narrow screens, every other one of a long axis. */
  minor?: boolean;
  /** Head of the tooltip and of the table row. */
  title: string;
  values: BarValues;
}

const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];

/** One column per day; at most about ten days carry a label under the axis. */
export function dailyColumns(daily: readonly StatsDayRow[]): Column[] {
  const step = Math.max(1, Math.ceil(daily.length / 10));
  return daily.map((row, i) => {
    const weekday = WEEKDAY[new Date(`${row.day}T00:00:00Z`).getUTCDay()];
    const label = `${Number(row.day.slice(5, 7))}/${Number(row.day.slice(8, 10))}`;
    const labelled = i % step === 0;
    return {
      key: row.day,
      axisLabel: labelled ? label : "",
      ...(labelled && daily.length > 7 && (i / step) % 2 === 1 ? { minor: true } : {}),
      title: `${formatRange(row.day, row.day)}（周${weekday}）`,
      values: barsOf(row.counts),
    };
  });
}

/**
 * The clock hours worth showing: every hour any room is open, widened to any hour with
 * bookings; 08–22 when there is neither.
 */
export function hourSpan(
  hourly: readonly StatsHourRow[],
  open: ReadonlyArray<{ openFrom: string; openTo: string }>,
): { first: number; last: number } {
  const hours: number[] = [];
  for (const h of hourly) if (h.checkedIn + h.missed + h.pending > 0) hours.push(h.hour);
  for (const room of open) {
    hours.push(Number(room.openFrom.slice(0, 2)));
    // The last hour anyone can sit in: 22:30 closes inside 22, 22:00 after 21.
    const close = Number(room.openTo.slice(0, 2)) * 60 + Number(room.openTo.slice(3, 5));
    hours.push(Math.floor((close - 1) / 60));
  }
  if (hours.length === 0) return { first: 8, last: 21 };
  return { first: Math.min(...hours), last: Math.max(...hours) };
}

/**
 * One column per clock hour: the seats booked at that hour on an average day of the range
 * (组长 2026-12-24: 签到用了 + 约了没来). Cancelled bookings never count here.
 */
export function hourlyColumns(
  hourly: readonly StatsHourRow[],
  days: number,
  span: { first: number; last: number },
): Column[] {
  return hourly
    .filter((h) => h.hour >= span.first && h.hour <= span.last)
    .map((h) => ({
      key: String(h.hour),
      axisLabel: String(h.hour),
      title: `${h.hour}:00–${h.hour + 1}:00`,
      values: {
        checkedIn: h.checkedIn / days,
        missed: h.missed / days,
        pending: h.pending / days,
        cancelled: 0,
      },
    }));
}

export function columnTotal(values: BarValues): number {
  return values.checkedIn + values.missed + values.pending + values.cancelled;
}

/** Clean axis ticks from 0 to at least `max`: steps of 1, 2 or 5 times a power of ten. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const rough = max / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((m) => m >= rough) ?? 10 * power;
  const steps = Math.ceil(max / step - 1e-9);
  return Array.from({ length: steps + 1 }, (_, i) => Number((i * step).toPrecision(12)));
}

/**
 * A value as the tooltip and table print it: whole numbers plain, small averages to two
 * decimals (0.03 seats), larger ones to one.
 */
export function formatValue(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(Math.abs(value) < 10 ? 2 : 1)));
}

/** An axis tick with as many decimals as the step between ticks needs. */
export function formatTick(value: number, step: number): string {
  const decimals = step > 0 ? Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) : 0;
  return value.toFixed(decimals);
}

/* ---- the headline ---- */

export interface Headline {
  total: number;
  judged: number;
  checkInRate: string;
  noShowRate: string;
  cancelled: string;
  /** Bookings not in the rates, said in words, or null when there are none. */
  apart: string | null;
}

export function headline(counts: OutcomeCounts): Headline {
  const apart = [
    counts.noShowVoided > 0 ? `作废的违约 ${counts.noShowVoided} 次` : null,
    counts.unjudged > 0 ? `没法判断 ${counts.unjudged} 次` : null,
    counts.pending > 0 ? `还没结束 ${counts.pending} 次` : null,
  ].filter((part): part is string => part !== null);
  return {
    total: totalOf(counts),
    judged: judgedOf(counts),
    checkInRate: formatRate(checkInRate(counts)),
    noShowRate: formatRate(noShowRate(counts)),
    cancelled: `学生取消 ${counts.cancelledByStudent} · 系统取消 ${counts.cancelledBySystem}`,
    apart: apart.length > 0 ? apart.join("，") : null,
  };
}

/* ---- the room table and its export ---- */

export interface RoomRow extends StatsRoom {
  total: number;
  checkInRate: number | null;
  noShowRate: number | null;
  cancelled: number;
  utilization: number | null;
}

export function roomRows(rooms: readonly StatsRoom[]): RoomRow[] {
  return rooms.map((room) => ({
    ...room,
    total: totalOf(room.counts),
    checkInRate: checkInRate(room.counts),
    noShowRate: noShowRate(room.counts),
    cancelled: room.counts.cancelledByStudent + room.counts.cancelledBySystem,
    utilization: utilization(room),
  }));
}

/**
 * Table sorter for a nullable rate that keeps rooms without one last in either direction
 * (the table negates the answer when sorting descending).
 */
export function compareRate(
  a: number | null,
  b: number | null,
  order?: "ascend" | "descend" | null,
): number {
  if (a === null && b === null) return 0;
  const last = order === "descend" ? -1 : 1;
  if (a === null) return last;
  if (b === null) return -last;
  return a - b;
}

const CSV_HEAD = [
  "编号",
  "名称",
  "楼宇",
  "状态",
  "座位",
  "预约",
  "签到",
  "违约",
  "违约已作废",
  "学生取消",
  "系统取消",
  "没法判断",
  "还没结束",
  "签到率",
  "违约率",
  "签到用掉的座位小时",
  "开放的座位小时（估算）",
  "座位利用率（估算）",
];

/**
 * A cell Excel reads as text: quoted when it holds a comma, quote or line break, and with a
 * leading apostrophe when it would start a formula (names come from managers).
 */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The room table as CSV with a byte-order mark, so Excel opens the Chinese right. */
export function statsCsv(rooms: readonly StatsRoom[]): string {
  const lines = roomRows(rooms).map((r) =>
    [
      r.code,
      r.name,
      r.building,
      r.isActive ? "开放" : "已注销",
      r.seats,
      r.total,
      r.counts.checkedIn,
      r.counts.noShow,
      r.counts.noShowVoided,
      r.counts.cancelledByStudent,
      r.counts.cancelledBySystem,
      r.counts.unjudged,
      r.counts.pending,
      formatRate(r.checkInRate),
      formatRate(r.noShowRate),
      formatHours(r.usedSeatHours),
      formatHours(r.openSeatHours),
      formatRate(r.utilization),
    ]
      .map(csvCell)
      .join(","),
  );
  return `\uFEFF${[CSV_HEAD.join(","), ...lines].join("\r\n")}\r\n`;
}

export function csvFileName(query: StatsQuery): string {
  // Characters Windows and macOS refuse in a file name become a hyphen.
  const building = query.building?.replace(/[\\/:*?"<>|\s]+/g, "-");
  return `运营统计_${query.from}_${query.to}${building ? `_${building}` : ""}.csv`;
}

/* ---- the seat heat map: one hue, light to dark ---- */

/** How far up the scale `hours` sits, 0 to 1; 0 when nothing was booked anywhere. */
export function heatLevel(hours: number, max: number): number {
  return max > 0 ? Math.min(1, Math.max(0, hours / max)) : 0;
}

const HEAT_LIGHT = 95;
const HEAT_DARK = 42;

/** The sage ramp of design B, from barely tinted to the strong green. */
export function heatFill(level: number): string {
  const lightness = HEAT_LIGHT - (HEAT_LIGHT - HEAT_DARK) * level;
  const chroma = 0.03 + 0.07 * level;
  return `oklch(${lightness.toFixed(1)}% ${chroma.toFixed(3)} 168)`;
}

/** White text on the darker half of the ramp, ink on the lighter. */
export function heatInk(level: number): "light" | "dark" {
  return HEAT_LIGHT - (HEAT_LIGHT - HEAT_DARK) * level < 62 ? "light" : "dark";
}
