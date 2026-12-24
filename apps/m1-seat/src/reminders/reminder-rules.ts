import { NotificationTemplate } from "@campus/contracts";
import { checkInDeadline } from "../check-in/check-in-code";

/**
 * REQ-M1-06: remind 15 minutes before, again 10 minutes after, cancel once check-in has closed.
 * Check-in is open up to and including 15 minutes after the start (check-in-code.ts), so the
 * cancellation starts strictly after that instant and the two can never both be allowed.
 */
export const REMIND_BEFORE_MS = 15 * 60_000;
export const LATE_AFTER_MS = 10 * 60_000;
export const NO_SHOW_AFTER_MS = 15 * 60_000;

/**
 * Two successful scans further apart than this mean M1 was not reliably running in between,
 * so students may not have been able to check in. Never below 5 minutes.
 */
export const MIN_AVAILABILITY_GAP_MS = 5 * 60_000;

export function availabilityGap(intervalMs: number): number {
  return Math.max(MIN_AVAILABILITY_GAP_MS, 3 * intervalMs);
}

/** The message-center templates M1 sends; each is also the `kind` of a queued notice. */
export const SeatNotice = {
  CHECK_IN_OPEN: NotificationTemplate.SEAT_CHECK_IN_OPEN,
  CHECK_IN_LATE: NotificationTemplate.SEAT_CHECK_IN_LATE,
  NO_SHOW: NotificationTemplate.SEAT_NO_SHOW,
  ROOM_REPAIR: NotificationTemplate.SEAT_CANCELLED_ROOM_REPAIR,
  ROOM_BOOKING: NotificationTemplate.SEAT_CANCELLED_ROOM_BOOKING,
  RETIRED: NotificationTemplate.SEAT_CANCELLED_RETIRED,
  HOURS_CHANGED: NotificationTemplate.SEAT_CANCELLED_HOURS_CHANGED,
} as const;
export type SeatNotice = (typeof SeatNotice)[keyof typeof SeatNotice];

const KINDS: ReadonlySet<string> = new Set(Object.values(SeatNotice));

export function isSeatNotice(kind: string): kind is SeatNotice {
  return KINDS.has(kind);
}

/** When each reminder is due at `now`, as ranges of the reservation's start. */
export function reminderWindows(now: Date): {
  open: { fromAfter: Date; fromAtMost: Date };
  late: { fromAfter: Date; fromAtMost: Date };
} {
  const t = now.getTime();
  return {
    // From 15 minutes before the start until the start.
    open: { fromAfter: now, fromAtMost: new Date(t + REMIND_BEFORE_MS) },
    // From 10 minutes after the start (or the booking, if later) until check-in closes at 15.
    late: { fromAfter: new Date(t - NO_SHOW_AFTER_MS), fromAtMost: new Date(t - LATE_AFTER_MS) },
  };
}

/**
 * Which reservations are no-shows at `now`, given that M1 has been running without a gap since
 * `watchedSince` (see `availabilityGap`). Check-in closes 15 minutes after the start or after the
 * booking, whichever is later (checkInDeadline), and opens 15 minutes before the start, or at the
 * booking for a late booker.
 */
export function noShowWindow(
  now: Date,
  watchedSince: Date,
): { startedAndBookedBefore: Date; watchedSince: Date; openedAtLeast: Date; toAfter: Date } {
  return {
    // Check-in has closed: both the start and the booking lie more than 15 minutes back.
    startedAndBookedBefore: new Date(now.getTime() - NO_SHOW_AFTER_MS),
    // M1 was running for the whole check-in window: it opened after `watchedSince`, that is
    // the start is at least 15 minutes later or the booking itself came later. Otherwise the
    // student may not have been able to check in, and is not blamed for it.
    watchedSince,
    openedAtLeast: new Date(watchedSince.getTime() + REMIND_BEFORE_MS),
    // The reservation has not ended, so there is a seat to give back.
    toAfter: now,
  };
}

/** When the reservation's check-in window opened: 15 minutes before the start, or at booking. */
export function checkInOpened(from: Date, bookedAt: Date): Date {
  return new Date(Math.max(from.getTime() - REMIND_BEFORE_MS, bookedAt.getTime()));
}

export interface NoticeSubject {
  from: Date;
  /** When the reservation was booked; it can move the check-in deadline (checkInDeadline). */
  bookedAt: Date;
  status: "BOOKED" | "CANCELLED";
  checkedInAt: Date | null;
}

/**
 * Whether a queued notice should be dropped instead of delivered at `now`. "Starting soon" only
 * makes sense before the start, "not checked in yet" only while check-in is open; both are moot
 * once the reservation is checked in or cancelled. Cancellation notices always go out.
 */
export function isStale(kind: SeatNotice, subject: NoticeSubject, now: Date): boolean {
  if (kind !== SeatNotice.CHECK_IN_OPEN && kind !== SeatNotice.CHECK_IN_LATE) return false;
  if (subject.status !== "BOOKED" || subject.checkedInAt) return true;
  if (kind === SeatNotice.CHECK_IN_OPEN) return now >= subject.from;
  return now > checkInDeadline(subject.from, subject.bookedAt);
}

/** The notice M1 owes the student when a room block cancels their reservation (REQ-X-06). */
export function blockNotice(source: "M2_ROOM_BOOKING" | "M3_REPAIR"): SeatNotice {
  return source === "M3_REPAIR" ? SeatNotice.ROOM_REPAIR : SeatNotice.ROOM_BOOKING;
}

const labelFormatters = new Map<string, Intl.DateTimeFormat>();

/** "12月23日 14:00": the start as the student reads it, in M1's configured time zone. */
export function startLabel(from: Date, timeZone: string): string {
  let fmt = labelFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    labelFormatters.set(timeZone, fmt);
  }
  const parts = Object.fromEntries(fmt.formatToParts(from).map((p) => [p.type, p.value]));
  return `${parts.month}月${parts.day}日 ${parts.hour}:${parts.minute}`;
}
