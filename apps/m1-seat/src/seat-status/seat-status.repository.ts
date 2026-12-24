import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { SeatNotice } from "../reminders/reminder-rules";
import { isDeadlock, isExclusionViolation } from "../reservations/reservations.repository";
import type { ActiveBlock, BlockSegment, BlockSource } from "./room-blocks";

export type Tx = Prisma.TransactionClient;

export class RoomNotFoundError extends Error {
  constructor() {
    super("room not found");
    this.name = "RoomNotFoundError";
  }
}

export interface BlockRecord extends ActiveBlock {
  roomId: string;
}

export interface NewBlock extends BlockRecord {
  reason: string | null;
}

/** A reservation committed between our read and our insert trips the constraint; then redo. */
const MAX_ATTEMPTS = 3;

/**
 * M3 calls us inside its own transaction and gives up after 3 s. Every attempt together, waits
 * for a connection included, ends within 2.5 s, so M1 never commits a block after the caller has
 * already rolled back; an attempt is not started with less than MIN_ATTEMPT_MS left.
 */
export const LOCK_BUDGET_MS = 2_500;
const MIN_ATTEMPT_MS = 300;

/**
 * Data access for whole-room blocks. Every write runs inside `withRoomLock`, which holds the
 * room's row lock so blocks and releases of one room never interleave (ADR-0019).
 */
@Injectable()
export class SeatStatusRepository {
  constructor(private readonly prisma: PrismaService) {}

  async withRoomLock<T>(roomId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    const deadline = Date.now() + LOCK_BUDGET_MS;
    for (let attempt = 1; ; attempt++) {
      const left = deadline - Date.now();
      const maxWait = Math.min(1_000, Math.floor(left / 3));
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT "id" FROM "rooms" WHERE "id" = ${roomId} FOR UPDATE`;
            if (locked.length === 0) throw new RoomNotFoundError();
            return work(tx);
          },
          { maxWait, timeout: left - maxWait },
        );
      } catch (error: unknown) {
        const timeLeft = deadline - Date.now() >= MIN_ATTEMPT_MS;
        if (
          attempt < MAX_ATTEMPTS &&
          timeLeft &&
          (isExclusionViolation(error) || isDeadlock(error))
        )
          continue;
        throw error;
      }
    }
  }

  findBlock(tx: Tx, source: BlockSource, refId: string): Promise<BlockRecord | null> {
    return tx.roomBlock.findUnique({
      where: { source_refId: { source, refId } },
      select: { roomId: true, source: true, refId: true, from: true, to: true },
    }) as Promise<BlockRecord | null>;
  }

  activeBlocks(tx: Tx, roomId: string): Promise<BlockRecord[]> {
    return tx.roomBlock.findMany({
      where: { roomId, releasedAt: null },
      select: { roomId: true, source: true, refId: true, from: true, to: true },
    }) as Promise<BlockRecord[]>;
  }

  /**
   * Replaces the window of an existing (source, refId) and reactivates it, or creates the block.
   * Creating never updates: if another room's call created the same (source, refId) meanwhile,
   * the unique index rejects this one (P2002) instead of silently moving that block.
   */
  async saveBlock(tx: Tx, block: NewBlock, exists: boolean): Promise<void> {
    const { roomId, source, refId, from, to, reason } = block;
    if (exists) {
      await tx.roomBlock.update({
        where: { source_refId: { source, refId } },
        data: { from, to, reason, releasedAt: null },
      });
    } else {
      await tx.roomBlock.create({ data: { roomId, source, refId, from, to, reason } });
    }
  }

  /** Marks the active block released; false when there was none. */
  async releaseBlock(
    tx: Tx,
    roomId: string,
    source: BlockSource,
    refId: string,
    at: Date,
  ): Promise<boolean> {
    const { count } = await tx.roomBlock.updateMany({
      where: { roomId, source, refId, releasedAt: null },
      data: { releasedAt: at },
    });
    return count > 0;
  }

  /** Cancels booked reservations of the room that overlap [from, to) and have not ended. */
  async cancelReservationsIn(
    tx: Tx,
    roomId: string,
    window: { from: Date; to: Date },
    reason: string,
    at: Date,
    notice: SeatNotice,
  ): Promise<void> {
    const hit = await tx.reservation.findMany({
      where: {
        roomId,
        status: "BOOKED",
        from: { lt: window.to },
        to: { gt: window.from > at ? window.from : at },
      },
      select: { id: true },
    });
    if (hit.length === 0) return;
    const ids = hit.map((r) => r.id);
    // Re-check BOOKED: a student may have cancelled one of these since we read them.
    await tx.reservation.updateMany({
      where: { id: { in: ids }, status: "BOOKED" },
      data: { status: "CANCELLED", cancelReason: reason, cancelledAt: at },
    });
    await tx.seatStatus.deleteMany({ where: { source: "M1_RESERVATION", refId: { in: ids } } });
    // Tell the students whose reservation this call cancelled (REQ-X-06); the reminder scan
    // delivers the notice after this transaction commits.
    const cancelled = await tx.reservation.findMany({
      where: { id: { in: ids }, cancelReason: reason, cancelledAt: at },
      select: { id: true, userId: true },
    });
    await tx.reservationNotice.createMany({
      data: cancelled.map((r) => ({ reservationId: r.id, userId: r.userId, kind: notice })),
      skipDuplicates: true,
    });
  }

  /**
   * Replaces the room's BLOCKED rows from `now` on with `segments` for every seat. Rows that
   * started earlier are cut at `now` and kept as history. Returns the number of seats.
   */
  async rewriteBlockedRows(
    tx: Tx,
    roomId: string,
    segments: readonly BlockSegment[],
    now: Date,
  ): Promise<number> {
    const seats = await tx.seat.findMany({ where: { roomId }, select: { id: true } });
    const seatIds = seats.map((s) => s.id);
    const blocked = { seatId: { in: seatIds }, kind: "BLOCKED" as const };
    await tx.seatStatus.deleteMany({ where: { ...blocked, from: { gte: now } } });
    await tx.seatStatus.updateMany({
      where: { ...blocked, from: { lt: now }, to: { gt: now } },
      data: { to: now },
    });
    await tx.seatStatus.createMany({
      data: seatIds.flatMap((seatId) =>
        segments.map((segment) => ({ seatId, kind: "BLOCKED" as const, ...segment })),
      ),
    });
    return seatIds.length;
  }
}
