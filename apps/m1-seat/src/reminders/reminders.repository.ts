import { ReservationCancelReason } from "@campus/contracts";
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import {
  checkInOpened,
  type NoticeSubject,
  noShowWindow,
  reminderWindows,
  SeatNotice,
} from "./reminder-rules";

/** A queued notice with what the message needs; `kind` is checked by the caller. */
export interface PendingNotice {
  id: string;
  reservationId: string;
  userId: string;
  kind: string;
  createdAt: Date;
  subject: NoticeSubject;
  roomName: string;
  seatCode: string;
}

const UNCHECKED = { status: "BOOKED", checkedInAt: null } as const;

/**
 * Only rooms with a classroom screen can be checked into (ADR-0021). Elsewhere a student cannot
 * check in, so they get no check-in reminders and are never cancelled as a no-show.
 */
const CHECK_IN_ROOM = { seat: { room: { screen: { isNot: null } } } } as const;

/** Upper bounds per scan; whatever is left is picked up by the next scan a minute later. */
const QUEUE_BATCH = 500;
const NO_SHOW_BATCH = 200;
const HEARTBEAT = "reminders";

/**
 * max(start, booking) inside (fromAfter, fromAtMost]: the second reminder is due 10 minutes after
 * the start, or after the booking when the slot was booked once it had started.
 */
function laterOfStartAndBookingIn(window: { fromAfter: Date; fromAtMost: Date }) {
  const inWindow = { gt: window.fromAfter, lte: window.fromAtMost };
  return {
    OR: [
      { from: inWindow, createdAt: { lte: window.fromAtMost } },
      { createdAt: inWindow, from: { lte: window.fromAtMost } },
    ],
  };
}

