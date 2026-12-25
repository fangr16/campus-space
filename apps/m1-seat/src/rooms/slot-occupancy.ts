import { localParts } from "../reservations/reservation-rules";

export interface StatusSpan {
  seatId: string;
  from: Date;
  to: Date;
}

export interface SlotCount {
  from: Date;
  to: Date;
  free: number;
}

/**
 * Splits [range.from, range.to) into slots of `slotMinutes` and counts, for each, the listed
 * seats that no status touches. A status that only meets a slot's edge does not touch it;
 * statuses of unlisted (for example retired) seats are ignored; a partial last slot is dropped.
 */
export function slotOccupancy(
  seatIds: readonly string[],
  statuses: readonly StatusSpan[],
  range: { from: Date; to: Date },
  slotMinutes: number,
): SlotCount[] {
  const slot = slotMinutes * 60_000;
  const listed = new Set(seatIds);
  const counts: SlotCount[] = [];
  for (let start = range.from.getTime(); start + slot <= range.to.getTime(); start += slot) {
    const end = start + slot;
    const busy = new Set(
      statuses
        .filter((s) => listed.has(s.seatId) && s.from.getTime() < end && s.to.getTime() > start)
        .map((s) => s.seatId),
    );
    counts.push({ from: new Date(start), to: new Date(end), free: listed.size - busy.size });
  }
  return counts;
}

/**
 * The first instant at or after `date` that lies on the slot grid counted from local midnight,
 * which is where reservations may start (the time bar offers the same grid). A room that opens
 * at 07:30 with hour slots is therefore counted from 08:00.
 */
export function alignToSlot(date: Date, slotMinutes: number, timeZone: string): Date {
  const { minutes } = localParts(date, timeZone);
  const offset = (slotMinutes - (minutes % slotMinutes)) % slotMinutes;
  const floored = Math.floor(date.getTime() / 60_000) * 60_000;
  const extra = date.getTime() > floored && offset === 0 ? slotMinutes : offset;
  return new Date(floored + extra * 60_000);
}
