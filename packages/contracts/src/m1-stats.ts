import { z } from "zod";
import { ClockTimeSchema, GridCoordinateSchema, PowerOutletDtoSchema } from "./m1";

/*
 * M1 operations statistics (REQ-M1-08, TASK-083): how rooms and seats were booked over a range
 * of local days. Served under /api/m1/admin/stats to whoever holds "看运营统计" right now.
 * Aggregates only; no student appears (组长 2026-12-24). A reservation belongs to the local day
 * (M1's zone) it starts on.
 */

/** Longest range one request may cover, in days. */
export const MAX_STATS_DAYS = 366;

const DAY_MS = 86_400_000;

const StatsDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
  .refine((day) => {
    const at = Date.parse(`${day}T00:00:00Z`);
    return !Number.isNaN(at) && new Date(at).toISOString().startsWith(day);
  }, "no such day");

/** Days from `from` to `to`, both included; 1 for a single day. */
export function statsDayCount(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
}

/** Every local day from `from` to `to`, both included. */
export function statsDays(from: string, to: string): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  return Array.from({ length: statsDayCount(from, to) }, (_, i) =>
    new Date(start + i * DAY_MS).toISOString().slice(0, 10),
  );
}

const range = { from: StatsDaySchema, to: StatsDaySchema };

function checkRange(value: { from: string; to: string }, ctx: z.RefinementCtx) {
  const days = statsDayCount(value.from, value.to);
  if (days < 1) ctx.addIssue({ code: "custom", path: ["to"], message: "to is before from" });
  if (days > MAX_STATS_DAYS) {
    ctx.addIssue({ code: "custom", path: ["to"], message: `at most ${MAX_STATS_DAYS} days` });
  }
}

/** GET /api/m1/admin/stats?from=&to=&building= */
export const StatsQuerySchema = z
  .object({ ...range, building: z.string().trim().min(1).max(50).optional() })
  .superRefine(checkRange);
export type StatsQuery = z.infer<typeof StatsQuerySchema>;

/** GET /api/m1/admin/stats/rooms/:id?from=&to= */
export const RoomStatsQuerySchema = z.object(range).superRefine(checkRange);
export type RoomStatsQuery = z.infer<typeof RoomStatsQuerySchema>;

/* ----------------------------------------------------------------------------------------- */
/* What became of each reservation                                                            */
/* ----------------------------------------------------------------------------------------- */

/**
 * Every reservation falls in exactly one of these:
 * - checkedIn: checked in and not cancelled;
 * - noShow / noShowVoided: cancelled 15 minutes after the start without check-in, the
 *   violation standing or voided by a manager;
 * - cancelledByStudent: the student cancelled;
 * - cancelledBySystem: cancelled for a repair, a whole-room booking, a retired room or new
 *   opening hours;
 * - unjudged: over without check-in and without a violation, because the room has no screen
 *   or M1 was not running through its check-in window;
 * - pending: not over and not checked in yet.
 */
const count = z.number().int().nonnegative();
export const OutcomeCountsSchema = z.object({
  checkedIn: count,
  noShow: count,
  noShowVoided: count,
  cancelledByStudent: count,
  cancelledBySystem: count,
  unjudged: count,
  pending: count,
});
export type OutcomeCounts = z.infer<typeof OutcomeCountsSchema>;
export type Outcome = keyof OutcomeCounts;

export const OUTCOMES = Object.keys(OutcomeCountsSchema.shape) as Outcome[];

export const NO_OUTCOMES: OutcomeCounts = Object.freeze({
  checkedIn: 0,
  noShow: 0,
  noShowVoided: 0,
  cancelledByStudent: 0,
  cancelledBySystem: 0,
  unjudged: 0,
  pending: 0,
});

export function addOutcomes(a: OutcomeCounts, b: OutcomeCounts): OutcomeCounts {
  return Object.fromEntries(OUTCOMES.map((o) => [o, a[o] + b[o]])) as OutcomeCounts;
}

export function totalOf(counts: OutcomeCounts): number {
  return OUTCOMES.reduce((sum, o) => sum + counts[o], 0);
}

export function cancelledOf(counts: OutcomeCounts): number {
  return counts.cancelledByStudent + counts.cancelledBySystem;
}

/**
 * Reservations whose student was due to check in and whose result is known (组长 2026-12-24:
 * 只算结果已知的). Cancelled, unjudged and pending ones are counted apart, never in a rate.
 */
export function judgedOf(counts: OutcomeCounts): number {
  return counts.checkedIn + counts.noShow + counts.noShowVoided;
}

