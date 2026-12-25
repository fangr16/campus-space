import { type ReservationRule, type SettingDto, SettingKey } from "@campus/contracts";
import { ApiClientError } from "../../lib/api-client";

/** Parameters the reservation form needs, parsed from GET /api/m1/settings. */
export interface ReservationFormSettings {
  maxHours: number;
  slotMinutes: number;
  timezone: string;
  /** Days a student may book in, today included; the server enforces the same setting. */
  bookAheadDays: number;
}

/**
 * How long after its start a slot may still be booked: 15 minutes; the booker then has 15 minutes
 * from booking to check in. The server enforces the same (reservation-rules.ts).
 */
export const BOOKABLE_AFTER_START_MS = 15 * 60_000;

/** Reads the settings keys; a missing or malformed number falls back so the form never offers nothing. */
export function parseFormSettings(settings: ReadonlyArray<SettingDto>): ReservationFormSettings {
  const get = (key: string, fallback: string) =>
    settings.find((s) => s.key === key)?.value ?? fallback;
  const positive = (key: string, fallback: number) => {
    const value = Number(get(key, String(fallback)));
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return {
    maxHours: positive(SettingKey.RESERVATION_MAX_HOURS, 4),
    slotMinutes: positive(SettingKey.RESERVATION_SLOT_MINUTES, 60),
    timezone: get(SettingKey.ROOM_TIMEZONE, "Asia/Shanghai"),
    bookAheadDays: positive(SettingKey.RESERVATION_BOOK_AHEAD_DAYS, 3),
  };
}

/** "HH:mm" to minutes since midnight. */
export function clockToMinutes(clock: string): number {
  const [h, m] = clock.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function minutesToClock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Calendar day (yyyy-mm-dd) of an instant in the given zone. */
export function localDay(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Minutes since local midnight of an instant in the given zone. */
export function localMinutes(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

/** Offset of a zone from UTC, in minutes, at the given instant. */
function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return Math.round((asUtc - instant.getTime()) / 60_000);
}

/**
 * The instant that corresponds to `day` at `minutes` past midnight in `timeZone`. Two passes
 * handle the (rare) case where the offset differs between the guess and the real instant.
 */
export function zonedToUtc(day: string, minutes: number, timeZone: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const naive = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 0, minutes);
  let guess = new Date(naive - zoneOffsetMinutes(new Date(naive), timeZone) * 60_000);
  guess = new Date(naive - zoneOffsetMinutes(guess, timeZone) * 60_000);
  return guess;
}

/** The days a student may pick: today and the next two days, as yyyy-mm-dd in the room zone. */
export function dayOptions(now: Date, timeZone: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) =>
    localDay(new Date(now.getTime() + i * 86_400_000), timeZone),
  );
}

/**
 * Start times (minutes since local midnight) a student may pick on `day`: slot boundaries from
 * opening to closing minus one slot, excluding anything before the current slot today.
 */
export function startOptions(
  day: string,
  room: { openFrom: string; openTo: string },
  settings: ReservationFormSettings,
  now: Date,
): number[] {
  const open = clockToMinutes(room.openFrom);
  const close = clockToMinutes(room.openTo);
  const first = Math.ceil(open / settings.slotMinutes) * settings.slotMinutes;
  const options: number[] = [];
  for (let t = first; t + settings.slotMinutes <= close; t += settings.slotMinutes) {
    const instant = zonedToUtc(day, t, settings.timezone);
    // A slot that started more than 15 minutes ago can no longer be booked.
    if (instant.getTime() + BOOKABLE_AFTER_START_MS >= now.getTime()) options.push(t);
  }
  return options;
}

/** Durations (in slots) allowed from a start time: up to maxHours and not past closing. */
export function durationOptions(
  start: number,
  room: { openTo: string },
  settings: ReservationFormSettings,
): number[] {
  const close = clockToMinutes(room.openTo);
  const maxSlots = Math.floor((settings.maxHours * 60) / settings.slotMinutes);
  const result: number[] = [];
  for (let n = 1; n <= maxSlots; n += 1) {
    if (start + n * settings.slotMinutes > close) break;
    result.push(n);
  }
  return result;
}

