import type { RoomDto } from "@campus/contracts";
import { z } from "zod";

/** Request timestamps must include an offset or Z. */
export const BookingInputSchema = z
  .object({
    roomId: z.string().trim().min(1),
    purpose: z.string().trim().min(1),
    attendees: z.number().int().positive(),
    from: z
      .string()
      .datetime({ offset: true })
      .transform((value) => new Date(value)),
    to: z
      .string()
      .datetime({ offset: true })
      .transform((value) => new Date(value)),
  })
  .refine(({ from, to }) => from < to, { message: "from must precede to", path: ["to"] });

export type BookingInput = z.infer<typeof BookingInputSchema>;

/** Half-open intervals allow adjacent bookings. */
export function overlaps(a: { from: Date; to: Date }, b: { from: Date; to: Date }): boolean {
  return a.from < b.to && b.from < a.to;
}

/** Validate a same-day booking against the room's local opening hours. */
export function roomValidationError(
  input: BookingInput,
  room: Pick<RoomDto, "id" | "isActive" | "seatCount" | "openFrom" | "openTo">,
  timeZone: string,
): string | undefined {
  if (room.id !== input.roomId || !room.isActive) return "room unavailable";
  if (input.attendees > room.seatCount) return "capacity exceeded";
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = (date: Date) =>
    Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
  const start = parts(input.from);
  const end = parts(input.to);
  const clock = (p: Record<string, string>) => `${p.hour}:${p.minute}:${p.second}`;
  const date = (p: Record<string, string>) => `${p.year}-${p.month}-${p.day}`;
  if (
    date(start) !== date(end) ||
    clock(start) < `${room.openFrom}:00` ||
    clock(end) > `${room.openTo}:00` ||
    (clock(end) === `${room.openTo}:00` && input.to.getUTCMilliseconds() > 0)
  ) {
    return "outside opening hours";
  }
  return undefined;
}
