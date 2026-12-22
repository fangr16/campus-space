import type { RoomBlockRequest, RoomReleaseRequest } from "@campus/contracts";
import type { BookingStatus } from "./booking-status";

export abstract class SeatBlocker {
  abstract block(input: RoomBlockRequest): Promise<void>;
  abstract release(input: RoomReleaseRequest): Promise<void>;
}

interface BookingWindow {
  id: string;
  roomId: string;
  from: Date;
  to: Date;
}

/** Called inside the local transaction after claiming a legal state change. */
export async function writeBookingTransition(
  blocker: SeatBlocker | undefined,
  booking: BookingWindow,
  from: BookingStatus,
  to: BookingStatus,
): Promise<void> {
  if (from === "PENDING" && to === "APPROVED") {
    if (!blocker) throw new Error("seat blocker is not configured");
    await blocker.block({
      roomId: booking.roomId,
      source: "M2_ROOM_BOOKING",
      refId: booking.id,
      from: booking.from.toISOString(),
      to: booking.to.toISOString(),
    });
  } else if (from === "APPROVED" && to === "CANCELLED") {
    if (!blocker) throw new Error("seat blocker is not configured");
    await blocker.release({ roomId: booking.roomId, source: "M2_ROOM_BOOKING", refId: booking.id });
  }
}
