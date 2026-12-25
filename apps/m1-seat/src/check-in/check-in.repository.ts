import type { ReservationDto } from "@campus/contracts";
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RESERVATION_INCLUDE, toDto } from "../reservations/reservations.repository";

/** Wrong codes in a row before check-in is locked, and for how long. */
export const MAX_CHECK_IN_FAILURES = 5;
export const CHECK_IN_LOCK_MS = 10 * 60_000;

export interface CheckInTarget {
  id: string;
  userId: string;
  roomId: string;
  status: "BOOKED" | "CANCELLED";
  from: Date;
  /** When it was booked; a slot booked after it started gets 15 minutes from then to check in. */
  createdAt: Date;
  checkedInAt: Date | null;
  checkInLockedUntil: Date | null;
}

export interface ScreenRecord {
  roomId: string;
  keyHash: string;
  secret: string;
}

export interface ScreenView {
  roomCode: string;
  roomName: string;
  seatCount: number;
  freeNow: number;
}

/** Data access for check-in (REQ-M1-05) and the classroom screen. */
@Injectable()
export class CheckInRepository {
  constructor(private readonly prisma: PrismaService) {}

  findReservation(id: string): Promise<CheckInTarget | null> {
    return this.prisma.reservation.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        roomId: true,
        status: true,
        from: true,
        createdAt: true,
        checkedInAt: true,
        checkInLockedUntil: true,
      },
    });
  }

  findScreen(roomId: string): Promise<ScreenRecord | null> {
    return this.prisma.roomScreen.findUnique({
      where: { roomId },
      select: { roomId: true, keyHash: true, secret: true },
    });
  }

  /** Creates or replaces the room's screen; the old link and codes stop working at once. */
  async saveScreen(roomId: string, keyHash: string, secret: string): Promise<void> {
    await this.prisma.roomScreen.upsert({
      where: { roomId },
      create: { roomId, keyHash, secret },
      update: { keyHash, secret },
    });
  }

  /**
   * Records the check-in only while the reservation is still booked and not checked in, so a
   * cancellation that lands in between wins; null when it did not apply.
   */
  async markCheckedIn(id: string, at: Date): Promise<ReservationDto | null> {
    const { count } = await this.prisma.reservation.updateMany({
      where: { id, status: "BOOKED", checkedInAt: null },
      data: { checkedInAt: at, checkInFailures: 0, checkInLockedUntil: null },
    });
    if (count === 0) return null;
    const row = await this.prisma.reservation.findUniqueOrThrow({
      where: { id },
      include: RESERVATION_INCLUDE,
    });
    return toDto(row);
  }

  /**
   * Takes one attempt before the code is judged, as a single UPDATE so parallel requests queue
   * on the row: each counts as a failure up front (a success resets the count), the fifth in a
   * row sets a ten-minute lock, and later requests find the lock and change nothing.
   * Returns null when check-in is locked; otherwise the lock this attempt set, if any.
   */
  async reserveAttempt(id: string, at: Date): Promise<{ lockedUntil: Date | null } | null> {
    const lockUntil = new Date(at.getTime() + CHECK_IN_LOCK_MS);
    // Columns are UTC timestamps without zone, as Prisma writes them; cast parameters the same way.
    const atUtc = at.toISOString();
    const lockUtc = lockUntil.toISOString();
    const rows = await this.prisma.$queryRaw<{ lockedNow: boolean }[]>`
      UPDATE "reservations"
      SET "checkInFailures" = CASE WHEN "checkInFailures" + 1 >= ${MAX_CHECK_IN_FAILURES}
            THEN 0 ELSE "checkInFailures" + 1 END,
          "checkInLockedUntil" = CASE WHEN "checkInFailures" + 1 >= ${MAX_CHECK_IN_FAILURES}
            THEN (${lockUtc}::timestamptz AT TIME ZONE 'UTC') ELSE NULL END,
          "updatedAt" = (${atUtc}::timestamptz AT TIME ZONE 'UTC')
      WHERE "id" = ${id}
        AND ("checkInLockedUntil" IS NULL
          OR "checkInLockedUntil" <= (${atUtc}::timestamptz AT TIME ZONE 'UTC'))
      RETURNING ("checkInLockedUntil" IS NOT NULL) AS "lockedNow"`;
    const row = rows[0];
    if (!row) return null;
    return { lockedUntil: row.lockedNow ? lockUntil : null };
  }

  /** Room names and how many active seats nobody holds at `now`, for the screen. */
  async screenView(roomId: string, now: Date): Promise<ScreenView | null> {
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      select: { code: true, name: true },
    });
    if (!room) return null;
    const [seatCount, busy] = await Promise.all([
      this.prisma.seat.count({ where: { roomId, isActive: true } }),
      this.prisma.seat.count({
        where: {
          roomId,
          isActive: true,
          statuses: { some: { from: { lte: now }, to: { gt: now } } },
        },
      }),
    ]);
    return { roomCode: room.code, roomName: room.name, seatCount, freeNow: seatCount - busy };
  }
}