/** Data access for the reminder scan and the violation record (REQ-M1-06). */
@Injectable()
export class RemindersRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Records a successful scan at `now` and returns since when scans have run without a gap
   * longer than `gapMs`. One statement, so scans on several instances keep one shared record.
   */
  async recordScan(now: Date, gapMs: number): Promise<Date> {
    // Columns are UTC timestamps without zone, as Prisma writes them; cast parameters the same way.
    const nowUtc = now.toISOString();
    const rows = await this.prisma.$queryRaw<{ availableSince: Date }[]>`
      INSERT INTO "scan_heartbeats" ("name", "availableSince", "lastScanAt")
      VALUES (${HEARTBEAT}, (${nowUtc}::timestamptz AT TIME ZONE 'UTC'),
              (${nowUtc}::timestamptz AT TIME ZONE 'UTC'))
      ON CONFLICT ("name") DO UPDATE SET
        "availableSince" = CASE
          WHEN "scan_heartbeats"."lastScanAt"
               >= EXCLUDED."lastScanAt" - make_interval(secs => ${gapMs / 1000})
          THEN LEAST("scan_heartbeats"."availableSince", EXCLUDED."lastScanAt")
          ELSE EXCLUDED."lastScanAt" END,
        "lastScanAt" = GREATEST("scan_heartbeats"."lastScanAt", EXCLUDED."lastScanAt")
      RETURNING "availableSince"`;
    const row = rows[0];
    if (!row) throw new Error("scan heartbeat was not written");
    return row.availableSince;
  }

  /** Queues the check-in reminders due at `now`; reminders queued before are skipped. */
  async queueReminders(now: Date): Promise<number> {
    const { open, late } = reminderWindows(now);
    const select = { id: true, userId: true } as const;
    // Skipping reservations already queued keeps a batch from picking the same rows every scan.
    const due = (window: { fromAfter: Date; fromAtMost: Date }, kind: SeatNotice, late: boolean) =>
      this.prisma.reservation.findMany({
        where: {
          ...UNCHECKED,
          ...CHECK_IN_ROOM,
          ...(late
            ? laterOfStartAndBookingIn(window)
            : { from: { gt: window.fromAfter, lte: window.fromAtMost } }),
          notices: { none: { kind } },
        },
        select,
        orderBy: { from: "asc" },
        take: QUEUE_BATCH,
      });
    const [opening, overdue] = await Promise.all([
      due(open, SeatNotice.CHECK_IN_OPEN, false),
      due(late, SeatNotice.CHECK_IN_LATE, true),
    ]);
    const data = [
      ...opening.map((r) => ({
        reservationId: r.id,
        userId: r.userId,
        kind: SeatNotice.CHECK_IN_OPEN,
      })),
      ...overdue.map((r) => ({
        reservationId: r.id,
        userId: r.userId,
        kind: SeatNotice.CHECK_IN_LATE,
      })),
    ];
    if (data.length === 0) return 0;
    const { count } = await this.prisma.reservationNotice.createMany({
      data,
      skipDuplicates: true,
    });
    return count;
  }

  /**
   * Reservations still unchecked after check-in closed, whose whole check-in window M1 was running
   * for (`watchedSince`) and whose room had its screen before that window opened, oldest first.
   * A screen set up later gave the student little or no chance to check in.
   */
  async noShowCandidates(now: Date, watchedSince: Date): Promise<{ id: string; userId: string }[]> {
    const window = noShowWindow(now, watchedSince);
    const rows = await this.prisma.reservation.findMany({
      where: {
        ...UNCHECKED,
        ...CHECK_IN_ROOM,
        from: { lt: window.startedAndBookedBefore },
        createdAt: { lt: window.startedAndBookedBefore },
        to: { gt: window.toAfter },
        OR: [{ from: { gte: window.openedAtLeast } }, { createdAt: { gte: window.watchedSince } }],
      },
      select: {
        id: true,
        userId: true,
        from: true,
        createdAt: true,
        seat: { select: { room: { select: { screen: { select: { createdAt: true } } } } } },
      },
      orderBy: { from: "asc" },
      take: NO_SHOW_BATCH,
    });
    return rows
      .filter((r) => {
        const screenSince = r.seat.room.screen?.createdAt;
        return screenSince !== undefined && screenSince <= checkInOpened(r.from, r.createdAt);
      })
      .map(({ id, userId }) => ({ id, userId }));
  }

  /**
   * Cancels one no-show in one transaction: frees the seat, records one violation and queues the
   * no-show notice. The update re-checks "booked and not checked in", so a check-in, the student's
   * own cancellation or another scanner that got there first wins; returns false then.
   */
  async cancelNoShow(id: string, userId: string, now: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.reservation.updateMany({
        where: { id, ...UNCHECKED },
        data: {
          status: "CANCELLED",
          cancelReason: ReservationCancelReason.NO_SHOW,
          cancelledAt: now,
        },
      });
      if (count === 0) return false;
      await tx.seatStatus.deleteMany({ where: { source: "M1_RESERVATION", refId: id } });
      await tx.violation.create({ data: { userId, reservationId: id, occurredAt: now } });
      await tx.reservationNotice.createMany({
        data: [{ reservationId: id, userId, kind: SeatNotice.NO_SHOW }],
        skipDuplicates: true,
      });
      return true;
    });
  }

  /**
   * Notices neither delivered nor dropped yet: the least-tried first, then the oldest, so one
   * notice that keeps failing moves behind the others instead of holding them up.
   */
  async pendingNotices(limit: number): Promise<PendingNotice[]> {
    const rows = await this.prisma.reservationNotice.findMany({
      where: { sentAt: null, droppedAt: null },
      orderBy: [{ attempts: "asc" }, { createdAt: "asc" }],
      take: limit,
      include: {
        reservation: {
          select: {
            from: true,
            createdAt: true,
            status: true,
            checkedInAt: true,
            seat: { select: { code: true, room: { select: { name: true } } } },
          },
        },
      },
    });
    return rows.map(({ reservation: r, ...notice }) => ({
      id: notice.id,
      reservationId: notice.reservationId,
      userId: notice.userId,
      kind: notice.kind,
      createdAt: notice.createdAt,
      subject: {
        from: r.from,
        bookedAt: r.createdAt,
        status: r.status,
        checkedInAt: r.checkedInAt,
      },
      roomName: r.seat.room.name,
      seatCode: r.seat.code,
    }));
  }

  async markSent(id: string, at: Date): Promise<void> {
    await this.prisma.reservationNotice.update({ where: { id }, data: { sentAt: at } });
  }

  async markDropped(id: string, at: Date): Promise<void> {
    await this.prisma.reservationNotice.update({ where: { id }, data: { droppedAt: at } });
  }

  async recordFailure(id: string): Promise<void> {
    await this.prisma.reservationNotice.update({
      where: { id },
      data: { attempts: { increment: 1 } },
    });
  }

  /** Violations since `since` that no manager voided (REQ-M1-06). */
  countViolations(userId: string, since: Date): Promise<number> {
    return this.prisma.violation.count({
      where: { userId, occurredAt: { gte: since }, voidedAt: null },
    });
  }
}