/** Builds the API payload for a chosen day, start and number of slots. */
export function buildWindow(
  day: string,
  start: number,
  slots: number,
  settings: ReservationFormSettings,
): { from: string; to: string } {
  return {
    from: zonedToUtc(day, start, settings.timezone).toISOString(),
    to: zonedToUtc(day, start + slots * settings.slotMinutes, settings.timezone).toISOString(),
  };
}

const RULE_MESSAGES: Record<ReservationRule, string> = {
  "whole-hour": "预约必须从时段边界开始和结束（默认整点）",
  duration: "时长不符合要求：至少一个时段，且不超过上限",
  "opening-hours": "所选时间不在自习室开放时间内",
  "in-the-past": "不能预约已经过去的时间",
  "user-overlap": "你在这个时段已经约了一个座位",
  "seat-overlap": "这个座位在这个时段已经被约了",
  "not-booked": "这条预约已经取消或结束了",
  "already-started": "签到已截止，不能再取消",
  "booking-closed": "这个时段开始已超过 15 分钟，不能再约了",
  "too-far-ahead": "超出了可以提前预约的天数",
  "too-many-upcoming": "你还没开始的预约已经到上限了，先取消一个再约",
  "seat-blocked": "这间自习室这个时段不开放预约",
  "check-in-not-open": "还没到签到时间：开始前 15 分钟才能签到",
  "check-in-closed": "已经过了签到时间：开始后 15 分钟内才能签到",
  "already-checked-in": "这条预约已经签到过了",
  "check-in-unavailable": "这间自习室还没有设置签到屏幕，请联系管理员",
  "wrong-code": "签到码不对，请看教室屏幕上的最新签到码",
  "code-expired": "这个签到码已经过期，请看教室屏幕上的最新签到码",
  "check-in-locked": "输错次数太多，请 10 分钟后再试",
};

/** Human-readable explanation of a rule name from error.details.rule. */
export function describeRule(rule: unknown, fallback: string): string {
  return typeof rule === "string" && rule in RULE_MESSAGES
    ? RULE_MESSAGES[rule as ReservationRule]
    : fallback;
}

const BLOCKED_BY: Record<string, string> = {
  M3_REPAIR: "这间自习室正在维修，暂时不能预约",
  M2_ROOM_BOOKING: "这间自习室这个时段被整间借用，不能预约",
};

/**
 * What to tell the student when a request fails: the broken rule when the server names one,
 * otherwise a plain reason by kind. Never the server's own (English) message (REQ-M1-13).
 */
export function describeError(error: unknown, fallback = "操作没有成功，请稍后再试"): string {
  if (!(error instanceof ApiClientError)) {
    // fetch rejects with a TypeError when the network or the server cannot be reached.
    return error instanceof TypeError ? "网络连接失败，请检查网络后重试" : fallback;
  }
  const details = error.details as { rule?: unknown; blockedBy?: unknown } | undefined;
  if (details?.rule === "seat-blocked" && typeof details.blockedBy === "string") {
    return BLOCKED_BY[details.blockedBy] ?? RULE_MESSAGES["seat-blocked"];
  }
  const rule = describeRule(details?.rule, "");
  if (rule) return rule;
  if (error.status === 401) return "登录已过期，请重新登录";
  if (error.status === 403) return "你没有权限做这件事";
  if (error.status === 404) return "没有找到，可能已经不存在或不对你开放";
  if (error.status >= 500) return "服务暂时不可用，请稍后再试";
  return fallback;
}

/** "11-06 10:00–12:00" style label in the room zone for lists. */
export function formatWindow(fromIso: string, toIso: string, timeZone: string): string {
  const fmt = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const time = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return `${fmt.format(new Date(fromIso))}–${time.format(new Date(toIso))}`;
}
