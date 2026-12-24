import { ReservationRule } from "@campus/contracts";
import { CHECK_IN_MARGIN_MS, checkInDeadline } from "../check-in/check-in-code";
import { clockToMinutes } from "../rooms/room-visibility";

/** Parameters that administrators can tune (settings table, REQ-M1-04 "参数可调"). */
export interface ReservationSettings {
  /** Longest single reservation, in hours. */
  maxHours: number;
  /** Booking granularity, in minutes; reservations start and end on a slot boundary. */
  slotMinutes: number;
  /** IANA zone the rooms live in; opening hours are expressed in it. */
  timezone: string;
  /** Days a student may book in, today included (REQ-M1-04, 组长 2026-12-23: 3). */
  bookAheadDays: number;
  /** Not-yet-started reservations one student may hold at once (组长 2026-12-23: 3). */
  maxUpcoming: number;
}

export interface ReservationWindow {
  from: Date;
  to: Date;
}

const MINUTE = 60_000;
const formatters = new Map<string, Intl.DateTimeFormat>();

/** Calendar day and minutes since local midnight of an instant in the given zone. */
export function localParts(date: Date, timeZone: string): { day: string; minutes: number } {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    formatters.set(timeZone, fmt);
  }
  const parts: Record<string, string> = {};
  for (const p of fmt.formatToParts(date)) if (p.type !== "literal") parts[p.type] = p.value;
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** Start of the slot that contains `now`; a reservation may not begin before it. */
export function startOfCurrentSlot(now: Date, slotMinutes: number): Date {
  const slot = slotMinutes * MINUTE;
  return new Date(Math.floor(now.getTime() / slot) * slot);
}

const DAY_MS = 24 * 60 * MINUTE;

/** The instants [from, to) of a local calendar day (YYYY-MM-DD) in the zone. */
export function localDayRange(day: string, timeZone: string): { from: Date; to: Date } {
  const midnight = (date: string) => {
    // The zone's offset at noon UTC of that day; local midnight is UTC midnight minus it.
    const noon = localParts(new Date(`${date}T12:00:00Z`), timeZone);
    const dayShift = noon.day === date ? 0 : noon.day > date ? 24 * 60 : -24 * 60;
    const offset = noon.minutes + dayShift - 12 * 60;
    return new Date(Date.parse(`${date}T00:00:00Z`) - offset * MINUTE);
  };
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  return { from: midnight(day), to: midnight(next) };
}

/**
 * The current slot may be booked up to 15 minutes after it started. Its check-in then stays open
 * 15 minutes from the booking (checkInDeadline), so a late booker is never a no-show by default.
 */
export const BOOKABLE_AFTER_START_MS = CHECK_IN_MARGIN_MS;

/** Local day and minutes of an end; an end at midnight is 24:00 of the day the window started. */
function endParts(to: Date, startDay: string, timeZone: string): { day: string; minutes: number } {
  const end = localParts(to, timeZone);
  if (
    end.minutes === 0 &&
    end.day !== startDay &&
    localParts(new Date(to.getTime() - 1), timeZone).day === startDay
  ) {
    return { day: startDay, minutes: 24 * 60 };
  }
  return end;
}

/** The local day (YYYY-MM-DD) `days` days after the one that contains `now`. */
function localDayAfter(now: Date, days: number, timeZone: string): string {
  return localParts(new Date(now.getTime() + days * DAY_MS), timeZone).day;
}

function onSlotBoundary(date: Date, slotMinutes: number, timeZone: string): boolean {
  if (date.getUTCSeconds() !== 0 || date.getUTCMilliseconds() !== 0) return false;
  return localParts(date, timeZone).minutes % slotMinutes === 0;
}

/**
 * Checks a requested window against the booking rules of REQ-M1-04 and REQ-M1-02 and names
 * the first rule it breaks, or null when the window is acceptable. Pure: the caller passes
 * `now`, so every branch is unit-testable and the scheduler can reuse it.
 *
 * Order: shape (to after from) → slot alignment → duration bounds → not in the past → check-in
 * still open → within the book-ahead days → inside opening hours on a single local day.
 *
 * The current slot may be booked until 15 minutes after its start (BOOKABLE_AFTER_START_MS); the
 * booker then gets 15 minutes from booking to check in (REQ-M1-05, REQ-M1-06).
 */
export function validateReservationWindow(
  window: ReservationWindow,
  room: { openFrom: string; openTo: string },
  settings: ReservationSettings,
  now: Date,
): ReservationRule | null {
  const { from, to } = window;
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
    return ReservationRule.DURATION;
  }
  if (
    !onSlotBoundary(from, settings.slotMinutes, settings.timezone) ||
    !onSlotBoundary(to, settings.slotMinutes, settings.timezone)
  ) {
    return ReservationRule.WHOLE_HOUR;
  }
  const minutes = (to.getTime() - from.getTime()) / MINUTE;
  if (minutes < settings.slotMinutes || minutes > settings.maxHours * 60) {
    return ReservationRule.DURATION;
  }
  if (from < startOfCurrentSlot(now, settings.slotMinutes)) return ReservationRule.IN_THE_PAST;
  if (now.getTime() > from.getTime() + BOOKABLE_AFTER_START_MS)
    return ReservationRule.BOOKING_CLOSED;

  const start = localParts(from, settings.timezone);
  if (start.day > localDayAfter(now, settings.bookAheadDays - 1, settings.timezone)) {
    return ReservationRule.TOO_FAR_AHEAD;
  }
  if (!insideOpeningHours(window, room, settings.timezone)) return ReservationRule.OPENING_HOURS;
  return null;
}

/** True when the window lies on a single local day inside the room's opening hours. */
export function insideOpeningHours(
  window: ReservationWindow,
  room: { openFrom: string; openTo: string },
  timeZone: string,
): boolean {
  const start = localParts(window.from, timeZone);
  const end = endParts(window.to, start.day, timeZone);
  return (
    start.day === end.day &&
    start.minutes >= clockToMinutes(room.openFrom) &&
    end.minutes <= clockToMinutes(room.openTo)
  );
}

/**
 * Why the student may not cancel a booked reservation at `now`, or null when they may: until its
 * check-in closes, so a student who cannot come frees the seat instead of becoming a no-show
 * (组长 2026-12-22: 开始后、签到前能取消，不记违约). Checking in early does not bind them before the
 * start (组长 2026-12-24); once it has started a checked-in seat is kept, as leaving early is not
 * offered.
 */
export function cancelRule(
  reservation: { from: Date; bookedAt: Date; checkedInAt: Date | null },
  now: Date,
): ReservationRule | null {
  if (reservation.checkedInAt && now >= reservation.from) {
    return ReservationRule.ALREADY_CHECKED_IN;
  }
  if (now > checkInDeadline(reservation.from, reservation.bookedAt)) {
    return ReservationRule.ALREADY_STARTED;
  }
  return null;
}