/** Share of judged reservations checked into; null when none was judged. */
export function checkInRate(counts: OutcomeCounts): number | null {
  const judged = judgedOf(counts);
  return judged === 0 ? null : counts.checkedIn / judged;
}

/** Share of judged reservations that left a standing violation; null when none was judged. */
export function noShowRate(counts: OutcomeCounts): number | null {
  const judged = judgedOf(counts);
  return judged === 0 ? null : counts.noShow / judged;
}

/* ----------------------------------------------------------------------------------------- */
/* Answers                                                                                    */
/* ----------------------------------------------------------------------------------------- */

const hours = z.number().nonnegative();

/** One room over the range. Rooms retired before it are listed only when they were booked. */
export const StatsRoomSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  building: z.string(),
  isActive: z.boolean(),
  /** Opening hours today. */
  openFrom: ClockTimeSchema,
  openTo: ClockTimeSchema,
  /** Active seats today; 0 for a retired room. */
  seats: count,
  counts: OutcomeCountsSchema,
  /**
   * Seat-hours students checked in for, up to now, on seats open today: the same seats the
   * open seat-hours count, so retired seats and rooms never lift utilization.
   */
  usedSeatHours: hours,
  /**
   * Seat-hours the room was open for, up to now, estimated from today's active seats and
   * opening hours (组长 2026-12-24: 做，标明是估算). 0 for a retired room.
   */
  openSeatHours: hours,
});
export type StatsRoom = z.infer<typeof StatsRoomSchema>;

/** Used over open seat-hours; null when the room was not open (retired, no seats, future). */
export function utilization(room: Pick<StatsRoom, "usedSeatHours" | "openSeatHours">) {
  return room.openSeatHours > 0 ? room.usedSeatHours / room.openSeatHours : null;
}

export const StatsDayRowSchema = z.object({ day: z.string(), counts: OutcomeCountsSchema });
export type StatsDayRow = z.infer<typeof StatsDayRowSchema>;

/**
 * Seat-hours booked in one local clock hour (0–23) over the whole range, by what became of the
 * booking (组长 2026-12-24: 签到用了 + 约了没来). A no-show counts for its whole planned window,
 * since it kept others from booking it; cancelled bookings do not count.
 */
export const StatsHourRowSchema = z.object({
  hour: z.number().int().min(0).max(23),
  checkedIn: hours,
  /** No-shows, voided or not, and unjudged bookings. */
  missed: hours,
  pending: hours,
});
export type StatsHourRow = z.infer<typeof StatsHourRowSchema>;

const rangeAnswer = {
  from: z.string(),
  to: z.string(),
  days: z.number().int().positive(),
  /** Every local day of the range in order, quiet days included. */
  daily: z.array(StatsDayRowSchema),
  /** Every clock hour 0–23 in order. */
  hourly: z.array(StatsHourRowSchema),
};

export const StatsOverviewSchema = z.object({
  ...rangeAnswer,
  /** Every building with a room, for the filter. */
  buildings: z.array(z.string()),
  rooms: z.array(StatsRoomSchema),
});
export type StatsOverview = z.infer<typeof StatsOverviewSchema>;

export const StatsSeatSchema = z.object({
  id: z.string(),
  code: z.string(),
  x: GridCoordinateSchema,
  y: GridCoordinateSchema,
  isActive: z.boolean(),
  counts: OutcomeCountsSchema,
  /** Planned seat-hours of bookings not cancelled (checked in, missed or pending). */
  bookedHours: hours,
  /** Checked-in seat-hours up to now; 0 for a retired seat, as in usedSeatHours. */
  usedHours: hours,
});
export type StatsSeat = z.infer<typeof StatsSeatSchema>;

export const RoomStatsSchema = z.object({
  ...rangeAnswer,
  room: StatsRoomSchema.extend({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }),
  /** Every seat the room ever had, retired ones included. */
  seats: z.array(StatsSeatSchema),
  outlets: z.array(PowerOutletDtoSchema),
});
export type RoomStats = z.infer<typeof RoomStatsSchema>;

/** Totals of a list of rooms. */
export function sumRooms(rooms: readonly StatsRoom[]) {
  return rooms.reduce(
    (sum, room) => ({
      counts: addOutcomes(sum.counts, room.counts),
      seats: sum.seats + room.seats,
      usedSeatHours: sum.usedSeatHours + room.usedSeatHours,
      openSeatHours: sum.openSeatHours + room.openSeatHours,
    }),
    { counts: NO_OUTCOMES, seats: 0, usedSeatHours: 0, openSeatHours: 0 },
  );
}
