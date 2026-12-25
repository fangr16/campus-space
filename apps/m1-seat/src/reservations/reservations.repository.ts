import type { ReservationDto } from "@campus/contracts";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";

export interface SeatForReservation {
  id: string;
  roomId: string;
  isActive: boolean;
  room: {
    id: string;
    isActive: boolean;
    departmentId: string | null;
    openFrom: string;
    openTo: string;
  };
}

export interface NewReservation {
  seatId: string;
  roomId: string;
  userId: string;
  /** From the booker's token, so managers can recognise them later (TASK-014). */
  username: string;
  userDisplayName: string;
  from: Date;
  to: Date;
}

/** Thrown when the database's exclusion constraint rejects an overlapping seat status. */
export class SeatTakenError extends Error {
  constructor() {
    super("seat already has a status in this period");
    this.name = "SeatTakenError";
  }
}

/** The seat is held by a room block (repair or whole-room booking), not by another student. */
export class SeatBlockedError extends Error {
  constructor(readonly blockedBy: string) {
    super(`seat is blocked by ${blockedBy}`);
    this.name = "SeatBlockedError";
  }
}

/** The student already holds a booked reservation overlapping the window. */
export class UserOverlapError extends Error {}

/** The student already holds the allowed number of reservations that have not started. */
export class UpcomingLimitError extends Error {}

/** The seat or its room was retired by a manager while the booking waited for the room lock. */
export class SeatRetiredError extends Error {}

/** The reservation was no longer booked when the cancellation tried to apply. */
export class NotBookedError extends Error {}

/** The student checked in before the cancellation applied; a checked-in seat is kept. */
export class CheckedInError extends Error {}

/** A deadlock is retried this many times in all before it is reported. */
const CREATE_ATTEMPTS = 3;

export const RESERVATION_INCLUDE = {
  seat: { include: { room: true } },
  violation: { select: { voidedAt: true } },
} as const;

type ReservationRow = {
  id: string;
  seatId: string;
  roomId: string;
  userId: string;
  from: Date;
  to: Date;
  status: "BOOKED" | "CANCELLED";
  cancelReason: string | null;
  checkedInAt: Date | null;
  createdAt: Date;
  seat: { code: string; room: { code: string; name: string } };
  violation: { voidedAt: Date | null } | null;
};

/**
 * Data access for reservations. Writes that touch seat_statuses run in one transaction so a
 * reservation can never exist without its RESERVED status row (X-3 provenance).
 */
