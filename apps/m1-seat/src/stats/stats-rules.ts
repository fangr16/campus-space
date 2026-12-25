import {
  addOutcomes,
  NO_OUTCOMES,
  OUTCOMES,
  type Outcome,
  type OutcomeCounts,
  type StatsDayRow,
  type StatsHourRow,
} from "@campus/contracts";
import { clockToMinutes } from "../rooms/room-visibility";

/* Pure arithmetic of the operations statistics (REQ-M1-08, TASK-083). */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** One group of reservations as the database counted them. */
export interface OutcomeRow {
  key: string;
  outcome: Outcome;
  n: number;
  /** Planned seat-hours of the group. */
  plannedHours: number;
  /** Seat-hours checked in for, up to now; 0 unless the group is checkedIn. */
  usedHours: number;
}

export interface KeyTotals {
  counts: OutcomeCounts;
  /** Planned seat-hours of bookings not cancelled: checked in, missed or pending. */
  bookedHours: number;
  usedHours: number;
}

export const NO_TOTALS: KeyTotals = Object.freeze({
  counts: NO_OUTCOMES,
  bookedHours: 0,
  usedHours: 0,
});

const CANCELLED: ReadonlySet<Outcome> = new Set(["cancelledByStudent", "cancelledBySystem"]);

export function isOutcome(value: string): value is Outcome {
  return (OUTCOMES as string[]).includes(value);
}

/** Folds grouped rows into totals per key (a room or a seat id). */
export function totalsByKey(rows: readonly OutcomeRow[]): Map<string, KeyTotals> {
  const totals = new Map<string, KeyTotals>();
  for (const row of rows) {
    const before = totals.get(row.key) ?? NO_TOTALS;
    totals.set(row.key, {
      counts: addOutcomes(before.counts, { ...NO_OUTCOMES, [row.outcome]: row.n }),
      bookedHours: before.bookedHours + (CANCELLED.has(row.outcome) ? 0 : row.plannedHours),
      usedHours: before.usedHours + row.usedHours,
    });
  }
  return totals;
}

export function sumTotals(totals: Iterable<KeyTotals>): KeyTotals {
  let sum = NO_TOTALS;
  for (const t of totals) {
    sum = {
      counts: addOutcomes(sum.counts, t.counts),
      bookedHours: sum.bookedHours + t.bookedHours,
      usedHours: sum.usedHours + t.usedHours,
    };
  }
  return sum;
}

/** Every day of the range in order, with what the database counted on it. */
export function dailyRows(
  days: readonly string[],
  rows: ReadonlyArray<{ day: string; outcome: Outcome; n: number }>,
): StatsDayRow[] {
  const byDay = new Map<string, OutcomeCounts>();
  for (const row of rows) {
    const before = byDay.get(row.day) ?? NO_OUTCOMES;
    byDay.set(row.day, addOutcomes(before, { ...NO_OUTCOMES, [row.outcome]: row.n }));
  }
  return days.map((day) => ({ day, counts: byDay.get(day) ?? NO_OUTCOMES }));
}

const HOUR_BAR: Record<Outcome, keyof Omit<StatsHourRow, "hour"> | null> = {
  checkedIn: "checkedIn",
  noShow: "missed",
  noShowVoided: "missed",
  unjudged: "missed",
  pending: "pending",
  cancelledByStudent: null,
  cancelledBySystem: null,
};

/**
 * Clock hours 0–23 in order, each split into checked in, missed and pending seat-hours
 * (组长 2026-12-24: 签到用了 + 约了没来). Cancelled bookings never count.
 */
export function hourlyRows(
  rows: ReadonlyArray<{ hour: number; outcome: Outcome; seatHours: number }>,
): StatsHourRow[] {
  const hours: StatsHourRow[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    checkedIn: 0,
    missed: 0,
    pending: 0,
  }));
  for (const row of rows) {
    const bar = HOUR_BAR[row.outcome];
    const slot = hours[row.hour];
    if (bar && slot) hours[row.hour] = { ...slot, [bar]: slot[bar] + row.seatHours };
  }
  return hours.map((h) => ({
    hour: h.hour,
    checkedIn: roundHours(h.checkedIn),
    missed: roundHours(h.missed),
    pending: roundHours(h.pending),
  }));
}

/**
 * Seat-hours a room was open for on the given local days, up to `now`, estimated from its
 * active seats and opening hours today (组长 2026-12-24: 做，标明是估算). `dayStarts` are the
 * local midnights; opening hours are minutes after them, exact in zones without daylight
 * saving such as Asia/Shanghai. A retired room or one without seats was open for none.
 */
export function openSeatHours(
  room: { isActive: boolean; seats: number; openFrom: string; openTo: string },
  dayStarts: readonly Date[],
  now: Date,
): number {
  if (!room.isActive || room.seats === 0) return 0;
  const open = clockToMinutes(room.openFrom) * MINUTE;
  const close = clockToMinutes(room.openTo) * MINUTE;
  let openMs = 0;
  for (const start of dayStarts) {
    const from = start.getTime() + open;
    const to = Math.min(start.getTime() + close, now.getTime());
    if (to > from) openMs += to - from;
  }
  return roundHours((room.seats * openMs) / HOUR);
}

/** Hours to the hundredth, so sums of floats read as the half hours they are. */
export function roundHours(hours: number): number {
  return Math.round(hours * 100) / 100;
}
