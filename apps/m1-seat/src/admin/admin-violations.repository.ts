import { type AdminViolation, MAX_VIOLATIONS_LISTED } from "@campus/contracts";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";

export interface ViolationFilter {
  roomId?: string;
  /** Reservations that started inside this range. */
  started?: { from: Date; to: Date };
  /** Part of the username or name recorded at booking time. */
  student?: string;
}

const INCLUDE = {
  reservation: {
    select: {
      roomId: true,
      from: true,
      to: true,
      userId: true,
      username: true,
      userDisplayName: true,
      seat: { select: { code: true, room: { select: { name: true } } } },
    },
  },
} as const;

/** No-show records for the violations page (REQ-M1-06 item 11). */
@Injectable()
export class AdminViolationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(filter: ViolationFilter): Promise<AdminViolation[]> {
    const reservation: Prisma.ReservationWhereInput = {};
    if (filter.roomId) reservation.roomId = filter.roomId;
    if (filter.started) reservation.from = { gte: filter.started.from, lt: filter.started.to };
    if (filter.student) {
      const contains = { contains: filter.student, mode: "insensitive" as const };
      reservation.OR = [{ username: contains }, { userDisplayName: contains }];
    }
    const rows = await this.prisma.violation.findMany({
      where: { reservation },
      orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
      take: MAX_VIOLATIONS_LISTED,
      include: INCLUDE,
    });
    return rows.map((row) => ({
      id: row.id,
      reservationId: row.reservationId,
      roomId: row.reservation.roomId,
      roomName: row.reservation.seat.room.name,
      seatCode: row.reservation.seat.code,
      from: row.reservation.from.toISOString(),
      to: row.reservation.to.toISOString(),
      occurredAt: row.occurredAt.toISOString(),
      student: {
        id: row.reservation.userId,
        username: row.reservation.username,
        displayName: row.reservation.userDisplayName,
      },
      voided:
        row.voidedAt && row.voidedByName && row.voidReason
          ? { at: row.voidedAt.toISOString(), byName: row.voidedByName, reason: row.voidReason }
          : null,
    }));
  }

  /** Voids those of `ids` not voided yet; returns how many this call voided. */
  async void(
    ids: readonly string[],
    by: { id: string; name: string },
    reason: string,
    at: Date,
  ): Promise<number> {
    const { count } = await this.prisma.violation.updateMany({
      where: { id: { in: [...ids] }, voidedAt: null },
      data: { voidedAt: at, voidedById: by.id, voidedByName: by.name, voidReason: reason },
    });
    return count;
  }
}