@Injectable()
export class ReservationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findSeat(seatId: string): Promise<SeatForReservation | null> {
    return this.prisma.seat.findUnique({
      where: { id: seatId },
      select: {
        id: true,
        roomId: true,
        isActive: true,
        room: {
          select: { id: true, isActive: true, departmentId: true, openFrom: true, openTo: true },
        },
      },
    });
  }

  /**
   * Books the seat. A student's bookings are serialised by a transaction-scoped advisory lock on
   * their id, so "one seat per period" and the upcoming limit hold even for parallel requests;
   * the seat itself is guarded by the exclusion constraint (ADR-0009). The room row is then
   * share-locked, the same row a block or a manager's change locks for update, so a booking and
   * a block of one room never write at once and a booking never lands on a seat being retired;
   * a deadlock between two bookings of one seat is retried (ADR-0023).
   */
  async create(
    input: NewReservation,
    limits: { maxUpcoming: number; now: Date },
  ): Promise<ReservationDto> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.createOnce(input, limits);
      } catch (error: unknown) {
        if (attempt < CREATE_ATTEMPTS && isDeadlock(error)) continue;
        throw error;
      }
    }
  }

  private async createOnce(
    input: NewReservation,
    limits: { maxUpcoming: number; now: Date },
  ): Promise<ReservationDto> {
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('m1.reservations'), hashtext(${input.userId}))`;
        await tx.$executeRaw`SELECT 1 FROM "rooms" WHERE "id" = ${input.roomId} FOR SHARE`;
        // Read after the lock, so a retirement that held it is seen (READ COMMITTED).
        const open = await tx.seat.count({
          where: { id: input.seatId, isActive: true, room: { isActive: true } },
        });
        if (open === 0) throw new SeatRetiredError();
        const overlapping = await tx.reservation.count({
          where: {
            userId: input.userId,
            status: "BOOKED",
            from: { lt: input.to },
            to: { gt: input.from },
          },
        });
        if (overlapping > 0) throw new UserOverlapError();
        const upcoming = await tx.reservation.count({
          where: { userId: input.userId, status: "BOOKED", from: { gt: limits.now } },
        });
        if (upcoming >= limits.maxUpcoming) throw new UpcomingLimitError();
        const reservation = await tx.reservation.create({
          // The booking time drives the check-in deadline, so it comes from the injected clock.
          data: { ...input, createdAt: limits.now },
          include: RESERVATION_INCLUDE,
        });
        await tx.seatStatus.create({
          data: {
            seatId: input.seatId,
            kind: "RESERVED",
            source: "M1_RESERVATION",
            refId: reservation.id,
            from: input.from,
            to: input.to,
          },
        });
        return reservation;
      });
      return toDto(row);
    } catch (error: unknown) {
      if (!isExclusionViolation(error)) throw error;
      const blocked = await this.prisma.seatStatus.findFirst({
        where: {
          seatId: input.seatId,
          kind: "BLOCKED",
          from: { lt: input.to },
          to: { gt: input.from },
        },
        select: { source: true },
      });
      throw blocked ? new SeatBlockedError(blocked.source) : new SeatTakenError();
    }
  }

  async findById(id: string): Promise<ReservationDto | null> {
    const row = await this.prisma.reservation.findUnique({
      where: { id },
      include: RESERVATION_INCLUDE,
    });
    return row ? toDto(row) : null;
  }

  /**
   * What makes the seat unavailable to this student in `range`: every status of the seat (other
   * bookings and room blocks) and the student's own booked reservations anywhere.
   */
  async busyFor(
    seatId: string,
    userId: string,
    range: { from: Date; to: Date },
  ): Promise<{ from: Date; to: Date }[]> {
    const overlaps = { from: { lt: range.to }, to: { gt: range.from } };
    const span = { from: true, to: true } as const;
    const [statuses, own] = await Promise.all([
      this.prisma.seatStatus.findMany({ where: { seatId, ...overlaps }, select: span }),
      this.prisma.reservation.findMany({
        where: { userId, status: "BOOKED", ...overlaps },
        select: span,
      }),
    ]);
    return [...statuses, ...own];
  }

  /**
   * Marks the reservation cancelled and releases its seat status in one transaction. Applies only
   * while it is booked, and not checked in unless it has not started yet, so a repair or a no-show
   * cancellation that got there first keeps its reason (NotBookedError) and a check-in after the
   * start that got there first keeps the seat (CheckedInError).
   */
  async cancel(id: string, reason: string, at: Date): Promise<ReservationDto> {
    const row = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.reservation.updateMany({
        where: { id, status: "BOOKED", OR: [{ checkedInAt: null }, { from: { gt: at } }] },
        data: { status: "CANCELLED", cancelReason: reason, cancelledAt: at },
      });
      if (count === 0) {
        const current = await tx.reservation.findUnique({
          where: { id },
          select: { status: true, checkedInAt: true },
        });
        throw current?.status === "BOOKED" && current.checkedInAt
          ? new CheckedInError()
          : new NotBookedError();
      }
      await tx.seatStatus.deleteMany({ where: { source: "M1_RESERVATION", refId: id } });
      return tx.reservation.findUniqueOrThrow({ where: { id }, include: RESERVATION_INCLUDE });
    });
    return toDto(row);
  }

  /**
   * The user's reservations, latest start first and by id among equal starts, at most `limit`;
   * with `after`, only those that come after it in that order (TASK-016).
   */
  async listByUser(
    userId: string,
    limit: number,
    after?: { from: Date; id: string },
  ): Promise<ReservationDto[]> {
    const where: Prisma.ReservationWhereInput = { userId };
    if (after) {
      where.OR = [{ from: { lt: after.from } }, { from: after.from, id: { lt: after.id } }];
    }
    const rows = await this.prisma.reservation.findMany({
      where,
      orderBy: [{ from: "desc" }, { id: "desc" }],
      include: RESERVATION_INCLUDE,
      take: limit,
    });
    return rows.map(toDto);
  }
}

export function toDto(row: ReservationRow): ReservationDto {
  return {
    id: row.id,
    seatId: row.seatId,
    seatCode: row.seat.code,
    roomId: row.roomId,
    roomCode: row.seat.room.code,
    roomName: row.seat.room.name,
    userId: row.userId,
    from: row.from.toISOString(),
    to: row.to.toISOString(),
    status: row.status,
    cancelReason: row.cancelReason,
    checkedInAt: row.checkedInAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    ...(row.violation ? { violationVoided: row.violation.voidedAt !== null } : {}),
  };
}

/** Postgres aborted the transaction to break a deadlock (40P01); trying again is safe. */
export function isDeadlock(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const meta = (error as { meta?: { code?: string } }).meta;
  return meta?.code === "40P01" || /40P01|deadlock detected/i.test(error.message);
}

/** PostgreSQL reports exclusion-constraint violations as SQLSTATE 23P01. */
export function isExclusionViolation(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const meta = (error as { meta?: { code?: string } }).meta;
  return meta?.code === "23P01" || /23P01|exclusion constraint/i.test(error.message);
}
