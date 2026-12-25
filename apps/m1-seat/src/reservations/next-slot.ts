import { ReservationRule } from "@campus/contracts";
import { alignToSlot } from "../rooms/slot-occupancy";
import {
  type ReservationSettings,
  type ReservationWindow,
  validateReservationWindow,
} from "./reservation-rules";

const MINUTE = 60_000;

/** The wanted length capped at the longest reservation allowed, in whole slots (at least one). */
export function bookableMinutes(wanted: number, settings: ReservationSettings): number {
  const slot = settings.slotMinutes;
  const longest = Math.max(slot, Math.floor((settings.maxHours * 60) / slot) * slot);
  return Math.min(longest, Math.max(slot, Math.floor(wanted / slot) * slot));
}

/**
 * The earliest window of `minutes` (already a bookable length) that passes every booking rule and
 * overlaps nothing in `busy`: the seat's statuses and the student's own reservations. The search
 * starts at the slot under way, which is offered while it may still be booked (15 minutes after
 * its start, 组长 2026-12-24), then moves on slot by slot. Null when none starts within the
 * book-ahead days.
 */
export function nextFreeSlot(
  now: Date,
  minutes: number,
  room: { openFrom: string; openTo: string },
  settings: ReservationSettings,
  busy: readonly ReservationWindow[],
): ReservationWindow | null {
  const step = settings.slotMinutes * MINUTE;
  // Every candidate after the last book-ahead day is too far ahead, so this bounds the loop.
  const candidates = Math.ceil(((settings.bookAheadDays + 1) * 24 * 60) / settings.slotMinutes);
  // The slot under way starts one step before the next boundary (or at `now` on a boundary).
  const next = alignToSlot(now, settings.slotMinutes, settings.timezone).getTime();
  const first = next === now.getTime() ? next : next - step;
  for (let i = 0; i < candidates; i++) {
    const from = new Date(first + i * step);
    const window = { from, to: new Date(from.getTime() + minutes * MINUTE) };
    const rule = validateReservationWindow(window, room, settings, now);
    if (rule === ReservationRule.TOO_FAR_AHEAD) return null;
    if (rule !== null) continue;
    if (!busy.some((b) => b.from < window.to && b.to > window.from)) return window;
  }
  return null;
}
